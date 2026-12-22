// view.ts — Image Studio ONE's UPSCALE tab (node web/upscale/studio_upscale.js): one place for every image upscale
// method, its own output folder, its own gallery, and the settings of each run saved with the picture.
// The node keeps the pane alive; the web redraws a screen on every visit, so state and the running job live here.
import {
  C, el, clear, BRAND, SEEDVR2_ATTN_MODES, SEEDVR2_COLOR_MODES, METHODS, META_KEYS, SUBFOLDER,
  loadState, saveState, defaultState, metaLine, buildUpscaleTabGraph, KD_CLOUD_MODELS, KD_VAE, type UpscaleState, type UpscaleKind,
} from "./core";
import * as api from "./api";
import { queuePrompt } from "../krea2/comfyClient";
import { createGrainControl, applyGrain } from "../../shared/filmGrain";
import { switchStrip } from "../../shared/switchStrip";
import { rhMaybe, rhDone, rhOn, mountRhSwitch } from "../../shared/rhScreen";
import { isCloud } from "../../shared/cloudMode";
import { viewListener } from "../../shared/viewScope";
import { createGalleryOverlay } from "../krea2/galleryOverlay";
import { registerQueueScreen } from "../../shared/studioQueue";
import { openGallery, previewSendRow, registerImageScreen } from "../../shared/unifiedGallery";
import { openImageGalleryPicker } from "../../shared/imageGalleryPicker";
import { createCompareView, type ZoomView } from "../../shared/panZoom";
import { mountVosrPanel } from "../../shared/vosrUpscale";
import { getComfyBase } from "../../shared/comfyBase";
import { panel, label, col, iconBtn } from "../../shared/ui";

let state: UpscaleState | null = null;
// the three methods can be compared on the same spot: one zoom / bar position for all of them
const zoom: ZoomView = { split: 50 };
let job: { start: number; pct: string } | null = null;
let lastStatus = "";
let screen: { paint: () => void } | null = null; // the screen now drawn

const info: Record<string, Promise<any>> = {};
function nodeInfo(cls: string) {
  info[cls] ??= fetch(`${getComfyBase()}/object_info/${cls}`, { credentials: "include" })
    .then((r) => r.json()).then((d) => d[cls]?.input?.required || null)
    .catch(() => null)
    .then((v) => { if (!v) delete info[cls]; return v; });
  return info[cls];
}
const choices = (spec: any): string[] => (spec ? (Array.isArray(spec[0]) ? spec[0] : spec[1]?.options || []) : []);
const sizeOf = (url: string) => new Promise<[number, number]>((res) => {
  const i = new Image();
  i.onload = () => res([i.naturalWidth, i.naturalHeight]);
  i.onerror = () => res([0, 0]);
  i.src = url;
});

const onRunningHub = () => isCloud() || rhOn("upscale");

async function run(s: UpscaleState) {
  if (job) return;
  let graph: Record<string, any>;
  try { graph = applyGrain(buildUpscaleTabGraph(s, onRunningHub()), s); } catch (e: any) { lastStatus = e.message; screen?.paint(); return; }
  const snap: any = { ...s }, t0 = Date.now();
  const rh = rhOn("upscale"); // read once: moving to another screen must not change where this run goes
  const mine = (job = { start: t0, pct: "" });
  lastStatus = "";
  screen?.paint();
  try {
    // RunningHub, or this computer (switch off / only it can run the graph)
    const done = (await rhMaybe(graph, "upscale", rh)) ?? await queuePrompt(graph, { local: true, onProgress: (v, m) => { mine.pct = `· ${Math.round((v / m) * 100)}%`; } });
    const im = (Object.values(done.byNode).find((o: any) => o.images?.length) as any)?.images[0];
    if (!im) throw new Error("no image returned");
    const seconds = Math.round((Date.now() - t0) / 1000);
    const [[w, h], [sw, sh]] = await Promise.all([
      sizeOf(api.viewUrl(im.filename, im.subfolder || "", "output")),
      sizeOf(api.viewUrl(snap.upscaleImage, "", "input")),
    ]);
    const meta: any = { mode: "upscale", method: snap.upscaleMethod, upscaleImage: snap.upscaleImage, sourceWidth: sw, sourceHeight: sh, width: w, height: h, seconds, date: new Date().toISOString() };
    for (const k of META_KEYS[snap.upscaleMethod as UpscaleKind]) meta[k] = snap[k];
    await api.saveMeta(im.filename, im.subfolder || "", meta);
    (s.results ||= {})[snap.upscaleMethod as UpscaleKind] = { source: snap.upscaleImage, filename: im.filename, subfolder: im.subfolder || "", meta };
    saveState(s);
  } catch (e: any) {
    lastStatus = e.message === "cancelled" ? "Stopped." : `Error: ${e.message || e}`;
  } finally {
    rhDone("upscale");
    job = null;
    screen?.paint();
  }
}

