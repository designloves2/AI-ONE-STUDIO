// anglePanel.ts — port of ComfyUI-TJ_NODE_STUDIO_ONE/web/qwen2511/ui_angle_qe.js mountAngleLeft (v1.100.0).
// Qwen Image 2.1 mounts this same panel with its own sentence (buildPrompt), api and notice.
import { C, el, BRAND } from "./core";
import { panel, label, select, numberField, row, col } from "../../shared/ui";
import { SAMPLERS, SCHEDULERS } from "../../shared/samplerLists";
import { openImageGalleryPicker } from "../../shared/imageGalleryPicker";
import { createAngleScene, nearestH, nearestV, nearestZ, ANGLE_H_OPTS, ANGLE_V_OPTS, ANGLE_Z_OPTS, type AngleSceneState } from "./angleScene";

interface AnglePanelState extends AngleSceneState { angleCameraImage: string | null; steps: number; cfg: number; sampler: string; scheduler: string }
interface AnglePanelOpts {
  persist: () => void;
  buildPrompt: (h: number, v: number, z: number) => string;
  api: { uploadImage: (f: File, name?: string) => Promise<string>; viewUrl: (f: string, sub?: string, type?: "input" | "output" | "temp", t?: number) => string };
  notice?: string;
}

const withSaved = (list: string[], v: string) => (list.includes(v) ? list : [v, ...list]).map((s) => ({ value: s, label: s }));

