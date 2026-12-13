// rhScreen.ts — the "backend: local / RunningHub" switch above Generate, kept per screen (node web/shared/
// runninghub_image.js and web/minimax/runninghub.js). With the local ComfyUI on, the screen stays the local one
// (models, settings, gallery); the switch only decides where Generate runs, through the node pack's own routes, so the
// result lands in the local output folder. Without a ComfyUI the server's RunningHub mode (cloudMode.ts) is used.
import { checkAccount, openPage, payError, pointsLabel, toast, RECHARGE_URL, SUBSCRIBE_URL } from "./rhMoney";
import { isCloud } from "./cloudMode";

declare global { interface WindowEventMap { "tj-rh-changed": Event } }

const BASE = "/tj_studio_one/runninghub/";
const SCREENS = /^(krea2|zimage|klein|qwen21|ideogram46|qwen2511|sdxl|anima|moss|upscale|music|minimax_h3)/;
const screenKey = () => location.hash.replace(/^#\/?/, "").match(SCREENS)?.[1] ?? "";
/** is the switch of `screen` on? A job reads it once, when it starts, with its own screen's key: moving to another screen
 *  while it runs must not change where the rest of it goes. */
export const rhOn = (screen = screenKey()) => !isCloud() && !!screen && localStorage.getItem("tj_rh_" + screen) === "1";

const call = async (path: string, body?: unknown): Promise<any> => {
  const r = await fetch(BASE + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  return r.json();
};
/** null = the settings could not be read at all (no ComfyUI behind this server), which is not the same as "no key" */
export const rhConfig = (): Promise<any | null> => call("config").catch(() => null);

// ── running tasks of this page ─────────────────────────────────────────────
/** a job with its own Stop (the gallery's post-processing): the screen's Stop leaves it alone */
export interface RhJob { cancelled: boolean; send?: () => void; onStart?: () => void }
const running = new Set<RhJob & { screen: string; own: boolean }>();
const here = () => [...running].filter((j) => j.screen === screenKey() && !j.own);
export const rhActive = () => here().length > 0;

// Stop: the screens call ComfyUI's /interrupt; while a RunningHub task of the shown screen runs, that means this task
const realFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  if (rhActive() && init?.method === "POST" && /\/interrupt$/.test(String(input instanceof Request ? input.url : input))) {
    here().forEach((j) => { j.cancelled = true; j.send?.(); });   // cancel at once: a task that runs on is charged
    return Promise.resolve(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
  }
  return realFetch(input, init);
};

// ── status line (no sampler progress or preview comes from RunningHub) ──────
let banner: HTMLElement | null = null;
function say(text: string) {
  if (!banner) {
    banner = document.createElement("div");
    banner.style.cssText = "position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:3500;background:#1a1a1a;border:1px solid #444;border-radius:8px;padding:6px 14px;color:#ddd;font-size:12px;pointer-events:none;white-space:nowrap";
    document.body.appendChild(banner);
  }
  banner.textContent = text;
  banner.style.display = text ? "block" : "none";
}

/** H3's own GPU pick: "" = 24GB (default), "plus" = 48GB. No other screen can ask for 48GB. */
export const rhGpu = () => (localStorage.getItem("tj_rh_h3_gpu") === "plus" ? "plus" : "");

// ── tasks that may still be running (and charging): Stop, page reload, lost connection ──
const PENDING = "tj_rh_pending";   // taskId -> { ids, prefixes, at, beat }; beat 0 or old = no page is watching it
const pending = (): Record<string, any> => { try { return JSON.parse(localStorage.getItem(PENDING) || "{}"); } catch { return {}; } };
function keep(taskId: string, patch: any) {
  const all = pending();
  if (patch === null) delete all[taskId];
  else if (patch.ids || all[taskId]) all[taskId] = { ...all[taskId], ...patch };
  localStorage.setItem(PENDING, JSON.stringify(all));
}
const mine = new Set<string>();   // watched by this page
window.addEventListener("pagehide", () => mine.forEach((id) => keep(id, { beat: 0 })));

type CardButton = [string, (node: HTMLElement, label: HTMLElement, line: HTMLElement) => void];
function card(text: string, buttons: CardButton[], key = "") {
  let box = document.getElementById("tj-rh-corner");
  if (!box) {
    box = Object.assign(document.createElement("div"), { id: "tj-rh-corner" });
    box.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:100002;display:flex;flex-direction:column;gap:6px;max-width:380px;font-size:12px";
    document.body.appendChild(box);
  }
  const node = document.createElement("div");
  if (key) { box.querySelector(`[data-key="${key}"]`)?.remove(); node.dataset.key = key; }   // a retried cancel shows once
  node.style.cssText = "background:#2a1c05;color:#fff;border:1px solid #c96a00;border-radius:8px;padding:10px";
  const label = Object.assign(document.createElement("div"), { textContent: text });
  label.style.cssText = "margin-bottom:6px;white-space:pre-line";
  const line = document.createElement("div");
  line.style.cssText = "display:flex;gap:6px;justify-content:flex-end";
  for (const [name, fn] of buttons) {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: name, onclick: () => fn(node, label, line) });
    b.style.cssText = "cursor:pointer;font-size:11px;padding:4px 10px";
    line.appendChild(b);
  }
  node.append(label, line);
  box.appendChild(node);
}