export function renderUpscale(container: HTMLElement) {
  clear(container);
  // read the saved state again unless a run still writes into it (the gallery page may have sent a picture)
  if (!job || !state) state = defaultState(loadState());
  const s = state;
  const persist = () => saveState(s);

  if (!document.getElementById("aos-upscale-css")) {
    const st = document.createElement("style"); st.id = "aos-upscale-css";
    st.textContent = "@media (max-width:767px){.aos-up-body{flex-direction:column;overflow-y:auto}.aos-up-left{width:100%!important;flex-shrink:0}.aos-up-settings{flex:none!important;overflow:visible!important}.aos-up-right{flex:none!important;height:75vh}}";
    document.head.append(st);
  }
  const root = el("div", { style: { position: "relative", width: "100%", height: "100%", minHeight: "0", display: "flex", flexDirection: "column", gap: "8px", padding: "10px", boxSizing: "border-box", background: C.bg0 } });
  container.appendChild(root);
  const subBar = el("div", { style: { display: "flex", alignItems: "center", gap: "6px", flexShrink: "0" } });
  subBar.append(el("div", { text: "UPSCALE", style: { flex: "1", color: "#fff", fontSize: "13px", fontWeight: "700" } }), iconBtn("🖼", "Gallery", () => openGallery("upscale")));
  const body = el("div", { class: "aos-up-body", style: { flex: "1", minHeight: "0", display: "flex", gap: "10px" } });
  const left = el("div", { class: "aos-up-left", style: { width: "330px", flexShrink: "0", display: "flex", flexDirection: "column", gap: "6px", minHeight: "0" } });
  // the settings scroll; the run buttons stay at the bottom of the left column, as on the generate screens
  const settings = el("div", { class: "aos-up-settings", style: { flex: "1", minHeight: "0", display: "flex", flexDirection: "column", gap: "6px", overflowY: "auto", scrollbarWidth: "thin" } });
  left.append(settings);
  const right = el("div", { class: "aos-up-right", style: { flex: "1", minWidth: "0", display: "flex", flexDirection: "column", gap: "8px" } });
  body.append(left, right);
  root.append(subBar, body);

  const inputCss = { background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "5px 7px", fontSize: "12px", fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
  const line = (text: string, control: HTMLElement, tip?: string) => {
    const t = el("div", { text, style: { flex: "1", fontSize: "12px", color: C.text } });
    if (tip) { t.title = tip; t.style.cursor = "help"; }
    return el("div", { style: { display: "flex", alignItems: "center", gap: "8px" } }, [t, control]);
  };
  const numRow = (text: string, key: keyof UpscaleState, min: number, max: number, step: number, tip?: string) => {
    const i = el("input", { type: "number", min, max, step, style: { ...inputCss, width: "80px" } }) as HTMLInputElement;
    i.value = String(s[key]);
    i.addEventListener("input", () => { const v = parseFloat(i.value); if (Number.isFinite(v)) { (s as any)[key] = v; persist(); } });
    return line(text, i, tip);
  };
  // a saved value that is no longer in the list stays visible (and the run then says what is missing)
  const combo = (key: keyof UpscaleState, options: string[], placeholder?: string, width = "100%") => {
    const sel = el("select", { style: { ...inputCss, width } }) as HTMLSelectElement;
    const opts = [...options];
    if (placeholder) opts.unshift("");
    const cur = String(s[key] ?? "");
    if (cur && !opts.includes(cur)) opts.push(cur);
    for (const o of opts) sel.appendChild(el("option", { value: o, text: o || placeholder }));
    sel.value = cur;
    sel.addEventListener("change", () => { (s as any)[key] = sel.value; persist(); });
    return sel;
  };
  const box = (title: string, ...kids: HTMLElement[]) => panel([label(title), ...kids]);
  const note = (text: string, color: string = C.muted, size = "10px") => el("div", { text, style: { fontSize: size, color } });

  // ── source ───────────────────────────────────────────────────────────────
  const drop = el("div", { style: { height: "200px", border: `2px dashed ${C.border}`, borderRadius: "8px", position: "relative", cursor: "pointer", background: C.bg2, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" } });
  const fileIn = el("input", { type: "file", accept: "image/*", style: { display: "none" } }) as HTMLInputElement;
  const thumb = el("img", { style: { maxWidth: "100%", maxHeight: "100%", display: "none" } }) as HTMLImageElement;
  const hint = el("div", { text: "Click or drag to upload", style: { color: C.muted, fontSize: "11px" } });
  const smallCss = { position: "absolute", zIndex: "3", background: "rgba(0,0,0,0.7)", color: "#fff", border: "none", borderRadius: "4px", width: "22px", height: "22px", cursor: "pointer", fontSize: "12px", padding: "0" };
  const removeBtn = el("button", { type: "button", text: "✕", title: "Remove", style: { ...smallCss, top: "4px", right: "4px" } });
  const pickBtn = el("button", { type: "button", text: "🖼", title: "Pick from gallery", style: { ...smallCss, bottom: "4px", left: "4px" } });
  drop.append(hint, thumb, fileIn, removeBtn, pickBtn);
  const showThumb = () => {
    const has = !!s.upscaleImage;
    if (has) thumb.src = api.viewUrl(s.upscaleImage!, "", "input");
    thumb.style.display = has ? "block" : "none";
    removeBtn.style.display = has ? "block" : "none";
    hint.style.display = has ? "none" : "";
    hint.textContent = "Click or drag to upload";
  };
  const newSource = () => { Object.assign(zoom, { z: 1, px: 0, py: 0 }); lastStatus = ""; showResult(); };
  const setImage = (name: string | null) => { s.upscaleImage = name; persist(); showThumb(); newSource(); };
  const upload = async (f: File) => {
    hint.style.display = ""; hint.textContent = "Uploading…";
    try { setImage(await api.uploadImage(f, f.name)); } catch (e: any) { hint.textContent = "Upload failed: " + (e.message || e); }
  };
  drop.addEventListener("click", () => fileIn.click());
  fileIn.addEventListener("click", (e) => e.stopPropagation());
  fileIn.addEventListener("change", () => { const f = fileIn.files?.[0]; if (f) void upload(f); fileIn.value = ""; });
  drop.addEventListener("dragover", (e) => e.preventDefault());
  drop.addEventListener("drop", (e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f?.type.startsWith("image/")) void upload(f); });
  removeBtn.addEventListener("click", (e) => { e.stopPropagation(); setImage(null); });
  pickBtn.addEventListener("click", (e) => { e.stopPropagation(); openImageGalleryPicker((name) => setImage(name), undefined, { assets: true }); });

  // ── method tabs ──────────────────────────────────────────────────────────
  const tabs = el("div", { style: { display: "flex", gap: "4px", flexShrink: "0" } });
  const tabBtn = {} as Record<UpscaleKind, HTMLButtonElement>;
  const methodBody = el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } });
  for (const m of METHODS) {
    const b = el("button", { type: "button", text: m.label }) as HTMLButtonElement;
    b.addEventListener("click", () => { s.upscaleMethod = m.key; persist(); lastStatus = ""; void paintMethod(); showResult(); });
    tabBtn[m.key] = b; tabs.appendChild(b);
  }
  settings.append(box("Source Image", drop), tabs, methodBody);

  const builders: Record<UpscaleKind, (into: HTMLElement) => void | Promise<void>> = {
    async kandinsky(into) {
      const [load, vaeLoad] = await Promise.all([nodeInfo("KandinskyImageSRLoader"), nodeInfo("VAELoader")]);
      const cloud = onRunningHub();
      if (!load && !cloud) { into.appendChild(box("Kandinsky ImageSR 2.0", note("⚠ ComfyUI-KandinskySR 노드가 없습니다. install_requirements를 실행하고 ComfyUI를 재시작하세요.", "#ffb347", "11px"))); return; }
      let models = choices(load?.model);
      const vaes = choices(vaeLoad?.vae_name);
      if (cloud) models = [...new Set([...models, ...KD_CLOUD_MODELS])];
      // a value saved by the earlier node (a bundle folder) is not a model file
      if (s.kdModel && !s.kdModel.endsWith(".safetensors")) s.kdModel = "";
      if (!s.kdModel && models.length === 1) s.kdModel = models[0];
      if (!s.kdVae && vaes.includes(KD_VAE)) s.kdVae = KD_VAE;
      if (s.kdScale !== "x4") s.kdScale = "x2";
      persist();
      into.appendChild(box("Kandinsky ImageSR 2.0",
        col([label("Model"), combo("kdModel", models, "— select —")]),
        col([label("VAE"), combo("kdVae", vaes, cloud && !vaes.length ? KD_VAE : "— select —")]),
        line("Scale", combo("kdScale", ["x2", "x4"], undefined, "80px")),
        numRow("Creativity (0–8)", "kdCreativity", 0, 8, 1, "낮을수록 원본 그대로, 높을수록 디테일을 새로 만듭니다. 기본 4."),
        note("Models → models/diffusion_models/kandinsky-sr/")));
    },
    vosr(into) {
      into.appendChild(mountVosrPanel(s as any, persist));
    },
    async seedvr2(into) {
      const d = await api.getSeedVR2Models();
      const models = (d.models || []).filter((x) => x !== "none");
      into.append(
        box("SeedVR2 Models",
          col([label("DiT Model"), combo("upscaleDitModel", ["none", ...models])]),
          col([label("VAE Model"), combo("upscaleVaeModel", ["none", ...models])]),
          note("Models → models/SEEDVR2/")),
        box("Settings",
          numRow("Resolution (short edge)", "upscaleResolution", 16, 16384, 2),
          numRow("Max Resolution", "upscaleMaxResolution", 0, 16384, 2),
          numRow("Batch Size (4n+1)", "upscaleBatchSize", 1, 64, 4),
          numRow("Blocks to Swap", "upscaleBlocksToSwap", 0, 36, 1),
          col([label("Attention Mode"), combo("upscaleAttentionMode", SEEDVR2_ATTN_MODES)]),
          col([label("Color Correction"), combo("upscaleColorCorrection", SEEDVR2_COLOR_MODES)]),
          col([label("Offload Device"), combo("upscaleOffloadDevice", ["cpu", "cuda:0"])]),
          numRow("Input Noise Scale", "upscaleInputNoiseScale", 0, 1, 0.01),
          numRow("Latent Noise Scale", "upscaleLatentNoiseScale", 0, 1, 0.01),
          numRow("Seed", "seed", 0, 4294967295, 1)));
    },
  };
  let paintSeq = 0;
  async function paintMethod() {
    const key: UpscaleKind = builders[s.upscaleMethod] ? s.upscaleMethod : "kandinsky";
    s.upscaleMethod = key;
    for (const [k, b] of Object.entries(tabBtn)) {
      const on = k === key;
      b.style.cssText = `flex:1;cursor:pointer;font-family:inherit;font-size:11px;padding:7px 2px;border-radius:6px;font-weight:${on ? 700 : 400};border:1px solid ${on ? BRAND : C.border};background:${on ? BRAND : C.bg2};color:${on ? "#fff" : C.text};`;
    }
    const seq = ++paintSeq, into = el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } });
    await builders[key](into);
    if (seq === paintSeq) { clear(methodBody); methodBody.appendChild(into); }
  }

  // ── result side ──────────────────────────────────────────────────────────
  const view = el("div", { style: { flex: "1", minHeight: "0", position: "relative", background: "#000", border: `1px solid ${C.border}`, borderRadius: "10px", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" } });
  const sendWrap = el("div", { style: { flexShrink: "0" } });
  const status = el("div", { style: { fontSize: "12px", color: C.muted, minHeight: "16px", flexShrink: "0" } });
  const runBtn = el("button", { type: "button", text: "▶ Upscale", style: { flex: "1", cursor: "pointer", fontFamily: "inherit", fontSize: "14px", fontWeight: "700", padding: "10px", borderRadius: "8px", border: "none", background: BRAND, color: "#fff" } }) as HTMLButtonElement;
  const stopBtn = el("button", { type: "button", text: "■ Stop", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "10px 16px", borderRadius: "8px", border: "none", background: "#7a1f1f", color: "#fff", display: "none" } }) as HTMLButtonElement;
  right.append(view, sendWrap, status);
  left.append(switchStrip(createGrainControl(s, { persist })));   // optional film grain on the upscaled picture
  left.append(el("div", { style: { display: "flex", gap: "8px", flexShrink: "0" } }, [runBtn, stopBtn]));

  // Each method keeps its own result: switching the method tab shows that one against the source
  const shownResult = () => {
    const r = s.results?.[s.upscaleMethod];
    return r && s.upscaleImage && r.source === s.upscaleImage ? r : null;
  };
  sendWrap.appendChild(previewSendRow("upscale", shownResult));
  function showResult() {
    for (const m of METHODS) tabBtn[m.key].textContent = s.upscaleImage && s.results?.[m.key]?.source === s.upscaleImage ? `${m.label} ●` : m.label;
    const r = shownResult();
    clear(view);
    if (!r) {
      if (s.upscaleImage) view.appendChild(el("img", { src: api.viewUrl(s.upscaleImage, "", "input"), style: { position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "contain" } }));
      else view.appendChild(el("div", { text: "Upscale 할 이미지를 왼쪽에 넣으세요", style: { color: C.muted, fontSize: "12px" } }));
      if (!job) status.textContent = lastStatus;
      return;
    }
    const compare = createCompareView(api.viewUrl(r.source, "", "input"), api.viewUrl(r.filename, r.subfolder, "output"), BRAND, zoom);
    const tag = (text: string, side: "left" | "right") => el("div", { text, style: { position: "absolute", top: "8px", [side]: "8px", zIndex: "11", padding: "2px 8px", borderRadius: "4px", background: "rgba(0,0,0,.65)", color: "#fff", fontSize: "11px", pointerEvents: "none" } });
    // the labels sit beside the viewer, not inside it: adding a child to the viewer would reset its zoom
    view.append(compare, tag("Before", "left"), tag(`After · ${METHODS.find((m) => m.key === s.upscaleMethod)!.label}`, "right"));
    if (!job) status.textContent = lastStatus || `✓ ${metaLine(r.meta)} — output/${r.subfolder}/${r.filename}`;
  }
  const paintRunning = () => {
    runBtn.textContent = job ? "Upscaling…" : "▶ Upscale";
    runBtn.disabled = !!job;
    stopBtn.style.display = job ? "" : "none";
    if (job) status.textContent = `Running… ${Math.round((Date.now() - job.start) / 1000)}s ${job.pct}`;
  };
  const tick = window.setInterval(() => { if (!root.isConnected) { window.clearInterval(tick); return; } if (job) paintRunning(); }, 500);
  // the same local / RunningHub switch as the image models (its Stop cancels the RunningHub task)
  mountRhSwitch(runBtn.parentElement!);
  viewListener(window, "tj-rh-changed", () => void paintMethod());
  runBtn.addEventListener("click", () => void run(s));
  stopBtn.addEventListener("click", () => void api.interrupt());
  screen = { paint: () => { showResult(); paintRunning(); } };

  // ── gallery (only upscaled pictures) ─────────────────────────────────────
  const gallery = createGalleryOverlay(
    { saveSubfolder: SUBFOLDER },
    (meta: any) => { // Reuse: the source and the settings of that run
      for (const k of ["upscaleImage", ...(META_KEYS[meta.method as UpscaleKind] || [])]) if (meta[k] !== undefined) (s as any)[k] = meta[k];
      if (meta.method) s.upscaleMethod = meta.method;
      persist(); showThumb(); void paintMethod(); newSource();
    },
    { id: "upscale", label: "Upscale", folder: SUBFOLDER, api, info: metaLine },
  );
  root.appendChild(gallery.el);
  registerImageScreen("upscale", { gallery, apply: (_t, name) => setImage(name) });

  // Next Gen: the queue puts a snapshot on this panel and runs the same Upscale.
  registerQueueScreen("upscale", {
    snapshot: () => { const { results: _r, ...rest } = s as any; return JSON.parse(JSON.stringify(rest)); },
    apply: (snap) => { Object.assign(s, JSON.parse(JSON.stringify(snap))); persist(); showThumb(); void paintMethod(); showResult(); },
    run: async () => { await run(s); return lastStatus === "Stopped." ? "" : lastStatus; },
    busy: () => !!job,
    genBtn: runBtn, stopBtn, previewBox: view,
  });

  showThumb();
  void paintMethod();
  screen.paint();
}
