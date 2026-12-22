// installDetect.ts — local ComfyUI mode: a choice whose node pack is missing is greyed out with "설치 필요: <node>"
// (node web/shared/install_detect.js and needNodes/upscaleNeed of one_node_minimax_h3.js). Nothing saved is changed:
// only picking it is blocked. An element can also name its need in data-need.
// With the RunningHub backend only the local-only items (RH_LOCAL) are checked: installed here = a flat green dot in
// the list (that job runs on this computer's GPU), missing = greyed out (node SPEC_RELAY_V1_76_0).
import { ATTN_BACKENDS, ATTN_FORWARDS, BLOCK_CACHES, H3_OPTIMIZERS, turboModesFor } from "../tools/minimax_h3/core";
import { rhOn } from "./rhScreen";

const RH_LOCAL = /^(TJ_H3_|TJ_H3Reference$|TJLatentUpscaleTiledMP$|TJ_SkinRetouch$|TJ_MotionSmooth$|TJ_FilmGrain$|ReCaVSR|TaoMate|CodecOPSD|Krea2EfficientEdit$|MiniMaxH3RefMod|TJ_NODE_Krea2UnetLoaderGGUF$|ApplyMiniMaxH3FirstBlockCache$|H3SparseAttention$)/;
const LOCAL = "Local Backend";
let cloud = false;
const SEEDVR2 = ["SeedVR2LoadDiTModel", "SeedVR2LoadVAEModel", "SeedVR2VideoUpscaler"];
// route -> button text (upper case, leading icon dropped) -> node classes it needs.
// The UPSCALE tab also holds Kandinsky and VOSR, so only the SeedVR2 method button is locked.
const BUTTONS: Record<string, Record<string, string[]>> = {
  krea2: { EDIT: ["Krea2EfficientEdit", "Krea2EditModelPatch", "Krea2EditGroundedEncode"], "IDENTITY EDIT": ["Krea2EditModelPatch", "Krea2EditGroundedEncode"], "ENHANCE OFF": ["TJ_EnhancedKSampler"] },
  zimage: { CONTROLNET: ["AIO_Preprocessor"], "FACE REDRAW": ["FaceDetailer", "UltralyticsDetectorProvider"] },
  anima: { "DEPTH CONTROL": ["DepthAnythingV2Preprocessor"] },
  qwen21: { OUTPAINT: ["ImagePadKJ"] },
  qwen2511: { OUTPAINT: ["ImagePadKJ"] },
  klein: { OUTPAINT: ["ImagePadKJ"] },
  upscale: { SEEDVR2 },
};
// dropdown entries: [text before " — ", needed classes]
const OPTIONS: [RegExp, string[]][] = [
  [/^RTX VSR/, ["RTXVideoSuperResolution"]],
  [/^FlashVSR( VSR)?$/, ["FlashVSRInitPipe", "FlashVSRNodeAdv"]],
  [/^ReCaVSR$/, ["ReCaVSRLoader", "ReCaVSRUpscale"]],
  [/^TaoMate-RefVSR$/, ["TaoMateUpsamplerLoader", "TaoMateVSRPrepare", "TaoMateVSRSampling"]],
  [/^RelayVSR$/, ["RelayVSRConditioning", "VSRDecode"]],
];
const h3Options = (): [string, string][] =>
  [...ATTN_BACKENDS, ...ATTN_FORWARDS, ...BLOCK_CACHES, ...H3_OPTIMIZERS, ...turboModesFor("t2v"), ...turboModesFor("reference"), { label: "One-Take (latent)", node: "TJ_H3_LatentContinuation" }]
    .filter((o: any) => o.node).map((o: any) => [o.label, o.node]);

/** marks the node classes a control needs */
export function needs<T extends HTMLElement>(names: string, el: T): T { el.dataset.need = names; return el; }

