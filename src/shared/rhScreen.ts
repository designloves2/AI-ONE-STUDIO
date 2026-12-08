// rhScreen.ts — the "backend: local / RunningHub" switch above Generate, kept per screen (node web/shared/
// runninghub_image.js and web/minimax/runninghub.js). With the local ComfyUI on, the screen stays the local one
// (models, settings, gallery); the switch only decides where Generate runs, through the node pack's own routes, so the
// result lands in the local output folder. Without a ComfyUI the server's RunningHub mode (cloudMode.ts) is used.
import { isCloud } from "./cloudMode";

declare global { interface WindowEventMap { "tj-rh-changed": Event } }

const BASE = "/tj_studio_one/runninghub/";
const SCREENS = /^(krea2|zimage|klein|qwen21|qwen2511|sdxl|anima|moss|music|minimax_h3)/;
const screenKey = () => location.hash.replace(/^#\/?/, "").match(SCREENS)?.[1] ?? "";
export const rhOn = () => !isCloud() && !!screenKey() && localStorage.getItem("tj_rh_" + screenKey()) === "1";

const call = async (path: string, body?: unknown): Promise<any> => {
  const r = await fetch(BASE + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  return r.json();
};
export const rhConfig = () => call("config").catch(() => ({}));

// ── running tasks of this page ─────────────────────────────────────────────
const running = new Set<{ cancelled: boolean }>();
export const rhActive = () => running.size > 0;

// Stop: the screens call ComfyUI's /interrupt; while a RunningHub task of this page runs, that means this task
const realFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  if (running.size && init?.method === "POST" && /\/interrupt$/.test(String(input instanceof Request ? input.url : input))) {
    running.forEach((j) => { j.cancelled = true; });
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

// local file name -> the name the same model has on RunningHub, typed by the user when a run is refused
const ALIAS = "tj_rh_model_names";
const aliases = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(ALIAS) || "{}"); } catch { return {}; } };
const baseName = (v: string) => v.split("\\").join("/").split("/").pop() || v;