const cancelling = new Map<string, Promise<boolean>>();
/** One cancel per task. A refusal is shown on screen and the task stays listed, so it can be cancelled again. */
function cancelTask(taskId: string): Promise<boolean> {
  if (!cancelling.has(taskId)) cancelling.set(taskId, (async () => {
    const r = await call("cancel", { taskId }).catch((e) => ({ ok: false, error: e.message }));
    if (r.ok || /NOT_FOUND/.test(String(r.error))) { keep(taskId, null); return true; }
    mine.delete(taskId);
    keep(taskId, { beat: 0 });
    card(`RunningHub 취소 실패: ${r.error || "응답 없음"}\n작업이 계속 돌면 과금됩니다. 작업 번호 ${taskId}`, [["닫기", (n) => n.remove()]], taskId);
    cancelling.delete(taskId);
    return false;
  })());
  return cancelling.get(taskId)!;
}

/** Poll an unwatched task until it ends; the node saves its files into the normal output folders. */
async function collect(taskId: string, info: any, label: HTMLElement) {
  mine.add(taskId);
  let errors = 0, gone = 0;
  while (mine.has(taskId) && pending()[taskId]) {
    keep(taskId, { beat: Date.now() });
    const r = await call("poll", { taskId, ids: info.ids, prefixes: info.prefixes }).catch((e) => ({ ok: false, error: e.message }));
    if (!r.ok) { if (++errors > 5) { label.textContent = `확인 실패: ${r.error}`; keep(taskId, { beat: 0 }); break; } }
    else if (r.state === "SUCCESS") { label.textContent = "받았습니다. 갤러리에서 확인하세요."; keep(taskId, null); break; }
    else if (r.state === "FAILED") { label.textContent = `실패한 작업입니다: ${payError(String(r.error || ""))}`; keep(taskId, null); break; }
    else if (r.code === 807 && ++gone > 2) { label.textContent = "취소됐거나 만료된 작업입니다."; keep(taskId, null); break; }
    else label.textContent = `기다리는 중… ${r.state || ""}`;
    await wait(5000);
  }
  mine.delete(taskId);
  taskEnded();
}

const offered = new Set<string>();
function offerOrphans() {
  for (const [taskId, info] of Object.entries(pending())) {
    if (offered.has(taskId) || mine.has(taskId) || Date.now() - (info.beat || 0) < 90000) continue;
    offered.add(taskId);
    const done = (node: HTMLElement) => setTimeout(() => node.remove(), 4000);
    card(`RunningHub에 남은 작업이 있습니다 (${new Date(info.at).toLocaleTimeString()})\n끝까지 돌면 과금됩니다.`, [
      ["받기", async (node, label, line) => { (line.firstChild as HTMLButtonElement).disabled = true; await collect(taskId, info, label); done(node); }],
      ["취소", async (node, label) => { mine.delete(taskId); if (await cancelTask(taskId)) label.textContent = "취소했습니다."; done(node); }],
    ]);
  }
}
setTimeout(offerOrphans, 4000);
setInterval(offerOrphans, 30000);

