// view.ts — Ideogram 4.6 ONE STUDIO screen: T2I (with the Layout switch) and EDIT.
// Port of node web/ideogram46/one_node_ideogram46.js (v1.94.0) on the web's shared screen parts.
import { getComfyBase } from "../../shared/comfyBase";
import { viewInterval, viewListener } from "../../shared/viewScope";
import { panel, label, button, row, col, iconBtn, confirmDialog, applyMobileCollapsibleLayout } from "../../shared/ui";
import { mountPromptButtons } from "../../shared/promptHeader";
import { createGrainControl, applyGrain } from "../../shared/filmGrain";
import { switchStrip } from "../../shared/switchStrip";
import { createCameraControl } from "../../shared/cameraControl";
import { createTurboToggle } from "../../shared/turboLora";
import { addLivePreview, listenLivePreview, showStepBar, hideStepBar } from "../../shared/livePreview";
import { assetRegisterButton, assetResult } from "../../shared/assetRegister";
import { createAssetTab } from "../../shared/assetTab";
import { registerQueueScreen } from "../../shared/studioQueue";
import { openGallery, previewSendRow, registerImageScreen } from "../../shared/unifiedGallery";
import { createTemplateOverlay } from "../../shared/promptTemplateOverlay";
import { recordPrompt } from "../../shared/promptHistory";
import { attachPanZoom, createCompareView } from "../../shared/panZoom";
import { attachLeftResize } from "../../shared/leftResize";
import { runGen, dropGen, mountGenLock } from "../../shared/genLock";
import { mountRhSwitch, rhOn } from "../../shared/rhScreen";
import { createGalleryOverlay } from "../krea2/galleryOverlay";
import { comfyApi } from "../qwen21/comfyClient";
import { C, BRAND, SUBFOLDER, el, clear, loadState, saveState, defaultState, randomSeed, MANUAL_TEXT } from "./core";
import * as api from "./api";
import { isCaption } from "./graphBuilder";
import { mountT2ILeft, mountEditLeft } from "./left";
import { createMagicPrompt } from "./promptEdit";
import { attachKoView } from "./koView";
import { createSettingsOverlay } from "./settings";

const MODES = [{ key: "t2i", label: "T2I" }, { key: "edit", label: "EDIT" }];
type Result = { filename: string; subfolder: string; type: string };

