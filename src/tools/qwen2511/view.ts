// view.ts — Qwen Image Edit 2511 메인 화면 조립. Klein의 레이아웃(450px 좌측 패널, 180px 프롬프트,
// Send-to/Compare/Reset/Unload/Settings/Gallery/Help 패턴)을 그대로 따르되, KV Cache 버튼은 없고
// 대신 7개 모드(T2I/I2I/EDIT/PAINT/FACESWAP/ANGLE/UPSCALE)와 ANGLE 모드의 3D 카메라 컨트롤을 추가한다.
import { fillSeedvr2 } from "../../shared/rhModelSearch";
import { applyRhMemory } from "../../shared/rhModelSearch";
import { loraSelect } from "../../shared/loraList";
import type { QEState, QEMode, PaintSubMode } from "./core";
import { viewInterval, viewListener } from "../../shared/viewScope";
import {
  C, el, clear, BRAND, MODES, RESOLUTIONS, SAMPLERS, SCHEDULERS,
  LORA_UI_CAP, MAX_EDIT_REFS, SEEDVR2_ATTN_MODES, SEEDVR2_COLOR_MODES, SEND_TO,
  defaultState, loadState, saveState, getModePrompt, setModePrompt, randomSeed, snap8,
  buildAnglePrompt,
} from "./core";
import { mountPromptButtons } from "../../shared/promptHeader";
import { createCameraControl } from "../../shared/cameraControl";
import { getComfyBase } from "../../shared/comfyBase";
import { effectiveModeKey } from "./core";
import { createTurboToggle, applyTurboTemp, chainRestore } from "../../shared/turboLora";
import { panel, label, button, select, numberField, row, col, iconBtn, checkboxRow, searchableSelect, confirmDialog, applyMobileCollapsibleLayout } from "../../shared/ui";
import * as api from "./api";
import { addLivePreview, listenLivePreview, showStepBar, hideStepBar } from "../../shared/livePreview";
import { openImageGalleryPicker } from "../../shared/imageGalleryPicker";
import { assetRegisterButton, assetResult } from "../../shared/assetRegister";
import { createAssetTab } from "../../shared/assetTab";
import { buildGraph } from "./graphBuilder";
import { queuePrompt } from "./comfyClient";
import type { AppConfig } from "./settings";
import { createSettingsOverlay } from "./settings";
import { createGalleryOverlay } from "./galleryOverlay";
import { createTemplateOverlay } from "./promptTools";
import { createPromptEditPopup, type PromptEditLlmState } from "../../shared/promptEditPopup";
import { createImagePromptBilingual } from "../../shared/bilingualImage";
import { comfyApi } from "./comfyClient";

import { loadLLMSettings, saveLLMSettings } from "../../shared/llmSettingsStore";
function loadLlmState(): PromptEditLlmState { return loadLLMSettings(); }
function saveLlmState(s: PromptEditLlmState) { saveLLMSettings(s); }
import { createMaskEditor } from "./maskEditor";
import { createAngleScene, ANGLE_H_OPTS, ANGLE_V_OPTS, ANGLE_Z_OPTS } from "./angleScene";
import { withCurrent } from "../../shared/samplerLists";
import { mountUpscaleMethodTabs, mountVosrPanel } from "../../shared/vosrUpscale";
import { attachPanZoom, createCompareView as createSharedCompareView } from "../../shared/panZoom";
import { attachLeftResize } from "../../shared/leftResize";
import { mountRhSwitch } from "../../shared/rhScreen";