export function mountAngleLeft(leftEl: HTMLElement, st: AnglePanelState, { persist, buildPrompt, api, notice }: AnglePanelOpts) {
  const wrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "6px", flexShrink: "0" } });
  leftEl.appendChild(wrap);

  let subject: HTMLImageElement | null = null;
  const promptEl = el("div", { style: { color: "#e91e8c", fontSize: "11px", padding: "7px 9px", background: "rgba(233,30,140,0.07)", border: "1px solid rgba(233,30,140,0.25)", borderRadius: "6px", wordBreak: "break-word", fontFamily: "monospace", minHeight: "28px" } });

  // Value labels + dropdowns
  const val = (color: string) => el("span", { style: { color, fontSize: "12px", fontWeight: "700", fontFamily: "monospace", minWidth: "40px", textAlign: "right" } });
  const hVal = val("#e91e8c"), vVal = val("#00e5c8"), zVal = val("#ffd740");
  const dd = (opts: { label: string; value: number }[], onPick: (v: number) => void) => {
    const s = select(opts.map((o) => ({ value: String(o.value), label: o.label })), String(opts[0].value), (v) => { onPick(Number(v)); update(); }) as HTMLSelectElement;
    return s;
  };
  const hDd = dd(ANGLE_H_OPTS, (v) => { st.angleHorizontal = v; });
  const vDd = dd(ANGLE_V_OPTS, (v) => { st.angleVertical = v; });
  const zDd = dd(ANGLE_Z_OPTS, (v) => { st.angleZoom = v; });

  const scene = createAngleScene(st, () => subject, (axis, v) => {
    if (axis === "h") st.angleHorizontal = Math.round(v);
    else if (axis === "v") st.angleVertical = parseFloat(v.toFixed(1));
    else st.angleZoom = parseFloat(v.toFixed(1));
    update();
  });
  function show() {
    promptEl.textContent = buildPrompt(st.angleHorizontal, st.angleVertical, st.angleZoom);
    hVal.textContent = `${Math.round(st.angleHorizontal)}°`; vVal.textContent = `${st.angleVertical}°`; zVal.textContent = String(st.angleZoom);
    hDd.value = String(nearestH(st.angleHorizontal).value); vDd.value = String(nearestV(st.angleVertical).value); zDd.value = String(nearestZ(st.angleZoom).value);
    scene.draw();
  }
  function update() { persist(); show(); }

  const resetBtn = el("button", { type: "button", text: "↺", title: "Reset", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "14px", padding: "4px 8px", borderRadius: "50%", background: "transparent", color: "#e91e8c", border: "1.5px solid #e91e8c", flexShrink: "0", lineHeight: "1" } });
  resetBtn.addEventListener("click", () => { st.angleHorizontal = 0; st.angleVertical = 0; st.angleZoom = 5; update(); });
  const ctrl = (name: string, color: string, s: HTMLElement, v: HTMLElement, extra?: HTMLElement) =>
    el("div", { style: { display: "flex", alignItems: "center", gap: "6px" } }, [
      el("span", { text: name, style: { color, fontSize: "12px", fontWeight: "700", width: "14px", flexShrink: "0" } }),
      el("div", { style: { flex: "1", minWidth: "0" } }, [s]), v, ...(extra ? [extra] : []),
    ]);

  // Source image: double-click / drop on the scene, the hint below it, or the gallery
  function loadSubject(name: string) {
    const im = new Image();
    im.onload = () => { if (st.angleCameraImage !== name) return; subject = im; scene.draw(); };
    im.src = api.viewUrl(name, "", "input", Date.now());
  }
  const HINT = "Double-click or drag image onto scene";
  const hint = el("div", { text: HINT, style: { textAlign: "center", fontSize: "10px", color: C.muted, marginTop: "2px", cursor: "pointer" } });
  function setImage(name: string) { st.angleCameraImage = name; persist(); loadSubject(name); }
  async function upload(f: File) {
    hint.textContent = "Uploading…";
    try { setImage(await api.uploadImage(f, f.name)); hint.textContent = HINT; }
    catch (e: any) { hint.textContent = "Upload failed: " + (e.message || e); }
  }
  const fileInp = el("input", { type: "file", accept: "image/*", style: { display: "none" } }) as HTMLInputElement;
  fileInp.addEventListener("change", () => { const f = fileInp.files?.[0]; if (f) void upload(f); fileInp.value = ""; });
  hint.addEventListener("click", () => fileInp.click());
  scene.el.addEventListener("dblclick", () => fileInp.click());
  scene.el.addEventListener("dragover", (e) => { e.preventDefault(); scene.el.style.outline = "2px solid #e91e8c"; });
  scene.el.addEventListener("dragleave", () => { scene.el.style.outline = ""; });
  scene.el.addEventListener("drop", (e) => { e.preventDefault(); scene.el.style.outline = ""; const f = e.dataTransfer?.files?.[0]; if (f) void upload(f); });
  const galleryBtn = el("div", { text: "🖼 Load from gallery", style: { textAlign: "center", fontSize: "10px", color: BRAND, marginTop: "2px", cursor: "pointer" } });
  galleryBtn.addEventListener("click", () => openImageGalleryPicker((name) => setImage(name), undefined, { assets: true }));

  wrap.append(fileInp, el("div", { style: { background: C.bg1, borderRadius: "10px", padding: "8px", border: `1px solid ${C.border}` } }, [
    promptEl,
    el("div", { style: { height: "5px" } }),
    scene.el,
    el("div", { style: { display: "flex", flexDirection: "column", gap: "5px", padding: "5px 0 2px" } }, [
      ctrl("H", "#e91e8c", hDd, hVal), ctrl("V", "#00e5c8", vDd, vVal), ctrl("Z", "#ffd740", zDd, zVal, resetBtn),
    ]),
    hint, galleryBtn,
  ]));

  wrap.appendChild(panel([
    row([
      col([label("Steps"), numberField(st.steps, (v) => { st.steps = Math.max(1, Math.round(v) || 1); persist(); }, 1)]),
      col([label("CFG"), numberField(st.cfg, (v) => { st.cfg = Math.max(0, v || 0); persist(); }, 0.1)]),
    ]),
    row([
      col([label("Sampler"), select(withSaved(SAMPLERS, st.sampler || "euler"), st.sampler || "euler", (v) => { st.sampler = v; persist(); })]),
      col([label("Scheduler"), select(withSaved(SCHEDULERS, st.scheduler || "simple"), st.scheduler || "simple", (v) => { st.scheduler = v; persist(); })]),
    ]),
  ]));
  wrap.appendChild(el("div", { text: notice || "⚠ Angle LoRA is required for best results. Assign the Camera Angle LoRA in ⚙ Settings.", style: { color: "#FFD700", fontSize: "11px", fontWeight: "600", padding: "6px 8px", background: "rgba(255,215,0,0.08)", border: "1px solid rgba(255,215,0,0.3)", borderRadius: "6px" } }));

  show();
  if (st.angleCameraImage) loadSubject(st.angleCameraImage);
}
