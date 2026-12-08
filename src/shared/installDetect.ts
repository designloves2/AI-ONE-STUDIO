// installDetect.ts — local ComfyUI mode: a choice whose node pack is missing is greyed out with "설치 필요: <node>"
// (node web/shared/install_detect.js and needNodes/upscaleNeed of one_node_minimax_h3.js). Nothing saved is changed:
// only picking it is blocked. Not used with the RunningHub backend. An element can also name its need in data-need.
import { ATTN_BACKENDS, ATTN_FORWARDS, BLOCK_CACHES, turboModesFor } from "../tools/minimax_h3/core";

const SEEDVR2 = ["SeedVR2LoadDiTModel", "SeedVR2LoadVAEModel", "SeedVR2VideoUpscaler"];
// route -> button text (upper case, leading icon dropped) -> node classes it needs.
// The image tools' Upscale tab also holds VOSR here, so only the SeedVR2 method button is locked, not the tab.
const BUTTONS: Record<string, Record<string, string[]>> = {
  krea2: { "IDENTITY EDIT": ["Krea2EditModelPatch", "Krea2EditGroundedEncode"], "ENHANCE OFF": ["TJ_EnhancedKSampler"], SEEDVR2 },
  zimage: { CONTROLNET: ["AIO_Preprocessor"], "FACE REDRAW": ["FaceDetailer", "UltralyticsDetectorProvider"], SEEDVR2 },
  anima: { "DEPTH CONTROL": ["DepthAnythingV2Preprocessor"], SEEDVR2 },
  qwen21: { OUTPAINT: ["ImagePadKJ"], SEEDVR2 },
  qwen2511: { OUTPAINT: ["ImagePadKJ"], SEEDVR2 },
  klein: { OUTPAINT: ["ImagePadKJ"], SEEDVR2 },
  sdxl: { SEEDVR2 },
};
// dropdown entries: [text before " — ", needed classes]
const OPTIONS: [RegExp, string[]][] = [
  [/^RTX VSR/, ["RTXVideoSuperResolution"]],
  [/^FlashVSR( VSR)?$/, ["FlashVSRInitPipe", "FlashVSRNodeAdv"]],
  [/^ReCaVSR$/, ["ReCaVSRLoader", "ReCaVSRUpscale"]],
  [/^RelayVSR$/, ["RelayVSRConditioning", "VSRDecode"]],
];
const h3Options = (): [string, string][] =>
  [...ATTN_BACKENDS, ...ATTN_FORWARDS, ...BLOCK_CACHES, ...turboModesFor("t2v"), ...turboModesFor("reference"), { label: "One-Take (latent)", node: "TJ_H3_LatentContinuation" }]
    .filter((o: any) => o.node).map((o: any) => [o.label, o.node]);

/** marks the node classes a control needs */
export function needs<T extends HTMLElement>(names: string, el: T): T { el.dataset.need = names; return el; }

const known = new Map<string, boolean | null>(); // class -> installed; null = asking or unknown
function missing(names: string[]): string[] {
  for (const n of names) {
    if (known.has(n)) continue;
    known.set(n, null);
    fetch(`/object_info/${n}`).then(async (r) => {
      if (!r.ok) return;
      known.set(n, !!(await r.json())[n]);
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
const why = (names: string[]) => { const m = missing(names); return m.length ? "설치 필요: " + m.join(", ") : ""; };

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
    if (!reason) return;
    o.dataset.needText = o.textContent || "";
    o.disabled = true;
    o.textContent += " — " + reason;
  });
}

let timer = 0;
function later() { clearTimeout(timer); timer = window.setTimeout(mark, 150); }

export function startInstallDetect() {
  const style = document.createElement("style");
  style.textContent = "[data-need-install]{opacity:.4!important;cursor:not-allowed!important}";
  document.head.appendChild(style);
  document.addEventListener("click", (e) => {
    const locked = (e.target as HTMLElement).closest?.<HTMLElement>("[data-need-install]");
    if (!locked) return;
    e.preventDefault(); e.stopImmediatePropagation(); alert(locked.dataset.needInstall);
  }, true);
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true, characterData: true });
  later();
}