export function renderIdeogram46(root: HTMLElement) {
  clear(root);
  root.className = "flex-1 min-h-0 flex flex-col";
  root.style.background = C.bg0;

  const state: any = defaultState(loadState());
  const persist = () => saveState(state);
  const appConfig = { output_mode_visible: true };
  const modeResults: Partial<Record<string, Result>> = {};
  const ctx: any = { persist, appConfig, availableLoras: [] };
  let running = false;

  const wrap = el("div", { style: { flex: "1", minHeight: "0", display: "flex", flexDirection: "column", padding: "10px", gap: "8px", boxSizing: "border-box", position: "relative" } });
  wrap.dataset.tjNode = "ideogram46";
  root.appendChild(wrap);

  // ── sub bar ──
  const subBar = el("div", { class: "aos-sub-bar", style: { display: "flex", alignItems: "center", gap: "10px", flexShrink: "0" } });
  const modeBarWrap = el("div", { class: "aos-mode-bar-wrap" });
  const assetTab = createAssetTab(() => body, () => renderModeBar());
  function renderModeBar() {
    clear(modeBarWrap);
    modeBarWrap.appendChild(assetTab.bar(MODES, state.mode, (key) => { state.mode = key; persist(); renderModeBar(); renderMode(); }));
  }
  const unloadBtn = iconBtn("🗑", "Unload RAM/VRAM", async () => {
    unloadBtn.style.opacity = "0.5";
    try { await api.freeMemory(); } finally { setTimeout(() => (unloadBtn.style.opacity = "1"), 2000); }
  });
  const resetBtn = iconBtn("↺", "Reset settings", async () => {
    if (!(await confirmDialog("Reset all settings? Model selection is preserved."))) return;
    const { model, textEncoder, vae } = state;
    Object.assign(state, defaultState({}));
    if (model) state.model = model;
    if (textEncoder) state.textEncoder = textEncoder;
    if (vae) state.vae = vae;
    persist(); seedField.value = String(state.seed); renderModeBar(); renderMode();
  });
  resetBtn.style.cssText += `background:#ffffff;color:${BRAND};border:2px solid ${BRAND};border-radius:6px;padding:4px 8px;font-weight:700;`;
  let compareEnabled = true;
  const compareBtn = iconBtn("⇌", "Toggle compare view", () => { compareEnabled = !compareEnabled; applyCompareBtnStyle(); restorePreview(); });
  function applyCompareBtnStyle() {
    compareBtn.style.cssText += `border-radius:6px;padding:4px 8px;font-weight:700;font-size:13px;background:${compareEnabled ? "#ffffff" : C.bg2};color:${compareEnabled ? BRAND : C.muted};border:${compareEnabled ? `2px solid ${BRAND}` : `1px solid ${C.border}`};`;
  }
  subBar.append(modeBarWrap, el("div", { style: { flex: "1" } }), resetBtn, compareBtn, unloadBtn,
    iconBtn("⚙", "Settings", () => settingsOv.show()), iconBtn("🖼", "Gallery", () => openGallery("ideogram46")), iconBtn("?", "Manual", () => (helpEl.style.display = "flex")));
  wrap.appendChild(subBar);

  // ── body ──
  const body = el("div", { style: { flex: "1", minHeight: "0", display: "flex", gap: "10px" } });
  wrap.appendChild(body);
  const leftPanel = el("div", { style: { width: "450px", flexShrink: "0", display: "flex", flexDirection: "column", minHeight: "0" } });
  const leftScroll = el("div", { style: { flex: "1", minHeight: "0", overflowY: "auto", paddingRight: "4px", display: "flex", flexDirection: "column", gap: "6px" } });
  const leftBottom = el("div", { style: { flexShrink: "0", paddingTop: "8px", display: "flex", flexDirection: "column", gap: "6px", borderTop: `1px solid ${C.border}` } });
  leftPanel.append(leftScroll, leftBottom);
  body.appendChild(leftPanel);
  attachLeftResize(leftPanel, { minViewport: 768, gap: 10 });
  const rightPanel = el("div", { style: { flex: "1", minWidth: "0", display: "flex", flexDirection: "column", gap: "8px" } });
  body.appendChild(rightPanel);

  // ── preview ──
  const previewBox = el("div", { class: "aos-preview-box", style: { flex: "1", minHeight: "0", background: "#000", border: `1px solid ${C.border}`, borderRadius: "10px", position: "relative", overflow: "hidden" } });
  const placeholder = el("div", { text: "Generate to see result", style: { position: "absolute", inset: "0", display: "flex", alignItems: "center", justifyContent: "center", color: C.muted, fontSize: "13px" } });
  const resultImg = el("img", { style: { position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "contain", display: "none" } }) as HTMLImageElement;
  const overBtn = (text: string, title: string, right: string) => el("button", { type: "button", text, title, style: { position: "absolute", top: "6px", right, zIndex: "5", background: "rgba(0,0,0,0.65)", color: "#fff", border: "none", borderRadius: "4px", width: "22px", height: "22px", cursor: "pointer", fontSize: "11px", padding: "0", display: "none" } });
  const clearBtn = overBtn("✕", "Clear result", "6px"), zoomLockBtn = overBtn("🔓", "Scroll zoom on/off", "32px");
  if (!document.getElementById("ig46-spin-style")) {
    const s = document.createElement("style"); s.id = "ig46-spin-style";
    s.textContent = "@keyframes ig46-spin{to{transform:rotate(360deg)}}";
    document.head.appendChild(s);
  }
  const loadingOv = el("div", { style: { position: "absolute", inset: "0", background: "rgba(0,0,0,0.5)", display: "none", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "12px", zIndex: "10" } });
  loadingOv.append(el("div", { style: { width: "44px", height: "44px", border: `3px solid ${C.border}`, borderTop: `3px solid ${BRAND}`, borderRadius: "50%", animation: "ig46-spin 0.8s linear infinite" } }),
    el("div", { text: "Generating…", style: { color: C.text, fontSize: "12px" } }));
  previewBox.append(placeholder, resultImg, zoomLockBtn, clearBtn, loadingOv);
  rightPanel.appendChild(previewBox);
  let zoomEnabled = true;
  const panZoom = attachPanZoom(previewBox, () => [resultImg], { enabled: () => zoomEnabled && !!modeResults[state.mode] });
  zoomLockBtn.addEventListener("click", () => { zoomEnabled = !zoomEnabled; zoomLockBtn.textContent = zoomEnabled ? "🔓" : "🔒"; if (!zoomEnabled) panZoom.reset(); });

  let compareEl: HTMLElement | null = null;
  const sourceURL = () => (state.mode === "edit" && state.editImage ? api.viewUrl(state.editImage, "", "input") : null);
  function restorePreview() {
    hideStepBar(previewBox);
    compareEl?.remove(); compareEl = null;
    const mr = modeResults[state.mode];
    placeholder.style.display = mr ? "none" : "flex";
    clearBtn.style.display = zoomLockBtn.style.display = mr ? "block" : "none";
    resultImg.style.display = "none";
    if (!mr) return;
    const url = api.viewUrl(mr.filename, mr.subfolder, mr.type as any, Date.now()), src = sourceURL();
    if (compareEnabled && src) {
      compareEl = createCompareView(src, url, BRAND);
      Object.assign(compareEl.style, { position: "absolute", inset: "0", width: "auto", height: "auto" });
      previewBox.appendChild(compareEl);
      panZoom.reset();
    } else { resultImg.src = url; resultImg.style.display = "block"; }
  }
  clearBtn.addEventListener("click", () => { delete modeResults[state.mode]; panZoom.reset(); restorePreview(); });
  listenLivePreview("ideogram46", comfyApi, (url, step, total) => {
    if (!running) return;
    compareEl?.remove(); compareEl = null;
    placeholder.style.display = "none"; loadingOv.style.display = "none";
    resultImg.src = url; resultImg.style.display = "block";
    if (step && total) showStepBar(previewBox, step, total);
  });

  // ── Send to / Output ──
  const sendWrap = el("div", { style: { flexShrink: "0", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } });
  const sendLeft = el("div", { style: { flex: "1", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px" } });
  const sendRight = el("div", { style: { display: "flex", alignItems: "center", gap: "4px", flexShrink: "0" } });
  sendLeft.appendChild(previewSendRow("ideogram46", () => modeResults[state.mode]));
  sendWrap.append(sendLeft, assetRegisterButton(() => assetResult(modeResults[state.mode])), sendRight);
  rightPanel.appendChild(sendWrap);
  function renderToggle() {
    clear(sendRight);
    if (appConfig.output_mode_visible === false) return;
    sendRight.appendChild(el("div", { text: "Output:", style: { color: C.muted, fontSize: "11px" } }));
    (["preview", "save"] as const).forEach((key) => {
      const active = state.outputMode === key;
      sendRight.appendChild(el("button", { type: "button", text: key === "save" ? "💾 Save" : "👁 Preview", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "4px 10px", borderRadius: "20px", background: active ? BRAND : C.bg2, color: "#fff", border: `1px solid ${active ? BRAND : C.border}`, fontWeight: active ? "700" : "400" }, onclick: () => { state.outputMode = key; persist(); renderToggle(); } }));
    });
  }
  ctx.renderToggle = renderToggle;
  renderToggle();
  const statusText = el("div", { text: "Idle", style: { color: C.muted, fontSize: "12px", flexShrink: "0" } });
  rightPanel.appendChild(statusText);

  // ── Camera Control (TJ_NODE sentence); off by default ──
  const cameraCtl = createCameraControl(state, {
    persist,
    getReference: () => state.mode === "edit",
    getImageURL: () => (state.mode === "edit" && state.editImage ? `${getComfyBase()}/view?filename=${encodeURIComponent(state.editImage)}&type=input` : ""),
    getPrompt: () => state.promptsByMode?.[state.mode] || "",
    visible: () => true,
    usesSuffix: () => false,
  });

  // ── prompt ──
  const promptWrap = el("div", { style: { flexShrink: "0", display: "flex", flexDirection: "column", gap: "4px" } });
  const promptHdr = el("div", { style: { display: "flex", alignItems: "center", gap: "6px" } });
  const charCount = el("span", { style: { color: C.muted, fontSize: "10px" } });
  promptHdr.append(el("div", { text: "PROMPT", style: { color: C.muted, fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.04em" } }), charCount);
  const autoKey = () => (state.mode === "edit" ? "autoEdit" : "autoT2I");
  const autoChk = el("input", { type: "checkbox", style: { cursor: "pointer" } }) as HTMLInputElement;
  autoChk.addEventListener("change", () => { state[autoKey()] = autoChk.checked; persist(); });
  const autoLbl = el("label", { title: "Magic Prompt rewrites the prompt inside Generate; the result is written into the box (your words stay in History). A JSON prompt is sent as it is.", style: { display: "flex", alignItems: "center", gap: "4px", fontSize: "11px", color: C.muted, cursor: "pointer", marginLeft: "auto" } }, [autoChk, el("span", { text: "Auto Prompt" })]);
  const hdrBtn = (text: string, onClick: () => void) => el("button", { type: "button", text, onclick: onClick, style: { background: BRAND, color: "#fff", border: "none", borderRadius: "6px", padding: "6px 10px", cursor: "pointer", fontSize: "11px", fontWeight: "700", whiteSpace: "nowrap" } });
  // mountPromptButtons places its buttons around "Refine" and "Prompt Edit"; Magic Prompt has no Refine, so that one stays hidden
  const refineBtn = hdrBtn("🔧 Refine", () => {});
  const expandBtn = hdrBtn("🔍 Prompt Edit", () => magic.open());
  const tplBtn = hdrBtn("📋 Prompt Preset", () => templateOv.show());
  promptHdr.append(autoLbl, refineBtn, expandBtn, tplBtn);
  mountPromptButtons(promptHdr, {
    pool: "ideogram46", refine: refineBtn, edit: expandBtn,
    enhance: async () => { await magic.enhanceMain(); },
    loadPrompt: (t: string) => magic.loadPrompt(t),
    ensureEnglish: async () => {},
    getPrompt: () => getModePrompt(state.mode) || "",
  });
  refineBtn.style.display = "none";

  const promptTA = el("textarea", { style: { width: "100%", boxSizing: "border-box", background: C.bg1, color: C.text, border: `1px solid ${C.border}`, borderRadius: "8px", padding: "9px", fontSize: "13px", fontFamily: "inherit", resize: "vertical", minHeight: "180px", outline: "none" } }) as HTMLTextAreaElement;
  function getModePrompt(mode: string): string { if (!state.promptsByMode) state.promptsByMode = {}; if (!(mode in state.promptsByMode)) state.promptsByMode[mode] = ""; return state.promptsByMode[mode]; }
  function setModePrompt(mode: string, v: string) { if (!state.promptsByMode) state.promptsByMode = {}; state.promptsByMode[mode] = v; state.prompt = v; }
  function updateCount() { const n = getModePrompt(state.mode).trim().length; charCount.textContent = ` (${n} chars${n < 10 ? " ⚠" : ""})`; charCount.style.color = n < 10 ? C.warn : C.muted; }
  const magic = createMagicPrompt({ state, persist, getModePrompt, setModePrompt, promptTA, updateCount });
  ctx.magic = magic;   // the layout editor enhances and edits the same prompt
  ctx.setPrompt = (v: string) => { setModePrompt(state.mode, v); promptTA.value = v; persist(); updateCount(); };
  promptTA.addEventListener("input", () => { setModePrompt(state.mode, promptTA.value); persist(); updateCount(); cameraCtl.refresh(); });
  promptWrap.append(promptHdr, promptTA);
  rightPanel.appendChild(promptWrap);
  attachKoView(promptTA);

  // ── Seed + Generate ──
  const fieldCss = { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px", fontSize: "12px", fontFamily: "inherit", outline: "none" };
  const seedField = el("input", { type: "number", step: "1", style: { ...fieldCss } }) as HTMLInputElement;
  seedField.value = String(state.seed);
  seedField.addEventListener("input", () => { state.seed = parseFloat(seedField.value) || 0; persist(); });
  const seedModeSel = el("select", { style: { ...fieldCss } }, [["randomize", "Random"], ["fixed", "Fixed"], ["increment", "+1"], ["decrement", "-1"]].map(([value, text]) => el("option", { value, text }))) as HTMLSelectElement;
  seedModeSel.value = state.seedMode;
  seedModeSel.addEventListener("change", () => { state.seedMode = seedModeSel.value; persist(); });
  // one switch for every mode: EDIT uses the turbotime LoRA, T2I / LAYOUT the T2I turbo LoRA (both picked in Settings)
  const turboView = {
    get turboLora() { return state.mode === "edit" ? state.turboLora : state.turboLoraT2I; },
    get turboMode() { return state.mode === "edit" ? state.turbo : state.turboT2I; },
    set turboMode(v: boolean) { if (state.mode === "edit") state.turbo = v; else state.turboT2I = v; },
  };
  const turboToggle = createTurboToggle(turboView, ctx, { onChange: () => renderMode() });
  ctx.onModels = () => turboToggle.refresh();
  ctx.onSteps = () => renderMode();   // Settings changed a step count: redraw the left panel
  leftBottom.append(switchStrip(createGrainControl(state, { persist }), cameraCtl, turboToggle), panel([row([col([label("SEED"), seedField]), col([label("MODE"), seedModeSel])])]));

  const genBtn = button("▶ Generate", () => runGen("ideogram46", generate), "primary");
  genBtn.style.width = "100%";
  mountGenLock(genBtn);
  const stopBtn = button("■ Stop", () => {
    api.interrupt().catch(() => {});
    statusText.textContent = "Stopping…";
    window.setTimeout(() => { if (running) { done(); dropGen("ideogram46"); statusText.textContent = "Stopped"; } }, 6000);
  }, "danger");
  stopBtn.style.width = "100%";
  stopBtn.style.display = "none";
  leftBottom.append(genBtn, stopBtn);
  mountRhSwitch(genBtn);

  // Auto Prompt is hidden while the drawn boxes make the caption (Magic Prompt would drop them)
  ctx.syncLayout = () => { autoLbl.style.visibility = state.mode === "t2i" && state.layoutOn ? "hidden" : "visible"; };

  let modeHandle: any = null;
  function renderMode() {
    const mode = state.mode;
    clear(leftScroll);
    modeHandle = (mode === "edit" ? mountEditLeft : mountT2ILeft)(leftScroll, state, ctx);
    ctx.syncLayout();
    leftScroll.prepend(cameraCtl.panel); cameraCtl.refresh();
    promptTA.value = getModePrompt(mode); autoChk.checked = !!state[autoKey()]; updateCount();
    promptTA.placeholder = mode === "edit" ? "What should change? (any language)" : "Describe what you want to generate… (any language)";
    turboToggle.refresh(); restorePreview(); applyCompareBtnStyle();
  }

  // ── Generate ──
  function done() {
    running = false;
    genBtn.style.display = "block"; stopBtn.style.display = "none"; loadingOv.style.display = "none";
  }
  async function generate() {
    if (running || !modeHandle) return;
    running = true;
    genBtn.style.display = "none"; stopBtn.style.display = "block"; loadingOv.style.display = "flex";
    statusText.textContent = "Queuing…";
    const mode = state.mode;

    if (state.seedMode === "randomize") state.seed = randomSeed();
    else if (state.seedMode === "increment") state.seed = (state.seed || 0) + 1;
    else if (state.seedMode === "decrement") state.seed = Math.max(0, (state.seed || 0) - 1);
    seedField.value = String(state.seed);
    persist();

    try {
      // Auto Prompt on this PC: Magic Prompt writes first and its JSON stays in the PROMPT box (your words go to History).
      // With the RunningHub backend it runs inside the graph instead, so the box keeps your words.
      let written: { meta: any } | null = null;
      const autoOn = mode === "edit" ? state.autoEdit : state.autoT2I && !(state.layoutOn && state.boxes?.length);
      const own = (getModePrompt(mode) || "").trim();
      if (autoOn && own && !isCaption(own) && !rhOn("ideogram46")) {
        statusText.textContent = "✍ Writing prompt…";
        try {
          let send = own;
          const cam = await cameraCtl.applyTemp();
          if (cam) { send = (getModePrompt(mode) || "").trim(); cam.restore?.(); }
          if (!(await magic.enhance(send))) throw new Error("cancelled");
          written = { meta: cam?.meta || null };
        } catch (e: any) { throw e.message === "cancelled" ? e : new Error(`Auto Prompt failed: ${e.message}`); }
      }
      recordPrompt("ideogram46", isCaption(getModePrompt(mode)) ? "" : getModePrompt(mode), mode);

      const cam = written ? null : await cameraCtl.applyTemp();   // already in the written JSON
      let graph: any;
      try { graph = await modeHandle.getGraph(); } finally { cam?.restore?.(); }
      const runState = JSON.parse(JSON.stringify(state)) as typeof state;   // saved with the picture: the panel may change while it renders
      if (!rhOn("ideogram46")) await addLivePreview(graph, "ideogram46", comfyApi);
      statusText.textContent = "Generating…";
      const result = await api.generateGraph(applyGrain(graph, state), (v, m) => { statusText.textContent = `Sampling ${v}/${m}`; });
      const im = (result.byNode["IG:save"] as any)?.images?.[0] || (Object.values(result.byNode).find((o: any) => o.images?.length) as any)?.images[0];
      if (!im) throw new Error("no image in the result");
      modeResults[mode] = { filename: im.filename, subfolder: im.subfolder || "", type: im.type || "output" };
      restorePreview();
      if (state.outputMode !== "preview") await api.saveMeta(im.filename, im.subfolder || "", { ...runState, mode, ...(cam?.meta || written?.meta || {}) });
      statusText.textContent = "Done";
    } catch (e: any) {
      statusText.textContent = e?.message === "cancelled" ? "Stopped" : `Error: ${e.message || e}`;
      if (e?.message !== "cancelled") runError = e.message || String(e);
      restorePreview();
    } finally { done(); }
  }

  // ── overlays ──
  const settingsOv = createSettingsOverlay(state, ctx);
  ctx.onModelsRefreshed = () => renderMode();
  wrap.appendChild(settingsOv.el);
  const galleryOv = createGalleryOverlay(state, (meta: any) => { Object.assign(state, meta); persist(); seedField.value = String(state.seed); renderModeBar(); renderMode(); }, {
    id: "ideogram46", label: "Ideogram 4.6", folder: SUBFOLDER,
    api: { getGallery: api.getGallery as any, updateImageMeta: api.updateImageMeta, deleteImage: api.deleteImage, openImageFolder: api.openImageFolder, loadMeta: api.loadMeta, copyOutputToInput: api.copyOutputToInput, outputViewUrl: api.outputViewUrl },
  });
  wrap.appendChild(galleryOv.el);
  registerImageScreen("ideogram46", { gallery: galleryOv, apply: (t, name) => { state[t.field] = name; state.mode = t.mode; persist(); renderModeBar(); renderMode(); } });
  // Next Gen: the queue puts a snapshot on this panel and runs the same Generate.
  let runError = "";
  registerQueueScreen("ideogram46", {
    snapshot: () => JSON.parse(JSON.stringify(state)),
    apply: (snap) => { Object.assign(state, JSON.parse(JSON.stringify(snap))); persist(); seedField.value = String(state.seed); renderModeBar(); renderMode(); },
    run: async () => { runError = ""; await runGen("ideogram46", generate); return runError; },
    busy: () => running,
    genBtn, stopBtn, previewBox,
  });
  const templateOv = createTemplateOverlay("ideogram46", () => state.mode, (t) => magic.loadPrompt(t));
  wrap.appendChild(templateOv.el);
  wrap.appendChild(magic.el);

  const helpEl = el("div", { style: { position: "absolute", inset: "0", zIndex: "10002", background: "rgba(11,11,11,0.98)", display: "none", flexDirection: "column", padding: "14px", gap: "10px", boxSizing: "border-box" } });
  helpEl.append(row([el("div", { text: "Manual — Ideogram 4.6 ONE STUDIO", style: { color: "#fff", fontSize: "14px", fontWeight: "700", flex: "1" } }), button("Close", () => (helpEl.style.display = "none"), "danger")]),
    el("div", { text: MANUAL_TEXT, style: { flex: "1", overflowY: "auto", fontSize: "11.5px", lineHeight: "1.7", color: C.text, whiteSpace: "pre-wrap" } }));
  wrap.appendChild(helpEl);

  renderModeBar();
  renderMode();
  applyMobileCollapsibleLayout(body, leftPanel, leftScroll, rightPanel);

  const externalQueue = () => api.getQueueStatus().then((q) => { if (!running) statusText.textContent = q.running || q.pending ? `⚠ ComfyUI queue: ${q.running} running · ${q.pending} pending` : "Idle"; });
  viewInterval(() => { if (!running && /^(Idle|⚠ ComfyUI queue)/.test(statusText.textContent || "")) void externalQueue(); }, 4000);
  viewListener(document, "keydown", (e: any) => {
    if (e.key !== "Escape") return;
    for (const o of [magic.el, helpEl, templateOv.el, settingsOv.el, galleryOv.el]) if (o.style.display !== "none") { o.style.display = "none"; return; }
  });
}
