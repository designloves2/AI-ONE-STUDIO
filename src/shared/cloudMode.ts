// cloudMode.ts — which backend this server uses: the local ComfyUI or RunningHub (node SPEC_RELAY_RUNNINGHUB_WEB.md).
// The switch is stored on the server (/aos/cloud/mode) and is only ever changed by the button: running in the cloud
// costs points. In RunningHub mode the choices that need a local model are locked and ComfyUI-only widgets are hidden.
import { payError, pointsLabel, toast } from "./rhMoney";
import { startInstallDetect } from "./installDetect";
let mode: "local" | "cloud" = "local";
// asked once when the app loads, so Generate knows the backend even before the top bar is drawn
const asked = fetch("/aos/cloud/mode").then((r) => r.json()).then((d) => { if (d.mode === "cloud") mode = "cloud"; }).catch(() => {});
/** resolves once the server has said which backend it uses */
export const modeKnown = asked;
export const isCloud = () => mode === "cloud";

const LOCAL_ONLY = new Set(["Local GGUF", "ComfyUI Native", "Native (ComfyUI CLIP)", "Native CLIP (local)", "Llama GGUF (local llama.cpp)", "Local (TJ_NODE GGUF)", "ComfyUI TextGenerate"]);

// What the RunningHub backend cannot do is made unselectable (not "click it and get an error"). Nothing saved is changed:
// something already switched on stays usable so it can be switched off, and Generate says which one that is.
export const RH_NO = "RunningHub에서는 사용할 수 없습니다";
const NO_TOOLS = /^#?(ltx25|itda)/;
const H3_OPTIONS = /^(SLA Turbo|Turbo LoRA \(larryvrh\)|CK-Attention|SolAttn|H3 SLA|H3 Memory Opt(?! \+ Sparse))/;
const H3_BUTTONS = /^Character Sheet$/;
// the asset library is the local ComfyUI's: usable only when that is here
const H3_ASSETS = /^(Asset|Asset Library)$/;
let hasAssets = false;
const H3_CHECKS = /^(Enabled — independent of Atten|Fused Modulation)/;

function lock(el: HTMLElement, off: boolean) {
  if (off === !!el.dataset.rhOff) return;
  if (off) { el.dataset.rhOff = "1"; el.dataset.rhTitle = el.title; el.title = RH_NO; }
  else { delete el.dataset.rhOff; el.title = el.dataset.rhTitle || ""; }
}

function lockLocalChoices(root: ParentNode) {
  const h3 = location.hash.startsWith("#minimax_h3");
  root.querySelectorAll("option").forEach((o) => {
    const text = o.textContent || "";
    if (!o.disabled && (LOCAL_ONLY.has(text) || (h3 && H3_OPTIONS.test(text)) || text === "jkass_quality" || (/\.gguf$/i.test(text) && [...(o.parentElement?.children || [])].some((x) => /\.safetensors/i.test(x.textContent || ""))))) {
      o.disabled = true;
      o.textContent = text + " — " + RH_NO;
    }
  });
  root.querySelectorAll<HTMLElement>("button, a").forEach((b) => {
    const text = (b.textContent || "").trim();
    const word = text.replace(/^[^A-Za-z]+/, "");
    lock(b, (h3 && H3_BUTTONS.test(text)) || (h3 && !hasAssets && H3_ASSETS.test(text)) || /^(Tools|Open folder|Folder Sequence)$/.test(word)
      || (location.hash.startsWith("#qwen21") && text === "POSE") || (location.hash.startsWith("#music") && text === "Cover Music" && b.style.fontWeight !== "700")
      || NO_TOOLS.test(b.dataset.tool || "")
      || (NO_TOOLS.test(location.hash) && /^Generate$/.test(word)));
  });
  root.querySelectorAll("label").forEach((l) => {
    const box = l.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (box && h3 && H3_CHECKS.test((l.textContent || "").trim())) lock(l, !box.checked);
  });
  root.querySelectorAll<HTMLElement>('[data-cloud="camera"]').forEach((b) => lock(b, b.dataset.on !== "1"));
}

function guardClicks() {
  const style = document.createElement("style");
  style.textContent = "[data-rh-off]{opacity:.35!important;cursor:not-allowed!important}";
  document.head.appendChild(style);
  document.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    let message = t.closest?.("[data-rh-off]") ? RH_NO : "";
    const button = t.closest?.("button");
    if (!message && button && /^[^A-Za-z]*Generate$/.test((button.textContent || "").trim())) {
      // switched on while the backend was local: say what to switch off instead of running without it
      const on = [
        document.querySelector('[data-cloud="camera"][data-on="1"]') && "Camera Control",
      ].filter(Boolean);
      if (on.length) message = RH_NO + ". 먼저 꺼 주세요: " + on.join(", ");
    }
    if (!message) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    toast(message);
  }, true);
}