// same files under another name on RunningHub (the user's own renames); a name typed on the screen wins
const KNOWN_NAMES: Record<string, string> = { "z-Image-Vae.safetensors": "ae.safetensors" };
// local file name -> the name the same model has on RunningHub (read only; nothing asks for it any more)
const ALIAS = "tj_rh_model_names";
const aliases = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(ALIAS) || "{}"); } catch { return {}; } };
const baseName = (v: string) => v.split("\\").join("/").split("/").pop() || v;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function run(graph: any, job: RhJob & { screen: string }, stopped: () => boolean): Promise<{ byNode: Record<string, any> }> {
  const g = structuredClone(graph);
  const named = { ...KNOWN_NAMES, ...aliases() };
  for (const n of Object.values<any>(g)) for (const [k, v] of Object.entries(n.inputs)) if (typeof v === "string" && named[baseName(v)]) n.inputs[k] = named[baseName(v)];
  // "preview only" output has no file prefix, so it is saved to its own folder to be able to fetch it
  const saves = Object.values<any>(g).some((n) => n.class_type === "SaveImage");
  for (const n of Object.values<any>(g)) if (!saves && n.class_type === "PreviewImage") { n.class_type = "SaveImage"; n.inputs.filename_prefix = "runninghub_preview/RH"; }
  const t0 = Date.now();
  const clock = () => { const s = Math.round((Date.now() - t0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const off = () => job.cancelled || stopped();
  say("☁ RunningHub · 업로드 중…");
  const body = { graph: g, instanceType: job.screen === "minimax_h3" ? rhGpu() : "" };   // everything but H3: 24GB
  let task = await call("submit", body);
  while (!task.ok && String(task.error).includes("TASK_QUEUE_MAXED")) {
    if (off()) throw new Error("cancelled");
    say(`☁ RunningHub · 자리 기다리는 중 ${clock()}`);
    await wait(10000);
    task = await call("submit", body);
  }
  if (!task.ok) {
    const missing = String(task.error).match(/_name\d?: '([^']+\.(?:safetensors|ckpt|gguf|pt|pth))' not in|Model not found in [^:]+: ([^"\\]+?\.(?:safetensors|ckpt|gguf|pt|pth))|with filename '([^']+)' not found/)?.slice(1).find(Boolean);
    if (!missing || off()) throw new Error(off() ? "cancelled" : task.error || "RunningHub submit failed");
    // the user never types a model name: pick it with the 🔎 RunningHub button in the model setting (same words as the node)
    throw new Error(`RunningHub에 없는 모델입니다: ${missing}. 모델 설정에서 🔎 RunningHub로 골라 주세요.`);
  }
  const id: string = task.taskId;
  keep(id, { ids: task.ids, prefixes: task.prefixes, at: Date.now(), beat: Date.now() });
  mine.add(id);
  job.send = () => { void cancelTask(id); };
  try {
    for (let errors = 0, gone = 0; ;) {
      if (off()) { await cancelTask(id); throw new Error("cancelled"); }
      keep(id, { beat: Date.now() });
      const r = await call("poll", { taskId: id, ids: task.ids, prefixes: task.prefixes }).catch((e) => ({ ok: false, error: e.message }));
      if (!r.ok) { if (++errors > 5) { await cancelTask(id); throw new Error(r.error || "RunningHub poll failed"); } }
      else if (r.state === "FAILED") { keep(id, null); throw new Error(`RunningHub: ${r.error || "task failed"}`); }
      else if (r.code === 807 && ++gone > 2) { keep(id, null); throw new Error("RunningHub에서 취소됐거나 만료된 작업입니다"); }
      else if (r.state === "SUCCESS") {
        keep(id, null);
        if (!Object.keys(r.byNode || {}).length) throw new Error("RunningHub finished but returned no files");
        console.info("[RunningHub] cost:", r.cost);
        return { byNode: r.byNode };
      } else errors = 0;
      say(`☁ RunningHub · ${r.state === "RUNNING" ? "생성 중입니다" : "대기 중입니다"} ${clock()}`);
      await wait(5000);
    }
  } finally { mine.delete(id); job.send = undefined; }
}

/** null = run it on the local ComfyUI (switch off, or something only this computer can run); otherwise the result.
 *  Call rhDone(screen) when a local job that came back as null has finished. */
export async function rhMaybe(graph: any, screen: string, on = rhOn(screen), stopped: () => boolean = () => false, own?: RhJob): Promise<{ byNode: Record<string, any> } | null> {
  if (!graph || !on || Object.values<any>(graph).some((n) => n.class_type === "TextGenerate")) return null;
  // SeedVR2 names: RunningHub's loaders take a fixed list; a name outside it stops here, before anything is sent
  const seed = Object.values<any>(graph).filter((n) => /^SeedVR2Load(DiT|VAE)Model$/.test(n.class_type));
  if (seed.length) {
    const ok = await call("seedvr2").catch(() => null);
    if (ok?.ok) for (const n of seed) {
      const name = String(n.inputs?.model ?? ""), list: string[] = n.class_type.includes("DiT") ? ok.dit : ok.vae;
      if (!name || name === "none") throw new Error(`설정에서 H3 모델을 선택하세요 (SeedVR2 ${n.class_type.includes("DiT") ? "DiT" : "VAE"})`);
      if (!list.includes(name.split(/[\\/]/).pop()!)) throw new Error(`RunningHub에 없는 모델입니다: ${name}. 모델 설정에서 🔎 RunningHub로 골라 주세요.`);
    }
  }
  const check = await call("check", { graph }).catch(() => null);
  if (!check) throw new Error("RunningHub를 쓰려면 원노드 팩 v1.76 이상이 필요합니다.");
  setWhy(screen, check.local || "");
  if (check.local) return null;
  // the caller's own object is used as is, so that its Stop button reaches this task
  const job = Object.assign(own ?? { cancelled: false }, { screen, own: !!own });
  job.onStart?.();
  running.add(job);
  try { return await run(graph, job, stopped); }
  catch (e: any) { const said = payError(String(e?.message || e)); throw said === e?.message ? e : new Error(said); }
  finally { running.delete(job); if (!running.size) say(""); taskEnded(); }
}

// ── the switch ──────────────────────────────────────────────────────────────
const lines = new Set<() => void>();
const localWhy: Record<string, string> = {};   // per screen: why the running job went to this computer
const paintAll = () => lines.forEach((p) => p());
function setWhy(screen: string, why: string) { localWhy[screen] = why; paintAll(); }
export const rhDone = (screen: string) => { if (localWhy[screen]) setWhy(screen, ""); };

// remaining points: every 5 s while a task runs, when it ends and 8 s later, otherwise at most every 20 s.
// A failed call keeps what was shown.
let coins: number | string | null = null, coinsAt = 0;
export const rhCoins = () => coins;

// no API key / workflow ID: nothing can run, so say it instead of the plain backend line
let missing = "";
let keyBox: HTMLElement | null = null;
export const rhMissing = () => missing;
const missingLabel = () => `⚠ RunningHub ${missing} 미입력 — 눌러서 입력`;
async function checkKey() {
  const c = await rhConfig();
  if (!c) return; // settings could not be read: not the same as "no key"
  const now = [!c.hasKey && "API 키", !c.workflowId && "Workflow ID"].filter(Boolean).join("와 ");
  if (now === missing) return;
  const first = !missing;
  missing = now;
  paintAll();
  window.dispatchEvent(new CustomEvent("tj-rh-missing", { detail: now ? missingLabel() : "" }));
  if (now && first) openKeyBox();
}
export function openKeyBox() {
  if (keyBox?.isConnected) return;
  const back = document.createElement("div");
  back.style.cssText = "position:fixed;inset:0;z-index:100100;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px";
  const box = document.createElement("div");
  box.style.cssText = "background:#1a1a1a;border:1px solid #ffb347;border-radius:10px;padding:18px;width:min(380px,100%);display:flex;flex-direction:column;gap:12px;color:#ddd;font-size:12px";
  const title = Object.assign(document.createElement("div"), { textContent: `⚠ RunningHub ${missing || "API 키"}가 입력되지 않았습니다` });
  title.style.cssText = "font-weight:700;font-size:14px";
  const text = Object.assign(document.createElement("div"), { textContent: "입력하기 전에는 RunningHub로 생성할 수 없습니다. 아래에 입력하고 닫기를 누르세요." });
  const close = Object.assign(document.createElement("button"), { textContent: "닫기" });
  close.style.cssText = "cursor:pointer;align-self:flex-end;border-radius:6px;padding:7px 14px;font-size:12px;background:#7612DA;color:#fff;border:none";
  // after a blur the field saves itself; the page is loaded again so that every screen sees the new key
  close.onclick = () => window.setTimeout(async () => {
    const c = await rhConfig();
    if (c?.hasKey && c.workflowId) return location.reload();
    back.remove();
  }, 600);
  box.append(title, text, rhSettingsRow({ bg: "#111", border: "#444" }), close);
  back.append(box);
  document.body.append(back);
  keyBox = back;
}
export function askCoins(every = 20_000) {
  if (Date.now() - coinsAt < every) return;
  coinsAt = Date.now();
  fetch("/tj_studio_one/runninghub/account").then((r) => r.json())
    .then((d) => {
      checkAccount(d);
      if (!d.ok) checkKey();
      else if (missing) { missing = ""; paintAll(); }
      if (!d.ok || d.coins == null) return;
      coins = d.coins; paintAll();
      window.dispatchEvent(new CustomEvent("tj-rh-points", { detail: coins })); // the top bar's line
    }).catch(() => {});
}
function taskEnded() { askCoins(0); setTimeout(() => askCoins(0), 8000); }
setInterval(() => { if (running.size || mine.size) askCoins(4_000); }, 5_000);
// the server's RunningHub mode: cloudMode reports how many of its tasks run
let cloudTasks = 0;
window.addEventListener("tj-rh-cloud", (e) => {
  const n = (e as CustomEvent<number>).detail;
  if (n < cloudTasks) taskEnded(); else askCoins(n ? 4_000 : 20_000);
  cloudTasks = n;
});

/** puts the switch right above the element that holds Generate */
export function mountRhSwitch(buttonRow: HTMLElement) {
  const line = document.createElement("div");
  line.dataset.rhSwitch = "1";
  line.style.cssText = "cursor:pointer;font-size:11px;text-align:center;padding:2px;user-select:none";
  let comfy = false;   // in the server's RunningHub mode: is a local ComfyUI there at all?
  const gpu = document.createElement("select");
  gpu.title = "RunningHub GPU (H3 전용). 15초 2.0MP는 48GB가 필요합니다. 48GB는 포인트가 더 듭니다.";
  gpu.style.cssText = "font-size:11px;background:#1a1a1a;color:#ddd;border:1px solid #444;border-radius:6px;flex-shrink:0";
  gpu.append(new Option("GPU 24GB", ""), new Option("GPU 48GB", "plus"));
  gpu.onchange = () => localStorage.setItem("tj_rh_h3_gpu", gpu.value);
  const box = document.createElement("div");
  box.style.cssText = "display:flex;gap:6px;width:100%;flex-shrink:0";
  line.style.flex = "1";
  // 🔒 / 🔓: a locked backend does not switch by accident (node runninghub_image.js rhLock)
  const lockKey = () => "tj_rh_lock_" + screenKey();
  const locked = () => localStorage.getItem(lockKey()) === "1";
  const lock = document.createElement("span");
  lock.style.cssText = "cursor:pointer;font-size:12px;padding:0 4px;user-select:none;flex-shrink:0;align-self:center";
  const paintLock = () => { lock.textContent = locked() ? "🔒" : "🔓"; lock.title = locked() ? "백엔드 잠김 — 눌러서 풀기" : "백엔드 잠그기 (실수로 바뀌지 않게)"; lock.style.opacity = locked() ? "1" : "0.5"; };
  lock.onclick = (e) => { e.stopPropagation(); localStorage.setItem(lockKey(), locked() ? "0" : "1"); paintLock(); };
  box.append(lock, line, gpu);
  const paint = () => {
    if (!line.isConnected && lines.has(paint) && line.dataset.mounted) { lines.delete(paint); return; }
    const on = isCloud() || rhOn();
    const why = localWhy[screenKey()] || "";
    line.textContent = on && why && !isCloud() ? "🖥 이번 생성은 로컬 GPU (RunningHub 불가 항목 포함) ⇄" : on ? (coins == null ? "☁ 백엔드: RunningHub (포인트 차감) ⇄" : pointsLabel(coins)) : "🖥 백엔드: 로컬 GPU ⇄";
    if (on && missing) line.textContent = missingLabel();
    line.title = on && !isCloud() ? why : "";
    if (on && !why) askCoins();
    gpu.style.display = screenKey() === "minimax_h3" && on && !why ? "" : "none";
    gpu.value = rhGpu();
    paintLock();
    line.style.color = on ? "#ffb347" : "#9aa0a6";
    line.style.cursor = isCloud() && !comfy && !missing ? "default" : "pointer";
  };
  line.onclick = async () => {
    if (locked()) return;
    const store = "tj_rh_" + screenKey();
    if (isCloud() && missing) return openKeyBox();
    if (isCloud()) {
      if (!comfy) return toast("이 PC의 ComfyUI가 없어서 RunningHub만 쓸 수 있습니다.");
      const d = await (await fetch("/aos/cloud/mode", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "local" }) })).json();
      if (!d.ok) return toast(d.error);
      localStorage.setItem(store, "0");
      return location.reload();
    }
    if (!rhOn()) {
      const c = await rhConfig();
      if (!c) {
        // the node pack's settings live in ComfyUI; without one only the server's own RunningHub mode (its own key store) can run
        const d = await (await fetch("/aos/cloud/mode", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "cloud" }) })).json().catch(() => ({}));
        if (!d.ok) return toast("ComfyUI에 연결되지 않아 RunningHub 설정을 읽지 못했습니다. " + (d.error || ""));
        return location.reload();
      }
      if (!c.hasKey || !c.workflowId) return toast("RunningHub API Key와 Workflow ID를 먼저 입력하세요 (⚙ 설정의 RunningHub 칸).");
    }
    localStorage.setItem(store, rhOn() ? "0" : "1");
    paintAll();
    window.dispatchEvent(new Event("tj-rh-changed"));
  };
  queueMicrotask(() => {
  // the switch sits above the Generate button; with Next Gen, above the queue line (switch -> queue line -> Generate row)
  const anchor = () => buttonRow.closest("[data-gen-row]")?.previousElementSibling ?? buttonRow;
  const place = () => { const a = anchor(); if (buttonRow.isConnected && box.nextSibling !== a) a.before(box); };
  place();
  // a screen that rebuilds its bottom bar drops the switch: put it back
  const host = anchor().parentElement;
  if (host) new MutationObserver(place).observe(host, { childList: true });
    line.dataset.mounted = "1";
    lines.add(paint);
    paint();
    const tick = window.setInterval(() => { if (!line.isConnected) { window.clearInterval(tick); lines.delete(paint); } else if (!document.hidden) paint(); }, 20_000);
    fetch("/aos/cloud/mode").then(() => {
      paint();
      if (isCloud()) fetch("/object_info/TJ_H3Reference").then((r) => r.json()).then((d) => { comfy = !!d.TJ_H3Reference; paint(); }).catch(() => {});
    }).catch(() => {});
  });
}