const known = new Map<string, boolean | null>(); // class -> installed; null = asking or unknown
// RunningHub with this computer's ComfyUI gone: the green-dot items keep the dot and cannot be picked
let dead = false;
function missing(names: string[]): string[] {
  for (const n of names) {
    if (known.has(n) || (dead && RH_LOCAL.test(n))) continue;
    known.set(n, null);
    fetch(`/object_info/${n}`).then(async (r) => {
      if (!r.ok) return;
      const there = !!(await r.json())[n];
      if (dead && RH_LOCAL.test(n)) { known.delete(n); return; } // the answer of a dead backend says nothing
      known.set(n, there);
      later();
    }).catch(() => {});
  }
  return names.filter((n) => known.get(n) === false);
}

function lock(el: HTMLElement, why: string) {
  if (!!why === !!el.dataset.needInstall) return;
  if (why) { el.dataset.needInstall = why; el.dataset.needTitle = el.title; el.title = why; }
  else { el.title = el.dataset.needTitle || ""; delete el.dataset.needInstall; }
}
const why = (names: string[]) => { const m = missing(cloud ? names.filter((n) => RH_LOCAL.test(n)) : names); return m.length ? "설치 필요: " + m.join(", ") : ""; };

function mark() {
  const route = location.hash.replace(/^#\/?/, "").split(/[/?]/)[0];
  const rules = BUTTONS[route];
  if (rules) document.querySelectorAll("button").forEach((b) => {
    const names = rules[(b.textContent || "").trim().replace(/^[^A-Za-z]+/, "").toUpperCase()];
    if (names) lock(b, why(names));
  });
  document.querySelectorAll<HTMLElement>("[data-need]:not(select)").forEach((el) => lock(el, why(el.dataset.need!.split(","))));
  const h3 = route === "minimax_h3" ? h3Options() : [];
  document.querySelectorAll("option").forEach((o) => {
    if (o.dataset.needText) return;
    const text = (o.textContent || "").split(" — ")[0];
    const need = o.parentElement?.dataset.need;
    const names = need && o.value !== "none" ? need.split(",") : OPTIONS.find(([re]) => re.test(text))?.[1] ?? h3.filter(([l]) => l === text).map(([, n]) => n);
    const reason = names.length ? why(names) : "";
    // Resize "Ratio" and the H3 latent upscale of Postprocess run as a whole job on this computer
    const byName = route === "minimax_h3" && ((/^Ratio( \(centre crop\))?$/.test(text) && !(cloud && missing(["TJ_H3Reference"]).length)) || (!cloud && text === "Latent Upscale (Use H3)"));
    if ((cloud || rhOn()) && !reason && (!o.disabled || o.dataset.localOff) && (byName || names.some((n) => RH_LOCAL.test(n) && (dead || known.get(n))))) {
      if (o.title !== LOCAL) { o.dataset.ownTitle = o.title; o.title = LOCAL; }
    } else if (o.title === LOCAL) o.title = o.dataset.ownTitle || "";
    if (dead && o.title === LOCAL) { o.disabled = true; o.dataset.localOff = "1"; }
    else if (o.dataset.localOff) { o.disabled = false; delete o.dataset.localOff; }
    if (!reason) return;
    o.dataset.needText = o.textContent || "";
    o.disabled = true;
    o.textContent += " — " + reason;
  });
}

// A native <select> cannot draw a dot beside one entry, so a list that has "Local Backend" entries is drawn here when
// opened. The closed box and the change event stay the select's own.
function openDotList(select: HTMLSelectElement) {
  const rect = select.getBoundingClientRect(), css = getComputedStyle(select);
  const shade = document.createElement("div");
  shade.style.cssText = "position:fixed;inset:0;z-index:100000";
  const list = document.createElement("div");
  list.style.cssText = `position:fixed;left:${rect.left}px;min-width:${rect.width}px;max-height:45vh;overflow:auto;background:${css.backgroundColor};` +
    `color:${css.color};border:1px solid #555;border-radius:6px;padding:3px 0;font:${css.fontSize} ${css.fontFamily};box-shadow:0 6px 20px rgba(0,0,0,.6)`;
  if (rect.bottom > window.innerHeight * 0.55) list.style.bottom = `${window.innerHeight - rect.top}px`;
  else list.style.top = `${rect.bottom}px`;
  for (const o of Array.from(select.options)) {
    const row = document.createElement("div");
    row.textContent = o.textContent;
    row.title = o.title;
    row.style.cssText = "display:flex;align-items:center;gap:8px;padding:4px 10px;white-space:nowrap;" +
      (o.disabled ? "opacity:.4;cursor:not-allowed;" : "cursor:pointer;") + (o.selected ? "background:rgba(255,255,255,.12);" : "");
    if (o.title === LOCAL) {
      const dot = document.createElement("span");
      dot.style.cssText = "flex-shrink:0;width:.6em;height:.6em;border-radius:50%;background:#9be15d";
      row.appendChild(dot);
    }
    if (!o.disabled) {
      row.onmouseenter = () => { row.style.filter = "brightness(1.5)"; };
      row.onmouseleave = () => { row.style.filter = ""; };
      row.onclick = () => { shade.remove(); if (select.value !== o.value) { select.value = o.value; select.dispatchEvent(new Event("change", { bubbles: true })); } };
    }
    list.appendChild(row);
  }
  shade.onpointerdown = (e) => { if (e.target === shade) shade.remove(); };
  shade.appendChild(list);
  document.body.appendChild(shade);
}

let timer = 0;
function later() { clearTimeout(timer); timer = window.setTimeout(mark, 150); }

/** RunningHub with this computer's ComfyUI not answering; "tj-local-changed" says it flipped */
export const localDead = () => dead;
declare global { interface WindowEventMap { "tj-local-changed": Event } }
function setDead(next: boolean) {
  if (next === dead) return;
  dead = next;
  document.documentElement.toggleAttribute("data-local-dead", dead);
  for (const n of [...known.keys()]) if (RH_LOCAL.test(n)) known.delete(n); // ask again
  document.querySelectorAll("option").forEach((o) => {
    if (!o.dataset.needText) return;
    o.textContent = o.dataset.needText; o.disabled = false; delete o.dataset.needText;
  });
  later();
  window.dispatchEvent(new Event("tj-local-changed"));
}
async function probe() {
  if (!cloud && !rhOn()) return setDead(false);
  try {
    // in the server's RunningHub mode /system_stats is answered by the web server itself
    const r = await fetch(cloud ? "/aos/cloud/local" : "/system_stats", { signal: AbortSignal.timeout(6000) });
    setDead(!(r.ok && (!cloud || (await r.json()).alive)));
  } catch { setDead(true); }
}

export function startInstallDetect(rh = false) {
  cloud = rh;
  document.addEventListener("mousedown", (e) => {
    const select = (e.target as HTMLElement).closest?.("select");
    if (!select || select.disabled || !Array.from(select.options).some((o) => o.title === LOCAL)) return;
    e.preventDefault();
    openDotList(select);
  }, true);
  const style = document.createElement("style");
  // a box that is already switched on stays clickable, so it can be switched off
  style.textContent = "[data-need-install]{opacity:.4!important;cursor:not-allowed!important}" +
    "html[data-local-dead] [data-local-box]{opacity:.4!important}" +
    "html[data-local-dead] [data-local-box]:not(details),html[data-local-dead] [data-local-box] :is(input,select,textarea,button):not(:checked)," +
    "html[data-local-dead] [data-local-box] label:not(:has(:checked)){pointer-events:none}";
  document.head.appendChild(style);
  document.addEventListener("click", (e) => {
    const locked = (e.target as HTMLElement).closest?.<HTMLElement>("[data-need-install]");
    if (!locked) return;
    e.preventDefault(); e.stopImmediatePropagation(); alert(locked.dataset.needInstall);
  }, true);
  window.addEventListener("tj-rh-changed", () => { void probe(); later(); });
  window.setInterval(() => void probe(), 5000);
  void probe();
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true, characterData: true });
  later();
}