export function renderQwen2511(root: HTMLElement) {
  clear(root);
  root.className = "flex-1 min-h-0 flex flex-col";
  root.style.background = C.bg0;

  const state: QEState = defaultState(loadState());
  applyRhMemory(state, {"model": "qwen2511_model", "textEncoder": "qwen2511_textEncoder", "vae": "qwen2511_vae"}, () => saveState(state)); // each model setting keeps its own local / RunningHub value
  let availableLoras: string[] = [];
  let samplingActive = false;
  let queuedPromptId: string | null = null;
  const appConfig: AppConfig = { output_mode_visible: true };

  function persist() { saveState(state); }

  const wrap = el("div", { style: { flex: "1", minHeight: "0", display: "flex", flexDirection: "column", padding: "10px", gap: "8px", boxSizing: "border-box" } });
  root.appendChild(wrap);

  // ── Sub bar: 모드 pill + 아이콘들 (Klein과 달리 KV Cache 버튼 없음) ──────────
  const subBar = el("div", { class: "aos-sub-bar", style: { display: "flex", alignItems: "center", gap: "10px", flexShrink: "0" } });
  const modeBarWrap = el("div", { class: "aos-mode-bar-wrap" });
  const assetTab = createAssetTab(() => body, () => renderModeBar());
  function renderModeBar() {
    clear(modeBarWrap);
    modeBarWrap.appendChild(
      assetTab.bar(MODES.map((m) => ({ key: m.key, label: m.label })), state.mode, (key) => {
        state.mode = key as QEMode;
        state.prompt = getModePrompt(state, state.mode);
        persist();
        renderModeBar();
        renderLeftPanel();
        refreshPromptBox();
        renderSendTo();
        restorePreviewForMode();
      })
    );
  }
  renderModeBar();
  const warnTag = el("div", { text: "", style: { color: C.warn, fontSize: "11px" } });
  const spacer = el("div", { style: { flex: "1" } });

  const resetBtn = iconBtn("↺", "Reset settings", () => resetAllSettings());
  resetBtn.style.cssText += `background:#ffffff;color:${BRAND};border:2px solid ${BRAND};border-radius:6px;padding:4px 8px;font-weight:700;`;
  resetBtn.addEventListener("mouseenter", () => (resetBtn.style.background = "#f5f5ff"));
  resetBtn.addEventListener("mouseleave", () => (resetBtn.style.background = "#ffffff"));

  let compareEnabled = true;
  const compareBtn = iconBtn("⇌", "Toggle compare view", () => { compareEnabled = !compareEnabled; applyCompareBtnStyle(); restorePreviewForMode(); });
  compareBtn.style.cssText += "border-radius:6px;padding:4px 8px;font-weight:700;font-size:13px;";
  function applyCompareBtnStyle() {
    if (compareEnabled) {
      compareBtn.style.background = "#ffffff"; compareBtn.style.color = BRAND; compareBtn.style.border = `2px solid ${BRAND}`;
      compareBtn.onmouseenter = () => (compareBtn.style.background = "#f0e0ff");
      compareBtn.onmouseleave = () => (compareBtn.style.background = "#ffffff");
    } else {
      compareBtn.style.background = C.bg2; compareBtn.style.color = C.muted; compareBtn.style.border = `1px solid ${C.border}`;
      compareBtn.onmouseenter = () => (compareBtn.style.background = C.bg3);
      compareBtn.onmouseleave = () => (compareBtn.style.background = C.bg2);
    }
  }
  applyCompareBtnStyle();

  const unloadBtn = iconBtn("🗑", "Unload RAM/VRAM", () => unloadVram());
  const settingsBtn = iconBtn("⚙", "Settings", () => settingsOv.show());
  const galleryBtn = iconBtn("🖼", "Gallery", () => galleryOv.show());
  const helpBtn = iconBtn("?", "Help", () => helpOv.show());
  subBar.append(modeBarWrap, warnTag, spacer, resetBtn, compareBtn, unloadBtn, settingsBtn, galleryBtn, helpBtn);
  wrap.appendChild(subBar);

  // ── Body: 좌측 패널(450px) + 우측 프리뷰 ─────────────────────────────────────
  const body = el("div", { style: { flex: "1", minHeight: "0", display: "flex", gap: "10px" } });
  wrap.appendChild(body);

  const leftPanel = el("div", { style: { width: "450px", flexShrink: "0", display: "flex", flexDirection: "column", minHeight: "0" } });
  const leftScroll = el("div", { style: { flex: "1", minHeight: "0", overflowY: "auto", paddingRight: "4px" } });
  const leftBottomBar = el("div", { style: { flexShrink: "0", paddingTop: "8px" } });
  leftPanel.append(leftScroll, leftBottomBar);
  body.appendChild(leftPanel);
  attachLeftResize(leftPanel, { minViewport: 768, gap: 10 });

  const rightPanel = el("div", { style: { flex: "1", minWidth: "0", display: "flex", flexDirection: "column", gap: "8px" } });
  body.appendChild(rightPanel);

  const previewBox = el("div", { class: "aos-preview-box", style: { flex: "1", minHeight: "0", background: "#000", border: `1px solid ${C.border}`, borderRadius: "10px", position: "relative", overflow: "hidden" } });
  const placeholderTxt = el("div", { text: "Result image appears here", style: { position: "absolute", inset: "0", display: "flex", alignItems: "center", justifyContent: "center", color: C.muted, fontSize: "13px" } });
  const resultImg = el("img", { style: { position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "contain", display: "none" } });
  const clearBtn = el("button", { type: "button", text: "✕", title: "Clear result", style: { position: "absolute", top: "6px", right: "6px", zIndex: "5", background: "rgba(0,0,0,0.65)", color: "#fff", border: "none", borderRadius: "4px", width: "22px", height: "22px", cursor: "pointer", fontSize: "12px", padding: "0", display: "none" } });
  const zoomLockBtn = el("button", { type: "button", text: "🔓", title: "Scroll zoom on/off", style: { position: "absolute", top: "6px", right: "32px", zIndex: "5", background: "rgba(0,0,0,0.65)", color: "#fff", border: "none", borderRadius: "4px", width: "22px", height: "22px", cursor: "pointer", fontSize: "11px", padding: "0", display: "none" } });
  previewBox.append(placeholderTxt, resultImg, zoomLockBtn, clearBtn);
  rightPanel.appendChild(previewBox);

  // ── Zoom / Pan ──────────────────────────────────────────────────────────
  let zoomEnabled = true;
  // One gesture set for every image viewer (node 6056b8a): wheel = zoom at the cursor, left-drag = pan, double-click = fit.
  const panZoom = attachPanZoom(previewBox, () => [resultImg], { enabled: () => zoomEnabled && !!modeResults[resultKey()] });
  function resetZoom() { panZoom.reset(); }
  zoomLockBtn.addEventListener("click", () => { zoomEnabled = !zoomEnabled; zoomLockBtn.textContent = zoomEnabled ? "🔓" : "🔒"; if (!zoomEnabled) resetZoom(); });

  function resultKey(): string {
    return state.mode === "inpaint" ? `inpaint:${state.paintSubMode}` : state.mode;
  }
  function currentSourceFilename(): string {
    if (state.mode === "i2i") return state.i2iImage || "";
    if (state.mode === "edit") return state.editImage1 || "";
    if (state.mode === "inpaint") return (state.paintSubMode === "outpaint" ? state.inpaintImage : state.inpaintImage) || "";
    if (state.mode === "faceswap") return state.faceswapTarget || "";
    if (state.mode === "angle") return state.angleCameraImage || "";
    if (state.mode === "upscale") return state.upscaleImage || "";
    return "";
  }

  // ── Compare view — clip-path 방식 ──────────────────────────────────────
  let compareViewEl: HTMLElement | null = null;
  function createCompareView(originalURL: string, resultURL: string) {
    const c = createSharedCompareView(originalURL, resultURL, BRAND);
    Object.assign(c.style, { position: "absolute", inset: "0", width: "auto", height: "auto" });
    return c;
  }

  // ── Send to: + Output(Preview/Save) 토글 ───────────────────────────────────
  type ModeResult = { filename: string; subfolder: string; type: string };
  const modeResults: Partial<Record<string, ModeResult>> = {};
  function restorePreviewForMode() {
    hideStepBar(previewBox);
    if (compareViewEl) { compareViewEl.remove(); compareViewEl = null; }
    const mr = modeResults[resultKey()];
    if (!mr) {
      placeholderTxt.style.display = "flex";
      resultImg.style.display = "none";
      clearBtn.style.display = "none";
      zoomLockBtn.style.display = "none";
      return;
    }
    clearBtn.style.display = "block";
    zoomLockBtn.style.display = "block";
    const resultURL = api.viewUrl(mr.filename, mr.subfolder || "", (mr.type as any) || "output", Date.now());
    const srcFile = currentSourceFilename();
    if (compareEnabled && state.mode !== "t2i" && srcFile) {
      placeholderTxt.style.display = "none";
      resultImg.style.display = "none";
      compareViewEl = createCompareView(api.viewUrl(srcFile, "", "input"), resultURL);
      previewBox.appendChild(compareViewEl);
      resetZoom();
    } else {
      placeholderTxt.style.display = "none";
      resultImg.src = resultURL;
      resultImg.style.display = "block";
    }
  }
  clearBtn.addEventListener("click", () => { delete modeResults[resultKey()]; resetZoom(); restorePreviewForMode(); renderSendTo(); });
  // Live sampling frames (ModelPreviewOverrideKJ, node live_preview.js): shown in the preview box until the final image replaces them.
  listenLivePreview("qwen2511", comfyApi, (url, step, total) => {
    if (!samplingActive) return;
    if (compareViewEl) { compareViewEl.remove(); compareViewEl = null; }
    placeholderTxt.style.display = "none";
    resultImg.src = url;
    resultImg.style.display = "block";
    if (step && total) showStepBar(previewBox, step, total);
  });
  const sendToWrap = el("div", { style: { flexShrink: "0", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } });
  const sendLeft = el("div", { style: { flex: "1", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px" } });
  const sendRight = el("div", { style: { display: "flex", alignItems: "center", gap: "4px", flexShrink: "0" } });
  sendToWrap.append(sendLeft, assetRegisterButton(() => assetResult(modeResults[resultKey()])), sendRight);
  rightPanel.appendChild(sendToWrap);

  function renderSendTo() {
    clear(sendLeft);
    const targets = SEND_TO[state.mode] || [];
    if (!targets.length) return;
    sendLeft.appendChild(el("div", { text: "Send to:", style: { color: C.muted, fontSize: "11px", flexShrink: "0" } }));
    targets.forEach((t) => {
      const btn = el("button", { type: "button", text: t.label, style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "3px 8px", borderRadius: "12px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` } });
      btn.addEventListener("mouseenter", () => (btn.style.background = C.bg3));
      btn.addEventListener("mouseleave", () => (btn.style.background = C.bg2));
      btn.addEventListener("click", async () => {
        const mr = modeResults[resultKey()];
        if (!mr) return;
        (btn as HTMLButtonElement).disabled = true;
        btn.textContent = "Copying…";
        try {
          const n = await api.copyOutputToInput(mr.filename, mr.subfolder || "", mr.type || "output");
          (state as any)[t.field] = n;
          if (t.mode === state.mode) {
            if (t.subMode && t.subMode !== state.paintSubMode) state.paintSubMode = t.subMode;
            persist();
            renderLeftPanel();
          } else {
            if (t.subMode) state.paintSubMode = t.subMode;
            state.mode = t.mode;
            persist();
            renderModeBar();
            renderLeftPanel();
          }
          refreshPromptBox();
          renderSendTo();
          restorePreviewForMode();
        } catch {
          (btn as HTMLButtonElement).disabled = false;
          btn.textContent = t.label;
        }
      });
      sendLeft.appendChild(btn);
    });
  }
  renderSendTo();

  function renderOutputToggle() {
    clear(sendRight);
    if (appConfig.output_mode_visible === false) return;
    sendRight.appendChild(el("div", { text: "Output:", style: { color: C.muted, fontSize: "11px" } }));
    (["preview", "save"] as const).forEach((key) => {
      const active = state.outputMode === key;
      const btn = el("button", {
        type: "button",
        text: key === "save" ? "💾 Save" : "👁 Preview",
        style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "4px 10px", borderRadius: "20px", background: active ? BRAND : C.bg2, color: "#fff", border: `1px solid ${active ? BRAND : C.border}`, fontWeight: active ? "700" : "400" },
        onclick: () => { state.outputMode = key; persist(); renderOutputToggle(); },
      });
      sendRight.appendChild(btn);
    });
  }
  renderOutputToggle();

  const statusWrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "4px", flexShrink: "0" } });
  const statusText = el("div", { text: "Idle", style: { color: C.muted, fontSize: "12px" } });
  const progressOuter = el("div", { style: { height: "5px", background: C.bg2, borderRadius: "3px", overflow: "hidden" } });
  const progressInner = el("div", { style: { height: "100%", width: "0%", background: BRAND, transition: "width 0.15s" } });
  progressOuter.appendChild(progressInner);
  const externalQueueBanner = el("div", { style: { display: "none", color: C.warn, fontSize: "11px", background: C.bg2, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "5px 8px" } });
  statusWrap.append(statusText, progressOuter, externalQueueBanner);
  rightPanel.appendChild(statusWrap);

  // ── Prompt box ──────────────────────────────────────────────────────────
  const promptWrap = el("div", { style: { flexShrink: "0", display: "flex", flexDirection: "column", gap: "6px" } });
  const promptHdr = el("div", { style: { display: "flex", alignItems: "center", gap: "6px" } });
  const charCount = el("span", { style: { color: C.muted, fontSize: "10px" } });
  promptHdr.append(el("div", { text: "PROMPT", style: { color: C.muted, fontSize: "11px", flex: "1", textTransform: "uppercase", letterSpacing: "0.04em" } }), charCount);
  function purpleHdrBtn(text: string, onClick: () => void) {
    return el("button", {
      type: "button", text, onclick: onClick,
      style: { background: BRAND, color: "#fff", border: "none", borderRadius: "6px", padding: "6px 10px", cursor: "pointer", fontSize: "11px", fontWeight: "700", whiteSpace: "nowrap" },
    });
  }
  // Refine: revise the current prompt from an instruction without opening Prompt Edit (node 9bac1a5).
  const refineHdrBtn = purpleHdrBtn("🔧 Refine", () => { void promptExpandOv.refine(); });
  refineHdrBtn.title = "Revise the current prompt from an instruction (no need to open Prompt Edit)";
  const expandBtn = purpleHdrBtn("🔍 Prompt Edit", () => promptExpandOv.show());
  const templatesBtn = purpleHdrBtn("📋 Prompt Preset", () => templateOv.show());
  // No job.json feature exists for qwen2511 (no headless package / buildAgentJob reference
  // anywhere in this tool's source) — not adding the header button per the Plan A default.
  const autoEnhanceChk = el("input", { type: "checkbox" }) as HTMLInputElement;
  autoEnhanceChk.checked = !!state.autoEnhance;
  autoEnhanceChk.addEventListener("change", () => { state.autoEnhance = autoEnhanceChk.checked; persist(); });
  const autoEnhanceLbl = el("label", {
    title: "Automatically run Prompt Enhance on the current prompt right before Generate, updating the PROMPT field in place.",
    style: { display: "flex", alignItems: "center", gap: "4px", fontSize: "11px", color: C.muted, cursor: "pointer" },
  }, [autoEnhanceChk, el("span", { text: "Auto Enhance" })]);
  promptHdr.appendChild(autoEnhanceLbl);
  promptHdr.append(refineHdrBtn, expandBtn, templatesBtn);
  // ✨ Prompt Enhance / ⌨️ Save Prompt
  mountPromptButtons(promptHdr, {
    pool: "qwen2511", refine: refineHdrBtn, edit: expandBtn,
    enhance: async () => { await promptExpandOv.enhanceMain(); refreshPromptBox(); },
    loadPrompt: (t: string) => { promptExpandOv.loadPrompt(t); refreshPromptBox(); },
    ensureEnglish: () => imgBil.ensure(),
    getPrompt: () => getModePrompt(state, state.mode) || "",
  });

  const promptTA = el("textarea", { placeholder: "Describe what you want to generate…", style: { width: "100%", boxSizing: "border-box", background: C.bg1, color: C.text, border: `1px solid ${C.border}`, borderRadius: "8px", padding: "9px", fontSize: "13px", fontFamily: "inherit", resize: "vertical", minHeight: "180px", outline: "none" } });
  function updatePromptCount() {
    const n = getModePrompt(state, state.mode).trim().length;
    charCount.textContent = ` (${n} chars${n < 30 ? " ⚠" : ""})`;
    charCount.style.color = n < 30 ? C.warn : C.muted;
  }
  const imgBil = createImagePromptBilingual({ state, getModePrompt: (m: any) => getModePrompt(state, m), setModePrompt: (m: any, v: string) => setModePrompt(state, m, v), persist, onError: (m) => alert(m) });
  // Camera Control (TJ_NODE sentence); off by default
  const cameraImg = (f: string | null | undefined) => (f ? `${getComfyBase()}/view?filename=${encodeURIComponent(f)}&type=input` : "");
  const cameraCtl = createCameraControl(state, {
    persist,
    getReference: () => ["i2i", "edit", "inpaint"].includes((state as any).mode),
    getImageURL: () => cameraImg((state as any).mode === "i2i" ? (state as any).i2iImage : (state as any).mode === "edit" ? (state as any).editImage1 : (state as any).mode === "inpaint" ? (state as any).inpaintImage : null),
    getPrompt: () => getModePrompt(state, state.mode),
    visible: () => (state as any).mode !== "angle" && (state as any).mode !== "faceswap" && (state as any).mode !== "upscale",
    getKey: () => effectiveModeKey(state, state.mode),
  });
  function refreshPromptBox() {
    imgBil.refresh();
    updatePromptCount(); cameraCtl.refresh();
  }
  refreshPromptBox();
  promptTA.addEventListener("input", () => { setModePrompt(state, state.mode, promptTA.value); persist(); updatePromptCount(); cameraCtl.refresh(); });

  promptWrap.append(promptHdr, imgBil.attach(promptTA as HTMLTextAreaElement).el);
  rightPanel.appendChild(promptWrap);

  const llmState = loadLlmState();
  const promptExpandOv = createPromptEditPopup({
    bilingual: imgBil.panel,
    camera: cameraCtl,
    getPromptTA: () => promptTA as HTMLTextAreaElement,
    fetchApi: (path, opts) => comfyApi.fetchApi(path, opts),
    getPrompt: () => getModePrompt(state, state.mode),
    setPrompt: (text) => { setModePrompt(state, state.mode, text); refreshPromptBox(); },
    persist,
    openImageGalleryPicker: (onPick) => openImageGalleryPicker(onPick, undefined, { assets: true }),
    viewUrl: (filename) => api.viewUrl(filename, "", "input"),
    llm: llmState,
    saveLlm: () => saveLlmState(llmState),
    openSettings: () => settingsOv.showTab("LLM"),
    title: "🔍 Prompt Edit",
  });
  const templateOv = createTemplateOverlay(
    () => state.mode,
    (text) => { imgBil.setEnglish(text); persist(); updatePromptCount(); }
  );
  wrap.dataset.tjNode = "qwen2511";
  wrap.appendChild(promptExpandOv.el);
  wrap.appendChild(templateOv.el);

  // ── Seed + Mode + Generate/Stop ────────────────────────────────────────
  const seedInput = numberField(state.seed, (v) => { state.seed = v; persist(); }, 1);
  const seedModeDD = select(
    [{ value: "randomize", label: "Random" }, { value: "fixed", label: "Fixed" }, { value: "increment", label: "+1" }, { value: "decrement", label: "-1" }],
    state.seedMode,
    (v) => { state.seedMode = v; persist(); }
  );
  const seedGenWrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "6px", paddingTop: "8px", borderTop: `1px solid ${C.border}` } });
  const turboCtx: any = { persist };
  const turboToggle = createTurboToggle(state as any, turboCtx);
  seedGenWrap.appendChild(turboToggle.el);
  seedGenWrap.appendChild(cameraCtl.el);
  seedGenWrap.appendChild(panel([row([col([label("SEED"), seedInput]), col([label("MODE"), seedModeDD])])]));
  leftBottomBar.appendChild(seedGenWrap);

  const genBtn = button("✨ Generate", () => generate(), "primary");
  genBtn.style.width = "100%";
  const stopBtn = button("⏹ Stop", () => stopGeneration(), "danger");
  stopBtn.style.width = "100%";
  stopBtn.style.display = "none";
  leftBottomBar.append(genBtn, stopBtn);
  mountRhSwitch(genBtn);

  // ── Overlays ────────────────────────────────────────────────────────────
  const settingsOv = createSettingsOverlay(state, {
    persist,
    get availableLoras() { return availableLoras; },
    set availableLoras(v: string[]) { availableLoras = v; },
    appConfig,
    refreshTurbo: () => turboCtx.refreshTurbo?.(),
    onModelsRefreshed: () => { renderLeftPanel(); },
    onOutputVisibilityChanged: () => renderOutputToggle(),
    onLightningChange: () => { if (state.mode === "t2i" || state.mode === "i2i" || state.mode === "edit" || state.mode === "inpaint" || state.mode === "faceswap" || state.mode === "angle") renderLeftPanel(); },
  } as any);
  wrap.style.position = "relative";
  wrap.appendChild(settingsOv.el);

  const galleryOv = createGalleryOverlay(
    state,
    (meta: any) => { applyReuseMeta(meta); },
    (mode: string, field: string, extra: string | undefined, filename: string) => {
      (state as any)[field] = filename;
      if (extra) state.paintSubMode = extra as PaintSubMode;
      state.mode = mode as QEMode;
      persist();
      renderModeBar();
      renderLeftPanel();
      refreshPromptBox();
      renderSendTo();
      restorePreviewForMode();
    }
  );
  wrap.appendChild(galleryOv.el);

  const helpOv = createHelpOverlay();
  wrap.appendChild(helpOv.el);

  async function resetAllSettings() {
    if (!(await confirmDialog("Reset all settings? Model selection is preserved."))) return;
    const { model, textEncoder, vae } = state;
    Object.assign(state, defaultState({}));
    if (model) state.model = model;
    if (textEncoder) state.textEncoder = textEncoder;
    if (vae) state.vae = vae;
    persist();
    renderModeBar();
    renderLeftPanel();
    refreshPromptBox();
    renderSendTo();
    restorePreviewForMode();
    seedInput.value = String(state.seed ?? 0);
  }

  async function unloadVram() {
    unloadBtn.style.opacity = "0.5";
    try { await api.freeMemory(); }
    finally { setTimeout(() => (unloadBtn.style.opacity = "1"), 2000); }
  }

  function applyReuseMeta(meta: any) {
    if (!meta || !meta.mode) return;
    Object.assign(state, meta);
    persist();
    renderModeBar();
    renderLeftPanel();
    refreshPromptBox();
    renderSendTo();
    restorePreviewForMode();
  }

  // ── Left panel helpers ───────────────────────────────────────────────────
  function sizeFields(getW: () => number | null, setW: (v: number | null) => void, getH: () => number | null, setH: (v: number | null) => void, lockGetter: () => boolean, lockSetter: (v: boolean) => void) {
    let aspect = getW() && getH() ? (getW() as number) / (getH() as number) : 1;
    const wIn = numberField(getW() || 512, (v) => {
      const nv = snap8(v || 512);
      setW(nv);
      if (lockGetter() && aspect > 0) setH(snap8(nv / aspect));
      else if (getH()) aspect = nv / (getH() as number);
      persist();
    }, 8);
    const hIn = numberField(getH() || 512, (v) => {
      const nv = snap8(v || 512);
      setH(nv);
      if (lockGetter() && aspect > 0) setW(snap8(nv * aspect));
      else if (getW()) aspect = (getW() as number) / nv;
      persist();
    }, 8);
    const lockChk = checkboxRow("🔒 Lock ratio", lockGetter(), (v) => { lockSetter(v); if (getW() && getH()) aspect = (getW() as number) / (getH() as number); persist(); });
    return col([row([col([label("W"), wIn]), col([label("H"), hIn])]), lockChk]);
  }

  function loraSection(loras: () => QEState["loras"]) {
    const wrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } });
    function rebuild() {
      clear(wrap);
      loras().forEach((l, i) => {
        const nameOpts = ["none", ...availableLoras.filter((n) => n !== "none")];
        const trigIn = el("input", { type: "text", placeholder: "trigger word", style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "5px", fontSize: "11px" } });
        trigIn.value = l.triggerWord || "";
        trigIn.addEventListener("input", () => { l.triggerWord = trigIn.value; persist(); });
        const nameSel = loraSelect(nameOpts, l.name || "none", async (v) => {
          const prev = l.name;
          l.name = v;
          persist();
          if (v && v !== "none") {
            if (v !== prev) { l.triggerWord = ""; trigIn.value = ""; }
            if (!l.triggerWord) {
              trigIn.placeholder = "Loading…";
              try {
                const tw = await api.getLoraTriggers(v);
                if (tw) { l.triggerWord = tw; trigIn.value = tw; persist(); }
              } catch {}
              trigIn.placeholder = "trigger word";
            }
          } else {
            l.triggerWord = ""; trigIn.value = "";
          }
        });
        const strIn = numberField(l.strength, (v) => { l.strength = v; persist(); }, 0.05);
        const enChk = checkboxRow("on", l.enabled, (v) => { l.enabled = v; persist(); });
        const delBtn = iconBtn("✕", "Remove", () => { loras().splice(i, 1); persist(); rebuild(); });
        const headerRow = el("div", { style: { display: "flex", alignItems: "center", gap: "6px" } }, [
          el("div", { text: "LORA", style: { color: C.muted, fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.04em" } }),
          el("div", { style: { flex: "1" } }),
          enChk,
          delBtn,
        ]);
        wrap.appendChild(panel([
          headerRow,
          nameSel.el,
          row([col([label("Trigger Word"), trigIn]), col([label("Strength"), strIn])]),
        ]));
      });
      if (loras().length < LORA_UI_CAP) {
        wrap.appendChild(button(`+ Add LoRA (max ${LORA_UI_CAP})`, () => { loras().push({ name: "none", strength: 1, triggerWord: "", enabled: true }); persist(); rebuild(); }));
      }
    }
    rebuild();
    return wrap;
  }

  // Faceswap 전용 단일 LoRA 슬롯 (일반 LoRA와 독립, 최대 1개)
  function bfsLoraSection() {
    const wrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } });
    function rebuild() {
      clear(wrap);
      const lora = state.bfsLora;
      if (lora) {
        const nameOpts = ["none", ...availableLoras.filter((n) => n !== "none")];
        const nameSel = loraSelect(nameOpts, lora.name || "none", (v) => { lora.name = v; persist(); });
        const strIn = numberField(lora.strength ?? 1, (v) => { lora.strength = v; persist(); }, 0.05);
        const enChk = checkboxRow("on", lora.enabled !== false, (v) => { lora.enabled = v; persist(); });
        const delBtn = iconBtn("✕", "Remove", () => { state.bfsLora = null; persist(); rebuild(); });
        wrap.appendChild(panel([
          el("div", { style: { display: "flex", alignItems: "center", gap: "6px" } }, [
            el("div", { text: "FACE LORA", style: { color: C.muted, fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.04em" } }),
            el("div", { style: { flex: "1" } }), enChk, delBtn,
          ]),
          nameSel.el,
          col([label("Strength"), strIn]),
        ]));
      } else {
        wrap.appendChild(button("+ Add Face LoRA", () => { state.bfsLora = { name: "none", strength: 1, enabled: true }; persist(); rebuild(); }));
      }
    }
    rebuild();
    return wrap;
  }

  function imageUploadSlot(currentFilename: string | null, onSet: (name: string) => void, onLoad?: (w: number, h: number) => void, probeIfUnknown?: boolean) {
    const wrap = el("div", { style: { border: `2px dashed ${C.border}`, borderRadius: "8px", padding: "8px", textAlign: "center", cursor: "pointer", minHeight: "180px", display: "flex", alignItems: "center", justifyContent: "center", position: "relative", background: C.bg2 } });
    const img = el("img", { style: { maxWidth: "100%", maxHeight: "168px", display: "none", borderRadius: "4px" } });
    const hint = el("div", { text: "Click or drag to upload", style: { color: C.muted, fontSize: "11px" } });
    const fileIn = el("input", { type: "file", accept: "image/*", style: { display: "none" } });
    wrap.append(hint, img, fileIn);
    const clearBtn = el("button", { type: "button", text: "✕", title: "Remove", style: { position: "absolute", top: "4px", right: "4px", zIndex: "3", background: "rgba(0,0,0,0.7)", color: "#fff", border: "none", borderRadius: "4px", width: "20px", height: "20px", cursor: "pointer", fontSize: "11px", padding: "0", display: "none" } });
    clearBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      img.style.display = "none";
      img.src = "";
      hint.style.display = "";
      clearBtn.style.display = "none";
      onSet("");
    });
    wrap.appendChild(clearBtn);
    async function handleFile(file: File) {
      hint.textContent = "Uploading…";
      try {
        const name = await api.uploadImage(file, file.name);
        onSet(name);
        const url = api.viewUrl(name, "", "input", Date.now());
        img.src = url;
        img.style.display = "block";
        hint.style.display = "none";
        clearBtn.style.display = "block";
        if (onLoad) {
          const probe = new Image();
          probe.onload = () => onLoad(probe.naturalWidth, probe.naturalHeight);
          probe.src = url;
        }
      } catch (e: any) { hint.textContent = "Upload failed: " + (e.message || e); }
    }
    function applyPicked(name: string) {
      onSet(name);
      const url = api.viewUrl(name, "", "input", Date.now());
      img.src = url;
      img.style.display = "block";
      hint.style.display = "none";
      clearBtn.style.display = "block";
      if (onLoad) {
        const probe = new Image();
        probe.onload = () => onLoad(probe.naturalWidth, probe.naturalHeight);
        probe.src = url;
      }
    }
    const galleryBtn = el("button", { type: "button", text: "🖼", title: "Pick from gallery", style: { position: "absolute", bottom: "4px", left: "4px", zIndex: "3", background: "rgba(0,0,0,0.7)", color: "#fff", border: "none", borderRadius: "4px", width: "22px", height: "22px", cursor: "pointer", fontSize: "12px", padding: "0" } });
    galleryBtn.addEventListener("click", (e) => { e.stopPropagation(); openImageGalleryPicker((name) => applyPicked(name), undefined, { assets: true }); });
    wrap.appendChild(galleryBtn);

    wrap.addEventListener("click", () => fileIn.click());
    fileIn.addEventListener("change", () => { if (fileIn.files?.[0]) handleFile(fileIn.files[0]); });
    wrap.addEventListener("dragover", (e) => { e.preventDefault(); wrap.style.borderColor = BRAND; });
    wrap.addEventListener("dragleave", () => { wrap.style.borderColor = C.border; });
    wrap.addEventListener("drop", (e) => { e.preventDefault(); wrap.style.borderColor = C.border; const f = e.dataTransfer?.files?.[0]; if (f) handleFile(f); });

    // A saved file that no longer exists would show a broken-image icon: show the empty card instead,
    // and forget the saved name when the server says the file is gone (404). (node c79a4c9)
    img.addEventListener("error", async () => {
      if (!img.getAttribute("src")) return;
      const checked = img.src;
      const gone = await fetch(checked, { method: "HEAD" }).then((r) => r.status === 404, () => false);
      if (img.src !== checked) return;   // replaced while the check ran: leave the new image (and its saved name) alone
      img.style.display = "none";
      hint.style.display = "";
      clearBtn.style.display = "none";
      if (gone) onSet("");
    });

    if (currentFilename) {
      const url = api.viewUrl(currentFilename, "", "input");
      img.src = url;
      img.style.display = "block";
      hint.style.display = "none";
      clearBtn.style.display = "block";
      if (onLoad && probeIfUnknown) {
        const probe = new Image();
        probe.onload = () => onLoad(probe.naturalWidth, probe.naturalHeight);
        probe.src = url;
      }
    }
    return wrap;
  }

  function samplingSection() {
    return el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } }, [
      row([
        col([label("Steps"), numberField(state.steps, (v) => { state.steps = Math.max(1, Math.round(v) || 1); persist(); })]),
        col([label("CFG"), numberField(state.cfg, (v) => { state.cfg = Math.max(0, v || 0); persist(); }, 0.1)]),
      ]),
      row([col([label("Sampler"), select(withCurrent(SAMPLERS, state.sampler), state.sampler, (v) => { state.sampler = v; persist(); })]), col([label("Scheduler"), select(withCurrent(SCHEDULERS, state.scheduler), state.scheduler, (v) => { state.scheduler = v; persist(); })])]),
    ]);
  }

  // ── ANGLE 모드 전용 패널 ────────────────────────────────────────────────
  function angleSection() {
    const wrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } });

    const uploadWrap = el("div", { style: { border: `2px dashed ${C.border}`, borderRadius: "8px", padding: "8px", textAlign: "center", cursor: "pointer", position: "relative", background: C.bg2 } });
    const hint = el("div", { text: "Click or drag to upload a subject image (optional)", style: { color: C.muted, fontSize: "11px" } });
    const fileIn = el("input", { type: "file", accept: "image/*", style: { display: "none" } });
    uploadWrap.append(hint, fileIn);
    let subjectImg: HTMLImageElement | null = null;
    async function handleFile(file: File) {
      hint.textContent = "Uploading…";
      try {
        const name = await api.uploadImage(file, file.name);
        state.angleCameraImage = name;
        persist();
        hint.textContent = "Click or drag to upload a subject image (optional)";
        loadSubjectPreview(name);
      } catch (e: any) { hint.textContent = "Upload failed: " + (e.message || e); }
    }
    uploadWrap.addEventListener("click", () => fileIn.click());
    fileIn.addEventListener("change", () => { if (fileIn.files?.[0]) handleFile(fileIn.files[0]); });
    uploadWrap.addEventListener("dragover", (e) => { e.preventDefault(); uploadWrap.style.borderColor = BRAND; });
    uploadWrap.addEventListener("dragleave", () => { uploadWrap.style.borderColor = C.border; });
    uploadWrap.addEventListener("drop", (e) => { e.preventDefault(); uploadWrap.style.borderColor = C.border; const f = e.dataTransfer?.files?.[0]; if (f) handleFile(f); });
    wrap.appendChild(panel([label("Subject Image"), uploadWrap]));

    const promptPreview = el("div", { style: { fontSize: "11px", color: C.muted, fontFamily: "monospace", padding: "6px 8px", background: C.bg2, borderRadius: "6px", wordBreak: "break-all" } });
    function updatePromptPreview() {
      promptPreview.textContent = buildAnglePrompt(state.angleHorizontal, state.angleVertical, state.angleZoom);
    }

    const scene = createAngleScene(state, () => subjectImg, (axis, val) => {
      if (axis === "h") state.angleHorizontal = val;
      else if (axis === "v") state.angleVertical = val;
      else state.angleZoom = val;
      persist();
      scene.draw();
      updatePromptPreview();
    });
    function loadSubjectPreview(name: string) {
      const im = new Image();
      im.onload = () => { subjectImg = im; scene.draw(); };
      im.src = api.viewUrl(name, "", "input", Date.now());
    }
    if (state.angleCameraImage) loadSubjectPreview(state.angleCameraImage);

    const canvasWrap = el("div", { style: { display: "flex", justifyContent: "center", padding: "8px", background: C.bg1, borderRadius: "8px", border: `1px solid ${C.border}` } });
    canvasWrap.appendChild(scene.el);
    wrap.appendChild(canvasWrap);

    const legend = el("div", { style: { display: "flex", gap: "10px", justifyContent: "center", fontSize: "10px", color: C.muted } }, [
      el("span", { text: "● H (azimuth)", style: { color: "#e91e8c" } }),
      el("span", { text: "● V (elevation)", style: { color: "#00e5c8" } }),
      el("span", { text: "● Z (zoom)", style: { color: "#ffd740" } }),
    ]);
    wrap.appendChild(legend);

    const hSel = select(ANGLE_H_OPTS.map((o) => ({ value: String(o.value), label: o.label })), String(state.angleHorizontal), (v) => { state.angleHorizontal = Number(v); persist(); scene.draw(); updatePromptPreview(); });
    const vSel = select(ANGLE_V_OPTS.map((o) => ({ value: String(o.value), label: o.label })), String(state.angleVertical), (v) => { state.angleVertical = Number(v); persist(); scene.draw(); updatePromptPreview(); });
    const zSel = select(ANGLE_Z_OPTS.map((o) => ({ value: String(o.value), label: o.label })), String(state.angleZoom), (v) => { state.angleZoom = Number(v); persist(); scene.draw(); updatePromptPreview(); });
    wrap.appendChild(panel([
      label("Presets"),
      row([col([label("H"), hSel]), col([label("V"), vSel]), col([label("Z"), zSel])]),
      button("Reset to Front", () => { state.angleHorizontal = 0; state.angleVertical = 0; state.angleZoom = 5; persist(); hSel.value = "0"; vSel.value = "0"; zSel.value = "5"; scene.draw(); updatePromptPreview(); }),
    ]));

    wrap.appendChild(panel([label("Prompt Preview (auto-generated, appended to the prompt)"), promptPreview]));
    updatePromptPreview();
    return wrap;
  }

  function renderLeftPanel() {
    clear(leftScroll);
    if (state.mode === "t2i") {
      const matched = RESOLUTIONS.find((r) => r.w === state.width && r.h === state.height);
      const isCustom = !matched || matched.label === "Custom";
      const customRow = row([col([label("W"), numberField(state.width, (v) => { state.width = Math.max(64, snap8(v)) || 1024; persist(); }, 8)]), col([label("H"), numberField(state.height, (v) => { state.height = Math.max(64, snap8(v)) || 1024; persist(); }, 8)])]);
      customRow.style.display = isCustom ? "flex" : "none";
      const resSel = select(RESOLUTIONS.map((r) => ({ value: r.label, label: r.label })), isCustom ? "Custom" : matched!.label, (v) => {
        const p = RESOLUTIONS.find((r) => r.label === v);
        if (p && p.w > 0) { state.width = p.w; state.height = p.h; persist(); customRow.style.display = "none"; }
        else customRow.style.display = "flex";
      });
      leftScroll.appendChild(panel([label("Resolution"), resSel, customRow]));
      leftScroll.appendChild(panel([label("Sampling"), samplingSection()]));
      leftScroll.appendChild(panel([label("LoRA"), loraSection(() => state.loras)]));
    } else if (state.mode === "i2i") {
      leftScroll.appendChild(panel([
        label("Source Image"),
        imageUploadSlot(state.i2iImage, (name) => { state.i2iImage = name; persist(); }, (w, h) => { state.i2iWidth = snap8(w); state.i2iHeight = snap8(h); persist(); renderLeftPanel(); }, !state.i2iWidth || !state.i2iHeight),
        sizeFields(() => state.i2iWidth, (v) => (state.i2iWidth = v), () => state.i2iHeight, (v) => (state.i2iHeight = v), () => state.i2iLockRatio, (v) => (state.i2iLockRatio = v)),
      ]));
      leftScroll.appendChild(panel([label("Denoise"), numberField(state.i2iDenoise, (v) => { state.i2iDenoise = Math.max(0, Math.min(1, v)); persist(); }, 0.01)]));
      leftScroll.appendChild(panel([label("Sampling"), samplingSection()]));
      leftScroll.appendChild(panel([label("LoRA"), loraSection(() => state.loras)]));
    } else if (state.mode === "edit") {
      leftScroll.appendChild(panel([label("Ref Image 1 (main)"), imageUploadSlot(state.editImage1, (name) => { state.editImage1 = name; persist(); })]));
      leftScroll.appendChild(panel([label("Ref Image 2"), imageUploadSlot(state.editImage2, (name) => { state.editImage2 = name; persist(); })]));
      state.editRefImages.forEach((imgState, i) => {
        const removeBtn = iconBtn("✕", "Remove", () => { state.editRefImages.splice(i, 1); persist(); renderLeftPanel(); });
        removeBtn.style.cssText += "position:absolute;top:6px;left:6px;z-index:2;background:rgba(180,0,0,0.85);border-radius:50%;width:20px;height:20px;padding:0;";
        const card = el("div", { style: { position: "relative" } }, [
          removeBtn,
          panel([label(`Ref Image ${i + 3}`), imageUploadSlot(imgState.filename, (name) => { imgState.filename = name; persist(); })]),
        ]);
        leftScroll.appendChild(card);
      });
      if (state.editRefImages.length < MAX_EDIT_REFS - 2) {
        leftScroll.appendChild(button("+ Add Ref Image", () => { state.editRefImages.push({ filename: null }); persist(); renderLeftPanel(); }));
      }
      leftScroll.appendChild(panel([
        label("Output Size Source"),
        select([{ value: "img1", label: "Match Image 1 size" }, { value: "manual", label: "Manual" }], state.editSizeSource || "img1", (v) => { state.editSizeSource = v; persist(); }),
      ]));
      leftScroll.appendChild(panel([label("Sampling"), samplingSection()]));
      leftScroll.appendChild(panel([label("LoRA"), loraSection(() => state.loras)]));
    } else if (state.mode === "inpaint") {
      const subRow = row([
        button("Inpaint", () => { state.paintSubMode = "inpaint"; persist(); renderLeftPanel(); refreshPromptBox(); restorePreviewForMode(); renderSendTo(); }, state.paintSubMode === "inpaint" ? "primary" : "default"),
        button("Outpaint", () => { state.paintSubMode = "outpaint"; persist(); renderLeftPanel(); refreshPromptBox(); restorePreviewForMode(); renderSendTo(); }, state.paintSubMode === "outpaint" ? "primary" : "default"),
      ]);
      leftScroll.appendChild(panel([subRow]));

      leftScroll.appendChild(panel([
        label("Source Image"),
        imageUploadSlot(state.inpaintImage, (name) => { state.inpaintImage = name; state.inpaintMaskImage = null; persist(); if (state.paintSubMode === "inpaint") editor?.loadSourceImage(name); }),
      ]));

      let editor: ReturnType<typeof createMaskEditor> | null = null;
      if (state.paintSubMode === "inpaint") {
        editor = createMaskEditor(state, persist);
        leftScroll.appendChild(panel([label("Mask Editor (purple = regenerate / black = keep)"), editor.editorPanel]));
        if (state.inpaintImage) editor.loadSourceImage(state.inpaintImage);
        inpaintAutoSave = editor.autoSaveIfNeeded;
        leftScroll.appendChild(panel([label("Denoise"), numberField(state.inpaintDenoise ?? 0.85, (v) => { state.inpaintDenoise = Math.max(0.1, Math.min(1, v)); persist(); }, 0.01)]));
      } else {
        inpaintAutoSave = null;
        leftScroll.appendChild(panel([
          label("Expansion (px)"),
          row([col([label("Up"), numberField(state.outpaintUp ?? 0, (v) => { state.outpaintUp = Math.max(0, v); persist(); }, 64)]), col([label("Down"), numberField(state.outpaintDown ?? 0, (v) => { state.outpaintDown = Math.max(0, v); persist(); }, 64)])]),
          row([col([label("Left"), numberField(state.outpaintLeft ?? 0, (v) => { state.outpaintLeft = Math.max(0, v); persist(); }, 64)]), col([label("Right"), numberField(state.outpaintRight ?? 0, (v) => { state.outpaintRight = Math.max(0, v); persist(); }, 64)])]),
        ]));
        leftScroll.appendChild(panel([
          label("Pad Color (R G B)"),
          row([
            col([label("R"), numberField(state.outpaintPadR ?? 0, (v) => { state.outpaintPadR = Math.max(0, Math.min(255, Math.round(v))); persist(); }, 1)]),
            col([label("G"), numberField(state.outpaintPadG ?? 0, (v) => { state.outpaintPadG = Math.max(0, Math.min(255, Math.round(v))); persist(); }, 1)]),
            col([label("B"), numberField(state.outpaintPadB ?? 0, (v) => { state.outpaintPadB = Math.max(0, Math.min(255, Math.round(v))); persist(); }, 1)]),
          ]),
        ]));
      }
      leftScroll.appendChild(panel([label("Sampling"), samplingSection()]));
      leftScroll.appendChild(panel([label("LoRA"), loraSection(() => state.loras)]));
    } else if (state.mode === "faceswap") {
      leftScroll.appendChild(panel([label("Target Image (scene)"), imageUploadSlot(state.faceswapTarget, (name) => { state.faceswapTarget = name; persist(); })]));
      leftScroll.appendChild(panel([label("Source Face"), imageUploadSlot(state.faceswapSource, (name) => { state.faceswapSource = name; persist(); })]));
      leftScroll.appendChild(panel([label("Denoise"), numberField(state.faceswapDenoise ?? 1, (v) => { state.faceswapDenoise = Math.max(0, Math.min(1, v)); persist(); }, 0.01)]));
      leftScroll.appendChild(panel([label("Sampling"), samplingSection()]));
      leftScroll.appendChild(el("div", { text: "⚠ Face LoRA is applied separately from regular LoRAs — max 1.", style: { color: "#FFD700", fontSize: "11px", fontWeight: "600", padding: "6px 8px", background: "rgba(255,215,0,0.08)", border: "1px solid rgba(255,215,0,0.3)", borderRadius: "6px" } }));
      leftScroll.appendChild(panel([label("Face LoRA"), bfsLoraSection()]));
    } else if (state.mode === "angle") {
      leftScroll.appendChild(angleSection());
      leftScroll.appendChild(panel([label("Sampling"), samplingSection()]));
      leftScroll.appendChild(el("div", { text: "⚠ Camera Angle LoRA, once selected in Settings, is applied automatically to ANGLE-mode generation.", style: { color: "#FFD700", fontSize: "11px", fontWeight: "600", padding: "6px 8px", background: "rgba(255,215,0,0.08)", border: "1px solid rgba(255,215,0,0.3)", borderRadius: "6px" } }));
    } else if (state.mode === "upscale") {
      const vosrBody = mountVosrPanel(state, persist);
      const seedBody = el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } });
      mountUpscaleMethodTabs(leftScroll, state, persist, { vosr: vosrBody, seedvr2: seedBody });
      leftScroll.appendChild(panel([label("Source Image"), imageUploadSlot(state.upscaleImage, (name) => { state.upscaleImage = name; persist(); })]));
      leftScroll.appendChild(vosrBody); leftScroll.appendChild(seedBody);
      const ditSel = searchableSelect(["none"], state.upscaleDitModel, (v) => { state.upscaleDitModel = v; persist(); });
      const vaeSel = searchableSelect(["none"], state.upscaleVaeModel, (v) => { state.upscaleVaeModel = v; persist(); });
      api.getSeedVR2Models().then((d) => {
        const opts = ["none", ...(d.models || []).filter((m) => m !== "none")];
        if (opts.length > 1) {
          (ditSel.el.querySelector("select") as HTMLSelectElement)?.replaceChildren(...opts.map((o) => el("option", { value: o, text: o })));
          (vaeSel.el.querySelector("select") as HTMLSelectElement)?.replaceChildren(...opts.map((o) => el("option", { value: o, text: o })));
          ditSel.setValue(state.upscaleDitModel);
          vaeSel.setValue(state.upscaleVaeModel);
        }
      }).then(() => fillSeedvr2(ditSel, vaeSel));
      seedBody.appendChild(panel([label("DiT Model"), ditSel.el]));
      seedBody.appendChild(panel([label("VAE Model"), vaeSel.el, el("div", { text: "Models → models/SEEDVR2/", style: { fontSize: "10px", color: C.muted } })]));
      seedBody.appendChild(panel([
        label("Upscale Settings"),
        row([col([label("Resolution (short edge)"), numberField(state.upscaleResolution ?? 2048, (v) => { state.upscaleResolution = v; persist(); }, 2)]), col([label("Max Resolution"), numberField(state.upscaleMaxResolution ?? 4096, (v) => { state.upscaleMaxResolution = v; persist(); }, 2)])]),
        row([col([label("Batch Size (4n+1)"), numberField(state.upscaleBatchSize ?? 1, (v) => { state.upscaleBatchSize = v; persist(); }, 4)]), col([label("Blocks to Swap"), numberField(state.upscaleBlocksToSwap ?? 0, (v) => { state.upscaleBlocksToSwap = v; persist(); }, 1)])]),
        row([col([label("Attention Mode"), select(SEEDVR2_ATTN_MODES, state.upscaleAttentionMode, (v) => { state.upscaleAttentionMode = v; persist(); })]), col([label("Color Correction"), select(SEEDVR2_COLOR_MODES, state.upscaleColorCorrection, (v) => { state.upscaleColorCorrection = v; persist(); })])]),
        col([label("Offload Device"), select(["cpu", "cuda:0"], state.upscaleOffloadDevice, (v) => { state.upscaleOffloadDevice = v; persist(); })]),
        row([col([label("Input Noise Scale"), numberField(state.upscaleInputNoiseScale ?? 0, (v) => { state.upscaleInputNoiseScale = v; persist(); }, 0.01)]), col([label("Latent Noise Scale"), numberField(state.upscaleLatentNoiseScale ?? 0, (v) => { state.upscaleLatentNoiseScale = v; persist(); }, 0.01)])]),
      ]));
    }
    leftScroll.prepend(cameraCtl.panel);
    cameraCtl.refresh();
  }

  let inpaintAutoSave: (() => Promise<boolean>) | null = null;
  renderLeftPanel();

  // ── External queue banner ─────────────────────────────────────────────
  function startQueuePolling() {
    viewInterval(async () => {
      const q = await api.getQueueStatus();
      if (samplingActive) { externalQueueBanner.style.display = "none"; return; }
      if (queuedPromptId && (q.runningPromptIds.includes(queuedPromptId) || q.pendingPromptIds.includes(queuedPromptId))) {
        externalQueueBanner.style.display = "block";
        externalQueueBanner.textContent = q.pendingPromptIds.includes(queuedPromptId) ? "My request is pending…" : "My request is running…";
      } else if (q.running > 0 || q.pending > 0) {
        externalQueueBanner.style.display = "block";
        externalQueueBanner.textContent = `⚠ ComfyUI queue: ${q.running} running · ${q.pending} pending — if this screen didn't queue it, progress/preview won't show here.`;
      } else {
        externalQueueBanner.style.display = "none";
        queuedPromptId = null;
      }
    }, 4000);
  }
  startQueuePolling();

  // ── Generate / Stop ────────────────────────────────────────────────────
  async function generate() {
    if (samplingActive) return;
    if (!state.model || state.model === "none") { warnTag.textContent = "⚙ Set Model / Text Encoder / VAE in Settings"; return; }
    if (!state.textEncoder || state.textEncoder === "none") { warnTag.textContent = "⚙ Set Text Encoder in Settings"; return; }
    if (!state.vae || state.vae === "none") { warnTag.textContent = "⚙ Set VAE in Settings"; return; }
    if (state.mode === "i2i" && !state.i2iImage) { warnTag.textContent = "Upload an I2I source image"; return; }
    if (state.mode === "edit" && !state.editImage1) { warnTag.textContent = "Upload Image 1 for Edit mode"; return; }
    if (state.mode === "faceswap") {
      if (!state.faceswapTarget) { warnTag.textContent = "Upload a Faceswap Target image"; return; }
      if (!state.faceswapSource) { warnTag.textContent = "Upload a Faceswap Source Face image"; return; }
    }
    if (state.mode === "inpaint") {
      if (state.paintSubMode === "inpaint") {
        if (!state.inpaintImage) { warnTag.textContent = "Upload an Inpaint source image"; return; }
        const saved = await inpaintAutoSave?.().catch(() => false);   // sends the mask as painted now, no Save Mask press needed
        if (!saved) { warnTag.textContent = "Paint and save a mask"; return; }
      } else {
        if (!state.inpaintImage) { warnTag.textContent = "Upload an Outpaint source image"; return; }
        const total = (state.outpaintUp || 0) + (state.outpaintDown || 0) + (state.outpaintLeft || 0) + (state.outpaintRight || 0);
        if (total <= 0) { warnTag.textContent = "Enter an Expansion value for at least one direction"; return; }
      }
    }
    if (state.mode === "upscale") {
      if (!state.upscaleImage) { warnTag.textContent = "Upload an Upscale source image"; return; }
      if (state.upscaleMethod === "seedvr2" && (!state.upscaleDitModel || state.upscaleDitModel === "none" || !state.upscaleVaeModel || state.upscaleVaeModel === "none")) { warnTag.textContent = "Select the SeedVR2 DiT/VAE models"; return; }
    }
    warnTag.textContent = "";

    if (state.seedMode === "randomize") { state.seed = randomSeed(); seedInput.value = String(state.seed); }
    else if (state.seedMode === "increment") { state.seed = (state.seed || 0) + 1; seedInput.value = String(state.seed); }
    else if (state.seedMode === "decrement") { state.seed = Math.max(0, (state.seed || 0) - 1); seedInput.value = String(state.seed); }
    persist();

    samplingActive = true;
    genBtn.style.display = "none";
    stopBtn.style.display = "block";
    statusText.textContent = "Queuing…";
    progressInner.style.width = "0%";
    externalQueueBanner.style.display = "none";

    if (state.autoEnhance && getModePrompt(state, state.mode).trim()) {
      statusText.textContent = "Enhancing…";
      try {
        const enhanced = await promptExpandOv.enhance(getModePrompt(state, state.mode));
        setModePrompt(state, state.mode, enhanced); refreshPromptBox(); persist();
      } catch (e: any) {
        statusText.textContent = `Auto Enhance failed: ${e.message || e}`;
        samplingActive = false;
        genBtn.style.display = "block";
        stopBtn.style.display = "none";
        return;
      }
      statusText.textContent = "Queuing…";
    }

    try {
      statusText.textContent = "Translating…"; await imgBil.ensure(); statusText.textContent = "Queuing…";
    } catch (e: any) {
      statusText.textContent = `Translate failed: ${e.message || e}`;
      samplingActive = false;
      genBtn.style.display = "block";
      stopBtn.style.display = "none";
      return;
    }

    try {
      // Camera Control: its sentence joins the prompt only while the graph is built
      const cam = await cameraCtl.applyTemp();
      const _turbo = chainRestore(cam?.restore ?? null, applyTurboTemp(state as any));
      let graph: any;
      try { graph = buildGraph(state); } finally { _turbo?.(); }
      await addLivePreview(graph, "qwen2511", comfyApi);
      const result = await queuePrompt(graph, {
        onProgress: (v, m) => {
          statusText.textContent = `Sampling ${v}/${m}`;
          progressInner.style.width = `${Math.round((v / m) * 100)}%`;
        },
      });
      const out = Object.values(result.byNode).find((o: any) => o.images?.length) as any;
      if (out) {
        const im = out.images[0];
        modeResults[resultKey()] = { filename: im.filename, subfolder: im.subfolder || "", type: im.type || "output" };
        restorePreviewForMode();
        renderSendTo();
        if (state.outputMode !== "preview") {
          await api.saveMeta(im.filename, im.subfolder || "", { ...state, prompt: getModePrompt(state, state.mode), ...(cam?.meta || {}) }).catch(() => {});
        }
      }
      statusText.textContent = "Done";
      progressInner.style.width = "100%";
    } catch (e: any) {
      statusText.textContent = `Error: ${e.message || e}`;
      restorePreviewForMode();
    } finally {
      samplingActive = false;
      genBtn.style.display = "block";
      stopBtn.style.display = "none";
    }
  }

  function stopGeneration() {
    api.interrupt().catch(() => {});
    statusText.textContent = "Stopping…";
    window.setTimeout(() => {
      if (samplingActive) {
        samplingActive = false;
        genBtn.style.display = "block";
        stopBtn.style.display = "none";
        statusText.textContent = "Stopped";
      }
    }, 6000);
  }

  applyMobileCollapsibleLayout(body, leftPanel, leftScroll, rightPanel);

  viewListener(document, "keydown", (e) => {
    if (e.key !== "Escape") return;
    if (promptExpandOv.el.style.display !== "none") { promptExpandOv.hide(); return; }
    if (templateOv.el.style.display !== "none") { templateOv.hide(); return; }
    if (helpOv.el.style.display !== "none") { helpOv.hide(); return; }
    if (settingsOv.el.style.display !== "none") { settingsOv.hide(); return; }
    if (galleryOv.el.style.display !== "none") { galleryOv.hide(); return; }
  });
}