// progress words for the cloud task (the node shows the same ones); there is no sampler progress to draw
function watchTasks() {
  const line = document.createElement("div");
  line.style.cssText = "position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:3500;background:#1a1a1a;border:1px solid #444;border-radius:8px;padding:6px 14px;color:#ddd;font-size:12px;pointer-events:none;display:none;white-space:nowrap";
  document.body.appendChild(line);
  let paid: number | null = null; // what was refused before this page opened is not shown again
  setInterval(async () => {
    try {
      const q = await (await fetch("/queue")).json();
      const jobs: any[] = q.queue_running || [];
      // a job refused for money or membership: say so once for each refusal
      const at = q.rh_pay?.at ?? 0;
      if (paid !== null && at !== paid) payError(q.rh_pay.error);
      paid = at;
      line.style.display = jobs.length ? "block" : "none";
      window.dispatchEvent(new CustomEvent("tj-rh-cloud", { detail: jobs.filter((j) => j?.[3]?.rh_state !== "LOCAL").length }));
      const s = jobs[0]?.[3] || {};
      const time = Math.floor((s.rh_seconds || 0) / 60) + ":" + String((s.rh_seconds || 0) % 60).padStart(2, "0");
      line.textContent = s.rh_state === "LOCAL" ? "🖥 이번 생성은 로컬 GPU (RunningHub 불가 항목 포함) " + time : "☁ " + (s.rh_state === "RUNNING" ? "생성 중입니다 " + time : s.rh_state === "SLOTS" ? "자리 기다리는 중" : "대기 중입니다") + (jobs.length > 1 ? " (" + jobs.length + ")" : "");
    } catch { line.style.display = "none"; }
  }, 2000);
}

/** the "backend: ... ⇄" button of the top bar; hides `localWidgets` in RunningHub mode */
export function createBackendSwitch(localWidgets: HTMLElement[]): HTMLElement {
  const btn = document.createElement("button");
  btn.className = "aos-backend-btn shrink-0 h-8 px-3 rounded-md text-xs font-bold text-muted hover:text-text hover:bg-bg2 border border-border transition-colors whitespace-nowrap";
  // points and account type: asked here too, so every page shows them (not only screens with the switch above Generate);
  // the account route is answered by this server in RunningHub-only mode and by the node pack otherwise
  window.addEventListener("tj-rh-points", (e) => { if (isCloud()) btn.textContent = pointsLabel((e as CustomEvent).detail); });
  const ask = () => { if (isCloud()) import("./rhScreen").then((m) => { m.askCoins(0); const c = m.rhCoins(); if (c != null) btn.textContent = pointsLabel(c); }); };
  window.setInterval(ask, 20_000);
  let missing = "";
  window.addEventListener("tj-rh-missing", (e) => { missing = (e as CustomEvent<string>).detail; if (isCloud() && missing) btn.textContent = missing; });
  // without a key the button opens the input box instead of switching
  btn.addEventListener("click", (e) => { if (isCloud() && missing) { e.stopImmediatePropagation(); import("./rhScreen").then((m) => m.openKeyBox()); } });
  const paint = () => {
    btn.textContent = isCloud() ? "☁ 백엔드: RunningHub (포인트 차감) ⇄" : "🖥 백엔드: 로컬 GPU ⇄";
    if (!isCloud()) {
      // with a ComfyUI here the switch above each Generate is the only one; this button is for a computer without it
      fetch("/system_stats").then((r) => { if (r.ok) btn.style.setProperty("display", "none", "important"); }).catch(() => {});
      return startInstallDetect();
    }
    // !important: the phone layout forces the monitor visible with !important
    localWidgets.forEach((w) => w.style.setProperty("display", "none", "important"));
    watchTasks();
    ask();
    guardClicks();
    startInstallDetect(true);
    fetch("/object_info/TJ_H3Reference").then((r) => r.json()).then((d) => { hasAssets = !!d.TJ_H3Reference; lockLocalChoices(document); }).catch(() => {});
    lockLocalChoices(document);
    // characterData too: toggles change their own text; lock() only writes when the state really changes
    new MutationObserver(() => lockLocalChoices(document)).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-on"] });
  };
  asked.then(paint);
  btn.addEventListener("click", async () => {
    const next = isCloud() ? "local" : "cloud";
    // switching costs nothing: points are only charged when something is generated (the button says so)
    try {
      const d = await (await fetch("/aos/cloud/mode", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: next }) })).json();
      if (!d.ok) return toast(d.error);
      location.reload();
    } catch (e) { toast(String(e)); }
  });
  return btn;
}