/** Settings block (node rhSettingsRow({shared:true})). The key is write-only: the server only says whether one is stored. */
export function rhSettingsRow(style: { bg: string; border: string }): HTMLElement {
  const box = document.createElement("div");
  box.style.cssText = `display:flex;flex-direction:column;gap:6px;padding:10px;border:1px solid ${style.border};border-radius:6px;font-size:11px;flex-shrink:0`;
  const field = `background:${style.bg};color:inherit;border:1px solid ${style.border};border-radius:4px;padding:6px;font-size:11px`;
  const input = (type: string, placeholder: string) => { const i = Object.assign(document.createElement("input"), { type, placeholder, autocomplete: "off" }); i.style.cssText = field; return i; };
  const key = input("password", "API Key");
  const wf = input("text", "Workflow ID (RunningHub 워크플로 주소 끝의 숫자)");
  const show = (c: any) => { wf.value = c.workflowId || ""; key.value = ""; key.placeholder = c.hasKey ? "API Key 저장됨 (바꿀 때만 입력)" : "API Key"; };
  const save = async (patch: any) => {
    const c = await call("config", patch).catch((e) => ({ error: String(e) }));
    if (c.error) return toast(c.error);
    show(c);
  };
  key.onchange = () => save({ apiKey: key.value });
  wf.onchange = () => save({ workflowId: wf.value });
  const head = Object.assign(document.createElement("div"), { textContent: "RunningHub 설정 (모든 화면 공통)" });
  head.style.fontWeight = "700";
  const note = Object.assign(document.createElement("div"), { textContent: "로컬 ⇄ RunningHub 전환은 생성 버튼 위 줄을 누르세요." });
  note.style.opacity = ".8";
  const links = document.createElement("div");
  links.style.cssText = "display:flex;gap:12px";
  for (const [text, url, page] of [["포인트 충전", RECHARGE_URL, "recharge"], ["구독", SUBSCRIBE_URL, "subscribe"]] as const) {
    const a = Object.assign(document.createElement("a"), { textContent: text, href: url, target: "_blank", rel: "noopener" });
    a.style.cssText = "color:#ffb347;text-decoration:underline;cursor:pointer";
    a.onclick = (e) => { e.preventDefault(); openPage(url, page); };
    links.append(a);
  }
  box.append(head, key, wf, note, links);
  rhConfig().then((c) => show(c || {}));
  return box;
}
