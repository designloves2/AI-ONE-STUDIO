// view.ts — MiniMax H3 ONE STUDIO, 웹 레이아웃 재설계판.
// 원본은 ComfyUI 노드 위젯(정사각형에 가까운 고정 1000x820 박스) 안에서 좌측 320px 컨트롤 +
// 우측 프리뷰/프롬프트 구조였다. 여기서는 그 정사각형 제약을 버리고, 넓어진 가로 폭을
// 살려 좌측 컨트롤 레일(고정폭, 스크롤) + 우측 프리뷰/프롬프트(넓은 가변폭)로 재배치했다.
// 백엔드 연결은 다음 단계(§4-2) — 지금은 정적 UI + 로컬 상태 저장까지만 동작한다.
import { assetRegisterButton, assetResult } from "../../shared/assetRegister";
import { loraSelect } from "../../shared/loraList";
import type { MinimaxState } from "./core";
import { viewInterval } from "../../shared/viewScope";
import {
  ASPECTS,
  IMAGE_GEN_MODES,
  CHARSHEET_FRAMES,
  CHARSHEET_DEFAULT_FRAME_INDICES,
  CHARSHEET_PROMPT_TEMPLATE,
  ATTN_BACKENDS,
  ATTN_FORWARDS,
  BLOCK_CACHES,
  H3_OPTIMIZERS,
  TURBO_MODES,
  CLIP_LENGTHS,
  FPS,
  SAMPLERS,
  SUBFOLDER,
  TEMP_PREVIEW_SUBFOLDER,
  UPSCALE_MODES,
  FLASHVSR_MODELS,
  FLASHVSR_MODES,
  TAOMATE_MAX_MP,
  RECAVSR_COLOR_FIX,
  RECAVSR_DECODERS,
  RECAVSR_KERNELS,
  RECAVSR_ENCODERS,
  attnBackendBlockedReason,
  attnForwardBlockedReason,
  attnForwardOverlapNote,
  h3OptimizerBlockedReason,
  h3OptimizerOverlapNote,
  activePrompts,
  alignFrameCount,
  blockCacheBlockedReason,
  clipPlan,
  composeClipPrompt,
  configIssues,
  continuityModesFor,
  defaultState,
  explainGenerationError,
  formatDuration,
  framesToSeconds,
  generationModesFor,
  groupShots,
  loadState,
  parseBrief,
  promptFirstFrame,
  PIPELINE_PRESETS,
  matchPreset,
  matchUserPreset,
  applyPreset,
  presetFromState,
  type UserPipelinePreset,
  type PipelinePreset,
  composeStitchedPrompt,
  buildAgentJob,
  clipAssets,
  flLibrarySource,
  clipFramesFor,
  clipSecondsFor,
  promptOverrides,
  promptEnabled,
  promptText,
  randomSeed,
  resolveResolution,
  saveState,
  turboModesFor,
} from "./core";
import { attachPanZoom } from "../../shared/panZoom";
import { addLivePreview, listenLivePreview, showStepBar, hideStepBar } from "../../shared/livePreview";
import { fetchOrModels } from "../../shared/llmBackendPanel";
import { SAMPLERS as FULL_SAMPLERS, SCHEDULERS as FULL_SCHEDULERS, withCurrent } from "../../shared/samplerLists";
import { applyMobileCollapsibleLayout, openFullscreen, button, checkboxRow, clear, col, el, helpDot, iconBtn, label, labelHelp, modeBar, numberField, panel, row, select, promptDialog, confirmDialog } from "../../shared/ui";
import { keepTabAlive } from "../../shared/tabKeepAlive";
import { takeReuse } from "../../shared/galleryHandoff";
import { openAudioGalleryPicker } from "../../shared/audioGalleryPicker";
import { C, BRAND } from "../../identity";
import { createPromptEditOverlay, imageToB64 } from "./promptEdit";
import { createSettingsOverlay, type SettingsCtx } from "./settings";
import { createGalleryOverlay } from "./galleryOverlay";
import { createImageGalleryOverlay } from "./imageGalleryOverlay";
import { mountImagePanel, imageSlot } from "./imagesPanel";
import { createCommonPromptOverlay } from "./commonPromptOverlay";
import { createTemplateOverlay } from "../../shared/promptTemplateOverlay";
import { renderDepBanner } from "./depBanner";
import { COMFY_OFFLINE, retryWhileOffline } from "../../shared/comfyOffline";
import {
  checkInputExists,
  getUserPresets,
  saveUserPresets,
  copyOutputToInput,
  freeMemory,
  getLoraTriggers,
  getMediaFiles,
  getMediaInfo,
  getModels,
  getNodeAvailability,
  getQueueStatus,
  getVideoInfo,
  interrupt,
  outputViewUrl,
  pickChainFrame,
  saveMeta,
  setLastResult,
  stitchClips,
  uploadMedia,
  viewUrl,
  deleteVideo,
  deleteImage,
  analyzeImagesOpenRouter,
  analyzeImagesNative,
  analyzeImageLlama,
  writeBriefOpenRouter,
  writeBriefNative,
  writeBriefLlama,
  analyzeImagesCustom,
  writeBriefCustom,
  scanFaceRefine,
  listPromptSets,
  getPromptSet,
  getClipLastFrame,
  saveConfig,
  type PromptSetData,
} from "./api";
import { comfyApi, isOwnPrompt, queuePrompt } from "./comfyClient";
import { isCloud, RH_NO } from "../../shared/cloudMode";
import { needs, localDead } from "../../shared/installDetect";
import { createImagePromptEdit, imageLibraryRef, imageRefCount, resolveLibraryRefs } from "./imagePromptEdit";
import { createCameraControl, type CameraControl } from "../../shared/cameraControl";
import { createGrainControl, applyGrain } from "../../shared/filmGrain";
import { iconSwitch, switchStrip } from "../../shared/switchStrip";
import { codecOf, codecAvailable, codecBlocked, expandForCodec, CODEC_NODES } from "./codecopsd";
import { mountPromptButtons } from "../../shared/promptHeader";
import { reflib } from "../../shared/reflibApi";
import { mountLibraryRefs, emptyAssetRef, sourceToggle } from "../../shared/reflibRefpanel";
import { buildClipGraph, buildLtxUpscaleGraph, buildFaceRefineGraph, buildOfficialImageGraph, buildCharacterSheetVideoGraph, buildCharacterSheetGridGraph, buildPostprocessGraph, NODE_IDS, ONE_TAKE_OVERLAP_FRAMES, previewNodeKey, turboEffective, turboFallbackReason, effectiveSteps, TAOMATE_NODES, taomateParamsFromState } from "./graphBuilder";
import { hiresActive, hiresSizes, hiresMp, hiresSplitStep, hiresTotalSteps, hiresHighSteps, sizeForMp, ppH3State, ppH3Kind, PP_H3_UP_MODELS, tiledTileCount, normalizeAssetRef, h3ProtectWords } from "./core";
import { attachBilingual, type BilingualHandle } from "../../shared/bilingualUi";
import { ensureEnglish, fieldNeedsEnglish, fieldSetBoth } from "../../shared/bilingual";
import { translateLlm } from "../../shared/translateConfig";
import { getUseKo } from "../../shared/koSetting";
import { mountAssetBrowser } from "../../shared/reflibBrowser";
import { registerAssetScreen, assetViewChanged } from "../../shared/studioScreens";
import { normalizeRefMod, refModAvailable, refModNames, listRefMods, tokensOf, REFMOD_MAX_SLOTS, REFMOD_REPO } from "./refmod";
import { assetRefActive } from "../../shared/reflibRefpanel";
import { libraryRefFor, libraryContextCached } from "../../shared/reflibLlm";
import { attachAtComplete } from "../../shared/reflibAt";
import { ltxUpscaleReady, ltxUpscaleMissing, type LtxLoraEntry } from "./core";
import { faceRefineReady, faceRefineMissing } from "./core";
import { attachLeftResize } from "../../shared/leftResize";
import { mountRhSwitch, rhOn, rhActive } from "../../shared/rhScreen";
import { registerQueueScreen } from "../../shared/studioQueue";
import { viewListener } from "../../shared/viewScope";
import { applyRhMemory } from "../../shared/rhModelSearch";

export function renderMinimaxH3(container: HTMLElement) {
  const state: MinimaxState = defaultState(loadState());
  const persist = () => saveState(state);
  // each model setting keeps its own local / RunningHub value (see rhModelSearch.ts)
  applyRhMemory(state, { unetFirstLast: "h3_unetFirstLast", unetReference: "h3_unetReference", hiresLastModel: "h3_hiresLastModel", clipName: "h3_clipName", vaeVideo: "h3_vaeVideo", vaeAudio: "h3_vaeAudio" }, () => persist());

  // Pipeline accordion — collapsible sections for the per-axis controls (SPEC_MINIMAX_H3_
  // PIPELINE_AXES.md Part 3). Expand state persists across reloads but isn't part of
  // MinimaxState (it's UI-only, not a generation setting).
  const ACCORDION_KEY = "aos_mmh3_accordion_open";
  let accordionOpen: Record<string, boolean> = {};
  try { accordionOpen = JSON.parse(localStorage.getItem(ACCORDION_KEY) || "{}"); } catch {}
  function saveAccordionOpen() {
    try { localStorage.setItem(ACCORDION_KEY, JSON.stringify(accordionOpen)); } catch {}
  }
  // bodyThunk only runs while the section is (or becomes) open, so a collapsed section builds
  // nothing — matters for the heavier ones (Images/LoRA mount their own sub-panels).
  function accordion(key: string, title: string, summary: string, bodyThunk: () => (Node | null | undefined)[], help = "") {
    const det = el("details", {}) as HTMLDetailsElement;
    det.open = accordionOpen[key] === true; // default collapsed
    const sum = el("summary", { style: { cursor: "pointer", fontSize: "11px", color: C.text, fontWeight: "700", userSelect: "none" } });
    sum.append(el("span", { text: title }), ...(help ? [helpDot(help)] : []), el("span", { text: `  —  ${summary}`, "data-summary-for": key, style: { color: C.muted, fontWeight: "400", textTransform: "none" } }));
    const bodyWrap = el("div", { style: { marginTop: "6px" } });
    if (det.open) bodyWrap.append(...bodyThunk().filter((b): b is Node => !!b));
    det.addEventListener("toggle", () => {
      accordionOpen[key] = det.open;
      saveAccordionOpen();
      if (det.open && !bodyWrap.childNodes.length) bodyWrap.append(...bodyThunk().filter((b): b is Node => !!b));
    });
    // only this computer has these nodes: with them on, the job runs locally even when RunningHub is selected
    if ((isCloud() || rhOn()) && (key === "ppGrain" || key === "ppSkinRetouch")) {
      det.dataset.localBox = "1";
      sum.append(el("span", { title: "Local Backend", style: { float: "right", width: "8px", height: "8px", marginTop: "3px", borderRadius: "50%", background: "#9be15d" } }));
    }
    det.append(sum, bodyWrap);
    return panel([det]);
  }
  // RunningHub cannot do some options inside a generation (node v1.76.4): they are disabled, and a run leaves them out.
  // The saved values stay, so switching back to the local GPU brings them back.
  const rhGen = () => (isCloud() || rhOn("minimax_h3")) && ["t2v", "firstlast", "reference"].includes(state.generationMode);
  const rhContinuity = (s: MinimaxState) => (s.generationMode === "reference" ? "none" : "lastframe");   // stands in for One-Take
  const contNow = () => (rhGen() && state.continuityMode === "onetake" ? rhContinuity(state) : state.continuityMode);
  const mpState = (): MinimaxState => (rhGen() ? { ...state, hiresUpscaler: "h3" } : state);
  const cacheNow = () => (rhGen() && state.blockCache === "fbcache" ? "none" : state.blockCache);
  const optNow = () => (rhGen() && state.h3Optimizer === "memory_sparse" ? "memory" : state.h3Optimizer);
  const upNow = () => (rhGen() && ["recavsr", "taomate"].includes(state.upscaleMode) ? "none" : state.upscaleMode);
  const rhNote = () => el("div", { text: `${RH_NO}. 저장해 둔 설정은 그대로이며, 로컬로 바꾸면 다시 적용됩니다.`, style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } });
  function rhStrip(rs: MinimaxState, clips: number) {
    const off: string[] = [];
    if (rs.audioLock) { rs.audioLock = false; off.push("Audio lock"); }
    if (rs.generationMode === "reference" && rs.refMod?.on) { rs.refMod = { ...rs.refMod, on: false }; off.push("RefMod"); }
    if (rs.continuityMode === "onetake") { rs.continuityMode = rhContinuity(rs); if (clips > 1) off.push("One-Take"); }
    if (rs.hiresFinish && rs.hiresUpscaler === "tiled") { rs.hiresUpscaler = "h3"; off.push("Tiled 업스케일러 → H3 Latent Upscaler"); }
    if (rs.upscaleMode === "recavsr") { rs.upscaleMode = "none"; off.push("ReCaVSR"); }
    if (rs.upscaleMode === "taomate") { rs.upscaleMode = "none"; off.push("TaoMate-RefVSR"); }
    rs.codecOpsd = { ...codecOf(rs), on: false };   // on by default, so no notice: its icon is already greyed out
    if (rs.blockCache === "fbcache") { rs.blockCache = "none"; off.push("FirstBlockCache"); }
    if (rs.h3Optimizer === "memory_sparse") { rs.h3Optimizer = "memory"; off.push("H3 Sparse"); }
    return off;
  }

  // ModelPreviewOverrideKJ가 프레임을 이 id로 태깅해 보낸다 — 탭마다 하나씩 생기므로 고정 문자열로 충분.
  const instanceId = "mmh3_web";
  // 이 클립이 지금 샘플링 중일 때만 true — queuePrompt가 resolve된 뒤(또는 결과 영상을
  // 이미 보여준 뒤) 뒤늦게 도착하는 kj_preview_override 이벤트가 결과 화면을 다시
  // 라이브 프리뷰로 덮어써버리는 버그의 원인이었다. resolve 직후 바로 false로 내린다.
  let samplingActive = false;

  let popTimer: number | undefined;
  const wrap = el("div", { class: "flex flex-col h-full", style: { color: C.text, fontFamily: "inherit" } });

  // Persistent "backend node packs missing" strip — mirrors the node pack's
  // banner. Guidance only, no in-app installer (depBanner.ts). Re-rendered on
  // every availability refresh; hides itself when nothing is missing.
  const depBannerEl = el("div", { style: { display: "none", flexShrink: "0" } });
  const depBannerDismissed = { v: false };
  const refreshDepBanner = () => renderDepBanner(depBannerEl, ctx.availabilityInfo, depBannerDismissed);

  const pop = el("div", {
    style: {
      position: "fixed", bottom: "30px", left: "50%", transform: "translateX(-50%)",
      background: C.bg2, border: `1px solid ${C.border}`, borderRadius: "6px",
      padding: "6px 14px", fontSize: "11px", color: C.text, zIndex: "10001",
      maxWidth: "80%", textAlign: "center", pointerEvents: "none", transition: "opacity .3s", opacity: "0",
    },
  });
  let lastError = "";
  function showPopup(msg: string, isError = true) {
    if (isError) lastError = msg;
    pop.textContent = msg;
    pop.style.color = isError ? C.err : BRAND;
    pop.style.opacity = "1";
    window.clearTimeout(popTimer);
    popTimer = window.setTimeout(() => (pop.style.opacity = "0"), 4000);
  }

  // SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §8 — filenames confirmed missing from ComfyUI's
  // input/ folder, checked in one batch (not per-tile) right after a prompt-set load. A getter
  // (not a plain field copied at construction time) so every ctx holding a reference — the
  // shared one below and Prompt Edit's own — sees the same up-to-date set without restaging.
  // SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §14 — user-saved pipeline presets. Server-side (not
  // localStorage): has to survive a browser reset, and a preset is something you tell someone
  // else by name, which only means anything if it lives somewhere shared.
  let userPresets: UserPipelinePreset[] = [];
  let userPresetsLoaded = false;
  async function loadUserPresets() {
    try {
      userPresets = await getUserPresets();
    } catch {}
    userPresetsLoaded = true;
    renderLeft();
  }

  // Reorder / rename / delete a saved preset. Reorder is up/down buttons rather than drag —
  // same end result (the list order persists and is what the dropdown shows), simpler to get
  // right on a short list. Delete is the one irreversible action here, so it always confirms.
  async function savePresetList(next: UserPipelinePreset[]) {
    userPresets = next;
    try {
      await saveUserPresets(next);
    } catch (e: any) {
      showPopup(`Save failed: ${e.message || e}`, true);
    }
  }
  function openPresetManager() {
    const ov = el("div", { class: "fixed inset-0 z-[100060] flex items-center justify-center", style: { background: "rgba(0,0,0,0.7)" } });
    const box = el("div", { class: "flex flex-col gap-2", style: { background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "16px 18px", width: "380px", maxWidth: "94%", maxHeight: "80vh", boxShadow: "0 16px 50px rgba(0,0,0,0.6)" } });
    const hdr = el("div", { class: "flex items-center gap-2" }, [
      el("div", { text: "Manage saved presets", class: "flex-1", style: { color: "#fff", fontSize: "13px", fontWeight: "700" } }),
      button("Close", () => ov.remove(), "danger"),
    ]);
    // Export/Import the whole saved-preset list as a plain JSON file — for sharing a set with
    // someone else or backing it up outside the server's own storage. Mirrors node 3dfe3e2.
    const fileInput = el("input", { type: "file", accept: "application/json", style: { display: "none" } }) as HTMLInputElement;
    const exportBtn = button("⬇ Export", () => {
      const blob = new Blob([JSON.stringify(userPresets, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = el("a", { href: url, download: "mmh3_presets.json" }) as HTMLAnchorElement;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    const importBtn = button("⬆ Import", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const incoming: UserPipelinePreset[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.presets) ? parsed.presets : null;
        if (!incoming) throw new Error("Not a preset list (expected an array or {presets:[...]})");
        // Same collision rule as Save: a name that already exists is overwritten, not duplicated.
        let added = 0, overwritten = 0;
        let next = userPresets.slice();
        for (const p of incoming) {
          if (!p?.name) continue;
          const idx = next.findIndex((x) => x.name === p.name);
          if (idx >= 0) { next[idx] = p; overwritten++; }
          else { next.push(p); added++; }
        }
        await savePresetList(next);
        renderList();
        renderLeft();
        showPopup(`Imported: ${added} added, ${overwritten} overwritten.`, false);
      } catch (e: any) {
        showPopup(`Import failed: ${e.message || e}`, true);
      }
    });
    const ioRow = el("div", { class: "flex gap-1.5" }, [exportBtn, importBtn, fileInput]);
    const list = el("div", { class: "flex flex-col gap-1.5 overflow-y-auto", style: { minHeight: "0" } });
    box.append(hdr, ioRow, list);
    ov.appendChild(box);
    ov.addEventListener("mousedown", (e) => { if (e.target === ov) ov.remove(); });
    document.body.appendChild(ov);

    function renderList() {
      clear(list);
      if (!userPresets.length) {
        list.appendChild(el("div", { text: "No saved presets yet — use Save on the Preset dropdown.", style: { fontSize: "11px", color: C.muted, padding: "8px 0" } }));
        return;
      }
      userPresets.forEach((p, i) => {
        const row2 = el("div", { class: "flex items-center gap-1.5 rounded-md", style: { background: C.bg2, border: `1px solid ${C.border}`, padding: "6px 8px" } });
        row2.appendChild(el("div", { text: p.name, class: "flex-1 overflow-hidden text-ellipsis whitespace-nowrap", style: { fontSize: "11.5px", color: C.text } }));
        const up = el("button", { type: "button", text: "▲", title: "Move up", style: { cursor: i === 0 ? "default" : "pointer", opacity: i === 0 ? "0.35" : "1", background: "transparent", color: C.text, border: "none", fontSize: "11px", padding: "2px 4px" } });
        const down = el("button", { type: "button", text: "▼", title: "Move down", style: { cursor: i === userPresets.length - 1 ? "default" : "pointer", opacity: i === userPresets.length - 1 ? "0.35" : "1", background: "transparent", color: C.text, border: "none", fontSize: "11px", padding: "2px 4px" } });
        const ren = el("button", { type: "button", text: "✎", title: "Rename", style: { cursor: "pointer", background: "transparent", color: C.text, border: "none", fontSize: "12px", padding: "2px 4px" } });
        const del = el("button", { type: "button", text: "🗑", title: "Delete", style: { cursor: "pointer", background: "transparent", color: C.err, border: "none", fontSize: "12px", padding: "2px 4px" } });
        up.addEventListener("click", async () => {
          if (i === 0) return;
          const next = userPresets.slice();
          [next[i - 1], next[i]] = [next[i], next[i - 1]];
          await savePresetList(next);
          renderList();
          renderLeft();
        });
        down.addEventListener("click", async () => {
          if (i === userPresets.length - 1) return;
          const next = userPresets.slice();
          [next[i + 1], next[i]] = [next[i], next[i + 1]];
          await savePresetList(next);
          renderList();
          renderLeft();
        });
        ren.addEventListener("click", async () => {
          const name = await promptDialog("Rename this preset:", p.name);
          if (name == null) return;
          const trimmed = name.trim();
          if (!trimmed || trimmed === p.name) return;
          if (userPresets.some((x) => x.name === trimmed)) { showPopup(`"${trimmed}" already exists.`, true); return; }
          const next = userPresets.map((x, j) => (j === i ? { ...x, name: trimmed } : x));
          await savePresetList(next);
          renderList();
          renderLeft();
        });
        del.addEventListener("click", async () => {
          if (!(await confirmDialog(`Delete "${p.name}"? This can't be undone.`))) return;
          const next = userPresets.filter((_, j) => j !== i);
          await savePresetList(next);
          renderList();
          renderLeft();
        });
        row2.append(up, down, ren, del);
        list.appendChild(row2);
      });
    }
    renderList();
  }

  let missingAssets = new Set<string>();
  async function refreshMissingAssets() {
    const names = new Set<string>();
    const addAll = (list: (string | null | undefined)[]) => list.forEach((n) => n && names.add(n));
    addAll([state.firstFrameImage, state.lastFrameImage, ...(state.refImages || [])]);
    (state.refVideos || []).forEach((v) => v?.file && names.add(v.file));
    (state.refAudios || []).forEach((a) => a?.file && names.add(a.file));
    (state.prompts || []).forEach((raw) => {
      const p = raw as any;
      if (typeof p === "string" || !p) return;
      if (promptOverrides(p)) {
        addAll([p.firstFrame, p.lastFrame, ...(p.refImages || [])]);
        (p.refVideos || []).forEach((v: any) => v?.file && names.add(v.file));
        (p.refAudios || []).forEach((a: any) => a?.file && names.add(a.file));
      } else if (p.firstFrame) {
        names.add(p.firstFrame);
      }
    });
    const missing = await checkInputExists([...names]);
    missingAssets = new Set(missing);
    if (missing.length) {
      const shown = missing.slice(0, 4).join(", ");
      const more = missing.length > 4 ? ` and ${missing.length - 4} more` : "";
      showPopup(`${missing.length} file(s) missing from the input folder: ${shown}${more}`, true);
    }
    renderLeft();
  }

  // 도구 전역에서 공유하는 컨텍스트 — Settings/Prompt Edit/(이후) Generate 루프가 같이 씀
  const ctx: SettingsCtx = {
    persist,
    showPopup,
    refreshPlan: () => refreshPlan(),
    refreshModes: () => { renderPills(); renderLeft(); refreshPreviewToggleBtn(); },
    availability: {},
    availableModels: undefined,
    get missingAssets() { return missingAssets; },
  };

  // ── 도구 서브바(모드 필/아이콘 버튼) ─────────────────────────────────
  const subBar = el("div", { class: "aos-sub-bar flex items-center gap-2 px-4 h-12 border-b border-border shrink-0" });
  const pillsWrap = el("div", { class: "aos-mode-bar-wrap flex-1" });
  const warnTag = el("div", {
    class: "hidden items-center gap-1.5 cursor-pointer text-xs rounded-md px-2.5 py-1 max-w-md truncate",
    style: { color: C.warn, background: "rgba(255,179,71,0.12)", border: `1px solid ${C.warn}` },
  });
  const settingsOv = createSettingsOverlay(state, ctx);

  // ── Help 오버레이 (원본 6개 섹션 그대로) ────────────────────────────
  const helpOv = el("div", {
    class: "fixed inset-0 z-[9998] flex-col p-3.5 gap-2.5 box-border",
    style: { display: "none", background: "rgba(11,11,11,0.98)" },
  });
  const helpTop = el("div", { class: "flex items-center gap-2 shrink-0" });
  helpTop.append(el("div", { text: "MiniMax H3 ONE STUDIO — Help", class: "text-white text-sm font-bold flex-1" }), button("Close", () => (helpOv.style.display = "none"), "danger"));
  const helpBody = el("div", { class: "flex-1 overflow-y-auto flex flex-col gap-2.5" });
  ([
    ["How the relay works", "A clip's length is capped by the model's frame grid, so a long video is rendered as several clips, one queue submission each. Every clip is saved on its own, and when the run finishes they're concatenated into one file. ComfyUI unloads models between submissions, which is what keeps a 16GB card from spilling into system memory on a long run."],
    ["Clip length", "MiniMax H3 only accepts frame counts on a 17k+5 grid, so the dropdown lists the exact legal lengths instead of letting you type seconds that would silently snap. 8.00s (192 frames) is the only option that lands on a whole second at 24fps."],
    ["Modes", "Text only — prompt alone. First/Last Frame — supply a start (and optionally end) keyframe. Reference — up to 9 reference images, addressed in the prompt as <Picture 1>, <Picture 2>…  Reference mode uses its own UNET, set separately in Settings."],
    ["Continuity", "Last Frame Chain feeds each clip's final frame in as the next clip's first frame — motion continues, but colour and detail drift a little every hop, which usually shows past 6-8 clips. Reference keeps a face consistent but does not carry motion across the cut. Neither is perfect; that's the model, not the node."],
    ["Live preview", "While a clip samples, decoded frames are streamed into the preview box. Raise Preview frames in Settings for a moving preview (mp4) rather than a still; it costs a little time per step. Needs comfyui-kjnodes."],
    ["Audio", "H3 generates a soundtrack per clip, so a stitched video has an audible seam at each clip boundary. For music, lay a separate track over the result instead of relying on the per-clip audio."],
  ] as const).forEach(([title, bodyText]) => {
    const block = el("div", { class: "rounded-lg", style: { background: C.bg1, border: `1px solid ${C.border}`, padding: "10px 12px" } });
    block.append(el("div", { text: title, class: "text-xs font-bold mb-1.5", style: { color: BRAND } }), el("div", { text: bodyText, class: "text-[11.5px] leading-relaxed", style: { color: C.text } }));
    helpBody.appendChild(block);
  });
  helpOv.append(helpTop, helpBody);

  subBar.append(
    pillsWrap,
    warnTag,
    ((b: HTMLElement) => { b.classList.add("aos-top-owned"); b.dataset.aos = "settings"; return b; })(iconBtn("⚙", "Settings", () => settingsOv.show())),
    ((b: HTMLElement) => { b.classList.add("aos-top-owned"); b.dataset.aos = "gallery"; return b; })(iconBtn("🖼", "Gallery", () => { if (state.generationMode === "imagegen") imageGalleryOv.show(); else galleryOv.show(); })),
    iconBtn("?", "Help", () => (helpOv.style.display = "flex"))
  );

  let assetView = false;        // Asset tab showing instead of the generation screen
  function renderPills() {
    pillsWrap.innerHTML = "";
    const modes = generationModesFor(state);
    if (!modes.find((m) => m.key === state.generationMode)?.enabled) {
      const first = modes.find((m) => m.enabled);
      if (first) {
        state.generationMode = first.key;
        persist();
      }
    }
    // The Asset tab is a view, not a generation mode: state.generationMode keeps the mode
    // the node will run, so leaving the tab returns to it unchanged.
    const assetTab = { key: "assets", label: "Asset", enabled: true, reason: "Reference asset library" };
    pillsWrap.appendChild(
      modeBar([assetTab, ...modes], assetView ? "assets" : state.generationMode, (key) => {
        if (key === "assets") { setAssetView(true); renderPills(); return; }
        setAssetView(false);
        state.generationMode = key;
        if (!turboModesFor(key).some((m) => m.key === state.turboMode)) state.turboMode = "none";
        persist();
        renderPills();
        renderLeft();
        renderPrompts();
        restoreModeResult();
      })
    );

    pillsWrap.firstElementChild?.firstElementChild?.classList.add("aos-top-owned"); // the Asset pill: in the menu row on desktop

    const issues = configIssues(state);
    const off = modes.filter((m) => !m.enabled).map((m) => m.label);
    const parts: string[] = [];
    if (issues.length && isCloud()) parts.push("설정에서 H3 모델을 선택하세요");
    else if (issues.length) parts.push(`Settings needs ${issues.join(", ")}`);
    else if (off.length) parts.push(`${off.join(" / ")} unavailable — UNET not set`);
    if (parts.length) {
      warnTag.innerHTML = `<span>⚠</span><span>${parts.join(" · ")}</span>`;
      warnTag.title = `${parts.join("\n")}\n\nClick to open Settings.`;
      warnTag.classList.remove("hidden");
      warnTag.classList.add("flex");
    } else {
      warnTag.classList.add("hidden");
      warnTag.classList.remove("flex");
    }
  }
  warnTag.addEventListener("click", () => settingsOv.show());

  // ── 메인 영역: 좌측 컨트롤 레일 + 우측 프리뷰/프롬프트 ───────────────
  // 갤러리는 하단에 고정 크기(shrink-0)로 두고, 이 mainRow가 flex-1로 남는 세로 공간을
  // 전부 차지한다 — 화면이 커질수록 프리뷰/컨트롤이 비례해서 커지고, 갤러리 크기는 안정적으로 유지.
  const mainRow = el("div", { class: "flex flex-col lg:flex-row gap-4 p-4 flex-1 min-h-0" });
  const leftOuter = el("div", { class: "flex flex-col w-full lg:w-[450px] shrink-0 gap-2 lg:h-full min-h-0", style: { position: "relative" } });
  // LTX Upscale has no per-field disable wiring (unlike H3's own controls) — a single
  // blocking overlay over the whole left column is simpler and covers all of it (source
  // pick/upload, refine params, segment planner, LoRA list, post finish) while a run is in
  // progress. Toggled on/off in runLtxUpscale(); never shown for the other generation modes.
  const leftLockOverlay = el("div", {
    class: "absolute inset-0 z-[20] hidden items-center justify-center text-center text-[11px]",
    style: { background: "rgba(10,10,14,0.55)", cursor: "not-allowed", color: "#cfcfcf", borderRadius: "8px" },
  });
  leftLockOverlay.innerHTML = "⏳ LTX Upscale running…<br><span style='font-size:9px'>settings locked until it finishes</span>";
  function setLeftLocked(on: boolean) {
    leftLockOverlay.classList.toggle("hidden", !on);
    leftLockOverlay.classList.toggle("flex", on);
  }
  const leftPanel = el("div", { class: "flex flex-col gap-1.5 overflow-y-auto pr-1 flex-1 min-h-0", style: { position: "relative" } });
  leftOuter.appendChild(leftPanel);
  // Appended to leftPanel (not leftOuter) so its absolute inset-0 covers only the scrollable
  // settings list — leftOuter also holds seedGenWrap (Generate/Stop/seed row) below leftPanel,
  // and inset-0 on leftOuter was covering + blocking clicks on THAT too, so Stop was
  // unreachable while an LTX Upscale run had it locked (user report — Stop must stay live).
  leftPanel.appendChild(leftLockOverlay);

  const rightPanel = el("div", { class: "flex flex-col gap-4 flex-1 min-w-0 min-h-0 overflow-y-auto" }); // scrolls when the preview is dragged taller than the panel

  // ── 프리뷰 박스 ───────────────────────────────────────────────────
  // 고정 vh 상한 대신 남는 공간을 채우는 flex-1 — 위 mainRow가 커지면 이것도 같이 커진다.
  // 내용물(이미지/비디오)은 object-fit:contain이라 박스 자체가 정확히 16:9가 아니어도
  // 레터박스로 비율이 유지된다.
  const previewBox = el("div", {
    class: "relative w-full min-h-[220px] flex items-center justify-center overflow-hidden rounded-lg bg-black border border-border mx-auto",
    style: { maxWidth: "100%", flex: "6.60 1 0%" },
  });
  const placeholder = el("div", { class: "text-muted text-xs text-center leading-relaxed" });
  placeholder.innerHTML = "▶ Generate to render the first clip<br><span style='font-size:10px'>live sampling frames appear here</span>";
  const FIT = { width: "100%", height: "100%", objectFit: "contain" as const, display: "none" };
  const previewImg = el("img", { style: { ...FIT } });
  // controls 추가 — 생성 중 스트리밍되는 라이브 프리뷰(mp4 스니펫)도 재생/일시정지/탐색 가능.
  // 새 프레임이 도착하면 src가 갱신되지만, controls 자체는 계속 유지된다.
  const previewVid = el("video", { autoplay: "", loop: "", muted: "", playsinline: "", controls: "", style: { ...FIT } }) as HTMLVideoElement;
  previewVid.muted = true;
  const resultVid = el("video", { controls: "", loop: "", playsinline: "", style: { ...FIT } }) as HTMLVideoElement;
  const badge = el("div", {
    class: "absolute top-2 left-1/2 -translate-x-1/2 z-[6] rounded-full text-[10px] font-bold tracking-wide hidden",
    style: { background: "rgba(0,0,0,0.7)", color: "#fff", padding: "3px 10px" },
  });
  const fsBtn = el("button", {
    type: "button", text: "⛶", title: "Fullscreen",
    class: "absolute top-1.5 right-1.5 z-[6] hidden",
    style: { background: "rgba(0,0,0,0.65)", color: "#fff", border: "none", borderRadius: "4px", width: "22px", height: "22px", cursor: "pointer", fontSize: "12px", padding: "0" },
  });
  // Face Refine / LTX Upscale results have a source clip to compare against — those two
  // modes get this button instead of fsBtn (openCompareViewer already covers fullscreen
  // viewing via its own overlay). The 3 core generation modes (t2v/firstlast/reference)
  // keep fsBtn untouched.
  const compareBtn = el("button", {
    type: "button", text: "◐", title: "Compare with original",
    class: "absolute top-1.5 right-1.5 z-[6] hidden",
    style: { background: "rgba(0,0,0,0.65)", color: "#fff", border: "none", borderRadius: "4px", width: "22px", height: "22px", cursor: "pointer", fontSize: "12px", padding: "0" },
  });
  // 라이브 프리뷰가 off일 때 샘플링 중에는 이 검은 화면 + 문구만 보여준다(마지막 프레임이
  // 화면에 그대로 남아있지 않게). 다시 on으로 바꾸면 다음 프레임이 도착할 때 자연스럽게
  // showPreviewFrame이 이 화면을 걷어낸다.
  const previewOffMsg = el("div", { class: "text-muted text-xs text-center leading-relaxed hidden" });
  previewOffMsg.innerHTML = "⏸ Live preview off<br><span style='font-size:10px'>Generating…</span>";
  // Face Refine's own pre-sampling banner — tracking/detection runs before sampling and
  // streams nothing of its own, so the screen would otherwise look stuck for that whole
  // stretch. Mirrors the node's frDetectBanner (one_node_minimax_h3.js runFaceRefine). Cleared
  // from BOTH paths that mean "real content is now arriving": a live preview frame
  // (showPreviewFrame) and a numeric step-progress callback (setStepProgress / onKJPreview) —
  // whichever happens to arrive first for a given run.
  const frDetectBanner = el("div", {
    class: "absolute inset-0 z-[5] flex items-center justify-center text-center hidden",
    style: { background: "rgba(0,0,0,0.55)" },
  });
  frDetectBanner.innerHTML = "<div style='font-size:18px;font-weight:700;color:#b57bff;text-shadow:0 0 12px rgba(181,123,255,0.5);padding:24px 16px;'>🔍 Detecting &amp; tracking faces…</div>";
  // FlashVSR runs no live sampling preview of its own either — it's a tiled post-process pass
  // over the already-sampled frames, minutes long, with the same "is it doing anything?"
  // problem frDetectBanner solves for Face Refine's detection stretch. Same pattern, own
  // color/text/glyph so the two aren't confused.
  const fvsrBanner = el("div", {
    class: "absolute inset-0 z-[5] flex items-center justify-center text-center hidden",
    style: { background: "rgba(0,0,0,0.55)" },
  });
  fvsrBanner.innerHTML = "<div style='font-size:16px;font-weight:700;color:#e0a530;text-shadow:0 0 12px rgba(224,165,48,0.5);padding:24px 16px;'>◮ FlashVSR upscaling… please wait — no live preview for this pass</div>";
  // Split Sigma: the last step runs on a second sampler with no live preview of its own, so the preview
  // freezes on the last small step's frame — this says why, same layer as the banners above.
  const hiresBanner = el("div", {
    class: "absolute inset-0 z-[5] flex items-center justify-center text-center hidden",
    style: { background: "rgba(0,0,0,0.6)", padding: "0 16px" },
  });
  hiresBanner.innerHTML = "<div style='font-size:24px;font-weight:700;color:#ffd84a;text-shadow:0 0 12px rgba(255,216,74,0.5);'>Upscaling in progress...</div>";
  // Postprocess's own pre-sampling banner — its chained steps (Deblur/Denoise/Upscale/Skin
  // Retouch/Grain/Interpolate/Resize) stream no live preview of their own either, same "is it
  // doing anything?" problem frDetectBanner/fvsrBanner solve. Text differs between a short
  // Preview run and a real Generate run (setPpBusy below).
  const ppBanner = el("div", {
    class: "absolute inset-0 z-[5] flex items-center justify-center text-center hidden",
    style: { background: "rgba(0,0,0,0.55)" },
  });
  // The source clip's first frame behind the banner, so a long wait does not look like an empty screen.
  const ppBackdrop = el("video", { muted: true, playsinline: "", preload: "metadata", style: {
    display: "none", position: "absolute", inset: "0", width: "100%", height: "100%",
    objectFit: "contain", background: "#000", zIndex: "4",
  } }) as HTMLVideoElement;
  function setPpBusy(on: boolean, full = true, backdropFile = "") {
    if (on && backdropFile) {
      ppBackdrop.src = `${comfyApi.base}/view?filename=${encodeURIComponent(backdropFile)}&type=input#t=0.1`;
      ppBackdrop.style.display = "block";
    }
    if (!on) { ppBackdrop.style.display = "none"; ppBackdrop.removeAttribute("src"); }
    if (on) {
      ppBanner.innerHTML = `<div style='font-size:16px;font-weight:700;color:${BRAND};text-shadow:0 0 12px rgba(181,123,255,0.5);padding:24px 16px;'>${
        full ? "후보정을 반영하여 처리중입니다. 잠시 기다려주세요." : "미리보기 처리중입니다. 잠시 기다려주세요."
      }</div>`;
      ppBanner.classList.remove("hidden"); ppBanner.classList.add("flex");
    } else {
      ppBanner.classList.add("hidden"); ppBanner.classList.remove("flex");
    }
  }
  // 라이브 프리뷰 온/오프 — off일 때는 새 스텝이 와도 화면을 갱신하지 않는다(진행률 텍스트는 계속 반영).
  // Settings의 previewEnabled와 같은 값을 공유해 여기서 끄면 Settings에도 반영된다.
  const previewToggleBtn = el("button", {
    type: "button", title: "Toggle live preview while sampling",
    class: "absolute top-1.5 right-9 z-[6]",
    style: { background: "rgba(0,0,0,0.65)", color: "#fff", border: "none", borderRadius: "4px", height: "22px", padding: "0 8px", cursor: "pointer", fontSize: "10px", fontWeight: "700" },
  });
  function refreshPreviewToggleBtn() {
    const on = state.previewEnabled !== false;
    previewToggleBtn.textContent = on ? "🔴 LIVE" : "⏸ LIVE OFF";
    previewToggleBtn.style.color = on ? "#fff" : "#999";
    applyPreviewOffState();
  }
  // off로 바뀌는 순간(또는 off 상태에서 샘플링이 시작되는 순간) 화면을 즉시 검은 화면 +
  // 문구로 비우고, on이면 그 화면을 치운다(실제 프레임 표시는 다음 onKJPreview가 담당).
  function applyPreviewOffState() {
    const shouldBlank = state.previewEnabled === false && samplingActive;
    if (shouldBlank) {
      placeholder.style.display = "none";
      previewImg.style.display = "none";
      previewVid.style.display = "none";
      try { resultVid.pause(); } catch {}
      resultVid.style.display = "none";
      previewOffMsg.classList.remove("hidden");
    } else {
      previewOffMsg.classList.add("hidden");
    }
  }
  previewToggleBtn.addEventListener("click", () => {
    state.previewEnabled = state.previewEnabled === false ? true : false;
    persist();
    refreshPreviewToggleBtn();
  });
  refreshPreviewToggleBtn();

  // Drag-resize the preview box height (node v1.23.0 parity). Node's canvas widget has a fixed
  // total node height, so shrinking the preview grows the PROMPTS list below it for free — same
  // effect here: switching previewBox from its flex-ratio default to a fixed px height leaves
  // promptWrap (flex: 2 1 0%) to absorb whatever space that frees in rightPanel.
  const PREVIEW_H_KEY = "aos_mmh3_preview_h";
  const PROMPT_TA_H_KEY = "aos_mmh3_prompt_ta_h";
  const resizeHandle = el("div", {
    class: "absolute bottom-0 inset-x-0 z-[6]",
    style: { height: "8px", cursor: "ns-resize" },
    title: "Drag to resize the preview box",
  });
  resizeHandle.addEventListener("mouseenter", () => { resizeHandle.style.background = "rgba(255,255,255,0.08)"; });
  resizeHandle.addEventListener("mouseleave", () => { resizeHandle.style.background = "transparent"; });
  // Pointer Events + setPointerCapture instead of window mousemove/mouseup (node-side fix
  // 64fdd02): a drag that crosses the native <video> control's toolbar can let the control
  // swallow the mouseup before it reaches a window listener, leaving the handle stuck
  // "grabbed". Capturing the pointer on the handle itself guarantees it keeps getting
  // pointermove/pointerup regardless of what's under the cursor.
  resizeHandle.addEventListener("pointerdown", (e: PointerEvent) => {
    e.preventDefault();
    resizeHandle.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const startH = previewBox.getBoundingClientRect().height;
    let ended = false;
    const onMove = (ev: PointerEvent) => {
      // the button was released somewhere that kept the pointerup (e.g. while the progress / queue banner above
      // re-rendered and the capture was lost): end the drag instead of following the cursor
      if (ev.buttons === 0) { onUp(ev); return; }
      const h = Math.max(220, Math.min(1600, Math.round(startH + (ev.clientY - startY))));
      previewBox.style.flex = `0 0 ${h}px`;
    };
    const onUp = (ev: PointerEvent) => {
      if (ended) return; ended = true;
      resizeHandle.removeEventListener("pointermove", onMove);
      resizeHandle.removeEventListener("pointerup", onUp);
      resizeHandle.removeEventListener("pointercancel", onUp);
      resizeHandle.removeEventListener("lostpointercapture", onUp);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp, true);
      try { resizeHandle.releasePointerCapture(ev.pointerId); } catch {}
      try { localStorage.setItem(PREVIEW_H_KEY, String(parseInt(previewBox.style.flex.split(" ")[2] || "0", 10))); } catch {}
    };
    resizeHandle.addEventListener("pointermove", onMove);
    resizeHandle.addEventListener("pointerup", onUp);
    resizeHandle.addEventListener("pointercancel", onUp);
    resizeHandle.addEventListener("lostpointercapture", onUp);
    // fallback when the capture is lost mid-drag: the window still sees the move / release
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, true);
  });
  try {
    const savedH = parseInt(localStorage.getItem(PREVIEW_H_KEY) || "", 10);
    if (savedH && Number.isFinite(savedH)) previewBox.style.flex = `0 0 ${Math.max(220, Math.min(1600, savedH))}px`;
  } catch {}

  previewBox.append(placeholder, previewImg, previewVid, resultVid, previewOffMsg, frDetectBanner, fvsrBanner, hiresBanner, ppBackdrop, ppBanner, badge, fsBtn, compareBtn, previewToggleBtn, resizeHandle);

  let lastResultURL: string | null = null;
  // Captured at the moment the result is shown (showResultVideo), NOT re-derived from live
  // state at click time — switching the mode pill after a render doesn't reset the preview,
  // so reading state.generationMode/frSource/ltxSource inside the click handler could pair
  // the still-visible result with whatever clip the NEW mode happens to have selected.
  let lastCompareSource: string | null = null;
  // Set alongside lastCompareSource when the shown result came from a TRIMMED run
  // (Postprocess Preview's Start(s)/End(s)) — { start, end } in seconds into the ORIGINAL
  // clip. null means "compare the whole original" (Face Refine / LTX Upscale / a real
  // Postprocess Generate run all cover the full clip, same as the original).
  let lastCompareRange: { start: number; end: number } | null = null;
  fsBtn.addEventListener("click", () => {
    if (!lastResultURL) return;
    if (previewImg.style.display === "block" && resultVid.style.display !== "block") openFullscreen(lastResultURL, "image");
    else window.open(lastResultURL, "_blank");
  });
  // Image results: wheel = zoom, drag = pan, double-click = fit (not for video results)
  attachPanZoom(previewBox, () => [previewImg], { enabled: () => previewImg.style.display === "block" });
  // T2I final result -> reference image in Reference to Image
  let lastImgOut: { filename: string; subfolder: string; type: string } | null = null;
  const sendR2iBtn = el("button", {
    type: "button", text: "\u27A1 Send to R2I", title: "Use this picture as a reference image in Reference to Image",
    class: "absolute bottom-1.5 right-1.5 z-[6] hidden",
    style: { background: "rgba(0,0,0,0.65)", color: "#fff", border: "none", borderRadius: "4px", padding: "3px 8px", cursor: "pointer", fontSize: "11px" },
  });
  previewBox.appendChild(sendR2iBtn);
  // Any finished Image Generator result can go straight into the Asset Library
  const assetBtn = assetRegisterButton(() => assetResult(lastImgOut), { position: "absolute", bottom: "8px", left: "8px", zIndex: "6", display: "none" });
  previewBox.appendChild(assetBtn);
  sendR2iBtn.addEventListener("click", async () => {
    if (!lastImgOut) return;
    if ((state.imgRefImages || []).length >= 9) { showPopup("9 reference images max.", true); return; }
    try {
      const name = await copyOutputToInput(lastImgOut.filename, lastImgOut.subfolder || "", lastImgOut.type || "output");
      state.imgRefImages = [...(state.imgRefImages || []), name];
      (state as any).imgRefImagesMp = [...(((state as any).imgRefImagesMp) || []), 1.0];
      state.imageGenMode = "ref2i"; persist();
      try { imgPromptEditOv.syncFormat(); } catch {}
      renderLeft(); renderPrompts();
      showPopup("Added as a reference image in Reference to Image.", false);
    } catch (e: any) { showPopup(e?.message || String(e), true); }
  });
  compareBtn.addEventListener("click", () => {
    if (!lastResultURL || !lastCompareSource) return;
    openCompareViewer(`${comfyApi.base}/view?filename=${encodeURIComponent(lastCompareSource)}&type=input`, lastResultURL, lastCompareRange);
  });

  // Original / Restored / Compare (wipe) / Side-by-side viewer for a finished Face Refine
  // or LTX Upscale result against the clip it started from. Ported from
  // one_node_minimax_h3.js openCompareViewer(). Wheel to zoom, drag to pan, double-click to
  // reset — same gestures on Original/Restored/Compare; Side-by-side keeps both clips at
  // 1:1 so a direct pixel comparison isn't distorted by an unsynced zoom on only one side.
  function openCompareViewer(originalUrl: string, restoredUrl: string, range: { start: number; end: number } | null = null) {
    let mode: "original" | "restored" | "compare" | "side" = "compare";
    let wipe = 50; // percent, compare mode only
    let zoom = 1, panX = 0, panY = 0;
    const CFPS = 24; // this app's clips are constant-framerate 24fps throughout
    let kh: ((e: KeyboardEvent) => void) | null = null;
    // range = { start, end } seconds into originalUrl — set when restoredUrl came from a
    // TRIMMED run (Postprocess Preview's Start(s)/End(s)). origVid (the master clock) is
    // clamped/looped to that window instead of its own full native duration, so it always
    // compares against the SAME span of time as restoredUrl, not the whole untrimmed source
    // (8s original vs 1s preview would otherwise never line up). null = compare the whole
    // original (Face Refine / LTX Upscale / a real Postprocess Generate run).
    const rangeStart = range ? Math.max(0, range.start || 0) : 0;
    let rangeEnd = range ? Math.max(rangeStart, range.end || 0) : 0;

    const ov = el("div", { style: {
      position: "fixed", inset: "0", background: "rgba(10,10,14,0.97)", zIndex: "100060",
      display: "flex", flexDirection: "column",
    }});

    const tabsWrap = el("div", { style: {
      display: "flex", alignItems: "center", gap: "6px", padding: "10px 14px",
      borderBottom: `1px solid ${C.border}`, background: "#14141a", flexShrink: "0",
    }});
    const closeBtn = el("button", { type: "button", text: "✕ Close", style: {
      marginLeft: "auto", cursor: "pointer", fontFamily: "inherit", fontSize: "12px",
      padding: "6px 12px", borderRadius: "6px", background: "transparent", color: C.err,
      border: `1px solid ${C.border}`,
    }});
    function tabBtn(labelText: string, key: typeof mode) {
      const on = mode === key;
      const b = el("button", { type: "button", text: labelText, style: {
        cursor: "pointer", fontFamily: "inherit", fontSize: "12px", fontWeight: "600",
        padding: "6px 12px", borderRadius: "6px",
        border: `1px solid ${on ? BRAND : C.border}`, background: on ? BRAND : "transparent",
        color: on ? "#fff" : C.text,
      }});
      b.addEventListener("click", () => { mode = key; zoom = 1; panX = 0; panY = 0; renderTabs(); renderStage(); });
      return b;
    }
    function renderTabs() {
      clear(tabsWrap);
      tabsWrap.append(
        tabBtn("Original", "original"), tabBtn("Restored", "restored"),
        tabBtn("◐ Compare", "compare"), tabBtn("▦ Side by side", "side"), closeBtn,
      );
    }

    const stage = el("div", { style: {
      flex: "1", position: "relative", overflow: "hidden", background: "#000",
      display: "flex", alignItems: "center", justifyContent: "center", cursor: "grab",
    }});
    const stageInner = el("div", { style: {
      position: "relative", width: "100%", height: "100%",
      display: "flex", alignItems: "center", justifyContent: "center",
    }});
    stage.appendChild(stageInner);

    // Geometry (left/top/width/height) is set explicitly by layoutVideos() below, from
    // origVid's own aspect ratio only — NOT objectFit:"contain" on each video
    // independently. LTX Upscale's restored clip has a different native resolution than
    // the original (2x upscale); letting each <video> auto-fit against its OWN native size
    // independently visibly mismatched the two pictures (upscaled side showed noticeably
    // larger/closer subjects than the original side). objectFit:"fill" here is deliberate:
    // it forces restVid's pixels to exactly match origVid's on-screen rectangle rather than
    // trusting the file's own reported aspect ratio. Face Refine has no such mismatch (same
    // canvas in/out) but this shared rect is harmless for it too.
    // No native `loop` on ANY video here — origVid is the master clock and looping is handled
    // manually (below) between rangeStart/rangeEnd, so a Postprocess Preview's TRIMMED
    // restoredUrl (shorter than the full source) compares against only the matching WINDOW of
    // the original, not its full length. restVid/side clips are then kept glued to origVid's
    // clock every timeupdate tick (see syncTo below) rather than looping on their own native
    // duration, which would otherwise drift them apart mid-playback.
    const origVid = el("video", { src: originalUrl, muted: "", playsinline: "",
      style: { position: "absolute", objectFit: "fill" } }) as HTMLVideoElement;
    const restVid = el("video", { src: restoredUrl, muted: "", playsinline: "",
      style: { position: "absolute", objectFit: "fill" } }) as HTMLVideoElement;
    origVid.muted = true; restVid.muted = true;

    const makeLabel = (text: string, side: "left" | "right") => el("div", { text, style: {
      position: "absolute", top: "10px", [side]: "10px", zIndex: "2",
      color: "#fff", fontSize: "12px", fontWeight: "700", textShadow: "0 1px 4px rgba(0,0,0,0.8)",
    } as any });
    const origLabel = makeLabel("Original", "left");
    const restLabel = makeLabel("Restored", "right");
    // Divider lives directly on `stage`, NOT inside a transformed container — it must stay
    // pinned at a fixed screen position while zoom/pan moves the footage underneath it, or
    // comparing while zoomed in is pointless. Same reasoning for restMask below.
    const divider = el("div", { style: {
      position: "absolute", top: "0", bottom: "0", width: "2px", background: "#fff",
      left: "50%", zIndex: "3", cursor: "ew-resize", touchAction: "none", display: "none",
    }});
    const divHandle = el("div", { text: "↔", style: {
      position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)",
      width: "34px", height: "34px", borderRadius: "50%", background: "#fff", color: "#111",
      display: "flex", alignItems: "center", justifyContent: "center", fontSize: "14px",
      boxShadow: "0 2px 8px rgba(0,0,0,0.5)", cursor: "ew-resize", touchAction: "none",
    }});
    divider.appendChild(divHandle);

    // restVid's own wrapper: `restMask` is screen-fixed (same as `stage`, never
    // transformed) and does the wipe clipping in real screen pixels; `restInner` inside it
    // gets the exact same pan/zoom transform as `stageInner` so the restored footage still
    // zooms/pans in lock-step with the original — only the CUT LINE stays put.
    const restMask = el("div", { style: { position: "absolute", inset: "0", overflow: "hidden" } });
    const restInner = el("div", { style: {
      position: "relative", width: "100%", height: "100%",
      display: "flex", alignItems: "center", justifyContent: "center",
    }});
    restMask.appendChild(restInner);

    // Side-by-side pane (built once, plain 1:1 — no zoom/pan, so left vs right stays a true
    // pixel comparison rather than two independently-panned crops).
    const sideWrap = el("div", { style: {
      position: "absolute", inset: "0", display: "none", gap: "2px",
    }});
    // flex:1 belongs on the WRAPPER (the actual flex child of sideWrap) — putting it on the
    // <video> itself does nothing (its parent isn't a flex container), and leaves width:0 as
    // the only surviving rule, collapsing both videos to zero width.
    const sideOrig = el("video", { src: originalUrl, muted: "", playsinline: "",
      style: { width: "100%", height: "100%", objectFit: "contain", background: "#000" } }) as HTMLVideoElement;
    const sideRest = el("video", { src: restoredUrl, muted: "", playsinline: "",
      style: { width: "100%", height: "100%", objectFit: "contain", background: "#000" } }) as HTMLVideoElement;
    sideOrig.muted = true; sideRest.muted = true;
    const sideOrigWrap = el("div", { style: { position: "relative", flex: "1", height: "100%" } }, [sideOrig, makeLabel("Original", "left")]);
    const sideRestWrap = el("div", { style: { position: "relative", flex: "1", height: "100%" } }, [sideRest, makeLabel("Restored", "left")]);
    sideWrap.append(sideOrigWrap, sideRestWrap);

    stageInner.append(origVid);
    restInner.append(restVid);
    // Labels are fixed UI chrome, same reasoning as the divider — not appended inside
    // stageInner/restInner, or they'd zoom/pan along with the footage too.
    stage.append(restMask, divider, origLabel, restLabel, sideWrap);

    function applyTransform() {
      const t = `translate(${panX}px, ${panY}px) scale(${zoom})`;
      stageInner.style.transform = t;
      restInner.style.transform = t;
    }
    // A "contain" fit inside `stage` can letterbox/pillarbox when the video's aspect ratio
    // doesn't match the stage's — a wipe % of the whole STAGE width then lands somewhere
    // other than that same % across the actual picture. Computed from origVid's aspect
    // ratio ONLY, and BOTH videos are explicitly sized/positioned to this exact rect
    // (objectFit:"fill" on both, see their creation above) — an upscale changes resolution,
    // not framing, but letting restVid auto-fit against its own (higher) native resolution
    // independently still visibly mismatched the two pictures' apparent scale. Forcing one
    // shared rect guarantees they always register at identical scale/position.
    function contentRect() {
      const cw = stage.clientWidth || 1, ch = stage.clientHeight || 1;
      const vw = origVid.videoWidth || cw, vh = origVid.videoHeight || ch;
      const fit = Math.min(cw / vw, ch / vh);
      const dispW = vw * fit, dispH = vh * fit;
      return { left: (cw - dispW) / 2, top: (ch - dispH) / 2, width: dispW, height: dispH };
    }
    function layoutVideos() {
      const r = contentRect();
      for (const v of [origVid, restVid]) {
        v.style.left = `${r.left}px`; v.style.top = `${r.top}px`;
        v.style.width = `${r.width}px`; v.style.height = `${r.height}px`;
      }
      return r;
    }
    function wipePx() {
      const r = layoutVideos();
      return r.left + (wipe / 100) * r.width;
    }
    function renderStage() {
      const isSide = mode === "side";
      stageInner.style.display = isSide ? "none" : "flex";
      restMask.style.display = isSide ? "none" : "block";
      sideWrap.style.display = isSide ? "flex" : "none";
      origVid.style.display = mode === "original" || mode === "compare" ? "block" : "none";
      restVid.style.display = mode === "restored" || mode === "compare" ? "block" : "none";
      origLabel.style.display = mode === "compare" ? "block" : "none";
      restLabel.style.display = mode === "compare" ? "block" : "none";
      divider.style.display = mode === "compare" ? "block" : "none";
      if (!isSide) layoutVideos();
      if (mode === "compare") {
        const px = wipePx();
        divider.style.left = `${px}px`;
        restMask.style.clipPath = `inset(0 0 0 ${px}px)`;
      } else {
        restMask.style.clipPath = "none";
      }
      wipeRow.style.display = mode === "compare" ? "flex" : "none";
      applyTransform();
    }
    // videoWidth/videoHeight are 0 until metadata loads, and the modal's own size can change
    // (window resize) — recompute the content rect whenever either happens.
    let rangeInited = false;
    origVid.addEventListener("loadedmetadata", () => {
      if (!rangeInited) {
        rangeInited = true;
        if (!rangeEnd) rangeEnd = origVid.duration || 0;
        try { origVid.currentTime = rangeStart; } catch {}
      }
      renderStage();
    });
    const onWinResize = () => renderStage();
    window.addEventListener("resize", onWinResize);

    // ── wheel-zoom (cursor-anchored) + drag-to-pan + double-click reset ──
    stage.addEventListener("wheel", (e) => {
      if (mode === "side") return;
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const mx = e.clientX - rect.left - rect.width / 2;
      const my = e.clientY - rect.top - rect.height / 2;
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const nextZoom = Math.min(6, Math.max(1, zoom * factor));
      panX = mx - (mx - panX) * (nextZoom / zoom);
      panY = my - (my - panY) * (nextZoom / zoom);
      zoom = nextZoom;
      if (zoom === 1) { panX = 0; panY = 0; }
      applyTransform();
    }, { passive: false });
    stage.addEventListener("pointerdown", (e) => {
      if (mode === "side" || e.target === divider || e.target === divHandle) return;
      stage.setPointerCapture(e.pointerId);
      stage.style.cursor = "grabbing";
      const startX = e.clientX, startY = e.clientY, baseX = panX, baseY = panY;
      const onMove = (ev: PointerEvent) => { panX = baseX + (ev.clientX - startX); panY = baseY + (ev.clientY - startY); applyTransform(); };
      const onUp = (ev: PointerEvent) => {
        stage.releasePointerCapture(ev.pointerId);
        stage.style.cursor = "grab";
        stage.removeEventListener("pointermove", onMove);
        stage.removeEventListener("pointerup", onUp);
        stage.removeEventListener("pointercancel", onUp);
      };
      stage.addEventListener("pointermove", onMove);
      stage.addEventListener("pointerup", onUp);
      stage.addEventListener("pointercancel", onUp);
    });
    stage.addEventListener("dblclick", () => { zoom = 1; panX = 0; panY = 0; applyTransform(); });

    // ── compare divider drag ──
    const onDividerDown = (e: PointerEvent) => {
      e.stopPropagation();
      divider.setPointerCapture(e.pointerId);
      const onMove = (ev: PointerEvent) => {
        const rect = stage.getBoundingClientRect();
        const r = contentRect();
        const px = ev.clientX - rect.left;
        wipe = Math.min(100, Math.max(0, ((px - r.left) / r.width) * 100));
        const clampedPx = wipePx();
        divider.style.left = `${clampedPx}px`;
        restMask.style.clipPath = `inset(0 0 0 ${clampedPx}px)`;
        wipeSlider.value = String(Math.round(wipe));
        wipeLabel.textContent = `${Math.round(wipe)}%`;
      };
      const onUp = (ev: PointerEvent) => {
        divider.releasePointerCapture(ev.pointerId);
        divider.removeEventListener("pointermove", onMove);
        divider.removeEventListener("pointerup", onUp);
      };
      divider.addEventListener("pointermove", onMove);
      divider.addEventListener("pointerup", onUp);
    };
    divider.addEventListener("pointerdown", onDividerDown);
    divHandle.addEventListener("pointerdown", onDividerDown);

    // ── footer: sync play/pause + scrub across whichever videos are active ──
    const footer = el("div", { style: {
      display: "flex", flexDirection: "column", gap: "8px", padding: "10px 14px",
      borderTop: `1px solid ${C.border}`, background: "#14141a", flexShrink: "0",
    }});
    const scrub = el("input", { type: "range", min: "0", max: "1000", value: "0", style: { width: "100%" } }) as HTMLInputElement;
    const timeRow = el("div", { style: { display: "flex", justifyContent: "space-between", fontSize: "11px", color: C.muted } });
    const timeText = el("div", { text: "00:00.000 / 00:00.000" });
    timeRow.append(timeText);
    const ctrlRow = el("div", { style: { display: "flex", alignItems: "center", gap: "10px" } });
    const playBtn = el("button", { type: "button", text: "▶", style: {
      cursor: "pointer", fontFamily: "inherit", fontSize: "13px", width: "34px", height: "28px",
      borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
    }});
    const prevBtn = el("button", { type: "button", text: "◀|", style: {
      cursor: "pointer", fontFamily: "inherit", fontSize: "11px", width: "34px", height: "28px",
      borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
    }});
    const nextBtn = el("button", { type: "button", text: "|▶", style: {
      cursor: "pointer", fontFamily: "inherit", fontSize: "11px", width: "34px", height: "28px",
      borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
    }});
    const frameText = el("div", { text: "Frame 0 / 0", style: { fontSize: "11px", color: C.muted } });
    const wipeRow = el("div", { style: { display: "none", alignItems: "center", gap: "8px", marginLeft: "auto" } });
    const wipeSlider = el("input", { type: "range", min: "0", max: "100", value: "50", style: { width: "140px" } }) as HTMLInputElement;
    const wipeLabel = el("div", { text: "50%", style: { fontSize: "11px", color: C.muted, minWidth: "32px" } });
    wipeRow.append(el("div", { text: "Wipe", style: { fontSize: "11px", color: C.muted } }), wipeSlider, wipeLabel);
    ctrlRow.append(playBtn, prevBtn, nextBtn, frameText, wipeRow);
    footer.append(scrub, timeRow, ctrlRow);

    wipeSlider.addEventListener("input", () => {
      wipe = parseFloat(wipeSlider.value);
      const px = wipePx();
      divider.style.left = `${px}px`;
      restMask.style.clipPath = `inset(0 0 0 ${px}px)`;
      wipeLabel.textContent = `${Math.round(wipe)}%`;
    });

    function fmtT(s: number) {
      s = Math.max(0, s || 0);
      const m = Math.floor(s / 60), sec = s - m * 60;
      return `${String(m).padStart(2, "0")}:${sec.toFixed(3).padStart(6, "0")}`;
    }
    // The "master" clock is always origVid — restVid (and the two side clips) are kept in
    // lock-step with it. origVid's own clock runs in ABSOLUTE source-clip time
    // (rangeStart..rangeEnd); restVid/side clips run in RELATIVE time from their own start
    // (0..rangeEnd-rangeStart), since a trimmed Postprocess Preview result's file only ever
    // contains that window, not the full original.
    function allVids() { return [origVid, restVid, sideOrig, sideRest]; }
    function syncTo(origT: number) {
      const relT = Math.max(0, origT - rangeStart);
      for (const v of allVids()) {
        const target = v === origVid ? origT : relT;
        if (Math.abs(v.currentTime - target) > 0.03) { try { v.currentTime = target; } catch {} }
        // A clip can pause itself on `ended` (e.g. restVid reaching ITS OWN short end while
        // origVid still has more of its window left) — once the loop below wraps everything
        // back to rangeStart it needs an explicit play() to resume, or it just sits on its
        // last frame forever.
        if (playing && v.paused) { try { v.play().catch(() => {}); } catch {} }
      }
    }
    let playing = false;
    function setPlaying(p: boolean) {
      playing = p;
      playBtn.textContent = playing ? "⏸" : "▶";
      for (const v of allVids()) { try { playing ? v.play().catch(() => {}) : v.pause(); } catch {} }
    }
    playBtn.addEventListener("click", () => setPlaying(!playing));
    prevBtn.addEventListener("click", () => { setPlaying(false); syncTo(Math.max(rangeStart, origVid.currentTime - 1 / CFPS)); });
    nextBtn.addEventListener("click", () => { setPlaying(false); syncTo(Math.min(rangeEnd || origVid.duration || 0, origVid.currentTime + 1 / CFPS)); });
    scrub.addEventListener("input", () => {
      setPlaying(false);
      const dur = (rangeEnd || origVid.duration || 0) - rangeStart;
      syncTo(rangeStart + (parseFloat(scrub.value) / 1000) * dur);
    });
    origVid.addEventListener("timeupdate", () => {
      const dur = (rangeEnd || origVid.duration || 0) - rangeStart;
      const t = Math.max(0, origVid.currentTime - rangeStart);
      if (dur > 0) scrub.value = String(Math.round((t / dur) * 1000));
      timeText.textContent = `${fmtT(t)} / ${fmtT(dur)}`;
      frameText.textContent = `Frame ${Math.round(t * CFPS)} / ${Math.round(dur * CFPS)}`;
      if (playing) {
        // No native `loop` on origVid any more (see its own comment above) — once its clock
        // reaches rangeEnd, wrap everything back to rangeStart by hand instead.
        if (rangeEnd && origVid.currentTime >= rangeEnd - 0.02) syncTo(rangeStart);
        else syncTo(origVid.currentTime);
      }
    });

    function close() {
      if (kh) document.removeEventListener("keydown", kh);
      window.removeEventListener("resize", onWinResize);
      for (const v of allVids()) { try { v.pause(); v.removeAttribute("src"); v.load(); } catch {} }
      document.body.removeChild(ov);
    }
    kh = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", kh);
    closeBtn.addEventListener("click", close);

    ov.append(tabsWrap, stage, footer);
    document.body.appendChild(ov);
    // Must attach to the document first — renderStage()/layoutVideos() read
    // stage.clientWidth/Height, which are 0 on a detached element.
    renderTabs(); renderStage();
  }

  function showPreviewFrame(dataURL: string, mime?: string) {
    placeholder.style.display = "none";
    frDetectBanner.style.display = "none";
    fvsrBanner.style.display = "none"; hiresBanner.style.display = "none";
    previewOffMsg.classList.add("hidden");
    try { resultVid.pause(); } catch {}
    resultVid.style.display = "none";
    if (mime === "video/mp4") {
      previewImg.style.display = "none";
      previewVid.src = dataURL;
      previewVid.style.display = "block";
      previewVid.play?.().catch(() => {});
    } else {
      try { previewVid.pause(); } catch {}
      previewVid.style.display = "none";
      previewImg.src = dataURL;
      previewImg.style.display = "block";
    }
    badge.classList.remove("hidden");
  }
  // One preview box + one lastResultURL serves EVERY mode — switching Text-to-Video ↔
  // Postprocess ↔ Image Generator (and Image Generator's own t2i/ref2i/charsheet sub-modes)
  // used to keep showing whichever mode's result was generated LAST, since nothing repainted
  // the box on a pure mode-switch. modeResultCache (keyed by resultModeKey) + restoreModeResult
  // (called from the mode-pill's own onChange, and once at mount) fixes that generically —
  // PORT_LEDGER row 428 fix (6), audited as applying to every mode here, not just Postprocess.
  const modeResultCache = new Map<string, { kind: "video" | "image"; url: string; compareRange?: { start: number; end: number } | null }>();
  function resultModeKey() {
    return state.generationMode === "imagegen" ? `imagegen:${state.imageGenMode || "t2i"}` : state.generationMode || "t2v";
  }
  function restoreModeResult() {
    const hit = modeResultCache.get(resultModeKey());
    if (!hit) { resetPreview(); return; }
    if (hit.kind === "video") showResultVideo(hit.url, { cache: false, compareRange: hit.compareRange });
    else showResultImage(hit.url, { cache: false });
  }
  function showResultVideo(url: string, opts: { cache?: boolean; compareRange?: { start: number; end: number } | null } = {}) {
    lastResultURL = url;
    if (opts.cache !== false) modeResultCache.set(resultModeKey(), { kind: "video", url, compareRange: opts.compareRange ?? null });
    placeholder.style.display = "none";
    hiresBanner.style.display = "none";
    previewOffMsg.classList.add("hidden");
    previewImg.style.display = "none";
    try { previewVid.pause(); } catch {}
    previewVid.style.display = "none";
    resultVid.src = url;
    resultVid.style.display = "block";
    try {
      resultVid.pause();
      resultVid.currentTime = 0;
    } catch {}
    lastCompareSource = state.generationMode === "facerefine" ? (state.frSource || null)
      : state.generationMode === "ltxupscale" ? (state.ltxSource || null)
      : state.generationMode === "postprocess" ? (state.ppSource || null) : null;
    lastCompareRange = opts.compareRange ?? null;
    const hasOriginal = !!lastCompareSource;
    // The compare viewer already covers fullscreen viewing (its own overlay, zoom/pan) for
    // these modes, so a separate fullscreen button is redundant there.
    fsBtn.classList.toggle("hidden", hasOriginal);
    compareBtn.classList.toggle("hidden", !hasOriginal);
    sendR2iBtn.classList.add("hidden");
    assetBtn.style.display = "none";
  }
  function resetPreview() {
    placeholder.style.display = "block";
    previewOffMsg.classList.add("hidden");
    previewImg.style.display = "none";
    previewVid.style.display = "none";
    lastCompareSource = null;
    lastCompareRange = null;
    try {
      previewVid.pause();
      previewVid.removeAttribute("src");
      previewVid.load();
    } catch {}
    try { resultVid.pause(); } catch {}
    resultVid.style.display = "none";
    badge.classList.add("hidden");
    fsBtn.classList.add("hidden");
    compareBtn.classList.add("hidden");
    sendR2iBtn.classList.add("hidden");
    assetBtn.style.display = "none";
  }

  const onKJPreview = (d: any) => {
    try {
      if (String(d?.node_id) !== previewNodeKey(instanceId)) return;
      if (d.step != null && d.total) setStepProgress(d.step, d.total);
      if (!samplingActive) return; // 늦게 도착한 프레임 — 이미 결과가 표시됐으면 무시
      if (!d.image) return;
      if (state.previewEnabled === false) return; // 꺼져 있으면 화면은 갱신하지 않는다
      showPreviewFrame(`data:${d.mime || "image/jpeg"};base64,${d.image}`, d.mime);
    } catch {}
  };
  comfyApi.addEventListener("kj_preview_override", onKJPreview);

  // ── 상태 바 ───────────────────────────────────────────────────────
  const statusWrap = el("div", { class: "flex flex-col gap-1 shrink-0" });
  const statusLine = el("div", { class: "flex items-center gap-2.5 text-xs" });
  const statusText = el("div", { text: "Idle", class: "flex-1 truncate" });
  const clockText = el("div", { text: "00:00:00", class: "text-muted tabular-nums" });
  statusLine.append(statusText, clockText);
  const barOuter = el("div", { class: "h-1.5 rounded overflow-hidden border border-border", style: { background: C.bg2 } });
  const barInner = el("div", { class: "h-full", style: { width: "0%", background: BRAND, transition: "width .15s linear" } });
  barOuter.appendChild(barInner);
  // 외부 큐 배너 — 새로고침하면 이 사이트가 자체 추적하던 진행 상황(relay loop)은
  // 끊기지만, ComfyUI 서버 자체는 그 작업을 계속 처리한다. 우리가 큐잉한 게 아니어도
  // "지금 뭔가 돌고 있다/기다리고 있다"는 사실은 주기적으로 폴링해서 놓치지 않는다.
  const externalQueueBanner = el("div", {
    class: "hidden items-center gap-1.5 text-[11px] rounded-md px-2 py-1",
    style: { color: C.warn, background: "rgba(255,179,71,0.12)", border: `1px solid ${C.warn}` },
  });
  // A gallery post-process job (Upscale/Deblur/Interpolate/Resize, FlashVSR especially — can
  // run for minutes) shows here regardless of whether the gallery itself (or a progress popup
  // inside it) is open, so closing either one never reads as "did it stop?" Wired via
  // ctx.reportGalleryJob/clearGalleryJob, called by galleryOverlay.ts's runPost() on every tick.
  const galleryJobPill = el("div", {
    class: "hidden items-center text-[11px] rounded-md px-2 py-1",
    style: { color: "#e0a530", background: "rgba(224,165,48,0.12)", border: "1px solid rgba(224,165,48,0.4)" },
  });
  function reportGalleryJob(label: string, pct: number | null, text?: string) {
    galleryJobPill.classList.remove("hidden");
    galleryJobPill.classList.add("flex");
    galleryJobPill.textContent = `◮ ${label} (gallery)${text ? ` — ${text}` : pct != null ? ` — ${Math.round(pct)}%` : "…"}`;
  }
  function clearGalleryJob() {
    galleryJobPill.classList.add("hidden");
    galleryJobPill.classList.remove("flex");
  }
  statusWrap.append(statusLine, barOuter, externalQueueBanner, galleryJobPill);

  let queuePollTimer: number | undefined;
  function startQueuePolling() {
    window.clearInterval(queuePollTimer);
    const poll = async () => {
      const q = await getQueueStatus();
      // Waiting = one of this page's prompts is in ComfyUI's queue and none of them is running yet. Read from the queue itself:
      // the runs set samplingActive at different moments (Postprocess never does), so it cannot tell waiting from running.
      const ownPending = q.pendingPromptIds.filter(isOwnPrompt).length;
      if (running && ownPending && !q.runningPromptIds.some(isOwnPrompt)) {
        externalQueueBanner.textContent = `⏳ My generation request is waiting in the ComfyUI queue (${q.pending} pending) — it'll start automatically once earlier jobs finish.`;
        externalQueueBanner.classList.remove("hidden");
        externalQueueBanner.classList.add("flex");
        return;
      }
      if (running) {
        // 내 클립은 이미 실행 중 — 그 뒤로 추가로 대기 중인 게 있으면(다른 곳에서 더
        // 큐잉한 경우) 그것만 알려준다.
        const extraPending = Math.max(0, q.pending - ownPending);
        if (extraPending > 0) {
          externalQueueBanner.textContent = `⚠ ComfyUI queue: ${extraPending} more pending besides this screen's generation.`;
          externalQueueBanner.classList.remove("hidden");
          externalQueueBanner.classList.add("flex");
        } else {
          externalQueueBanner.classList.add("hidden");
          externalQueueBanner.classList.remove("flex");
        }
        return;
      }
      // 이 화면이 아무것도 큐잉하지 않은 상태 — ComfyUI가 뭔가 돌고 있으면(새로고침 전에
      // 시작된 내 작업이거나 남의 큐) 그대로 알려준다.
      if (q.running > 0 || q.pending > 0) {
        externalQueueBanner.textContent = `⚠ ComfyUI queue: ${q.running} running · ${q.pending} pending — if this screen didn't queue it, progress/preview won't show here.`;
        externalQueueBanner.classList.remove("hidden");
        externalQueueBanner.classList.add("flex");
      } else {
        externalQueueBanner.classList.add("hidden");
        externalQueueBanner.classList.remove("flex");
      }
    };
    poll();
    queuePollTimer = viewInterval(poll, 4000);   // stops when the screen is replaced
  }

  let runStart = 0;
  let clockTimer: number | undefined;
  let curClip = 0;
  let totClip = 0;
  function setStatus(msg: string) {
    statusText.textContent = msg;
  }
  function formatClock(ms: number) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  }
  function setStepProgress(step: number, total: number) {
    // Numeric progress is the OTHER sign that sampling has really started (the live preview
    // image might never arrive if previewEnabled is off, or an image is slow) — clear the
    // pre-sampling banner here too so it never lingers over the "no preview" case.
    frDetectBanner.style.display = "none";
    fvsrBanner.style.display = "none"; hiresBanner.style.display = "none";
    placeholder.style.display = "none";
    const clipFrac = total ? step / total : 0;
    const overall = totClip ? (curClip - 1 + clipFrac) / totClip : clipFrac;
    barInner.style.width = `${Math.max(0, Math.min(100, overall * 100)).toFixed(1)}%`;
    badge.textContent = totClip > 1 ? `● LIVE  CLIP ${curClip}/${totClip}  ·  step ${step}/${total}` : `● LIVE  step ${step}/${total}`;
    setStatus(totClip > 1 ? `Clip ${curClip}/${totClip} · step ${step}/${total}` : `Sampling · step ${step}/${total}`);
  }
  // FlashVSR runs as a second node in the SAME graph submission, right after the sampler — its
  // own tile-by-tile progress arrives on the same websocket event, distinguished only by node
  // id (see the onClipProgress callback in the run loop). Sampling's own bar fraction (0..1 of
  // this clip) is already spent by the time this fires, so the overall bar just continues past
  // it rather than restarting.
  function setFlashVSRProgress(tile: number, total: number) {
    placeholder.style.display = "none";
    fvsrBanner.style.display = "flex";
    const clipFrac = total ? tile / total : 0;
    const overall = totClip ? (curClip - 1 + clipFrac) / totClip : clipFrac;
    barInner.style.width = `${Math.max(0, Math.min(100, overall * 100)).toFixed(1)}%`;
    badge.textContent = totClip > 1 ? `● LIVE  CLIP ${curClip}/${totClip}  ·  FlashVSR tile ${tile}/${total}` : `● LIVE  FlashVSR tile ${tile}/${total}`;
    setStatus(totClip > 1 ? `Clip ${curClip}/${totClip} · FlashVSR upscaling · tile ${tile}/${total}` : `FlashVSR upscaling · tile ${tile}/${total}`);
  }
  function startClock() {
    runStart = Date.now();
    window.clearInterval(clockTimer);
    clockTimer = window.setInterval(() => { clockText.textContent = formatClock(Date.now() - runStart); }, 1000);
  }
  function stopClock() {
    window.clearInterval(clockTimer);
    clockTimer = undefined;
  }

  // ── 프롬프트 편집 ─────────────────────────────────────────────────
  const promptWrap = el("div", { class: "flex flex-col gap-1.5 min-h-[140px]", style: { flex: "2 1 0%" } });
  const promptHdr = el("div", { class: "aos-prompt-hdr flex items-center gap-1.5 h-5" });
  const promptTitle = el("div", { text: "PROMPTS", class: "text-muted text-[11px] uppercase tracking-wide" });
  const promptCount = el("span", { class: "text-muted text-[10px]" });
  // The title and the clip count sit on their own line; the buttons get the line below.
  const promptTitleRow = el("div", { class: "flex items-center gap-1.5 shrink-0", style: { height: "18px" } });
  promptTitleRow.append(promptTitle, promptCount);

  const smallBtnStyle = { cursor: "pointer", fontFamily: "inherit", fontSize: "10px", padding: "3px 9px", borderRadius: "5px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` };
  // Insert-at-cursor tags — <Picture N>, <Subject N>, <Shot N> — into whichever clip textarea
  // was last focused. "N" is inserted literally; the user replaces it with the actual number.
  let lastFocusedPromptTA: HTMLTextAreaElement | null = null;
  function insertTagAtCursor(ta: HTMLTextAreaElement, tag: string) {
    const s = ta.selectionStart ?? ta.value.length;
    const e = ta.selectionEnd ?? ta.value.length;
    const token = `<${tag} N>`;
    ta.value = ta.value.slice(0, s) + token + ta.value.slice(e);
    ta.focus();
    ta.setSelectionRange(s + token.length, s + token.length);
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }
  const tagBtnRow = el("div", { class: "flex gap-1" },
    ["Picture", "Subject", "Shot"].map((tag) => {
      const b = el("button", { type: "button", text: tag, title: `Insert <${tag} N> into the last-focused clip prompt`, style: smallBtnStyle });
      // mousedown steals focus from the clip textarea before click fires, collapsing its
      // selection to the end — preventDefault keeps it focused throughout.
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", () => {
        const ta = lastFocusedPromptTA;
        if (!ta) { showPopup("Click into a clip's prompt field first.", true); return; }
        insertTagAtCursor(ta, tag);
      });
      return b;
    }));
  promptHdr.appendChild(tagBtnRow);
  const autoPromptChk = el("input", { type: "checkbox", style: { cursor: "pointer", margin: "0" } }) as HTMLInputElement;
  autoPromptChk.checked = !!state.autoPrompt;
  autoPromptChk.addEventListener("change", () => { state.autoPrompt = autoPromptChk.checked; persist(); });
  const autoPromptLbl = el("label", {
    title: "Right before Generate, send each clip's whole prompt to the LLM (Prompt Write settings; Reference mode uses the Ref2VA guide, the other modes the FL2VA/T2VA/I2VA/L2VA one) and generate from the result. No review, no split - the prompt is replaced in place.",
    style: { display: "flex", alignItems: "center", gap: "4px", fontSize: "10px", color: C.muted, cursor: "pointer" },
  }, [autoPromptChk, el("span", { text: "Auto Prompt" })]);
  promptHdr.appendChild(autoPromptLbl);
  const commonBtn = el("button", { type: "button", text: "🧩 Common", title: "Edit the header / sound-music text shared by every clip", style: smallBtnStyle });
  const refineBtn = el("button", { type: "button", text: "🔧 Refine", title: "Revise the current clip's prompt from a typed instruction — same result review as Prompt Write", style: { ...smallBtnStyle, border: `1px solid ${BRAND}`, fontWeight: "600" } });
  const writeBtn = el("button", { type: "button", text: "✨ Prompt Write", title: "Write a fresh prompt for the current clip — same result review as inside Prompt Edit", style: { ...smallBtnStyle, border: `1px solid ${BRAND}`, fontWeight: "600" } });
  const editBtn = el("button", { type: "button", text: "📝 Prompt Edit", title: "Open the full prompt editor (with Ollama enhance)", style: { ...smallBtnStyle, border: `1px solid ${BRAND}`, fontWeight: "600" } });
  // Image Generator's prompt templates (T2I / Ref2I) — the same 📋 panel the other image tools
  // have, with this tool's own pool; opened by imgTemplateOv (mounted next to promptEditOv).
  const tplBtn = el("button", { type: "button", text: "📋 Templates", title: "Prompt templates and tag presets", style: { ...smallBtnStyle, display: "none", border: `1px solid ${BRAND}`, fontWeight: "600" } });
  tplBtn.addEventListener("click", () => imgTemplateOv?.show());
  // Auto Enhance (Image Generator T2I / Ref2I): run Prompt Enhance on the prompt right before Generate
  const autoEnhChk = el("input", { type: "checkbox", style: { cursor: "pointer", margin: "0" } }) as HTMLInputElement;
  autoEnhChk.checked = !!state.imgAutoEnhance;
  autoEnhChk.addEventListener("change", () => { state.imgAutoEnhance = autoEnhChk.checked; persist(); });
  const autoEnhLbl = el("label", {
    title: "Automatically run Prompt Enhance on the current prompt right before Generate, updating the prompt in place.",
    style: { display: "none", alignItems: "center", gap: "4px", fontSize: "11px", color: C.muted, cursor: "pointer" },
  }, [autoEnhChk, el("span", { text: "Auto Enhance" })]);
  let imgTemplateOv: ReturnType<typeof createTemplateOverlay> | null = null;
  // Character Sheet's own pair, same slot as writeBtn/editBtn — occupies that spot instead of a separate row.
  const sysPromptSaveBtn = el("button", { type: "button", text: "💾 System Prompt Save", title: "Save the current box contents as the system prompt", style: { ...smallBtnStyle, display: "none", border: `1px solid ${BRAND}`, fontWeight: "600", marginLeft: "auto" } });
  sysPromptSaveBtn.addEventListener("click", () => {
    const overwriting = !!state.charSheetSystemPrompt;
    if (!window.confirm(overwriting
      ? "This replaces the saved system prompt with the current box contents. Continue?"
      : "Save the current box contents as the system prompt (used whenever Reset is pressed, or a new session opens Character Sheet for the first time)?")) return;
    const ta = promptList.querySelector("textarea") as HTMLTextAreaElement | null;
    state.charSheetSystemPrompt = ta ? ta.value : (state.charSheetPrompt || "");
    persist();
    saveConfig({ charsheet_system_prompt: state.charSheetSystemPrompt }).catch(() => {});
    showPopup("System prompt saved.", false);
  });
  const sysPromptResetBtn = el("button", { type: "button", text: "↺ System Prompt Reset", title: "Discard edits and reload the saved system prompt", style: { ...smallBtnStyle, display: "none" } });
  sysPromptResetBtn.addEventListener("click", () => {
    state.charSheetPrompt = state.charSheetSystemPrompt || CHARSHEET_PROMPT_TEMPLATE;
    persist(); renderPrompts();
  });
  // The Image Generator's current prompt textarea (rebuilt by renderImageGenPrompt) — a template
  // applied from the overlay writes into it.
  let imgInlineBil: BilingualHandle | null = null;   // the KO / EN handle of that box
  const splitBtn = el("button", { type: "button", text: "✂ Split into clips", style: smallBtnStyle });
  const addBtn = el("button", { type: "button", text: "+ Add", style: smallBtnStyle });
  const resetTAHBtn = el("button", { type: "button", text: "↕", title: "Reset text field size (not the prompt text itself) back to the default", style: smallBtnStyle });
  resetTAHBtn.addEventListener("click", () => resetPromptTAHeights());
  // Merge clips: the counterpart of Split into clips; the dialog lives in Prompt Edit
  const mergeBtn = el("button", { type: "button", text: "🔗 Merge clips", title: "Join clips into longer ones: pick which clips go together", style: smallBtnStyle });
  mergeBtn.addEventListener("click", () => { void promptEditOv?.openMerge(); });
  promptHdr.append(commonBtn, autoEnhLbl, refineBtn, writeBtn, editBtn, tplBtn, sysPromptSaveBtn, sysPromptResetBtn, splitBtn, mergeBtn, addBtn, resetTAHBtn);
  // Image Generator T2I / R2I only: ✨ Prompt Enhance (left of Refine), ⌨️ Save Prompt (right of Prompt Edit)
  // and Camera Control (created further down)
  let cameraCtl: CameraControl | null = null;
  const imgButtons = mountPromptButtons(promptHdr, {
    pool: "minimax_h3",
    refine: refineBtn, edit: editBtn, keepLayout: true,
    loadPrompt: (t: string) => { imgPromptEditOv.loadPrompt(t); },
    getPrompt: () => state.imgPrompt || "",
    ensureEnglish: () => ensureEnglishPrompts("image"),
    enhance: async () => {
      await ensureEnglishPrompts("image");
      if (!(state.imgPrompt || "").trim() && !imgPromptEditOv.usesImage()) { alert("프롬프트를 입력하거나, 이미지를 넣고 체크를 켜 주세요."); return; }
      setPromptBusy(true, "✨ Prompt: Enhance…");
      try { await imgPromptEditOv.enhance(); } finally { setPromptBusy(false); cameraCtl?.refresh(); }
    },
  });
  imgButtons.enhance.style.display = imgButtons.save.style.display = imgButtons.history.style.display = "none";

  const promptList = el("div", { class: "flex flex-col gap-2 flex-1 overflow-y-auto" });
  // Sibling wrapper, not a child of promptList itself — promptList gets its innerHTML wiped
  // and fully rebuilt by renderPrompts(), which would destroy an overlay appended inside it.
  const promptListWrap = el("div", { class: "flex-1 relative", style: { minHeight: "0" } });
  // Same visual language as the live-preview's own "busy, no per-step feedback" banners
  // (frDetectBanner/fvsrBanner) — dim cover + centered glowing text — so a Refine/Prompt
  // Write run reads as "busy" the same way a render does, instead of looking like the fields
  // just silently stopped responding to clicks.
  const promptBusyOv = el("div", {
    text: "✨ Writing the prompt…",
    class: "absolute inset-0 flex items-center justify-center text-center hidden",
    style: { zIndex: "5", background: "rgba(0,0,0,0.75)", padding: "0 16px", borderRadius: "6px", color: "#b57bff", fontSize: "18px", fontWeight: "700", textShadow: "0 0 12px rgba(181,123,255,0.5)" },
  });
  promptListWrap.append(promptList, promptBusyOv);
  // Picture / Subject / Shot stay on the left; every other control is pushed to the right as one group.
  const promptRight = el("div", { style: { display: "flex", alignItems: "center", gap: "6px", marginLeft: "auto" } });
  for (const c of [...promptHdr.children]) if (c !== tagBtnRow) promptRight.appendChild(c);
  promptHdr.appendChild(promptRight);
  promptHdr.querySelectorAll<HTMLElement>("button, label").forEach((c) => { c.style.whiteSpace = "nowrap"; c.style.flexShrink = "0"; });
  promptCount.style.whiteSpace = "nowrap";
  promptWrap.append(promptTitleRow, promptHdr, promptListWrap);
  // Shared by the main-screen Refine/Prompt Write buttons AND the Prompt Edit popup — whichever
  // one is running an LLM call locks every clip's prompt field here too, since they all edit
  // the same underlying state.prompts.
  function setPromptBusy(busy: boolean, label?: string) {
    promptBusyOv.textContent = label || "✨ Writing the prompt…";
    promptBusyOv.classList.toggle("hidden", !busy);
    promptList.querySelectorAll("textarea").forEach((t) => { (t as HTMLTextAreaElement).disabled = busy; });
  }

  function currentPlan() {
    return clipPlan(state);
  }

  // Hermes agent job file: {tool:"h3", job:{...}, target:"..."} — straight from this clip's
  // resolved state, see buildAgentJob(). `target` (e.g. "telegram:<chat id>") is agent-side
  // delivery routing this studio has no notion of — left blank for the user to fill in.
  function downloadAgentJob(i: number) {
    const presetName = matchUserPreset(state, userPresets)?.name || matchPreset(state)?.label || null;
    const job = buildAgentJob(state, i, presetName);
    const envelope = { tool: "h3", job, target: "" };
    const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    // job_<seed>_<clip label>.json — same per-clip seed resolution as buildAgentJob() itself.
    const seed = state.seedPerClip ? ((state.seed ?? 0) + i) % Number.MAX_SAFE_INTEGER : state.seed ?? 0;
    const a = el("a", { href: url, download: `job_${seed}_C${i + 1}.json` }) as HTMLAnchorElement;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ── LTX Upscale — bottom prompt area (replaces the H3 shot list in this mode) ──
  // One prompt + one negative, and a ✨ that reads the source clip's first frame and writes
  // a matching prompt. The refine follows the prompt closely at low denoise, so "matches the
  // original" is the whole job. Mirrors renderLtxPrompt/ltxWritePrompt/ltxConvertToLtx (node
  // 8427b5b + review rounds).
  let _ltxBusy = false;
  async function grabSampleFrames(srcFile: string = state.ltxSource, perSec = 1.5, maxN = 10, minN = 3, edges = false): Promise<string[]> {
    // client-side: sample several frames spread across the clip (not just frame 0) and upload each
    // as a PNG — one frame alone can't show action or camera movement, and the LTX-2.5 prompt format
    // needs both. Roughly 1.5 frames/sec of clip, clamped so a short clip still gets a minimum spread
    // and a long one doesn't balloon the vision call — LTX Upscale's own ceiling is ~8s/pass anyway.
    if (!srcFile) throw new Error("No source clip.");
    const v = document.createElement("video");
    v.src = `${comfyApi.base}/view?filename=${encodeURIComponent(srcFile)}&type=input`;
    v.muted = true; v.crossOrigin = "anonymous";
    await new Promise<void>((res, rej) => {
      v.addEventListener("loadeddata", () => res(), { once: true });
      v.addEventListener("error", () => rej(new Error("Could not read the source video.")), { once: true });
      setTimeout(() => rej(new Error("Source video load timed out.")), 15000);
    });
    const dur = Math.max(0.1, v.duration || 0);
    const count = edges ? 2 : Math.min(maxN, Math.max(minN, Math.round(dur * perSec)));
    const cv = document.createElement("canvas");
    cv.width = v.videoWidth || 1024; cv.height = v.videoHeight || 576;
    const ctx2d = cv.getContext("2d")!;
    const files: string[] = [];
    for (let i = 0; i < count; i++) {
      // spread across the clip, never quite touching either edge (encode padding / black frames)
      const t = edges ? (i === 0 ? 0.05 : Math.max(0.05, dur - 0.05)) : Math.min(dur - 0.05, Math.max(0.05, (dur * (i + 0.5)) / count));
      try { v.currentTime = t; await new Promise((r) => v.addEventListener("seeked", r, { once: true })); } catch {}
      ctx2d.drawImage(v, 0, 0, cv.width, cv.height);
      const blob: Blob = await new Promise((r) => cv.toBlob((bl) => r(bl!), "image/png"));
      files.push(await uploadMedia(new File([blob], `ltx_srcframe_${Date.now()}_${i}.png`, { type: "image/png" })));
    }
    return files;
  }
  // The ✨ vision setup, its own — not shared with H3. Configured in Settings.
  function ltxVisionLabel() {
    const backend = state.ltxVisionBackend || "native";
    if (backend === "openrouter") return `OpenRouter · ${(state.ltxVisionOrModel || "(model not set)").split("/").pop()}`;
    if (backend === "llamagguf") return `Llama GGUF · ${(state.ltxLlamaModel || "(model not set)").split(/[\\/]/).pop()}`;
    if (backend === "custom") return `Custom · ${state.ltxCustomModel || "(model not set)"}`;
    return `native CLIP · ${(state.ltxVisionClip || "(clip not set)").split(/[\\/]/).pop()}`;
  }
  const ltxCustomEp = () => ({ baseUrl: state.ltxCustomBase, model: state.ltxCustomModel, context: state.ltxCustomCtx, role: "ltx" });
  const ltxCustomMissing = () => !(state.ltxCustomBase && state.ltxCustomModel);
  async function ltxWritePrompt() {
    if (_ltxBusy) return;
    if (!state.ltxSource) { showPopup("Pick a source clip first.", true); return; }
    const backend = state.ltxVisionBackend || "native";
    if (backend === "openrouter" && !(state.ltxVisionOrModel || "").trim()) { showPopup("Set the OpenRouter vision model in ⚙ Settings → LLM Setting → LTX Upscale.", true); return; }
    if (backend === "llamagguf" && !(state.ltxLlamaModel || "").trim()) { showPopup("Set the Llama GGUF model in ⚙ Settings → LLM Setting → LTX Upscale.", true); return; }
    if (backend === "custom" && ltxCustomMissing()) { showPopup("Connect Custom (LTX Upscale) needs an API base URL and a model ID - set them in ⚙ Settings → LLM Setting → LTX Upscale.", true); return; }
    if (backend === "native" && !(state.ltxVisionClip || "").trim()) { showPopup("Set the native vision CLIP in ⚙ Settings → LLM Setting → LTX Upscale (or switch that backend to OpenRouter/Llama GGUF).", true); return; }
    _ltxBusy = true; renderPrompts();
    try {
      const frames = await grabSampleFrames();
      const instr = (state.ltxLlmPrompt || "").trim() || "Describe this video frame as one text-to-image prompt matching exactly what is shown.";
      const text = backend === "openrouter"
        ? await analyzeImagesOpenRouter(frames, instr, state.ltxVisionOrModel)
        : backend === "custom"
        ? await analyzeImagesCustom(frames, instr, ltxCustomEp())
        : backend === "llamagguf"
        ? await (async () => {
            // The shared /tj_studio_one/llm/image_to_prompt route takes one image per call — same loop the
            // Prompt Edit panel's own Llama GGUF vision path uses.
            const lines: string[] = [];
            for (const f of frames) {
              lines.push(String(await analyzeImageLlama(await imageToB64(f), state.ltxLlamaModel, state.ltxLlamaMmproj, instr, state.h3LlamaNCtx, state.h3LlamaMaxTokens) || "").trim());
            }
            return lines.join("\n");
          })()
        : await analyzeImagesNative(state.ltxVisionClip, frames, instr, "ltxv");
      if (text && text.trim()) { state.ltxPrompt = text.trim(); persist(); showPopup(`Prompt written from ${frames.length} frames sampled across the clip.`, false); }
      else showPopup("The vision model returned nothing — try again or write the prompt by hand.", true);
    } catch (e: any) { showPopup(e.message, true); }
    _ltxBusy = false; renderPrompts();
  }
  // "H3 → LTX 2.5" — a gallery clip's saved prompt is a MiniMax-H3 structured brief; rewrite
  // it into a plain LTX-2.5 prompt. Text-only (no frame needed). Uses the same LTX Upscale LLM.
  async function ltxConvertToLtx() {
    if (_ltxBusy) return;
    const src = String(state.ltxPrompt || "").trim();
    if (!src) { showPopup("Nothing to convert — the prompt box is empty. Load a gallery clip or use ✨.", true); return; }
    const backend = state.ltxVisionBackend || "native";
    if (backend === "openrouter" && !(state.ltxVisionOrModel || "").trim()) { showPopup("Set the OpenRouter model in ⚙ Settings → LLM Setting → LTX Upscale.", true); return; }
    if (backend === "llamagguf" && !(state.ltxLlamaModel || "").trim()) { showPopup("Set the Llama GGUF model in ⚙ Settings → LLM Setting → LTX Upscale.", true); return; }
    if (backend === "custom" && ltxCustomMissing()) { showPopup("Connect Custom (LTX Upscale) needs an API base URL and a model ID - set them in ⚙ Settings → LLM Setting → LTX Upscale.", true); return; }
    if (backend === "native" && !(state.ltxVisionClip || "").trim()) { showPopup("Set the native LLM CLIP in ⚙ Settings → LLM Setting → LTX Upscale.", true); return; }
    _ltxBusy = true; renderPrompts();
    try {
      const sys = (state.ltxConvertPrompt || "").trim() || "Rewrite this MiniMax-H3 brief as one LTX-2.5 prompt paragraph.";
      const text = backend === "openrouter"
        ? await writeBriefOpenRouter(sys, src, state.ltxVisionOrModel)
        : backend === "custom"
        ? await writeBriefCustom(sys, src, ltxCustomEp())
        : backend === "llamagguf"
        ? await writeBriefLlama(`${sys}\n\n${src}`, state.ltxLlamaModel, state.h3LlamaNCtx, state.h3LlamaMaxTokens)
        : await writeBriefNative(state.ltxVisionClip, sys, src, "ltxv");
      if (text && text.trim()) { state.ltxPrompt = text.trim(); persist(); showPopup("Converted the H3 brief to an LTX 2.5 prompt.", false); }
      else showPopup("The model returned nothing — try again.", true);
    } catch (e: any) { showPopup(e.message, true); }
    _ltxBusy = false; renderPrompts();
  }
  function renderLtxPrompt() {
    promptList.innerHTML = "";
    promptCount.textContent = state.ltxSource ? "" : "(no source clip)";
    // Locked while the LLM is writing (_ltxBusy) OR the actual upscale run is in progress —
    // editing the prompt mid-render wouldn't affect the graph that's already queued, so it
    // reads as broken rather than just inert. The left panel gets the same treatment via
    // leftLockOverlay.
    const locked = _ltxBusy || running;
    const ta = el("textarea", {
      placeholder: "Prompt for the refine pass — should match the source clip closely. Gallery picks auto-fill from the clip's saved prompt; ✨ writes one from an upload.",
      style: { flex: "1", width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "8px", fontSize: "12px", fontFamily: "inherit", outline: "none", resize: "none", minHeight: "0" },
    }) as HTMLTextAreaElement;
    ta.value = state.ltxPrompt || "";
    ta.addEventListener("input", () => { state.ltxPrompt = ta.value; persist(); });
    ta.addEventListener("focus", () => (ta.style.borderColor = BRAND));
    ta.addEventListener("blur", () => (ta.style.borderColor = C.border));
    if (locked) {
      ta.disabled = true; ta.style.opacity = "0.6";
      ta.value = _ltxBusy ? "✨ LLM is writing the prompt from the source clip — please wait…" : "⏳ LTX Upscale running — please wait…";
    }

    const enh = el("button", {
      type: "button", text: _ltxBusy ? "✨ …" : "✨ Write from frame",
      style: { cursor: locked ? "wait" : "pointer", fontFamily: "inherit", fontSize: "11px", padding: "5px 10px", borderRadius: "6px", background: BRAND, color: "#fff", border: "none", fontWeight: "600", opacity: (locked || !state.ltxSource) ? "0.55" : "1" },
    }) as HTMLButtonElement;
    enh.disabled = locked || !state.ltxSource;
    enh.addEventListener("click", ltxWritePrompt);
    const conv = el("button", {
      type: "button", text: "H3 → LTX 2.5", title: "Rewrite the current prompt (a MiniMax H3 brief) as an LTX 2.5 prompt",
      style: { cursor: locked ? "wait" : "pointer", fontFamily: "inherit", fontSize: "11px", padding: "5px 10px", borderRadius: "6px", background: C.bg3, color: C.text, border: `1px solid ${C.border}`, opacity: (locked || !String(state.ltxPrompt || "").trim()) ? "0.55" : "1" },
    }) as HTMLButtonElement;
    conv.disabled = locked || !String(state.ltxPrompt || "").trim();
    conv.addEventListener("click", ltxConvertToLtx);

    const neg = el("input", {
      type: "text", value: state.ltxNegPrompt || "", placeholder: "Negative (optional)",
      style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px 8px", fontSize: "11px", fontFamily: "inherit", outline: "none" },
    }) as HTMLInputElement;
    neg.addEventListener("input", () => { state.ltxNegPrompt = neg.value; persist(); });
    if (locked) neg.disabled = true;

    const btnRow = el("div", { style: { display: "flex", gap: "6px", alignItems: "center", flexShrink: "0", flexWrap: "wrap" } });
    btnRow.append(enh, conv, el("div", { style: { flex: "1", minWidth: "0" } }),
      el("div", { text: `LLM: ${ltxVisionLabel()}`, title: "Configured in ⚙ Settings → LLM Setting → LTX Upscale", style: { fontSize: "10px", color: C.muted } }));

    promptList.style.gap = "6px";
    promptList.append(ta, neg, btnRow);
    if (_ltxBusy) promptList.append(el("div", { text: "⏳ Running the LLM — the prompt box is locked until it returns.", style: { fontSize: "10px", color: BRAND, fontWeight: "600" } }));
    else if (running) promptList.append(el("div", { text: "⏳ LTX Upscale is rendering — the prompt is locked until it finishes.", style: { fontSize: "10px", color: BRAND, fontWeight: "600" } }));
  }

  // A saved set's own promptHeader (common) + one shot's text + promptFooter (the sound/
  // music tail) — the same three-part structure the main shot-list editor composes per clip
  // (core.ts composeClipPrompt), but built directly from the LOADED set's own header/footer
  // rather than the live state's — these two modes have no LoRA-trigger/suffix concept of
  // their own, so only the three parts asked for. Mirrors node `c88dfc1`.
  function composeSetPrompt(setData: PromptSetData, shotText: string) {
    return [setData.promptHeader, shotText, setData.promptFooter]
      .map((s) => (s || "").trim()).filter(Boolean).join("\n\n");
  }
  // Multiple shots in one set → let the user pick which one becomes the single prompt,
  // rather than silently always taking the first.
  function pickShotFromSet(setData: PromptSetData & { name: string }): Promise<string | null> {
    return new Promise((resolve) => {
      const shots = setData.prompts.map((p: any) => (typeof p === "string" ? p : (p?.text || "")));
      const overlay = el("div", { style: { position: "fixed", inset: "0", background: "rgba(0,0,0,0.75)", zIndex: "100055", display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" } });
      const modal = el("div", { style: { background: "#0e0e0e", border: `1px solid ${C.border}`, borderRadius: "10px", width: "min(560px, 100%)", maxHeight: "80vh", overflowY: "auto", padding: "14px", display: "flex", flexDirection: "column", gap: "8px", boxSizing: "border-box" } });
      modal.append(el("div", { text: `"${setData.name || ""}" has ${shots.length} shots — pick one`, style: { fontSize: "13px", fontWeight: "700", color: C.text } }));
      let settled = false;
      const finish = (v: string | null) => { if (settled) return; settled = true; overlay.remove(); resolve(v); };
      shots.forEach((t: string, i: number) => {
        const item = el("button", {
          type: "button",
          style: { textAlign: "left", cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "8px 10px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` },
        }) as HTMLButtonElement;
        item.append(
          el("div", { text: `Shot ${i + 1}`, style: { fontSize: "10px", color: C.muted, marginBottom: "3px" } }),
          el("div", { text: t.trim() || "(empty)", style: { whiteSpace: "pre-wrap" } }),
        );
        item.addEventListener("click", () => finish(t));
        modal.appendChild(item);
      });
      modal.appendChild(el("button", {
        type: "button", text: "✕ Cancel",
        style: { alignSelf: "flex-end", cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "5px 10px", borderRadius: "6px", background: "transparent", color: C.err, border: `1px solid ${C.border}` },
        onclick: () => finish(null),
      }));
      overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) finish(null); });
      overlay.appendChild(modal);
      document.body.appendChild(overlay);
    });
  }
  // Shared "load a saved prompt preset" row for the LTX Upscale / Face Refine prompt-edit
  // modals — a select of the same server-side prompt sets the main shot-list editor
  // saves/loads (Prompt Sets), but these two modes have one flat prompt, not a per-clip
  // list. Loading composes header+shot+footer into a single prompt (composeSetPrompt) and
  // drops everything else the set carries (images, ref video/audio) — per the user's
  // explicit ask. A set with more than one shot pops pickShotFromSet() to choose which shot
  // goes into that single prompt.
  function promptPresetLoadRow(onLoad: (text: string, name: string) => void) {
    const wrap = el("div", { style: { display: "flex", gap: "6px", alignItems: "center" } });
    const sel = el("select", {
      style: { flex: "1", minWidth: "0", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "5px 7px", fontSize: "11px", fontFamily: "inherit", outline: "none" },
    }) as HTMLSelectElement;
    const loadBtn = el("button", {
      type: "button", text: "📂 Load preset", title: "Load a saved prompt preset — composed as header + shot + sound/music, no images/refs",
      style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "5px 10px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, flexShrink: "0" },
    }) as HTMLButtonElement;
    listPromptSets().then((sets) => {
      clear(sel);
      if (!sets.length) sel.appendChild(el("option", { text: "(no saved prompt presets)", value: "" }));
      else sets.forEach((s) => sel.appendChild(el("option", { text: `${s.name} · ${s.count}`, value: s.name })));
    }).catch(() => { clear(sel); sel.appendChild(el("option", { text: "(failed to load)", value: "" })); });
    loadBtn.addEventListener("click", async () => {
      const name = sel.value;
      if (!name) return;
      try {
        const s = await getPromptSet(name);
        const shots = Array.isArray(s.prompts) ? s.prompts : [];
        let shotText = "";
        if (shots.length > 1) {
          const picked = await pickShotFromSet({ ...s, name });
          if (picked == null) return; // cancelled
          shotText = picked;
        } else if (shots.length === 1) {
          shotText = typeof shots[0] === "string" ? shots[0] : ((shots[0] as any)?.text || "");
        }
        onLoad(composeSetPrompt(s, shotText), name);
      } catch (e: any) {
        showPopup(`Load failed: ${e.message || e}`, true);
      }
    });
    wrap.append(sel, loadBtn);
    return wrap;
  }

  // "Prompt Edit" in LTX mode → a modal: source video on top, prompt below. ✓ Apply keeps
  // the edits (already bound live to state); ✕ Cancel reverts to the on-open snapshot.
  function openLtxPromptEdit() {
    const snap = { p: state.ltxPrompt || "", n: state.ltxNegPrompt || "" };
    const box = el("div", { style: { background: "#0e0e0e", border: `1px solid ${C.border}`, borderRadius: "10px", width: "760px", maxWidth: "94%", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 16px 50px rgba(0,0,0,0.65)" } });
    const head = el("div", { style: { display: "flex", alignItems: "center", gap: "8px", padding: "10px 12px", borderBottom: `1px solid ${C.border}`, flexShrink: "0" } },
      [el("div", { text: "📝 Upscale prompt", style: { color: "#fff", fontSize: "13px", fontWeight: "700", flex: "1" } })]);
    const ov = el("div", { style: { position: "fixed", inset: "0", zIndex: "100050", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.72)" } }, [box]);
    const finish = (apply: boolean) => {
      if (!apply) { state.ltxPrompt = snap.p; state.ltxNegPrompt = snap.n; }
      persist(); ov.remove();
      try { renderPrompts(); } catch (e) { console.warn("[MMH3] LTX prompt sync:", e); }
    };
    ov.addEventListener("mousedown", (e) => { if (e.target === ov) finish(true); });
    head.appendChild(el("button", { type: "button", text: "✕ Cancel", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "4px 10px", borderRadius: "6px", background: "transparent", color: C.err, border: `1px solid ${C.border}` }, onclick: () => finish(false) }));

    const body = el("div", { style: { display: "flex", flexDirection: "column", gap: "10px", padding: "12px", overflow: "auto" } });
    if (state.ltxSource) {
      const pv = el("video", { src: `${comfyApi.base}/view?filename=${encodeURIComponent(state.ltxSource)}&type=input`, controls: true, muted: true, loop: true, preload: "metadata", style: { width: "100%", maxHeight: "300px", objectFit: "contain", borderRadius: "6px", background: "#000" } });
      body.append(pv);
      if (_ltxSrcInfo) body.append(el("div", { text: `${_ltxSrcInfo.width}×${_ltxSrcInfo.height} · ${(_ltxSrcInfo.duration || 0).toFixed(2)}s · ${(_ltxSrcInfo.fps || 0).toFixed(2)} fps · ${_ltxSrcInfo.has_audio ? "audio" : "no audio"}`, style: { fontSize: "10px", color: C.muted } }));
    } else {
      body.append(el("div", { text: "No source clip — pick one in the left panel.", style: { fontSize: "11px", color: C.warn } }));
    }

    const llmWrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } });
    const llmLabel = el("div", { text: `LLM: ${ltxVisionLabel()}`, style: { fontSize: "10px", color: C.muted, alignSelf: "center" } });
    const syncLlmCfg = () => comfyApi.fetchApi("/minimax_h3_one/config", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ltx_vision_backend: state.ltxVisionBackend || "native", ltx_vision_clip: state.ltxVisionClip || "", ltx_vision_or_model: state.ltxVisionOrModel || "", ltx_custom_base: state.ltxCustomBase || "", ltx_custom_model: state.ltxCustomModel || "", ltx_custom_ctx: state.ltxCustomCtx ?? 0 }),
    }).catch(() => {});
    function renderLlmPicker() {
      clear(llmWrap);
      const backend = state.ltxVisionBackend || "native";
      const bSel = select([{ value: "native", label: "Native CLIP (local)" }, { value: "openrouter", label: "OpenRouter (cloud)" }, { value: "custom", label: "Connect Custom" }], backend, (v) => {
        state.ltxVisionBackend = v; persist(); syncLlmCfg(); renderLlmPicker(); llmLabel.textContent = `LLM: ${ltxVisionLabel()}`;
      });
      let mSel: HTMLElement;
      if (backend === "custom") {
        // The URL / key / context live in ⚙ Settings → LLM Setting → LTX Upscale; only the model id is quick to change here.
        const mi = el("input", { type: "text", value: state.ltxCustomModel || "", placeholder: "model id (URL + key: Settings → LLM Setting)",
          style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px", fontSize: "12px", fontFamily: "inherit", outline: "none" } }) as HTMLInputElement;
        mi.addEventListener("change", () => { state.ltxCustomModel = mi.value.trim(); persist(); syncLlmCfg(); llmLabel.textContent = `LLM: ${ltxVisionLabel()}`; });
        mSel = mi;
      } else if (backend === "openrouter") {
        const s = el("select", { style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px", fontSize: "12px", fontFamily: "inherit", outline: "none" } }) as HTMLSelectElement;
        s.appendChild(el("option", { value: state.ltxVisionOrModel || "", text: state.ltxVisionOrModel || "loading models…" }));
        s.addEventListener("change", () => { state.ltxVisionOrModel = s.value; persist(); syncLlmCfg(); llmLabel.textContent = `LLM: ${ltxVisionLabel()}`; });
        fetchOrModels().then((ms) => {
          clear(s);
          if (!ms.length) s.appendChild(el("option", { value: "", text: "(no models \u2014 set the OpenRouter key in Settings, then reopen this)" }));
          if (state.ltxVisionOrModel && ms.length && !ms.includes(state.ltxVisionOrModel)) ms = [state.ltxVisionOrModel, ...ms];   // keep the stored pick selectable
          ms.forEach((m) => { const o = el("option", { value: m, text: m }) as HTMLOptionElement; if (m === state.ltxVisionOrModel) o.selected = true; s.appendChild(o); });
          if (!state.ltxVisionOrModel && ms[0]) { state.ltxVisionOrModel = ms[0]; persist(); syncLlmCfg(); llmLabel.textContent = `LLM: ${ltxVisionLabel()}`; }
        }).catch(() => {});
        mSel = s;
      } else {
        const te = ["none", ...((ctx.availableModels?.text_encoders_all || ctx.availableModels?.text_encoders || []).filter((x: string) => x !== "none"))];
        mSel = select(te.map((x: string) => ({ value: x, label: x })), state.ltxVisionClip || "none", (v) => { state.ltxVisionClip = v === "none" ? "" : v; persist(); syncLlmCfg(); llmLabel.textContent = `LLM: ${ltxVisionLabel()}`; });
      }
      llmWrap.append(row([col([label("LLM backend"), bSel]), col([label(backend === "openrouter" ? "OpenRouter model" : backend === "custom" ? "Model ID" : "Vision CLIP"), mSel])]));
    }

    const bigTA = el("textarea", { style: { width: "100%", minHeight: "200px", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "10px", fontSize: "13px", fontFamily: "inherit", outline: "none", resize: "vertical" } }) as HTMLTextAreaElement;
    bigTA.value = state.ltxPrompt || "";
    bigTA.addEventListener("input", () => { state.ltxPrompt = bigTA.value; persist(); });
    const bigNeg = el("input", { type: "text", value: state.ltxNegPrompt || "", placeholder: "Negative (optional)", style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "8px", fontSize: "12px", fontFamily: "inherit", outline: "none" } }) as HTMLInputElement;
    bigNeg.addEventListener("input", () => { state.ltxNegPrompt = bigNeg.value; persist(); });
    const lockBig = (on: boolean, msg?: string) => {
      bigTA.disabled = on; bigNeg.disabled = on; enh2.disabled = on || !state.ltxSource; conv2.disabled = on || !String(state.ltxPrompt || "").trim();
      bigTA.style.opacity = on ? "0.6" : "1";
      if (on) bigTA.value = msg || "✨ LLM is writing — please wait…";
    };
    const enh2 = button("✨ Write from frame", async () => {
      lockBig(true, "✨ LLM is writing the prompt from the source clip's first frame…");
      try { await ltxWritePrompt(); } finally { lockBig(false); bigTA.value = state.ltxPrompt || ""; renderLlmPicker(); }
    }, "primary") as HTMLButtonElement;
    enh2.disabled = _ltxBusy || !state.ltxSource;
    const conv2 = button("H3 → LTX 2.5", async () => {
      lockBig(true, "🔄 Converting the H3 brief to an LTX 2.5 prompt…");
      try { await ltxConvertToLtx(); } finally { lockBig(false); bigTA.value = state.ltxPrompt || ""; renderLlmPicker(); }
    }, "default") as HTMLButtonElement;
    conv2.disabled = _ltxBusy || !String(state.ltxPrompt || "").trim();
    renderLlmPicker();
    const ltxPresetRow = promptPresetLoadRow((text, name) => {
      state.ltxPrompt = text; bigTA.value = text; persist();
      showPopup(`Loaded prompt from "${name}".`, false);
    });
    body.append(label("LLM"), llmWrap, label("Prompt"), ltxPresetRow, bigTA, label("Negative"), bigNeg, row([enh2, conv2, el("div", { style: { flex: "1" } }), llmLabel]));

    const foot = el("div", { style: { display: "flex", gap: "8px", padding: "10px 12px", borderTop: `1px solid ${C.border}`, flexShrink: "0", justifyContent: "flex-end" } });
    foot.append(button("✕ Cancel", () => finish(false)), button("✓ Apply", () => finish(true), "primary"));

    box.append(head, body, foot);
    document.body.appendChild(ov);
    bigTA.focus();
  }

  // ── Face Refine — bottom prompt area (own frPrompt, independent of the H3 shot list) ──
  // Face Refine conditions like Reference mode (refs + one prompt, no keyframes) — it must
  // never read/write state.prompts, which belongs to the 3 core generation modes and would
  // otherwise leak a stale shot-list prompt into a refine pass that has nothing to do with it.
  function renderFaceRefinePrompt() {
    promptList.innerHTML = "";
    promptCount.textContent = state.frSource ? "" : "(no source clip)";
    const locked = running;
    const ta = el("textarea", {
      placeholder: "Prompt for the refine pass — describe the subject/scene. Gallery picks auto-fill from the clip's saved prompt.",
      style: { flex: "1", width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "8px", fontSize: "12px", fontFamily: "inherit", outline: "none", resize: "none", minHeight: "0" },
    }) as HTMLTextAreaElement;
    ta.value = state.frPrompt || "";
    ta.addEventListener("input", () => { state.frPrompt = ta.value; persist(); });
    ta.addEventListener("focus", () => (ta.style.borderColor = BRAND));
    ta.addEventListener("blur", () => (ta.style.borderColor = C.border));
    // KO / EN button: the English text is what the model gets, the Korean one is its view
    const bil = attachBilingual(ta, { target: () => state, key: "frPrompt", persist, protect: () => h3ProtectWords(state), onError: (m) => showPopup(m, true) });
    if (locked) { ta.disabled = true; ta.style.opacity = "0.6"; ta.value = "⏳ Face Refine running — please wait…"; }
    promptList.style.gap = "6px";
    promptList.append(bil.el);
    if (running) promptList.append(el("div", { text: "⏳ Face Refine is rendering — the prompt is locked until it finishes.", style: { fontSize: "10px", color: BRAND, fontWeight: "600" } }));
  }

  // "Prompt Edit" in Face Refine mode → a small modal: source video on top, one prompt box
  // below. No LLM writer here (unlike LTX Upscale) — Face Refine's prompt just needs to
  // describe the subject for the img2img pass, not match a full LTX-style scene brief.
  function openFrPromptEdit() {
    const snap = { p: state.frPrompt || "", ko: state.frPromptKo, newest: state.frPromptNewest, view: state.frPromptView };
    const box = el("div", { style: { background: "#0e0e0e", border: `1px solid ${C.border}`, borderRadius: "10px", width: "640px", maxWidth: "94%", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 16px 50px rgba(0,0,0,0.65)" } });
    const head = el("div", { style: { display: "flex", alignItems: "center", gap: "8px", padding: "10px 12px", borderBottom: `1px solid ${C.border}`, flexShrink: "0" } },
      [el("div", { text: "📝 Face Refine prompt", style: { color: "#fff", fontSize: "13px", fontWeight: "700", flex: "1" } })]);
    const ov = el("div", { style: { position: "fixed", inset: "0", zIndex: "100050", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.72)" } }, [box]);
    const finish = (apply: boolean) => {
      if (!apply) {
        state.frPrompt = snap.p;
        for (const [k, v] of [["frPromptKo", snap.ko], ["frPromptNewest", snap.newest], ["frPromptView", snap.view]] as [string, any][]) { if (v === undefined) delete (state as any)[k]; else (state as any)[k] = v; }
      }
      persist(); ov.remove();
      try { renderPrompts(); } catch (e) { console.warn("[MMH3] Face Refine prompt sync:", e); }
    };
    ov.addEventListener("mousedown", (e) => { if (e.target === ov) finish(true); });
    head.appendChild(el("button", { type: "button", text: "✕ Cancel", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "4px 10px", borderRadius: "6px", background: "transparent", color: C.err, border: `1px solid ${C.border}` }, onclick: () => finish(false) }));

    const body = el("div", { style: { display: "flex", flexDirection: "column", gap: "10px", padding: "12px", overflow: "auto" } });
    if (state.frSource) {
      body.append(el("video", { src: `${comfyApi.base}/view?filename=${encodeURIComponent(state.frSource)}&type=input`, controls: true, muted: true, loop: true, preload: "metadata", style: { width: "100%", maxHeight: "300px", objectFit: "contain", borderRadius: "6px", background: "#000" } }));
    } else {
      body.append(el("div", { text: "No source clip — pick one in the left panel.", style: { fontSize: "11px", color: C.warn } }));
    }
    const bigTA = el("textarea", { style: { width: "100%", minHeight: "200px", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "10px", fontSize: "13px", fontFamily: "inherit", outline: "none", resize: "vertical" } }) as HTMLTextAreaElement;
    bigTA.value = state.frPrompt || "";
    bigTA.addEventListener("input", () => { state.frPrompt = bigTA.value; persist(); });
    const bigBil = attachBilingual(bigTA, { target: () => state, key: "frPrompt", persist, protect: () => h3ProtectWords(state), onError: (m) => showPopup(m, true) });
    const frPresetRow = promptPresetLoadRow((text, name) => {
      fieldSetBoth(state, "frPrompt", text, ""); bigBil.refresh(); persist();
      showPopup(`Loaded prompt from "${name}".`, false);
    });
    body.append(label("Prompt"), frPresetRow, bigBil.el);

    const foot = el("div", { style: { display: "flex", gap: "8px", padding: "10px 12px", borderTop: `1px solid ${C.border}`, flexShrink: "0", justifyContent: "flex-end" } });
    foot.append(button("✕ Cancel", () => finish(false)), button("✓ Apply", () => finish(true), "primary"));

    box.append(head, body, foot);
    document.body.appendChild(ov);
    bigTA.focus();
  }

  // Shot-list clip prompt textareas: remember the last manually-dragged height and keep every
  // currently-rendered clip's box in sync when the user resizes any one of them.
  //
  // Three bugs found while verifying this against real usage (not just reading the code):
  // (1) a module-level "syncing" boolean can't guard the cross-clip broadcast — ResizeObserver
  // callbacks fire asynchronously (after layout, next microtask), so by the time textarea B's
  // own observer reacts to a height WE set on it (to mirror A), the flag we flipped
  // true-then-false synchronously around that assignment has already gone back to false; B's
  // callback runs "unguarded" and re-broadcasts. Fixed with a per-textarea "last height
  // already accounted for" (WeakMap) — a callback reporting that exact height again is an
  // echo, not a new resize, and is ignored outright.
  // (2) `ta.clientHeight` undercounts a textarea's own border-box height by its scrollbar-track
  // allowance (~10-12px in Chrome) — using it as the value both saved AND reapplied meant every
  // observer firing re-saved and re-set a slightly SMALLER height, so the box quietly shrank a
  // little on every cycle. Fixed by reading `offsetHeight` (== the border-box CSS height).
  // (3) (node 255de83) the ResizeObserver trusted ANY size change as a deliberate user resize —
  // including layout-driven ones (a fractional/DPI-rounded pass, a re-render's first paint
  // before layout settles) — not just an actual drag on the native resize handle. Every stray
  // tick got adopted as the new height and pushed onto every clip's textarea, so it could only
  // ratchet upward, never shrink back. Fixed by gating the observer behind an actual
  // mousedown-drag on one of the watched textareas (promptTAResizing); a layout-driven change
  // is still measured but ignored unless mid-drag. Also clamps to 80-600px so a bad reading
  // can't run away even if this guard is ever bypassed, applied retroactively on load.
  let allPromptTAs: HTMLTextAreaElement[] = [];
  let promptTAObservers: ResizeObserver[] = [];
  const promptTALastH = new WeakMap<HTMLTextAreaElement, number>();
  const PROMPT_TA_DEFAULT_H = 180; // 1.5x the original 120px default, per user request
  const PROMPT_TA_MIN_H = 80;
  const PROMPT_TA_MAX_H = 600;
  const clampPromptTAH = (h: number) => Math.min(PROMPT_TA_MAX_H, Math.max(PROMPT_TA_MIN_H, h));
  let promptTAResizing = false;
  document.addEventListener("mousedown", (e) => {
    if (e.target && allPromptTAs.includes(e.target as HTMLTextAreaElement)) promptTAResizing = true;
  }, true);
  document.addEventListener("mouseup", () => { promptTAResizing = false; }, true);

  function watchPromptTA(ta: HTMLTextAreaElement) {
    const ro = new ResizeObserver(() => {
      if (!promptTAResizing) return;
      const h = clampPromptTAH(ta.offsetHeight);
      if (!h || promptTALastH.get(ta) === h) return;
      promptTALastH.set(ta, h);
      try { localStorage.setItem(PROMPT_TA_H_KEY, String(h)); } catch {}
      allPromptTAs.forEach((t) => {
        if (t !== ta && parseInt(t.style.height || "0", 10) !== h) {
          promptTALastH.set(t, h);
          t.style.height = `${h}px`;
        }
      });
    });
    ro.observe(ta);
    promptTAObservers.push(ro);
  }
  // ↺ Reset — puts every clip's textarea back to the shared default height.
  function resetPromptTAHeights() {
    try { localStorage.setItem(PROMPT_TA_H_KEY, String(PROMPT_TA_DEFAULT_H)); } catch {}
    allPromptTAs.forEach((t) => { promptTALastH.set(t, PROMPT_TA_DEFAULT_H); t.style.height = `${PROMPT_TA_DEFAULT_H}px`; });
  }

  function renderPrompts() {
    const isLtx = state.generationMode === "ltxupscale";
    const isFaceRefine = state.generationMode === "facerefine";
    const isPostprocess = state.generationMode === "postprocess";
    const isImageGen = state.generationMode === "imagegen";
    // The bottom prompt area is per-mode: the H3 shot list, or (LTX Upscale / Face Refine / Image Generator) one plain
    // prompt box down here. Common / Split / Add / Auto Prompt are H3-only. Postprocess needs no prompt at all — every
    // control lives in the left panel's accordion, so this area just says so instead of showing an empty box.
    // (same per-mode visibility as the node's renderPrompts)
    const hideShotControls = isLtx || isFaceRefine || isPostprocess || isImageGen;
    commonBtn.style.display = hideShotControls ? "none" : "";
    autoPromptLbl.style.display = hideShotControls ? "none" : "flex";
    splitBtn.style.display = hideShotControls ? "none" : "";
    mergeBtn.style.display = hideShotControls ? "none" : "";
    addBtn.style.display = hideShotControls ? "none" : "";
    resetTAHBtn.style.display = hideShotControls ? "none" : "";
    // Picture/Subject/Shot tag-inserters and Refine/Prompt Write/Prompt Edit all act on the H3 shot list's per-clip
    // textareas — none of that exists in Image Generator's single plain prompt box, and Postprocess has no prompt at all,
    // so they are hidden in those two (Face Refine / LTX Upscale keep them, as in the node).
    tagBtnRow.style.display = isImageGen || isPostprocess ? "none" : "";
    const isImgPrompt = isImageGen && state.imageGenMode !== "charsheet";
    refineBtn.style.display = (isImageGen && !isImgPrompt) || isPostprocess ? "none" : "";
    autoEnhLbl.style.display = isImgPrompt ? "flex" : "none";
    writeBtn.style.display = isImageGen || isPostprocess ? "none" : "";
    const isCharSheetHdr = isImageGen && state.imageGenMode === "charsheet";
    // editBtn is repurposed as t2i/ref2i's own "🔍 Prompt Edit" (see its click handler's imagegen branch) — only truly
    // hidden for Character Sheet, which uses sysPromptSaveBtn/ResetBtn in this same slot instead.
    editBtn.style.display = isCharSheetHdr || isPostprocess ? "none" : "";
    tplBtn.style.display = isImageGen && !isCharSheetHdr ? "" : "none";
    for (const b of [imgButtons.enhance, imgButtons.save, imgButtons.history]) b.style.display = isImgPrompt ? "" : "none";
    // T2I / R2I has six header controls: let them wrap on narrower windows (web only)
    promptHdr.style.height = isImgPrompt ? "auto" : "";
    promptRight.style.flexWrap = isImgPrompt ? "wrap" : "";
    promptRight.style.justifyContent = isImgPrompt ? "flex-end" : "";
    promptRight.style.minWidth = isImgPrompt ? "0" : "";
    promptRight.style.flex = isImgPrompt ? "1" : "";
    cameraCtl?.refresh();
    sysPromptSaveBtn.style.display = isCharSheetHdr ? "" : "none";
    sysPromptResetBtn.style.display = isCharSheetHdr ? "" : "none";
    promptTitle.textContent = isLtx ? "UPSCALE PROMPT" : isFaceRefine ? "FACE REFINE PROMPT"
      : isPostprocess ? "POSTPROCESS" : isImageGen ? "IMAGE PROMPT" : "PROMPTS";
    promptList.style.gap = hideShotControls ? "6px" : "4px";
    if (isLtx) { renderLtxPrompt(); return; }
    if (isFaceRefine) { renderFaceRefinePrompt(); return; }
    if (isPostprocess) {
      promptTAObservers.forEach((o) => o.disconnect());
      promptTAObservers = [];
      allPromptTAs = [];
      promptList.innerHTML = "";
      promptList.appendChild(el("div", {
        text: "No prompt needed — pick a source clip and the effects to chain in the left panel, then hit Preview.",
        style: { fontSize: "12px", color: C.muted, lineHeight: "1.6", padding: "8px 2px" },
      }));
      return;
    }
    if (isImageGen) { renderImageGenPrompt(); return; }
    // Each re-render rebuilds every clip's textarea from scratch, so the previous render's
    // ResizeObservers must be torn down first or they'd keep firing on detached nodes.
    promptTAObservers.forEach((o) => o.disconnect());
    promptTAObservers = [];
    allPromptTAs = [];
    promptList.innerHTML = "";
    const plan = currentPlan();
    const onCount = state.prompts.filter((p) => promptEnabled(p)).length;
    promptCount.textContent = `(${plan.promptCount} prompt${plan.promptCount > 1 ? "s" : ""} · ${onCount} on → ${plan.count} clip${plan.count > 1 ? "s" : ""} · ${plan.actualSeconds.toFixed(2)}s)`;

    state.prompts.forEach((p, i) => {
      const on = promptEnabled(p);
      const line = el("div", { class: "flex gap-2 items-start", style: { opacity: on ? "1" : "0.5" } });
      const sideCol = el("div", { class: "flex flex-col gap-1 items-center pt-1 w-7 shrink-0" });
      sideCol.appendChild(el("div", { text: `C${i + 1}`, style: { fontSize: "9px", fontWeight: "700", color: BRAND } }));
      const cb = el("input", { type: "checkbox" });
      cb.checked = on;
      cb.className = "cursor-pointer";
      cb.addEventListener("change", () => {
        state.prompts[i].enabled = cb.checked;
        persist();
        refreshPlan();
      });
      sideCol.appendChild(cb);
      const jsonBtn = el("button", {
        type: "button", text: "⬇", title: "Download this clip as a job.json for the h3-headless agent",
        style: { cursor: "pointer", background: "transparent", color: C.muted, border: "none", fontSize: "11px", padding: "0" },
      });
      jsonBtn.addEventListener("click", () => downloadAgentJob(i));
      sideCol.appendChild(jsonBtn);

      const ta = el("textarea", {
        placeholder: i === 0 ? "Describe the shot…" : "(blank = reuse the previous prompt)",
        style: { flex: "1", minHeight: "90px", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px", fontSize: "12px", fontFamily: "inherit", outline: "none", resize: "vertical" },
      });
      ta.value = promptText(p);
      const savedTAH = parseInt(localStorage.getItem(PROMPT_TA_H_KEY) || "", 10);
      ta.style.height = `${clampPromptTAH(savedTAH > 0 ? savedTAH : PROMPT_TA_DEFAULT_H)}px`;
      ta.addEventListener("input", () => {
        state.prompts[i].text = ta.value;
        persist();
      });
      ta.dataset.clipIndex = String(i);
      attachAtComplete(ta, async () => (await libraryContextCached(libraryRefFor(clipAssets(state, i), state.generationMode)))?.items || []);
      ta.addEventListener("focus", () => { ta.style.borderColor = BRAND; lastFocusedPromptTA = ta; });
      ta.addEventListener("blur", () => (ta.style.borderColor = C.border));
      allPromptTAs.push(ta);
      watchPromptTA(ta);
      // KO / EN button: the English text is what the model gets, the Korean one is its view
      const bil = attachBilingual(ta, { target: () => state.prompts[i], key: "text", persist, protect: () => h3ProtectWords(state), onError: (m) => showPopup(m, true) });

      const del = el("button", { type: "button", text: "✕", title: "Remove", style: { flexShrink: "0", cursor: "pointer", background: "transparent", color: C.muted, border: "none", fontSize: "11px", padding: "6px 2px" } });
      del.addEventListener("click", () => {
        if (state.prompts.length <= 1) state.prompts = [{ text: "", firstFrame: "", enabled: true }];
        else state.prompts.splice(i, 1);
        persist();
        refreshPlan();
      });
      line.append(sideCol, bil.el, del);
      promptList.appendChild(line);
    });
  }

  addBtn.addEventListener("click", () => {
    state.prompts.push({ text: "", firstFrame: "", enabled: true });
    persist();
    refreshPlan();
  });
  splitBtn.addEventListener("click", async () => {
    // the split reads the English text: a Korean-only edit is translated first
    try { await ensureEnglishPrompts("video"); } catch (e: any) { showPopup(e.message, true); return; }
    const joined = state.prompts.map(promptText).filter((t) => t && t.trim()).join("\n\n");
    if (!joined.trim()) {
      showPopup("Nothing to split — write the brief in the first box.", true);
      return;
    }
    const { header, shots, footer } = parseBrief(joined);
    if (shots.length <= 1) {
      showPopup("Could not find clip boundaries ([Shot N], --- or blank lines).", true);
      return;
    }
    const parts = groupShots(shots, shots.length);
    // new English text: the old Korean view of the common pair is cleared (the KO / EN button writes it again)
    if (header) fieldSetBoth(state, "promptHeader", header, "");
    if (footer) fieldSetBoth(state, "promptFooter", footer, "");
    state.prompts = parts.map((t) => ({ text: t, firstFrame: "", enabled: true }));
    persist();
    refreshPlan();
    const carried = [header && "header", footer && "tail"].filter(Boolean).join(" + ");
    showPopup(`Split into ${parts.length} clips${carried ? ` — shared ${carried} kept on every clip` : ""}.`, false);
  });

  rightPanel.append(previewBox, statusWrap, promptWrap);

  // ── 좌측 패널 렌더 ────────────────────────────────────────────────
  let planLine: HTMLElement | null = null;
  let totalLine: HTMLElement | null = null;

  function refreshPlan() {
    const p = currentPlan();
    const { width, height } = resolveResolution(state.aspect, state.megapixels);
    if (totalLine) {
      // 원테이크(continuityMode==="onetake") + Auto-stitch가 둘 다 켜져 있고 클립이 2개 이상이면
      // 실제 저장되는 결과는 클립 단순 합("single")이 아니라 겹침 구간을 뺀 값("onetake")이라
      // 둘 다 보여준다 — 하나만 보여주면 실제 생성 시간과 안 맞아서 혼란스럽다.
      if (p.isOneTakeStitched && p.count > 1) {
        totalLine.innerHTML =
          `<span style="font-size:13px;color:${C.muted}">single: </span>` +
          `<span style="font-size:15px;font-weight:700;color:${C.muted}">${p.actualSeconds.toFixed(2)}s</span>` +
          `<span style="font-size:13px;color:${C.muted}"> / </span>` +
          `<span style="font-size:13px;color:${C.muted}">onetake: </span>` +
          `<span style="font-size:20px;font-weight:700;color:${BRAND}">${p.stitchedSeconds.toFixed(2)}s</span>` +
          `<span style="font-size:11px;color:${C.muted}"> total</span>`;
      } else {
        totalLine.innerHTML =
          `<span style="font-size:20px;font-weight:700;color:${BRAND}">${p.actualSeconds.toFixed(2)}s</span>` +
          `<span style="font-size:11px;color:${C.muted}"> total</span>`;
      }
    }
    if (planLine) {
      planLine.innerHTML =
        `<b>${p.count}</b> clip${p.count > 1 ? "s" : ""} from <b>${p.promptCount}</b> prompt${p.promptCount > 1 ? "s" : ""}` +
        ` · est. <b>${formatDuration(p.estimateMinutes)}</b>` +
        `<br><span style="color:${C.muted}">${width}×${height} · ${p.clipSec.toFixed(2)}s/clip · ${state.clipFrames} frames</span>`;
    }
    const setSummary = (key: string, text: string) => {
      const sumEl = leftPanel.querySelector(`[data-summary-for="${key}"]`);
      if (sumEl) { sumEl.textContent = `  —  ${text}`; (sumEl as HTMLElement).title = text; }
    };
    setSummary("canvas", `${state.aspect} · ${state.megapixels ?? 1.0} MP`);
    setSummary("cliplen", `${p.clipSec.toFixed(2)}s × ${p.count} · ${(p.isOneTakeStitched && p.count > 1 ? p.stitchedSeconds : p.actualSeconds).toFixed(2)}s total`);
    renderPrompts();
  }

  function loadAudioFiles() {
    getMediaFiles()
      .then((d) => { ctx.audioFiles = d.audios || []; renderLeft(); })
      .catch(() => { ctx.audioFiles = []; });
  }

  function audioFilePicker() {
    const files = ctx.audioFiles || [];
    const opts = ["", ...files].map((f) => ({ value: f, label: f || (ctx.audioFiles ? "— pick a file —" : "loading…") }));
    const sel = select(opts, state.lockAudioFile || "", (v) => { state.lockAudioFile = v; persist(); renderLeft(); });
    const up = el("button", { type: "button", text: "⬆ upload", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "10px", padding: "4px 8px", borderRadius: "5px", background: C.bg3, color: C.text, border: `1px solid ${C.border}` } });
    const inp = el("input", { type: "file", accept: "audio/*", style: { display: "none" } }) as HTMLInputElement;
    up.addEventListener("click", () => inp.click());
    inp.addEventListener("change", async () => {
      const f = inp.files?.[0];
      inp.value = "";
      if (!f) return;
      up.textContent = "…";
      try {
        state.lockAudioFile = await uploadMedia(f);
        ctx.audioFiles = undefined;
        persist();
        loadAudioFiles();
        renderLeft();
      } catch (e: any) {
        showPopup(e.message, true);
        up.textContent = "⬆ upload";
      }
    });
    const mm = el("button", { type: "button", text: "🎵 playlist", title: "Pick from the MusicMaker playlist", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "10px", padding: "4px 8px", borderRadius: "5px", background: C.bg3, color: C.text, border: `1px solid ${C.border}` } });
    mm.addEventListener("click", () => openAudioGalleryPicker((name) => {
      state.lockAudioFile = name;
      ctx.audioFiles = undefined;
      persist();
      loadAudioFiles();
      renderLeft();
    }));
    return col([row([col([sel]), col([up, mm, inp])]), state.lockAudioFile ? audioPreviewPlayer(state.lockAudioFile) : null]);
  }

  function audioPreviewPlayer(filename: string) {
    const audio = el("audio", { preload: "metadata", src: viewUrl(filename), style: { display: "none" } }) as HTMLAudioElement;
    const playBtn = el("button", {
      type: "button",
      text: "▶",
      style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", width: "26px", height: "26px", borderRadius: "5px", background: C.bg3, color: C.text, border: `1px solid ${C.border}`, flexShrink: "0" },
    });
    const timeLbl = el("span", { text: "0:00 / 0:00", style: { fontSize: "10px", color: C.muted, minWidth: "72px", textAlign: "center", flexShrink: "0" } });
    const seek = el("input", { type: "range", min: "0", max: "1000", value: "0", style: { flex: "1", accentColor: BRAND, minWidth: "0" } }) as HTMLInputElement;
    let seeking = false;
    let loopOn = false;
    const loopBtn = el("button", {
      type: "button",
      text: "🔁",
      title: "Loop the trimmed range",
      style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", width: "26px", height: "26px", borderRadius: "5px", background: C.bg3, color: C.muted, border: `1px solid ${C.border}`, flexShrink: "0" },
    });
    loopBtn.addEventListener("click", () => {
      loopOn = !loopOn;
      loopBtn.style.background = loopOn ? BRAND : C.bg3;
      loopBtn.style.color = loopOn ? "#fff" : C.muted;
    });

    const fmt = (s: number) => {
      if (!isFinite(s) || s < 0) return "0:00";
      const m = Math.floor(s / 60);
      const ss = Math.floor(s % 60).toString().padStart(2, "0");
      return `${m}:${ss}`;
    };

    // 재생/탐색은 항상 트림된 구간([effStart, effEnd]) 안으로만 — 트림 밖 구간은
    // 어차피 오디오 락에 안 쓰이니 미리듣기도 거기에 맞춰야 실제 결과와 일치한다.
    const effStart = () => Math.max(0, state.audioLockTrimStart || 0);
    const effEnd = () => {
      const dur = audio.duration || 0;
      const e = state.audioLockTrimEnd || 0;
      return e > 0 ? Math.min(e, dur || e) : dur;
    };

    playBtn.addEventListener("click", () => {
      if (audio.paused) {
        const s = effStart(), e = effEnd();
        if (audio.currentTime < s || (e > s && audio.currentTime >= e)) audio.currentTime = s;
        audio.play().catch(() => {});
      } else {
        audio.pause();
      }
    });
    audio.addEventListener("play", () => { playBtn.textContent = "⏸"; });
    audio.addEventListener("pause", () => { playBtn.textContent = "▶"; });
    audio.addEventListener("ended", () => { playBtn.textContent = "▶"; });
    audio.addEventListener("timeupdate", () => {
      if (seeking) return;
      const s = effStart(), e = effEnd();
      if (e > s && audio.currentTime >= e) {
        if (loopOn) { audio.currentTime = s; audio.play().catch(() => {}); }
        else { audio.pause(); audio.currentTime = e; }
      }
      const span = Math.max(0.001, e - s);
      const pos = Math.min(1, Math.max(0, (audio.currentTime - s) / span));
      seek.value = String(pos * 1000);
      timeLbl.textContent = `${fmt(Math.max(0, audio.currentTime - s))} / ${fmt(span)}`;
    });
    audio.addEventListener("loadedmetadata", () => {
      audio.currentTime = effStart();
      timeLbl.textContent = `0:00 / ${fmt(effEnd() - effStart())}`;
      updateTrimHint();
    });
    seek.addEventListener("input", () => {
      seeking = true;
      const s = effStart(), e = effEnd();
      const span = Math.max(0.001, e - s);
      audio.currentTime = s + (parseFloat(seek.value) / 1000) * span;
      timeLbl.textContent = `${fmt(audio.currentTime - s)} / ${fmt(span)}`;
    });
    seek.addEventListener("change", () => { seeking = false; });

    const trimHint = el("div", { text: "", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } });
    function updateTrimHint() {
      const dur = audio.duration || 0;
      const s = effStart();
      const e = effEnd();
      const len = Math.max(0, e - s);
      trimHint.textContent = dur ? `In use: ${fmt(s)} – ${fmt(e)} (${len.toFixed(1)}s available) — preview plays this range only` : "";
      // 트림 범위가 바뀌어서 현재 재생 위치가 밖으로 밀려났으면 안으로 당겨온다.
      if (audio.currentTime < s || (e > s && audio.currentTime > e)) audio.currentTime = s;
      // 재생 중이 아니어도(timeupdate가 안 도는 상태) 시간 표시/탐색바는 입력값 바뀔 때마다 바로 갱신.
      const span = Math.max(0.001, e - s);
      const pos = Math.min(1, Math.max(0, (audio.currentTime - s) / span));
      seek.value = String(pos * 1000);
      timeLbl.textContent = `${fmt(Math.max(0, audio.currentTime - s))} / ${fmt(span)}`;
    }
    const startField = numberField(state.audioLockTrimStart || 0, (v) => { state.audioLockTrimStart = Math.max(0, v); persist(); updateTrimHint(); }, 0.1);
    const endField = numberField(state.audioLockTrimEnd || 0, (v) => { state.audioLockTrimEnd = Math.max(0, v); persist(); updateTrimHint(); }, 0.1);
    const setBtnStyle = { cursor: "pointer", fontFamily: "inherit", fontSize: "10px", padding: "4px 6px", borderRadius: "5px", background: C.bg3, color: C.text, border: `1px solid ${C.border}`, flexShrink: "0" };
    const setStartBtn = el("button", { type: "button", text: "from playhead", style: setBtnStyle });
    const setEndBtn = el("button", { type: "button", text: "from playhead", style: setBtnStyle });
    const setEndFullBtn = el("button", { type: "button", text: "full length", style: setBtnStyle });
    setStartBtn.addEventListener("click", () => {
      state.audioLockTrimStart = Math.round((audio.currentTime || 0) * 100) / 100;
      startField.value = String(state.audioLockTrimStart);
      persist();
      updateTrimHint();
    });
    setEndBtn.addEventListener("click", () => {
      state.audioLockTrimEnd = Math.round((audio.currentTime || 0) * 100) / 100;
      endField.value = String(state.audioLockTrimEnd);
      persist();
      updateTrimHint();
    });
    setEndFullBtn.addEventListener("click", () => {
      state.audioLockTrimEnd = Math.round((audio.duration || 0) * 100) / 100;
      endField.value = String(state.audioLockTrimEnd);
      persist();
      updateTrimHint();
    });
    updateTrimHint();

    const trimRow = row([
      col([label("Trim start (s)"), row([startField, setStartBtn])]),
      col([label("Trim end (s) — 0 = to end"), row([endField, setEndBtn, setEndFullBtn])]),
    ]);

    return col([row([playBtn, loopBtn, seek, timeLbl, audio], "6px"), trimRow, trimHint]);
  }

  function audioLockControls() {
    const lockAvailable = !!ctx.availability?.TJ_H3_AudioLock;
    const hasTrim = !!ctx.availability?.TrimAudioDuration;
    const kids: (Node | null)[] = [label("Audio Lock")];
    kids.push(
      ...(lockAvailable
        ? [checkboxRow("Lock audio (keep the source track)", !!state.audioLock, (v) => { state.audioLock = v; persist(); renderLeft(); })]
        : [el("div", { html: "⚠ <code>TJ_H3_AudioLock</code> not installed — audio lock unavailable. It ships with <b>TJ_NODE</b>.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } })])
    );
    if (lockAvailable && state.audioLock) {
      kids.push(col([label("Audio file"), audioFilePicker()]));
      if (!hasTrim) {
        kids.push(el("div", { html: "⚠ <code>TrimAudioDuration</code> missing — every clip would lock onto the start of the track. Install it, or keep this to a single clip.", style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" } }));
      }
      kids.push(
        row([
          col([
            label("Mode"),
            select(
              [
                { value: "lock", label: "Lock — source as-is" },
                { value: "remix", label: "Remix — partly kept" },
              ],
              state.audioLockMode || "lock",
              (v) => { state.audioLockMode = v; persist(); renderLeft(); }
            ),
          ]),
          ...(state.audioLockMode === "remix" ? [col([label("Strength"), numberField(state.audioLockStrength ?? 0.5, (v) => { state.audioLockStrength = Math.min(1, Math.max(0, v)); persist(); }, 0.05)])] : []),
        ])
      );
      kids.push(
        col([
          label("Fit"),
          select(
            [
              { value: "pad_silence", label: "Pad silence" },
              { value: "loop", label: "Loop" },
              { value: "stretch_none", label: "None (pad + warn)" },
            ],
            state.audioLockFit || "pad_silence",
            (v) => { state.audioLockFit = v; persist(); }
          ),
        ])
      );
      kids.push(el("div", { text: "The saved video uses the source audio directly — no codec round trip.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }));
    }
    return kids;
  }

  // ── Pipeline axis detail fields (SPEC_MINIMAX_H3_PIPELINE_AXES.md Part 3) ────────────────
  const n = (v: number, set: (v: number) => void, step = 0.05) => numberField(v, (x) => { set(x); persist(); }, step);

  // Bottom 'Steps' panel state + Turbo accordion summary, refreshed in place so typing a Turbo step
  // count never re-renders the panel (that would drop focus and jump the scroll to the top).
  let baseStepsRefs: { input: HTMLInputElement; hint: HTMLElement } | null = null;
  function syncTurboDependents() {
    const eff = turboEffective(state, ctx.availability);
    const turboActive = eff !== "none";
    if (baseStepsRefs) {
      baseStepsRefs.input.disabled = turboActive;
      baseStepsRefs.input.style.opacity = turboActive ? "0.4" : "";
      baseStepsRefs.hint.textContent = turboActive
        ? `Turbo is on — ${effectiveSteps(state, ctx.availability)} steps from the Turbo section are used instead.`
        : "Used as-is.";
    }
    const sumEl = leftPanel.querySelector('[data-summary-for="turbo"]');
    if (sumEl) sumEl.textContent = `  —  ${turboSummary()}`;
  }

  function turboSummary() {
    if (state.turboMode === "none") return "None";
    // Basic and larryvrh would both shorten to "Turbo LoRA", so Basic keeps its suffix.
    const full = (TURBO_MODES.find((t) => t.key === state.turboMode) || { label: "None" }).label;
    const label = /\(Basic\)/.test(full) ? String(full) : String(full || "").replace(/ \(.*\)/, "");
    return turboEffective(state, ctx.availability) === "none"
      ? `${label} · inactive`
      : `${label} · ${effectiveSteps(state, ctx.availability)} steps`;
  }
  // The "not installed" and "why the turbo is not running" lines under the Turbo select (node parity).
  function turboNotes(): (Node | null)[] {
    const node = (TURBO_MODES.find((t) => t.key === state.turboMode) as any)?.node;
    const availKnown = ctx.availability && Object.keys(ctx.availability).length;
    const reason = turboFallbackReason(state, ctx.availability);
    return [
      node && availKnown && !ctx.availability?.[node]
        ? el("div", { html: `⚠ <code>${node}</code> not installed — this option is skipped at run time.`, style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" } })
        : null,
      reason ? el("div", { text: `⚠ ${reason}`, style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" } }) : null,
    ];
  }
  function turboSettings() {
    const hiresOn = hiresActive(state);
    // The two MP fields only change this line, so they must not rebuild the panel
    // (a rebuild put the column back at the top while you were typing).
    const hiresText = () => {
      const hs = hiresSizes(mpState());
      const mp = hiresMp(mpState());
      const rawFinal = mpState().hiresUpscaler === "tiled" ? (state.hiresTiledFinalMp ?? 2.0) : (state.hiresFinalMp ?? 1.6);
      const raised = rawFinal < mp.start ? " · Final MP is below Start MP, so it is raised to Start MP" : "";
      return `${hs.start.width}×${hs.start.height} → ${hs.final.width}×${hs.final.height} (×${hs.scale})${raised}`;
    };
    const hiresLine = el("div", { text: hiresText(), style: { fontSize: "10px", color: C.muted } });
    // the 8 turbo steps are split in two: the LOW Sigma steps are typed in, the HIGH Sigma steps are 8 minus that
    const TILED_HIGH_TIP = "Tiled upscale samples tile by tile and takes a long time, so HIGH Sigma step 1 is recommended.";
    const highText = () => {
      const total = hiresTotalSteps(state);
      return `Turbo step ${total} = LOW + HIGH. The latent upscale runs after the LOW Sigma steps, then the HIGH Sigma steps run at Final MP.`
        + (mpState().hiresUpscaler === "tiled" ? " Tiled is slow, so HIGH Sigma step 1 is recommended." : " LOW 7 / HIGH 1 is recommended for 8 steps.");
    };
    const highLine = el("div", { text: highText(), style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } });
    let lowField: HTMLInputElement | null = null, highField: HTMLInputElement | null = null;
    // LOW + HIGH = Turbo step: typing one fills the other; a new Turbo step keeps HIGH in range (updated in place, no re-render)
    const syncSplit = () => {
      if (lowField) lowField.value = String(hiresSplitStep(state));
      if (highField) highField.value = String(hiresHighSteps(state));
      highLine.textContent = highText();
    };
    // Split Sigma: shown for Turbo None and Turbo LoRA (Basic); node hiresRows().
    const hiresRows = () => [
      // the explanation is a tooltip on a "?" next to the checkbox, not a text block under it
      el("div", { style: { display: "flex", alignItems: "center" } }, [
        checkboxRow("Split Sigma", !!state.hiresFinish, (v) => {
          state.hiresFinish = v;
          persist(); renderLeft(); refreshPlan();
        }),
        helpDot("Needs a turbo model: the Turbo LoRA above (4 / 6 / 8 steps), or Turbo None with an 8-step checkpoint. The whole schedule is the Turbo step; LOW Sigma steps run small, the HIGH Sigma steps run after the latent upscale (LOW + HIGH = Turbo step)."),
      ]),
      ...(hiresOn ? [
        (() => {
          // slot-style switch: left = the generation model, right = the fixed model from Settings
          const fixed = !!state.hiresLastFixed;
          const slot = (text: string, on: boolean) => el("div", { text, style: {
            flex: "1", textAlign: "center", padding: "4px 6px", fontSize: "11px", cursor: "pointer",
            background: on ? "#7c3aed" : "transparent", color: on ? "#fff" : C.muted, fontWeight: on ? "700" : "400",
          }, onclick: () => { state.hiresLastFixed = !fixed; persist(); renderLeft(); } });
          const name = (state.hiresLastModel || "").split(/[\\/]/).pop();
          return col([label("Last step model"),
            el("div", { style: { display: "flex", border: `1px solid ${C.border}`, borderRadius: "6px", overflow: "hidden" } },
              [slot("Same as generation", !fixed), slot("Fixed model", fixed)]),
            ...(fixed ? [el("div", { text: name || "⚠ none set — Settings → Models → Split Sigma last step",
              style: { fontSize: "10px", color: name ? C.muted : C.warn, wordBreak: "break-all" } })] : []),
          ]);
        })(),
        (() => {
          // capsule switch: A = H3 Latent Up Scaler (default), B = H3 Latent Upscale Tiled (TJ)
          const tiled = mpState().hiresUpscaler === "tiled";
          const off = (node: HTMLElement) => { if (rhGen()) { node.title = RH_NO; node.style.opacity = "0.35"; node.style.pointerEvents = "none"; } return node; };
          const half = (text: string, on: boolean, tip: string, v: "h3" | "tiled") => el("div", { text, title: tip, style: {
            flex: "1", textAlign: "center", padding: "4px 6px", fontSize: "11px", cursor: "pointer",
            background: on ? "#7c3aed" : "transparent", color: on ? "#fff" : C.muted, fontWeight: on ? "700" : "400",
          }, onclick: () => { state.hiresUpscaler = v; persist(); renderLeft(); }, "data-need": v === "tiled" ? "TJLatentUpscaleTiledMP" : "MinimaxH3LatentUpscaler3D" });
          const availKnown = ctx.availability && Object.keys(ctx.availability).length;
          return col([label("Upscaler"),
            el("div", { style: { display: "flex", border: `1px solid ${C.border}`, borderRadius: "6px", overflow: "hidden" } },
              [half("H3 Latent Upscaler", !tiled, "A : 기존 방식 : H3 Latent Up Scaler", "h3"),
               off(half("H3 Latent Upscale Tiled (TJ)", tiled, "B : 신규 추가 : H3 Latent Upscale Tiled (TJ)", "tiled"))]),
            ...(tiled ? [
              ...(availKnown && !ctx.availability?.TJLatentUpscaleTiledMP
                ? [el("div", { html: "⚠ <code>TJLatentUpscaleTiledMP</code> not installed — this option is skipped at run time.", style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" } })] : []),
              el("div", { text: "The Tiled node runs the upscale and the last step in one node (Sol-Attn is not used). Final MP must be 1.0 – 8.5.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
            ] : [(() => {
              // H3 Latent Up Scaler model family: 3D (default) or 2D (minimax_h3_latent_upscaler_2d_conv_v1_bf16)
              const d2 = state.hiresUpscaleDim === "2d";
              const dim = (text: string, on: boolean, v: "3d" | "2d") => el("div", { text, style: {
                flex: "1", textAlign: "center", padding: "3px 6px", fontSize: "11px", cursor: "pointer",
                background: on ? "#7612DA" : "transparent", color: on ? "#fff" : C.muted, fontWeight: on ? "700" : "400",
              }, onclick: () => { state.hiresUpscaleDim = v; persist(); renderLeft(); }, "data-need": v === "2d" ? "MinimaxH3LatentUpscalerNode2D" : "MinimaxH3LatentUpscaler3D" });
              const needName = d2 ? "MinimaxH3LatentUpscalerNode2D" : "MinimaxH3LatentUpscaler3D";
              return col([el("div", { style: { display: "flex", border: `1px solid ${C.border}`, borderRadius: "6px", overflow: "hidden" } },
                [dim("3D", !d2, "3d"), dim("2D", d2, "2d")]),
                ...(availKnown && !ctx.availability?.[needName]
                  ? [el("div", { html: `⚠ <code>${needName}</code> not installed — this option is skipped at run time.`, style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" } })] : []),
                ...(d2 ? [el("div", { text: "2D model: minimax_h3_latent_upscaler_2d_conv_v1_bf16.safetensors in models/latent_upscale_models.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } })] : [])]);
            })()]),
          ]);
        })(),
        (() => {
          lowField = numberField(hiresSplitStep(state), (v) => {
            const total = hiresTotalSteps(state);
            state.hiresHighSteps = total - Math.min(total - 1, Math.max(1, Math.round(v)));
            persist(); syncSplit(); refreshPlan();
          }, 1);
          highField = numberField(hiresHighSteps(state), (v) => {
            state.hiresHighSteps = Math.min(hiresTotalSteps(state) - 1, Math.max(1, Math.round(v)));
            persist(); syncSplit(); refreshPlan();
          }, 1);
          return row([
            col([label("LOW Sigma step"), lowField]),
            col([mpState().hiresUpscaler === "tiled" ? labelHelp("HIGH Sigma step", TILED_HIGH_TIP) : label("HIGH Sigma step"), highField]),
          ]);
        })(),
        highLine,
        checkboxRow("Bypass H3 Memory Optimization on the last step", !!state.hiresNoOpt, (v) => {
          state.hiresNoOpt = v; persist(); renderLeft();
        }, { title: "Skip only the H3 Memory Optimization node on the last (large) step. Sol-Attn stays on. Use it if the last step fails with a shape error." }),
        row([
          col([label("Start MP"), numberField(hiresMp(mpState()).start, (v) => { (state as any)[mpState().hiresUpscaler === "tiled" ? "hiresTiledStartMp" : "hiresStartMp"] = Math.max(0.1, v); persist(); hiresLine.textContent = hiresText(); refreshPlan(); }, 0.1)]),
          col([label("Final MP"), numberField(hiresMp(mpState()).final, (v) => { (state as any)[mpState().hiresUpscaler === "tiled" ? "hiresTiledFinalMp" : "hiresFinalMp"] = Math.max(0.1, v); persist(); hiresLine.textContent = hiresText(); refreshPlan(); }, 0.1)]),
        ]),
        col([label("Activation chunk rows"), numberField(state.hiresChunkRows ?? 2048, (v) => { state.hiresChunkRows = Math.max(256, Math.round(v)); persist(); }, 256)]),
        hiresLine,
      ] : []),
    ];
    if (state.turboMode === "anyflow2") {
      const isRef = state.generationMode === "reference";
      if (!availableLoras.length) getModels().then((d) => { availableLoras = d.loras || []; renderLeft(); }).catch(() => {});
      // only the original .pt files (the AnyFlow2 loader reads those); safetensors conversions are for tela
      const ptOpts = ["none", ...availableLoras.filter((x) => /\.pt$/i.test(x))];
      const afHelp = "NVIDIA AnyFlow2: a 4-step distilled turbo LoRA. It needs its own loader and sigma node "
        + "(custom_nodes/AnyFlow2), not a plain LoRA load. Pair the T2VA file with Text / First-Last and the "
        + "Ref2VA file with Reference. Sampler is euler, CFG 1, shift 12/3.";
      return [
        col([labelHelp(`AnyFlow2 LoRA (Text / First-Last)${isRef ? "" : " ●"}`, afHelp),
          loraSelect(ptOpts, state.anyflowFile || "none", (v) => { state.anyflowFile = v; rememberImgConfig({ anyflow_file: v }); renderLeft(); }).el]),
        col([label(`AnyFlow2 LoRA (Reference)${isRef ? " ●" : ""}`),
          loraSelect(ptOpts, state.anyflowFileReference || "none", (v) => { state.anyflowFileReference = v; rememberImgConfig({ anyflow_file_reference: v }); renderLeft(); }).el]),
        row([
          col([label("steps"), numberField(Number(state.anyflowSteps) || 4, (v) => { state.anyflowSteps = Math.max(1, Math.round(v)); rememberImgConfig({ anyflow_steps: state.anyflowSteps }); syncTurboDependents(); if (hiresOn) { syncSplit(); refreshPlan(); } }, 1)]),
          col([label("lora strength"), numberField(state.anyflowStrength ?? 1.0, (v) => { state.anyflowStrength = v; rememberImgConfig({ anyflow_strength: v }); }, 0.05)]),
        ]),
        ...hiresRows(),
      ];
    }
    if (state.turboMode === "larryvrh") {
      const isRef = state.generationMode === "reference";
      if (!availableLoras.length) getModels().then((d) => { availableLoras = d.loras || []; renderLeft(); }).catch(() => {});
      const lopts = ["none", ...availableLoras.filter((x) => x !== "none")];
      return [
        col([label(`Turbo LoRA (Text / First-Last)${isRef ? "" : " ●"}`),
          loraSelect(lopts, state.turboLora || "none", (v) => { state.turboLora = v; rememberImgConfig({ turbo_lora: v }); renderLeft(); }).el]),
        col([label(`Turbo LoRA (Reference)${isRef ? " ●" : ""}`),
          loraSelect(lopts, state.turboLoraReference || "none", (v) => { state.turboLoraReference = v; rememberImgConfig({ turbo_lora_reference: v }); renderLeft(); }).el]),
        el("div", { text: isRef
            ? "● Reference mode uses the Reference slot; it falls back to the first one when that is unset."
            : "● This mode uses the first slot.",
          style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
        row([
          col([label("strength"), numberField(state.turboLoraStrength ?? 1.0, (v) => { state.turboLoraStrength = v; rememberImgConfig({ turbo_lora_strength: v }); }, 0.05)]),
          col([label("turbo steps"), numberField(state.turboSteps ?? 4, (v) => { state.turboSteps = Math.max(1, Math.round(v)); persist(); syncTurboDependents(); }, 1)]),
        ]),
        checkboxRow("Low VRAM turbo load", !!state.turboLoraLowVram, (v) => { state.turboLoraLowVram = v; rememberImgConfig({ turbo_lora_low_vram: v }); }),
        el("div", { text: "Runs a 4-step schedule, so sparse attention and the step caches are unavailable — their error has nowhere to average out.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
      ];
    }
    if (state.turboMode === "lightx2v") {
      if (!availableLoras.length) getModels().then((d) => { availableLoras = d.loras || []; renderLeft(); }).catch(() => {});
      const lopts = ["none", ...availableLoras.filter((x) => x !== "none")];
      return [
        col([label("SLA turbo LoRA"), loraSelect(lopts, state.slaTurboLora || "none",
          (v) => { state.slaTurboLora = v; rememberImgConfig({ sla_turbo_lora: v }); renderLeft(); }).el]),
        row([
          col([label("strength"), numberField(state.slaTurboStrength ?? 1.0, (v) => { state.slaTurboStrength = v; rememberImgConfig({ sla_turbo_strength: v }); }, 0.05)]),
          col([label("steps"), numberField(state.slaTurboSteps ?? 6, (v) => { state.slaTurboSteps = Math.max(1, Math.round(v)); persist(); syncTurboDependents(); }, 1)]),
        ]),
        el("div", {
          text: "An ordinary LoRA distilled against the SLA kernel — it gives no speedup on its own, so H3 SLA Attention is selected and locked below. 6 steps is what its authors recommend.",
          style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" },
        }),
      ];
    }
    if (state.turboMode === "pdd") {
      const pddHelp = "Loads any turbo LoRA as a plain model-only LoRA (core-native since ComfyUI v0.35.0 — no separate pack). Set steps to what the LoRA was distilled for.\n\nPDD Acc (alibaba-pai) works here too: the release is per-variant, so pair Ref2VA with the reference UNET and FL2VA with the first-last one — a mismatched pair does not error, it just renders badly. Use the ComfyUI-converted file (…_comfy.safetensors); the raw alibaba-pai one applies 0 patches. 8 and 4 steps are its official counts. Strength was trained at 1.0.";
      // The two LoRA slots live here too (node parity) and stay in sync with ⚙ Settings → Models:
      // both write the same state.pddFile / pddFileReference and the server config. Core-native PDD
      // loads the file as a plain LoRA, so the options are the regular loras list.
      const isRef = state.generationMode === "reference";
      if (!availableLoras.length) getModels().then((d) => { availableLoras = d.loras || []; renderLeft(); }).catch(() => {});
      const pddOpts = ["none", ...availableLoras.filter((x) => x !== "none")];
      return [
        col([labelHelp(`Turbo LoRA (First-Last / Text)${isRef ? "" : " ●"}`, pddHelp),
          loraSelect(pddOpts, state.pddFile || "none", (v) => { state.pddFile = v; rememberImgConfig({ pdd_file: v }); renderLeft(); }).el]),
        col([label(`Turbo LoRA (Reference)${isRef ? " ●" : ""}`),
          loraSelect(pddOpts, state.pddFileReference || "none", (v) => { state.pddFileReference = v; rememberImgConfig({ pdd_file_reference: v }); renderLeft(); }).el]),
        row([
          col([label("steps"), (() => {
            return numberField(Number(state.pddNfe) || 8, (v) => { state.pddNfe = String(Math.max(1, Math.round(v))); persist(); syncTurboDependents(); if (hiresOn) { syncSplit(); refreshPlan(); } }, 1);
          })()]),
          col([label("lora strength"), n(state.pddLoraStrength ?? 1.0, (v) => (state.pddLoraStrength = v))]),
        ]),
        ...hiresRows(),
      ];
    }
    return [el("div", { text: "No Turbo — slowest, but the most faithful baseline.", style: { fontSize: "10px", color: C.muted } }), ...hiresRows()];
  }

  function attnSummary() {
    const backend = ATTN_BACKENDS.find((b) => b.key === state.attnBackend)?.label || "None";
    const fwd = ATTN_FORWARDS.find((f) => f.key === state.attnForward)?.label;
    let s = state.attnForward !== "none" && fwd ? `${backend} + ${fwd}` : backend;
    if (optNow() === "memory") s += " · MemOpt";
    else if (optNow() === "memory_sparse") s += " · MemOpt+Sparse";
    return s;
  }
  // H3-Optimizations (Zironic) — third control in the attention accordion.
  function h3OptimizerSettings(): (Node | null)[] {
    const rows: (Node | null)[] = [
      col([label("H3 optimizer (VRAM / sparse)"), select(
        H3_OPTIMIZERS.map((o) => {
          const reason = rhGen() && o.key === "memory_sparse" ? RH_NO : h3OptimizerBlockedReason(state, o.key);
          return { value: o.key, label: reason ? `${o.label} — ${reason}` : o.label, disabled: !!reason };
        }),
        optNow(),
        (v) => { state.h3Optimizer = v; persist(); renderLeft(); },
      )]),
    ];
    if (state.h3Optimizer === "none") return rows;
    const node = H3_OPTIMIZERS.find((o) => o.key === state.h3Optimizer)?.node;
    const installed = !ctx.availability || !Object.keys(ctx.availability).length || !!(node && ctx.availability[node]);
    const nt = h3OptimizerOverlapNote(state, state.h3Optimizer);
    if (nt) rows.push(el("div", { text: `ⓘ ${nt}`, style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }));
    if (state.h3Optimizer === "memory" || state.h3Optimizer === "memory_sparse") {
      rows.push(
        row([
          col([label("precision"), select(["Auto", "BF16", "Preserve native", "Force quant"].map((x) => ({ value: x, label: x })), state.h3MemPrecision || "Auto", (v) => { state.h3MemPrecision = v; persist(); })]),
          col([label("qkv streaming"), select(["Auto", "Off", "Forced"].map((x) => ({ value: x, label: x })), state.h3MemQkvStreaming || "Auto", (v) => { state.h3MemQkvStreaming = v; persist(); })]),
        ]),
        checkboxRow("Lower VRAM (slower attention V handling)", !!state.h3MemLowVram, (v) => { state.h3MemLowVram = v; persist(); }, { title: "Two-pass attention V handling — trims peak memory further at a speed cost." }),
        el("div", {
          text: installed
            ? "Wraps the selected dense backend (Sage / Comfy Kitchen / stock) with chunked QKV/MLP/FinalLayer — the backend still runs. This is how to get a memory-efficient CK."
            : "⚠ H3-Optimizations pack not installed — run install_comfyui_dependencies.bat.",
          style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" },
        }),
      );
    }
    if (optNow() === "memory_sparse" && !h3OptimizerBlockedReason(state, "memory_sparse")) {
      rows.push(
        col([label("video attention budget"), n(state.h3SparseBudget ?? 0.15, (v) => (state.h3SparseBudget = Math.min(1, Math.max(0.01, v))), 0.05)]),
        checkboxRow("Denser early/late steps (≥ 50% for first & last 20%)", state.h3SparseDenserEdges !== false, (v) => { state.h3SparseDenserEdges = v; persist(); }),
        el("div", { text: "Sparse attention changes the result — no budget is lossless for every prompt. 0.15 is the pack default; raise it if motion or prompt adherence degrades. H3 is most sensitive in the early steps.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
      );
    }
    return rows;
  }
  function attnBackendSettings() {
    switch (state.attnBackend) {
      case "sage":
        return [col([label("mode"), select(["auto", "disabled", "sageattn3", "sageattn3_per_block_mean", "sageattn_qk_int8_pv_fp16_cuda", "sageattn_qk_int8_pv_fp8_cuda"].map((s) => ({ value: s, label: s })), state.sageAttnMode || "auto", (v) => { state.sageAttnMode = v; persist(); })])];
      case "ck":
        return [col([label("attention"), select([{ value: "comfy_kitchen", label: "comfy kitchen attention" }, { value: "pytorch", label: "pytorch attention" }], state.ckAttentionBackend || "comfy_kitchen", (v) => { state.ckAttentionBackend = v; persist(); })])];
      case "solattn_kijai":
        return [
          row([
            col([label("tau"), n(state.solTau ?? 1.3, (v) => (state.solTau = v))]),
            col([label("min tokens"), n(state.solMinTokens ?? 4096, (v) => (state.solMinTokens = Math.round(v)), 512)]),
          ]),
          row([
            col([label("start %"), n(state.solStart ?? 0.2, (v) => (state.solStart = v))]),
            col([label("end %"), n(state.solEnd ?? 0.9, (v) => (state.solEnd = v))]),
          ]),
        ];
      case "sla":
        return [
          row([
            col([label("sparsity ratio"), n(state.slaSparsity ?? 0.9, (v) => (state.slaSparsity = v))]),
            col([label("block size"), select(["64", "128"].map((s) => ({ value: s, label: s })), state.slaBlockSize || "64", (v) => { state.slaBlockSize = v; persist(); })]),
          ]),
          row([
            col([label("min seq len"), n(state.slaMinSeqLen ?? 8192, (v) => (state.slaMinSeqLen = Math.round(v)), 1024)]),
            col([label("dense last steps"), n(state.slaDenseLastSteps ?? 0, (v) => (state.slaDenseLastSteps = Math.round(v)), 1)]),
          ]),
          checkboxRow("Protect audio (always attend text/cond/audio prefix)", state.slaProtectAudio !== false, (v) => { state.slaProtectAudio = v; persist(); }),
          checkboxRow("Enabled (node's own bypass — off runs dense attention without removing the node)", state.slaRunEnabled !== false, (v) => { state.slaRunEnabled = v; persist(); }),
        ];
      default:
        return [];
    }
  }
  function attnForwardSettings() {
    if (state.attnForward === "solattn_saganaki") {
      return [
        row([
          col([label("tau start"), n(state.solSchedTauStart ?? 1.3, (v) => (state.solSchedTauStart = v))]),
          col([label("tau end"), n(state.solSchedTauEnd ?? 0.8, (v) => (state.solSchedTauEnd = v))]),
        ]),
        el("div", { text: "Set tau start = tau end for the old fixed-tau behavior (this pack's MemoryEfficient variant) — this node is a strict superset.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
        row([
          col([label("curve"), select(["linear", "cosine", "sqrt", "smoothstep"].map((c) => ({ value: c, label: c })), state.solSchedCurve || "linear", (v) => { state.solSchedCurve = v; persist(); })]),
          col([label("min tokens"), n(state.solSchedMinTokens ?? 4096, (v) => (state.solSchedMinTokens = Math.round(v)), 512)]),
        ]),
        row([
          col([label("thresh type"), select(["diag", "exact"].map((t) => ({ value: t, label: t })), state.solSchedThreshType || "diag", (v) => { state.solSchedThreshType = v; persist(); })]),
          col([label("dense %"), n(state.solSchedDensePercent ?? 0.0, (v) => (state.solSchedDensePercent = v))]),
        ]),
        col([label("sink conditioning"), select(["exact_kv", "exact_kv_and_rows", "off"].map((s) => ({ value: s, label: s })), state.solSchedSinkConditioning || "exact_kv_and_rows", (v) => { state.solSchedSinkConditioning = v; persist(); })]),
        row([
          col([checkboxRow("strict", !!state.solSchedStrict, (v) => { state.solSchedStrict = v; persist(); })]),
          col([checkboxRow("int8 qk", !!state.solSchedInt8Qk, (v) => { state.solSchedInt8Qk = v; persist(); })]),
          col([checkboxRow("int8 pv", !!state.solSchedInt8Pv, (v) => { state.solSchedInt8Pv = v; persist(); })]),
        ]),
        col([label("dense blocks (comma-separated indices, optional)"), el("input", { type: "text", value: state.solSchedDenseBlocks || "", style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px", fontSize: "12px", fontFamily: "inherit" }, oninput: (e: any) => { state.solSchedDenseBlocks = e.target.value; persist(); } })]),
      ];
    }
    return [];
  }

  function blockCacheSummary() {
    return BLOCK_CACHES.find((b) => b.key === cacheNow())?.label || "None";
  }
  function blockCacheSettings() {
    if (cacheNow() === "fbcache") {
      return [
        col([
          label("mode"),
          select(
            ["H3 Safe — 0.08 / max 2", "H3 Fast — 0.10 / max 2", "H3 Aggressive — 0.12 / max 2", "Custom — manual values"].map((m) => ({ value: m, label: m })),
            state.fbcMode || "H3 Fast — 0.10 / max 2",
            (v) => { state.fbcMode = v; persist(); renderLeft(); }
          ),
        ]),
        el("div", { text: "The fields below only apply in \"Custom — manual values\" mode; presets ignore them.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
        row([
          col([label("threshold"), n(state.fbcThreshold ?? 0.1, (v) => (state.fbcThreshold = v), 0.005)]),
          col([label("max consecutive hits"), n(state.fbcMaxConsecutiveHits ?? 2, (v) => (state.fbcMaxConsecutiveHits = Math.round(v)), 1)]),
        ]),
        row([
          col([label("start %"), n(state.fbcStartPercent ?? 0.1, (v) => (state.fbcStartPercent = v), 0.01)]),
          col([label("end %"), n(state.fbcEndPercent ?? 0.95, (v) => (state.fbcEndPercent = v), 0.01)]),
        ]),
        checkboxRow("Temporal guard", !!state.fbcTemporalGuard, (v) => { state.fbcTemporalGuard = v; persist(); }),
      ];
    }
    return [];
  }

  function spectrumSettings() {
    return [
      row([
        col([label("blend weight"), n(state.specBlendWeight ?? 0.5, (v) => (state.specBlendWeight = v))]),
        col([label("degree"), n(state.specDegree ?? 1, (v) => (state.specDegree = Math.round(v)), 1)]),
      ]),
      row([
        col([label("ridge lambda"), n(state.specRidgeLambda ?? 0.1, (v) => (state.specRidgeLambda = v))]),
        col([label("window size"), n(state.specWindowSize ?? 2.0, (v) => (state.specWindowSize = v), 0.25)]),
      ]),
      row([
        col([label("flex window"), n(state.specFlexWindow ?? 0.75, (v) => (state.specFlexWindow = v))]),
        col([label("max history"), n(state.specMaxHistory ?? 8, (v) => (state.specMaxHistory = Math.round(v)), 1)]),
      ]),
      row([
        col([label("warmup steps"), n(state.specWarmupSteps ?? 1, (v) => (state.specWarmupSteps = Math.round(v)), 1)]),
        col([label("tail steps"), n(state.specTailSteps ?? 1, (v) => (state.specTailSteps = Math.round(v)), 1)]),
      ]),
      col([label("history storage"), select([{ value: "system_ram", label: "system_ram" }, { value: "vram", label: "vram" }], state.specHistoryStore || "system_ram", (v) => { state.specHistoryStore = v; persist(); })]),
    ];
  }

  /** Enforces the gating rules from SPEC_MINIMAX_H3_PIPELINE_AXES.md whenever an axis changes,
   * so blocked combinations can never actually be reached even by clicking through quickly. */
  function fixupPipelineAxes() {
    if (!turboModesFor(state.generationMode).some((m) => m.key === state.turboMode)) state.turboMode = "none";
    if (state.turboMode === "lightx2v") {
      state.attnBackend = "sla";
      state.blockCache = "none";
    } else if (state.turboMode === "larryvrh") {
      if (attnBackendBlockedReason(state, state.attnBackend)) state.attnBackend = "none";
      state.blockCache = "none";
    } else if (state.turboMode === "pdd") {
      state.blockCache = "none";
    }
    if (attnForwardBlockedReason(state, state.attnForward)) state.attnForward = "none";
    // Only the sparse stage is ever blocked — fall back to plain Memory Opt, not off.
    if (h3OptimizerBlockedReason(state, state.h3Optimizer)) state.h3Optimizer = "memory";
  }

  // ══ LTX 2.5 Upscale mode — left panel ═══════════════════════════════════
  // A standalone 2x latent-upscale + light refine pass on the LTX 2.5 model — nothing to do
  // with the H3 conditioning/sampler chain. Its prompt + LLM live in the bottom prompt area
  // (renderPrompts), its seed on the fixed bottom row. Only the source, the refine params,
  // its own LoRA list and the RTX finisher are here. Mirrors one_node_minimax_h3.js
  // renderLtxUpscaleLeft (node 8427b5b + review rounds through 941217f).
  const LTX_SAMPLERS = ["euler_ancestral", "euler", "dpmpp_2m", "dpmpp_sde", "res_multistep", "lcm"];
  const LTX_SCHEDULERS = ["simple", "normal", "sgm_uniform", "beta", "linear_quadratic", "karras"];
  let _ltxSrcInfo: { width?: number; height?: number; duration?: number; fps?: number; has_audio?: boolean } | null = null;

  async function loadLtxSrcInfo() {
    _ltxSrcInfo = null;
    if (!state.ltxSource) { renderLeft(); return; }
    try {
      const d = await getMediaInfo(state.ltxSource);
      if (d && d.ok) _ltxSrcInfo = d;
    } catch {}
    renderLeft();
  }
  function setLtxSource(inputFilename: string, kind: string, item?: any) {
    state.ltxSource = inputFilename; state.ltxSourceKind = kind;
    // A gallery pick means "refine THIS clip" — load its saved prompt/negative (from the
    // sidecar meta) straight into the boxes, replacing whatever was there. An upload carries
    // no prompt, so leave the boxes for ✨ / manual entry.
    let m = (item && item.meta) || {};
    if (typeof m === "string") { try { m = JSON.parse(m); } catch { m = {}; } }
    const p = (item && item.prompt) || m.prompt || (Array.isArray(m.prompts) && m.prompts[0]) || "";
    const n = m.negativePrompt || m.negative || "";
    if (kind === "gallery") {
      if (String(p).trim()) { state.ltxPrompt = String(p); showPopup("Prompt loaded from the clip's saved metadata.", false); }
      else showPopup("That clip has no prompt saved in its metadata — write one or use ✨.", true);
      if (String(n).trim()) state.ltxNegPrompt = String(n);
    } else {
      if (String(p).trim() && !String(state.ltxPrompt || "").trim()) state.ltxPrompt = String(p);
      if (String(n).trim() && !String(state.ltxNegPrompt || "").trim()) state.ltxNegPrompt = String(n);
    }
    const durM = m.durationSeconds || m.seconds || (m.frames && m.fps ? m.frames / m.fps : 0) || 0;
    state.ltxSourceMeta = (m.w || m.h || m.fps || m.frames || durM)
      ? { w: m.w || 0, h: m.h || 0, fps: m.fps || 0, frames: m.frames || 0, duration: durM }
      : null;
    _ltxSrcInfo = null;
    persist(); renderLeft(); renderPrompts();
    loadLtxSrcInfo();
  }

  // Shared by LTX Upscale's and Face Refine's source cards (mirrors node `2f88da7`) — the same
  // clip used to look a different size/shape between the two modes (LTX forced a 1:1 square,
  // Face Refine a fixed 16:9 box). Once metadata loads: landscape-through-square clips shrink
  // the card to their own aspect ratio (no letterbox); portrait clips stay capped at 1:1
  // (pillarboxed — matches LTX's old default). Card defaults to 16:9 before metadata loads or
  // with no source.
  function applySourceCardAspect(card: HTMLElement, vid: HTMLVideoElement) {
    const apply = () => {
      const w = vid.videoWidth, h = vid.videoHeight;
      if (!w || !h) return;
      card.style.aspectRatio = w >= h ? `${w} / ${h}` : "1 / 1";
    };
    vid.addEventListener("loadedmetadata", apply);
    apply();
  }

  // ReCaVSR / RelayVSR (video super-resolution) — the option rows shared by the left-panel Upscale section and Postprocess → C. Upscale.
  // The model files themselves are picked in Settings → UpScale Model; what is picked is shown here so a missing one is obvious.
  function vsrOptionRows(kind: string): HTMLElement[] {
    const av: Record<string, boolean> = ctx.availability || {};
    const base = (p: any) => String(p || "").split(/[\\/]/).pop();
    const small = (color: string) => ({ fontSize: "10px", color, lineHeight: "1.5" });
    const picked = (text: string, name: string) => el("div", { text: name ? `${text}: ${base(name)}` : `⚠ ${text}: none — set it in Settings → UpScale Model`, style: small(name ? C.muted : C.warn) });
    const choice = (list: string[], key: string, def: string, after?: () => void) => select(list.map((x) => ({ value: x, label: x })), (state as any)[key] || def, (x) => { (state as any)[key] = x; persist(); after?.(); });
    if (kind === "recavsr") {
      return ([
        row([
          col([labelHelp("Scale (×)", "Output size = input size × scale. The model was trained for 4×; 2× and 1.5× are the reference's other settings. "
            + "0.5–8 in steps of 0.25. A bigger scale needs much more VRAM and time — 2× is the setting for a 16GB card."),
            numberField(state.recavsrScale ?? 2, (n) => { state.recavsrScale = Math.min(8, Math.max(0.5, Math.round(n * 4) / 4)); persist(); }, 0.25)]),
          col([labelHelp("Color fix", "Per-frame colour match to the input. none: off. adain: matches mean and variance. wavelet: keeps the input's low frequencies."),
            choice(RECAVSR_COLOR_FIX, "recavsrColorFix", "wavelet")]),
        ]),
        row([
          col([labelHelp("Decoder", "flashdecoder: the model's own LQ-conditioned decoder — streaming and 25–40× faster. "
            + "vae: the stock Wan 2.2 VAE (pick it in Settings → UpScale Model), decoded at the end — finer texture, but much slower and it needs the whole video at once."),
            choice(RECAVSR_DECODERS, "recavsrDecoder", "flashdecoder", () => renderLeft())]),
          col([labelHelp("Kernels", "fast: fused norm / rope / residual kernels and retuned attention tiles — about 47 dB from exact, no visible difference, 7–24% faster "
            + "(the decoder's window kernel needs an RTX 30 series card or newer). exact: the reference's own sequence of operations, bit for bit."),
            choice(RECAVSR_KERNELS, "recavsrKernels", "fast")]),
        ]),
        row([
          col([labelHelp("Encoder", "How the upscaled video is encoded as it is made. hevc nvenc / h264 nvenc: NVIDIA's video encoder (constant quality 19 / 17; "
            + "H.264 up to 4096 px a side). h264: x264 on the CPU, CRF 14. auto tries them in that order and falls back down the same order."),
            choice(RECAVSR_ENCODERS, "recavsrEncoder", "auto")]),
          col([labelHelp("Seed", "Seed of the one-step noise."),
            numberField(state.recavsrSeed ?? 42, (n) => { state.recavsrSeed = Math.max(0, Math.round(n)); persist(); }, 1)]),
        ]),
        checkboxRow("KV offload", !!state.recavsrKvOffload, (c) => { state.recavsrKvOffload = c; persist(); },
          { title: "Keep the attention history (the past latent frames every block attends) in RAM instead of VRAM — about 0.8 MB per output token, 5 GB at 4× of 480p. For outputs that do not fit the card; costs the transfer time each step." }),
        picked("Transformer", state.recavsrTransformer),
        state.recavsrDecoder === "vae" ? picked("Wan 2.2 VAE", state.recavsrVae) : null,
        el("div", { text: "ReCaVSR runs the whole clip in streaming blocks (21 frames, then 8). Its own encoder step writes an intermediate video that is read back as frames, "
          + "so this method keeps the clip's audio and joins the rest of the pipeline like any other upscale.", style: small(C.muted) }),
        (!av.ReCaVSRUpscale || !av.ReCaVSRLoader) ? el("div", { html: "⚠ <code>ReCaVSRLoader</code> / <code>ReCaVSRUpscale</code> not installed — install ComfyUI-ReCaVSR "
          + "(install_requirements) and restart ComfyUI.", style: small(C.warn) }) : null,
      ] as (HTMLElement | null)[]).filter(Boolean) as HTMLElement[];
    }
    if (kind === "taomate") {
      return ([
        row([
          col([labelHelp("Scale (×)", "Output size = input size × scale (2–4). 2× of a 0.5 MP clip is what a 16GB card can do for 10 seconds."),
            numberField(state.taoScale ?? 2, (v) => { state.taoScale = Math.min(4, Math.max(2, Math.round(v))); persist(); }, 1)]),
          col([labelHelp("Steps", "1 or 2 are the official settings (2 is the default); 3 and 4 are experimental."),
            numberField(state.taoSteps ?? 2, (v) => { state.taoSteps = Math.min(4, Math.max(1, Math.round(v))); persist(); }, 1)]),
        ]),
        row([
          col([label("Seed"), numberField(state.taoSeed ?? 42, (v) => { state.taoSeed = Math.max(0, Math.round(v)); persist(); }, 1)]),
          col([labelHelp("Max load", "Safety stop. Load = the output size in MP (sides padded to 128 px) × length ÷ 10 s. Above this the run is refused before it starts, "
            + "because a 16GB card then falls back to the CPU and does not finish. Raise it on a bigger card."),
            numberField(state.taoMaxMp ?? TAOMATE_MAX_MP, (v) => { state.taoMaxMp = Math.max(0.5, v); persist(); }, 0.1)]),
        ]),
        checkboxRow("Use the clip's reference images", state.taoUseRefs !== false, (v) => { state.taoUseRefs = v; persist(); renderLeft(); },
          { title: "Reference mode clips: the first 3 reference images guide the details. Asset Library references are not used here." }),
        state.taoUseRefs !== false ? col([labelHelp("Reference short edge", "512–2048 px. Bigger keeps more reference detail and uses more VRAM."),
          numberField(state.taoShortEdge ?? 768, (v) => { state.taoShortEdge = Math.min(2048, Math.max(512, Math.round(v / 32) * 32)); persist(); }, 32)]) : null,
        picked("Model", state.taoUnet), picked("LoRA", state.taoLora), picked("Upsampler", state.taoUpsampler),
        el("div", { text: "Slow: 7–14 minutes for a 10 s clip to 2.0 MP on a 16GB card. Colors and contrast get deeper, a white background can turn yellowish, and small logos or makeup can change.", style: small(C.muted) }),
        TAOMATE_NODES.some(n => !av[n]) ? el("div", { html: "⚠ <code>ComfyUI-TaoMate-RefVSR</code> is not installed — install it and restart ComfyUI.", style: small(C.warn) }) : null,
      ] as (HTMLElement | null)[]).filter(Boolean) as HTMLElement[];
    }
    const x4 = /x4/i.test(base(state.relayvsrUnet) || "");
    return ([
      picked("UNET", state.relayvsrUnet),
      picked("VAE", state.relayvsrVae),
      row([col([labelHelp("Seed", "Seed of the one-step sampler. Fixed at 42 by default, so the same clip gives the same result; change it to get another variation."),
        numberField(state.relayvsrSeed ?? 42, (n) => { state.relayvsrSeed = Math.max(0, Math.round(n)); persist(); }, 1)])]),
      x4 ? el("div", { text: "⚠ The x4 model is hard to run on a 16GB card — use the x2 pair (relayvsr_x2_… with relayvsr_flash_vae_x2_…).", style: small(C.warn) }) : null,
      el("div", { text: "RelayVSR has no scale setting: the x2 file doubles and the x4 file quadruples the size. One sampling step; only every 15th frame goes through the model "
        + "and the VSR decoder restores all of them. The model files are picked in Settings → UpScale Model.", style: small(C.muted) }),
      (!av.RelayVSRConditioning || !av.VSRDecode) ? el("div", { html: "⚠ <code>RelayVSRConditioning</code> / <code>VSRDecode</code> not found — "
        + "they are ComfyUI core nodes; update ComfyUI.", style: small(C.warn) }) : null,
    ] as (HTMLElement | null)[]).filter(Boolean) as HTMLElement[];
  }

  // LTX LoRA list editor, shared by Postprocess → C. Upscale → LTX 2.5 Upscale (node v1.47.0 makeLtxLoraWrap).
  function makeLtxLoraWrap(): HTMLElement {
    if (!availableLoras.length) getModels().then((d) => { availableLoras = d.loras || []; renderLeft(); }).catch(() => {});
    const loraOpts = ["none", ...availableLoras.filter((x) => x !== "none")];
    const ltxL: LtxLoraEntry[] = state.ltxLoras ||= [];
    const ltxLoraWrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } });
    const renderLtxLoras = () => {
      clear(ltxLoraWrap);
      ltxL.forEach((l, i) => {
        const off = l.enabled === false;
        const card = el("div", { style: { border: `1px solid ${off ? C.dim : C.border}`, borderRadius: "6px", padding: "6px", display: "flex", flexDirection: "column", gap: "5px", opacity: off ? "0.55" : "1" } });
        const head = el("div", { style: { display: "flex", alignItems: "center", gap: "5px" } });
        const tog = el("button", { type: "button", text: off ? "OFF" : "ON", style: { flexShrink: "0", cursor: "pointer", fontFamily: "inherit", fontSize: "10px", padding: "3px 9px", borderRadius: "10px", border: "none", fontWeight: "700", background: off ? "#444" : BRAND, color: "#fff" },
          onclick: () => { l.enabled = off; persist(); renderLtxLoras(); } });
        const strWrap = el("div", { style: { flexShrink: "0", width: "62px" } });
        strWrap.appendChild(numberField(l.strength ?? 1.0, (v) => { l.strength = v; persist(); }, 0.05));
        const del = el("button", { type: "button", text: "✕", title: "Remove", style: { flexShrink: "0", cursor: "pointer", background: "transparent", color: C.err, border: "none", fontSize: "11px", padding: "2px 4px" },
          onclick: () => { ltxL.splice(i, 1); persist(); renderLtxLoras(); } });
        head.append(tog, el("div", { style: { flex: "1" } }), strWrap, del);
        const sel = loraSelect(loraOpts, l.name || "none", (v) => { l.name = v; persist(); });
        card.append(head, sel.el);
        ltxLoraWrap.appendChild(card);
      });
      const add = el("button", { type: "button", text: "+ Add LoRA", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "5px 10px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` },
        onclick: () => { ltxL.push({ name: "none", strength: 1.0, enabled: true }); persist(); renderLtxLoras(); } });
      ltxLoraWrap.appendChild(add);
      ltxLoraWrap.appendChild(el("div", { text: "Loads on the LTX 2.5 unet (before the attention patch). Separate from the H3 LoRA list.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }));
    };
    renderLtxLoras();
    return ltxLoraWrap;
  }

  // Split mode of the LTX 2.5 upscale (a long clip is cut into pieces that run one after another, then joined).
  // `durNow` gives the source clip's length in seconds.
  // `K` names the state keys, so the H3 Latent Upscale split keeps its own values.
  const LTX_SPLIT_KEYS = { mode: "ltxSegmentMode", count: "ltxSegmentCount", sec: "ltxSegmentSeconds" };
  const LTX_SPLIT_HELP = "Splitting a long/large clip into fixed-length pieces upscales each on its own queue turn (VRAM freed between turns) then ffmpeg-concats — each piece is first-frame-anchored + low-denoise so the joins are seamless.";
  function ltxSplitControls(durNow: () => number, K = LTX_SPLIT_KEYS, help = LTX_SPLIT_HELP): HTMLElement {
    const st: any = state;
    // "seconds" derives the piece count from a target size; "count" takes it directly.
    const segWrap = el("div", {});
    const renderSegWrap = () => {
      clear(segWrap);
      const mode = st[K.mode] === "count" ? "count" : "seconds";
      const segHint = el("div", { style: { fontSize: "13px", fontWeight: "700", color: BRAND, whiteSpace: "nowrap" } });
      const updateSegHint = () => {
        const d = durNow();
        if (mode === "count") {
          const n = Math.max(1, Math.round(Number(st[K.count]) || 1));
          if (n <= 1) segHint.textContent = "1 = whole clip, one pass";
          else if (!d) segHint.textContent = `${n} piece(s) — pick a source to see the length`;
          else segHint.textContent = `${n} piece(s) → ~${(d / n).toFixed(1)}s each      Total : ${d.toFixed(1)}s clip`;
        } else {
          const s = Math.max(0, Number(st[K.sec]) || 0);
          if (!s) segHint.textContent = "0 = whole clip, one pass";
          else if (!d) segHint.textContent = `${s}s per piece — pick a source to see the piece count`;
          else segHint.textContent = `${s}s per piece → ${Math.max(1, Math.round(d / s))} piece(s)      Total : ${d.toFixed(1)}s clip`;
        }
      };
      updateSegHint();
      const modeSel = select([{ value: "seconds", label: "By seconds" }, { value: "count", label: "By count" }], mode, (v) => { st[K.mode] = v; persist(); renderSegWrap(); });
      const valueField = mode === "count"
        ? numberField(st[K.count] ?? 2, (v) => { st[K.count] = Math.max(1, Math.round(v)); persist(); updateSegHint(); }, 1)
        : numberField(st[K.sec] ?? 5, (v) => { st[K.sec] = Math.max(0, Math.round(v)); persist(); updateSegHint(); }, 1);
      const captionLabel = label(mode === "count" ? "Piece count (1 = whole clip)" : "Seconds per piece (0 = whole clip)");
      segWrap.append(el("div", { style: { display: "flex", flexDirection: "column", gap: "4px" } }, [
        el("div", { style: { display: "flex", alignItems: "center", gap: "4px" } }, [
          label("Split mode"),
          el("span", { text: "❔", title: help, style: { cursor: "help", fontSize: "11px", color: C.muted } }),
        ]),
        row([col([modeSel]), col([valueField])]),
        captionLabel,
        segHint,
      ]));
    };
    renderSegWrap();
    return segWrap;
  }

  // Split mode of Latent Upscale (Use H3): the same piece-length / piece-count fields, with its own values.
  function ppH3SplitControls(): HTMLElement {
    return ltxSplitControls(
      () => _ppSrcInfo?.duration || state.ppSourceMeta?.duration || 0,
      { mode: "ppH3SegMode", count: "ppH3SegCount", sec: "ppH3SegSeconds" },
      "Splitting a long clip into pieces: each piece is upscaled on its own queue turn (VRAM freed between turns), then ffmpeg joins them. The pieces tile the source exactly, so no frames are repeated; the sound is cut from the source the same way.");
  }

  // Steps / Denoise / Sampler / Scheduler of the LTX refine pass (defaults 4 / 0.15 / euler_ancestral / simple).
  function ltxRefineRows(): HTMLElement[] {
    return [
      row([
        col([label("Steps"), numberField(state.ltxSteps ?? 4, (v) => { state.ltxSteps = Math.max(1, Math.round(v)); persist(); }, 1)]),
        col([label("Denoise"), numberField(state.ltxDenoise ?? 0.15, (v) => { state.ltxDenoise = Math.min(1, Math.max(0.01, v)); persist(); }, 0.01)]),
      ]),
      row([
        col([label("Sampler"), select(LTX_SAMPLERS.map((s) => ({ value: s, label: s })), state.ltxSampler || "euler_ancestral", (v) => { state.ltxSampler = v; persist(); })]),
        col([label("Scheduler"), select(LTX_SCHEDULERS.map((s) => ({ value: s, label: s })), state.ltxScheduler || "simple", (v) => { state.ltxScheduler = v; persist(); })]),
      ]),
    ];
  }

  // Prompt for Postprocess → LTX 2.5 Upscale: a ONE STUDIO clip carries its own prompt in its meta (an H3 brief is
  // rewritten as an LTX prompt); any other clip is read from sampled frames. A failure stops the run, never an empty prompt.
  async function ppLtxPrompt(): Promise<string> {
    const keep = { p: state.ltxPrompt, s: state.ltxSource };
    try {
      const meta = String(state.ppSourceFullMeta?.prompt || "").trim();
      state.ltxSource = state.ppSource;
      if (meta && /\[Shot|<Picture|subject_definitions|technical_settings|integrated_multimodal_description/.test(meta)) {
        state.ltxPrompt = meta; await ltxConvertToLtx();
        if (state.ltxPrompt.trim() === meta) throw new Error("Could not rewrite the clip's saved H3 prompt for LTX — check ⚙ Settings → LLM Setting → LTX Upscale.");
      } else if (meta) {
        state.ltxPrompt = meta;
      } else {
        state.ltxPrompt = ""; await ltxWritePrompt();
        if (!state.ltxPrompt.trim()) throw new Error("Could not write an LTX prompt from the clip's frames — check ⚙ Settings → LLM Setting → LTX Upscale.");
      }
      return state.ltxPrompt.trim();
    } finally { state.ltxPrompt = keep.p; state.ltxSource = keep.s; }
  }

  // Postprocess → Latent Upscale (Use H3): the clip's own meta first, the LLM last.
  //  1. an H3 prompt in the meta runs as recorded, no LLM: REF2VA with all saved reference images still in input -> Reference model
  //     with them; any other mode without reference tags -> FL2VA (T2VA without keyframes).
  //  2. otherwise FL2VA + LLM from the first and last frame only; an existing prompt is revised into a First/Last brief.
  async function ppH3Plan(seconds: number): Promise<{ promptText: string; kind: "ref" | "fl"; refImages?: string[]; refImagesMp?: number[]; refImageSize?: string; noKeyframes?: boolean }> {
    const full: any = state.ppSourceFullMeta || {};
    const meta = String(full.prompt || "").trim();
    const isH3 = !!meta && /integrated_multimodal_description|\[Shot 1\]|<(?:Picture|Video|Audio)\b/.test(meta);
    if (isH3) {
      if (full.mode === "reference") {
        const refs: string[] = (Array.isArray(full.refImages) ? full.refImages : []).filter(Boolean).slice(0, 9);
        if (refs.length) {
          const ok = await Promise.all(refs.map((n) => fetch(`${comfyApi.base}/view?filename=${encodeURIComponent(n)}&type=input`, { method: "HEAD" }).then((r) => r.ok).catch(() => false)));
          if (ok.every(Boolean)) return { promptText: meta, kind: "ref", refImages: refs, refImagesMp: Array.isArray(full.refImagesMp) ? full.refImagesMp : [], refImageSize: full.refImageSize || "match" };
        }
      } else if (!/<(?:Picture|Video|Audio)\b|@\w/.test(meta)) {
        return { promptText: meta, kind: "fl", noKeyframes: full.mode === "t2v" };
      }
    }
    barInner.style.width = "3%"; setStatus("Postprocess: sampling frames…");
    const frames = await grabSampleFrames(state.ppSource, 1, 2, 2, true);
    // the bar steps through the prompt stages (frames 3% → analysis 8–18% → brief 20%); rendering fills the rest
    const onStage = (t: string) => {
      const m = /Analyzing image (\d+)\/(\d+)/.exec(t);
      barInner.style.width = /Writing/.test(t) ? "20%" : m ? `${8 + 10 * Number(m[1]) / Number(m[2])}%` : /Analyzing/.test(t) ? "8%" : barInner.style.width;
      setStatus(`Postprocess: ${t}`);
    };
    return { promptText: await promptEditOv.writeFromVideo({ base: meta, frames, seconds, onStage }), kind: "fl" };
  }

  function renderLtxUpscaleLeft() {
    setLeftLocked(running);
    leftPanel.innerHTML = "";

    if (!ltxUpscaleReady(state)) {
      leftPanel.appendChild(panel([
        el("div", { html: "⚙ <b>LTX 2.5 Upscale</b> needs its models set first.<br>Open <b>⚙ Settings → LTX 2.5 Upscale</b> and pick:" }),
        el("div", { text: "missing: " + ltxUpscaleMissing(state).join(", "), style: { fontSize: "11px", color: C.err, marginTop: "4px" } }),
      ]));
      return;
    }

    // ── source clip — card shrinks to the clip's own aspect, controls BELOW, clean frame ──
    const srcKids: (Node | null)[] = [label("Source clip")];
    const hasSrc = !!state.ltxSource;
    const card = el("div", { style: {
      position: "relative", width: "100%", aspectRatio: "16 / 9", background: "#000",
      borderRadius: "8px", overflow: "hidden", border: `1px solid ${hasSrc ? BRAND : C.border}`,
      display: "flex", alignItems: "center", justifyContent: "center",
    } });

    if (hasSrc) {
      const vid = el("video", {
        src: `${comfyApi.base}/view?filename=${encodeURIComponent(state.ltxSource)}&type=input`,
        muted: true, loop: true, playsinline: true, preload: "metadata",
        style: { width: "100%", height: "100%", objectFit: "contain", background: "#000", display: "block", cursor: "pointer" },
      }) as HTMLVideoElement;
      vid.addEventListener("click", () => { vid.paused ? vid.play() : vid.pause(); });
      applySourceCardAspect(card, vid);
      card.appendChild(vid);
      card.appendChild(el("button", {
        type: "button", text: "✕", title: "Clear source", style: {
          position: "absolute", top: "6px", right: "6px", zIndex: "3", width: "24px", height: "24px",
          border: "none", borderRadius: "6px", background: "rgba(0,0,0,0.7)", color: "#fff", cursor: "pointer", fontSize: "12px",
        },
        onclick: () => { state.ltxSource = ""; state.ltxSourceKind = "gallery"; state.ltxSourceMeta = null; _ltxSrcInfo = null; persist(); renderLeft(); renderPrompts(); },
      }));
      srcKids.push(card);

      const fmtT = (s: number) => { s = Math.max(0, s || 0); const m = Math.floor(s / 60); const ss = Math.floor(s % 60); return `${m}:${String(ss).padStart(2, "0")}`; };
      const btnStyle = { width: "30px", height: "26px", flexShrink: "0", border: `1px solid ${C.border}`, borderRadius: "5px", background: C.bg2, color: C.text, cursor: "pointer", fontSize: "11px" };
      const playBtn = el("button", { type: "button", text: "▶", style: btnStyle });
      const muteBtn = el("button", { type: "button", text: "🔇", title: "Unmute", style: btnStyle });
      const seek = el("input", { type: "range", min: "0", max: "1000", value: "0", style: { flex: "1", accentColor: BRAND, cursor: "pointer" } }) as HTMLInputElement;
      playBtn.addEventListener("click", () => { vid.paused ? vid.play() : vid.pause(); });
      vid.addEventListener("play", () => (playBtn.textContent = "⏸"));
      vid.addEventListener("pause", () => (playBtn.textContent = "▶"));
      muteBtn.addEventListener("click", () => { vid.muted = !vid.muted; muteBtn.textContent = vid.muted ? "🔇" : "🔊"; muteBtn.title = vid.muted ? "Unmute" : "Mute"; });
      let seeking = false;
      seek.addEventListener("input", () => { seeking = true; if (vid.duration) vid.currentTime = (parseFloat(seek.value) / 1000) * vid.duration; });
      seek.addEventListener("change", () => { seeking = false; });
      vid.addEventListener("timeupdate", () => { if (!seeking && vid.duration) seek.value = String(Math.round((vid.currentTime / vid.duration) * 1000)); });
      srcKids.push(el("div", { style: { display: "flex", alignItems: "center", gap: "8px", padding: "6px 2px" } }, [playBtn, seek, muteBtn]));

      const durLabel = el("span", { text: "0:00 / 0:00" });
      const fpsSpan = el("span", { text: "—", style: { color: C.muted } });
      const sizeSpan = el("span", { text: "—", style: { color: C.muted } });
      const refreshInfo = () => {
        const info = _ltxSrcInfo, sm = state.ltxSourceMeta || ({} as any);
        const dur = vid.duration || info?.duration || sm.duration || 0;
        const w = vid.videoWidth || info?.width || sm.w || 0;
        const h = vid.videoHeight || info?.height || sm.h || 0;
        let fps = info?.fps || sm.fps || 0;
        if (!fps && sm.frames && dur) fps = sm.frames / dur;
        durLabel.textContent = `${fmtT(vid.currentTime)} / ${fmtT(dur)}`;
        if (fps) { fpsSpan.textContent = `${Math.round(fps)}fps`; fpsSpan.style.color = C.text; }
        if (w && h) { sizeSpan.textContent = `${w}x${h}`; sizeSpan.style.color = C.text; }
      };
      vid.addEventListener("loadedmetadata", refreshInfo);
      vid.addEventListener("timeupdate", refreshInfo);
      refreshInfo();
      srcKids.push(el("div", { style: { display: "flex", alignItems: "center", gap: "16px", padding: "0 2px", fontSize: "11px", color: C.text } }, [durLabel, fpsSpan, sizeSpan]));
      if (_ltxSrcInfo && _ltxSrcInfo.has_audio === false) srcKids.push(el("div", {
        text: "⚠ No audio track — the LTX audio branch needs one. Add audio to the clip first.",
        style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" },
      }));
    } else {
      card.appendChild(el("div", { text: "no source clip", style: { color: C.muted, fontSize: "12px" } }));
      srcKids.push(card);
    }

    const fileInp = el("input", { type: "file", accept: "video/*", style: { display: "none" } }) as HTMLInputElement;
    fileInp.addEventListener("change", async () => {
      const f = fileInp.files?.[0]; fileInp.value = "";
      if (!f) return;
      try { showPopup("Uploading…", false); const name = await uploadMedia(f); setLtxSource(name, "upload"); }
      catch (e: any) { showPopup(e.message, true); }
    });
    // From gallery | Upload — equal width. The real clip gallery (badges, 눈가리기 blur,
    // info, everything) opens in pick mode instead of a separate, stripped-down grid.
    const galBtn = button("🖼 From gallery", () => galleryOv.showPicker((inputFilename, item) => setLtxSource(inputFilename, "gallery", item)));
    const upBtn = button("⬆ Upload", () => fileInp.click());
    galBtn.style.flex = "1"; upBtn.style.flex = "1";
    srcKids.push(el("div", { style: { display: "flex", gap: "8px" } }, [galBtn, upBtn]));
    srcKids.push(fileInp);
    srcKids.push(el("div", { text: "The whole clip is upscaled 2× and its audio is carried through. Gallery picks auto-fill the prompt from the clip's saved meta.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }));
    leftPanel.appendChild(panel(srcKids));

    // ── refine sampling ──────────────────────────────────────────────────
    leftPanel.appendChild(panel([
      label("UPSCALE SETTING"),
      row([
        col([label("Steps"), numberField(state.ltxSteps ?? 3, (v) => { state.ltxSteps = Math.max(1, Math.round(v)); persist(); }, 1)]),
        col([label("Denoise"), numberField(state.ltxDenoise ?? 0.15, (v) => { state.ltxDenoise = Math.min(1, Math.max(0.01, v)); persist(); }, 0.01)]),
      ]),
      row([
        col([label("Sampler"), select(LTX_SAMPLERS.map((s) => ({ value: s, label: s })), state.ltxSampler || "euler_ancestral", (v) => { state.ltxSampler = v; persist(); })]),
        col([label("Scheduler"), select(LTX_SCHEDULERS.map((s) => ({ value: s, label: s })), state.ltxScheduler || "simple", (v) => { state.ltxScheduler = v; persist(); })]),
      ]),
      (() => {
        // "seconds" derives the piece count from a target size; "count" takes it directly.
        const durNow = () => _ltxSrcInfo?.duration || state.ltxSourceMeta?.duration || 0;
        const segWrap = el("div", {});
        const renderSegWrap = () => {
          clear(segWrap);
          const mode = state.ltxSegmentMode === "count" ? "count" : "seconds";
          const segHint = el("div", { style: { fontSize: "13px", fontWeight: "700", color: BRAND, whiteSpace: "nowrap" } });
          const updateSegHint = () => {
            const d = durNow();
            if (mode === "count") {
              const n = Math.max(1, Math.round(Number(state.ltxSegmentCount) || 1));
              if (n <= 1) segHint.textContent = "1 = whole clip, one pass";
              else if (!d) segHint.textContent = `${n} piece(s) — pick a source to see the length`;
              else segHint.textContent = `${n} piece(s) → ~${(d / n).toFixed(1)}s each      Total : ${d.toFixed(1)}s clip`;
            } else {
              const s = Math.max(0, Number(state.ltxSegmentSeconds) || 0);
              if (!s) segHint.textContent = "0 = whole clip, one pass";
              else if (!d) segHint.textContent = `${s}s per piece — pick a source to see the piece count`;
              else segHint.textContent = `${s}s per piece → ${Math.max(1, Math.round(d / s))} piece(s)      Total : ${d.toFixed(1)}s clip`;
            }
          };
          updateSegHint();
          const modeSel = select([{ value: "seconds", label: "By seconds" }, { value: "count", label: "By count" }], mode, (v) => { state.ltxSegmentMode = v; persist(); renderSegWrap(); });
          const valueField = mode === "count"
            ? numberField(state.ltxSegmentCount ?? 2, (v) => { state.ltxSegmentCount = Math.max(1, Math.round(v)); persist(); updateSegHint(); }, 1)
            : numberField(state.ltxSegmentSeconds ?? 5, (v) => { state.ltxSegmentSeconds = Math.max(0, Math.round(v)); persist(); updateSegHint(); }, 1);
          const captionLabel = label(mode === "count" ? "Piece count (1 = whole clip)" : "Seconds per piece (0 = whole clip)");
          segWrap.append(el("div", { style: { display: "flex", flexDirection: "column", gap: "4px" } }, [
            el("div", { style: { display: "flex", alignItems: "center", gap: "4px" } }, [
              label("Split mode"),
              el("span", { text: "❔", title: "Splitting a long/large clip into fixed-length pieces upscales each on its own queue turn (VRAM freed between turns) then ffmpeg-concats — each piece is first-frame-anchored + low-denoise so the joins are seamless.", style: { cursor: "help", fontSize: "11px" } }),
            ]),
            row([col([modeSel]), col([valueField])]),
            captionLabel,
            segHint,
          ]));
        };
        renderSegWrap();
        return segWrap;
      })(),
      el("div", { text: "2x latent upscale + a light refine. Verified defaults: 3 steps / 0.15 denoise / euler_ancestral / simple. ~0.8MP / 8s per piece on 16GB (~6 min each).", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
    ]));

    // ── LTX LoRA (own list — different model from H3) ────────────────────
    // availableLoras is otherwise only lazy-loaded by H3's own mountLoraPanel() — reaching
    // LTX Upscale without ever opening that accordion in another mode left this list empty
    // (dropdown with nothing in it, search with nothing to search).
    if (!availableLoras.length) {
      getModels().then((d) => { availableLoras = d.loras || []; renderLeft(); }).catch(() => {});
    }
    const loraOpts = ["none", ...availableLoras.filter((x) => x !== "none")];
    const ltxL: LtxLoraEntry[] = state.ltxLoras ||= [];
    const ltxLoraWrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } });
    const renderLtxLoras = () => {
      clear(ltxLoraWrap);
      ltxL.forEach((l, i) => {
        const off = l.enabled === false;
        const lcard = el("div", { style: { border: `1px solid ${off ? C.dim : C.border}`, borderRadius: "6px", padding: "6px", display: "flex", flexDirection: "column", gap: "5px", opacity: off ? "0.55" : "1" } });
        const head = el("div", { style: { display: "flex", alignItems: "center", gap: "5px" } });
        const tog = el("button", {
          type: "button", text: off ? "OFF" : "ON",
          style: { flexShrink: "0", cursor: "pointer", fontFamily: "inherit", fontSize: "10px", padding: "3px 9px", borderRadius: "10px", border: "none", fontWeight: "700", background: off ? "#444" : BRAND, color: "#fff" },
          onclick: () => { l.enabled = off; persist(); renderLtxLoras(); },
        });
        const strWrap = el("div", { style: { flexShrink: "0", width: "62px" } });
        strWrap.appendChild(numberField(l.strength ?? 1.0, (v) => { l.strength = v; persist(); }, 0.05));
        const del = el("button", {
          type: "button", text: "✕", title: "Remove",
          style: { flexShrink: "0", cursor: "pointer", background: "transparent", color: C.err, border: "none", fontSize: "11px", padding: "2px 4px" },
          onclick: () => { ltxL.splice(i, 1); persist(); renderLtxLoras(); },
        });
        head.append(tog, el("div", { style: { flex: "1" } }), strWrap, del);
        const sel = loraSelect(loraOpts, l.name || "none", (v) => { l.name = v; persist(); });
        lcard.append(head, sel.el);
        ltxLoraWrap.appendChild(lcard);
      });
      const add = el("button", {
        type: "button", text: "+ Add LoRA",
        style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "5px 10px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` },
        onclick: () => { ltxL.push({ name: "none", strength: 1.0, enabled: true }); persist(); renderLtxLoras(); },
      });
      ltxLoraWrap.appendChild(add);
      ltxLoraWrap.appendChild(el("div", { text: "Loads on the LTX 2.5 unet (before the attention patch). Separate from the H3 LoRA list.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }));
    };
    renderLtxLoras();
    const ltxLoraOn = ltxL.filter((l) => l?.name && l.name !== "none" && l.enabled !== false).length;
    leftPanel.appendChild(accordion("ltxlora", "LTX LoRA", ltxLoraOn ? `${ltxLoraOn} on` : "OFF", () => [ltxLoraWrap]));

    // ── post finish — Deblur + RTX VSR, both a quality dropdown (none = off) ──
    const QUAL = ["none", "LOW", "MEDIUM", "HIGH", "ULTRA"].map((v) => ({ value: v, label: v === "none" ? "None" : v }));
    const deblurNow = state.deblurStrength || "none";
    const rtxQualNow = state.upscaleMode === "rtx" ? (state.rtxQuality || "ULTRA") : "none";
    const rtxOn = rtxQualNow !== "none";
    const rtxSizeTag = () => {
      const m = state.rtxSizeMode || "scale";
      return m === "scale" ? `${state.rtxScale ?? 2}×`
        : m === "short" ? `short ${state.rtxShort ?? 1080}px`
        : m === "long" ? `long ${state.rtxLong ?? 1920}px`
        : `${state.rtxW ?? 1920}×${state.rtxH ?? 1080}`;
    };
    leftPanel.appendChild(accordion("upscale", "Post finish",
      [deblurNow !== "none" && `Deblur ${deblurNow}`, rtxOn && `RTX VSR ${rtxSizeTag()}`].filter(Boolean).join(" → ") || "OFF",
      () => [
        col([label("Deblur"), needs("TJ_RTXDeblur", select(QUAL, deblurNow, (v) => { state.deblurStrength = v; persist(); renderLeft(); }))]),
        col([label("RTX Video Super Resolution"), select(QUAL, rtxQualNow, (v) => {
          if (v === "none") state.upscaleMode = "none";
          else { state.upscaleMode = "rtx"; state.rtxQuality = v; if (!(state.rtxScale > 0)) state.rtxScale = 2; }
          persist(); renderLeft();
        })]),
        ...rtxSizeControls(rtxOn),
        !ctx.availability?.RTXVideoSuperResolution ? el("div", { html: "⚠ <code>RTXVideoSuperResolution</code> not installed — RTX VSR is skipped.", style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" } }) : null,
        el("div", { text: "A standalone pass over this clip's own frames (not chained through LTX's own scale). Deblur sharpens at the same size; RTX VSR scales it further.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
      ]));

    leftPanel.appendChild(el("div", {
      html: `Models: <code>${(state.ltxUnet || "?").split(/[\\/]/).pop()}</code> · clip <code>${(state.ltxClip || "?").split(/[\\/]/).pop()}</code> — change in ⚙ Settings.`,
      style: { fontSize: "9px", color: C.muted, lineHeight: "1.6", marginTop: "2px", wordBreak: "break-all" },
    }));

    // The H3 branch below re-appends this on every render too — it lives outside leftPanel
    // (leftPanel.innerHTML = "" would otherwise wipe it), so missing this line just meant
    // it was never attached at all on a first render that lands in LTX mode.
    leftOuter.appendChild(seedGenWrap);
  }

  // ══ H3 Face Refine mode — left panel ═════════════════════════════════════
  // Tracks the face per frame, crops it to fill a canvas, re-renders it through H3, then
  // stitches it back onto the original frames. Mirrors one_node_minimax_h3.js
  // renderFaceRefineLeft (node 2235-2449) — same field names (fr*), same section order:
  // source clip -> face selection -> Face LoRA -> crop/canvas -> denoise -> stitch. Its own
  // Turbo switch is independent of the main H3 generation modes' turbo axis. Prompt lives in
  // the bottom prompt strip (renderFaceRefinePrompt in the JS source — not part of this pass);
  // the Pick Faces modal (openFacePickModal) is a later section, stubbed here.
  const FR_SELECT_MODES = [
    "largest_face", "smallest_face", "left_most", "right_most", "top_most",
    "bottom_most", "centre_most", "closest_to_xy", "manual",
  ];

  // Clears a previously confirmed manual pick whenever anything that could change what the
  // Pick Faces scan/numbering means gets edited — a stale pick would silently refine the wrong
  // face (same bug class as the picker/render numbering mismatch — SPEC §20).
  function invalidateFacePicks() {
    state.frConfirmedPick = "";
    state.frChainPicks = [];
    state.frClick = null;
  }
  function setFrSource(inputFilename: string, kind: string, item?: any) {
    state.frSource = inputFilename;
    state.frSourceKind = kind;
    state.frSourceMeta = null;
    state.frStart = 0; state.frLength = 0; // a new clip starts with the whole range
    invalidateFacePicks();
    // A gallery pick means "refine THIS clip" — load its saved prompt from the sidecar meta,
    // same as LTX Upscale's setLtxSource. An upload carries no prompt, so leave the box alone
    // (don't clobber a prompt the user already typed for a different clip).
    let m = (item && item.meta) || {};
    if (typeof m === "string") { try { m = JSON.parse(m); } catch { m = {}; } }
    const p = (item && item.prompt) || m.prompt || (Array.isArray(m.prompts) && m.prompts[0]) || "";
    if (kind === "gallery") {
      if (String(p).trim()) { fieldSetBoth(state, "frPrompt", String(p), ""); showPopup("Prompt loaded from the clip's saved metadata.", false); }
      else showPopup("That clip has no prompt saved in its metadata — write one by hand.", true);
    } else if (String(p).trim() && !String(state.frPrompt || "").trim()) {
      fieldSetBoth(state, "frPrompt", String(p), "");
    }
    persist();
    renderLeft();
    renderPrompts();
  }

  function renderFaceRefineLeft() {
    setLeftLocked(running);
    leftPanel.innerHTML = "";

    if (!faceRefineReady(state) && isCloud()) {
      // RunningHub: say what is missing but keep the tab usable (Generate stops it)
      leftPanel.appendChild(panel([el("div", { text: "설정에서 H3 모델을 선택하세요 (⚙ Settings → Models). missing: " + faceRefineMissing(state).join(", "), style: { fontSize: "11px", color: C.warn } })]));
    } else if (!faceRefineReady(state)) {
      leftPanel.appendChild(panel([
        el("div", { html: "⚙ <b>H3 Face Refine</b> needs a face detector set first.<br>Open <b>⚙ Settings → Models → H3 Face Refine</b> and pick one.", style: { fontSize: "12px", lineHeight: "1.6" } }),
        el("div", { text: "missing: " + faceRefineMissing(state).join(", "), style: { fontSize: "11px", color: C.warn, marginTop: "4px" } }),
      ]));
      leftOuter.appendChild(seedGenWrap);
      return;
    }

    // ── source clip ────────────────────────────────────────────────────────
    const hasSrc = !!state.frSource;
    const srcKids: (Node | null)[] = [label("Source clip")];
    const card = el("div", { style: {
      position: "relative", width: "100%", aspectRatio: "16 / 9", background: "#000",
      borderRadius: "8px", overflow: "hidden", border: `1px solid ${hasSrc ? BRAND : C.border}`,
      display: "flex", alignItems: "center", justifyContent: "center",
    } });
    if (hasSrc) {
      const vid = el("video", {
        src: `${comfyApi.base}/view?filename=${encodeURIComponent(state.frSource)}&type=input`,
        controls: true, muted: true, preload: "metadata",
        style: { width: "100%", height: "100%", objectFit: "contain", background: "#000", display: "block" },
      }) as HTMLVideoElement;
      applySourceCardAspect(card, vid);
      card.appendChild(vid);
      card.appendChild(el("button", {
        type: "button", text: "✕", title: "Clear source", style: {
          position: "absolute", top: "6px", right: "6px", zIndex: "3", width: "24px", height: "24px",
          border: "none", borderRadius: "6px", background: "rgba(0,0,0,0.7)", color: "#fff", cursor: "pointer", fontSize: "12px",
        },
        onclick: () => { state.frSource = ""; state.frSourceKind = "gallery"; state.frSourceMeta = null; persist(); renderLeft(); renderPrompts(); },
      }));
    } else {
      card.appendChild(el("div", { text: "no source clip", style: { color: C.muted, fontSize: "12px" } }));
    }
    srcKids.push(card);

    const fileInp = el("input", { type: "file", accept: "video/*", style: { display: "none" } }) as HTMLInputElement;
    fileInp.addEventListener("change", async () => {
      const f = fileInp.files?.[0]; fileInp.value = "";
      if (!f) return;
      try { showPopup("Uploading…", false); const name = await uploadMedia(f); setFrSource(name, "upload"); }
      catch (e: any) { showPopup(e.message, true); }
    });
    const galBtn = button("🖼 From gallery", () => galleryOv.showPicker((inputFilename, item) => setFrSource(inputFilename, "gallery", item)));
    const upBtn = button("⬆ Upload", () => fileInp.click());
    galBtn.style.flex = "1"; upBtn.style.flex = "1";
    srcKids.push(el("div", { style: { display: "flex", gap: "8px" } }, [galBtn, upBtn]));
    srcKids.push(fileInp);
    // range to refine; a new range invalidates faces picked on the old one
    const setRange = (key: "frStart" | "frLength", v: number) => { state[key] = Math.max(0, v || 0); invalidateFacePicks(); persist(); renderLeft(); };
    srcKids.push(row([
      col([label("Start (sec)"), numberField(state.frStart || 0, (v) => setRange("frStart", v), 0.5)]),
      col([label("Length (sec, 0 = all)"), numberField(state.frLength || 0, (v) => setRange("frLength", v), 0.5)]),
    ]));
    srcKids.push(el("div", {
      text: "Tracks the face per frame, crops it to fill a canvas, re-renders it through H3, then stitches it back onto the original frames.",
      style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" },
    }));
    leftPanel.appendChild(panel(srcKids));

    // ── face selection ────────────────────────────────────────────────────
    const isManualSelect = state.frSelect === "manual";
    leftPanel.appendChild(accordion("frface", "Face selection", isManualSelect ? "Manual" : (state.frSelect || "largest_face"), () => {
      const kids: (Node | null)[] = [
        row([
          col([label("Select"), select(FR_SELECT_MODES.map((s) => ({ value: s, label: s })), state.frSelect || "largest_face", (v) => { state.frSelect = v; invalidateFacePicks(); persist(); renderLeft(); })]),
          col([label("Confidence"), numberField(state.frConfidence ?? 0.35, (v) => { state.frConfidence = Math.min(0.95, Math.max(0.05, v)); invalidateFacePicks(); persist(); }, 0.05)]),
        ]),
        row([
          col([checkboxRow("Identity reference", state.frIdentityTrack !== false, (v) => { state.frIdentityTrack = v; persist(); })]),
          col([checkboxRow("Cut detection", !!state.frCutDetection, (v) => { state.frCutDetection = v; invalidateFacePicks(); persist(); })]),
        ]),
      ];
      if (isManualSelect) {
        const noLocal = localDead();
        const pickBtn = noLocal
          ? button("🎯 Click a face in the video", () => void openFaceClickModal())
          : button("🎯 Pick Faces", () => openFacePickModal());
        pickBtn.style.width = "100%";
        // The scan endpoint decodes the whole clip up front — never call it while anything
        // else is queued/running on this screen (SPEC_MINIMAX_H3_FACE_REFINE.md §21: scanning
        // during another render can wedge the ComfyUI process). Same `running` flag every
        // other run-gated control on this screen already checks.
        if (running) {
          pickBtn.disabled = true;
          pickBtn.style.opacity = "0.5";
          pickBtn.title = "A render is already running — wait for it to finish first.";
        }
        kids.push(pickBtn);
        if (noLocal && state.frClick) kids.push(el("div", { text: `Selected: x ${state.frClick.x}, y ${state.frClick.y}, frame ${state.frClick.frame}`, style: { fontSize: "11px", color: C.text } }));
        if (running) kids.push(el("div", { text: "⏳ A render is running — Pick Faces is disabled until it finishes.", style: { fontSize: "10px", color: C.warn } }));
      }
      kids.push(el("div", {
        text: isManualSelect
          ? (localDead()
            ? "Manual without the local backend: pause on a frame and click one face. Other shots may not follow it."
            : "Manual: you choose the subject per shot in Pick Faces.")
          : "Which face is the subject, chosen once per shot (or per clip if Cut detection is off). "
            + "Identity reference holds one person through a crowd once a face is locked on.",
        style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" },
      }));
      return kids;
    }));

    // ── crop / canvas ─────────────────────────────────────────────────────
    leftPanel.appendChild(accordion("frcrop", "Crop / Canvas", state.frCanvasMode === "manual" ? `Manual ${state.frCanvasWidth ?? 768}x${state.frCanvasHeight ?? 768}` : (state.frCanvasMode || "auto_capped_768"), () => [
      row([
        col([label("Crop factor"), numberField(state.frCropFactor ?? 2.5, (v) => { state.frCropFactor = Math.min(8, Math.max(1.2, v)); persist(); }, 0.1)]),
        col([label("Canvas mode"), select([
          { value: "auto_capped_768", label: "Auto (capped 768)" },
          { value: "auto_no_downscale", label: "Auto (no downscale)" },
          { value: "manual", label: "Manual" },
        ], state.frCanvasMode || "auto_capped_768", (v) => { state.frCanvasMode = v; persist(); renderLeft(); })]),
      ]),
      state.frCanvasMode === "manual" ? row([
        col([label("Canvas width"), numberField(state.frCanvasWidth ?? 768, (v) => { state.frCanvasWidth = Math.round(v); persist(); }, 32)]),
        col([label("Canvas height"), numberField(state.frCanvasHeight ?? 768, (v) => { state.frCanvasHeight = Math.round(v); persist(); }, 32)]),
      ]) : null,
      row([
        col([label("Smooth window"), numberField(state.frSmoothWindow ?? 21, (v) => { state.frSmoothWindow = Math.max(1, Math.round(v)); persist(); }, 2)]),
      ]),
    ]));

    // ── denoise ────────────────────────────────────────────────────────────
    // Face Refine's own Turbo — the same choices as the main Turbo section (None / Turbo LoRA (Basic) / larryvrh / SLA), each
    // with its own LoRA, strength and steps, kept in fr* keys so the main render's Turbo is untouched.
    // availableLoras is otherwise only lazy-loaded by the H3 / LTX panels — Face Refine can be the first panel opened.
    if (!availableLoras.length && !frLoraFetchTried) { frLoraFetchTried = true; getModels().then((d) => { availableLoras = d.loras || []; renderLeft(); }).catch(() => {}); }
    const frLoraOpts = ["none", ...availableLoras.filter((x) => x !== "none")];
    const frMode = state.frTurboMode || "none";
    const frNote = (t: string) => el("div", { text: t, style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } });
    const frWarn = (t: string) => el("div", { text: t, style: { fontSize: "10px", color: C.warn } });
    leftPanel.appendChild(accordion("frdenoise", "Denoise", frMode !== "none" ? "Turbo" : `${state.frSteps ?? 8} steps`, () => {
      const frTurboRow: (Node | null)[] = [
        label("Turbo"),
        select(TURBO_MODES.filter((t) => t.key !== "anyflow2").map((t) => ({ value: t.key, label: t.label })), frMode, (v) => { state.frTurboMode = v; persist(); renderLeft(); }),
      ];
      const frNode = (TURBO_MODES.find((t) => t.key === frMode) as any)?.node;
      if (frNode && ctx.availability && Object.keys(ctx.availability).length && !ctx.availability[frNode]) {
        frTurboRow.push(el("div", { html: `⚠ <code>${frNode}</code> not installed — this option is skipped at run time.`, style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" } }));
      }
      if (frMode === "pdd") {
        frTurboRow.push(
          label("Turbo LoRA"),
          loraSelect(frLoraOpts, state.frPddFile || "none", (v) => { state.frPddFile = v; persist(); renderLeft(); }).el,
          row([
            col([label("steps"), numberField(Number(state.frPddNfe) || 8, (v) => { state.frPddNfe = String(Math.max(1, Math.round(v))); persist(); renderLeft(); }, 1)]),
            col([label("lora strength"), numberField(state.frPddLoraStrength ?? 1.0, (v) => { state.frPddLoraStrength = v; persist(); }, 0.05)]),
          ]));
        if (!state.frPddFile || state.frPddFile === "none") frTurboRow.push(frWarn("⚠ No turbo LoRA set — turbo is skipped."));
      } else if (frMode === "larryvrh") {
        frTurboRow.push(
          label("Turbo LoRA"),
          loraSelect(frLoraOpts, state.frTurboLora || "none", (v) => { state.frTurboLora = v; persist(); renderLeft(); }).el,
          row([
            col([label("strength"), numberField(state.frTurboLoraStrength ?? 1.0, (v) => { state.frTurboLoraStrength = v; persist(); }, 0.05)]),
            col([label("turbo steps"), numberField(state.frTurboSteps ?? 4, (v) => { state.frTurboSteps = Math.max(1, Math.round(v)); persist(); renderLeft(); }, 1)]),
          ]),
          checkboxRow("Low VRAM turbo load", !!state.frTurboLoraLowVram, (v) => { state.frTurboLoraLowVram = v; persist(); }));
        if (!state.frTurboLora || state.frTurboLora === "none") frTurboRow.push(frWarn("⚠ No turbo LoRA set — turbo is skipped."));
      } else if (frMode === "lightx2v") {
        frTurboRow.push(
          label("SLA turbo LoRA"),
          loraSelect(frLoraOpts, state.frSlaTurboLora || "none", (v) => { state.frSlaTurboLora = v; persist(); renderLeft(); }).el,
          row([
            col([label("strength"), numberField(state.frSlaTurboStrength ?? 1.0, (v) => { state.frSlaTurboStrength = v; persist(); }, 0.05)]),
            col([label("steps"), numberField(state.frSlaTurboSteps ?? 6, (v) => { state.frSlaTurboSteps = Math.max(1, Math.round(v)); persist(); renderLeft(); }, 1)]),
          ]),
          frNote("An ordinary LoRA distilled against the SLA kernel; H3 SLA Attention is applied with it."));
        if (!state.frSlaTurboLora || state.frSlaTurboLora === "none") frTurboRow.push(frWarn("⚠ No SLA turbo LoRA set — turbo is skipped."));
      }
      const frTurboSteps = frMode === "pdd" ? Number(state.frPddNfe) || 8
        : frMode === "larryvrh" ? state.frTurboSteps ?? 4 : frMode === "lightx2v" ? state.frSlaTurboSteps ?? 6 : null;
      const kids: (Node | null)[] = [row([col(frTurboRow)])];
      const stepsField = numberField(frMode !== "none" ? (frTurboSteps as number) : (state.frSteps ?? 8), (v) => { state.frSteps = Math.max(1, Math.round(v)); persist(); }, 1);
      if (frMode !== "none") { (stepsField as HTMLInputElement).disabled = true; stepsField.style.opacity = "0.5"; }
      kids.push(row([
        col([label(frMode !== "none" ? "Steps (set by Turbo)" : "Steps"), stepsField]),
        ...(frMode === "none" ? [col([label("Sampler"), select(SAMPLERS.map((s) => ({ value: s, label: s })), state.frSampler || "euler", (v) => { state.frSampler = v; persist(); })])] : []),
      ]));
      kids.push(row([
        col([label("Denoise strength"), numberField(state.frDenoise ?? 0.30, (v) => { state.frDenoise = Math.min(1, Math.max(0.01, v)); persist(); }, 0.01)]),
      ]));
      return kids;
    }));

    // ── Face LoRA (own list — e.g. a face-detail LoRA, never state.loras) ─────
    const loraOpts = ["none", ...availableLoras.filter((x) => x !== "none")];
    const frL: LtxLoraEntry[] = state.frLoras ||= [];
    const frLoraWrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } });
    const renderFrLoras = () => {
      clear(frLoraWrap);
      frL.forEach((l, i) => {
        const off = l.enabled === false;
        const lcard = el("div", { style: { border: `1px solid ${off ? C.dim : C.border}`, borderRadius: "6px", padding: "6px", display: "flex", flexDirection: "column", gap: "5px", opacity: off ? "0.55" : "1" } });
        const head = el("div", { style: { display: "flex", alignItems: "center", gap: "5px" } });
        const tog = el("button", {
          type: "button", text: off ? "OFF" : "ON",
          style: { flexShrink: "0", cursor: "pointer", fontFamily: "inherit", fontSize: "10px", padding: "3px 9px", borderRadius: "10px", border: "none", fontWeight: "700", background: off ? "#444" : BRAND, color: "#fff" },
          onclick: () => { l.enabled = off; persist(); renderFrLoras(); },
        });
        const strWrap = el("div", { style: { flexShrink: "0", width: "62px" } });
        strWrap.appendChild(numberField(l.strength ?? 1.0, (v) => { l.strength = v; persist(); }, 0.05));
        const del = el("button", {
          type: "button", text: "✕", title: "Remove",
          style: { flexShrink: "0", cursor: "pointer", background: "transparent", color: C.err, border: "none", fontSize: "11px", padding: "2px 4px" },
          onclick: () => { frL.splice(i, 1); persist(); renderFrLoras(); },
        });
        head.append(tog, el("div", { style: { flex: "1" } }), strWrap, del);
        const sel = loraSelect(loraOpts, l.name || "none", (v) => { l.name = v; persist(); });
        lcard.append(head, sel.el);
        frLoraWrap.appendChild(lcard);
      });
      const add = el("button", {
        type: "button", text: "+ Add LoRA",
        style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "5px 10px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` },
        onclick: () => { frL.push({ name: "none", strength: 1.0, enabled: true }); persist(); renderFrLoras(); },
      });
      frLoraWrap.appendChild(add);
      frLoraWrap.appendChild(el("div", { text: "Applied on top of the model this run uses — e.g. a face-detail LoRA. Separate from the main H3 LoRA list.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }));
    };
    renderFrLoras();
    const frLoraOn = frL.filter((l) => l?.name && l.name !== "none" && l.enabled !== false).length;
    leftPanel.appendChild(accordion("frlora", "Face LoRA", frLoraOn ? `${frLoraOn} on` : "OFF", () => [frLoraWrap]));

    // ── stitch ─────────────────────────────────────────────────────────────
    leftPanel.appendChild(accordion("frstitch", "Stitch", state.frPasteRegion || "face_only", () => [
      row([
        col([label("Paste region"), select([
          { value: "face_only", label: "Face only" },
          { value: "face_ellipse", label: "Face (ellipse)" },
          { value: "full_crop", label: "Full crop" },
        ], state.frPasteRegion || "face_only", (v) => { state.frPasteRegion = v; persist(); })]),
        col([label("Blend"), numberField(state.frBlend ?? 1.0, (v) => { state.frBlend = Math.min(1, Math.max(0, v)); persist(); }, 0.05)]),
      ]),
    ]));

    leftOuter.appendChild(seedGenWrap);
  }

  // No local backend, so no scan: stop the source on a frame and click the face (node SPEC_RELAY_FACEREFINE_RH).
  async function openFaceClickModal() {
    if (!state.frSource) { showPopup("Pick a source clip first.", true); return; }
    const source = state.frSource;
    let info: any;
    try { info = await getVideoInfo(source, "", "input"); } catch (e: any) { showPopup(e.message, true); return; }
    const skip = Math.round((state.frStart || 0) * FPS), cap = Math.round((state.frLength || 0) * FPS);
    const fps = skip || cap ? FPS : info.fps || 24; // a range is loaded at 24 fps; frames count from its start
    const total = skip || cap ? Math.round(((info.frames || 0) / (info.fps || 24)) * FPS) : info.frames || 0;
    let pick = state.frClick ? { ...state.frClick } : null;

    const video = el("video", {
      src: `${comfyApi.base}/view?filename=${encodeURIComponent(source)}&type=input`, muted: true, preload: "auto", playsInline: true,
      style: { width: "100%", maxHeight: "60vh", objectFit: "contain", background: "#000", display: "block", cursor: "crosshair" },
    }) as HTMLVideoElement;
    const marker = el("div", { style: { position: "absolute", width: "26px", height: "26px", margin: "-13px 0 0 -13px", border: `3px solid ${BRAND}`, borderRadius: "50%", boxShadow: "0 0 0 2px #000", pointerEvents: "none", display: "none" } });
    const seek = el("input", { type: "range", min: "0", max: "0", step: String(1 / fps), value: "0", style: { flex: "1" } }) as HTMLInputElement;
    const note = el("div", { style: { fontSize: "11px", color: C.muted } });
    const frameNow = () => Math.max(0, Math.min(Math.round(video.currentTime * fps), (total || Infinity) - 1)) - skip;
    const inRange = () => frameNow() >= 0 && (!cap || frameNow() < cap);
    // where the picture sits inside the element (letterbox left out)
    const picture = () => {
      const w = video.videoWidth || 1, h = video.videoHeight || 1;
      const k = Math.min(video.clientWidth / w, video.clientHeight / h) || 1;
      return { k, left: (video.clientWidth - w * k) / 2, top: (video.clientHeight - h * k) / 2, w, h };
    };
    const draw = () => {
      const show = !!pick && pick.frame === frameNow();
      marker.style.display = show ? "block" : "none";
      if (show) { const p = picture(); marker.style.left = `${p.left + pick!.x * p.k}px`; marker.style.top = `${p.top + pick!.y * p.k}px`; }
      note.textContent = (inRange() ? `frame ${frameNow()}` : "outside the range to refine") + (pick ? ` · selected: x ${pick.x}, y ${pick.y} on frame ${pick.frame}` : " · pause where the face is clear, then click it");
    };
    const playBtn = button("▶", () => { if (video.paused) void video.play(); else video.pause(); });
    video.addEventListener("play", () => { playBtn.textContent = "⏸"; });
    video.addEventListener("pause", () => { playBtn.textContent = "▶"; draw(); });
    video.addEventListener("loadedmetadata", () => { seek.max = String(video.duration || 0); video.currentTime = (skip + (pick?.frame || 0)) / fps; draw(); });
    video.addEventListener("timeupdate", () => { seek.value = String(video.currentTime); draw(); });
    video.addEventListener("seeked", draw);
    seek.addEventListener("input", () => { video.pause(); video.currentTime = Number(seek.value); });
    video.addEventListener("click", (e: MouseEvent) => {
      video.pause();
      const p = picture(), r = video.getBoundingClientRect();
      const k = r.width / video.clientWidth || 1; // the page may be zoomed
      const x = ((e.clientX - r.left) / k - p.left) / p.k, y = ((e.clientY - r.top) / k - p.top) / p.k;
      if (x < 0 || y < 0 || x > p.w || y > p.h) return;
      if (!inRange()) { showPopup("Click inside the range set by Start / Length.", true); return; }
      pick = { x: Math.round(x), y: Math.round(y), frame: frameNow() };
      draw();
    });

    const overlay = el("div", { style: { position: "fixed", inset: "0", background: "rgba(0,0,0,0.75)", zIndex: "100060", display: "flex", alignItems: "center", justifyContent: "center", padding: "12px" } });
    const use = button("Use this face", () => {
      if (!pick) { showPopup("Click a face first.", true); return; }
      state.frClick = pick; persist(); video.pause(); overlay.remove(); renderLeft();
    });
    overlay.append(el("div", { style: { background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "10px", width: "min(900px, 100%)", maxHeight: "92vh", overflowY: "auto", padding: "12px", display: "flex", flexDirection: "column", gap: "8px", boxSizing: "border-box" } }, [
      el("div", { text: "Click a face", style: { fontSize: "14px", fontWeight: "700", color: C.text } }),
      el("div", { style: { position: "relative" } }, [video, marker]),
      el("div", { style: { display: "flex", gap: "8px", alignItems: "center" } }, [playBtn, seek]),
      note,
      el("div", { style: { display: "flex", gap: "8px", justifyContent: "flex-end" } }, [button("Cancel", () => { video.pause(); overlay.remove(); }), use]),
    ]));
    document.body.appendChild(overlay);
  }

  // Pick Faces modal — mirrors one_node_minimax_h3.js openFacePickModal (node 1978-2234).
  // Scans the source clip once via /h3_facerefine/scan, then lets the user pick the subject
  // face(s): a single-shot clip gets an ORDERED multi-click chain (each click chains another
  // H3 Face Refine pass over the previous pass's own output — runFaceRefine below); a
  // multi-shot (cut-detected) clip gets one face pick per shot instead.
  async function openFacePickModal() {
    if (!state.frSource) { showPopup("Pick a source clip first.", true); return; }
    if (running) { showPopup("A render is already running — wait for it to finish before scanning for faces.", true); return; }

    const overlay = el("div", { style: {
      position: "fixed", inset: "0", background: "rgba(0,0,0,0.75)", zIndex: "100060",
      display: "flex", alignItems: "center", justifyContent: "center", padding: "20px",
    } });
    const modal = el("div", { style: {
      background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "10px",
      width: "min(900px, 100%)", maxHeight: "90vh", overflowY: "auto", padding: "16px",
      display: "flex", flexDirection: "column", gap: "12px", boxSizing: "border-box",
    } });
    const title = el("div", { text: "Pick Faces", style: { fontSize: "14px", fontWeight: "700", color: C.text } });
    // The scan is one blocking request with nothing to show yet — same big-centered-purple
    // treatment as the main render's own pre-sampling banner, then drops back to small/muted
    // once real content (shot cards, or an error) has something to show.
    const status = el("div", { text: "🔍 Scanning the clip for faces and cuts…", style: {
      fontSize: "18px", fontWeight: "700", color: "#b57bff", textAlign: "center",
      padding: "24px 16px", textShadow: "0 0 12px rgba(181,123,255,0.5)",
    } });
    const scanningStyle = () => {
      status.style.fontSize = "12px"; status.style.fontWeight = "400";
      status.style.color = C.muted; status.style.textAlign = "left";
      status.style.padding = "0"; status.style.textShadow = "none";
    };
    const capWarn = el("div", { style: { fontSize: "11px", color: C.warn, display: "none" } });
    const cardsWrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "12px" } });
    const closeBtn = button("✕ Cancel", () => overlay.remove(), "default");
    const useBtn = button("✓ Use these", () => {}, "primary");
    useBtn.disabled = true; useBtn.style.opacity = "0.5";
    const footer = el("div", { style: { display: "flex", gap: "8px", justifyContent: "flex-end" } }, [closeBtn, useBtn]);
    modal.append(title, status, capWarn, cardsWrap, footer);
    overlay.appendChild(modal);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);

    let shots: any[] = [];
    const picks: (number | null)[] = [];   // per-shot single chosen face index (multi-shot path); -1 = "not in this shot"; null = unanswered
    const order: number[] = [];            // single-shot path: ORDERED list of face indices to chain through — §12

    // /h3_facerefine/scan decodes the WHOLE clip into memory up front (same class of issue
    // the gallery's chunked post-process already works around) — CPU+RAM, not GPU/VRAM, so a
    // long/large clip can exhaust system RAM and hang the whole ComfyUI process rather than
    // erroring cleanly. Cap frame_load_cap with the same byte-budget formula used for gallery
    // post-process chunking (1.25 GB / (w*h*16), clamped 8..240) so a long clip only scans its
    // opening window instead of loading everything.
    let scanFrameCap = 0;
    try {
      const info = await getVideoInfo(state.frSource, "", "input");
      const totalFrames = info.frames || 0;
      const perFrameBytes = Math.max(1, (info.width || 0) * (info.height || 0) * 16);
      const budgetFrames = Math.max(8, Math.min(240, Math.floor((1.25 * 1024 ** 3) / perFrameBytes)));
      if (totalFrames > budgetFrames) scanFrameCap = budgetFrames;
    } catch { /* video_info unavailable — scan uncapped, same as before */ }

    try {
      const d = await scanFaceRefine({
        video: state.frSource, detector: state.faceDetector, confidence: state.frConfidence ?? 0.35,
        cut_detection: state.frCutDetection ? "auto (pyscenedetect)" : "none",
        cut_threshold: state.frCutThreshold ?? 3.0,
        skip_first_frames: Math.round((state.frStart || 0) * FPS),
        // the smaller non-zero of the memory cap and the range
        frame_load_cap: Math.min(...[scanFrameCap, Math.round((state.frLength || 0) * FPS)].filter(Boolean), 100000) % 100000,
      });
      scanningStyle();
      if (scanFrameCap) {
        capWarn.textContent = `⚠ Large clip — scan capped to the first ${scanFrameCap} frames to avoid exhausting RAM. Cuts after that point won't show up here.`;
        capWarn.style.display = "";
      }
      shots = d.shots || [];
      if (!shots.length) throw new Error("No shots found.");

      if (shots.length === 1) {
        // ── single-shot clip: pick MULTIPLE faces, in the order to chain them ──
        // Each pick becomes its own H3 Face Refine pass over the PREVIOUS pass's own output
        // (runFaceRefine's chain loop) — "5 faces found, only 3/5/7 in this order" is exactly
        // clicking them in that order here.
        const shot = shots[0];
        status.textContent = `${shot.faces} face(s) found — click them in the order to refine (skip anyone you don't want).`;
        const imgWrap = el("div", { style: { position: "relative", width: "100%", background: "#000", borderRadius: "6px", overflow: "hidden" } });
        const chipsWrap = el("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap" } });
        const orderLine = el("div", { style: { fontSize: "11px", color: C.muted } });

        function renderChips() {
          clear(chipsWrap);
          for (let fi = 0; fi < shot.faces; fi++) {
            const pos = order.indexOf(fi);
            const on = pos >= 0;
            const chip = el("button", { type: "button", text: on ? `${fi} (${pos + 1})` : String(fi), style: {
              minWidth: "34px", height: "26px", borderRadius: "13px", cursor: "pointer", fontSize: "11px",
              padding: "0 8px", border: `1px solid ${on ? BRAND : C.border}`, background: on ? BRAND : C.bg2,
              color: on ? "#fff" : C.text,
            } });
            chip.addEventListener("click", () => {
              const p = order.indexOf(fi);
              if (p >= 0) order.splice(p, 1); else order.push(fi);
              renderChips(); renderBoxes();
            });
            chipsWrap.appendChild(chip);
          }
          orderLine.textContent = order.length
            ? `Order: ${order.join(" → ")} (${order.length} pass${order.length > 1 ? "es" : ""})` : "Nothing picked yet.";
          useBtn.disabled = order.length === 0;
          useBtn.style.opacity = useBtn.disabled ? "0.5" : "1";
        }
        function renderBoxes() {
          clear(imgWrap);
          if (!shot.jpg) {
            imgWrap.appendChild(el("div", { text: "no face found", style: { color: C.muted, fontSize: "11px", padding: "24px", textAlign: "center" } }));
            return;
          }
          imgWrap.appendChild(el("img", { src: `data:image/jpeg;base64,${shot.jpg}`, style: { width: "100%", display: "block" } }));
          (shot.boxes || []).forEach((b: number[], fi: number) => {
            const [x0, y0, x1, y1] = b;
            const pos = order.indexOf(fi);
            const on = pos >= 0;
            const box = el("div", { title: `Face ${fi}`, style: {
              position: "absolute", left: `${x0 * 100}%`, top: `${y0 * 100}%`,
              width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%`,
              border: `2px solid ${on ? BRAND : "rgba(255,255,255,0.7)"}`, borderRadius: "3px",
              cursor: "pointer", boxSizing: "border-box",
            } });
            if (on) box.appendChild(el("div", { text: String(pos + 1), style: {
              position: "absolute", top: "-9px", left: "-9px", width: "18px", height: "18px",
              borderRadius: "9px", background: BRAND, color: "#fff", fontSize: "10px",
              display: "flex", alignItems: "center", justifyContent: "center", fontWeight: "700",
            } }));
            box.addEventListener("click", () => {
              const p = order.indexOf(fi);
              if (p >= 0) order.splice(p, 1); else order.push(fi);
              renderChips(); renderBoxes();
            });
            imgWrap.appendChild(box);
          });
        }
        renderBoxes(); renderChips();
        cardsWrap.appendChild(el("div", { style: { border: `1px solid ${C.border}`, borderRadius: "8px", padding: "8px", display: "flex", flexDirection: "column", gap: "6px" } }, [imgWrap, chipsWrap, orderLine]));
      } else {
        // ── multiple shots (cuts): one subject per shot, no cross-person chain ──
        status.textContent = `${shots.length} shot(s) found${d.cached ? " (cached scan)" : ""} — click a face per shot.`;
        const prior = String(state.frConfirmedPick || "").split(",").map((s) => parseInt(s.trim(), 10));
        const priorValid = prior.length === shots.length && prior.every((n) => !Number.isNaN(n));

        shots.forEach((shot, i) => {
          picks[i] = priorValid ? prior[i] : null;
          const card = el("div", { style: { border: `1px solid ${C.border}`, borderRadius: "8px", padding: "8px", display: "flex", flexDirection: "column", gap: "6px" } });
          const imgWrap = el("div", { style: { position: "relative", width: "100%", background: "#000", borderRadius: "6px", overflow: "hidden" } });
          const chipsWrap = el("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap" } });

          function renderChips() {
            clear(chipsWrap);
            for (let fi = 0; fi < shot.faces; fi++) {
              const on = picks[i] === fi;
              const chip = el("button", { type: "button", text: String(fi), style: {
                width: "26px", height: "26px", borderRadius: "13px", cursor: "pointer", fontSize: "11px",
                border: `1px solid ${on ? BRAND : C.border}`, background: on ? BRAND : C.bg2,
                color: on ? "#fff" : C.text,
              } });
              chip.addEventListener("click", () => { picks[i] = fi; renderChips(); renderBoxes(); });
              chipsWrap.appendChild(chip);
            }
            const noneOn = picks[i] === -1;
            const noneChip = el("button", { type: "button", text: "not in this shot", style: {
              padding: "4px 8px", borderRadius: "6px", cursor: "pointer", fontSize: "11px",
              border: `1px solid ${noneOn ? BRAND : C.border}`, background: noneOn ? BRAND : C.bg2,
              color: noneOn ? "#fff" : C.text,
            } });
            noneChip.addEventListener("click", () => { picks[i] = -1; renderChips(); renderBoxes(); });
            chipsWrap.appendChild(noneChip);
            useBtn.disabled = picks.some((p) => p == null);
            useBtn.style.opacity = useBtn.disabled ? "0.5" : "1";
          }

          function renderBoxes() {
            clear(imgWrap);
            if (!shot.jpg) {
              imgWrap.appendChild(el("div", { text: "no face found in this shot", style: { color: C.muted, fontSize: "11px", padding: "24px", textAlign: "center" } }));
              return;
            }
            imgWrap.appendChild(el("img", { src: `data:image/jpeg;base64,${shot.jpg}`, style: { width: "100%", display: "block" } }));
            (shot.boxes || []).forEach((b: number[], fi: number) => {
              const [x0, y0, x1, y1] = b;
              const on = picks[i] === fi;
              const box = el("div", { title: `Face ${fi}`, style: {
                position: "absolute", left: `${x0 * 100}%`, top: `${y0 * 100}%`,
                width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%`,
                border: `2px solid ${on ? BRAND : "rgba(255,255,255,0.7)"}`, borderRadius: "3px",
                cursor: "pointer", boxSizing: "border-box",
              } });
              box.addEventListener("click", () => { picks[i] = fi; renderChips(); renderBoxes(); });
              imgWrap.appendChild(box);
            });
          }

          renderBoxes(); renderChips();
          card.append(
            el("div", { text: `Shot ${i + 1} — frame ${shot.frame} — ${shot.faces} face(s) detected`, style: { fontSize: "11px", color: C.muted } }),
            imgWrap, chipsWrap,
          );
          cardsWrap.appendChild(card);
        });
        useBtn.disabled = picks.some((p) => p == null);
        useBtn.style.opacity = useBtn.disabled ? "0.5" : "1";
      }
    } catch (e: any) {
      scanningStyle();
      status.textContent = `Error: ${e.message}`;
      status.style.color = C.warn;
    }

    useBtn.addEventListener("click", () => {
      if (shots.length === 1) {
        if (!order.length) return;
        state.frChainPicks = order.slice();
        state.frConfirmedPick = String(order[0]);
        persist();
        overlay.remove();
        showPopup(`Face picks saved — ${order.length} pass${order.length > 1 ? "es" : ""} queued.`, false);
      } else {
        if (picks.some((p) => p == null)) return;
        state.frChainPicks = [];
        state.frConfirmedPick = picks.join(",");
        persist();
        overlay.remove();
        showPopup(`Face picks saved — ${shots.length} shot(s).`, false);
      }
      renderLeft();
    });
  }

  // Face Refine run — mirrors one_node_minimax_h3.js runFaceRefine (node 3885-4000). Single
  // queue, no pre-planned segmentation (unlike LTX Upscale — the frame count here is unknown
  // until the tracker actually runs, so there's nothing to segment-plan up front). A manual
  // multi-face pick (frChainPicks.length > 1) chains that many H3 Face Refine passes, each one
  // over the PREVIOUS pass's own queued output; only the last pass's output is saved to the
  // gallery, with the full pick order recorded in its meta.
  // The models are prompted in English. A field that was last edited in Korean (or has Korean typed into its
  // English text) is translated first; the Korean stays as the field's Korean view. `scope` picks the fields
  // the run reads. Throws when the translation fails, which stops the run.
  async function ensureEnglishPrompts(scope: "video" | "image" | "charsheet" | "ltx" | "face" = "video") {
    const jobs: [any, string][] = [];
    if (scope === "video") {
      jobs.push([state, "promptHeader"], [state, "promptFooter"]);
      state.prompts.forEach((raw: any, i: number) => {
        const p: any = (state.prompts[i] = (typeof raw === "string" ? { text: raw, firstFrame: "", enabled: true } : raw));
        if (promptEnabled(p)) jobs.push([p, "text"], [p, "header"], [p, "footer"]);
      });
    } else {
      const key = { image: "imgPrompt", charsheet: "charSheetPrompt", ltx: "ltxPrompt", face: "frPrompt" }[scope];
      if (key) jobs.push([state, key]);
    }
    const need = getUseKo("minimax_h3") ? jobs.filter(([obj, key]) => fieldNeedsEnglish(obj, key)) : [];
    if (!need.length) return;
    const llm = translateLlm(), protect = h3ProtectWords(state);
    for (let n = 0; n < need.length; n++) {
      setStatus(`Translating Korean prompt ${n + 1}/${need.length} to English…`);
      await ensureEnglish(need[n][0], need[n][1], llm, { protect });
    }
    persist();
    renderPrompts();
    setStatus("");
  }

  async function runFaceRefine() {
    if (running) return;
    if (!faceRefineReady(state)) { showPopup("Set a face detector in ⚙ Settings → Models first — missing: " + faceRefineMissing(state).join(", "), true); return; }
    if (!state.frSource) { showPopup("Pick a source clip (gallery) or upload a video.", true); return; }
    const noLocal = localDead();
    if (state.frSelect === "manual" && noLocal && !state.frClick) { showPopup("Click a face in the video first.", true); return; }
    if (state.frSelect === "manual" && !noLocal && !String(state.frConfirmedPick || "").trim() && !(state.frChainPicks || []).length) {
      showPopup("Select is Manual but no face has been picked yet.", true); return;
    }
    try { await ensureEnglishPrompts("face"); } catch (e: any) { showPopup(e.message, true); return; }

    if (state.seedMode === "randomize") { state.seed = randomSeed(); seedInput.value = String(state.seed); }
    else if (state.seedMode === "increment") { state.seed = (state.seed || 0) + 1; seedInput.value = String(state.seed); }
    else if (state.seedMode === "decrement") { state.seed = Math.max(0, (state.seed || 0) - 1); seedInput.value = String(state.seed); }
    persist();
    const rs: MinimaxState = JSON.parse(JSON.stringify(state));
    rs.seedMode = "fixed"; // the reroll above already picked the seed; the graph must use the one on screen
    const click = noLocal && rs.frSelect === "manual" ? rs.frClick : null;
    const rh = rhOn("minimax_h3"); // the switch as it is now, for every pass
    cloudIds.clear();
    const chain = !click && rs.frSelect === "manual" && Array.isArray(rs.frChainPicks) && rs.frChainPicks.length > 1
      ? rs.frChainPicks : null;

    running = true; stopRequested = false;
    genBtn.disabled = true; genBtn.textContent = "⏳ Face Refine…";
    setLeftLocked(true);
    resetPreview(); barInner.style.width = "0%";
    startClock();
    keepTabAlive(true);
    let out: any = null;
    try {
      if (!ctx.availability || !Object.keys(ctx.availability).length) {
        const av = await getNodeAvailability();
        ctx.availability = av.available || {}; ctx.availabilityInfo = av;
      }

      let sourceFile = rs.frSource;
      let lastMeta: any = null;
      const steps = chain || [null as number | null]; // null = single-subject run, uses rs.frConfirmedPick as-is

      for (let i = 0; i < steps.length; i++) {
        if (stopRequested) throw new Error("Stopped.");
        const passLabel = chain ? ` — pass ${i + 1}/${chain.length} (face ${chain[i]})` : "";
        setStatus(`Face Refine${passLabel} · queued (tracking + per-frame img2img)`);
        // Detection/tracking runs before sampling and streams nothing of its own — show the
        // big centered banner for that silent stretch, cleared by either a live preview frame
        // or the first numeric step callback (both wired above).
        placeholder.style.display = "none";
        frDetectBanner.style.display = "flex";
        samplingActive = true;
        applyPreviewOffState();

        const built = buildFaceRefineGraph(i ? { ...rs, frStart: 0, frLength: 0 } : rs, ctx.availability, { // pass 2+ reads the cut result
          nodeId: instanceId, sourceFile, promptText: rs.frPrompt, seed: rs.seed,
          refImages: rs.refImages,
          confirmedPickOverride: chain ? String(chain[i]) : undefined,
          click,
        });
        lastMeta = built.meta;
        let r;
        try {
          r = await queuePrompt(built.graph, {
            rh,
            onQueued: (id) => { cloudIds.add(id); if (stopRequested) interrupt(id); },
            onProgress: (v, m) => {
              setStepProgress(chain ? (i + (v || 0) / (m || 1)) : v, chain ? chain.length : m);
              setStatus(`Face Refine${passLabel} · step ${v}/${m}`);
            },
            samplerNode: "MM:sampler",
          });
        } finally {
          samplingActive = false;
          frDetectBanner.style.display = "none";
        }
        out = firstOutput(r.byNode, "FR:save");
        if (!out) throw new Error(`Face Refine${passLabel} produced no output.`);

        // Not the last pass: this pass's own output becomes the next pass's source — copy to
        // input/ so the next VHS_LoadVideo/H3FaceSelect can read it, then delete this scratch
        // output (same pattern LTX Upscale's own segment loop uses) — otherwise every
        // intermediate pass's file sits in output/ forever as its own untagged clip.
        if (i < steps.length - 1) {
          const prevOut = out;
          sourceFile = await copyOutputToInput(out.filename, out.subfolder || "", "output");
          try { await deleteVideo(prevOut.filename, prevOut.subfolder || ""); } catch {}
          try { await freeMemory(); } catch {}
        }
      }
      if (!out) throw new Error("Face Refine produced no output.");

      const clipMeta: any = {
        v: 1, prompt: String(rs.frPrompt || ""), mode: "facerefine",
        source: rs.frSource, sourceKind: rs.frSourceKind,
        faceRefine: {
          select: rs.frSelect, detector: rs.faceDetector, cropFactor: rs.frCropFactor,
          canvasMode: rs.frCanvasMode, denoise: rs.frDenoise,
          turboMode: lastMeta?.turboMode, loras: lastMeta?.loras || [],
          // Records the full chain order (not just the last pass's own single pick) so a
          // later Reuse/inspection can see every subject this clip's passes ran through.
          ...(chain ? { chainPicks: chain } : {}),
        },
        steps: lastMeta?.steps, seed: lastMeta?.seed,
        elapsedSec: (Date.now() - runStart) / 1000,
      };
      await reconcileGeometry(clipMeta, out);
      saveMeta(out.filename, out.subfolder || "", clipMeta);

      // a refined range goes back into the whole clip; both files stay in the gallery
      if (rs.frStart || rs.frLength) {
        setStatus("Face Refine · putting the range back into the clip…");
        let res: any;
        try {
          res = await (await comfyApi.fetchApi("/minimax_h3_one/splice", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ source: rs.frSource, clip: out, fps: FPS,
              start_frame: Math.round((rs.frStart || 0) * FPS), frames: Math.round((rs.frLength || 0) * FPS) }) })).json();
        } catch (e: any) { res = { ok: false, error: e.message }; }
        if (!res.ok) showPopup(`The refined range is saved, but joining it back failed: ${res.error}`, true);
        else if (!res.skipped) {
          out = { filename: res.filename, subfolder: res.subfolder, type: "output" };
          saveMeta(out.filename, out.subfolder, { ...clipMeta, range: { start: rs.frStart || 0, length: rs.frLength || 0 } });
        }
      }

      const url = outputViewUrl(out.filename, out.subfolder || "", out.type || "output");
      showResultVideo(url);
      badge.classList.remove("hidden");
      badge.textContent = "FACE REFINED";
      setStatus(`Done — ${out.filename}`);
      barInner.style.width = "100%";
      try { refreshGallery(); } catch {}
    } catch (e: any) {
      if (e.message === "Stopped.") {
        setStatus("Stopped.");
      } else {
        const why = explainGenerationError(e.message);
        setStatus(why ? `Error: ${why}` : `Error: ${e.message}`);
        showPopup(why || e.message, true);
      }
    } finally {
      frDetectBanner.style.display = "none";
      samplingActive = false;
      try { await freeMemory(); } catch {}
      running = false; stopRequested = false;
      genBtn.disabled = false; genBtn.textContent = "▶ Generate";
      placeholder.innerHTML = "▶ Generate to render the first clip<br><span style='font-size:10px'>live sampling frames appear here</span>";
      setLeftLocked(false);
      stopClock();
      keepTabAlive(false);
    }
  }

  // Shows a finished (or preview) Image Generator still in the preview box, same slot the
  // live-sampling frames already use (previewImg) — a still result has no video to play, so
  // this is showResultVideo()'s image-only sibling rather than a variant of it.
  function showResultImage(url: string, opts: { cache?: boolean } = {}) {
    lastResultURL = url;
    if (opts.cache !== false) modeResultCache.set(resultModeKey(), { kind: "image", url });
    placeholder.style.display = "none";
    previewOffMsg.classList.add("hidden");
    try { previewVid.pause(); } catch {}
    previewVid.style.display = "none";
    try { resultVid.pause(); } catch {}
    resultVid.style.display = "none";
    previewImg.src = url;
    previewImg.style.display = "block";
    badge.classList.remove("hidden");
    lastCompareSource = null;
    fsBtn.classList.remove("hidden");
    compareBtn.classList.add("hidden");
    sendR2iBtn.classList.add("hidden");
    assetBtn.style.display = "none";
  }

  // ── Image Generator mode (generationMode "imagegen") ───────────────────────────────────
  // Not a separate image model — the same H3 fl2va/ref2va pipeline read back as a still.
  // t2i/ref2i are implemented here; Character Sheet ships in a follow-up pass (its own
  // render+grid-assembly loop and editor modal are a large separate feature — see
  // graphBuilder.ts's buildCharacterSheetVideoGraph/buildCharacterSheetGridGraph, already
  // ported and ready for that follow-up to wire up).
  function renderImageGenPrompt() {
    promptList.innerHTML = "";
    promptCount.textContent = "";
    const isCharSheet = state.imageGenMode === "charsheet";
    if (isCharSheet && !state.charSheetPrompt) { state.charSheetPrompt = CHARSHEET_PROMPT_TEMPLATE; persist(); }
    const ta = el("textarea", {
      placeholder: "Describe the image…",
      style: { minHeight: "120px", width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "8px", fontSize: "12px", fontFamily: "inherit", outline: "none", resize: "vertical" },
    }) as HTMLTextAreaElement;
    ta.value = isCharSheet ? (state.charSheetPrompt || "") : (state.imgPrompt || "");
    // "@" lists the R2I Asset Library references (nothing for files / T2I)
    if (!isCharSheet) attachAtComplete(ta, async () => {
      const ref = state.imageGenMode === "ref2i" ? imageLibraryRef(state) : null;
      return ref ? ((await libraryContextCached(ref))?.items || []) : [];
    });
    ta.addEventListener("input", () => {
      if (isCharSheet) state.charSheetPrompt = ta.value; else state.imgPrompt = ta.value;
      persist(); cameraCtl?.refresh();
    });
    ta.addEventListener("focus", () => (ta.style.borderColor = BRAND));
    ta.addEventListener("blur", () => (ta.style.borderColor = C.border));
    // KO / EN button: the English text is what the model gets, the Korean one is its view
    const bil = attachBilingual(ta, { target: () => state, key: isCharSheet ? "charSheetPrompt" : "imgPrompt", persist, protect: () => h3ProtectWords(state), onError: (m) => showPopup(m, true) });
    promptList.style.gap = "6px";
    promptList.append(bil.el);
    imgInlineBil = isCharSheet ? null : bil;
  }

  // Image Generator's Turbo LoRA (T2I/Ref2I) and Character Sheet's Post finish settings
  // remember the LAST SET VALUE as an install-wide default — same persist pattern as the
  // main pipeline's own turboLora (saveConfig with a single-key patch, fire-and-forget).
  // Node parity: rememberLora (hoisted to top-level in node one_node_minimax_h3.js so
  // renderImageGenLeft can use it too — here it is its own small helper for the same reason).
  function rememberImgConfig(patch: Record<string, any>) {
    persist();
    saveConfig(patch).catch(() => {});
  }

  function renderImageGenLeft() {
    setLeftLocked(false);
    leftPanel.innerHTML = "";
    const subMode = state.imageGenMode || "t2i";

    leftPanel.appendChild(panel([
      label("Image Generator mode"),
      modeBar(IMAGE_GEN_MODES.map((m) => ({ key: m.key, label: m.label })), subMode, (v) => {
        state.imageGenMode = v; persist(); try { imgPromptEditOv.syncFormat(); } catch {} renderLeft(); renderPrompts(); restoreModeResult();
      }),
    ]));
    if (cameraCtl) { leftPanel.appendChild(cameraCtl.panel); cameraCtl.refresh(); }

    // R2I: Source = Files / Gallery (the slots below) or Asset Library (assets / a project; @tokens in the
    // prompt become <Picture N> at Generate). Character Sheet keeps the file slots only (node v1.61.0).
    if (subMode === "ref2i") {
      const useLib = state.imgRefSource === "library";
      const kids: any[] = [label("Reference Images"), sourceToggle(useLib ? "library" : "files", (src: string) => {
        state.imgRefSource = src as any;
        if (src === "library" && !state.imgAssetRef) state.imgAssetRef = emptyAssetRef() as any;
        persist(); renderLeft(); imgPromptEditOv.refreshRefs?.();
      })];
      if (useLib) {
        kids.push(mountLibraryRefs({
          mode: "reference", collapsibleReport: true,   // the Load result box folds away (narrow left menu)
          note: "Images only, up to 9 pictures. Name them in the prompt with their @token (type @); they become <Picture N> at Generate. The file slots are not used.",
          getRef: () => state.imgAssetRef || (state.imgAssetRef = emptyAssetRef() as any),
          getPrompt: () => state.imgPrompt || "",
          onChange: (ref: any) => { state.imgAssetRef = (normalizeAssetRef(ref) || emptyAssetRef()) as any; persist(); imgPromptEditOv.refreshRefs?.(); },
        }).el);
        kids.push(row([col([label("Reference size"), select(
          [{ value: "match", label: "match — scale to output area (faster)" },
           { value: "max", label: "max — 2048px short edge (best identity, slower)" }],
          state.imgRefImageSize || "max", (v) => { state.imgRefImageSize = v; persist(); })])]));
      }
      leftPanel.appendChild(panel(kids));
    }
    if (subMode === "ref2i" && state.imgRefSource !== "library") {
      leftPanel.appendChild(panel([
        label("Reference images (up to 9)"),
        (() => {
          const wrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } });
          const refs = (state.imgRefImages || []).slice(0, 9);
          const slotsWrap = el("div", { style: { display: "flex", flexWrap: "wrap", gap: "6px" } });
          refs.forEach((name, i) => {
            const handle = imageSlot(`Ref ${i + 1}`, name, (v) => {
              const list = (state.imgRefImages || []).slice();
              if (v) list[i] = v; else list.splice(i, 1);
              state.imgRefImages = list.filter(Boolean).slice(0, 9);
              persist(); renderLeft();
            }, { box: 64 });
            slotsWrap.appendChild(handle.el);
          });
          if (refs.length < 9) {
            const addHandle = imageSlot("Add", null, (v) => {
              if (!v) return;
              const list = (state.imgRefImages || []).slice();
              list.push(v);
              state.imgRefImages = list.slice(0, 9);
              persist(); renderLeft();
            }, { box: 64 });
            slotsWrap.appendChild(addHandle.el);
          }
          wrap.appendChild(slotsWrap);
          wrap.appendChild(row([col([label("Ref image size"), select(
            [{ value: "max", label: "Max" }, { value: "match", label: "Match" }],
            state.imgRefImageSize || "max", (v) => { state.imgRefImageSize = v; persist(); })])]));
          return wrap;
        })(),
      ]));
    }

    const imgResInfo = el("div", { style: { fontSize: "11px", color: C.muted, lineHeight: "1.5" } });
    // T2I/R2I keep their own MP, counted as 1024x1024 like ComfyUI's ResolutionSelector (16 → 4096x4096)
    const sheet = state.imageGenMode === "charsheet";
    const mpKey = sheet ? "imgFinalMp" : "imgOfficialMp";
    const mpVal = () => state[mpKey] ?? (sheet ? 1.0 : 16);
    const updateImgRes = () => {
      const r = resolveResolution(state.imgAspect || "2:3 Portrait", mpVal() * (sheet ? 1 : 1.048576));
      imgResInfo.textContent = `→ ${r.width} × ${r.height} px (${(r.width * r.height / 1e6).toFixed(2)} MP, multiples of 32)`;
    };
    updateImgRes();
    leftPanel.appendChild(panel([
      label("Resolution"),
      row([col([label("Aspect"), select(ASPECTS.map((a) => ({ value: a.label, label: a.label })), state.imgAspect || "2:3 Portrait", (v) => { state.imgAspect = v; persist(); updateImgRes(); })])]),
      row([
        col([label("MP"), numberField(mpVal(), (v) => { state[mpKey] = Math.max(0.1, v); persist(); updateImgRes(); }, 0.1)]),
      ]),
      imgResInfo,
    ]));

    leftPanel.appendChild(panel([mountImgLoraPanel()]));

    // Latent — T2I/Ref2I only (same as the node). Basic = 8-frame clip latent read back as a
    // still; Fizgig = ComfyUI-Fizgig-H3-Still's one-frame latent + its own decode, one pass.
    if (false) {   // legacy video-pipeline Latent choice — T2I / Ref2I now use the official MiniMax H3 Image nodes
      const fizgigOn = state.imgLatentMode === "fizgig";
      leftPanel.appendChild(panel([
        label("Latent"),
        row([col([label("Latent"), select(
          [{ value: "basic", label: "Use Basic Latent" }, { value: "fizgig", label: "Use Fizgig Latent" }],
          fizgigOn ? "fizgig" : "basic",
          (v) => { state.imgLatentMode = v === "fizgig" ? "fizgig" : "basic"; persist(); renderLeft(); })])]),
        el("div", {
          text: fizgigOn
            ? "Fizgig: a true single-frame latent and a decode that avoids the banding of the stock VAE Decode. One pass at the resolution being rendered \u2014 Preview renders at the Preview MP size, Generate at Final MP (no latent upscale or 2nd pass). Sharpest from about 3 MP up. Needs the ComfyUI-Fizgig-H3-Still pack."
            : "Basic: the 8-frame clip latent read back as a still \u2014 a cheap preview pass, then a latent upscale and a 2nd pass at the final resolution.",
          style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
      ]));
    }

    if (subMode === "t2i" || subMode === "ref2i") {
      leftPanel.appendChild(panel([
        label("Sampling"),
        row([
          col([label("Sampler"), select(withCurrent(FULL_SAMPLERS, state.imgSampler || "euler").map((s) => ({ value: s, label: s })), state.imgSampler || "euler", (v) => { state.imgSampler = v; persist(); })]),
          col([label("Scheduler"), select(withCurrent(FULL_SCHEDULERS, state.imgScheduler || "simple").map((s) => ({ value: s, label: s })), state.imgScheduler || "simple", (v) => { state.imgScheduler = v; persist(); })]),
        ]),
        row([
          col([label("Steps"), numberField(state.imgOfficialSteps ?? 6, (v) => { state.imgOfficialSteps = Math.max(1, Math.round(v)); persist(); }, 1)]),
          col([label("CFG"), numberField(state.imgCfg ?? 1, (v) => { state.imgCfg = v; persist(); }, 0.1)]),
        ]),
        checkboxRow("Use Shift", !!state.imgShiftOn, (v) => { state.imgShiftOn = v; persist(); renderLeft(); }),
        ...(state.imgShiftOn ? [row([col([label("Shift"), numberField(state.imgShift ?? 3, (v) => { state.imgShift = Math.max(0.01, v); persist(); }, 0.1)])])] : []),
        el("div", { text: "Official MiniMax H3 Image nodes — one sampling pass at the chosen resolution. Template defaults: euler · simple · cfg 1 · 6 steps. Shift is off by default (the model's own shift is used); turn it on to patch the model with the H3 Sigma Shift node.",
          style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
        ...(subMode === "t2i" ? [checkboxRow("H3 prompt weight", state.imgPromptWeight !== false, (v) => { state.imgPromptWeight = v; persist(); },
          { title: "Text to Image works better with a reference: when on, a 1024x1024 pure-black image (#000000, an Empty Image node) is added as reference image 0. Leave it on for better results; turn it off to send the prompt alone." })] : []),
        ...(subMode === "ref2i" ? [checkboxRow("Warn if no reference image", state.imgWarnNoRef !== false, (v) => { state.imgWarnNoRef = v; persist(); },
          { title: "Reference to Image needs at least one picture. When on, Generate shows a notice popup instead of running if no reference image is loaded; turn it off to run without one." })] : []),
      ]));
    }
    if (false) {   // legacy Turbo LoRA slots — not used by the official image nodes
    const turboKey = subMode === "ref2i" ? "imgTurboLoraRef2i" : "imgTurboLoraT2i";
    const turboOn = !!state.imgTurboOn;
    leftPanel.appendChild(panel([
      label("Turbo"),
      checkboxRow("Use Turbo LoRA", turboOn, (v) => { state.imgTurboOn = v; rememberImgConfig({ img_turbo_on: v }); renderLeft(); }),
      turboOn ? row([col([label(`Turbo LoRA (${subMode === "ref2i" ? "Reference" : "Text/First-Last"})`), loraSelect(["none", ...availableLoras.filter((x) => x !== "none")], (state as any)[turboKey] || "none", (v) => {
        (state as any)[turboKey] = v;
        rememberImgConfig(subMode === "ref2i" ? { img_turbo_lora_ref2i: v } : { img_turbo_lora_t2i: v });
      }).el])]) : null,
      turboOn ? row([col([label("strength"), numberField(state.imgTurboLoraStrength ?? 1.0, (v) => { state.imgTurboLoraStrength = v; rememberImgConfig({ img_turbo_lora_strength: v }); }, 0.05)])]) : null,
      row([
        col([label("Steps"), numberField(state.imgSteps ?? 20, (v) => { state.imgSteps = Math.max(1, Math.round(v)); persist(); }, 1)]),
        col([label("2nd Pass Steps"), select(
          [3, 4, 5].map((n) => ({ value: String(n), label: `${n} step` })),
          String(state.imgSecondPassSteps ?? 3),
          (v) => { state.imgSecondPassSteps = Number(v); persist(); })]),
      ]),
      el("div", {
        text: "Steps sets the first (preview) pass only — 20+ for a plain render (no turbo LoRA); a turbo LoRA is trained for far fewer, typically 3/4/8 depending on the LoRA. 2nd Pass Steps picks which fixed sigma schedule the final-resolution pass uses — independent of Steps and Turbo.",
        style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
    ]));
    }

    if (subMode === "charsheet") {
      if (!state.charSheetPrompt) { state.charSheetPrompt = CHARSHEET_PROMPT_TEMPLATE; persist(); }

      // Subject name — folds into the saved filename, matching the reference workflow's
      // own "Subject Name" + Finalize concat.
      leftPanel.appendChild(panel([
        label("Subject Name"),
        (() => {
          const inp = el("input", { type: "text", value: state.charSheetSubjectName || "Character", style: {
            width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text,
            border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px 8px", fontSize: "12px", fontFamily: "inherit",
          } }) as HTMLInputElement;
          inp.addEventListener("input", () => { state.charSheetSubjectName = inp.value.trim() || "Character"; persist(); });
          return inp;
        })(),
      ]));

      // Post-finish on the raw 124-frame render — Deblur + native RTX VSR, plus the
      // reference workflow's own two-pass "Use Latent Upscale" option and per-frame saving.
      const rtxOn = !!state.charSheetRtxVsr;
      leftPanel.appendChild(panel([
        label("Post finish"),
        row([col([label("Deblur"), select(
          ["none", "LOW", "MEDIUM", "HIGH", "ULTRA"].map((v) => ({ value: v, label: v === "none" ? "Off" : v })),
          state.charSheetDeblur || "none", (v) => { state.charSheetDeblur = v; rememberImgConfig({ charsheet_deblur: v }); })])]),
        checkboxRow("RTX VSR (2× scale, ULTRA quality)", rtxOn, (v) => { state.charSheetRtxVsr = v; rememberImgConfig({ charsheet_rtx_vsr: v }); renderLeft(); }),
        !rtxOn ? null : checkboxRow("↳ For Supersampling (resize back down to render size)", !!state.charSheetRtxSupersample,
          (v) => { state.charSheetRtxSupersample = v; rememberImgConfig({ charsheet_rtx_supersample: v }); }),
        checkboxRow("Use Latent Upscale (cheap first pass, then upscale)", !!state.charSheetUseLatentUpscale,
          (v) => { state.charSheetUseLatentUpscale = v; rememberImgConfig({ charsheet_use_latent_upscale: v }); renderLeft(); }),
        !state.charSheetUseLatentUpscale ? null : row([
          col([label("First Pass MP"), numberField(
            state.charSheetFirstPassRatio ?? 0.36, (v) => { state.charSheetFirstPassRatio = Math.max(0.05, v); rememberImgConfig({ charsheet_first_pass_ratio: state.charSheetFirstPassRatio }); }, 0.02)]),
          col([label("2nd Pass Steps"), select(
            [3, 4, 5].map((n) => ({ value: String(n), label: `${n} step` })),
            String(state.charSheetSecondPassSteps ?? 3),
            (v) => { state.charSheetSecondPassSteps = Number(v); rememberImgConfig({ charsheet_second_pass_steps: Number(v) }); })]),
        ]),
        checkboxRow("Save Each Frame separately", !!state.charSheetSaveEachFrames, (v) => { state.charSheetSaveEachFrames = v; rememberImgConfig({ charsheet_save_each_frames: v }); }),
        row([col([label("Sheet Max Size (px)"), numberField(
          state.charSheetMaxSize ?? 2048, (v) => { state.charSheetMaxSize = Math.max(256, Math.round(v)); rememberImgConfig({ charsheet_max_size: state.charSheetMaxSize }); }, 64)])]),
      ]));

      // 8 frame indices, directly editable — an alternative to scrubbing through 🖼 View &
      // Edit Sheet below for a quick numeric tweak.
      if (!Array.isArray(state.charSheetFrameIndices) || state.charSheetFrameIndices.length !== 8) {
        state.charSheetFrameIndices = CHARSHEET_DEFAULT_FRAME_INDICES.slice();
      }
      const frameRows: (Node | null)[] = [label(`Frame Indices (8 shots) — ${state.charSheetFrameIndices.join(",")}`)];
      for (let i = 0; i < 8; i += 2) {
        frameRows.push(row([
          col([label(`Shot ${i + 1}`), numberField(state.charSheetFrameIndices[i],
            (v) => { state.charSheetFrameIndices[i] = Math.max(0, Math.min(CHARSHEET_FRAMES - 1, Math.round(v))); persist(); }, 1)]),
          col([label(`Shot ${i + 2}`), numberField(state.charSheetFrameIndices[i + 1],
            (v) => { state.charSheetFrameIndices[i + 1] = Math.max(0, Math.min(CHARSHEET_FRAMES - 1, Math.round(v))); persist(); }, 1)]),
        ]));
      }
      frameRows.push(state.charSheetVideoFile
        ? button("↻ Rebuild sheet with these indices", async () => {
            try { await rebuildCharacterSheetGrid(); showPopup("Sheet rebuilt.", false); }
            catch (e: any) { showPopup(e?.message || String(e), true); }
          })
        : el("div", { text: "Render the sheet once first — these apply on rebuild.", style: { fontSize: "10px", color: C.muted } }));
      leftPanel.appendChild(panel(frameRows));

      if (state.charSheetVideoFile) {
        const editBtn2 = button("🖼 View & Edit Sheet", () => openCharSheetEditor());
        editBtn2.style.width = "100%";
        leftPanel.appendChild(panel([editBtn2]));
      }
    }

    // Generate / Stop / seed row below the panel, like every other mode (without it a page loaded while in Image Generator had no Generate button)
    leftOuter.appendChild(seedGenWrap);
  }

  // Image Generator's own LoRA list (state.imgLoras) - never state.loras (the main pipeline's list, a different render path).
  // Port of the node's mountImgLoraPanel: rescan button, one card per LoRA (on/off, strength, picker, trigger word), "+ Add LoRA".
  // The picker list comes from /models; it is fetched here when nothing has loaded it yet (this mode never visits the other panels).
  function mountImgLoraPanel() {
    const wrap = el("div");
    function render() {
      clear(wrap);
      const loras = state.imgLoras || (state.imgLoras = []);
      const countEl = label("");
      const refreshCount = () => {
        const on = loras.filter((l) => l.enabled !== false && l.name && l.name !== "none").length;
        countEl.textContent = `LoRA (${on}/${loras.length} on)`;
      };
      refreshCount();

      const reload = el("button", {
        type: "button", text: "\u27F3", title: "Rescan the LoRA folder",
        style: { flexShrink: "0", cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "1px 7px", borderRadius: "5px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` },
      }) as HTMLButtonElement;
      reload.addEventListener("click", async () => {
        reload.disabled = true; reload.textContent = "\u2026";
        try {
          const before = availableLoras.length;
          const d = await getModels();
          availableLoras = d.loras || [];
          const after = availableLoras.length;
          showPopup(after === before ? `LoRA list refreshed \u2014 ${after} found.` : `LoRA list refreshed \u2014 ${after} found (${after - before > 0 ? "+" : ""}${after - before}).`, false);
        } catch { showPopup("Could not refresh the model list \u2014 check that ComfyUI is running.", true); }
        reload.disabled = false; reload.textContent = "\u27F3";
        render();
      });

      const head0 = el("div", { class: "flex items-center gap-1.5" });
      head0.append(countEl, el("div", { class: "flex-1" }), reload);
      const kids: (Node | null)[] = [head0];
      const all = ["none", ...availableLoras.filter((x) => x !== "none")];

      loras.forEach((l, i) => {
        const off = l.enabled === false;
        const card = el("div", { class: "flex flex-col gap-1.5 p-1.5 rounded-md", style: { border: `1px solid ${off ? C.dim : C.border}`, opacity: off ? "0.55" : "1" } });
        const head = el("div", { class: "flex items-center gap-1.5" });
        const tog = el("button", { type: "button", text: off ? "OFF" : "ON", style: { flexShrink: "0", cursor: "pointer", fontFamily: "inherit", fontSize: "10px", padding: "3px 9px", borderRadius: "10px", border: "none", fontWeight: "700", background: off ? "#444" : BRAND, color: "#fff" } });
        tog.title = off ? "Switched off \u2014 neither the weights nor its trigger words are used" : "Switched on";
        tog.addEventListener("click", () => { l.enabled = off; persist(); render(); });
        const del = el("button", { type: "button", text: "\u2715", title: "Remove", style: { flexShrink: "0", cursor: "pointer", fontFamily: "inherit", fontSize: "11px", background: "transparent", color: C.err, border: "none", padding: "2px 4px" } });
        del.addEventListener("click", () => { state.imgLoras.splice(i, 1); persist(); render(); });
        const strWrap = el("div", { class: "shrink-0", style: { width: "62px" } });
        strWrap.appendChild(numberField(l.strength ?? 1.0, (v) => { l.strength = v; persist(); }, 0.05));
        head.append(tog, el("div", { class: "flex-1" }), strWrap, del);

        const tw = el("input", {
          type: "text", placeholder: "Trigger word\u2026",
          style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "4px", padding: "4px 6px", fontSize: "11px", fontFamily: "inherit", outline: "none" },
        }) as HTMLInputElement;
        tw.value = l.triggerWord || "";
        tw.title = "Added to the image prompt while this LoRA is on";
        tw.addEventListener("input", () => { l.triggerWord = tw.value; persist(); });

        const picker = loraSelect(all, l.name || "none", async (v) => {
          const prev = l.name;
          l.name = v; persist();
          if (v && v !== "none") {
            if (v !== prev) { l.triggerWord = ""; tw.value = ""; }
            if (!l.triggerWord) {
              tw.placeholder = "Loading\u2026";
              try {
                const d = await getLoraTriggers(v);
                if (d.ok && d.triggers?.length) { l.triggerWord = d.triggers.join(", "); tw.value = l.triggerWord; persist(); }
              } catch {}
              tw.placeholder = "Trigger word\u2026";
            }
          } else { l.triggerWord = ""; tw.value = ""; persist(); }
          refreshCount();
        });

        card.append(head, picker.el, tw);
        kids.push(card);
      });

      const add = el("button", { type: "button", text: "+ Add LoRA", style: { width: "100%", cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "6px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` } });
      add.addEventListener("click", () => {
        if (state.imgLoras.length >= 4) { showPopup("4 LoRAs max.", true); return; }
        state.imgLoras.push({ name: "none", strength: 1.0, triggerWord: "", enabled: true });
        persist(); render();
      });
      kids.push(add);
      wrap.appendChild(panel(kids));
    }
    if (!availableLoras.length) {
      getModels().then((d) => { availableLoras = d.loras || []; render(); }).catch(() => {});
    }
    render();
    return wrap;
  }

  async function runImageGen(opts: { final: boolean }) {
    if (running) return;
    const subMode = (state.imageGenMode === "ref2i" ? "ref2i" : "t2i") as "t2i" | "ref2i";
    if (subMode === "ref2i" && state.imgWarnNoRef !== false && !imageRefCount(state)) {
      showPopup(state.imgRefSource === "library"
        ? 'Reference to Image is set to the Asset Library but no asset / project is picked \u2014 pick one in the Reference Images box (or turn off "Warn if no reference image" to run without one).'
        : 'Reference to Image needs at least one reference image \u2014 add a picture in the Reference Images box first (or turn off "Warn if no reference image" to run without one).', true); return;
    }
    const useRh = rhOn("minimax_h3");
    running = true; stopRequested = false;
    genBtn.disabled = true;
    const genLabel = genBtn.textContent;
    genBtn.textContent = "⏳ Running…";
    setStatus(opts.final ? "Image Generator — rendering…" : "Image Generator — preview…");
    resetPreview();
    startClock();
    try {
      if (!ctx.availability || !Object.keys(ctx.availability).length) {
        const av = await getNodeAvailability();
        ctx.availability = av.available || {}; ctx.availabilityInfo = av;
      }
      if (state.imgAutoEnhance && (state.imgPrompt || "").trim()) {
        genBtn.textContent = "⏳ Enhancing…";
        await imgPromptEditOv.enhance();
        try { imgInlineBil?.refresh(); } catch {}
        persist();
        genBtn.textContent = "⏳ Running…";   // the render follows the enhance
      }
      await ensureEnglishPrompts("image");
      const previewRes = resolveResolution(state.imgAspect || "2:3 Portrait", state.imgPreviewMp ?? 0.2);
      const finalRes = resolveResolution(state.imgAspect || "2:3 Portrait", (state.imgOfficialMp ?? 16) * 1.048576);
      const seed = state.seedMode === "fixed" ? (state.seed ?? 0) : randomSeed();
      if (state.seedMode !== "fixed") { state.seed = seed; persist(); seedInput.value = String(seed); }
      const turboKey = subMode === "ref2i" ? "imgTurboLoraRef2i" : "imgTurboLoraT2i";
      // R2I with Asset Library references: @tokens -> <Picture N>, asset files copied into input/
      const libRun = subMode === "ref2i" ? await resolveLibraryRefs(state, state.imgPrompt || "") : null;
      const cam = (await cameraCtl?.applyText(libRun ? libRun.prompt : (state.imgPrompt || ""))) || null;
      const built = buildOfficialImageGraph(state, ctx.availability || {}, {
        subMode, final: opts.final,
        refImages: subMode === "ref2i" ? (libRun ? libRun.refImages : state.imgRefImages) : null,
        refImageMps: libRun ? libRun.refImageMps : ((state as any).imgRefImagesMp || []),
        prompt: cam ? cam.text : libRun ? libRun.prompt : (state.imgPrompt || ""), seed, previewRes, finalRes,
        filenamePrefix: `${state.imgSaveSubfolder || state.saveSubfolder || SUBFOLDER}/img_${Date.now()}`,
        steps: state.imgOfficialSteps ?? 6,
        sampler: state.imgSampler, scheduler: state.imgScheduler, cfg: state.imgCfg ?? 1,
        shiftOn: !!state.imgShiftOn, shift: state.imgShift ?? 3,
        promptWeight: state.imgPromptWeight !== false, warnNoRef: state.imgWarnNoRef !== false,
        savePreview: !!state.imgPreviewSaveToGallery,
      });
      applyGrain(built.graph, state);   // optional film grain in front of the save / preview node
      const run = JSON.parse(JSON.stringify(state)) as MinimaxState;   // saved with the picture: the panel may change while it renders
      // samplingActive clears the "waiting in the ComfyUI queue" banner on the first step and lets live frames through;
      // the KSampler gets a live preview like the other image tools (shared/livePreview.ts, needs KJNodes).
      samplingActive = true;
      let stopLive: () => void = () => {};
      let res: any;
      try {
        if (state.previewEnabled !== false) {
          await addLivePreview(built.graph, instanceId, comfyApi);
          stopLive = listenLivePreview(instanceId, comfyApi, (url, step, total) => {
            if (!samplingActive) return;
            externalQueueBanner.classList.add("hidden"); externalQueueBanner.classList.remove("flex");   // a frame means our own run is sampling (node: hideBusyBanner)
            showPreviewFrame(url);
            if (step && total) showStepBar(previewBox, step, total);
          });
        }
        res = await queuePrompt(built.graph, {
          rh: useRh,
          samplerNode: built.sampler,
          onProgress: (v: number, m: number) => {
            placeholder.style.display = "none";
            externalQueueBanner.classList.add("hidden"); externalQueueBanner.classList.remove("flex");
            setStatus(`Image Generator — step ${v}/${m} (${Math.round((v / (m || 1)) * 100)}%)`);
          },
        });
      } finally {
        samplingActive = false; stopLive(); hideStepBar(previewBox);
      }
      const o = firstOutput(res.byNode, built.saveNode);
      if (!o) throw new Error("No output produced.");
      const url = outputViewUrl(o.filename, o.subfolder || "", o.type || "output");
      showResultImage(url);
      lastImgOut = opts.final ? { filename: o.filename, subfolder: o.subfolder || "", type: o.type || "output" } : null;
      sendR2iBtn.classList.toggle("hidden", !(opts.final && subMode === "t2i"));
      assetBtn.style.display = lastImgOut && state.generationMode === "imagegen" ? "block" : "none";
      if (opts.final) {
        await saveMeta(o.filename, o.subfolder || (state.imgSaveSubfolder || state.saveSubfolder || SUBFOLDER), {
          created: Date.now(), prompt: run.imgPrompt || "",
          w: finalRes.width, h: finalRes.height,
          imgAspect: run.imgAspect || "2:3 Portrait",
          imgPreviewMp: run.imgPreviewMp ?? 0.2, imgFinalMp: run.imgOfficialMp ?? 16,
          imgLoras: run.imgLoras || [], subMode, ...(cam?.meta || {}),
          refImages: subMode === "ref2i" ? (libRun ? libRun.refImages : (run.imgRefImages || [])) : [],
          ...(libRun ? { refSource: "library", assetRef: run.imgAssetRef, resolvedPrompt: libRun.prompt } : {}),
          refImageSize: run.imgRefImageSize || "max", seed,
          imgSampler: run.imgSampler || "euler", imgScheduler: run.imgScheduler || "simple", imgCfg: run.imgCfg ?? 1,
          imgShiftOn: !!run.imgShiftOn, imgShift: run.imgShift ?? 3, imgPromptWeight: run.imgPromptWeight !== false,
          imgOfficialSteps: run.imgOfficialSteps ?? 6, imgSteps: run.imgSteps ?? 20, imgSecondPassSteps: run.imgSecondPassSteps ?? 3,
          imgLatentMode: run.imgLatentMode === "fizgig" ? "fizgig" : "basic",
          imgTurboOn: !!run.imgTurboOn,
          imgTurboLora: run.imgTurboOn ? ((run as any)[turboKey] || null) : null,
          imgTurboLoraStrength: run.imgTurboLoraStrength ?? 1.0,
        }).catch(() => {});
      }
      setStatus(`✓ Image Generator done${opts.final ? "" : " (preview)"}.`);
      showPopup(opts.final ? "Image finished — saved to output." : "Preview ready.", false);
      try { refreshGallery(); } catch {}
    } catch (e: any) {
      const why = explainGenerationError(e.message);
      setStatus(`Error: ${why || e.message}`);
      showPopup(why || e.message, true);
    } finally {
      running = false;
      if (opts.final) stopRequested = false;
      genBtn.disabled = false; genBtn.textContent = genLabel || "▶ Generate";
      try { await freeMemory(); } catch {}
      stopClock();
    }
  }

  // ── Character Sheet — expensive render, then a cheap grid-assembly step ────────────────
  // Two separate graphs, deliberately: re-picking a frame for any of the 8 shots afterward
  // (the user's own edit loop) re-runs only rebuildCharacterSheetGrid(), not the whole
  // 124-frame render again. Node parity: runCharacterSheet/rebuildCharacterSheetGrid/
  // openCharSheetEditor.
  async function runCharacterSheet() {
    if (running) return;
    if (isCloud()) { showPopup(`Character Sheet: ${RH_NO}`, true); return; }
    const refImages = (state.imgRefImages || []).filter(Boolean);
    if (!refImages.length) { showPopup("Pick at least one reference image first.", true); return; }
    running = true; stopRequested = false;
    genBtn.disabled = true;
    const genLabel = genBtn.textContent;
    genBtn.textContent = "⏳ Rendering…";
    setStatus(`Character Sheet — rendering ${CHARSHEET_FRAMES} frames…`);
    resetPreview();
    startClock();
    try {
      if (!ctx.availability || !Object.keys(ctx.availability).length) {
        const av = await getNodeAvailability();
        ctx.availability = av.available || {}; ctx.availabilityInfo = av;
      }
      await ensureEnglishPrompts("charsheet");
      const finalRes = resolveResolution(state.imgAspect || "2:3 Portrait", state.imgFinalMp ?? 1.0);
      const firstPassRes = state.charSheetUseLatentUpscale
        ? resolveResolution(state.imgAspect || "2:3 Portrait", state.charSheetFirstPassRatio ?? 0.36) : null;
      const seed = state.seedMode === "fixed" ? (state.seed ?? 0) : randomSeed();
      if (state.seedMode !== "fixed") { state.seed = seed; persist(); seedInput.value = String(seed); }
      const subjectStem = (state.charSheetSubjectName || "Character").replace(/[^\w-]+/g, "_");
      const built = buildCharacterSheetVideoGraph(state, ctx.availability || {}, {
        refImages, refImageSize: state.imgRefImageSize || "max",
        prompt: state.charSheetPrompt || CHARSHEET_PROMPT_TEMPLATE,
        deblur: state.charSheetDeblur || "none",
        rtx: state.charSheetRtxVsr ? { rtxScale: 2.0, rtxQuality: "ULTRA" } : null,
        rtxSupersample: !!state.charSheetRtxSupersample,
        useLatentUpscale: !!state.charSheetUseLatentUpscale, firstPassRes,
        secondPassSteps: state.charSheetSecondPassSteps ?? 3,
        width: finalRes.width, height: finalRes.height, seed,
        filenamePrefix: `${state.imgSaveSubfolder || state.saveSubfolder || SUBFOLDER}/${subjectStem}_${Date.now()}`,
      });
      const res = await queuePrompt(built.graph, {
        local: true,
        onProgress: (v: number, m: number) => setStatus(`Character Sheet — ${Math.round((v / (m || 1)) * 100)}%`),
      });
      const o = firstOutput(res.byNode, built.saveNode);
      if (!o) throw new Error("No output produced.");
      setStatus("Character Sheet — preparing for frame picking…");
      const videoInputFile = await copyOutputToInput(o.filename, o.subfolder || "", "output");
      state.charSheetVideoFile = videoInputFile;
      state.charSheetVideoOutput = { filename: o.filename, subfolder: o.subfolder || "" };
      state.charSheetRefImage = refImages[0];
      if (!Array.isArray(state.charSheetFrameIndices) || state.charSheetFrameIndices.length !== 8) {
        state.charSheetFrameIndices = CHARSHEET_DEFAULT_FRAME_INDICES.slice();
      }
      state.charSheetCellW = finalRes.width; state.charSheetCellH = finalRes.height;
      persist();
      setStatus("Character Sheet — assembling the sheet…");
      await rebuildCharacterSheetGrid();
      setStatus("✓ Character Sheet done.");
      showPopup("Character Sheet finished — pick 🖼 View & Edit Sheet to swap any shot.", false);
      renderLeft();
    } catch (e: any) {
      const why = explainGenerationError(e.message);
      setStatus(`Error: ${why || e.message}`);
      showPopup(why || e.message, true);
    } finally {
      running = false; stopRequested = false;
      genBtn.disabled = false; genBtn.textContent = genLabel || "▶ Generate";
      try { await freeMemory(); } catch {}
      stopClock();
    }
  }

  // Re-assembles the sheet image from the ALREADY-RENDERED video + whatever
  // state.charSheetFrameIndices currently holds — cheap, no H3 model touched. Used both
  // right after the render and every time the editor swaps one shot.
  async function rebuildCharacterSheetGrid() {
    const subjectStem = (state.charSheetSubjectName || "Character").replace(/[^\w-]+/g, "_");
    const folder = state.imgSaveSubfolder || state.saveSubfolder || SUBFOLDER;
    const built = buildCharacterSheetGridGraph({
      videoFile: state.charSheetVideoFile!, refImage: state.charSheetRefImage!,
      frameIndices: state.charSheetFrameIndices, cellWidth: state.charSheetCellW, cellHeight: state.charSheetCellH,
      maxDimension: state.charSheetMaxSize ?? 2048,
      saveEachFrames: !!state.charSheetSaveEachFrames,
      framesFilenamePrefix: `${folder}/${subjectStem}_frames`,
      filenamePrefix: `${folder}/${subjectStem}_sheet_${Date.now()}`,
    }, ctx.availability || {});
    const res = await queuePrompt(built.graph, { local: true });
    const o = firstOutput(res.byNode, built.saveNode);
    if (!o) throw new Error("No sheet output produced.");
    const url = outputViewUrl(o.filename, o.subfolder || "", "output");
    showResultImage(url);
    await saveMeta(o.filename, o.subfolder || (state.imgSaveSubfolder || state.saveSubfolder || SUBFOLDER), {
      created: Date.now(), prompt: state.charSheetPrompt || "", subMode: "charsheet",
      frameIndices: state.charSheetFrameIndices, sheetSource: state.charSheetVideoOutput,
    }).catch(() => {});
    try { refreshGallery(); } catch {}
    return { filename: o.filename, subfolder: o.subfolder || "" };
  }

  // "🖼 View & Edit Sheet" — scrub the raw render to pick a different frame for any of the
  // 8 shots, then rebuild just the (cheap) grid.
  function openCharSheetEditor() {
    let armedShot: number | null = null;
    const sheetImg = el("img", { src: lastResultURL || "", style: {
      width: "100%", maxHeight: "50vh", objectFit: "contain", background: "#000", borderRadius: "6px", display: "block" } }) as HTMLImageElement;
    const shotRow = el("div", { style: { display: "flex", gap: "5px", flexWrap: "wrap" } });
    const scrubWrap = el("div", { style: { display: "none", flexDirection: "column", gap: "6px",
      background: C.bg2, border: `1px solid ${BRAND}`, borderRadius: "6px", padding: "10px" } });
    const armedLabel = el("div", { style: { fontSize: "12px", color: BRAND, fontWeight: "700" } });
    const vid = el("video", { muted: true, preload: "metadata", style: { width: "100%", background: "#000", borderRadius: "4px", display: "block" } }) as HTMLVideoElement;
    vid.src = `/view?filename=${encodeURIComponent(state.charSheetVideoOutput!.filename)}&subfolder=${encodeURIComponent(state.charSheetVideoOutput!.subfolder || "")}&type=output`;
    const frameSlider = el("input", { type: "range", min: "0", max: String(CHARSHEET_FRAMES - 1), value: "0",
      style: { width: "100%", accentColor: BRAND, cursor: "pointer" } }) as HTMLInputElement;
    const frameLabel = el("div", { style: { fontSize: "11px", color: C.muted, textAlign: "center" } });
    const seekTo = (idx: number) => { try { vid.currentTime = idx / FPS; } catch {} frameLabel.textContent = `frame ${idx} / ${CHARSHEET_FRAMES - 1}`; };
    frameSlider.addEventListener("input", () => seekTo(parseInt(frameSlider.value, 10)));
    const useBtn = button("✓ Use this frame", async () => {
      if (armedShot == null) return;
      state.charSheetFrameIndices[armedShot] = parseInt(frameSlider.value, 10);
      persist();
      useBtn.disabled = true; useBtn.textContent = "⏳ Rebuilding…";
      try {
        await rebuildCharacterSheetGrid();
        sheetImg.src = lastResultURL || "";
        renderShotRow();
        showPopup(`Shot ${armedShot + 1} replaced.`, false);
      } catch (e: any) { showPopup(e?.message || String(e), true); }
      useBtn.disabled = false; useBtn.textContent = "✓ Use this frame";
    }, "primary") as HTMLButtonElement;
    scrubWrap.append(armedLabel, vid, frameSlider, frameLabel, useBtn);

    function renderShotRow() {
      clear(shotRow);
      for (let i = 0; i < 8; i++) {
        const active = armedShot === i;
        const b = el("button", { type: "button", text: `Shot ${i + 1} (f${state.charSheetFrameIndices[i]})`, style: {
          cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 8px",
          borderRadius: "6px", background: active ? BRAND : C.bg2, color: active ? "#fff" : C.text,
          border: `1px solid ${active ? BRAND : C.border}`,
        } });
        b.addEventListener("click", () => {
          armedShot = i;
          armedLabel.textContent = `Scrubbing for Shot ${i + 1} — drag the slider, then confirm.`;
          scrubWrap.style.display = "flex";
          frameSlider.value = String(state.charSheetFrameIndices[i]);
          seekTo(state.charSheetFrameIndices[i]);
          renderShotRow();
        });
        shotRow.appendChild(b);
      }
    }
    renderShotRow();

    const closeBtn = el("button", { type: "button", text: "✕ Close", style: {
      cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "6px 14px",
      borderRadius: "6px", border: "none", background: "#c0392b", color: "#fff", alignSelf: "flex-end",
    } });
    const box = el("div", { style: {
      background: "#141414", border: `1px solid ${C.border}`, borderRadius: "10px",
      width: "720px", maxWidth: "94%", maxHeight: "92vh", overflowY: "auto", padding: "16px",
      display: "flex", flexDirection: "column", gap: "10px", boxShadow: "0 16px 50px rgba(0,0,0,0.65)",
    } }, [
      el("div", { text: "Character Sheet — View & Edit", style: { color: "#fff", fontSize: "14px", fontWeight: "700" } }),
      sheetImg, el("div", { text: "Click a shot below, scrub the raw render, then confirm to replace just that cell.",
        style: { fontSize: "10.5px", color: C.muted } }),
      shotRow, scrubWrap, closeBtn,
    ]);
    const pop = el("div", { style: {
      position: "fixed", inset: "0", zIndex: "100060", display: "flex",
      alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.72)",
    } }, [box]);
    const close = () => { try { vid.pause(); } catch {} pop.remove(); };
    closeBtn.addEventListener("click", close);
    pop.addEventListener("mousedown", (e) => { if (e.target === pop) close(); });
    document.body.appendChild(pop);
  }

  // Shared RTX VSR size-mode controls — same 4 modes (Scale/Short/Long/W×H) in the main
  // Upscale accordion and LTX Upscale's own Post finish accordion, both driven by the same
  // state.rtx* fields (see computeRtxTarget in core.ts). Quality is each caller's own field
  // (the two accordions gate on/off differently), so it's not included here.
  function rtxSizeControls(rtxOn: boolean): (Node | null)[] {
    const mode = state.rtxSizeMode || "scale";
    const MODES: [string, string][] = [["scale", "Scale (×)"], ["short", "Short"], ["long", "Long"], ["wh", "W×H"]];
    const modeRow = el("div", { style: { display: "flex", gap: "4px" } },
      MODES.map(([k, lbl]) => {
        const active = k === mode;
        const b = el("button", { type: "button", text: lbl, style: {
          cursor: "pointer", fontFamily: "inherit", fontSize: "10px", padding: "4px 9px",
          borderRadius: "5px", fontWeight: active ? "700" : "400",
          background: active ? BRAND : C.bg2, color: "#fff",
          border: `1px solid ${active ? BRAND : C.border}`,
        } }) as HTMLButtonElement;
        b.disabled = !rtxOn;
        if (!rtxOn) b.style.opacity = "0.4";
        b.addEventListener("click", () => { state.rtxSizeMode = k; persist(); renderLeft(); });
        return b;
      }));
    const disabledField = <T extends HTMLElement>(f: T): T => { if (!rtxOn) { (f as any).disabled = true; f.style.opacity = "0.4"; } return f; };
    const fields: (Node | null)[] = [col([label("Size"), modeRow])];
    if (mode === "scale") {
      fields.push(col([label("Scale (×)"), disabledField(numberField(state.rtxScale ?? 2, (v) => { state.rtxScale = Math.max(1, v); persist(); }, 0.5))]));
    } else if (mode === "short" || mode === "long") {
      const isShort = mode === "short";
      fields.push(col([
        label(isShort ? "Short side (px)" : "Long side (px)"),
        disabledField(numberField(isShort ? (state.rtxShort ?? 1080) : (state.rtxLong ?? 1920), (v) => {
          if (isShort) state.rtxShort = Math.max(8, Math.round(v)); else state.rtxLong = Math.max(8, Math.round(v));
          persist();
        }, 8)),
      ]));
    } else {
      fields.push(row([
        col([label("Width"), disabledField(numberField(state.rtxW ?? 1920, (v) => { state.rtxW = Math.max(8, Math.round(v)); persist(); }, 8))]),
        col([label("Height"), disabledField(numberField(state.rtxH ?? 1080, (v) => { state.rtxH = Math.max(8, Math.round(v)); persist(); }, 8))]),
      ]));
      fields.push(col([
        label("Crop anchor"),
        disabledField(select(
          [{ value: "center", label: "Center" }, { value: "left", label: "Left" }, { value: "right", label: "Right" }, { value: "top", label: "Top" }, { value: "bottom", label: "Bottom" }],
          state.rtxCropAnchor || "center", (v) => { state.rtxCropAnchor = v; persist(); }
        )),
      ]));
    }
    return fields;
  }

  // Postprocess's RTX VSR (TJ) controls — Quality + Scale (×) / Short / Long / W×H (+ crop anchor
  // for W×H). `k` names the state fields, so the standalone RTX method (rtx*) and the 2nd pass of a
  // 2-pass upscale (pp2Rtx*) each keep their own values (node parity: rtxSizeControls(k)).
  type RtxKeys = { mode: string; quality: string; scale: string; short: string; long: string; w: string; h: string; anchor: string };
  const RTX_KEYS_SOLO: RtxKeys = { mode: "rtxSizeMode", quality: "rtxQuality", scale: "rtxScale", short: "rtxShort", long: "rtxLong", w: "rtxW", h: "rtxH", anchor: "rtxCropAnchor" };
  const RTX_KEYS_PASS2: RtxKeys = { mode: "pp2RtxSizeMode", quality: "pp2RtxQuality", scale: "pp2RtxScale", short: "pp2RtxShort", long: "pp2RtxLong", w: "pp2RtxW", h: "pp2RtxH", anchor: "pp2RtxCropAnchor" };
  function rtxSizeControlsKeyed(k: RtxKeys): Node[] {
    const st = state as any;
    const mode = st[k.mode] || "scale";
    const MODES: [string, string][] = [["scale", "Scale (×)"], ["short", "Short"], ["long", "Long"], ["wh", "W×H"]];
    const out: Node[] = [col([label("Quality"), select(["LOW", "MEDIUM", "HIGH", "ULTRA"].map((q) => ({ value: q, label: q })),
      st[k.quality] || "ULTRA", (v) => { st[k.quality] = v; persist(); })])];
    out.push(col([label("Size"), el("div", { style: { display: "flex", gap: "4px" } }, MODES.map(([key, lbl]) => {
      const active = key === mode;
      const b = el("button", { type: "button", text: lbl, style: {
        cursor: "pointer", fontFamily: "inherit", fontSize: "10px", padding: "4px 9px",
        borderRadius: "5px", fontWeight: active ? "700" : "400",
        background: active ? BRAND : C.bg2, color: "#fff",
        border: `1px solid ${active ? BRAND : C.border}`,
      } });
      b.addEventListener("click", () => { st[k.mode] = key; persist(); renderLeft(); });
      return b;
    }))]));
    if (mode === "scale") {
      out.push(col([label("Scale (×)"), numberField(st[k.scale] ?? 2, (v) => { st[k.scale] = Math.max(1, v); persist(); }, 0.25)]));
    } else if (mode === "short" || mode === "long") {
      const f = mode === "short" ? k.short : k.long;
      out.push(col([label(`${mode === "short" ? "Short" : "Long"} side (px)`),
        numberField(st[f] ?? (mode === "short" ? 1080 : 1920), (v) => { st[f] = Math.max(8, Math.round(v)); persist(); }, 8)]));
    } else {
      out.push(row([
        col([label("Width"), numberField(st[k.w] ?? 1920, (v) => { st[k.w] = Math.max(8, Math.round(v)); persist(); }, 8)]),
        col([label("Height"), numberField(st[k.h] ?? 1080, (v) => { st[k.h] = Math.max(8, Math.round(v)); persist(); }, 8)]),
      ]));
      out.push(col([label("Crop anchor"), select(
        ["center", "left", "right", "top", "bottom"].map((a) => ({ value: a, label: a[0].toUpperCase() + a.slice(1) })),
        st[k.anchor] || "center", (v) => { st[k.anchor] = v; persist(); })]));
    }
    return out;
  }

  // Every left-panel re-render rebuilds its children, which resets the scroll container to the top.
  // Keep the user's place (select changes / toggles re-render; typing in number fields must not).
  function renderLeft() {
    const top = leftPanel.scrollTop;
    document.documentElement.dataset.h3Mode = state.generationMode;   // cloudMode locks by mode
    renderLeftImpl();
    if (top) leftPanel.scrollTop = top;
  }

  function renderLeftImpl() {
    const isPP = state.generationMode === "postprocess";
    const isImgGenPreviewable = state.generationMode === "imagegen" && state.imageGenMode !== "charsheet";
    seedRowPanel.style.display = isPP ? "none" : "";
    ppRowPanel.style.display = isPP ? "" : "none";
    ppPreviewBtn.style.display = isPP ? "" : "none";
    imgPreviewBtn.style.display = "none";   // the official image nodes are one pass: no separate preview
    void isImgGenPreviewable;
    if (state.generationMode === "ltxupscale") { renderLtxUpscaleLeft(); return; }
    if (state.generationMode === "facerefine") { renderFaceRefineLeft(); return; }
    if (state.generationMode === "imagegen") { renderImageGenLeft(); return; }
    if (state.generationMode === "postprocess") { renderPostprocessLeft(); return; }
    setLeftLocked(false); // the lock overlay is LTX Upscale-only
    const contModes = continuityModesFor(state.generationMode, state);
    const cur = contModes.find((m) => m.key === state.continuityMode);
    if (!cur || cur.disabled) {
      state.continuityMode = "none";
      persist();
    }
    leftPanel.innerHTML = "";

    fixupPipelineAxes();
    persist();

    // Canvas
    leftPanel.appendChild(
      accordion("canvas", "Canvas", `${state.aspect} · ${state.megapixels ?? 1.0} MP`, () => [
        row([
          col([label("Aspect"), select(ASPECTS.map((a) => ({ value: a.label, label: a.label })), state.aspect, (v) => { state.aspect = v; persist(); refreshPlan(); })]),
          col([label("Megapixels"), (() => {
            const f = numberField(state.megapixels ?? 1.0, (v) => { state.megapixels = Math.max(0.1, v); persist(); refreshPlan(); }, 0.1);
            if (hiresActive(state)) {
              f.disabled = true; f.style.opacity = "0.4";
              f.title = "Split Sigma is on — set Start / Final MP in the Turbo section.";
            }
            return f;
          })()]),
        ]),
      ])
    );

    // Clip length
    planLine = el("div", { style: { fontSize: "11px", lineHeight: "1.65", color: C.text } });
    totalLine = el("div", { style: { textAlign: "center", padding: "6px 0 2px", lineHeight: "1.1", borderBottom: `1px solid ${C.border}`, marginBottom: "5px" } });
    const planNow = currentPlan();
    leftPanel.appendChild(
      accordion("cliplen", "Clip length", `${planNow.clipSec.toFixed(2)}s × ${planNow.count} · ${(planNow.isOneTakeStitched && planNow.count > 1 ? planNow.stitchedSeconds : planNow.actualSeconds).toFixed(2)}s total`, () => [
        select(
          [...CLIP_LENGTHS.map((c) => ({ value: String(c.frames), label: c.label })), { value: "custom", label: "Custom (seconds)…" }],
          state.clipLengthCustom ? "custom" : String(state.clipFrames),
          (v) => {
            if (v === "custom") {
              state.clipLengthCustom = true;
              state.clipFrames = alignFrameCount(state.clipLengthCustomSec * FPS);
            } else {
              state.clipLengthCustom = false;
              state.clipFrames = parseInt(v, 10);
            }
            persist();
            renderLeft();
          }
        ),
        state.clipLengthCustom
          ? row([
              numberField(state.clipLengthCustomSec, (v) => {
                state.clipLengthCustomSec = Math.max(0.1, v);
                state.clipFrames = alignFrameCount(state.clipLengthCustomSec * FPS);
                persist();
                refreshPlan();
              }, 0.1),
            ])
          : null,
        totalLine,
        planLine
      ], "Length follows the prompts: one prompt is one clip. Add a prompt (or split the brief into shots) to make the piece longer. Clips are saved separately — combine them afterward from 🖼 Gallery.")
    );
    refreshPlan();

    // Preset — sets six pipeline axes at once from a named combination, either one of the six
    // built-in benchmarked ones (SPEC_MINIMAX_H3_PRESETS.md) or a user's own saved combination
    // (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §14). The selection is derived, never stored:
    // matchPreset()/matchUserPreset() re-check the axes on every render, so hand-editing any
    // control underneath falls back to "Custom" on its own instead of going on naming a
    // combination that no longer applies. Never touches steps/seed/length/resolution/model
    // pickers. User presets sort above the built-ins in the dropdown and are the only ones
    // Save/Setting can create or touch — the six built-ins stay read-only, since a user preset
    // that shadowed one would silently change what a shared preset number means.
    {
      const userMatch = matchUserPreset(state, userPresets);
      const sysMatch = userMatch ? null : matchPreset(state);
      // Native <option title> tooltip — hover a preset in the dropdown to see the six axes it
      // sets, without a paragraph sitting under the panel for every preset at once (859728d).
      const presetTip = (p: PipelinePreset | UserPipelinePreset) => {
        const nameOf = <T extends { key: string; label: string }>(list: readonly T[], key: string) => list.find((x) => x.key === key)?.label || key;
        const attn = p.forward === "none" ? nameOf(ATTN_BACKENDS, p.backend) : `${nameOf(ATTN_BACKENDS, p.backend)} + ${nameOf(ATTN_FORWARDS, p.forward)}`;
        return [
          `Turbo:        ${nameOf(TURBO_MODES, p.turbo)}`,
          `Attention:    ${attn}`,
          `Block cache:  ${nameOf(BLOCK_CACHES, p.cache)}`,
          `Spectrum:     ${p.spectrum ? "ON" : "OFF"}`,
          `Torch + fp16: ${p.torch ? "ON" : "OFF"}`,
          `Fused Mod:    ${p.fused ? "ON" : "OFF"}`,
          ...("note" in p && p.note ? ["", p.note] : []),
        ].join("\n");
      };
      const options: { value: string; label: string; disabled?: boolean; title?: string }[] = [
        { value: "", label: "— Custom (current settings) —", title: "The pipeline sections below, as you have them now." },
      ];
      if (userPresets.length) {
        options.push({ value: "__sep_user__", label: "────── User Preset ──────", disabled: true });
        userPresets.forEach((p) => options.push({ value: `u:${p.name}`, label: `★ ${p.name}`, title: presetTip(p) }));
      }
      options.push({ value: "__sep_sys__", label: "───── System Preset ─────", disabled: true });
      PIPELINE_PRESETS.forEach((p) => options.push({ value: `s:${p.id}`, label: `${p.category} — ${p.label}`, title: presetTip(p) }));

      const selected = userMatch ? `u:${userMatch.name}` : sysMatch ? `s:${sysMatch.id}` : "";
      const noteText = userMatch ? null : sysMatch?.note || null;

      const saveBtn = button("Save", async () => {
        const existing = userMatch?.name || "";
        const name = await promptDialog("Save this pipeline combination as:", existing);
        if (name == null) return;
        const trimmed = name.trim();
        if (!trimmed) { showPopup("Name can't be empty.", true); return; }
        const willOverwrite = userPresets.some((p) => p.name === trimmed);
        if (willOverwrite && !(await confirmDialog(`"${trimmed}" already exists — overwrite it?`))) return;
        const entry = presetFromState(state, trimmed);
        const next = willOverwrite ? userPresets.map((p) => (p.name === trimmed ? entry : p)) : [...userPresets, entry];
        try {
          await saveUserPresets(next);
          userPresets = next;
          showPopup(`Saved "${trimmed}".`, false);
          renderLeft();
        } catch (e: any) {
          showPopup(`Save failed: ${e.message || e}`, true);
        }
      });
      const settingBtn = button("Setting", () => openPresetManager());
      // Same full width as the dropdown, split 50:50; 5px below it.
      const btnRow = el("div", { class: "flex gap-1.5", style: { marginTop: "5px" } }, [
        el("div", { class: "flex-1" }, [saveBtn]),
        el("div", { class: "flex-1" }, [settingBtn]),
      ]);
      (saveBtn as HTMLElement).style.width = "100%";
      (settingBtn as HTMLElement).style.width = "100%";

      leftPanel.appendChild(
        accordion("preset", "Preset", userMatch ? `★ ${userMatch.name}` : sysMatch ? `${sysMatch.id}. ${sysMatch.label}` : "Custom", () => [
          select(options, selected, (v) => {
            if (v === "__sep_user__" || v === "__sep_sys__") return; // disabled — select() shouldn't land here, but never apply a separator
            if (!v) return; // "— Custom —" itself changes nothing — there's nothing to apply
            if (v.startsWith("u:")) {
              const p = userPresets.find((x) => x.name === v.slice(2));
              if (!p) return;
              applyPreset(state, p);
            } else if (v.startsWith("s:")) {
              const p = PIPELINE_PRESETS.find((x) => String(x.id) === v.slice(2));
              if (!p) return;
              applyPreset(state, p);
            }
            persist();
            renderLeft();
          }),
          btnRow,
          noteText ? el("div", { text: noteText, style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }) : null,
          !userPresetsLoaded ? el("div", { text: "Loading saved presets…", style: { fontSize: "10px", color: C.muted } }) : null,
        ], "Hover a preset to see what it turns on.")
      );
    }

    // Images (mode-specific: First/Last keyframes, Reference images/videos/audios)
    leftPanel.appendChild(
      accordion("images", "Images", assetRefActive(state.assetRef, state.generationMode) ? "Asset Library" : generationModesFor(state).find((m) => m.key === state.generationMode)?.label || "", () => {
        const imgPanel = mountImagePanel(state, ctx);
        ctx._rerenderImages = imgPanel.render;
        return [imgPanel.el];
      })
    );

    // RefMod (ComfyUI-MiniMaxH3Mod): saved reference latents as an ON / OFF layer on top of the Reference images.
    if (state.generationMode === "reference") {
      const rm = (state.refMod = normalizeRefMod(state.refMod));
      const haveRm = refModAvailable(ctx.availability);
      const rmCount = refModNames(rm).length;
      leftPanel.appendChild(
        accordion("refmod", "RefMod",
          rhGen() ? RH_NO : !haveRm ? "Not installed" : rm.on ? (rmCount ? `ON · ${rmCount} mod${rmCount > 1 ? "s" : ""}` : "ON · none picked") : "OFF",
          () => {
            if (rhGen()) return [rhNote()];
            if (!haveRm) return [el("div", {
              html: `⚠ <code>ComfyUI-MiniMaxH3Mod</code> is not installed — RefMod unavailable. Run <b>install_requirements.bat</b>, or clone <a href="${REFMOD_REPO}" target="_blank" style="color:${BRAND}">the repo</a> into custom_nodes and restart.`,
              style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } })];
            const rows: any[] = [checkboxRow("Use RefMod (saved references)", rm.on, (v: boolean) => { rm.on = v; persist(); renderLeft(); },
              { title: "Adds saved reference latents (Asset tab > Mods) on top of the Reference images, through the model's own reference path." })];
            if (!rm.on) return rows;
            const list = (ctx as any).refModList;
            if (!list) listRefMods().then((d: any) => { (ctx as any).refModList = d; renderLeft(); });
            const mods: any[] = list?.mods || [];
            const opts = [{ value: "", label: "(none)" }, ...mods.map((m) => ({ value: m.name, label: `${m.name}  ·  ${m.kind}${m.tokens ? " · " + m.tokens + " tok" : ""}` }))];
            rm.slots.forEach((sl: any, i: number) => {
              if (sl.name && !mods.some((m) => m.name === sl.name) && list) opts.push({ value: sl.name, label: `${sl.name}  ·  (missing)` });
              rows.push(row([
                col([label(`Mod ${i + 1}`), select(opts, sl.name, (v: string) => { sl.name = v; persist(); renderLeft(); })]),
                col([label("Strength"), numberField(sl.strength, (v: number) => { sl.strength = Math.min(1, Math.max(0, v)); persist(); }, 0.05)]),
                col([label("Copies"), numberField(sl.copies, (v: number) => { sl.copies = Math.min(10, Math.max(1, Math.round(v) || 1)); persist(); }, 1)]),
                ...(rm.slots.length > 1 ? [iconBtn("✕", "Remove this mod", () => { rm.slots.splice(i, 1); persist(); renderLeft(); })] : []),
              ]));
            });
            rows.push(row([
              ...(rm.slots.length < REFMOD_MAX_SLOTS ? [button("+ Add RefMod", () => { rm.slots.push({ name: "", strength: 1, copies: 1 }); persist(); renderLeft(); })] : []),
              button("↻ Refresh", async () => { (ctx as any).refModList = await listRefMods(true); renderLeft(); }),
            ]));
            rows.push(col([label("Retention"), numberField(rm.retention, (v: number) => { rm.retention = Math.min(1, Math.max(0, v)); persist(); }, 0.05)]));
            const tok = tokensOf(mods, rm);
            rows.push(el("div", { text: `Reference tokens added: ${tok}${tok > 6000 ? "  (a lot - slower and heavier)" : ""}. Create / delete mods in the Asset tab > Mods.`,
              style: { fontSize: "10px", color: tok > 6000 ? C.warn : C.muted, lineHeight: "1.5" } }));
            return rows;
          },
          "A RefMod must be registered in the Asset tab first: Asset > Mods > \"＋ Register mod\" (make one from library images / videos / audio) or \"⇪ Import mod file\" (a mod file made elsewhere). Only registered mods appear in the list here. Saved references (RefMods) from ComfyUI-MiniMaxH3Mod. They are added to the Reference conditioning, so use them in Reference mode. Strength = how strongly the mod is kept; Copies = repeat it (stronger, but costs its tokens each time).")
      );
    }

    // LoRA
    leftPanel.appendChild(
      accordion("lora", "LoRA", `${(state.loras || []).filter((l) => l.enabled !== false && l.name && l.name !== "none").length} active`, () => [mountLoraPanel()])
    );

    // Pipeline — Acceleration / Upscale / Continuity are separate boxes, not one long
    // panel, so each control group reads as its own thing.
    leftPanel.appendChild(el("div", { text: "Pipeline", style: { color: C.muted, fontSize: "11px", marginTop: "4px", marginBottom: "-2px", textTransform: "uppercase", letterSpacing: "0.04em" } }));

    function gatedSelect(opts: readonly { key: string; label: string }[], blockedFn: (k: string) => string, value: string, onChange: (v: string) => void) {
      return select(
        opts.map((o) => {
          const reason = blockedFn(o.key);
          return { value: o.key, label: reason ? `${o.label} — ${reason}` : o.label, disabled: !!reason };
        }),
        value,
        onChange
      );
    }

    leftPanel.appendChild(
      accordion("turbo", "Turbo", turboSummary(), () => [
        col([gatedSelect(turboModesFor(state.generationMode), (k) => (k === "anyflow2" && (isCloud() || rhOn("minimax_h3")) ? "로컬 전용" : ""), state.turboMode, (v) => {
          state.turboMode = v;
          rememberImgConfig({ turbo_mode: v });
          renderLeft();
        })]),
        ...turboNotes(),
        ...turboSettings(),
      ])
    );

    leftPanel.appendChild(
      accordion("attn", "Attention", attnSummary(), () => [
        col([label("backend"), gatedSelect(ATTN_BACKENDS, (k) => attnBackendBlockedReason(state, k), state.attnBackend, (v) => { state.attnBackend = v; persist(); renderLeft(); })]),
        ...attnBackendSettings(),
        col([label("H3 forward"), gatedSelect(ATTN_FORWARDS, (k) => attnForwardBlockedReason(state, k), state.attnForward, (v) => { state.attnForward = v; persist(); renderLeft(); })]),
        ...attnForwardSettings(),
        (() => {
          const nt = attnForwardOverlapNote(state, state.attnForward);
          return nt ? el("div", { text: `ⓘ ${nt}`, style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }) : null;
        })(),
        ...h3OptimizerSettings(),
      ])
    );

    leftPanel.appendChild(
      accordion("blockCache", "Block Cache", blockCacheSummary(), () => [
        col([select(BLOCK_CACHES.map((b) => {
          const reason = rhGen() && b.key === "fbcache" ? RH_NO : blockCacheBlockedReason(state, b.key);
          return { value: b.key, label: reason ? `${b.label} — ${reason}` : b.label, disabled: !!reason };
        }), cacheNow(), (v) => { state.blockCache = v; persist(); renderLeft(); })]),
        ...blockCacheSettings(),
      ])
    );

    leftPanel.appendChild(
      accordion("spectrum", "Spectrum", state.useSpectrum ? "ON" : "Off", () => [
        checkboxRow("Enabled — independent of Attention/Block Cache (skips whole steps via latent extrapolation, orthogonal axis)", !!state.useSpectrum, (v) => { state.useSpectrum = v; persist(); renderLeft(); }),
        ...(state.useSpectrum ? spectrumSettings() : []),
      ])
    );

    leftPanel.appendChild(
      accordion(
        "modelPatches", "Model Patches",
        [state.useFusedModulation && "Fused Modulation", state.useTorchPatch && "Torch", state.fp16Accum && "fp16"].filter(Boolean).join(" + ") || "Off",
        () => [
          checkboxRow("Fused Modulation (AdaLN scale/shift + gated residual, Triton) — safe with every other axis", !!state.useFusedModulation, (v) => { state.useFusedModulation = v; persist(); renderLeft(); }),
          row([
            col([checkboxRow("Torch settings patch", !!state.useTorchPatch, (v) => { state.useTorchPatch = v; persist(); })]),
            col([checkboxRow("fp16 accumulation", !!state.fp16Accum, (v) => { state.fp16Accum = v; persist(); })]),
          ]),
        ]
      )
    );

    leftPanel.appendChild(
      accordion(
        "upscale",
        "Upscale",
        [
          state.deblurStrength && state.deblurStrength !== "none" ? `Deblur ${state.deblurStrength}` : null,
          UPSCALE_MODES.find((m) => m.key === state.upscaleMode)?.label || "None",
        ]
          .filter(Boolean)
          .join(" + "),
        () => [
          // Deblur is a pre-pass before upscale, not one of its options — each has its own
          // "none", so "Deblur only, no upscale" is a valid, real combination (SPEC_MINIMAX_H3_
          // PER_CLIP_OVERRIDE.md §15). Same resolution either way; this never touches width/height.
          col([
            labelHelp("Deblur (before upscale)", "Sharpens soft or motion-blurred frames at the clip's own resolution — it never changes the size. Runs before whichever upscale is set below, and works with Upscale set to None."),
            needs("TJ_RTXDeblur", select(
              [{ value: "none", label: "None" }, { value: "LOW", label: "Low" }, { value: "MEDIUM", label: "Medium" }, { value: "HIGH", label: "High" }, { value: "ULTRA", label: "Ultra" }],
              state.deblurStrength || "none",
              (v) => { state.deblurStrength = v; persist(); renderLeft(); }
            )),
          ]),
          col([label("Upscale"), select(UPSCALE_MODES.map((m) => { const why = rhGen() && ["recavsr", "taomate"].includes(m.key) ? RH_NO : ""; return { value: m.key, disabled: !!why, label: why ? `${m.label} — ${why}` : m.label }; }), upNow(), (v) => { state.upscaleMode = v; persist(); renderLeft(); })]),
          ...(state.upscaleMode === "rtx"
            ? [
                col([label("Quality"), select(["LOW", "MEDIUM", "HIGH", "ULTRA"].map((q) => ({ value: q, label: q })), state.rtxQuality || "ULTRA", (v) => { state.rtxQuality = v; persist(); })]),
                ...rtxSizeControls(true),
              ]
            : []),
          // FlashVSR (lihaoyun6/ComfyUI-FlashVSR_Ultra_Fast) — only 8 fields are exposed; the
          // rest of FlashVSRInitPipe/FlashVSRNodeAdv is fixed at the shipped API workflow's own
          // values (see buildFlashVSR in graphBuilder.ts).
          ...(state.upscaleMode === "flashvsr"
            ? [
                row([
                  col([label("Model"), select(FLASHVSR_MODELS.map((m) => ({ value: m, label: m })), state.flashvsrModel || "FlashVSR-v1.1", (v) => { state.flashvsrModel = v; persist(); })]),
                  col([label("Mode"), select(FLASHVSR_MODES.map((m) => ({ value: m, label: m })), state.flashvsrMode || "tiny", (v) => { state.flashvsrMode = v; persist(); })]),
                ]),
                row([
                  col([label("Scale (×)"), numberField(state.flashvsrScale ?? 2,
                    // FlashVSRNodeAdv's own `scale` is an INT combo, 2-4 only.
                    (v) => { state.flashvsrScale = Math.min(4, Math.max(2, Math.round(v))); persist(); }, 1)]),
                  col([labelHelp("Tile size", "Set for a 16GB card at 2× — 384px tiles measured ~7m30s per clip. 3× is possible by dropping this to 256px, measured ~18min per clip. A larger tile uses more VRAM; a smaller one trades VRAM for time."),
                    numberField(state.flashvsrTileSize ?? 384,
                      // FlashVSRNodeAdv's own range: 32-1024, step 32.
                      (v) => { state.flashvsrTileSize = Math.min(1024, Math.max(32, Math.round(v))); persist(); }, 32)]),
                ]),
                row([
                  col([label("Tile overlap"), numberField(state.flashvsrTileOverlap ?? 32,
                    // FlashVSRNodeAdv's own range: 8-512, step 8.
                    (v) => { state.flashvsrTileOverlap = Math.min(512, Math.max(8, Math.round(v))); persist(); }, 8)]),
                  col([label("Seed"), numberField(state.flashvsrSeed ?? 42, (v) => { state.flashvsrSeed = v; persist(); }, 1)]),
                ]),
                row([
                  col([label("Seed control"), select(
                    [{ value: "randomize", label: "Random" }, { value: "fixed", label: "Fixed" }, { value: "increment", label: "+1" }, { value: "decrement", label: "-1" }],
                    state.flashvsrSeedMode || "fixed", (v) => { state.flashvsrSeedMode = v; persist(); })]),
                ]),
                checkboxRow("Color fix", state.flashvsrColorFix !== false, (v) => { state.flashvsrColorFix = v; persist(); }),
                el("div", {
                  text: `Currently set for a 16GB card at ${state.flashvsrScale ?? 2}× / ${state.flashvsrTileSize ?? 384}px tiles — the shipped default (2× / 384px) measured ~7m30s per clip; 3× (tile 256px) measured ~18min. No live preview during this pass — the preview box shows a waiting banner instead.`,
                  style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" },
                }),
                !ctx.availability?.FlashVSRNodeAdv ? el("div", {
                  html: "⚠ <code>FlashVSRInitPipe</code>/<code>FlashVSRNodeAdv</code> not installed — install ComfyUI-FlashVSR_Ultra_Fast and restart ComfyUI.",
                  style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" },
                }) : null,
              ]
            : []),
          // ReCaVSR / RelayVSR — all their options (the model files are in Settings → UpScale Model)
          ...((["recavsr", "taomate"].includes(upNow()) || state.upscaleMode === "relayvsr")
            ? [col(vsrOptionRows(state.upscaleMode))]
            : []),
          // SPEC_MINIMAX_H3_INLINE_POSTPROCESS_META.md §6 — only meaningful once deblur or
          // upscale is doing something: off just saves the final clip, on also keeps the raw
          // decode as a separate `_raw` file (never joins a stitch or the last-frame chain).
          ...((state.deblurStrength && state.deblurStrength !== "none") || (state.upscaleMode && state.upscaleMode !== "none")
            ? [checkboxRow("Also save the clip before deblur / upscale", !!state.saveUnprocessed, (v) => { state.saveUnprocessed = v; persist(); })]
            : []),
        ]
      )
    );

    leftPanel.appendChild(
      accordion("continuity", "Continuity", contModes.find((m) => m.key === contNow())?.label || "None", () => [
        col([
          labelHelp("Continuity between clips", [(contModes.find((m) => m.key === contNow()) || ({} as any)).hint || "", "One prompt renders one clip. To make a longer piece that holds together, split the brief into shots — each shot becomes a clip and continuity carries the look forward."].filter(Boolean).join("\n\n")),
          select(contModes.map((m) => { const why = rhGen() && m.key === "onetake" ? RH_NO : m.disabled ? m.reason : ""; return { value: m.key, disabled: !!why, label: why ? `${m.label} — ${why}` : m.label }; }), contNow(), (v) => { state.continuityMode = v; persist(); renderLeft(); }),
        ]),
        ...(contNow() === "onetake"
          ? (() => {
              const onetakeAvailable = !!ctx.availability?.TJ_H3_LatentContinuation;
              return [
                ...(onetakeAvailable
                  ? []
                  : [el("div", {
                      html: "⚠ <code>TJ_H3_LatentContinuation</code> not installed — update the TJ_NODE pack, or switch Continuity to something else.",
                      style: { fontSize: "10px", color: C.warn, lineHeight: "1.5", marginTop: "4px" },
                    })]),
                // The explanations are tooltips on the checkbox and its text, not paragraphs under them.
                checkboxRow("Write prompts with the One-Take rules (Prompt Write / Refine)", !!state.oneTakeLlm, (v) => {
                  state.oneTakeLlm = v; persist(); renderLeft();
                }, { title: "On: the LLM follows the ONE_TAKE guide - one [Shot 1] per clip, the end state of each clip copied into the start of the next, fast actions finished 1.7 s before a clip ends. Extra [Shot N] in a result are folded into [Shot 1]; broken seams are flagged in the review.\nOff: prompts are written as usual.\nA prompt that says \"원테이크\" / \"one take\" turns this on by itself." }),
                checkboxRow("Lock the whole audio stream (with Latent Continuation)", !!state.oneTakeLockAudio, (v) => {
                  state.oneTakeLockAudio = v; persist();
                }),
                checkboxRow("Auto-stitch into one clip when the run finishes (overlap trimmed)", state.oneTakeAutoStitch !== false, (v) => {
                  state.oneTakeAutoStitch = v; persist(); renderLeft();
                }, { title: "On: the stitched result (overlap trimmed) is what lands in the Gallery. Per-clip files and checkpoints stay on disk too, for resuming a stopped run.\nOff: clips stay separate, same as any other run; nothing gets auto-combined." }),
                ...(state.oneTakeAutoStitch !== false
                  ? [
                      checkboxRow(
                        "Replace with Audio Lock source (skip generated audio)",
                        !!state.oneTakeAudioOverride,
                        (v) => { state.oneTakeAudioOverride = v; persist(); },
                        { disabled: !state.audioLock || !state.lockAudioFile,
                          title: "The stitched result's audio track is swapped for the locked source file itself (trimmed to match), instead of the model's generated audio.\nNeeds Audio Lock on with a file selected." }
                      ),
                    ]
                  : []),
              ];
            })()
          : []),
      ])
    );

    // Audio Lock — H3는 레퍼런스 오디오를 참고만 하고 새로 만들기 때문에, 립싱크나
    // 음악 영상처럼 원본 오디오를 그대로 유지해야 할 때 이 락이 필요하다.
    leftPanel.appendChild(accordion("audioLock", "Audio Lock", rhGen() ? RH_NO : state.audioLock ? "ON" : "Off", () => (rhGen() ? [rhNote()] : audioLockControls())));

    // Sampling — sampler/scheduler/denoise + sigma shift, moved from Settings so they sit next
    // to Steps/Turbo as per-run controls instead of fixed config.
    leftPanel.appendChild(
      accordion("sampling", "Sampling", `${state.sampler || "er_sde"} · ${state.scheduler || "simple"}`, () => [
        row([
          col([label("Sampler"), select(withCurrent(FULL_SAMPLERS, state.sampler || "er_sde").map((s) => ({ value: s, label: s })), state.sampler || "er_sde", (v) => { state.sampler = v; persist(); })]),
          col([label("Scheduler"), select(withCurrent(FULL_SCHEDULERS, state.scheduler || "simple").map((s) => ({ value: s, label: s })), state.scheduler || "simple", (v) => { state.scheduler = v; persist(); })]),
        ]),
        col([label("Denoise"), n(state.denoise ?? 1.0, (v) => (state.denoise = v), 0.01)]),
        row([
          col([label("shift_video"), n(state.shiftVideo ?? 12, (v) => (state.shiftVideo = v), 0.5)]),
          col([label("shift_audio"), n(state.shiftAudio ?? 3, (v) => (state.shiftAudio = v), 0.5)]),
        ]),
        el("div", { text: "Sigma shift feeds MiniMaxH3SigmaShift.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
      ])
    );

    // Steps — exactly one field is ever editable: whichever count the run will actually use.
    // Turbo's own step count lives in the Turbo accordion next to its LoRA/strength instead.
    leftPanel.appendChild(
      (() => {
        // Only editable when no Turbo is in effect (None, or a Turbo mode that fell back to none
        // because its LoRA isn't set) — otherwise the Turbo section's own step count is what runs.
        const eff = turboEffective(state, ctx.availability);
        const turboActive = eff !== "none";
        const stepsInput = numberField(state.steps ?? 20, (v) => { state.steps = Math.max(1, Math.round(v)); persist(); }, 1);
        const stepsHint = el("div", {
          text: turboActive
            ? `Turbo is on — ${effectiveSteps(state, ctx.availability)} steps from the Turbo section are used instead.`
            : "Used as-is.",
          style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" },
        });
        if (turboActive) {
          (stepsInput as HTMLInputElement).disabled = true;
          stepsInput.style.opacity = "0.4";
        }
        baseStepsRefs = { input: stepsInput as HTMLInputElement, hint: stepsHint };
        // The explanation is a "?" tooltip on the title (node c037056).
        return accordion("steps", "Steps", turboActive ? `${effectiveSteps(state, ctx.availability)} (turbo)` : String(state.steps ?? 20), () => [stepsInput], stepsHint.textContent || "");
      })()
    );

    leftOuter.appendChild(seedGenWrap);
  }

  // ══ LoRA panel ══════════════════════════════════════════════════════════
  let availableLoras: string[] = [];
  let frLoraFetchTried = false;   // Face Refine asks for the LoRA list once (an empty list must not loop)

  function mountLoraPanel() {
    const wrap = el("div");
    function render() {
      clear(wrap);
      const loras = state.loras || [];
      const countEl = label("");
      const refreshCount = () => {
        const on = loras.filter((l) => l.enabled !== false && l.name && l.name !== "none").length;
        countEl.textContent = `LoRA (${on}/${loras.length} on)`;
      };
      refreshCount();

      const reload = el("button", {
        type: "button", text: "⟳", title: "Rescan the LoRA folder",
        style: { flexShrink: "0", cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "1px 7px", borderRadius: "5px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` },
      });
      reload.addEventListener("click", async () => {
        reload.disabled = true;
        reload.textContent = "…";
        try {
          const before = availableLoras.length;
          const d = await getModels();
          availableLoras = d.loras || [];
          const after = availableLoras.length;
          showPopup(after === before ? `LoRA list refreshed — ${after} found.` : `LoRA list refreshed — ${after} found (${after - before > 0 ? "+" : ""}${after - before}).`, false);
        } catch {
          showPopup("Could not refresh the model list — check that ComfyUI is running.", true);
        }
        reload.disabled = false;
        reload.textContent = "⟳";
        render();
      });

      const head0 = el("div", { class: "flex items-center gap-1.5" });
      head0.append(countEl, el("div", { class: "flex-1" }), reload);
      const kids: (Node | null)[] = [head0];
      const all = ["none", ...availableLoras.filter((x) => x !== "none")];

      loras.forEach((l, i) => {
        const off = l.enabled === false;
        const card = el("div", {
          class: "flex flex-col gap-1.5 p-1.5 rounded-md",
          style: { border: `1px solid ${off ? C.dim : C.border}`, opacity: off ? "0.55" : "1" },
        });

        const head = el("div", { class: "flex items-center gap-1.5" });
        const tog = el("button", {
          type: "button", text: off ? "OFF" : "ON",
          style: { flexShrink: "0", cursor: "pointer", fontFamily: "inherit", fontSize: "10px", padding: "3px 9px", borderRadius: "10px", border: "none", fontWeight: "700", background: off ? "#444" : BRAND, color: "#fff" },
        });
        tog.title = off ? "Switched off — neither the weights nor its trigger words are used" : "Switched on";
        tog.addEventListener("click", () => { l.enabled = off; persist(); render(); });

        const del = el("button", {
          type: "button", text: "✕", title: "Remove",
          style: { flexShrink: "0", cursor: "pointer", fontFamily: "inherit", fontSize: "11px", background: "transparent", color: C.err, border: "none", padding: "2px 4px" },
        });
        del.addEventListener("click", () => { state.loras.splice(i, 1); persist(); render(); });

        const strWrap = el("div", { class: "shrink-0", style: { width: "62px" } });
        strWrap.appendChild(numberField(l.strength ?? 1.0, (v) => { l.strength = v; persist(); }, 0.05));

        head.append(tog, el("div", { class: "flex-1" }), strWrap, del);

        const tw = el("input", {
          type: "text", placeholder: "Trigger word…",
          style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "4px", padding: "4px 6px", fontSize: "11px", fontFamily: "inherit", outline: "none" },
        }) as HTMLInputElement;
        tw.value = l.triggerWord || "";
        tw.title = "Added to every clip's prompt while this LoRA is on";
        tw.addEventListener("input", () => { l.triggerWord = tw.value; persist(); });

        const picker = loraSelect(all, l.name || "none", async (v) => {
          const prev = l.name;
          l.name = v;
          persist();
          if (v && v !== "none") {
            if (v !== prev) { l.triggerWord = ""; tw.value = ""; }
            if (!l.triggerWord) {
              tw.placeholder = "Loading…";
              try {
                const d = await getLoraTriggers(v);
                if (d.ok && d.triggers?.length) {
                  l.triggerWord = d.triggers.join(", ");
                  tw.value = l.triggerWord;
                  persist();
                }
              } catch {}
              tw.placeholder = "Trigger word…";
            }
          } else {
            l.triggerWord = "";
            tw.value = "";
            persist();
          }
          refreshCount();
        });

        card.append(head, picker.el, tw);
        kids.push(card);
      });

      const add = el("button", {
        type: "button", text: "+ Add LoRA",
        style: { width: "100%", cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "6px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` },
      });
      add.addEventListener("click", () => {
        if (!state.loras) state.loras = [];
        if (state.loras.length >= 4) { showPopup("4 LoRAs max.", true); return; }
        state.loras.push({ name: "none", strength: 1.0, triggerWord: "", enabled: true });
        persist();
        render();
      });
      kids.push(add);
      wrap.appendChild(panel(kids));
    }
    if (!availableLoras.length) {
      getModels()
        .then((d) => { availableLoras = d.loras || []; render(); })
        .catch(() => {});
    }
    render();
    return wrap;
  }

  // ── Postprocess mode (generationMode "postprocess") ─────────────────────────────────────
  // A chained post-effect pipeline applied to an already-rendered/uploaded clip, separate from
  // generation — Deblur -> Denoise -> Upscale -> Skin Retouch -> Add Grain -> Interpolate ->
  // Resize (fixed order A-H, each step independently toggled). PORT_LEDGER row 428.
  let _ppSrcInfo: { width?: number; height?: number; duration?: number; fps?: number } | null = null;
  async function loadPpSrcInfo() {
    _ppSrcInfo = null;
    if (!state.ppSource) { renderLeft(); return; }
    try {
      const d = await getMediaInfo(state.ppSource);
      if (d && d.ok) _ppSrcInfo = d;
    } catch {}
    renderLeft();
  }
  function setPpSource(inputFilename: string, kind: string, item?: any) {
    state.ppSource = inputFilename; state.ppSourceKind = kind;
    let m = (item && item.meta) || {};
    if (typeof m === "string") { try { m = JSON.parse(m); } catch { m = {}; } }
    const durM = m.durationSeconds || m.seconds || (m.frames && m.fps ? m.frames / m.fps : 0) || 0;
    state.ppSourceMeta = (m.w || m.h || m.fps || m.frames || durM)
      ? { w: m.w || 0, h: m.h || 0, fps: m.fps || 0, frames: m.frames || 0, duration: durM }
      : null;
    // The full source meta (prompt, seed, loras, everything) — kept separately so a real
    // (non-preview) run can spread it forward onto the output's own meta, same shape the
    // gallery's own post-process tools use.
    state.ppSourceFullMeta = (m && Object.keys(m).length) ? m : null;
    // A different source invalidates any preview range picked against the old clip's length —
    // 0/0 (whole clip) is always safe regardless of the new duration.
    state.ppPreviewStart = 0; state.ppPreviewEnd = 0;
    ppPreviewStartIn.value = "0"; ppPreviewEndIn.value = "0";
    _ppSrcInfo = null;
    persist(); renderLeft();
    loadPpSrcInfo();
  }

  function renderPostprocessLeft() {
    setLeftLocked(false);
    leftPanel.innerHTML = "";

    // ── source clip ──────────────────────────────────────────────────────
    const srcKids: (Node | null)[] = [label("Source clip")];
    const hasSrc = !!state.ppSource;
    const card = el("div", { style: {
      position: "relative", width: "100%", aspectRatio: "16 / 9", background: "#000",
      borderRadius: "8px", overflow: "hidden", border: `1px solid ${hasSrc ? BRAND : C.border}`,
      display: "flex", alignItems: "center", justifyContent: "center",
    } });
    if (hasSrc) {
      const vid = el("video", {
        src: `${comfyApi.base}/view?filename=${encodeURIComponent(state.ppSource)}&type=input`,
        muted: true, loop: true, playsinline: true, preload: "metadata",
        style: { width: "100%", height: "100%", objectFit: "contain", background: "#000", display: "block", cursor: "pointer" },
      }) as HTMLVideoElement;
      vid.addEventListener("click", () => { vid.paused ? vid.play() : vid.pause(); });
      applySourceCardAspect(card, vid);
      card.appendChild(vid);
      card.appendChild(el("button", {
        type: "button", text: "✕", title: "Clear source", style: {
          position: "absolute", top: "6px", right: "6px", zIndex: "3", width: "24px", height: "24px",
          border: "none", borderRadius: "6px", background: "rgba(0,0,0,0.7)", color: "#fff", cursor: "pointer", fontSize: "12px",
        },
        onclick: () => { state.ppSource = ""; state.ppSourceKind = "gallery"; state.ppSourceMeta = null; _ppSrcInfo = null; persist(); renderLeft(); },
      }));
      srcKids.push(card);
      const info = _ppSrcInfo, sm = state.ppSourceMeta || ({} as any);
      const dur = info?.duration || sm.duration || 0;
      const w = info?.width || sm.w || 0, h = info?.height || sm.h || 0;
      let fpsV = info?.fps || sm.fps || 0;
      if (!fpsV && sm.frames && dur) fpsV = sm.frames / dur;
      const fmtT = (s: number) => { s = Math.max(0, s || 0); const m = Math.floor(s / 60); const ss = Math.floor(s % 60); return `${m}:${String(ss).padStart(2, "0")}`; };
      srcKids.push(el("div", {
        style: { display: "flex", alignItems: "center", gap: "16px", padding: "4px 2px", fontSize: "11px", color: C.text },
      }, [
        el("span", { text: fmtT(dur) }),
        el("span", { text: fpsV ? `${Math.round(fpsV)}fps` : "—", style: { color: fpsV ? C.text : C.muted } }),
        el("span", { text: w && h ? `${w}x${h}` : "—", style: { color: w && h ? C.text : C.muted } }),
      ]));
    } else {
      card.appendChild(el("div", { text: "no source clip", style: { color: C.muted, fontSize: "12px" } }));
      srcKids.push(card);
    }
    const ppFileInp = el("input", { type: "file", accept: "video/*", style: { display: "none" } }) as HTMLInputElement;
    ppFileInp.addEventListener("change", async () => {
      const f = ppFileInp.files?.[0]; ppFileInp.value = "";
      if (!f) return;
      try { showPopup("Uploading…", false); const name = await uploadMedia(f); setPpSource(name, "upload"); }
      catch (e: any) { showPopup(e.message, true); }
    });
    const ppGalBtn = button("🖼 From gallery", () => galleryOv.showPicker((inputFilename, item) => setPpSource(inputFilename, "gallery", item)));
    const ppUpBtn = button("⬆ Upload", () => ppFileInp.click());
    ppGalBtn.style.flex = "1"; ppUpBtn.style.flex = "1";
    srcKids.push(el("div", { style: { display: "flex", gap: "8px" } }, [ppGalBtn, ppUpBtn]));
    srcKids.push(ppFileInp);
    leftPanel.appendChild(panel(srcKids));

    // ── A. Deblur ────────────────────────────────────────────────────────
    leftPanel.appendChild(accordion("ppDeblur", "A. Deblur", state.ppDeblurOn ? (state.ppDeblurStrength || "MEDIUM") : "OFF", () => [
      checkboxRow("Enable Deblur (RTX Deblur)", state.ppDeblurOn, (v) => { state.ppDeblurOn = v; persist(); renderLeft(); }),
      state.ppDeblurOn ? row([col([label("Strength"), select(
        ["LOW", "MEDIUM", "HIGH", "ULTRA"].map((s) => ({ value: s, label: s })),
        state.ppDeblurStrength || "MEDIUM", (v) => { state.ppDeblurStrength = v; persist(); })])]) : null,
    ]));

    // ── B. Denoise ───────────────────────────────────────────────────────
    leftPanel.appendChild(accordion("ppDenoise", "B. Denoise", state.ppDenoiseOn ? (state.ppDenoiseStrength || "MEDIUM") : "OFF", () => [
      checkboxRow("Enable Denoise (RTX Denoise)", state.ppDenoiseOn, (v) => { state.ppDenoiseOn = v; persist(); renderLeft(); }),
      state.ppDenoiseOn ? row([col([label("Strength"), select(
        ["LOW", "MEDIUM", "HIGH", "ULTRA"].map((s) => ({ value: s, label: s })),
        state.ppDenoiseStrength || "MEDIUM", (v) => { state.ppDenoiseStrength = v; persist(); })])]) : null,
    ]));

    // ── C. Upscale — 1. FlashVSR, 2. RTX VSR (TJ), 3. Model — reuses the shared upscaleMode/
    // upscaleModel/rtx*/flashvsr* state fields the main Upscale accordion + gallery Upscale bar
    // already use; only this on/off flag and the menu order/labels are Postprocess-specific.
    const PP_UPSCALE_METHODS = [
      { value: "h3lat", label: "Latent Upscale (Use H3)" },
      { value: "flashvsr", label: "FlashVSR" },
      { value: "recavsr", label: "ReCaVSR" },
      { value: "relayvsr", label: "RelayVSR" },
      { value: "taomate", label: "TaoMate-RefVSR" },
      { value: "ltx", label: "LTX 2.5 Upscale" },
      { value: "rtx", label: "RTX VSR(TJ)" },
      { value: "model", label: "Model" },
    ];
    const localDot = (node: HTMLElement) => {
      if (isCloud() || rhOn("minimax_h3")) {
        node.title = "Local Backend";
        node.dataset.localBox = "1";
        node.appendChild(el("span", { style: { display: "inline-block", width: "0.6em", height: "0.6em", marginLeft: "8px", borderRadius: "50%", background: "#9be15d" } }));
      }
      return node;
    };
    leftPanel.appendChild(accordion("ppUpscale", "C. Upscale",
      state.ppUpscaleOn ? ((state.upscaleMode && state.upscaleMode !== "none" ? state.upscaleMode : "flashvsr")
        + (state.ppUpscale2On && state.upscaleMode !== "rtx" ? " → rtx" : "")) : "OFF", () => {
        const kids: (Node | null)[] = [checkboxRow("Enable Upscale", state.ppUpscaleOn, (v) => { state.ppUpscaleOn = v; persist(); renderLeft(); })];
        if (!state.ppUpscaleOn) return kids;
        const method = state.upscaleMode && state.upscaleMode !== "none" ? state.upscaleMode : "flashvsr";
        kids.push(row([col([label("Method"), select(PP_UPSCALE_METHODS, method, (v) => { state.upscaleMode = v; persist(); renderLeft(); })])]));
        if (method === "flashvsr") {
          kids.push(row([
            col([label("Model"), select(FLASHVSR_MODELS.map((m) => ({ value: m, label: m })), state.flashvsrModel || "FlashVSR-v1.1", (v) => { state.flashvsrModel = v; persist(); })]),
            col([label("Mode"), select(FLASHVSR_MODES.map((m) => ({ value: m, label: m })), state.flashvsrMode || "tiny", (v) => { state.flashvsrMode = v; persist(); })]),
          ]));
          kids.push(row([
            col([label("Scale"), numberField(state.flashvsrScale ?? 2, (v) => { state.flashvsrScale = Math.min(4, Math.max(2, Math.round(v))); persist(); }, 1)]),
            col([label("Tile"), numberField(state.flashvsrTileSize ?? 384, (v) => { state.flashvsrTileSize = Math.max(32, Math.round(v)); persist(); }, 32)]),
          ]));
        } else if (method === "recavsr" || method === "relayvsr" || method === "taomate") {
          kids.push(...vsrOptionRows(method));
        } else if (method === "rtx") {
          kids.push(...rtxSizeControlsKeyed(RTX_KEYS_SOLO));
        } else if (method === "h3lat") {
          // The 7+1 last-step options, kept separately for Postprocess (pp*). The models come from Settings; the Turbo LoRAs are this panel's own.
          const tiled = state.ppH3Upscaler === "tiled";
          const kind = ppH3Kind(state.ppSourceFullMeta);
          if (!availableLoras.length) getModels().then((d) => { availableLoras = d.loras || []; renderLeft(); }).catch(() => {});
          const loraOptsPp = ["none", ...availableLoras.filter((x) => x !== "none")];
          const baseName = (p: any) => String(p || "").split(/[\\/]/).pop();
          kids.push(col([label("Turbo"), select([{ value: "pdd", label: "Turbo LoRA (Basic)" }, { value: "none", label: "None (8-step checkpoint)" }],
            state.ppH3TurboMode, (v) => { state.ppH3TurboMode = v; persist(); renderLeft(); })]));
          if (state.ppH3TurboMode === "pdd") {
            kids.push(col([label(`Turbo LoRA (Basic)${kind === "fl" ? " ●" : ""}`),
              loraSelect(loraOptsPp, state.ppH3PddFile || "none", (v) => { state.ppH3PddFile = v; persist(); }).el]));
            kids.push(col([label(`Turbo LoRA (Reference)${kind === "ref" ? " ●" : ""}`),
              loraSelect(loraOptsPp, state.ppH3PddFileReference || "none", (v) => { state.ppH3PddFileReference = v; persist(); }).el]));
            kids.push(col([label("lora strength"), numberField(state.ppH3PddStrength ?? 1.0, (v) => { state.ppH3PddStrength = v; persist(); }, 0.05)]));
          }
          {
            // slot-style switch, same as the 7+1 "Last step model": left = the main model of this clip's family, right = the fixed one
            const fixed = !!state.ppH3LastFixed;
            const slot = (text: string, on: boolean) => el("div", { text, style: {
              flex: "1", textAlign: "center", padding: "4px 6px", fontSize: "11px", cursor: "pointer",
              background: on ? "#7c3aed" : "transparent", color: on ? "#fff" : C.muted, fontWeight: on ? "700" : "400",
            }, onclick: () => { state.ppH3LastFixed = !fixed; persist(); renderLeft(); } });
            const mainModel = baseName(kind === "ref" ? state.unetReference : state.unetFirstLast);
            const fixedModel = baseName(state.hiresLastModel);
            kids.push(col([label("Model"),
              el("div", { style: { display: "flex", border: `1px solid ${C.border}`, borderRadius: "6px", overflow: "hidden" } },
                [slot("Same as generation", !fixed), slot("Fixed model", fixed)]),
              el("div", { text: fixed ? (fixedModel || "⚠ none set — Settings → Models → Split Sigma last step")
                                      : (mainModel || `⚠ none set — Settings → Models (${kind === "ref" ? "Reference" : "First/Last"})`),
                style: { fontSize: "10px", color: (fixed ? fixedModel : mainModel) ? C.muted : C.warn, wordBreak: "break-all" } })]));
          }
          const half = (text: string, on: boolean, tip: string, v: "h3" | "tiled") => el("div", { text, title: tip, style: {
            flex: "1", textAlign: "center", padding: "4px 6px", fontSize: "11px", cursor: "pointer",
            background: on ? "#7c3aed" : "transparent", color: on ? "#fff" : C.muted, fontWeight: on ? "700" : "400",
          }, onclick: () => { state.ppH3Upscaler = v; persist(); renderLeft(); } });
          kids.push(col([label("Upscaler"),
            el("div", { style: { display: "flex", border: `1px solid ${C.border}`, borderRadius: "6px", overflow: "hidden" } },
              [half("H3 Latent Upscaler", !tiled, "A : 기존 방식 : H3 Latent Up Scaler", "h3"),
               localDot(half("H3 Latent Upscale Tiled (TJ)", tiled, "B : 신규 추가 : H3 Latent Upscale Tiled (TJ)", "tiled"))])]));
          if (tiled) kids.push(col([label("Latent upscale"), select([
            { value: "neural", label: "Neural (trained upscaler)" },
            { value: "bicubic", label: "Bicubic (plain interpolation)" },
            { value: "trilinear", label: "Trilinear (plain interpolation)" }],
            state.ppH3UpModel, (v) => { state.ppH3UpModel = v; persist(); })]));
          {
            const ppHighTip = "Tiled upscale samples tile by tile and takes a long time, so HIGH Sigma step 1 is recommended.";
            const ppTotal = () => Math.max(2, Math.round(state.ppH3Steps ?? 8));
            const ppHigh = () => Math.min(ppTotal() - 1, Math.max(1, Math.round(state.ppH3HighSteps ?? 1)));
            const ppDesc = el("div", { style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } });
            const ppText = () => `Turbo step = the step count this clip was made with (its Turbo LoRA: 4, 6, 8 …); the schedule is LOW ${ppTotal() - ppHigh()} + HIGH ${ppHigh()}. The clip is upscaled, then only the HIGH Sigma steps are sampled (refine). `
              + (tiled ? "Tiled is slow, so HIGH Sigma step 1 is recommended." : "HIGH 1 is recommended.");
            ppDesc.textContent = ppText();
            const ppTotalF = numberField(ppTotal(), (v) => {
              state.ppH3Steps = Math.max(2, Math.round(v)); state.ppH3HighSteps = ppHigh(); persist();
              ppHighF.value = String(ppHigh()); ppDesc.textContent = ppText();
            }, 1);
            const ppHighF: HTMLInputElement = numberField(ppHigh(), (v) => {
              state.ppH3HighSteps = Math.min(ppTotal() - 1, Math.max(1, Math.round(v))); persist(); ppDesc.textContent = ppText();
            }, 1);
            kids.push(row([
              col([label("Turbo step"), ppTotalF]),
              col([tiled ? labelHelp("HIGH Sigma step", ppHighTip) : label("HIGH Sigma step"), ppHighF]),
            ]), ppDesc);
          }
          kids.push(checkboxRow("Bypass H3 Memory Optimization", !!state.ppH3NoOpt, (v) => { state.ppH3NoOpt = v; persist(); },
            { title: "Skip only the H3 Memory Optimization node. Use it with FastH3 checkpoints." }));
          // Typing in Final MP must not rebuild the panel (that dropped focus and scrolled to the top); the two warnings update in place.
          const warnStyle = { fontSize: "10px", color: C.warn, lineHeight: "1.5" };
          const ratioWarn = el("div", { style: warnStyle });
          const vramWarn = el("div", { text: "⚠ On a 16 GB VRAM card, above 1.6 MP the H3 Latent Upscaler can run out of VRAM and spill to the CPU (an hour or more). 1.6 is its sweet spot; H3 Latent Upscale Tiled (TJ) handles 2.0 and above.",
            style: warnStyle });
          const refreshMpWarns = () => {
            // The neural latent upscaler is made for about 2x; at a ratio near 1 it leaves a diagonal grid on fine textures.
            const sm: any = state.ppSourceMeta || {};
            const mpNow = tiled ? state.ppH3TiledFinalMp : state.ppH3FinalMp;
            const ratio = sm.w && sm.h ? Math.sqrt(mpNow * 1e6 / (sm.w * sm.h)) : 0;
            const showRatio = !!ratio && ratio < 1.3 && !(tiled && state.ppH3UpModel !== "neural");
            ratioWarn.style.display = showRatio ? "" : "none";
            if (showRatio) ratioWarn.textContent = `⚠ This is a ×${ratio.toFixed(2)} upscale. The neural upscaler is made for about ×2 and leaves a diagonal grid on fine textures (hair, fabric) near ×1. `
              + (tiled ? "Raise Final MP, or switch Latent upscale to Bicubic for a small ratio." : "Raise Final MP, or use H3 Latent Upscale Tiled (TJ) with Bicubic for a small ratio.");
            // the TJ Tiled node samples in tiles, so it can go past what fits in VRAM; the whole-picture step cannot
            vramWarn.style.display = !tiled && (state.ppH3FinalMp ?? 1.6) > 1.6 ? "" : "none";
          };
          kids.push(col([label("Final MP"), numberField(tiled ? state.ppH3TiledFinalMp : state.ppH3FinalMp,
            (v) => { (state as any)[tiled ? "ppH3TiledFinalMp" : "ppH3FinalMp"] = Math.max(0.1, v); persist(); refreshMpWarns(); }, 0.1)]));
          refreshMpWarns();
          kids.push(ratioWarn, vramWarn);
          kids.push(col([label("Activation chunk rows"), numberField(state.ppH3ChunkRows ?? 2048,
            (v) => { state.ppH3ChunkRows = Math.max(256, Math.round(v)); persist(); }, 256)]));
          // a long clip is upscaled in pieces, one after the other, then joined (the controls only show/hide, so the column stays put)
          const ppH3SplitWrap = ppH3SplitControls();
          ppH3SplitWrap.style.display = state.ppH3Split ? "" : "none";
          kids.push(checkboxRow("Split mode (long clips)", !!state.ppH3Split, (v) => { state.ppH3Split = v; persist(); ppH3SplitWrap.style.display = v ? "" : "none"; },
            { title: "Cut a long clip into pieces of the length you set, upscale each piece on its own queue turn, then join them with ffmpeg into one clip." }));
          kids.push(ppH3SplitWrap);
          kids.push(el("div", { text: (tiled
              ? `H3 Latent Upscale Tiled (TJ): encodes the clip, runs one step at its own size${kind === "fl" ? " (first and last frame as keyframes)" : ""}, then the Tiled node upscales to Final MP and runs its tile step on the prompt alone. `
              : `Re-runs only the HIGH Sigma steps of an H3 clip (its Turbo step = LOW + HIGH): upscales the latent to Final MP, then runs those steps${kind === "fl" ? " with the first and last frame as keyframes" : ""}. `)
            + `This clip runs as ${kind === "ref" ? "Reference (REF2VA)" : "First/Last (FL2VA)"} (● marks the LoRA it uses). `
            + "These settings are separate from the main H3 modes. A ONE STUDIO H3 clip's saved prompt is used as it is (no LLM); without it, the first and last frame are read and written as a First/Last brief.",
            style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }));
        } else if (method === "ltx") {
          if (!ltxUpscaleReady(state)) {
            kids.push(el("div", { text: "⚙ Set the LTX 2.5 models first (Settings → LTX 2.5 Upscale) — missing: " + ltxUpscaleMissing(state).join(", "),
              style: { fontSize: "11px", color: C.warn, lineHeight: "1.5" } }));
          }
          kids.push(label("UPSCALE SETTING"), ...ltxRefineRows(),
            ltxSplitControls(() => _ppSrcInfo?.duration || state.ppSourceMeta?.duration || 0),
            label("LTX LoRA"), makeLtxLoraWrap(),
            el("div", { text: "The prompt comes from the clip's own ONE STUDIO meta, otherwise it is written from sampled frames. Split mode cuts a long clip into pieces (each continues from the last frame of the one before) and joins them; Preview always runs the range in one pass.",
              style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }));
        } else {
          kids.push(row([col([label("Model"), select(
            (ctx.availableModels?.upscale_models || ["none"]).map((m: string) => ({ value: m, label: m })),
            state.upscaleModel || "none", (v) => { state.upscaleModel = v; persist(); })])]));
        }
        // 2-pass: only FlashVSR / Model can be followed by an RTX VSR pass (RTX itself would just
        // be run twice), and the second pass is always RTX VSR (TJ) with its own settings.
        if (method !== "rtx") {
          kids.push(checkboxRow("2-pass: run RTX VSR (TJ) on the result", !!state.ppUpscale2On,
            (v) => { state.ppUpscale2On = v; persist(); renderLeft(); }));
          if (state.ppUpscale2On) {
            kids.push(el("div", { text: "2nd pass — RTX VSR (TJ)", style: { fontSize: "11px", fontWeight: "700", color: BRAND } }));
            kids.push(...rtxSizeControlsKeyed(RTX_KEYS_PASS2));
            kids.push(el("div", {
              text: `${(PP_UPSCALE_METHODS.find((m) => m.value === method) || { label: "Model" }).label} → RTX VSR → next effect. These RTX settings belong to the 2nd pass only; the standalone RTX VSR method keeps its own. Scale multiplies the first pass's output; Short / Long / W×H are sized by the node from the frames it receives (needs a TJ_NODE with those options).`,
              style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }));
          }
        }
        return kids;
      }));

    // ── D. Skin Retouch — right after Upscale (matches the reference tool's own layout). ───
    leftPanel.appendChild(accordion("ppSkinRetouch", "D. Skin Retouch", state.ppSkinRetouchOn ? "on" : "OFF", () => [
      checkboxRow("Enable Skin Retouch (TJ)", state.ppSkinRetouchOn, (v) => { state.ppSkinRetouchOn = v; persist(); renderLeft(); }),
      !state.ppSkinRetouchOn ? null : row([
        col([label("Evenness"), numberField(state.ppSkinEvenness ?? 0, (v) => { state.ppSkinEvenness = Math.max(0, Math.min(1, v)); persist(); }, 0.1)]),
        col([label("Smoothing"), numberField(state.ppSkinSmoothing ?? 0, (v) => { state.ppSkinSmoothing = Math.max(0, Math.min(1, v)); persist(); }, 0.1)]),
      ]),
      !state.ppSkinRetouchOn ? null : row([
        col([label("Redness"), numberField(state.ppSkinRedness ?? 0, (v) => { state.ppSkinRedness = Math.max(0, Math.min(1, v)); persist(); }, 0.1)]),
        col([label("Shine"), numberField(state.ppSkinShine ?? 0, (v) => { state.ppSkinShine = Math.max(0, Math.min(1, v)); persist(); }, 0.1)]),
      ]),
      !state.ppSkinRetouchOn ? null : row([
        col([label("Blemish"), select([{ value: "off", label: "Off" }, { value: "subtle", label: "Subtle" }, { value: "strong", label: "Strong" }],
          state.ppSkinBlemishMode || "off", (v) => { state.ppSkinBlemishMode = v; persist(); })]),
        col([label("Microtexture"), numberField(state.ppSkinMicrotexture ?? 0, (v) => { state.ppSkinMicrotexture = Math.max(0, Math.min(3, v)); persist(); }, 0.1)]),
      ]),
      !state.ppSkinRetouchOn ? null : checkboxRow("Preserve marks (moles/scars)", state.ppSkinPreserveMarks !== false, (v) => { state.ppSkinPreserveMarks = v; persist(); }),
    ]));

    // ── E. Add Grain ─────────────────────────────────────────────────────
    leftPanel.appendChild(accordion("ppGrain", "E. Add Grain", state.ppGrainOn ? "on" : "OFF", () => [
      checkboxRow("Enable Add Grain (GLSL film grain)", state.ppGrainOn, (v) => { state.ppGrainOn = v; persist(); renderLeft(); }),
      !state.ppGrainOn ? null : row([
        col([label("Amount"), numberField(state.ppGrainAmount ?? 0.25, (v) => { state.ppGrainAmount = Math.max(0, Math.min(1, v)); persist(); }, 0.05)]),
        col([label("Size"), numberField(state.ppGrainSize ?? 0.1, (v) => { state.ppGrainSize = Math.max(0.01, v); persist(); }, 0.05)]),
      ]),
      !state.ppGrainOn ? null : row([
        col([label("Color"), numberField(state.ppGrainColor ?? 0, (v) => { state.ppGrainColor = Math.max(0, Math.min(1, v)); persist(); }, 0.1)]),
        col([label("Lum bias"), numberField(state.ppGrainLumBias ?? 0, (v) => { state.ppGrainLumBias = Math.max(0, Math.min(1, v)); persist(); }, 0.1)]),
      ]),
      !state.ppGrainOn || !ctx.availability?.TJ_FilmGrain ? null : checkboxRow("Animated (different grain every frame)", state.ppGrainAnimated !== false, (v) => { state.ppGrainAnimated = v; persist(); }),
      !state.ppGrainOn ? null : row([col([label("Noise"), select(
        [{ value: "smooth", label: "Smooth" }, { value: "grainy", label: "Grainy" }],
        state.ppGrainNoiseMode || "smooth", (v) => { state.ppGrainNoiseMode = v; persist(); })])]),
    ]));

    // ── F. Interpolate ───────────────────────────────────────────────────
    leftPanel.appendChild(accordion("ppInterpolate", "F. Interpolate", state.ppInterpolateOn ? `${FPS} → ${state.ppInterpolateTargetFps ?? FPS * 2}fps` : "OFF", () => [
      checkboxRow("Enable Interpolate (RIFE)", state.ppInterpolateOn, (v) => { state.ppInterpolateOn = v; persist(); renderLeft(); }),
      !state.ppInterpolateOn ? null : row([
        col([label(`${FPS} fps →`), numberField(state.ppInterpolateTargetFps ?? FPS * 2, (v) => { state.ppInterpolateTargetFps = Math.max(FPS + 1, Math.round(v)); persist(); }, 1)]),
        col([label("Scale"), select(["0.25", "0.5", "1.0", "2.0", "4.0"].map((v) => ({ value: v, label: v })),
          String(state.ppInterpolateScale ?? 1.0), (v) => { state.ppInterpolateScale = parseFloat(v); persist(); })]),
      ]),
    ]));

    // ── G. Motion Smooth ─────────────────────────────────────────────────
    // TJ_MotionSmooth (TJ_NODE v2.39.0+). Listed before Resize, but in the chain it runs right after Skin
    // Retouch (before Grain and Interpolate). Needs rife49.pth.
    leftPanel.appendChild(accordion("ppMotion", "G. Motion Smooth", state.ppMotionOn ? "on" : "OFF", () => [
      checkboxRow("Enable Motion Smooth (TJ)", state.ppMotionOn, (v) => { state.ppMotionOn = v; persist(); renderLeft(); }),
      !state.ppMotionOn ? null : checkboxRow("Fix timing (re-time frames that are off)", state.ppMotionFixTiming !== false, (v) => { state.ppMotionFixTiming = v; persist(); }),
      !state.ppMotionOn ? null : checkboxRow("Motion blur (only where things move)", state.ppMotionBlur !== false, (v) => { state.ppMotionBlur = v; persist(); renderLeft(); }),
      !state.ppMotionOn || state.ppMotionBlur === false ? null : row([
        col([label("Blur strength (0–3)"), numberField(state.ppMotionBlurStrength ?? 1.0, (v) => { state.ppMotionBlurStrength = Math.max(0, Math.min(3, v)); persist(); }, 0.1)]),
      ]),
      !state.ppMotionOn ? null : el("div", { text: "Same size, frame count and fps (audio stays in sync). Uses RIFE 4.9 (rife49.pth). 0.5 keeps more detail; 3.0 is too strong.", style: { fontSize: "10px", color: C.muted } }),
    ]));

    // ── H. Resize — TJ_VideoResize, own ppResize* state (separate from the gallery's own
    // local resize-bar closure state, which drives a different node). ─────────────────────
    leftPanel.appendChild(accordion("ppResize", "H. Resize", state.ppResizeOn ? (state.ppResizeMode || "Long side") : "OFF", () => {
      const kids: (Node | null)[] = [checkboxRow("Enable Resize (Video Resize (TJ))", state.ppResizeOn, (v) => { state.ppResizeOn = v; persist(); renderLeft(); })];
      if (!state.ppResizeOn) return kids;
      const RESIZE_MODES = ["Long side", "Short side", "Ratio", "Mega Pixel", "Width x Height"];
      const mode = state.ppResizeMode || "Long side";
      kids.push(row([col([label("Mode"), select(RESIZE_MODES.map((m) => ({ value: m, label: m })), mode, (v) => { state.ppResizeMode = v; persist(); renderLeft(); })])]));
      if (mode === "Long side" || mode === "Short side") {
        kids.push(row([col([label("Target px"), numberField(state.ppResizeTargetPx ?? 1920, (v) => { state.ppResizeTargetPx = Math.max(8, Math.round(v)); persist(); }, 8)])]));
      } else if (mode === "Ratio") {
        kids.push(row([
          col([label("Ratio W"), numberField(state.ppResizeRatioW ?? 16, (v) => { state.ppResizeRatioW = Math.max(1, Math.round(v)); persist(); }, 1)]),
          col([label("Ratio H"), numberField(state.ppResizeRatioH ?? 9, (v) => { state.ppResizeRatioH = Math.max(1, Math.round(v)); persist(); }, 1)]),
        ]));
      } else if (mode === "Mega Pixel") {
        kids.push(row([col([label("Megapixels"), numberField(state.ppResizeMegapixels ?? 1.0, (v) => { state.ppResizeMegapixels = Math.max(0.01, v); persist(); }, 0.1)])]));
      } else {
        kids.push(row([
          col([label("Width"), numberField(state.ppResizeTargetWidth ?? 1920, (v) => { state.ppResizeTargetWidth = Math.max(8, Math.round(v)); persist(); }, 8)]),
          col([label("Height"), numberField(state.ppResizeTargetHeight ?? 1080, (v) => { state.ppResizeTargetHeight = Math.max(8, Math.round(v)); persist(); }, 8)]),
        ]));
        kids.push(row([col([label("Crop mode"), select([{ value: "crop", label: "Crop" }, { value: "stretch", label: "Stretch" }],
          state.ppResizeCropMode || "crop", (v) => { state.ppResizeCropMode = v; persist(); })])]));
      }
      kids.push(row([col([label("Upscale method"), select(
        ["lanczos", "bilinear", "bicubic", "area", "nearest-exact"].map((m) => ({ value: m, label: m })),
        state.ppResizeUpscaleMethod || "lanczos", (v) => { state.ppResizeUpscaleMethod = v; persist(); })])]));
      return kids;
    }));

    leftOuter.appendChild(seedGenWrap);
  }

  // The pieces Split mode cuts a clip into: [{ window: { skip, cap } | null, suffix }] (node v1.47.0 ltxSegmentPasses).
  // The pieces Split mode cuts a clip into for Latent Upscale (Use H3) (node h3SegmentPasses). An H3 piece is 17k+5 frames
  // long, which rarely divides a clip evenly, so each piece starts `overlap` frames before the one before ends and the join
  // trims that stretch off the later piece. No frame of the clip is lost.
  function h3SegmentPasses(rs: MinimaxState, total: number, fps: number) {
    const segMode = rs.ppH3SegMode === "count" ? "count" : "seconds";
    const sSec = Math.max(0, Number(rs.ppH3SegSeconds) || 0);
    const segCount = Math.max(1, Math.round(Number(rs.ppH3SegCount) || 1));
    const maxPieces = Math.max(1, Math.floor((total - 5) / 22));   // every piece needs at least one 17-frame block + 5
    let nPieces = 1;
    if (segMode === "count") nPieces = Math.min(segCount, maxPieces);
    else if (sSec > 0) nPieces = Math.min(maxPieces, Math.max(1, Math.round(total / Math.max(22, sSec * fps))));
    if (nPieces < 2) return { passes: [{ window: null, suffix: "" }], overlap: 0 };
    // blocks = the 17-frame blocks all pieces hold together; pick the fewest that cover the clip with a whole-frame overlap
    let blocks = Math.max(nPieces, Math.ceil((total - 5 * nPieces) / 17));
    while ((17 * blocks + 5 * nPieces - total) % (nPieces - 1)) blocks++;
    const overlap = (17 * blocks + 5 * nPieces - total) / (nPieces - 1);
    const passes: { window: { skip: number; cap: number } | null; suffix: string }[] = [];
    let skip = 0;
    for (let k = 0; k < nPieces; k++) {
      const cap = 17 * (Math.floor(blocks / nPieces) + (k < blocks % nPieces ? 1 : 0)) + 5;
      passes.push({ window: { skip, cap }, suffix: `_seg${String(k).padStart(2, "0")}` });
      skip += cap - overlap;
    }
    return { passes, overlap };
  }

  async function ltxSegmentPasses(rs: MinimaxState, sourceFile: string, srcMeta: any) {
    const segMode = rs.ltxSegmentMode === "count" ? "count" : "seconds";
    const sSec = Math.max(0, Number(rs.ltxSegmentSeconds) || 0);
    const segCount = Math.max(1, Math.round(Number(rs.ltxSegmentCount) || 1));
    let passes: { window: { skip: number; cap: number } | null; suffix: string }[] = [{ window: null, suffix: "" }];
    if ((segMode === "count" && segCount > 1) || (segMode === "seconds" && sSec > 0)) {
      let srcInfo: any = null;
      try { srcInfo = await getVideoInfo(sourceFile, "", "input"); } catch {}
      const sFps = (srcInfo && srcInfo.fps) || srcMeta?.fps || FPS;
      const total = (srcInfo && srcInfo.frames) || Math.round((srcMeta?.duration || 0) * sFps) || 0;
      // LTX 2.5's video VAE only takes 8n+1 pixel frames cleanly (not H3's 17k+5)
      const snap8n1 = (n: number) => 8 * Math.max(0, Math.round((n - 1) / 8)) + 1;
      // "count" takes the piece count directly; "seconds" derives it from the target size so a leftover of a
      // single frame never becomes a piece of its own (it would reload the whole model for nothing)
      const nPieces = segMode === "count"
        ? Math.min(segCount, Math.max(1, Math.floor(total / 9)))
        : Math.max(1, Math.round(total / Math.max(9, snap8n1(sSec * sFps))));
      if (nPieces > 1 && total > 9) {
        const pieceLen = Math.max(9, snap8n1(Math.round(total / nPieces)));
        passes = [];
        let skip = 0;
        for (let k = 0; k < nPieces; k++) {
          const cap = k === nPieces - 1 ? (total - skip) : pieceLen;   // only the last piece takes a raw remainder
          if (cap <= 0) break;
          passes.push({ window: { skip, cap }, suffix: `_seg${String(k).padStart(2, "0")}` });
          skip += cap;
        }
      }
    }
    return { passes, segSec: sSec };
  }

  let ppRunning = false;

  // ── Postprocess run: progress, finish, busy state ───────────────────────────
  // They take `info` (what the run needs to be shown and finished) instead of reading the closure of one click, so a
  // run that was queued before a reload can be picked up again.
  function ppProgress(info: any) {
    let tiledDone = 0, tiledMark = 0, tiledTimer: number | null = null, tiledExec: ((ev: any) => void) | null = null;
    const tiledDurs: number[] = [];
    const fmtDur = (ms: number) => { const t = Math.round(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
    // one tile = one single-step sample, shown like the console bar: "1/1 [00:45<00:00, 45.12s/it]"
    const fmtIt = (ms: number) => `${(ms / 1000).toFixed(2)}s/it`;
    // tile 1 also covers the TJ Tiled node's load and latent upscale, so the estimate leans on the tiles after it
    const tiledLine = () => {
      const cur = Math.min(tiledDone + 1, info.tiledTiles);
      const parts = [`Postprocess: Tiled upscale tile ${cur}/${info.tiledTiles}`];
      if (tiledDone < info.tiledTiles) parts.push(`running ${fmtDur(Date.now() - tiledMark)}`);
      if (tiledDurs.length) parts.push(`tile ${tiledDurs.length} took ${fmtDur(tiledDurs[tiledDurs.length - 1])} (${fmtIt(tiledDurs[tiledDurs.length - 1])}${tiledDurs.length === 1 ? ", incl. load" : ""})`);
      const base = tiledDurs.length > 1 ? tiledDurs.slice(1) : tiledDurs;
      if (base.length && tiledDone < info.tiledTiles) {
        const avg = base.reduce((a, d) => a + d, 0) / base.length;
        parts.push(`avg ${fmtIt(avg)}`, `ETA ~${fmtDur(Math.max(0, avg * (info.tiledTiles - tiledDone) - (Date.now() - tiledMark)))}`);
      }
      if (info.resumed) parts.push("reconnected: tile numbers restart here, the run itself is unaffected");
      return parts.join(" · ") + (tiledDone >= info.tiledTiles ? " — finishing" : "");
    };
    // the bar counts finished tiles, plus a share of the running one once an average is known
    const tiledBar = () => {
      const base = tiledDurs.length > 1 ? tiledDurs.slice(1) : tiledDurs;
      const avg = base.length ? base.reduce((a, d) => a + d, 0) / base.length : 0;
      const part = avg ? Math.min(0.95, (Date.now() - tiledMark) / avg) : 0;
      const frac = (tiledDone + (tiledDone < info.tiledTiles ? part : 0)) / info.tiledTiles;
      const lo = info.tiledLo || info.barBase;
      barInner.style.width = `${Math.min(100, lo + (98 - lo) * frac).toFixed(1)}%`;
    };
    return {
      start() {
        if (!info.tiledTiles) return;
        tiledMark = Date.now();
        // the clock for tile 1 starts when the TJ Tiled node starts, not when the queue was submitted
        tiledExec = (ev: any) => { const d = ev && "detail" in ev ? ev.detail : ev; if ((d && d.node != null ? d.node : d) === "MM:hr_tiled_upscale") tiledMark = Date.now(); };
        comfyApi.addEventListener("executing", tiledExec);
        tiledTimer = window.setInterval(() => { if (tiledDone < info.tiledTiles) { setStatus(tiledLine()); tiledBar(); } }, 1000);
      },
      stop() {
        if (tiledTimer) window.clearInterval(tiledTimer);
        if (tiledExec) comfyApi.removeEventListener("executing", tiledExec);
      },
      onProgress: (v: number, m: number, nodeId?: string) => {
        // the TJ Tiled upscaler runs one single-step sampler per tile, so each tile is one tick of 1/1
        if (info.tiledTiles && nodeId === "MM:hr_tiled_upscale" && m === 1) {
          if (v >= 1) { tiledDurs.push(Date.now() - tiledMark); tiledMark = Date.now(); tiledDone++; }
          setStatus(tiledLine()); tiledBar();
          return;
        }
        // Latent Upscale (Use H3): the sampler is the step at the clip's own size (TJ Tiled) or the last step (H3 Latent Upscaler)
        if (info.h3 && nodeId === "MM:hr_sampler") {
          const hi = info.tiledTiles ? info.tiledLo : 95;
          barInner.style.width = `${(info.barBase + (hi - info.barBase) * (v / (m || 1))).toFixed(1)}%`;
          setStatus(`Postprocess: ${info.tiledTiles ? "step 1 at the clip's own size" : "last step"} — ${Math.round((v / (m || 1)) * 100)}%`);
          return;
        }
        barInner.style.width = `${Math.round(info.barBase + (100 - info.barBase) * (v / (m || 1)))}%`;
        setStatus(`Postprocess: ${info.usedSteps.join(" + ")} — ${Math.round((v / (m || 1)) * 100)}%`);
      },
    };
  }

  function ppBusyOn(info: any) {
    ppRunning = true; running = true; stopRequested = false;
    genBtn.disabled = true; ppPreviewBtn.disabled = true;
    (info.full ? genBtn : ppPreviewBtn).textContent = info.full ? "⏳ Running…" : "⏳ Preview…";
    setPpBusy(true, !!info.full, info.source || "");
  }
  async function ppBusyOff() {
    setPpBusy(false);
    ppRunning = false; running = false; stopRequested = false;
    genBtn.disabled = false; genBtn.textContent = "▶ Generate";
    ppPreviewBtn.disabled = false; ppPreviewBtn.textContent = "Preview";
    try { await freeMemory(); } catch {}
    stopClock();
  }

  // Show the result and write its metadata. Used by the click that queued the run and by the reattach after a
  // reload — the meta is written here, by the page, so it must not depend on the page that queued the run still being open.
  async function ppFinish(res: { byNode: Record<string, any> }, info: any) {
    const o = firstOutput(res.byNode, info.saveNode);
    if (!o) throw new Error("No output produced.");
    // A Preview run's VHS_VideoCombine has save_output:false, so ComfyUI reports it back with type "temp", not
    // "output"; outputViewUrl's own &t=Date.now() cache-busts it too, so two preview runs never collide.
    const url = outputViewUrl(o.filename, o.subfolder || "", o.type || "output");
    // A Preview run's result file only covers [startS, endS) of the source clip — the Compare viewer needs that same
    // window on the ORIGINAL side too. A real/final Generate run covers the whole clip, so no range restriction there.
    showResultVideo(url, { compareRange: (!info.full && info.endS > info.startS) ? { start: info.startS, end: info.endS } : null });
    if (info.full) {
      // A full-range run (not a short preview) writes real metadata — spreads the SOURCE clip's own full meta
      // (prompt, seed, loras, everything) forward first, then overwrites created/postProcess/postSource and recomputes
      // geometry/fps for whatever the job actually produced (an upscale/resize step changes those).
      try {
        const patched: Record<string, any> = {
          ...(info.sourceFullMeta || {}),
          created: Date.now(), postProcess: info.usedSteps.join(" + "), postSource: info.source,
          ...(info.upscaleUsedInfo ? { postUpscale: info.upscaleUsedInfo } : {}),
          ...(info.usedPrompt ? { postPrompt: info.usedPrompt } : {}),
        };
        delete patched.elapsedSec; delete patched.sourceW; delete patched.sourceH;
        try {
          const oi = await getVideoInfo(o.filename, o.subfolder || "", "output");
          if (oi?.width || oi?.height) {
            const srcW = info.sourceMeta?.w, srcH = info.sourceMeta?.h;
            if ((oi.width && oi.width !== srcW) || (oi.height && oi.height !== srcH)) { patched.sourceW = srcW; patched.sourceH = srcH; }
            if (oi.width) patched.w = oi.width;
            if (oi.height) patched.h = oi.height;
          }
          if (oi?.frames) { patched.frames = oi.frames; patched.durationSeconds = oi.frames / (oi.fps || FPS); }
          if (oi?.fps) patched.fps = oi.fps;
        } catch { /* keep the source geometry rather than fail */ }
        // An H3 latent upscale is the 7+1 route taken afterwards, so it is marked the same way: the gallery card
        // border (and its colour) reads `hires`, not a tag. `hiresFinish` is NOT set (Reuse would switch 7+1 on).
        if (info.upscaleUsedInfo?.method === "h3lat") {
          const sw = info.sourceMeta?.w, fw = patched.w || info.upscaleUsedInfo.width;
          patched.hires = { startW: sw, startH: info.sourceMeta?.h, scale: sw ? Math.round(fw / sw * 1000) / 1000 : null };
        }
        await saveMeta(o.filename, o.subfolder || (state.saveSubfolder || SUBFOLDER), patched);
      } catch {}
      try { refreshGallery(); } catch {}
    }
    barInner.style.width = "100%";
    setStatus(`✓ Postprocess done (${info.usedSteps.join(" + ")})${info.full ? "" : " — preview only, not saved to the gallery"}.`);
    showPopup(info.full ? "Postprocess finished — the new file is in the gallery." : "Preview ready — compare it, then hit ▶ Generate to produce and save the full clip.", false);
  }

  // Is ComfyUI still working on / does it remember this prompt? (it lists it in the queue or in /history)
  async function promptKnown(pid: string): Promise<boolean> {
    try {
      const h = await (await comfyApi.fetchApi(`/history/${encodeURIComponent(pid)}`)).json();
      if (h && h[pid]) return true;
    } catch {}
    try {
      const d = await (await comfyApi.fetchApi("/queue")).json();
      return [...(d.queue_running || []), ...(d.queue_pending || [])].some((item: any) => item[1] === pid);
    } catch { return false; }
  }

  // LTX 2.5 upscale in pieces. R = { args, passes, parts, curPromptId, info } is also the run record kept in
  // state._ppRelay, so a reload resumes with the next piece (or reattaches to the one in flight).
  async function ppRunSegments(R: any) {
    const N = R.passes.length, info = R.info;
    const chunk = R.kind === "chunk", h3 = R.kind === "h3", tag = chunk ? "piece" : h3 ? "H3" : "LTX", sampler = h3 ? "MM:hr_sampler" : "LX:sampler";
    const folder = R.args.folder, prefix = `${R.args.folder}/${R.args.stem}${R.args.saveSuffix}`;
    let inFlightId: string | null = R.resumed ? R.curPromptId : null;
    if (inFlightId && !(await promptKnown(inFlightId))) inFlightId = null;   // ComfyUI lost it: queue the piece again
    for (let i = R.parts.length; i < N; i++) {
      if (stopRequested) throw new Error("Stopped.");
      const p = R.passes[i];
      const prog = (v: number, m: number) => {
        const frac = (i + (m ? v / m : 0)) / N;
        barInner.style.width = `${(info.barBase + (100 - info.barBase) * frac).toFixed(1)}%`;
        setStatus(chunk ? `Postprocess: piece ${i + 1}/${N}${m ? ` — ${Math.round((v / m) * 100)}%` : ""}` : `Postprocess: ${tag} segment ${i + 1}/${N}${m ? ` — ${Math.round((v / m) * 100)}%` : ""}`);
      };
      setStatus(chunk ? `Postprocess: piece ${i + 1}/${N}` : `Postprocess: ${tag} segment ${i + 1}/${N} (frames ${p.window.skip}–${p.window.skip + p.window.cap})`);
      // each LTX piece continues from the last frame of the one before, or the joins show; H3 pieces are cut from the source itself
      let anchorImage: string | null = null;
      if (i > 0 && !h3 && !chunk) {
        setStatus(`Postprocess: LTX segment ${i + 1}/${N} — reading the previous segment's last frame…`);
        anchorImage = await getClipLastFrame(R.parts[i - 1].filename, R.parts[i - 1].subfolder || "");
      }
      const built = buildPostprocessGraph({
        ...R.args, skipFirstFrames: (R.args.skipFirstFrames || 0) + p.window.skip, frameLoadCap: p.window.cap,
        saveSuffix: p.suffix,
        upscale: chunk ? R.args.upscale : h3 ? { ...R.args.upscale, h3: { ...R.args.upscale.h3, frames: p.window.cap } } : { ...R.args.upscale, ltxAnchor: anchorImage },
      }, ctx.availability || {});
      const reattachId = inFlightId || undefined;
      if (reattachId) setStatus(`Postprocess: reconnecting to segment ${i + 1}/${N} after the reload…`);
      inFlightId = null;
      const r = await queuePrompt(built.graph, {
        onProgress: prog, samplerNode: sampler, existingPromptId: reattachId, local: true,
        onQueued: (pid: string) => { R.curPromptId = pid; if (state._ppRelay) { state._ppRelay.curPromptId = pid; persist(); } },
      });
      const out = firstOutput(r.byNode, built.saveNode);
      if (!out) throw new Error(`Postprocess segment ${i + 1} produced no output.`);
      R.parts.push({ filename: out.filename, subfolder: out.subfolder || folder });
      if (state._ppRelay) { state._ppRelay.parts = R.parts; state._ppRelay.curPromptId = null; persist(); }
      try { await freeMemory(); } catch {}
    }
    let vid: any = R.parts[0];
    if (R.parts.length > 1) {
      setStatus(`Postprocess: joining ${R.parts.length} segments with ffmpeg…`);
      // H3 pieces are cut from the source, so its own soundtrack goes under the joined clip: joining the pieces' audio would
      // leave a few milliseconds of AAC padding at every join
      const srcAudio = h3 ? { filename: R.args.inputFile, subfolder: "", type: "input" as const, start: (R.args.skipFirstFrames || 0) / (info.sourceMeta?.fps || FPS) } : null;
      const st = await stitchClips(R.parts.map((q: any) => ({ filename: q.filename, subfolder: q.subfolder || "" })), prefix, chunk ? 0 : null, chunk ? 0 : (R.overlapSec || null), chunk ? null : srcAudio);
      vid = { filename: st.filename, subfolder: st.subfolder || "", type: "output" };
      // the pieces were scratch: drop them so the gallery keeps only the joined clip
      for (const q of R.parts) { try { await deleteImage(q.filename, q.subfolder || ""); } catch {} }
    }
    await ppFinish({ byNode: { [info.saveNode]: { images: [vid] } } }, info);
  }

  async function runPostprocess(opts: { full?: boolean } = {}) {
    const full = opts.full !== false;
    if (ppRunning || running) return;
    if (!state.ppSource) { showPopup("Pick a source clip first.", true); return; }
    const stepFlags: (keyof MinimaxState)[] = ["ppDeblurOn", "ppDenoiseOn", "ppUpscaleOn", "ppSkinRetouchOn", "ppMotionOn", "ppGrainOn", "ppInterpolateOn", "ppResizeOn"];
    if (!stepFlags.some((k) => (state as any)[k])) { showPopup("Enable at least one effect (A-H) first.", true); return; }
    const useRh = rhOn("minimax_h3");   // fixed for this run
    let prog: ReturnType<typeof ppProgress> | null = null;
    ppBusyOn({ full, source: state.ppSource });
    setStatus("Postprocess running…");
    resetPreview();
    barInner.style.width = "0%"; startClock();
    try {
      if (!ctx.availability || !Object.keys(ctx.availability).length) {
        const av = await getNodeAvailability();
        ctx.availability = av.available || {}; ctx.availabilityInfo = av;
      }
      if (!_ppSrcInfo) await loadPpSrcInfo();   // an uploaded source has no saved size: read it again after a page reload
      // Generate always runs the whole clip — the range fields only ever apply to Preview's own short-look run, never
      // to a real/final one.
      const ppMethod = (state.upscaleMode && state.upscaleMode !== "none" ? state.upscaleMode : "flashvsr") as string;
      let ltxState: any = null, h3State: any = null, h3Opts: any = null, usedPrompt = "";
      let h3Cap = 0, tiledTiles = 0, barBase = 0;   // barBase: share of the bar the prompt stages already used
      let tiledLo = 0;   // where the TJ Tiled tile step starts on the bar (after the first step)
      let h3Total = 0, h3Fps = FPS;   // the source's frame count and rate, for Split mode
      // RunningHub runs the filter chain (VSR, deblur, RIFE, resize); the LTX / H3 latent upscalers stay local
      if (isCloud() && state.ppUpscaleOn && ["ltx", "h3lat"].includes(ppMethod)) throw new Error(`${RH_NO}: 다른 Upscale 방식을 고르세요 (LTX / H3 Latent).`);
      if (state.ppUpscaleOn && ppMethod === "h3lat") {
        const info: any = _ppSrcInfo || {};
        const sm0: any = state.ppSourceMeta || {};
        const fps0 = info.fps || sm0.fps || FPS;
        let total = info.frames || sm0.frames || Math.round((info.duration || sm0.duration || 0) * fps0);
        if (!total) throw new Error("Could not read the clip's length — pick the source again.");
        const range = Math.round(Math.max(0, (state.ppPreviewEnd || 0) - (state.ppPreviewStart || 0)) * fps0);
        if (!full && range > 0) total = Math.min(total, range);
        h3Total = total; h3Fps = fps0;
        // H3 clip lengths are 17n + 5 frames; extra tail frames are dropped
        const frames = Math.floor((total - 5) / 17) * 17 + 5;
        if (frames < 5) throw new Error("The clip is too short for Latent Upscale (Use H3).");
        h3Cap = frames;
        const w0 = info.width || sm0.w, h0 = info.height || sm0.h;
        if (state.ppH3Upscaler === "tiled" && (w0 % 32 || h0 % 32)) throw new Error(`Latent Upscale (Use H3) needs a clip whose width and height are multiples of 32 (this one is ${w0}×${h0}).`);
        setStatus("Postprocess: reading the clip's meta…");
        const plan = await ppH3Plan(frames / FPS);
        const kind = plan.kind;
        const finalSize = sizeForMp(w0, h0, hiresMp(ppH3State(state, kind)).final);
        usedPrompt = plan.promptText;
        barBase = 25; barInner.style.width = "25%";
        h3State = ppH3State(state, kind);
        if (state.ppH3Upscaler === "tiled") { tiledTiles = tiledTileCount(w0, h0, hiresMp(h3State).final); tiledLo = 55; }
        h3Opts = { promptText: usedPrompt, refImages: plan.refImages, refImagesMp: plan.refImagesMp, refImageSize: plan.refImageSize, noKeyframes: plan.noKeyframes, frames, srcSize: { width: w0, height: h0 }, finalSize, hasAudio: info.has_audio !== false, seed: randomSeed(),
          upscalerModel: PP_H3_UP_MODELS[state.ppH3UpModel] };
      }
      if (state.ppUpscaleOn && ppMethod === "ltx") {
        if (!ltxUpscaleReady(state)) throw new Error("Set the LTX 2.5 models in ⚙ Settings first — missing: " + ltxUpscaleMissing(state).join(", "));
        setStatus("Postprocess: writing the LTX prompt…"); barInner.style.width = "10%";
        usedPrompt = await ppLtxPrompt();
        barBase = 25; barInner.style.width = "25%";
        ltxState = { ...state, ltxPrompt: usedPrompt };
      }
      const startS = full ? 0 : Math.max(0, state.ppPreviewStart || 0);
      const endS = full ? 0 : Math.max(0, state.ppPreviewEnd || 0);
      const srcMeta: any = state.ppSourceMeta || (_ppSrcInfo ? { fps: _ppSrcInfo.fps || 0, w: _ppSrcInfo.width || 0, h: _ppSrcInfo.height || 0 } : {});
      const srcFps = srcMeta.fps || FPS;
      const skipFirstFrames = Math.round(startS * srcFps);
      const frameLoadCap = endS > startS ? Math.round((endS - startS) * srcFps) : 0;
      // Latent Upscale (Use H3) also trims the clip to a valid H3 length; that is not a preview range
      const loadCap = h3Cap ? (frameLoadCap ? Math.min(frameLoadCap, h3Cap) : h3Cap) : frameLoadCap;

      let taoOpts: any = null;
      if (state.ppUpscaleOn && ppMethod === "taomate") {
        const fm: any = state.ppSourceFullMeta || {}, si: any = _ppSrcInfo || {};
        const total = si.frames || srcMeta.frames || Math.round((si.duration || srcMeta.duration || 0) * srcFps);
        const frames = Math.round((loadCap || Math.max(0, total - skipFirstFrames)) * FPS / srcFps);
        let refs: string[] = (fm.mode || fm.generationMode) === "reference" && !fm.assetRef && Array.isArray(fm.refImages) ? fm.refImages.filter(Boolean).slice(0, 3) : [];
        const there = await Promise.all(refs.map((f) => fetch(viewUrl(f), { method: "HEAD", credentials: "include" }).then((r) => r.ok).catch(() => false)));
        refs = refs.filter((_, k) => there[k]);
        if (!(srcMeta.w || si.width) || !(srcMeta.h || si.height) || !(frames > 0)) throw new Error("Could not read the clip's size and length. Pick the source again.");
        taoOpts = { ...taomateParamsFromState(state, refs), srcW: srcMeta.w || si.width, srcH: srcMeta.h || si.height, frames, hasAudio: si.has_audio !== false };
      }

      // A preview writes into ComfyUI's own temp/ dir (preview:true -> save_output:false in buildPostprocessGraph/saveVideoNode),
      // under one fixed subfolder (TEMP_PREVIEW_SUBFOLDER) shared by every tool's preview runs — never touches the real output/ gallery.
      const ppArgs: any = {
        inputFile: state.ppSource,
        folder: full ? (state.saveSubfolder || SUBFOLDER) : TEMP_PREVIEW_SUBFOLDER,
        stem: state.ppSource.replace(/\.[^.]+$/, ""),
        skipFirstFrames, frameLoadCap: loadCap,
        saveSuffix: frameLoadCap ? "_post_preview" : "_post",
        preview: !full,
        deblur: { enabled: state.ppDeblurOn, strength: state.ppDeblurStrength || "MEDIUM" },
        denoise: { enabled: state.ppDenoiseOn, strength: state.ppDenoiseStrength || "MEDIUM" },
        upscale: {
          enabled: state.ppUpscaleOn,
          method: ppMethod as any,
          ltxState, h3State, h3: h3Opts,
          modelName: state.upscaleModel,
          rtxScale: state.rtxScale, rtxQuality: state.rtxQuality, rtxSizeMode: state.rtxSizeMode || "scale",
          rtxShort: state.rtxShort, rtxLong: state.rtxLong, rtxW: state.rtxW, rtxH: state.rtxH,
          rtxCropAnchor: state.rtxCropAnchor, srcW: srcMeta.w, srcH: srcMeta.h,
          twoPass: !!state.ppUpscale2On,
          pass2: {
            rtxSizeMode: state.pp2RtxSizeMode || "scale", rtxScale: state.pp2RtxScale, rtxShort: state.pp2RtxShort,
            rtxLong: state.pp2RtxLong, rtxW: state.pp2RtxW, rtxH: state.pp2RtxH,
            rtxCropAnchor: state.pp2RtxCropAnchor, rtxQuality: state.pp2RtxQuality,
          },
          flashvsr: {
            model: state.flashvsrModel, mode: state.flashvsrMode, scale: state.flashvsrScale,
            colorFix: state.flashvsrColorFix, tileSize: state.flashvsrTileSize,
            tileOverlap: state.flashvsrTileOverlap, seed: randomSeed(),
          },
          recavsr: {
            transformer: state.recavsrTransformer, vae: state.recavsrVae, scale: state.recavsrScale, colorFix: state.recavsrColorFix,
            seed: state.recavsrSeed, decoder: state.recavsrDecoder, kernels: state.recavsrKernels,
            kvOffload: state.recavsrKvOffload, encoder: state.recavsrEncoder,
          },
          relayvsr: { unet: state.relayvsrUnet, vae: state.relayvsrVae, seed: state.relayvsrSeed ?? 42 },
          taomate: taoOpts,
        },
        skinRetouch: {
          enabled: state.ppSkinRetouchOn, evenness: state.ppSkinEvenness, smoothing: state.ppSkinSmoothing,
          redness: state.ppSkinRedness, shine: state.ppSkinShine, blemishMode: state.ppSkinBlemishMode,
          preserveMarks: state.ppSkinPreserveMarks, microtextureStrength: state.ppSkinMicrotexture,
        },
        motionSmooth: {
          enabled: state.ppMotionOn, fixTiming: state.ppMotionFixTiming, motionBlur: state.ppMotionBlur,
          blurStrength: state.ppMotionBlurStrength,
        },
        grain: {
          enabled: state.ppGrainOn, amount: state.ppGrainAmount, size: state.ppGrainSize,
          color: state.ppGrainColor, lumBias: state.ppGrainLumBias, noiseMode: state.ppGrainNoiseMode, animated: state.ppGrainAnimated,
        },
        interpolate: {
          enabled: state.ppInterpolateOn, targetFps: state.ppInterpolateTargetFps,
          scale: state.ppInterpolateScale, batchSize: 8, useFp16: true,
        },
        resize: {
          enabled: state.ppResizeOn, mode: state.ppResizeMode, upscaleMethod: state.ppResizeUpscaleMethod,
          targetPx: state.ppResizeTargetPx, ratioW: state.ppResizeRatioW, ratioH: state.ppResizeRatioH,
          megapixels: state.ppResizeMegapixels, targetWidth: state.ppResizeTargetWidth,
          targetHeight: state.ppResizeTargetHeight, cropMode: state.ppResizeCropMode,
        },
      };
      const built = buildPostprocessGraph(ppArgs, ctx.availability || {});

      setStatus(`Postprocess: ${built.usedSteps.join(" + ")}…`);
      const info: any = {
        nodeId: instanceId, saveNode: built.saveNode, usedSteps: built.usedSteps,
        upscaleUsedInfo: built.upscaleUsedInfo || null, usedPrompt, full, startS, endS,
        source: state.ppSource, sourceMeta: state.ppSourceMeta, sourceFullMeta: state.ppSourceFullMeta,
        tiledTiles, tiledLo, barBase, h3: !!h3Opts,
      };
      const h3Split = !!(state.ppUpscaleOn && ppMethod === "h3lat" && full && state.ppH3Split);
      const segPlan: any = (state.ppUpscaleOn && ppMethod === "ltx" && full) ? await ltxSegmentPasses(state, state.ppSource, state.ppSourceMeta)
        : h3Split ? h3SegmentPasses(state, h3Total, h3Fps) : null;
      // Big clips run in pieces (node v1.96.12): a frame budget per piece, joined at the end with ffmpeg (trim 0, overlap 0, the
      // pieces keep their own audio — the source-audio override goes through -shortest and drops the last frames)
      let chunkPlan: any = null;
      if (!segPlan && !useRh && !isCloud() && !(state.ppUpscaleOn && ["ltx", "h3lat", "taomate"].includes(ppMethod))) {
        let fw = srcMeta.w || 0, fh = srcMeta.h || 0, fframes = srcMeta.frames || 0;
        if (!fw || !fh || !fframes) {
          const d: any = await getMediaInfo(state.ppSource);
          if (d && d.ok) { fw = d.width || fw; fh = d.height || fh; fframes = d.frames || Math.round((d.duration || 0) * (d.fps || srcFps)); }
        }
        if (fw && fh && fframes) {
          const up = state.ppUpscaleOn && (ppMethod === "rtx" || ppMethod === "flashvsr") ? (ppMethod === "rtx" ? (state.rtxScale || 2) : (state.flashvsrScale || 2)) : 1;
          const perFrame = fw * fh * 12 * (1 + up * up);
          const cf = Math.max(8, Math.min(240, Math.floor((8 * 1024 ** 3) / perFrame)));
          const total = full ? Math.max(0, fframes - skipFirstFrames) : (loadCap || Math.max(0, fframes - skipFirstFrames));
          if (total > cf * 1.2) {
            if (!full) {
              ppArgs.frameLoadCap = cf; ppArgs.saveSuffix = "_post_preview";
              showPopup(`This clip is large (${fw}x${fh}, ${total} frames), so Preview only processes its first ${cf} frames.`, false);
              info.chunkPreview = true;
            } else {
              const n = Math.ceil(total / cf), size = Math.ceil(total / n);
              const passes = Array.from({ length: n }, (_, k) => ({ window: { skip: k * size, cap: Math.min(size, total - k * size) }, suffix: `_c${String(k).padStart(3, "0")}` }));
              chunkPlan = { passes };
              showPopup(`This clip is large (${fw}x${fh}, ${total} frames), so it is processed in ${n} pieces and joined at the end (piece 1/${n}, 2/${n}, …).`, false);
            }
          }
        }
      }
      if (chunkPlan) {
        state._ppRelay = { v: 2, seg: true, kind: "chunk", overlapSec: 0, args: ppArgs, passes: chunkPlan.passes, parts: [], curPromptId: null, info: { ...info }, startedAt: Date.now() };
        persist();
        await ppRunSegments(state._ppRelay);
        return;
      }
      const builtRun = info.chunkPreview ? buildPostprocessGraph(ppArgs, ctx.availability || {}) : built;
      if (segPlan && segPlan.passes.length > 1) {
        state._ppRelay = { v: 2, seg: true, kind: h3Split ? "h3" : "ltx", overlapSec: h3Split ? segPlan.overlap / h3Fps : 0, args: ppArgs, passes: segPlan.passes, parts: [], curPromptId: null, info: { ...info }, startedAt: Date.now() };
        persist();
        await ppRunSegments(state._ppRelay);
        return;
      }
      prog = ppProgress(info);
      prog.start();
      const res = await queuePrompt(builtRun.graph, {
        onProgress: prog.onProgress,
        local: !!(state.ppUpscaleOn && (ppMethod === "ltx" || ppMethod === "h3lat")),
        rh: useRh,
        // what a reload needs to reattach to this run and finish it (state is saved with the page)
        onQueued: (pid: string) => { state._ppRelay = { ...info, promptId: pid, startedAt: Date.now() }; persist(); },
      });
      await ppFinish(res, info);
    } catch (e: any) {
      setStatus(`Error: ${e?.message || e}`);
      showPopup(e?.message || String(e), true);
    } finally {
      prog?.stop();
      if (state._ppRelay) { state._ppRelay = null; persist(); }
      await ppBusyOff();
    }
  }

  // A Postprocess run that was in flight when the page reloaded: ComfyUI kept working, so reattach to that exact
  // prompt, show its progress again and — the part that must not be lost — write its metadata.
  async function resumePostprocess() {
    const R = state._ppRelay;
    if (!R || (!R.promptId && !R.seg) || ppRunning || running) return;
    // Two copies of the page would both pick the run up and finish it twice.
    const runKey = String(R.startedAt || R.promptId);
    if ((window as any).__tjPpResumed === runKey) return;
    (window as any).__tjPpResumed = runKey;
    if (R.seg) {
      ppBusyOn(R.info);
      setStatus("Postprocess: continuing the split upscale after the reload…");
      startClock(); if (R.startedAt) runStart = R.startedAt;
      R.resumed = true;
      try { await ppRunSegments(R); }
      catch (e: any) { setStatus(`Error: ${e?.message || e}`); showPopup(e?.message || String(e), true); }
      finally { state._ppRelay = null; persist(); await ppBusyOff(); }
      return;
    }
    if (!(await promptKnown(R.promptId))) {
      state._ppRelay = null; persist();
      setStatus("Postprocess: the run did not survive the reload (ComfyUI has no record of it).");
      return;
    }
    ppBusyOn(R);
    setStatus("Postprocess: reattaching to the run that was in flight…");
    startClock(); if (R.startedAt) runStart = R.startedAt;
    const prog = ppProgress({ ...R, resumed: true });
    prog.start();
    try {
      // queuePrompt's existingPromptId path checks /history first (finished while the page was away) and strips the
      // VHS "-audio" suffix from the outputs either way
      const res = await queuePrompt(null, { onProgress: prog.onProgress, existingPromptId: R.promptId });
      await ppFinish(res, R);
    } catch (e: any) {
      setStatus(`Error: ${e?.message || e}`);
      showPopup(e?.message || String(e), true);
    } finally {
      prog.stop();
      state._ppRelay = null; persist();
      await ppBusyOff();
    }
  }

  // ── 시드 + 생성 버튼 ──────────────────────────────────────────────
  const seedInput = numberField(state.seed, (v) => { state.seed = v; persist(); }, 1);
  const seedModeDD = select(
    [
      { value: "randomize", label: "Random" },
      { value: "fixed", label: "Fixed" },
      { value: "increment", label: "+1" },
      { value: "decrement", label: "-1" },
    ],
    state.seedMode,
    (v) => { state.seedMode = v; persist(); }
  );
  const seedGenWrap = el("div", { class: "flex flex-col gap-1.5 pt-2 shrink-0 border-t border-border" });
  const seedRowPanel = panel([row([col([label("SEED"), seedInput]), col([label("MODE"), seedModeDD])])]);
  seedGenWrap.appendChild(seedRowPanel);

  // Postprocess mode replaces the fixed Seed/Mode row with a preview-range (Start/End seconds)
  // + its own light-purple Preview button — a quick, NOT-saved look at a short slice — the usual
  // ▶ Generate/■ Stop row below always runs (and saves) the FULL clip regardless of the range
  // fields. Preview is an optional check, not a gate: Generate works with nothing previewed.
  const ppPreviewStartIn = numberField(state.ppPreviewStart ?? 0, (v) => { state.ppPreviewStart = Math.max(0, v); persist(); }, 0.1);
  const ppPreviewEndIn = numberField(state.ppPreviewEnd ?? 0, (v) => { state.ppPreviewEnd = Math.max(0, v); persist(); }, 0.1);
  const ppPreviewBtn = el("button", {
    type: "button", text: "Preview",
    style: { cursor: "pointer", width: "100%", padding: "10px", fontSize: "13px", fontWeight: "700", borderRadius: "6px", border: "none", background: "#e4d4fb", color: BRAND },
  });
  ppPreviewBtn.addEventListener("click", () => runPostprocess({ full: false }));
  const ppRowPanel = panel([row([col([label("Start (s)"), ppPreviewStartIn]), col([label("End (s) — 0 = full"), ppPreviewEndIn])])]);
  ppRowPanel.style.display = "none";
  seedGenWrap.appendChild(ppRowPanel);
  seedGenWrap.appendChild(ppPreviewBtn);
  ppPreviewBtn.style.display = "none";

  // Image Generator's own 👁 Preview — one_node_minimax_h3.js line 5226: same
  // light-purple style as ppPreviewBtn, shown only for the t2i/ref2i sub-modes (not
  // Character Sheet), calls runImageGen({final:false}). runImageGen already branched
  // correctly on opts.final (preview vs real save+meta) — only this button itself was
  // missing from the UI, so Image Generator only ever had a Generate button.
  const imgPreviewBtn = el("button", {
    type: "button", text: "👁 Preview",
    style: { cursor: "pointer", width: "100%", padding: "10px", fontSize: "13px", fontWeight: "700", borderRadius: "6px", border: "none", background: "#e4d4fb", color: BRAND },
  });
  imgPreviewBtn.addEventListener("click", () => runImageGen({ final: false }));
  seedGenWrap.appendChild(imgPreviewBtn);
  imgPreviewBtn.style.display = "none";

  const genBtn = button("▶ Generate", null, "primary");
  genBtn.className = "flex-1 py-2.5 text-sm whitespace-nowrap";
  const stopBtn = button("■ Stop", null);
  stopBtn.className += " shrink-0";
  stopBtn.title = "Interrupt whatever ComfyUI is currently running — works even if this page didn't start it (e.g. a queue sent before a disconnect, or from another session).";
  // 예전엔 이 세션이 직접 큐를 넣었을 때만(running===true) 활성화됐는데, 그러면 "실수로 큐를
  // 보냈는데 연결이 끊겨서 이 세션은 running=false인 채 새로고침됐다" 같은 경우 Stop을 아예
  // 누를 수가 없었다. /interrupt는 어차피 ComfyUI 전역 인터럽트라 누가 큐를 넣었는지와 무관하게
  // 항상 보낼 수 있어야 한다 — 그래서 상시 활성화로 바꾼다.
  const genRow = row([genBtn, stopBtn]);
  seedGenWrap.appendChild(genRow);
  mountRhSwitch(genRow);
  viewListener(window, "tj-rh-changed", () => renderLeft());
  viewListener(window, "tj-local-changed", () => { if (state.generationMode === "facerefine") renderLeft(); });

  let running = false;
  let stopRequested = false;
  // Next Gen: the queue puts a snapshot on this panel and runs the same Generate.
  registerQueueScreen("minimax_h3", {
    snapshot: () => JSON.parse(JSON.stringify(state)),
    apply: (snap) => { Object.assign(state, JSON.parse(JSON.stringify(snap))); persist(); renderPills(); renderLeft(); renderPrompts(); },
    run: async () => { lastError = ""; await dispatchGenerate(); return lastError; },
    busy: () => running,
    genBtn, stopBtn, previewBox,
  });


  // 브라우저가 백그라운드 탭을 스스로 디스카드했다가 다시 그리면(사용자가 새로고침을
  // 누른 게 아님) 이 클로저 전체가 사라지고 릴레이 루프도 완전히 끊긴다 — 서버(ComfyUI)는
  // 이미 큐에 들어간 클립을 계속 처리하지만, 그다음 클립을 다시 큐에 넣어줄 코드가 없어져서
  // 거기서 멈춘다. 매 클립 경계마다 진행 상황을 localStorage에 남겨두고, 페이지가 다시
  // 그려질 때 그걸 보고 이어서(새 큐를 보내지 않고 이미 떠 있는 작업에 재부착해서) 계속
  // 진행하게 한다.
  const RUN_PROGRESS_KEY = "aos_mmh3_run_progress";
  interface RunProgress {
    pos: number;
    totClip: number;
    clipRecords: any[];
    prevCheckpointName: string | null;
    chainFrame: string | null;
    promptId: string | null;
    savedAt: number;
    // 런 시작 시점 패널 전체 스냅샷 — 새로고침 후 이어갈 때도 그사이 라이브 state가
    // 바뀌었을 수 있으므로(사용자가 다음 런을 준비하며 설정을 만졌을 수 있음) 라이브
    // state가 아니라 이 스냅샷을 그대로 읽어야 지금 돌던 런이 안전하게 이어진다.
    runState: MinimaxState;
  }
  function saveRunProgress(p: RunProgress | null) {
    try {
      if (p) localStorage.setItem(RUN_PROGRESS_KEY, JSON.stringify(p));
      else localStorage.removeItem(RUN_PROGRESS_KEY);
    } catch {}
  }
  function loadRunProgress(): RunProgress | null {
    try {
      const raw = localStorage.getItem(RUN_PROGRESS_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw) as RunProgress;
      // 24시간 넘은 기록은 그냥 죽은 것으로 본다 — ComfyUI가 그사이 재시작됐을 확률이 높다.
      if (!p || Date.now() - (p.savedAt || 0) > 24 * 3600 * 1000) return null;
      return p;
    } catch {
      return null;
    }
  }

  function promptForClip(rs: MinimaxState, clipIdx: number) {
    return composeClipPrompt(rs, clipIdx);
  }
  function seedForClip(rs: MinimaxState, i: number) {
    if (!rs.seedPerClip) return rs.seed ?? 0;
    return ((rs.seed ?? 0) + i) % Number.MAX_SAFE_INTEGER;
  }
  function metaForVideo(rs: MinimaxState, promptTextVal: string, extra: Record<string, any> = {}) {
    const { width, height } = hiresActive(rs) ? hiresSizes(rs).final : resolveResolution(rs.aspect, rs.megapixels);
    return {
      v: 1, prompt: String(promptTextVal || ""), promptHeader: rs.promptHeader || "", promptFooter: rs.promptFooter || "",
      w: width, h: height, mode: rs.generationMode || "t2v", aspect: rs.aspect, megapixels: rs.megapixels,
      hiresFinish: hiresActive(rs), hiresStartMp: rs.hiresStartMp, hiresFinalMp: rs.hiresFinalMp, hiresTiledStartMp: rs.hiresTiledStartMp, hiresTiledFinalMp: rs.hiresTiledFinalMp, hiresChunkRows: rs.hiresChunkRows, hiresHighSteps: rs.hiresHighSteps, hiresUpscaler: rs.hiresUpscaler,
      frames: rs.clipFrames, steps: rs.steps, sampler: rs.sampler,
      // accel stays for pre-split readers only (this session's own Reuse now reads the axis
      // fields below directly) — a peer session on the node port confirmed accelMode is
      // otherwise vestigial post-split and nothing keeps it in sync, so a bare accelMode value
      // here would go stale immediately.
      accel: rs.attnBackend || "none",
      turboMode: rs.turboMode, attnBackend: rs.attnBackend, attnForward: rs.attnForward,
      blockCache: rs.blockCache, useSpectrum: !!rs.useSpectrum, useFusedModulation: !!rs.useFusedModulation,
      h3Optimizer: rs.h3Optimizer || "none",
      h3SparseBudget: rs.h3Optimizer === "memory_sparse" ? (rs.h3SparseBudget ?? 0.15) : null,
      // SPEC_MINIMAX_H3_PDD_AND_TELEMETRY.md #3 — useTorchPatch was silently missing before:
      // two clips differing only in it were indistinguishable after the fact. preset is always
      // null on this port — the web tool has no preset list to match against (see spec #4).
      useTorchPatch: !!rs.useTorchPatch, fp16Accum: rs.fp16Accum !== false, preset: null,
      // SPEC_MINIMAX_H3_CONTINUE_AND_EXTEND.md §4 / node v1.21.2 — the turbo section's own step
      // counts and model files were never written, so Reuse of a PDD clip restored
      // turboMode="pdd" with no file and effectiveTurbo fell back to normal steps. (The restore
      // branch in applyClipSettings for the turboLora fields was dead for the same reason.)
      pddFile: rs.pddFile, pddFileReference: rs.pddFileReference, pddNfe: rs.pddNfe,
      anyflowFile: rs.anyflowFile, anyflowFileReference: rs.anyflowFileReference, anyflowSteps: rs.anyflowSteps,
      // Only recorded when Turbo is actually set to the larryvrh LoRA mode — these two fields
      // stay populated in state even with Turbo off or set to pdd/lightx2v, so writing them
      // unconditionally made a clip's sidecar (and Reuse) claim the 4-step LoRA ran on every
      // clip regardless of what actually rendered it.
      turboLora: rs.turboMode === "larryvrh" ? rs.turboLora : null,
      turboLoraReference: rs.turboMode === "larryvrh" ? rs.turboLoraReference : null,
      turboLoraStrength: rs.turboLoraStrength, turboLoraLowVram: rs.turboLoraLowVram,
      turboSteps: rs.turboSteps, slaTurboSteps: rs.slaTurboSteps, slaTurboLora: rs.slaTurboLora,
      scheduler: rs.scheduler, denoise: rs.denoise, shiftVideo: rs.shiftVideo, shiftAudio: rs.shiftAudio,
      // SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §4 — refImages/refImagesMp/firstFrameImage/
      // lastFrameImage/refVideos/refAudios were never saved before, so Reuse on a Reference-mode
      // clip restored nothing. Defaults here are the common set; per-clip callers override with
      // the clip's own resolved assets via `extra`.
      refImages: rs.refImages || [], refImagesMp: rs.refImagesMp || [],
      firstFrameImage: rs.firstFrameImage || null, lastFrameImage: rs.lastFrameImage || null,
      refVideos: rs.refVideos || [], refAudios: rs.refAudios || [],
      // Library assets / project the clip used (Asset tab). null = the clip used the file slots.
      assetRef: rs.assetRef ? { ...rs.assetRef, ids: [...(rs.assetRef.ids || [])] } : null,
      seed: rs.seed,
      node: "minimax_h3", created: Date.now(), ...extra,
    };
  }
  // metaForVideo()'s w/h come from resolveResolution() — the pre-decode size. An inline
  // deblur/upscale (or a stitch re-encode) makes the real file differ, so probe what actually
  // landed and correct w/h/fps in place. On a size change the pre-op size is kept as
  // sourceW/H — the same shape the gallery post-process (patchPostMeta) writes, so the info
  // tooltip and Reuse read one field set either way. `keepFrames` is for the One-Take path,
  // whose durationSeconds is already the overlap-trimmed total.
  async function reconcileGeometry(meta: any, file: { filename: string; subfolder?: string; type?: string }, opts: { keepFrames?: boolean; noSource?: boolean } = {}) {
    try {
      const oi = await getVideoInfo(file.filename, file.subfolder || "", file.type || "output");
      if (!oi || (!oi.width && !oi.height && !oi.frames)) return meta;
      // noSource: the file IS the original (the `_raw` un-processed clip) — record its real
      // dimensions, never treat a difference from meta.w as a pre-op size.
      if (!opts.noSource && ((oi.width && oi.width !== meta.w) || (oi.height && oi.height !== meta.h))) {
        meta.sourceW = meta.w;
        meta.sourceH = meta.h;
      }
      if (oi.width) meta.w = oi.width;
      if (oi.height) meta.h = oi.height;
      if (oi.fps) meta.fps = oi.fps;
      if (!opts.keepFrames && oi.frames) {
        meta.frames = oi.frames;
        meta.durationSeconds = oi.frames / (oi.fps || FPS);
      }
    } catch { /* keep the computed geometry rather than fail the run */ }
    return meta;
  }
  function firstOutput(byNode: Record<string, any>, nodeKey: string) {
    const out = byNode?.[nodeKey];
    const arr = out?.images || out?.gifs || [];
    return arr.length ? arr[0] : null;
  }
  function allOutputs(byNode: Record<string, any>, nodeKey: string) {
    const out = byNode?.[nodeKey];
    return out?.images || out?.gifs || [];
  }

  // ── LTX 2.5 Upscale run — segmented, survives a page reload ─────────────
  // Each segment is queued as its own /prompt; state._ltxRelay persists the plan + finished
  // parts + the in-flight prompt_id after every step. queuePrompt()'s own existingPromptId
  // reattach (it checks /history first) does the "reconnect after a reload" work — no
  // separate polling helper needed the way the node's port required. Mirrors
  // runLtxUpscale (node 006f9a5 segmenting, 9763749 reload-survival, 830f426 8n+1 align).
  async function runLtxUpscale(resume = false) {
    if (running) return;

    let rs: MinimaxState, passes: { window: { skip: number; cap: number } | null; suffix: string }[], parts: any[], segSec: number, sourceFile: string, folder: string;
    if (resume) {
      const R = state._ltxRelay;
      if (!R || !Array.isArray(R.passes) || !Array.isArray(R.parts) || !R.rs) { delete state._ltxRelay; persist(); return; }
      rs = R.rs; passes = R.passes; parts = R.parts.slice(); segSec = R.segSec || 0;
    } else {
      try { await ensureEnglishPrompts("ltx"); } catch (e: any) { showPopup(e.message, true); return; }
      if (state.seedMode === "randomize") { state.seed = randomSeed(); seedInput.value = String(state.seed); }
      else if (state.seedMode === "increment") { state.seed = (state.seed || 0) + 1; seedInput.value = String(state.seed); }
      else if (state.seedMode === "decrement") { state.seed = Math.max(0, (state.seed || 0) - 1); seedInput.value = String(state.seed); }
      persist();
      rs = JSON.parse(JSON.stringify(state));
      if (!ltxUpscaleReady(rs)) { showPopup("Set the LTX 2.5 models in ⚙ Settings first — missing: " + ltxUpscaleMissing(rs).join(", "), true); return; }
      if (!rs.ltxSource) { showPopup("Pick a source clip (gallery) or upload a video.", true); return; }
      rs.seedMode = "fixed"; // every segment shares one seed so the low-denoise refine stays coherent across joins
      sourceFile = rs.ltxSource;
      folder = (rs.saveSubfolder || SUBFOLDER).replace(/\\/g, "/");
      segSec = 0; passes = []; parts = [];
    }
    sourceFile = rs.ltxSource;
    folder = (rs.saveSubfolder || SUBFOLDER).replace(/\\/g, "/");

    running = true; stopRequested = false;
    genBtn.disabled = true; genBtn.textContent = "⏳ LTX Upscale…";
    setLeftLocked(true);
    renderPrompts();
    if (!resume) resetPreview();
    // A blank/disconnected preview during an active run reads as "stuck", not "working" — the
    // idle placeholder ("▶ Generate to render…") is misleading here, so swap its text while
    // this run owns the screen. Restored in the finally below regardless of how it ends.
    placeholder.innerHTML = "🔄 LTX Upscale in progress…<br><span style='font-size:10px'>reconnecting to the live preview — this is not stuck</span>";
    if (!resume) barInner.style.width = "0%";
    startClock();
    keepTabAlive(true);
    try {
      if (!ctx.availability || !Object.keys(ctx.availability).length) {
        const av = await getNodeAvailability();
        ctx.availability = av.available || {}; ctx.availabilityInfo = av;
      }

      // ── plan the passes (fresh run only) ────────────────────────────────
      if (!resume) {
        const segMode = rs.ltxSegmentMode === "count" ? "count" : "seconds";
        const s = Math.max(0, Number(rs.ltxSegmentSeconds) || 0);
        const segCount = Math.max(1, Math.round(Number(rs.ltxSegmentCount) || 1));
        segSec = s;
        passes = [{ window: null, suffix: "" }];
        if ((segMode === "count" && segCount > 1) || (segMode === "seconds" && s > 0)) {
          let srcInfo: any = null;
          try { srcInfo = await getVideoInfo(sourceFile, "", "input"); } catch {}
          const sFps = srcInfo?.fps || state.ltxSourceMeta?.fps || FPS;
          const total = srcInfo?.frames || Math.round((state.ltxSourceMeta?.duration || 0) * sFps) || 0;
          // LTX 2.5's video VAE only takes 8n+1 pixel frames cleanly — not the same 17k+5
          // rule H3's own transformer uses (unrelated model, this pass never touches it).
          const snap8n1 = (n: number) => 8 * Math.max(0, Math.round((n - 1) / 8)) + 1;
          let nPieces: number;
          if (segMode === "count") nPieces = Math.min(segCount, Math.max(1, Math.floor(total / 9)));
          else { const targetSeg = Math.max(9, snap8n1(s * sFps)); nPieces = Math.max(1, Math.round(total / targetSeg)); }
          if (nPieces > 1 && total > 9) {
            const pieceLen = Math.max(9, snap8n1(Math.round(total / nPieces)));
            passes = [];
            let skip = 0;
            for (let k = 0; k < nPieces; k++) {
              const isLast = k === nPieces - 1;
              const cap = isLast ? total - skip : pieceLen;
              if (cap <= 0) break;
              passes.push({ window: { skip, cap }, suffix: `_seg${String(k).padStart(2, "0")}` });
              skip += cap;
            }
          }
        }
        parts = [];
        state._ltxRelay = { rs, passes, parts, segSec, curPromptId: null }; persist();
      }

      let meta: any = null;
      let inFlightId: string | null = resume ? (state._ltxRelay?.curPromptId || null) : null;
      for (let i = parts.length; i < passes.length; i++) {
        if (stopRequested) throw new Error("Stopped.");
        const p = passes[i];
        setStatus(passes.length > 1
          ? `LTX Upscale · segment ${i + 1}/${passes.length}${p.window ? ` (frames ${p.window.skip}–${p.window.skip + p.window.cap})` : ""}`
          : "LTX Upscale · queued (≈6 min sampling on 16GB)");
        // Segment 2+ must anchor LTXVImgToVideoInplace on the PREVIOUS segment's own finished
        // output, not on the original source clip at that same time boundary — sourceFile never
        // changes across segments, only the skip/cap window does, so anchoring on the original
        // there loses continuity with what the prior segment actually produced (a real seam bug,
        // worse with more segments). Mirrors node `ca8a194`.
        let anchorImage: string | null = null;
        if (i > 0 && parts[i - 1]) {
          try { anchorImage = await getClipLastFrame(parts[i - 1].filename, parts[i - 1].subfolder || ""); }
          catch (e: any) { console.warn("[MMH3] LTX Upscale anchor frame fallback to original source:", e?.message || e); }
        }
        const built = buildLtxUpscaleGraph(rs, ctx.availability, { nodeId: instanceId, sourceFile, window: p.window, saveSuffix: p.suffix, anchorImage });
        meta = built.meta;

        const reattachId = inFlightId || undefined;
        inFlightId = null;
        // Without this the external-queue banner never clears (it hides once samplingActive
        // flips true) and the live-preview WS handler drops every frame (it early-returns
        // while !samplingActive) — both looked like the run was stuck even though ComfyUI
        // was actually rendering. Same flag H3's own runGenerate sets before its queuePrompt.
        samplingActive = true;
        applyPreviewOffState();
        let r;
        try {
        r = await queuePrompt(built.graph, {
          local: true,
          // LTX segments don't fit H3's curClip/totClip-driven setStepProgress() — drive the
          // bar directly off this segment's own step/max, offset by how many segments are
          // already done.
          onProgress: (v, m) => {
            // This numeric callback is the OTHER clear path for the "reconnecting to the live
            // preview" placeholder text set above — previously only a live preview frame
            // (showPreviewFrame) ever cleared it, so a run with previewEnabled off (or one
            // whose first image frame is slow) could sit on that text long after sampling had
            // actually started. Clear it here too, same as setStepProgress does for the main
            // H3 path and Face Refine's own detect banner.
            placeholder.style.display = "none";
            const segFrac = m ? v / m : 0;
            const overall = (i + segFrac) / passes.length;
            barInner.style.width = `${Math.max(0, Math.min(100, overall * 100)).toFixed(1)}%`;
            const label = passes.length > 1 ? `seg ${i + 1}/${passes.length} · step ${v}/${m}` : `step ${v}/${m}`;
            badge.classList.remove("hidden");
            badge.textContent = `● LIVE  ${label}`;
            setStatus(`LTX Upscale · ${label}`);
          },
          samplerNode: "LX:sampler",
          existingPromptId: reattachId,
          onQueued: (pid) => { if (state._ltxRelay) { state._ltxRelay.curPromptId = pid; persist(); } },
        });
        } finally {
          samplingActive = false;
        }
        const out = firstOutput(r.byNode, "LX:save");
        if (!out) throw new Error(`LTX Upscale segment ${i + 1} produced no output.`);
        parts.push(out);
        if (state._ltxRelay) { state._ltxRelay.parts = parts; state._ltxRelay.curPromptId = null; persist(); }
        try { await freeMemory(); } catch {}
      }

      // ── assemble ─────────────────────────────────────────────────────────
      let vid: any;
      if (parts.length === 1) {
        vid = parts[0];
      } else {
        setStatus(`Assembling ${parts.length} segments with ffmpeg…`);
        // "_full" (not "_LTXUP_full") — the gallery's is_full/"★ stitched" flag is a plain
        // `"_full" in name.lower()` substring check server-side, shared with the real
        // multi-clip relay's own auto-stitch. Segmenting is an implementation detail of ONE
        // LTX Upscale job (VRAM workaround), not a real multi-clip stitch, so it must not earn
        // that badge. Mirrors node `9f354e6`.
        const st = await stitchClips(parts.map((p) => ({ filename: p.filename, subfolder: p.subfolder || "" })), `${folder}/${rs.filenamePrefix || "MMH3"}_LTXUP`, null, null, null);
        vid = { filename: st.filename, subfolder: st.subfolder || "", type: "output" };
        for (const p of parts) { try { await deleteVideo(p.filename, p.subfolder || ""); } catch {} }
      }
      if (!vid) throw new Error("LTX Upscale finished but produced no video output.");
      delete state._ltxRelay; persist();
      meta = meta || {};
      const clipMeta = {
        v: 1, prompt: String(rs.ltxPrompt || ""), mode: "ltxupscale",
        source: rs.ltxSource, sourceKind: rs.ltxSourceKind,
        ltx: { unet: rs.ltxUnet, clip: rs.ltxClip, latentUpscaler: rs.ltxLatentUpscaler, vaeVideo: rs.ltxVaeVideo, vaeAudio: rs.ltxVaeAudio },
        steps: meta.steps, denoise: meta.denoise, sampler: meta.sampler, scheduler: meta.scheduler, seed: meta.seed, fps: meta.fps,
        deblur: meta.deblur || null, upscale: meta.upscale || null, loras: meta.loras || [],
        negativePrompt: String(rs.ltxNegPrompt || ""), segments: passes.length,
        ...(passes.length > 1 ? { stitched: true, segmentSeconds: segSec } : {}),
      };
      saveMeta(vid.filename, vid.subfolder || "", clipMeta);
      showResultVideo(outputViewUrl(vid.filename, vid.subfolder || "", vid.type || "output"));
      badge.classList.remove("hidden");
      badge.textContent = "LTX UPSCALED";
      setStatus(`Done — ${vid.filename}`);
      barInner.style.width = "100%";
      try { refreshGallery(); } catch {}
    } catch (e: any) {
      if (e.message === "Stopped." || e.message === "cancelled") {
        setStatus("Stopped.");
      } else {
        delete state._ltxRelay; persist();
        const why = explainGenerationError(e.message);
        setStatus(why ? `Error: ${why}` : `Error: ${e.message}`);
        showPopup(why || e.message, true);
      }
    } finally {
      try { await freeMemory(); } catch {}
      running = false; stopRequested = false;
      genBtn.disabled = false; genBtn.textContent = "▶ Generate";
      placeholder.innerHTML = "▶ Generate to render the first clip<br><span style='font-size:10px'>live sampling frames appear here</span>";
      setLeftLocked(false);
      renderPrompts();
      stopClock();
      keepTabAlive(false);
    }
  }

  genBtn.addEventListener("click", () => dispatchGenerate());
  const cloudIds = new Set<string>(); // RunningHub tasks of this run, so Stop cancels exactly these
  async function dispatchGenerate(): Promise<void> {
    if (isCloud() && state.generationMode === "ltxupscale") {
      showPopup(RH_NO, true);
      return;
    }
    if (isCloud() && !["imagegen", "postprocess", "facerefine"].includes(state.generationMode)) {
      const on = [
        ["larryvrh", "lightx2v"].includes(state.turboMode) && "Turbo",
      ].filter(Boolean);
      if (on.length) { showPopup(`${RH_NO}. 먼저 꺼 주세요: ${on.join(", ")}`, true); return; }
    }
    if (isCloud() && state.generationMode === "facerefine" && ["larryvrh", "lightx2v"].includes(state.frTurboMode)) { showPopup(`${RH_NO}. 먼저 꺼 주세요: Turbo`, true); return; }
    if (state.generationMode === "ltxupscale") { return runLtxUpscale(); }
    if (state.generationMode === "facerefine") return runFaceRefine();
    if (state.generationMode === "imagegen") {
      return state.imageGenMode === "charsheet" ? runCharacterSheet() : runImageGen({ final: true });
    }
    if (state.generationMode === "postprocess") { await runPostprocess({ full: true }); return; }
    return runGenerate();
  }

  async function runGenerate(resume?: RunProgress) {
    if (running) return;
    const useRh = rhOn("minimax_h3");   // every clip of this run goes the same way
    running = true;
    let cleanFinish = false;
    stopRequested = false;
    genBtn.disabled = true;
    genBtn.textContent = resume ? "⏳ Reconnecting to previous run…" : "⏳ Preparing…";
    if (!resume) resetPreview();
    barInner.style.width = "0%";
    startClock();
    keepTabAlive(true);

    try {
      if (!ctx.availability || !Object.keys(ctx.availability).length) {
        const av = await getNodeAvailability();
        ctx.availability = av.available || {};
        ctx.availabilityInfo = av;
      }
      if (ctx.availabilityInfo && ctx.availabilityInfo.core_ok === false) {
        if (ctx.availabilityInfo.offline) throw new Error(COMFY_OFFLINE);
        throw new Error(`Missing core nodes: ${(ctx.availabilityInfo.missing_core || []).join(", ")}`);
      }

      if (!resume) {
        if (state.seedMode === "randomize") { state.seed = randomSeed(); seedInput.value = String(state.seed); }
        else if (state.seedMode === "increment") { state.seed = (state.seed || 0) + 1; seedInput.value = String(state.seed); }
        else if (state.seedMode === "decrement") { state.seed = Math.max(0, (state.seed || 0) - 1); seedInput.value = String(state.seed); }
        persist();
      }

      // Auto Prompt: the prompts are rewritten before the run is frozen into `rs`, so what gets rendered is what ends up
      // in the panel. A failure stops the run.
      if (!resume && state.autoPrompt) {
        genBtn.textContent = "⏳ Writing prompts…";
        await promptEditOv.autoWrite();
        renderPrompts();
        genBtn.textContent = "⏳ Preparing…";
      }

      // Korean in a prompt field is translated to English before the run is frozen.
      if (!resume) {
        genBtn.textContent = "⏳ Translating…";
        await ensureEnglishPrompts("video");
        genBtn.textContent = "⏳ Preparing…";
      }

      // 런 시작 시점 패널 전체를 얼려서 이 런의 모든 클립이 이 스냅샷만 읽게 한다(컴피
      // 자체 큐와 동일한 방식) — 실행 도중 라이브 state를 고쳐도(예: Next Gen으로 다음
      // 런을 미리 준비) 지금 도는 런에는 전혀 영향 없다. 새로고침 재개 시엔 그때 저장해둔
      // 스냅샷을 그대로 다시 읽어서, 그사이 라이브 state가 바뀌었어도 안전하게 이어진다.
      // resume.runState may be missing on progress saved before this snapshot field existed —
      // fall back to the live panel rather than crash the reconnect.
      const rs: MinimaxState = resume?.runState ? resume.runState : JSON.parse(JSON.stringify(state));
      // AnyFlow2 is local only. Stop here: dropping it silently would send a full-step (paid) render instead.
      if (!resume && (useRh || isCloud()) && rs.turboMode === "anyflow2")
        throw new Error("AnyFlow2는 로컬 전용입니다. Turbo를 바꾸거나 백엔드를 Local로 바꿔 주세요.");
      if (!resume && (useRh || isCloud())) {
        const off = rhStrip(rs, activePrompts(rs).length);
        if (off.length) showPopup(`RunningHub에서 사용할 수 없어 빼고 생성합니다: ${off.join(", ")}`, false);
      }
      const plan = clipPlan(rs);
      const active = activePrompts(rs);
      if (!active.length) throw new Error("No prompts are switched on.");
      totClip = active.length;
      cloudIds.clear();
      // 예전엔 "활성 프롬프트 1개일 때만" 노출했는데, 런 시작 시 패널 전체를 스냅샷
      // 고정(위 rs)하는 지금은 그 제약이 필요 없다 — 몇 클립짜리 런이든 실행 중이면
      // 항상 노출해서 다음 런을 계속 대기열에 쌓을 수 있게 한다.
      const clipRecords: any[] = resume ? [...resume.clipRecords] : [];
      let chainFrame: string | null = resume ? resume.chainFrame : (rs.generationMode === "reference" ? null : rs.firstFrameImage || null);
      let prevCheckpointName: string | null = resume ? resume.prevCheckpointName : null;
      const clipTimes: number[] = [];
      let resumePromptId: string | null = resume?.promptId || null;

      if (!resume) saveRunProgress({ pos: 0, totClip, clipRecords: [], prevCheckpointName: null, chainFrame, promptId: null, savedAt: Date.now(), runState: rs });

      const setupClip = (pos: number, i: number) => {
        // clipAssets() resolves this clip's actual render input — its own refImages/refVideos/
        // refAudios/lastFrame when overridden (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §1), else
        // the common set. The per-clip first-frame override (prompts[i].firstFrame) is a
        // separate, always-on mechanism, ungated by the §1 override checkbox.
        const assets = clipAssets(rs, i);
        const isRef = rs.generationMode === "reference";
        const libFrames = flLibrarySource(rs);   // First/Last from the Asset Library: file frames stay out
        let firstFrame: string | null = isRef || libFrames ? null : rs.firstFrameImage || null;
        let refImages: string[] = assets.refImages;
        const continued = pos > 0 && rs.continuityMode === "lastframe" && !!chainFrame;
        if (pos > 0) firstFrame = continued ? chainFrame : null;
        if (continued) refImages = [];

        const override = promptFirstFrame(rs.prompts[i]);
        let overridden = false;
        if (override) { firstFrame = override; refImages = []; overridden = true; }

        const modeForClip = continued || overridden ? "firstlast" : rs.generationMode;
        // Per-clip refImagesMp/refVideos/refAudios ride along on this shallow-copied clipState —
        // buildConditioning() already reads all three straight off `state`, so no graphBuilder.ts
        // change is needed to make the per-clip set actually render.
        const clipState: MinimaxState = { ...rs, generationMode: modeForClip, clipFrames: clipFramesFor(rs, i), refImagesMp: assets.refImagesMp, refVideos: assets.refVideos, refAudios: assets.refAudios };
        // Library assets / project of this clip (its own when overriding, else the node's). A
        // chained clip starts from the previous clip's last frame, so a library First frame
        // does not apply to it.
        clipState.assetRef = assets.assetRef
          ? { ...assets.assetRef, first: continued ? null : assets.assetRef.first }
          : null;

        const isOneTake = rs.continuityMode === "onetake";
        const checkpointName = isOneTake ? `${instanceId}_${i}` : null;

        const built = buildClipGraph(clipState, ctx.availability, {
          nodeId: instanceId,
          promptText: promptForClip(rs, i),
          seed: seedForClip(rs, i),
          firstFrame,
          lastFrame: pos === active.length - 1 && !libFrames ? (assets.lastFrame || rs.lastFrameImage || null) : null,
          refImages,
          clipIndex: i,
          saveLastFrame: true,
          saveTailPreviews: rs.continuityMode === "lastframe",
          prevCheckpointName: isOneTake ? prevCheckpointName : null,
          checkpointName,
        });

        return { assets, firstFrame, modeForClip, clipState, isOneTake, checkpointName, built };
      };

      // RunningHub: clips that do not feed each other are all submitted up front (5 at a time, like the node);
      // Last Frame Chain needs the previous result, so it stays one at a time. Results are read in prompt order.
      let cloudJobs: ReturnType<typeof queuePrompt>[] | null = null;
      if (isCloud() && !resume && active.length > 1 && rs.continuityMode !== "lastframe" && rs.continuityMode !== "onetake") {
        const graphs = active.map(({ i }, pos) => setupClip(pos, i).built.graph);
        let busy = 0;
        const waiting: (() => void)[] = [];
        cloudJobs = graphs.map(async (graph) => {
          while (busy >= 5) await new Promise<void>((r) => waiting.push(r));
          busy++;
          try {
            if (stopRequested) throw new Error("cancelled");
            return await queuePrompt(graph, { onQueued: (id) => { cloudIds.add(id); if (stopRequested) interrupt(id); } });
          } finally { busy--; waiting.shift()?.(); }
        });
        cloudJobs.forEach((j) => j.catch(() => {})); // awaited in order below
        saveRunProgress(null);
      }

      for (let pos = resume ? resume.pos : 0; pos < active.length; pos++) {
        if (stopRequested) { setStatus(`Stopped after ${pos} clip(s).`); break; }
        const i = active[pos].i;
        curClip = pos + 1;
        const clipStart = Date.now();
        setStatus(`Clip ${curClip}/${totClip} (prompt ${i + 1}) · building graph…`);
        badge.classList.remove("hidden");
        badge.textContent = `● CLIP ${curClip}/${totClip}`;

        const { assets, firstFrame, modeForClip, clipState, isOneTake, checkpointName, built } = setupClip(pos, i);

        // a reattached clip is already queued: its graph is not sent again
        if (built.codecExpand && !(pos === (resume?.pos ?? -1) && resumePromptId)) built.graph = await expandForCodec(built.graph);

        setStatus(`Clip ${curClip}/${totClip} · queued`);
        samplingActive = true;
        applyPreviewOffState();
        const reattachId = pos === (resume?.pos ?? -1) ? resumePromptId || undefined : undefined;
        // FlashVSR runs as a second node in the same submission right after the sampler — its
        // tile progress arrives on the same event, distinguished only by node id.
        const fvsrOn = clipState.upscaleMode === "flashvsr";
        const hiresOn = hiresActive(clipState);
        // Split Sigma with the TJ Tiled upscaler: it cuts the upscaled latent into windows and runs one 1-step sampler per
        // tile, so the tile count is known up front and each finished tile is one 1/1 progress tick
        const tiledOn = hiresOn && clipState.hiresUpscaler === "tiled";
        const tiledTotal = tiledOn ? tiledTileCount(hiresSizes(clipState).start.width, hiresSizes(clipState).start.height, hiresMp(clipState).final) : 0;
        let tiledDone = 0, tiledMark = Date.now();
        const tiledDurs: number[] = [];
        const mmss = (ms: number) => { const t = Math.round(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
        const tiledText = () => {
          const cur = Math.min(tiledDone + 1, tiledTotal);
          let s = `Upscaling — tile ${cur}/${tiledTotal}`;
          if (tiledDurs.length && tiledDone < tiledTotal) {
            const avg = tiledDurs.reduce((a, c) => a + c, 0) / tiledDurs.length;
            s += `\nETA ~${mmss(Math.max(0, avg * (tiledTotal - tiledDone) - (Date.now() - tiledMark)))}`;
          }
          return s;
        };
        // the banner's text div: plain "Upscaling in progress..." or the two-line tile text
        const setHiresBannerText = (t: string, pre: boolean) => {
          const d = hiresBanner.firstElementChild as HTMLElement | null;
          if (d) { d.textContent = t; d.style.whiteSpace = pre ? "pre-line" : ""; }
        };
        const showTiled = () => {
          setHiresBannerText(tiledText(), true); hiresBanner.style.display = "flex";
          setStatus(`Clip ${curClip}/${totClip} · ${tiledText().replace("\n", " · ")}`);
        };
        const progressNodes = [NODE_IDS.sampler, ...(hiresOn ? [NODE_IDS.hrSampler] : []), ...(tiledOn ? [NODE_IDS.hrTiled] : []), ...(fvsrOn ? [NODE_IDS.fvsr] : []), ...(clipState.upscaleMode === "taomate" ? [NODE_IDS.taoSampler] : [])];
        const onClipProgress = (v: number, m: number, nodeId?: string) => {
          if (nodeId === NODE_IDS.hrSampler) hiresBanner.style.display = "flex";
          else if (nodeId === NODE_IDS.taoSampler) {
            setHiresBannerText(`TaoMate-RefVSR ${v}/${m}`, false); hiresBanner.style.display = "flex";
            setStatus(`Clip ${curClip}/${totClip} · TaoMate-RefVSR step ${v}/${m}`);
          }
          else if (nodeId === NODE_IDS.hrTiled) {
            if (m === 1 && v >= 1) { tiledDurs.push(Date.now() - tiledMark); tiledMark = Date.now(); tiledDone++; }
            showTiled();
          }
          else if (nodeId === NODE_IDS.fvsr) setFlashVSRProgress(v, m);
          else {
            fvsrBanner.style.display = "none";
            // Split Sigma: stage 1 is finished and the latent upscale that follows reports no progress, so the banner
            // starts here instead of waiting for the last-step sampler
            const stage1Done = hiresOn && m > 0 && v >= m;
            if (stage1Done && tiledTotal) { if (!tiledDone) tiledMark = Date.now(); showTiled(); }
            else { setHiresBannerText("Upscaling in progress...", false); hiresBanner.style.display = stage1Done ? "flex" : "none"; }
            setStepProgress(v, m);
          }
        };
        let res;
        try {
          res = cloudJobs ? await cloudJobs[pos].catch(async (e) => { for (const id of cloudIds) await interrupt(id); throw e; }) : await queuePrompt(built.graph, {
            rh: useRh,
            onProgress: onClipProgress,
            samplerNode: progressNodes,
            existingPromptId: reattachId,
            onQueued: (promptId) => cloudIds.add(promptId) && saveRunProgress({ pos, totClip, clipRecords: [...clipRecords], prevCheckpointName, chainFrame, promptId, savedAt: Date.now(), runState: rs }),
            onPoll: () => setStatus(`Clip ${curClip}/${totClip} · still rendering (connection quiet)…`),
          });
        } finally {
          samplingActive = false;
          resumePromptId = null;
          fvsrBanner.style.display = "none"; hiresBanner.style.display = "none";
        }
        if (isOneTake) prevCheckpointName = checkpointName;
        // 렌더가 실제로 끝난 시점 — 체인 프레임 복사 등 후처리 오버헤드는 빼고, 모델이
        // 걸린 시간에 더 가깝게 여기서 잡는다.
        const elapsedSec = (Date.now() - clipStart) / 1000;

        const vid = firstOutput(res.byNode, NODE_IDS.save);
        const lastImg = firstOutput(res.byNode, NODE_IDS.saveLF);
        if (vid) {
          clipRecords.push(vid);
          const clipMeta = metaForVideo(rs, promptForClip(rs, i), {
            clip: curClip, clips: plan.count, seed: seedForClip(rs, i), mode: modeForClip,
            prompts: [promptText(rs.prompts?.[i])], onetake: isOneTake,
            elapsedSec,
            // turboLora/turboLoraReference are gated inside metaForVideo() itself (only
            // recorded when turboMode === "larryvrh"); strength/lowVram are just config for
            // that mode, harmless to keep even when unused.
            turboLoraStrength: rs.turboLoraStrength, turboLoraLowVram: rs.turboLoraLowVram,
            loras: JSON.parse(JSON.stringify(rs.loras || [])),
            // SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §4 — the assets this clip actually rendered
            // with (post-override via clipAssets()), not just the common set, so Reuse can put
            // back exactly what made this clip instead of nothing at all.
            refImages: assets.refImages, refImagesMp: assets.refImagesMp,
            firstFrameImage: firstFrame || null, lastFrameImage: pos === active.length - 1 ? (assets.lastFrame || rs.lastFrameImage || null) : null,
            refVideos: JSON.parse(JSON.stringify(assets.refVideos || [])), refAudios: JSON.parse(JSON.stringify(assets.refAudios || [])),
            // SPEC_MINIMAX_H3_PDD_AND_TELEMETRY.md #3 — from the graph actually built for this
            // clip, not re-derived, so it can never drift from what really ran.
            stepsEffective: built.meta.stepsEffective, samplerUsed: built.meta.samplerUsed,
            turboFile: built.meta.turboFile, pddNfe: built.meta.pddNfe,
            codecOpsd: built.meta.codecOpsd || null,
            // SPEC_MINIMAX_H3_INLINE_POSTPROCESS_META.md — post-decode frame ops wired into
            // this clip's graph (null when not run).
            deblur: built.meta.deblur || null, upscale: built.meta.upscale || null,
            hires: built.meta.hires || null,
          });
          // The library set this clip actually used (its own when overriding; a chained clip has `first` dropped),
          // not the node-wide one metaForVideo() records by default.
          clipMeta.assetRef = clipState.assetRef ? { ...clipState.assetRef, ids: [...(clipState.assetRef.ids || [])] } : null;
          clipMeta.frames = clipState.clipFrames;   // this clip's own length, not the global one
          // An inline upscale changes the frame size metaForVideo() can't predict, so re-probe
          // the file. Deblur alone never resizes — skip the round trip for it.
          if (built.meta.upscale || built.meta.hires) await reconcileGeometry(clipMeta, vid);
          saveMeta(vid.filename, vid.subfolder || "", clipMeta);

          // §6 "Also save the clip before deblur / upscale" — the second file the graph wrote
          // straight off the decode. Its own sidecar (no deblur/upscale marker, its own real
          // size), shown in the gallery like any clip, but it never joins the stitch or the
          // last-frame chain — the processed clip above stays the real one.
          const rawVid = built.meta.rawVideoNode ? firstOutput(res.byNode, built.meta.rawVideoNode) : null;
          if (rawVid) {
            const rawMeta: any = { ...clipMeta, deblur: null, upscale: null, unprocessed: true, processedSibling: vid.filename };
            // clipMeta was reconciled to the upscaled size — the raw clip is the decode's own
            // resolution, no pre-op size.
            delete rawMeta.sourceW; delete rawMeta.sourceH;
            const rr = resolveResolution(rs.aspect, rs.megapixels);
            rawMeta.w = rr.width; rawMeta.h = rr.height;
            await reconcileGeometry(rawMeta, rawVid, { noSource: true });
            saveMeta(rawVid.filename, rawVid.subfolder || "", rawMeta);
          }
          showResultVideo(outputViewUrl(vid.filename, vid.subfolder || "", vid.type || "output"));
          badge.textContent = `CLIP ${curClip}/${totClip} done`;
          refreshGallery();
        }
        if (lastImg) {
          await setLastResult(instanceId, { image: lastImg });
          // chainFrame is only ever consumed when continuity is Last Frame Chain — copying it
          // to input/ in every other mode just orphaned one PNG per clip, forever (nothing
          // cleans that folder). Continuity is fixed for the run, so gate on the snapshot (rs),
          // not live state. See SPEC_MINIMAX_H3_TEMP_FILE_CLEANUP.md.
          if (rs.continuityMode === "lastframe") {
            let carry = lastImg;
            const tail = allOutputs(res.byNode, NODE_IDS.tailPrev);
            if (tail.length) {
              const pick = await pickChainFrame(tail.map((t: any) => ({ filename: t.filename, subfolder: t.subfolder || "", type: t.type || "temp" })));
              if (pick?.picked) carry = pick.picked;
            }
            try { chainFrame = await copyOutputToInput(carry.filename, carry.subfolder || "", carry.type || "output"); } catch { chainFrame = null; }
          }
        }

        clipTimes.push((Date.now() - clipStart) / 60000);
        // avgMinutesPerClip은 이 도구 전역 통계라 라이브 state에 그대로 반영(런별 설정이
        // 아니라 UI에 항상 보이는 값이므로 스냅샷과 무관하게 최신으로 유지).
        state.avgMinutesPerClip = +(clipTimes.reduce((a, b) => a + b, 0) / clipTimes.length).toFixed(2);
        persist();
        refreshPlan();
        saveRunProgress(pos < active.length - 1 ? { pos: pos + 1, totClip, clipRecords: [...clipRecords], prevCheckpointName, chainFrame, promptId: null, savedAt: Date.now(), runState: rs } : null);

        if (rs.unloadBetweenClips && pos < active.length - 1) {
          setStatus(`Clip ${curClip}/${totClip} done · freeing VRAM…`);
          await freeMemory();
        }
      }

      if (rs.continuityMode === "onetake" && rs.oneTakeAutoStitch !== false && !stopRequested && clipRecords.length > 1) {
        const overlapSec = framesToSeconds(alignFrameCount(ONE_TAKE_OVERLAP_FRAMES));
        setStatus(`Stitching ${clipRecords.length} clips (One-Take, ${overlapSec.toFixed(3)}s overlap trimmed)…`);
        try {
          const folder = (rs.saveSubfolder || SUBFOLDER).replace(/\\/g, "/");
          const audioOverride = rs.oneTakeAudioOverride && rs.audioLock && rs.lockAudioFile
            ? { filename: rs.lockAudioFile, start: Math.max(0, rs.audioLockTrimStart || 0) }
            : null;
          const out = await stitchClips(clipRecords, `${folder}/${rs.filenamePrefix || "MMH3"}_full`, null, overlapSec, audioOverride);
          const url = outputViewUrl(out.filename, out.subfolder || "", "output");
          const totalSeconds = active.slice(0, clipRecords.length).reduce((sum, { i }) => sum + clipSecondsFor(rs, i), 0) - (clipRecords.length - 1) * overlapSec;
          const oneTakeMeta = metaForVideo(
            rs,
            composeStitchedPrompt(active.map(({ i }) => promptForClip(rs, i))),
            { clips: clipRecords.length, stitched: true, onetake: true, overlapSeconds: overlapSec, frames: null, durationSeconds: totalSeconds, prompts: (rs.prompts || []).map(promptText) }
          );
          // Clips may have been upscaled inline — the stitched file inherits that size.
          // keepFrames: its durationSeconds is already the overlap-trimmed total.
          await reconcileGeometry(oneTakeMeta, out, { keepFrames: true });
          saveMeta(out.filename, out.subfolder || "", oneTakeMeta);
          showResultVideo(url);
          badge.textContent = `FULL · ${clipRecords.length} clips (One-Take)`;
          await setLastResult(instanceId, { videoPath: out.path });
          setStatus(`Done — ${clipRecords.length} clips stitched (One-Take) → ${out.filename}`);
          showPopup(`One-Take stitched: ${out.filename}`, false);
          refreshGallery();
        } catch (e: any) {
          setStatus(`Clips saved, One-Take stitch failed: ${e.message}`);
          showPopup(`One-Take stitch failed: ${e.message} — per-clip files are still on disk.`, true);
        }
      } else if ((rs as any)._extendFrom && clipRecords.length === 1 && !stopRequested) {
        // Gallery Extend (SPEC_MINIMAX_H3_CONTINUE_AND_EXTEND.md §3) — one continuation clip
        // was rendered from the source's last frame; concat [source, continuation] into the
        // extended video, trimming the one duplicated seed frame off the continuation's head.
        // Read from the frozen snapshot rs — the live state is repainted back to the panel
        // during the run, so state._extendFrom is already gone by here.
        const ext = (rs as any)._extendFrom as { clip: { filename: string; subfolder: string }; sourcePrompt: string };
        setStatus("Stitching the extended clip…");
        try {
          const folder = (rs.saveSubfolder || SUBFOLDER).replace(/\\/g, "/");
          const trimSec = framesToSeconds(alignFrameCount(1));
          const out = await stitchClips([ext.clip, clipRecords[0]], `${folder}/${rs.filenamePrefix || "MMH3"}_full`, null, trimSec, null);
          const url = outputViewUrl(out.filename, out.subfolder || "", "output");
          const clipPrompts = [ext.sourcePrompt || "", promptForClip(rs, 0)];
          const extendMeta = metaForVideo(
            rs,
            composeStitchedPrompt(clipPrompts),
            { clips: 2, stitched: true, extended: true, frames: null, prompts: clipPrompts }
          );
          // frames were null — the probe fills them in, and picks up any inline upscale size.
          await reconcileGeometry(extendMeta, out);
          saveMeta(out.filename, out.subfolder || "", extendMeta);
          showResultVideo(url);
          badge.textContent = "EXTENDED";
          await setLastResult(instanceId, { videoPath: out.path });
          setStatus(`Done — extended → ${out.filename}`);
          showPopup(`Extended: ${out.filename}`, false);
          refreshGallery();
        } catch (e: any) {
          setStatus(`Continuation saved, stitch failed: ${e.message}`);
          showPopup(`Extend stitch failed: ${e.message} — the new clip is on disk.`, true);
        }
      } else if (isCloud() && rs.stitchAtEnd !== false && !stopRequested && clipRecords.length > 1 && clipRecords.length === active.length) {
        // RunningHub runs are joined in prompt order, whatever order the tasks finished in (node parity)
        setStatus(`Stitching ${clipRecords.length} clips in prompt order…`);
        try {
          const folder = (rs.saveSubfolder || SUBFOLDER).replace(/\\/g, "/");
          // a chained clip starts on the previous clip's last frame, so that one frame is dropped at each join
          const overlap = rs.continuityMode === "lastframe" ? framesToSeconds(1) : null;
          const out = await stitchClips(clipRecords, `${folder}/${rs.filenamePrefix || "MMH3"}_full`, null, overlap, null);
          const total = active.reduce((sum, { i }) => sum + clipSecondsFor(rs, i), 0) - (overlap || 0) * (clipRecords.length - 1);
          const fullMeta = metaForVideo(rs, composeStitchedPrompt(active.map(({ i }) => promptForClip(rs, i))),
            { clips: clipRecords.length, stitched: true, frames: null, durationSeconds: total, prompts: active.map(({ i }) => promptText(rs.prompts?.[i])) });
          await reconcileGeometry(fullMeta, out, { keepFrames: true });
          saveMeta(out.filename, out.subfolder || "", fullMeta);
          showResultVideo(outputViewUrl(out.filename, out.subfolder || "", "output"));
          badge.textContent = `FULL · ${clipRecords.length} clips`;
          setStatus(`Done — ${clipRecords.length} clips stitched → ${out.filename}`);
          refreshGallery();
        } catch (e: any) {
          setStatus(`Clips saved, stitch failed: ${e.message}`);
          showPopup(`Stitch failed: ${e.message} — per-clip files are still on disk.`, true);
        }
      } else if (clipRecords.length) {
        setStatus(stopRequested ? `Stopped — ${clipRecords.length} clip(s) saved.` : `Done — ${clipRecords.length} clip(s) saved.`);
      }

      barInner.style.width = "100%";
      cleanFinish = true;
    } catch (e: any) {
      if (e.message === "cancelled") {
        setStatus("Cancelled.");
      } else {
        const why = explainGenerationError(e.message);
        setStatus(why ? `Error: ${why}` : `Error: ${e.message}`);
        showPopup(why || e.message, true);
      }
    } finally {
      delete (state as any)._extendFrom; // one-shot: never let a stale flag stitch a later run
      // A clean Split Sigma run keeps ComfyUI's node cache (about 5 GB of RAM for a 10 s clip): with the same
      // seed, changing only the upscaler or the final MP then reuses the LOW steps. Anything else clears it.
      try { await freeMemory({ emptyCache: !(cleanFinish && hiresActive(state)) }); } catch {}
      running = false;
      stopRequested = false;
      genBtn.disabled = false;
      genBtn.textContent = "▶ Generate";
      stopClock();
      keepTabAlive(false);
      saveRunProgress(null);
    }
  }

  // /interrupt는 ComfyUI 전역 엔드포인트라 "지금 서버에서 실행 중인 것"을 그냥 죽인다 —
  // 어느 세션/탭이 큐에 넣었는지는 전혀 구분하지 않는다. 다른 노드/세션이 새치기해서 지금
  // 그게 실행 중이면 Stop이 이 화면의 클립이 아니라 엉뚱한 남의 생성 작업을 끊어버린다.
  // /queue의 queue_running[0] 그래프에 이 화면 고유 프리뷰 키(라이브 프리뷰 소켓 필터링에
  // 쓰는 것과 동일)가 있는지 봐서, 없으면 확인창을 띄운다. /queue 조회 자체가 실패하면
  // 판단 불가이니 사용자를 막지 않고 그냥 통과시킨다.
  async function confirmStopIsOurs(): Promise<boolean> {
    if (isCloud() || rhActive()) return true; // Stop cancels this screen's own RunningHub tasks only
    try {
      const r = await comfyApi.fetchApi("/queue");
      const q = await r.json();
      const runningEntry = (q.queue_running || [])[0];
      if (!runningEntry) return true; // 아무것도 안 돌고 있으면 Stop은 어차피 영향 없음
      const prompt = runningEntry[2] || {};
      const isOurs = Object.prototype.hasOwnProperty.call(prompt, previewNodeKey(instanceId));
      if (isOurs) return true;
      // 프리뷰 브라우저는 window.confirm을 억제해 조용히 false를 반환한다(→ Stop이 먹통).
      // 공용 confirmDialog 오버레이 사용 — SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §9.
      return confirmDialog(
        "The job currently running on the ComfyUI server doesn't look like this screen's clip — Stop may interrupt someone else's generation. Continue anyway?"
      );
    } catch {
      return true; // 조회 실패 — 판단 불가, 사용자 발 묶지 않기
    }
  }

  stopBtn.addEventListener("click", async () => {
    if (!(await confirmStopIsOurs())) return;
    // running이 false여도(새로고침 등으로 이 세션이 추적을 놓쳤거나, 애초에 이 세션이 큐를
    // 넣은 게 아니어도) 그냥 인터럽트를 보낸다 — /interrupt는 ComfyUI 전역 신호라 누가 큐를
    // 넣었는지와 무관하게 항상 유효하다("실수로 큐 보냈는데 연결 끊겨서 못 멈춘다" 방지).
    if (!running) {
      await interrupt();
      showPopup("Sent an interrupt signal to ComfyUI.", false);
      return;
    }
    stopRequested = true;
    setStatus("Stopping after the current clip…");
    if (isCloud() && cloudIds.size) for (const id of cloudIds) await interrupt(id);
    else await interrupt();
    // ComfyUI가 인터럽트를 받아도, 웹소켓 이벤트가 (재연결/HMR 등으로) 유실되면
    // await queuePrompt(...)가 영원히 안 풀려서 버튼이 계속 비활성 상태로 남을 수 있다.
    // 몇 초 안에 실제로 멈추지 않으면 화면만이라도 강제로 되돌린다 — 사용자가 "Stop을
    // 눌렀는데 아무 반응이 없다"고 느끼는 상황을 만들지 않기 위한 안전장치.
    window.setTimeout(() => {
      if (!running) return;
      running = false;
      stopRequested = false;
      genBtn.disabled = false;
      genBtn.textContent = "▶ Generate";
      stopClock();
      setStatus("Stopped (no response — forced reset). Please check the ComfyUI queue.");
      showPopup("Sent the stop signal but got no completion response, so the screen was reset forcibly.", true);
    }, 6000);
  });

  // 프리뷰 창 초기화 — 라이브 토글과 반대쪽(좌상단)에 배치.
  const previewResetBtn = el("button", {
    type: "button", text: "↺", title: "Reset preview",
    class: "absolute top-1.5 left-1.5 z-[6]",
    style: { background: "rgba(0,0,0,0.65)", color: "#fff", border: "none", borderRadius: "4px", width: "22px", height: "22px", cursor: "pointer", fontSize: "12px", padding: "0" },
  });
  previewResetBtn.addEventListener("click", () => resetPreview());
  previewBox.appendChild(previewResetBtn);

  // ── 갤러리(도구 전용 오버레이) ────────────────────────────────────
  // 썸네일/호버 프리뷰/더블클릭 풀스크린/Reuse·Copy/삭제/스티치까지 갖춘 전용 갤러리
  // (원본 ui_gallery_minimax.js 이식) — shared/gallery.ts의 단순 그리드로는 부족해서 별도 구현.
  // Restore a saved clip's prompt + every render setting into the panel. Shared by the
  // gallery's Reuse button and runExtend (SPEC_MINIMAX_H3_CONTINUE_AND_EXTEND.md §3).
  function applyClipSettings(meta: any): boolean {
      if (!meta) return false;
      const parts: string[] = Array.isArray(meta.prompts) && meta.prompts.length ? meta.prompts.slice() : [String(meta.prompt || "")];
      if (!parts.some((p) => String(p || "").trim())) return false;
      state.prompts = parts.map((t) => ({ text: String(t || ""), firstFrame: "", enabled: true }));
      if (Array.isArray(meta.prompts)) {
        fieldSetBoth(state, "promptHeader", meta.promptHeader || "", "");
        fieldSetBoth(state, "promptFooter", meta.promptFooter || "", "");
      }
      // 저장된 클립을 만든 설정 전체를 그대로 복원한다("한 번 잘 나온 클립을 그대로 다시
      // 만들기") — meta에 없는 필드(이 기능 적용 전 저장된 옛날 클립)는 조용히 건너뛰고
      // 현재 패널 값을 그대로 둔다. 시드는 버튼 하나로 항상 동일하게 복원하고 seedMode도
      // "fixed"로 같이 바꿔서 다음 Generate에서 재랜덤되지 않게 한다 — 다른 시드로
      // 변주하고 싶으면 Reuse 후 사용자가 직접 시드 모드를 바꾸면 됨.
      if (meta.aspect != null) state.aspect = meta.aspect;
      if (meta.megapixels != null) state.megapixels = meta.megapixels;
      state.hiresFinish = !!meta.hiresFinish;
      if (meta.hiresStartMp != null) state.hiresStartMp = meta.hiresStartMp;
      if (meta.hiresFinalMp != null) state.hiresFinalMp = meta.hiresFinalMp;
      if ((meta.hiresTiledStartMp ?? meta.hiresKimStartMp) != null) state.hiresTiledStartMp = meta.hiresTiledStartMp ?? meta.hiresKimStartMp;
      if ((meta.hiresTiledFinalMp ?? meta.hiresKimFinalMp) != null) state.hiresTiledFinalMp = meta.hiresTiledFinalMp ?? meta.hiresKimFinalMp;
      state.hiresUpscaler = (meta.hiresUpscaler === "tiled" || meta.hiresUpscaler === "kimchy") ? "tiled" : "h3";
      if (meta.hiresChunkRows != null) state.hiresChunkRows = meta.hiresChunkRows;
      if (meta.hiresHighSteps != null) state.hiresHighSteps = meta.hiresHighSteps;
      else if (meta.hiresSplitStep != null) state.hiresHighSteps = Math.max(1, 8 - meta.hiresSplitStep);
      if (meta.frames != null) state.clipFrames = meta.frames;
      if (meta.steps != null) state.steps = meta.steps;
      if (meta.sampler != null) state.sampler = meta.sampler;
      // Prefer the real axis fields when the clip was saved post-split; only fall back to
      // translating the (otherwise-vestigial, nothing-keeps-it-current) `accel` string for
      // clips saved before this fix — pre-split values ("turbo"/"solattn"/"spectrum"/"none")
      // aren't valid attnBackend keys, so those need the same mapping migratePipelineState()
      // uses, not a direct assignment.
      if (meta.turboMode != null || meta.attnBackend != null || meta.blockCache != null) {
        if (meta.turboMode != null) state.turboMode = meta.turboMode;
        if (meta.attnBackend != null) state.attnBackend = meta.attnBackend;
        if (meta.attnForward != null) state.attnForward = meta.attnForward;
        if (meta.blockCache != null) state.blockCache = meta.blockCache;
        if (meta.h3Optimizer != null) state.h3Optimizer = meta.h3Optimizer;
        if (meta.h3SparseBudget != null) state.h3SparseBudget = meta.h3SparseBudget;
        if (meta.useSpectrum != null) state.useSpectrum = !!meta.useSpectrum;
        if (meta.useFusedModulation != null) state.useFusedModulation = !!meta.useFusedModulation;
      } else if (typeof meta.accel === "string") {
        if (meta.accel.startsWith("turbo:")) state.turboMode = meta.accel.slice("turbo:".length);
        else if (meta.accel === "turbo") state.turboMode = "larryvrh";
        else if (meta.accel === "spectrum") state.useSpectrum = true;
        else if (meta.accel === "solattn") state.attnBackend = "solattn_kijai";
        else if (["none", "sage", "ck", "solattn_kijai", "sla"].includes(meta.accel)) state.attnBackend = meta.accel;
      }
      if (meta.seed != null) { state.seed = meta.seed; state.seedMode = "fixed"; }
      if (meta.turboLora != null) state.turboLora = meta.turboLora;
      if (meta.turboLoraReference != null) state.turboLoraReference = meta.turboLoraReference;
      if (meta.turboLoraStrength != null) state.turboLoraStrength = meta.turboLoraStrength;
      if (meta.turboLoraLowVram != null) state.turboLoraLowVram = meta.turboLoraLowVram;
      // node v1.21.2 — the turbo section's own step counts + model files + the sampling row.
      // Same bug class as the presets: Reuse of a PDD clip restored turboMode="pdd" with no
      // file → effectiveTurbo fell back to normal steps. != null so a pre-v1.21.2 clip (none of
      // these fields) leaves the panel alone.
      if (meta.pddFile != null) state.pddFile = meta.pddFile;
      if (meta.pddFileReference != null) state.pddFileReference = meta.pddFileReference;
      if (meta.pddNfe != null) state.pddNfe = String(meta.pddNfe);
      if (meta.codecOpsd) state.codecOpsd = { on: true, lora: meta.codecOpsd.lora || "", strength: meta.codecOpsd.strength ?? 1 };
      else if (meta.mode === "reference") state.codecOpsd = { ...codecOf(state), on: false };   // the clip was made without it
      if (meta.anyflowFile) state.anyflowFile = meta.anyflowFile;
      if (meta.anyflowFileReference) state.anyflowFileReference = meta.anyflowFileReference;
      if (meta.anyflowSteps) state.anyflowSteps = meta.anyflowSteps;
      if (meta.turboSteps != null) state.turboSteps = meta.turboSteps;
      if (meta.slaTurboSteps != null) state.slaTurboSteps = meta.slaTurboSteps;
      if (meta.slaTurboLora) state.slaTurboLora = meta.slaTurboLora;
      if (meta.scheduler != null) state.scheduler = meta.scheduler;
      if (meta.denoise != null) state.denoise = meta.denoise;
      if (meta.shiftVideo != null) state.shiftVideo = meta.shiftVideo;
      if (meta.shiftAudio != null) state.shiftAudio = meta.shiftAudio;
      if (Array.isArray(meta.loras)) state.loras = meta.loras.map((l: any) => ({ name: l.name || "none", strength: l.strength ?? 1.0, triggerWord: l.triggerWord || "", enabled: l.enabled !== false }));
      // SPEC_MINIMAX_H3_INLINE_POSTPROCESS_META.md §3 — inline deblur/upscale the clip was made
      // with, reproduce it. Only for a clip whose pass ran INLINE at generation time: a gallery
      // post-processed file (meta.postProcess set) carries the SOURCE's meta and §5 Reuse
      // rebuilds that un-processed original, not the upscale-again.
      if (!meta.postProcess) {
        if (meta.deblur !== undefined) state.deblurStrength = meta.deblur || "none";
        if (meta.upscale === null) {
          state.upscaleMode = "none";
        } else if (meta.upscale && meta.upscale.method === "rtx") {
          state.upscaleMode = "rtx";
          if (meta.upscale.scale != null) state.rtxScale = meta.upscale.scale;
          if (meta.upscale.quality) state.rtxQuality = meta.upscale.quality;
        } else if (meta.upscale && meta.upscale.method === "model") {
          state.upscaleMode = "model";
          if (meta.upscale.model) state.upscaleModel = meta.upscale.model;
        }
      }
      // SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §4 — restore the actual image/video/audio inputs.
      // Array.isArray/!== undefined guards (not a bare truthy check) so a clip saved before this
      // fix — which has none of these fields at all — leaves whatever is already on screen alone
      // instead of wiping it to empty.
      if (Array.isArray(meta.refImages)) state.refImages = meta.refImages.slice();
      if (Array.isArray(meta.refImagesMp)) state.refImagesMp = meta.refImagesMp.slice();
      if (meta.firstFrameImage !== undefined) state.firstFrameImage = meta.firstFrameImage || null;
      if (meta.lastFrameImage !== undefined) state.lastFrameImage = meta.lastFrameImage || null;
      if (Array.isArray(meta.refVideos)) state.refVideos = JSON.parse(JSON.stringify(meta.refVideos));
      if (Array.isArray(meta.refAudios)) state.refAudios = JSON.parse(JSON.stringify(meta.refAudios));
      // The library choice comes back with the clip; a clip saved without one (or before the
      // library existed) restores to the file slots, so a leftover library set cannot win over them.
      state.assetRef = normalizeAssetRef(meta.assetRef);
      state.refSource = state.assetRef ? "library" : "files";
      persist();
      refreshPlan();
      renderPills();
      renderLeft();
      return true;
  }

  // Gallery Extend (SPEC_MINIMAX_H3_CONTINUE_AND_EXTEND.md §3) — render one continuation clip
  // from a finished clip's last frame, then auto-stitch [source, continuation] into one longer
  // video. All render settings come from the source via applyClipSettings; the caller supplies
  // only the new prompt + seed frame. async (awaits getVideoInfo); the gallery calls it
  // fire-and-forget.
  async function runExtend({ sourceClip, seedFrame, prompt, sourcePrompt }: { sourceClip: any; seedFrame: string; prompt: string; sourcePrompt: string }) {
    if (running) { showPopup("A render is already running.", true); return; }
    if (!sourceClip || !seedFrame || !String(prompt || "").trim()) {
      showPopup("Extend needs a clip, a seed frame and a prompt.", true);
      return;
    }
    try { applyClipSettings(sourceClip.meta || sourceClip); } catch {} // best-effort; missing meta leaves panel defaults
    // The continuation must match the source's real size or the stitch concat produces a
    // 0-byte file. applyClipSettings covers it when the clip has meta; probe the file otherwise.
    try {
      const info = await getVideoInfo(sourceClip.filename, sourceClip.subfolder || "", "output");
      if (info?.width && info?.height) {
        state.megapixels = Math.max(0.1, Math.round((info.width * info.height) / 1e4) / 100);
        const r = info.width / info.height;
        state.aspect = ASPECTS.reduce((best, a) =>
          Math.abs(a.w / a.h - r) < Math.abs(best.w / best.h - r) ? a : best).label;
      }
    } catch {}
    state.prompts = [{ text: String(prompt), firstFrame: seedFrame, enabled: true, override: false }];
    fieldSetBoth(state, "promptHeader", "", ""); fieldSetBoth(state, "promptFooter", "", "");
    state.generationMode = "firstlast";
    state.continuityMode = "none";
    // Extend always renders First/Last. A source made in Reference mode keeps its turbo files
    // in the *reference* slots, which firstlast never reads — carry them over (node v1.21.1).
    if (!state.pddFile || state.pddFile === "none") state.pddFile = state.pddFileReference || state.pddFile;
    if (!state.turboLora || state.turboLora === "none") state.turboLora = state.turboLoraReference || state.turboLora;
    if (!generationModesFor(state).find((m) => m.key === "firstlast")?.enabled) {
      showPopup("Set the First/Last UNET in ⚙ Settings → Models to use Extend.", true);
      return;
    }
    (state as any)._extendFrom = {
      clip: { filename: sourceClip.filename, subfolder: sourceClip.subfolder || "" },
      sourcePrompt: sourcePrompt || "",
    };
    persist();
    renderPills();
    renderLeft();
    refreshPlan();
    runGenerate();
  }

  const galleryOv = createGalleryOverlay(state, {
    showPopup,
    get availability() { return ctx.availability; },
    reusePrompt: applyClipSettings,
    runExtend,
    reportGalleryJob,
    clearGalleryJob,
  });
  function refreshGallery() {
    // 도구 전용 갤러리는 열릴 때(show()) 스스로 새로고침한다 — 여기서는 클립 저장 직후
    // 갤러리가 이미 열려 있으면 최신 목록을 반영하기 위한 훅.
    if (galleryOv.isOpen()) (galleryOv as any).show?.();
    if (imageGalleryOv.isOpen()) imageGalleryOv.refresh();
  }

  // H3 Image Gallery's own "↩ Reuse Setting" — Image Generator has none of the main clip's
  // accelerator/turbo stack, so this is a separate, much smaller restore than reusePrompt/
  // applyClipSettings rather than a variant of it: prompt, sub-mode, resolution, LoRAs and
  // (for Reference to Image) the reference image set. Node parity: ctx.reuseImageSettings.
  function reuseImageSettings(meta: any): boolean {
    if (!meta) return false;
    state.generationMode = "imagegen";
    const subMode = ["t2i", "ref2i", "charsheet"].includes(meta.subMode) ? meta.subMode : "t2i";
    state.imageGenMode = subMode;
    if (subMode === "charsheet") state.charSheetPrompt = String(meta.prompt || "");
    else state.imgPrompt = String(meta.prompt || "");
    if (meta.imgAspect) state.imgAspect = meta.imgAspect;
    if (meta.imgPreviewMp != null) state.imgPreviewMp = meta.imgPreviewMp;
    if (meta.imgFinalMp != null) state[subMode === "charsheet" ? "imgFinalMp" : "imgOfficialMp"] = meta.imgFinalMp;
    if (Array.isArray(meta.imgLoras)) {
      state.imgLoras = meta.imgLoras.map((l: any) => ({
        name: l.name || "none", strength: l.strength ?? 1.0, triggerWord: l.triggerWord || "", enabled: l.enabled !== false,
      }));
    }
    if (meta.refSource === "library" && meta.assetRef) {
      // a library run: reuse the same assets / project (the copied input files are kept only as a record)
      state.imgRefSource = "library"; state.imgAssetRef = normalizeAssetRef(meta.assetRef);
    } else {
      if (meta.subMode === "ref2i") state.imgRefSource = "files";
      if (Array.isArray(meta.refImages)) state.imgRefImages = meta.refImages.slice();
    }
    if (meta.refImageSize) state.imgRefImageSize = meta.refImageSize;
    if (meta.imgSteps != null) state.imgSteps = meta.imgSteps;
    if (meta.imgOfficialSteps != null) state.imgOfficialSteps = meta.imgOfficialSteps;
    if (meta.imgSampler) state.imgSampler = meta.imgSampler;
    if (meta.imgScheduler) state.imgScheduler = meta.imgScheduler;
    if (meta.imgCfg != null) state.imgCfg = meta.imgCfg;
    if (meta.imgShiftOn != null) state.imgShiftOn = !!meta.imgShiftOn;
    if (meta.imgShift != null) state.imgShift = meta.imgShift;
    if (meta.imgPromptWeight != null) state.imgPromptWeight = !!meta.imgPromptWeight;
    if (meta.imgSecondPassSteps != null) state.imgSecondPassSteps = meta.imgSecondPassSteps;
    state.imgLatentMode = meta.imgLatentMode === "fizgig" ? "fizgig" : "basic";
    if (meta.imgTurboOn != null) state.imgTurboOn = !!meta.imgTurboOn;
    if (meta.imgTurboLora) {
      const turboKey = subMode === "ref2i" ? "imgTurboLoraRef2i" : "imgTurboLoraT2i";
      (state as any)[turboKey] = meta.imgTurboLora;
    }
    if (meta.imgTurboLoraStrength != null) state.imgTurboLoraStrength = meta.imgTurboLoraStrength;
    if (meta.seed != null) { state.seed = meta.seed; state.seedMode = "fixed"; seedInput.value = String(meta.seed); }
    persist();
    renderPills(); renderLeft(); renderPrompts();
    return true;
  }

  const imageGalleryOv = createImageGalleryOverlay(state, {
    showPopup,
    get availability() { return ctx.availability; },
    reuseImageSettings,
  });

  // Reuse coming from the standalone gallery page (gallery.html) — run it through the tool's
  // own applyClipSettings so the field reshaping is identical to an in-app Reuse.
  const _galleryReuse = takeReuse("minimax_h3");
  if (_galleryReuse) applyClipSettings(_galleryReuse);

  mainRow.append(leftOuter, rightPanel);
  attachLeftResize(leftOuter, { minViewport: 1024, gap: 16 });

  // Asset tab: the reference asset library, filling the space the generation screen uses.
  const assetBrowser = mountAssetBrowser({ height: "100%", mods: { getState: () => state, onUse: (m: any) => {
    // "Use in RefMod": the mod goes into the first empty slot (or a new one), and the layer is switched on
    const rm = (state.refMod = normalizeRefMod(state.refMod));
    if (!rm.slots.some((s: any) => s.name === m.name)) {
      const free = rm.slots.find((s: any) => !s.name);
      if (free) free.name = m.name; else if (rm.slots.length < REFMOD_MAX_SLOTS) rm.slots.push({ name: m.name, strength: 1, copies: 1 });
    }
    rm.on = true; persist(); renderLeft();
  } } });
  const assetRow = el("div", { class: "p-4 flex-1 min-h-0", style: { display: "none" } }, [assetBrowser.el]);
  function setAssetView(on: boolean) {
    assetView = on;
    mainRow.style.display = on ? "none" : "";
    assetRow.style.display = on ? "block" : "none";
    if (on) assetBrowser.reload(); else assetBrowser.stop();
    assetViewChanged();
  }
  registerAssetScreen("minimax_h3", { isOpen: () => assetView, set: (on) => { setAssetView(on); renderPills(); } });
  ctx.refreshModes = () => { renderPills(); renderLeft(); renderPrompts(); };

  const promptEditOv = createPromptEditOverlay(
    state,
    { persist, showPopup, currentPlan, get missingAssets() { return missingAssets; }, checkMissingAssets: refreshMissingAssets, setPromptBusy,
      // Prompt Edit's Brief / Vision line opens the LLM pickers in a popup.
      openLlmQuickSettings: (onChange) => settingsOv.openLlmQuick(onChange),
      refreshModes: () => ctx.refreshModes?.() },
    // Loading a prompt set (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §7) can change generationMode,
    // which the left panel's mode buttons and Images accordion need to see, not just the plan line.
    () => { refreshPlan(); renderLeft(); }
  );
  // Templates read only the mode; T2I and Ref2I each keep their own tag presets.
  imgTemplateOv = createTemplateOverlay("minimax_h3", () => (state.imageGenMode === "ref2i" ? "ref2i" : "t2i"), (txt) => {
    fieldSetBoth(state, "imgPrompt", txt, "");   // new English text: the Korean view is written when the KO / EN button is used
    imgInlineBil?.refresh();
    persist();
  });
  // Image Generator's "🔍 Prompt Edit" (T2I / R2I) — its own MiniMax H3 Image editor (imagePromptEdit.ts, node v1.61.0):
  // the shared image popup's items plus a T2I / R2I switch with the fixed H3 Image Model Format and the R2I references
  // (files or Asset Library, @tokens). Character Sheet keeps its own system-prompt flow and never opens it.
  // Camera Control: T2I / R2I only (Character Sheet and the video modes never see it)
  cameraCtl = createCameraControl(state, {
    persist,
    visible: () => state.generationMode === "imagegen" && state.imageGenMode !== "charsheet",
    getKey: () => state.imageGenMode === "ref2i" ? "h3img_ref2i" : "h3img_t2i",
    getPrompt: () => state.imgPrompt || "",
    getReference: () => state.imageGenMode === "ref2i" && imageRefCount(state) !== 0,
    getImageURL: () => {
      if (state.imgRefSource === "library") {
        const id = imageLibraryRef(state)?.ids?.[0];
        return id != null ? reflib.fileUrl({ id }) : "";
      }
      const file = (state.imgRefImages || []).find(Boolean);
      return file ? viewUrl(file) : "";   // no time stamp: the panel reloads the picture whenever the address changes
    },
  });
  // Film Grain switch (same as the image tools); Image Generator T2I / R2I only — its options show only while it is on
  const grainCtl = createGrainControl(state, { persist, visible: () => state.generationMode === "imagegen" && state.imageGenMode !== "charsheet" });
  // CodecOPSD (Reference video only): drops repeated reference tokens, so every step is shorter. Its settings show while it is on.
  const codecCtl = (() => {
    const opts = el("div", { style: { display: "none", flexDirection: "column", gap: "4px", padding: "6px", background: C.bg2, border: `1px solid ${C.border}`, borderRadius: "6px" } });
    const set = (patch: Record<string, any>) => { state.codecOpsd = { ...codecOf(state), ...patch }; persist(); refresh(); };
    const btn = iconSwitch("codec", "CodecOPSD", () => set({ on: !codecOf(state).on }));
    let drawn = "";
    function refresh() {
      const known = ctx.availability && Object.keys(ctx.availability).length;
      const show = state.generationMode === "reference";
      btn.el.style.display = state.generationMode === "imagegen" ? "none" : "flex";   // images never use it
      const why = (isCloud() || rhOn("minimax_h3")) ? RH_NO : known && !codecAvailable(ctx.availability) ? `설치 필요: ${CODEC_NODES.filter((n) => !ctx.availability?.[n]).join(", ")}` : codecBlocked(state);
      const c = codecOf(state), on = c.on && !why;
      btn.set({ on, usable: !why, show, title: why ? `CodecOPSD: ${why}`
        : `CodecOPSD: ${on ? "ON" : "OFF"}. Skips repeated reference data: 10–15% faster with 3 reference images. Best with the pika 5+1 setup; hand motion and small details can change. Non-commercial license.` });
      opts.style.display = on && show ? "flex" : "none";
      const all = ["none", ...((ctx.availableModels?.loras) || []).filter((x: string) => /codecopsd/i.test(x) && !/image/i.test(x.split(/[\\/]/).pop() || ""))];
      if (c.lora && !all.includes(c.lora)) all.push(c.lora);
      const sig = JSON.stringify([all, c.lora, c.strength]);
      if (!on || sig === drawn) return;
      drawn = sig;
      opts.replaceChildren();
      opts.append(row([
        col([label("CodecOPSD LoRA"), loraSelect(all, c.lora || "none", (v) => { state.codecLora = v === "none" ? "" : v; rememberImgConfig({ codec_lora: state.codecLora }); set({ lora: state.codecLora }); }).el]),
        el("div", { style: { flex: "0 0 62px" } }, [label("Strength"), numberField(c.strength, (v) => { state.codecOpsd = { ...codecOf(state), strength: v }; persist(); }, 0.05)]),
      ]));
      if (!c.lora) opts.append(el("div", { text: "⚠ Not used yet: pick the CodecOPSD LoRA (codecopsd_minimax_h3_ref2va).", style: { fontSize: "10px", color: C.warn } }));
    }
    return { el: btn.el, opts, refresh };
  })();
  // Turbo: off = None in the Turbo panel, on = the turbo that was picked there last
  const turboCtl = (() => {
    const NAME: Record<string, string> = { pdd: "Turbo LoRA (Basic)", anyflow2: "AnyFlow2" };
    const btn = iconSwitch("turbo", "Turbo", () => {
      const v = NAME[state.turboMode] ? "none" : state.turboLast;
      state.turboMode = v; rememberImgConfig({ turbo_mode: v }); persist(); renderLeft(); refresh();
    });
    function refresh() {
      const on = !!NAME[state.turboMode];
      if (on) state.turboLast = state.turboMode;
      const last = NAME[state.turboLast];
      btn.set({ on, usable: on || !!last, show: ["t2v", "firstlast", "reference"].includes(state.generationMode),
        title: on || last ? `Turbo: ${on ? "ON" : "OFF"} (${last || NAME[state.turboMode]}). Settings are in the Turbo panel.` : "Turbo: pick one in the Turbo panel first." });
    }
    return { el: btn.el, refresh };
  })();
  const strip = switchStrip(grainCtl, cameraCtl, turboCtl, codecCtl);   // greyed out in the modes they do not work in
  const syncStrip = () => { strip.style.display = state.generationMode === "postprocess" ? "none" : "flex";   // Postprocess has no seed row, so no switches (node: ppPreviewWrap)
    grainCtl.refresh(); codecCtl.refresh(); turboCtl.refresh(); };
  syncStrip(); viewInterval(syncStrip, 400);
  seedGenWrap.prepend(strip);
  const imgPromptEditOv = createImagePromptEdit({
    state, persist, showPopup,
    camera: () => cameraCtl,
    openSettings: () => settingsOv.openImageLlmSettings(),
    getMainBil: () => imgInlineBil,
    onModeChange: () => { renderLeft(); renderPrompts(); restoreModeResult(); },
    onRefsChange: () => renderLeft(),
    protect: () => h3ProtectWords(state),
  });
  wrap.appendChild(imgPromptEditOv.el);
  editBtn.addEventListener("click", () => {
    if (state.generationMode === "ltxupscale") { openLtxPromptEdit(); return; }
    if (state.generationMode === "facerefine") { openFrPromptEdit(); return; }
    if (state.generationMode === "imagegen" && state.imageGenMode !== "charsheet") { imgPromptEditOv.show(); return; }
    promptEditOv.show();
  });
  // Whichever clip's textarea was last focused, so Refine/Prompt Write from the main screen
  // act on the clip the user was actually just looking at — same tracking the tag-insert
  // buttons above use.
  const lastFocusedClipIndex = () => {
    const idx = Number(lastFocusedPromptTA?.dataset.clipIndex);
    return Number.isFinite(idx) ? idx : null;
  };
  refineBtn.addEventListener("click", () => {
    if (state.generationMode === "imagegen" && state.imageGenMode !== "charsheet") {   // Image Generator: its own prompt box
      void imgPromptEditOv.refine((on) => { refineBtn.disabled = on; setPromptBusy(on, "🔧 Refining the prompt…"); });
      return;
    }
    promptEditOv.openRefine(lastFocusedClipIndex());
  });
  writeBtn.addEventListener("click", () => promptEditOv.openWrite(lastFocusedClipIndex()));

  const commonPromptOv = createCommonPromptOverlay(state, { persist, showPopup }, () => {
    refreshPlan();
    promptEditOv.syncCommon();
  });
  commonBtn.addEventListener("click", () => commonPromptOv.show());

  wrap.dataset.tjNode = "minimax_h3";
  wrap.style.position = "relative"; // the settings window covers this screen, not the menu rows above it
  wrap.append(depBannerEl, subBar, mainRow, assetRow, pop, promptEditOv.el, imgTemplateOv.el, commonPromptOv.el, galleryOv.el, imageGalleryOv.el, settingsOv.el, helpOv);
  container.appendChild(wrap);
  document.body.appendChild(galleryOv.playerEl); // 풀스크린 플레이어는 다른 모든 것 위에 떠야 하므로 body 직속

  renderPills();
  renderLeft();
  applyMobileCollapsibleLayout(mainRow, leftOuter, leftPanel, rightPanel);

  // 백그라운드로 모델/가용성/갤러리 초기 로드 — 도착하는 대로 관련 UI를 다시 그린다.
  const loadModels = () => getModels()
    .then((d) => { ctx.availableModels = d; renderLeft(); })
    .catch(() => {});
  let offlineShown = false;
  const loadAvailability = async () => {
    const av = await getNodeAvailability();
    if (av.offline && offlineShown) return; // still down: a dismissed strip stays away
    const back = offlineShown && !av.offline;
    offlineShown = !!av.offline;
    ctx.availability = av.available || {};
    ctx.availabilityInfo = av;
    renderPills();
    renderLeft();
    refreshDepBanner();
    // connected again: everything that could not be read the first time
    if (back) { loadModels(); loadAudioFiles(); loadUserPresets(); refreshGallery(); }
  };
  loadModels();
  loadAvailability().catch(() => {});
  retryWhileOffline(() => offlineShown, loadAvailability);
  loadAudioFiles();
  loadUserPresets();
  refreshGallery();
  startQueuePolling();

  // 탭이 사용자 모르게 디스카드/리로드됐다가 다시 그려진 경우 — 죽기 전에 남겨둔 진행
  // 상황이 있으면(24시간 이내) 새 큐를 보내는 대신 그 자리에 재부착해서 이어간다.
  // A Postprocess run that was in flight: wait until the page state is back, then reattach and finish it (meta included).
  setTimeout(resumePostprocess, 1500);
  const pending = loadRunProgress();
  if (pending) {
    setStatus(`Reconnecting to previous run… (clip ${pending.pos + 1}/${pending.totClip})`);
    runGenerate(pending);
  } else if (state._ltxRelay) {
    setStatus(`Reconnecting to previous LTX Upscale run… (segment ${state._ltxRelay.parts.length + 1}/${state._ltxRelay.passes.length})`);
    runLtxUpscale(true);
  }
}