/** window.prompt() does not exist in the desktop app, so the question is drawn here (node askName) */
function askName(missing: string): Promise<string> {
  return new Promise((resolve) => {
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;inset:0;z-index:100001;display:flex;flex-direction:column;gap:8px;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.92);color:#fff;font-size:13px;text-align:center;white-space:pre-line";
    const text = Object.assign(document.createElement("div"), { textContent: ["RunningHub에 이 파일이 없습니다:", missing, "", "RunningHub에 있는 같은 모델의 파일 이름을 적어 주세요 (기억해 둡니다)."].join("\n") });
    const input = document.createElement("input");
    input.style.cssText = "width:min(480px,90%);padding:6px;background:#222;color:#fff;border:1px solid #666;border-radius:4px";
    input.addEventListener("keydown", (e) => e.stopPropagation());
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:8px";
    const done = (v: string) => { box.remove(); resolve(v); };
    for (const [label, fn] of [["저장하고 다시 실행", () => done(input.value.trim())], ["취소", () => done("")]] as const) {
      const b = Object.assign(document.createElement("button"), { textContent: label, onclick: fn });
      b.style.cssText = "padding:6px 14px;cursor:pointer;background:#2a2a2a;color:#fff;border:1px solid #666;border-radius:6px";
      row.appendChild(b);
    }
    box.append(text, input, row);
    document.body.appendChild(box);
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function run(graph: any, job: { cancelled: boolean }, stopped: () => boolean): Promise<{ byNode: Record<string, any> }> {
  const g = structuredClone(graph);
  const named = aliases();
  for (const n of Object.values<any>(g)) for (const [k, v] of Object.entries(n.inputs)) if (typeof v === "string" && named[baseName(v)]) n.inputs[k] = named[baseName(v)];
  // "preview only" output has no file prefix, so it is saved to its own folder to be able to fetch it
  const saves = Object.values<any>(g).some((n) => n.class_type === "SaveImage");
  for (const n of Object.values<any>(g)) if (!saves && n.class_type === "PreviewImage") { n.class_type = "SaveImage"; n.inputs.filename_prefix = "runninghub_preview/RH"; }
  const t0 = Date.now();
  const clock = () => { const s = Math.round((Date.now() - t0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const off = () => job.cancelled || stopped();
  say("☁ RunningHub · 업로드 중…");
  let task = await call("submit", { graph: g });
  while (!task.ok && String(task.error).includes("TASK_QUEUE_MAXED")) {
    if (off()) throw new Error("cancelled");
    say(`☁ RunningHub · 자리 기다리는 중 ${clock()}`);
    await wait(10000);
    task = await call("submit", { graph: g });
  }
  if (!task.ok) {
    const missing = String(task.error).match(/_name\d?: '([^']+\.(?:safetensors|ckpt|gguf|pt|pth))' not in|Model not found in [^:]+: ([^"\\]+?\.(?:safetensors|ckpt|gguf|pt|pth))|with filename '([^']+)' not found/)?.slice(1).find(Boolean);
    const name = missing && !off() ? await askName(missing) : "";
    if (!name) throw new Error(task.error || "RunningHub submit failed");
    localStorage.setItem(ALIAS, JSON.stringify({ ...aliases(), [baseName(missing!)]: name }));
    return run(graph, job, stopped);
  }
  for (let errors = 0; ;) {
    if (off()) { await call("cancel", { taskId: task.taskId }).catch(() => {}); throw new Error("cancelled"); }
    const r = await call("poll", { taskId: task.taskId, ids: task.ids, prefixes: task.prefixes }).catch((e) => ({ ok: false, error: e.message }));
    if (!r.ok) { if (++errors > 5) throw new Error(r.error || "RunningHub poll failed"); }
    else if (r.state === "FAILED") throw new Error(`RunningHub: ${r.error || "task failed"}`);
    else if (r.state === "SUCCESS") {
      if (!Object.keys(r.byNode || {}).length) throw new Error("RunningHub finished but returned no files");
      console.info("[RunningHub] cost:", r.cost);
      return { byNode: r.byNode };
    } else errors = 0;
    say(`☁ RunningHub · ${r.state === "RUNNING" ? "생성 중입니다" : "대기 중입니다"} ${clock()}`);
    await wait(5000);
  }
}

/** null = run it on the local ComfyUI (switch off, or something only this computer can run); otherwise the result. */
export async function rhMaybe(graph: any, stopped: () => boolean = () => false): Promise<{ byNode: Record<string, any> } | null> {
  if (!graph || !rhOn() || Object.values<any>(graph).some((n) => n.class_type === "TextGenerate")) return null;
  const check = await call("check", { graph }).catch(() => null);
  if (!check) throw new Error("RunningHub를 쓰려면 원노드 팩 v1.76 이상이 필요합니다.");
  paintAll(check.local || "");
  if (check.local) return null;
  const job = { cancelled: false };
  running.add(job);
  try { return await run(graph, job, stopped); }
  finally { running.delete(job); if (!running.size) say(""); }
}

// ── the switch ──────────────────────────────────────────────────────────────
const lines = new Set<() => void>();
let localWhy = "";
function paintAll(why = "") { localWhy = why; lines.forEach((p) => p()); }

/** puts the switch right above the element that holds Generate */
export function mountRhSwitch(buttonRow: HTMLElement) {
  const line = document.createElement("div");
  line.dataset.rhSwitch = "1";
  line.style.cssText = "cursor:pointer;font-size:11px;text-align:center;padding:2px;user-select:none;width:100%;flex-shrink:0";
  let comfy = false;   // in the server's RunningHub mode: is a local ComfyUI there at all?
  const paint = () => {
    if (!line.isConnected && lines.has(paint) && line.dataset.mounted) { lines.delete(paint); return; }
    const on = isCloud() || rhOn();
    line.textContent = on && localWhy && !isCloud() ? "🖥 이번 생성은 로컬 GPU (RunningHub 불가 항목 포함) ⇄" : on ? "☁ 백엔드: RunningHub (포인트 차감) ⇄" : "🖥 백엔드: 로컬 GPU ⇄";
    line.title = on && !isCloud() ? localWhy : "";
    line.style.color = on ? "#ffb347" : "#9aa0a6";
    line.style.cursor = isCloud() && !comfy ? "default" : "pointer";
  };
  line.onclick = async () => {
    const store = "tj_rh_" + screenKey();
    if (isCloud()) {
      if (!comfy) return alert("이 PC의 ComfyUI가 없어서 RunningHub만 쓸 수 있습니다.");
      const d = await (await fetch("/aos/cloud/mode", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "local" }) })).json();
      if (!d.ok) return alert(d.error);
      localStorage.setItem(store, "0");
      return location.reload();
    }
    if (!rhOn()) {
      const c = await rhConfig();
      if (!c.hasKey || !c.workflowId) return alert("RunningHub API Key와 Workflow ID를 먼저 입력하세요 (⚙ 설정의 RunningHub 칸).");
    }
    localStorage.setItem(store, rhOn() ? "0" : "1");
    paintAll();
    window.dispatchEvent(new Event("tj-rh-changed"));
  };
  queueMicrotask(() => {
    buttonRow.before(line);
    // other rows (Turbo, Seed) are added later: stay directly above Generate
    if (buttonRow.parentElement) new MutationObserver(() => { if (buttonRow.isConnected && line.nextSibling !== buttonRow) buttonRow.before(line); }).observe(buttonRow.parentElement, { childList: true });
    line.dataset.mounted = "1";
    lines.add(paint);
    paint();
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
  const type = document.createElement("select");
  type.style.cssText = field;
  type.append(new Option("Standard (24GB)", ""), new Option("Plus (48GB)", "plus"));
  const show = (c: any) => { wf.value = c.workflowId || ""; type.value = c.instanceType || ""; key.value = ""; key.placeholder = c.hasKey ? "API Key 저장됨 (바꿀 때만 입력)" : "API Key"; };
  const save = async (patch: any) => {
    const c = await call("config", patch).catch((e) => ({ error: String(e) }));
    if (c.error) return alert(c.error);
    show(c);
  };
  key.onchange = () => save({ apiKey: key.value });
  wf.onchange = () => save({ workflowId: wf.value });
  type.onchange = () => save({ instanceType: type.value });
  const head = Object.assign(document.createElement("div"), { textContent: "RunningHub 설정 (모든 화면 공통)" });
  head.style.fontWeight = "700";
  const note = Object.assign(document.createElement("div"), { textContent: "로컬 ⇄ RunningHub 전환은 생성 버튼 위 줄을 누르세요." });
  note.style.opacity = ".8";
  box.append(head, key, wf, type, note);
  rhConfig().then(show);
  return box;
}