function createHelpOverlay() {
  const ov = el("div", { style: { position: "fixed", inset: "0", zIndex: "10001", background: "rgba(0,0,0,0.85)", display: "none", alignItems: "center", justifyContent: "center" } });
  const box = el("div", { style: { background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "16px", width: "min(640px, 92vw)", maxHeight: "85vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: "10px" } });
  const hdr = el("div", { style: { display: "flex", alignItems: "center", gap: "8px" } });
  hdr.append(el("div", { text: "❔ Qwen Image Edit 2511 Help", style: { color: "#fff", fontSize: "14px", fontWeight: "700", flex: "1" } }), button("✕", () => (ov.style.display = "none"), "danger"));
  const body = el("div", { style: { color: C.text, fontSize: "12px", lineHeight: "1.7" } });
  body.innerHTML = `
    <b>Modes</b>: T2I, I2I, Edit (up to 5 reference images), PAINT (Inpaint/Outpaint submodes), Faceswap, Angle (3D camera control), Upscale (SeedVR2).<br>
    <b>PAINT mode</b>: switch with the Inpaint/Outpaint buttons up top. Inpaint paints a mask with the brush; Outpaint sets expansion direction (px) and padding color.<br>
    <b>Angle mode</b>: drag the canvas's ring (H, pink) / arc (V, cyan) / bar (Z, yellow), or pick a preset from the dropdown, to set the camera angle. The prompt is generated automatically.<br>
    <b>Lightning LoRA</b>: enabling it in ⚙ Settings auto-switches to Steps=8/CFG=1 for 4-step fast generation.<br>
    <b>Faceswap</b>: needs a Target (scene) + Source (face) image; the dedicated Face LoRA applies separately from regular LoRAs, max 1.<br>
    <b>Prompt</b>: apply a style template from 📋 Templates, or expand it with a local LLM via 🔍 Expand/LLM.<br>
    <b>Top icons</b>: ↺ Reset (full reset, keeps model selection) · ⇌ Compare (original/result) · 🗑 Unload VRAM · ⚙ Settings · 🖼 Gallery.
  `;
  box.append(hdr, body);
  ov.appendChild(box);
  ov.addEventListener("click", (e) => { if (e.target === ov) ov.style.display = "none"; });
  return { el: ov, show() { ov.style.display = "flex"; }, hide() { ov.style.display = "none"; } };
}
