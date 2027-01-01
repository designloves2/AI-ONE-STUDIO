// core.ts — MiniMax H3 ONE STUDIO 상수/상태/헬퍼.
// 원본 근거: ComfyUI-TJ_NODE_STUDIO_ONE/web/minimax/core_minimax.js (거의 그대로 이식,
// 정사각형 위젯 전용 레이아웃 상수(NODE_W/PREVIEW_SIZE/LEFT_W)는 웹 레이아웃에서 쓰지 않으므로 제외)

export const LS_KEY = "minimax_h3_one_state_v1";
export const API = "/minimax_h3_one";
export const SUBFOLDER = "one_minimax_h3";
export const FPS = 24;

import { isCloud } from "../../shared/cloudMode";
import { bilingualSlots } from "../../shared/bilingual";
import { normalizeRefMod } from "./refmod";
/** The Korean view / newest mark / view that go with a bilingual field (shared/bilingual.ts). */
type BilKeys<K extends string> = { [P in `${K}Ko` | `${K}Newest` | `${K}View`]?: any };
// Every preview run that opts out of the real output/ gallery (Postprocess's Preview button,
// and any later mode's) lands in one shared scratch folder under ComfyUI's own temp/ — Settings
// → Output reports its size (getTempSize) and can clear it (clearTempFiles), scoped to just this
// one subfolder, nothing else in temp/.
export const TEMP_PREVIEW_SUBFOLDER = "one_minimax_h3_preview";

export interface PromptEntry extends BilKeys<"text" | "header" | "footer"> {
  text: string;
  // Always-on, ungated per-clip first-frame override — independent of `override` below. Forces
  // this one clip into First/Last mode (even during a Reference-mode run) regardless of the
  // override checkbox; used e.g. to resume a stopped Last-Frame-Chain run from a saved frame.
  firstFrame: string;
  enabled: boolean;
  // Per-clip override (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §1/§2) — all-or-nothing: when
  // `override` is on, this clip renders with its own refImages/refVideos/refAudios/lastFrame
  // and header/footer instead of the common state.* set. This is the actual render-time
  // reference set (same one the left panel's Images accordion edits) — Enhance's vision step
  // reads the same resolved list (via clipAssets()) rather than a separate copy, so there is
  // only ever one active image set per clip, seen by both sides. briefImageMode (how many of
  // those images vision actually reads — 2 for First/Last-style briefs, 8 for Reference-style)
  // is a vision-only cap, not a render input, so it stays common-only and outside this override.
  override?: boolean;
  refImages?: string[];
  refImagesMp?: number[];
  refVideos?: MinimaxState["refVideos"];
  refAudios?: MinimaxState["refAudios"];
  lastFrame?: string;
  // The clip's own library assets / project (override on only) — see clipAssets()
  assetRef?: AssetRef | null;
  refSource?: "files" | "library";
  header?: string;
  footer?: string;
  // This clip's own length (Prompt Edit "clip time override") - see clipFramesFor()
  timeOverride?: boolean;
  timeSec?: number;
}

/** Reference-library choice: Reference mode uses `project` OR `ids`, First/Last mode uses `first` / `last`. */
export interface AssetRef {
  project: number | null;
  ids: number[];
  first: number | null;
  last: number | null;
}

export interface LoraEntry {
  name: string;
  strength: number;
  triggerWord: string;
  enabled: boolean;
}

// LTX Upscale mode's LoRAs are their own list (they patch the LTX 2.5 unet, a different
// model from H3) — no trigger word, node parity.
export interface LtxLoraEntry {
  name: string;
  strength: number;
  enabled: boolean;
}

export interface MinimaxState extends BilKeys<"promptHeader" | "promptFooter" | "imgPrompt" | "charSheetPrompt" | "ltxPrompt" | "frPrompt"> {
  unetFirstLast: string;
  unetReference: string;
  clipName: string;
  vaeVideo: string;
  videoDecoder: string;   // "" = CrispVAE if installed, "official" = the Video VAE, or a CrispVAE file
  vaeAudio: string;
  turboLora: string;
  turboLoraReference: string;
  turboLoraStrength: number;
  turboLoraLowVram: boolean;
  // PDD Acc (alibaba-pai) — SPEC_MINIMAX_H3_PDD_AND_TELEMETRY.md. Per-mode file slots (the
  // release is split into Ref2VA/FL2VA, and pairing a file with the wrong UNET is a silent
  // quality failure, not an error), plus the two blend strengths its apply node takes. nfe is
  // a string (the saved key from when this was a dedicated mode); read as an ordinary step count.
  pddFile: string;
  pddFileReference: string;
  pddNfe: string;
  pddLoraStrength: number;
  // NVIDIA AnyFlow2: two .pt LoRAs (Text / First-Last and Reference), strength, step count (4)
  anyflowFile: string;
  anyflowFileReference: string;
  anyflowStrength: number;
  anyflowSteps: number;
  upscaleModel: string;
  targetLength: string;
  refineIncludeImages: boolean;
  galleryPageSize: number; // rows per "Load more" in the H3 galleries and the video picker
  audioLock: boolean;
  lockAudioFile: string;
  audioLockMode: string;
  audioLockStrength: number;
  audioLockFit: string;
  audioLockTrimStart: number;
  audioLockTrimEnd: number;
  loras: LoraEntry[];
  generationMode: string;

  // ── LTX 2.5 Upscale mode (generationMode "ltxupscale") ────────────────────────────────
  // A standalone 2x latent-upscale + light refine pass over a finished/uploaded clip — does
  // not touch the H3 conditioning/sampler chain (see buildLtxUpscaleGraph).
  ltxSource: string;        // source video filename (gallery pick or upload)
  ltxSourceKind: string;    // "gallery" | "upload"
  ltxSourceMeta: { w: number; h: number; fps: number; frames: number; duration: number } | null;
  ltxPrompt: string;
  ltxNegPrompt: string;
  ltxSteps: number;
  ltxDenoise: number;
  ltxSampler: string;
  ltxScheduler: string;
  // Splitting a long/large clip into fixed-length pieces upscales each on its own queue
  // turn (VRAM freed between turns) then ffmpeg-concats. "seconds" derives the piece count
  // from a target length; "count" takes the piece count directly. 1 piece / 0 seconds =
  // whole clip, one pass.
  ltxSegmentMode: string;    // "seconds" | "count"
  ltxSegmentSeconds: number;
  ltxSegmentCount: number;
  // Reload-survival: set while a segmented run is in flight, cleared on finish/error/stop.
  // Not typed strictly — see runLtxUpscale's resume path.
  _ltxRelay?: { rs: MinimaxState; passes: any[]; parts: any[]; segSec: number; curPromptId: string | null } | null;
  ltxLoras: LtxLoraEntry[];  // own list — never the H3 `loras` (different model)
  // configured once in ⚙ Settings → LTX 2.5 Upscale (round-trip through the config route)
  ltxUnet: string;           // .gguf → UnetLoaderGGUF; .safetensors → UNETLoader
  ltxLatentUpscaler: string; // models/latent_upscale_models/
  ltxClip: string;           // .gguf → TJ_LTX25ClipLoaderGGUF; else core CLIPLoader(type ltxv)
  ltxVaeVideo: string;
  ltxVaeAudio: string;
  ltxTinyVae: string;        // preview TAE — falls back to the H3 preview tiny_vae if unset
  // LTX Upscale's own live-preview switch + values (Settings → Preview → "LTX 2.5 Upscale"),
  // separate from the H3 preview above — it runs its own model, at its own resolution.
  ltxPreviewEnabled: boolean;
  ltxPreviewFrames: number;
  ltxPreviewFps: number;
  ltxPreviewMaxRes: number;
  ltxPreviewQuality: number;
  // The ✨ vision LLM for LTX Upscale — its own backend + model, never inherits an H3 value
  // (⚙ Settings → LLM Setting → "LTX Upscale ✨", a 3rd role next to H3 Brief/Vision).
  ltxVisionBackend: string;  // "native" | "openrouter" | "llamagguf"
  ltxVisionClip: string;     // native: the vision CLIP (text_encoders)
  ltxVisionOrModel: string;  // openrouter: model id
  // LTX Upscale has no paired "brief" row — standalone vision role, own GGUF model + mmproj.
  ltxLlamaModel: string;
  ltxLlamaMmproj: string;
  ltxLlmPrompt: string;      // ✨ "Write from source frame" instruction (vision)
  ltxConvertPrompt: string;  // "H3 → LTX 2.5" instruction (text-only, rewrites an H3 brief)

  // ── H3 Face Refine mode (generationMode "facerefine") ─────────────────────────────────
  // Also a post-process pass over a finished/uploaded clip — see
  // SPEC_MINIMAX_H3_FACE_REFINE.md. Runs H3's own unet/clip/vae (Settings → H3 Model, same
  // as Reference mode) unless frUseCustomModel is on.
  frSource: string;          // source video filename (gallery pick or upload)
  frSourceKind: string;      // "gallery" | "upload"
  frSourceMeta: { w: number; h: number; fps: number; frames: number; duration: number } | null;
  frPrompt: string;          // conditioning prompt (MiniMaxH3ReferenceToVideo)
  // H3FaceTrackCrop / H3FaceSelect params
  frSelect: string;          // 9 ranking modes, or "manual"
  frSelectIndex: number;
  frStart: number;   // range to refine, seconds
  frLength: number;  // 0 = to the end
  frClick: { x: number; y: number; frame: number } | null; // face clicked in the video (no local backend)
  frConfidence: number;      // face detector score floor
  frConfirmedPick: string;   // "0,1,1" — one face index per shot, from Pick Faces
  // Multi-person chain (§12): an ORDERED list of face indices to refine one at a time, each
  // pass over the previous pass's own output. Empty/1-length = the normal single-subject
  // path (frConfirmedPick as-is).
  frChainPicks: number[];
  frCutDetection: boolean;   // maps to "auto (pyscenedetect)" | "none"
  frCutThreshold: number;
  frIdentityTrack: boolean;
  frIdentityThreshold: number;
  frIdentityModel: string;   // insightface | clip_vision | ccip
  // H3FaceTrackCrop crop/canvas params
  frCropFactor: number;
  frCanvasMode: string;      // manual | auto_no_downscale | auto_capped_768
  frCanvasWidth: number;
  frCanvasHeight: number;
  frSmoothWindow: number;
  // H3PerFrameDenoise params
  frDenoise: number;
  frDefaults: number;
  frSteps: number;
  frSampler: string;
  frScheduler: string;
  // H3FaceStitchPlus params
  frPasteRegion: string;     // face_only | face_ellipse | full_crop
  frBlend: number;
  frUndetected: string;      // fade_out | skip | composite_anyway
  // configured once in ⚙ Settings → FaceRefine Model
  faceDetector: string;              // required — models/ultralytics/bbox/*.pt
  faceFallbackDetector: string;      // optional — models/ultralytics/segm/*.pt
  faceSamModel: string;              // optional — Impact Pack SAMLoader
  faceIdentityClipVision: string;    // optional — identity_model=clip_vision
  // Face Refine's OWN model set — off by default (shares H3's Reference unet/clip/vae).
  frUseCustomModel: boolean;
  frUnet: string;            // .gguf → UnetLoaderGGUF; else UNETLoader
  frClip: string;            // .gguf → CLIPLoaderGGUF; else CLIPLoader (both type=minimax)
  // Face Refine's OWN LoRA list — never state.loras.
  frLoras: LtxLoraEntry[];
  // Face Refine's OWN turbo switch — independent of the main render's turboMode (§18).
  // Face Refine's own Turbo — the same choices as the main Turbo section, kept apart so it never changes the main render's.
  frTurboMode: string;       // "none" | "pdd" | "larryvrh" | "lightx2v"
  frPddFile: string;
  frPddNfe: string;
  frPddLoraStrength: number;
  frTurboLora: string;
  frTurboLoraStrength: number;
  frTurboSteps: number;
  frTurboLoraLowVram: boolean;
  frSlaTurboLora: string;
  frSlaTurboStrength: number;
  frSlaTurboSteps: number;
  // SLA Turbo (lightx2v): its own LoRA slot — an ordinary LoRA distilled against the SLA kernel.
  slaTurboLora: string;
  slaTurboStrength: number;

  accelMode: string;
  upscaleMode: string;
  // RTX Deblur (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §15) — a pre-pass before upscale, not one
  // of its options: each has its own "none", so "Deblur only, no upscale" is a real, valid
  // combination. Same-resolution by definition — never derived from a scale factor.
  // "none" | "LOW" | "MEDIUM" | "HIGH" | "ULTRA"
  deblurStrength: string;
  // SPEC_MINIMAX_H3_INLINE_POSTPROCESS_META.md §6 — when a deblur/upscale runs inline, also
  // write the pre-process decode as a separate `_raw` clip.
  saveUnprocessed: boolean;
  continuityMode: string;
  oneTakeLockAudio: boolean;
  oneTakeAutoStitch: boolean;
  oneTakeLlm: boolean;   // Prompt Write / Refine follow the ONE_TAKE guide while Continuity is One-Take
  oneTakeAudioOverride: boolean;
  aspect: string;
  megapixels: number;
  hiresFinish: boolean;
  hiresUpscaler: "h3" | "tiled"; // 7+1 stage 2: h3 = H3 Latent Up Scaler, tiled = H3 Latent Upscale Tiled (TJ)
  hiresTiledStartMp: number; // each 7+1 upscaler remembers its own Start / Final MP
  hiresTiledFinalMp: number;
  autoPrompt: boolean; // write every clip's prompt with the LLM right before Generate
  hiresLastFixed: boolean; // last step on the fixed model (hiresLastModel) instead of the generation model
  hiresLastModel: string;
  hiresNoOpt: boolean; // last step runs without H3 Memory Optimization (Sol-Attn stays on)
  hiresStartMp: number;
  hiresFinalMp: number;
  hiresChunkRows: number;
  hiresUpscaleDim: string;  // Split Sigma H3 Latent Upscaler model family: "3d" (default) | "2d"
  hiresHighSteps: number;   // Split Sigma: HIGH steps; LOW = total - HIGH (total = Turbo step)
  hiresTotalOverride?: number;   // Postprocess: the clip's own Turbo step
  hiresSplitStep: number; // Split Sigma: how many of the 8 turbo steps run small before the latent upscale (H3 Latent Upscaler only; 7 is recommended)
  clipFrames: number;
  clipLengthCustom: boolean;
  clipLengthCustomSec: number;
  totalSeconds: number;
  trimLastClip: boolean;
  avgMinutesPerClip: number;
  unloadBetweenClips: boolean;
  prompts: PromptEntry[];
  promptHeader: string;
  promptFooter: string;
  promptSuffix: string;
  firstFrameImage: string | null;
  lastFrameImage: string | null;
  firstFrameMp: number;
  lastFrameMp: number;
  refImages: string[];
  refImagesMp: number[];
  refImageSize: string;
  // Library assets / project the whole node uses (Asset tab). When set for the current mode they
  // replace the file slots; empty = the file slots work as before.
  assetRef: AssetRef | null;
  /** RefMod layer of Reference mode (ComfyUI-MiniMaxH3Mod): saved reference latents added on top of the conditioning. */
  refMod: { on: boolean; retention: number; slots: { name: string; strength: number; copies: number }[] };
  refSource: "files" | "library";
  refVideos: { file: string; start: number; end: number; withAudio?: boolean; mp?: number; srcW?: number; srcH?: number }[];
  refAudios: { file: string; start: number; end: number }[];
  refTypes: { images?: boolean; videos?: boolean; audios?: boolean };
  steps: number;
  turboSteps: number;
  slaTurboSteps: number; // lightx2v's own step count — separate from turboSteps (larryvrh) and steps (no turbo)
  sampler: string;
  scheduler: string;
  denoise: number;
  seed: number;
  seedMode: string;
  seedPerClip: boolean;
  useCache: boolean;
  useFirstBlockCache: boolean;
  saveSubfolder: string;
  filenamePrefix: string;
  stitchAtEnd: boolean;
  targetLengthSeconds?: string;
  // Renamed from ollamaImageMode (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §6 removed the Ollama
  // backend but this field lived on — it's the Image → Brief cap: "First/Last" 2 vs
  // "Reference" 8, how many of a clip's resolved refImages the vision step actually reads).
  // Node side (comfyui-tj-node-studio-one) made the same rename; migrated from the old key in
  // defaultState(). There is no separate ollamaImages array — Enhance reads
  // clipAssets().refImages directly (§1's "one active set, seen by both rendering and vision"
  // design), so a dedicated vision-only copy would just be a second place for the same
  // picture to go stale in.
  briefImageMode: string;
  visionSource: string; // was "ollama" | "native" — Ollama removed, always native now; field kept for saved-state compat
  nativeVisionClip: string;
  nativeBriefClip: string;
  // Image→Brief: brief (writes the prompt) and vision (reads images) pick backend + model
  // independently — "native" (ComfyUI CLIP) | "openrouter", any combination.
  h3BriefBackend: string;   // "native" | "openrouter" | "llamagguf" | "custom"
  h3VisionBackend: string;
  // "Connect Custom" endpoints (Brief / Vision each): the URL, model id and context are
  // kept; the API key is deliberately not part of state — it lives in the server's memory.
  h3CustomBriefBase: string;
  h3CustomBriefModel: string;
  h3CustomBriefCtx: number;
  h3CustomVisionBase: string;
  h3CustomVisionModel: string;
  h3CustomVisionCtx: number;
  ltxCustomBase: string;   // LTX Upscale's own Connect Custom endpoint
  ltxCustomModel: string;
  ltxCustomCtx: number;
  h3OrModelBrief: string;   // OpenRouter brief model (writes the prompt — text only)
  h3OrModelVision: string;  // OpenRouter vision model (reads the reference images — multimodal)
  // Llama GGUF (local llama.cpp, via TJ_NODE's prompt_enhancer.py/image_to_prompt.py — the
  // same backend the image tools' shared Enhance/Image→Prompt panel already uses). Vision
  // picks its own GGUF model independently of Brief, plus its own mmproj.
  h3LlamaVisionModel: string;
  h3LlamaVisionMmproj: string;
  h3LlamaBriefModel: string;
  h3LlamaNCtx: number;
  h3LlamaImageMode: "each" | "batch";   // local GGUF: one request per reference image, or all in one
  h3LlamaMaxTokens: number;

  // SolAttn (SolAttnPatch)
  solTau: number;
  solMinTokens: number;
  solStart: number;
  solEnd: number;
  // Spectrum (SpectrumApplyMiniMaxH3)
  specBlendWeight: number;
  specDegree: number;
  specRidgeLambda: number;
  specWindowSize: number;
  specFlexWindow: number;
  specWarmupSteps: number;
  specTailSteps: number;
  specMaxHistory: number;
  specHistoryStore: string;

  // RTX VSR upscale
  rtxScale: number;
  rtxQuality: string;
  // RTX VSR size input mode — "scale" | "short" | "long" | "wh" (see computeRtxTarget)
  rtxSizeMode: string;
  rtxShort: number;
  rtxLong: number;
  rtxW: number;
  rtxH: number;
  rtxCropAnchor: string;

  // FlashVSR VSR upscale — only these 8 fields are exposed; everything else
  // FlashVSRInitPipe/FlashVSRNodeAdv takes is fixed at the shipped API workflow's own values.
  flashvsrModel: string;
  flashvsrMode: string;
  flashvsrScale: number;
  flashvsrColorFix: boolean;
  flashvsrTileSize: number;
  flashvsrTileOverlap: number;
  flashvsrSeed: number;
  flashvsrSeedMode: string;
  // ReCaVSR / RelayVSR (node SPEC_RELAY_VSR_UPSCALERS.md)
  recavsrScale: number; recavsrColorFix: string; recavsrSeed: number; recavsrDecoder: string; recavsrKernels: string;
  recavsrKvOffload: boolean; recavsrEncoder: string;
  recavsrTransformer: string; recavsrVae: string; relayvsrUnet: string; relayvsrVae: string;
  taoUnet: string; taoLora: string; taoUpsampler: string; taoScale: number; taoSteps: number; taoSeed: number;
  taoShortEdge: number; taoUseRefs: boolean; taoMaxMp: number;
  turboLast: string; codecOpsd: { on: boolean; lora: string; strength: number } | null; codecLora: string;
  relayvsrSeed: number;   // fixed by default, editable (same idea as recavsrSeed)
  // official MiniMax H3 Image nodes (T2I / R2I): own steps + optional image-only models (empty = fall back to the video models)
  imgOfficialSteps: number; imgSampler: string; imgScheduler: string; imgCfg: number; imgShiftOn: boolean; imgShift: number; imgPromptWeight: boolean; imgWarnNoRef: boolean; imgAutoEnhance: boolean; cameraOn: boolean; camera: any; cameraApplied: Record<string, any>; imgUnetT2i: string; imgUnetRef2i: string; imgClip: string; imgVae: string;

  // Sigma shift (MiniMaxH3SigmaShift)
  shiftVideo: number;
  shiftAudio: number;

  // Model patches
  useSageAttn: boolean;
  sageAttnMode: string;
  useMemEffSage: boolean;
  useCkAttention: boolean;
  ckAttentionBackend: string;
  useTorchPatch: boolean;
  fp16Accum: boolean;

  // H3 SLA Attention (block-sparse, last before the sampler)
  useSlaAttention: boolean;
  slaSparsity: number;
  slaBlockSize: string;
  slaMinSeqLen: number;
  slaDenseLastSteps: number;
  slaProtectAudio: boolean;
  slaRunEnabled: boolean;

  // H3 FirstBlockCache (step reuse) — three calibrated presets + a manual Custom mode.
  // Manual fields (fbcThreshold/fbcStartPercent/fbcEndPercent/fbcMaxConsecutiveHits/
  // fbcTemporalGuard) only take effect when fbcMode is "Custom — manual values".
  fbcMode: string;
  fbcThreshold: number;
  fbcStartPercent: number;
  fbcEndPercent: number;
  fbcMaxConsecutiveHits: number;
  fbcTemporalGuard: boolean;

  // ── Pipeline axes (v1.17.0 port, SPEC_MINIMAX_H3_PIPELINE_AXES.md) ──────────────────────
  // One control per patch layer, replacing the old single accelMode + scattered booleans.
  // These are now the source of truth for buildModelChain(); the legacy fields above
  // (accelMode, useSageAttn, useCkAttention, useSlaAttention, useMemEffSage, useCache,
  // useFirstBlockCache) are read only by migratePipelineState() to seed these once.
  turboMode: string; // "none" | "pdd" | "anyflow2" (larryvrh / lightx2v were removed from the menu; a saved one opens as "none". pdd since ComfyUI v0.35.0 (#15908) is core-native — the ComfyUI-converted Acc file loads as a plain model-only LoRA and FinalLayer picks the per-interval head off the sampler's own schedule; still forces sampler=euler + SigmaShift 12/3, see SPEC_MINIMAX_H3_PDD_AND_TELEMETRY.md)
  attnBackend: string; // "none" | "sage" | "ck" | "solattn_kijai" | "sla" — L6/L7, single-select
  attnForward: string; // "none" | "memeff_sage" | "solattn_saganaki" — L5, blocked whenever attnBackend replaces attn.forward itself (ck/solattn_kijai/sla)
  blockCache: string; // "none" | "fbcache" — L3, blocked entirely under either Turbo mode (the "h3cache" MiniMaxH3Cache pack was retired — it global-patched a pre-#15908 forward)
  // H3-Optimizations (Zironic) — backend-preserving VRAM / sparse axis. "none" | "memory" | "memory_sparse"
  h3Optimizer: string;
  h3MemChunkRows: number;
  h3MemPrecision: string;      // Auto | BF16 | Preserve native | Force quant
  h3MemQkvStreaming: string;   // Auto | Off | Forced
  h3MemLowVram: boolean;
  h3SparseBudget: number;
  h3SparseDenserEdges: boolean;
  h3SparseLayerBudgets: string;
  useSpectrum: boolean; // L1, independent of attnBackend/blockCache — orthogonal axis
  useFusedModulation: boolean; // L4, safe with every other axis
  pipelineMigrated: boolean;
  // MiniMaxH3ScheduledSolAttentionPatch (Saganaki22/ComfyUI-sol-attn) — strict superset of
  // that pack's MemoryEfficient variant; set tau_start==tau_end for the old fixed-tau behavior.
  solSchedTauStart: number;
  solSchedTauEnd: number;
  solSchedCurve: string; // "linear" | "cosine" | "sqrt" | "smoothstep"
  solSchedMinTokens: number;
  solSchedStrict: boolean;
  solSchedDensePercent: number;
  solSchedThreshType: string; // "diag" | "exact"
  solSchedInt8Qk: boolean;
  solSchedInt8Pv: boolean;
  solSchedSinkConditioning: string; // "exact_kv" | "exact_kv_and_rows" | "off"
  solSchedDenseBlocks: string;

  // Live preview (ModelPreviewOverrideKJ)
  previewEnabled: boolean;
  previewFrames: number;
  previewFps: number;
  previewMaxRes: number;
  previewQuality: number;
  // "none"(기본, Latent2RGB로 폴백) 또는 models/vae_approx의 파일명 — 지정하면 진짜 VAE로
  // 디코드한 실시간 프리뷰가 나온다(Latent2RGB보다 정확하지만 스텝마다 약간 더 느림).
  previewTinyVae: string;
  // Prompt Edit's LOCAL ENHANCE block collapsed state (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md
  // §10) — collapsing it hands its whole height to the clip editor above.
  enhCollapsed: boolean;

  // ── Image Generator mode (generationMode "imagegen") ──────────────────────────────────
  // Not a separate image model — the same H3 video pipeline (MiniMaxH3ImageToVideo /
  // MiniMaxH3ReferenceToVideo) run at a short fixed length and read back as a still frame.
  // Node parity: node's IMAGE_GEN_MODES (core_minimax.js) — t2i / ref2i / charsheet, picked
  // from a second pill row inside the Image Generator panel (not 3 separate top-level
  // GENERATION_MODES entries, since all 3 share one settings-panel shape).
  imageGenMode: string; // "t2i" | "ref2i" | "charsheet"
  imgPrompt: string;    // shared by t2i/ref2i
  imgRefImages: string[];      // ref2i's reference set (also charsheet's input photos)
  imgRefImagesMp: number[];
  imgRefImageSize: string;     // "match" | "max"
  // R2I references from the Asset Library instead of the file slots (Prompt Edit / left menu Source switch)
  imgRefSource: "files" | "library";
  imgAssetRef: AssetRef | null;
  imgAspect: string;
  imgPreviewMp: number;
  imgFinalMp: number;
  imgOfficialMp: number;
  imgLoras: LoraEntry[];       // up to 3 user LoRA slots, its own list (never the main `loras`)
  imgSaveSubfolder: string;
  imgPreviewSaveToGallery: boolean; // node "Save Preview to Gallery" — off = PreviewImage/temp only
  // Turbo switch — off by default (no LoRA, Steps field drives both passes on a plain
  // schedule); on = a LoRA dropdown + strength, SEPARATE T2I/Ref2I slots (mirrors the main
  // pipeline's turboLora/turboLoraReference split — different base models need different
  // turbo LoRAs), and the 2nd pass keeps the reference workflow's fixed 3-step schedule.
  imgSteps: number;
  imgSecondPassSteps: number;       // 3 | 4 | 5 — which fixed sigma schedule the latent-upscale second pass uses
  // "basic" = the 8-frame clip latent read back as a still (preview pass, then latent upscale
  // + 2nd pass); "fizgig" = ComfyUI-Fizgig-H3-Still's one-frame latent + its own decode, a
  // single pass at the resolution being rendered.
  imgLatentMode: "basic" | "fizgig";
  imgTurboOn: boolean;
  imgTurboLoraT2i: string;
  imgTurboLoraRef2i: string;
  imgTurboLoraStrength: number;

  // ── Character Sheet (imageGenMode "charsheet") ─────────────────────────────────────────
  // Own prompt (system-prompt flow, not the shared t2i/ref2i Prompt Edit popup), own
  // subject name (folds into every saved filename), the 8 editable frame indices into the
  // 124-frame turnaround, and its own Post-finish block (Deblur / RTX VSR / RTX VSR for
  // supersampling / Use Latent Upscale + First Pass MP / Save Each Frame / Sheet Max Size).
  charSheetPrompt: string;
  charSheetSystemPrompt: string;     // the saved "system prompt" the Character Sheet box resets to
  charSheetSubjectName: string;
  charSheetFrameIndices: number[]; // always 8
  charSheetDeblur: string;         // "none" | "LOW" | "MEDIUM" | "HIGH" | "ULTRA"
  charSheetRtxVsr: boolean;
  charSheetRtxSupersample: boolean;
  charSheetUseLatentUpscale: boolean;
  charSheetFirstPassRatio: number;
  charSheetSecondPassSteps: number; // 3 | 4 | 5, only used with Latent Upscale
  charSheetSaveEachFrames: boolean;
  charSheetMaxSize: number;
  // Set after a render — lets the cheap grid-assembly graph (and the View & Edit Sheet
  // frame-scrub editor) re-run against the already-saved video without a full re-render.
  charSheetVideoFile: string | null;
  charSheetVideoOutput: { filename: string; subfolder: string } | null;
  charSheetRefImage: string | null;
  charSheetCellW: number;
  charSheetCellH: number;

  // ── Postprocess mode (generationMode "postprocess") ────────────────────────────────────
  // A chained post-effect pipeline applied to an already-rendered/uploaded clip, separate from
  // generation — Deblur -> Denoise -> Upscale -> Skin Retouch -> Add Grain -> Interpolate ->
  // Resize (fixed order A-H, each step independently toggled; a disabled step is skipped, not
  // bypassed-on-canvas). PORT_LEDGER row 428 — every field below is registered here on day one
  // so this mode never hits the whitelist-gap bug the node's own port found (fields added to the
  // UI/state but never registered in defaultState() silently reverting to defaults on reload).
  // Postprocess → Latent Upscale (Use H3): own model / turbo / upscaler settings (a new field starts from the main value once)
  ppH3TurboMode: string; ppH3PddFile: string; ppH3PddFileReference: string; ppH3LastFixed: boolean; ppH3PddStrength: number;
  ppH3Upscaler: "h3" | "tiled"; ppH3UpModel: string; ppH3FinalMp: number; ppH3TiledFinalMp: number; ppH3ChunkRows: number; ppH3NoOpt: boolean; ppH3Steps: number; ppH3HighSteps: number;
  ppH3Split: boolean; ppH3SegMode: "seconds" | "count"; ppH3SegSeconds: number; ppH3SegCount: number;
  // A run that was in flight when the page went away (kept through the state whitelist, so a reload can reattach)
  // (_ltxRelay above; clip generation keeps its run record in the view's own RunProgress)
  _ppRelay: any; _frRelay: any;
  ppSource: string;
  ppSourceKind: string; // "gallery" | "upload"
  ppSourceMeta: { w: number; h: number; fps: number; frames: number; duration: number } | null;
  // The FULL source clip's own saved meta (prompt/seed/loras/everything) — kept separately from
  // the numeric subset above so a real (non-preview) run can spread it forward onto the output's
  // own meta, same shape the gallery's own post-process tools use.
  ppSourceFullMeta: Record<string, any> | null;
  ppPreviewStart: number;
  ppPreviewEnd: number; // 0 = full clip
  // A. Deblur (TJ_RTXDeblur)
  ppDeblurOn: boolean;
  ppDeblurStrength: string; // "LOW" | "MEDIUM" | "HIGH" | "ULTRA"
  // B. Denoise (TJ_NODE_RTXDenoise)
  ppDenoiseOn: boolean;
  ppDenoiseStrength: string;
  // C. Upscale — reuses the shared upscaleMode/upscaleModel/rtx*/flashvsr* fields already in
  // this state (same "one setting, offered everywhere" convention as the main Upscale accordion
  // and the gallery's own Upscale bar); only this on/off flag is Postprocess-specific.
  ppUpscaleOn: boolean;
  ppUpscale2On: boolean;   // 2-pass: FlashVSR / Model -> RTX VSR (TJ)
  // The 2nd pass has its own RTX settings — independent of the standalone rtx* ones.
  pp2RtxSizeMode: string;
  pp2RtxScale: number;
  pp2RtxShort: number;
  pp2RtxLong: number;
  pp2RtxW: number;
  pp2RtxH: number;
  pp2RtxCropAnchor: string;
  pp2RtxQuality: string;
  // D. Skin Retouch (TJ_SkinRetouch) — right after Upscale per the reference tool's own layout.
  ppSkinRetouchOn: boolean;
  ppSkinEvenness: number;
  ppSkinSmoothing: number;
  ppSkinRedness: number;
  ppSkinShine: number;
  ppSkinBlemishMode: string; // "off" | "subtle" | "strong"
  ppSkinMicrotexture: number;
  ppSkinPreserveMarks: boolean;
  // G. Motion Smooth (TJ_MotionSmooth, TJ_NODE v2.39.0+) — runs after Skin Retouch, before Grain / Interpolate
  ppMotionOn: boolean;
  grain?: any;   // Film Grain on Image Generator T2I / R2I (shared/filmGrain.ts)
  ppMotionFixTiming: boolean;
  ppMotionBlur: boolean;
  ppMotionBlurStrength: number;
  // E. Add Grain (GLSLShader, ComfyUI core — first web usage of this node)
  ppGrainOn: boolean;
  ppGrainAmount: number;
  ppGrainSize: number;
  ppGrainColor: number;
  ppGrainLumBias: number;
  ppGrainNoiseMode: string; // "smooth" | "grainy"
  ppGrainAnimated: boolean; // TJ_FilmGrain: different grain on every frame
  // F. Interpolate (RIFEInterpolation)
  ppInterpolateOn: boolean;
  ppInterpolateTargetFps: number;
  ppInterpolateScale: number;
  // H. Resize (TJ_VideoResize) — its own state, separate from the gallery's own local resize-bar
  // closure state (which drives a different node, core ImageScale) since Postprocess's Resize
  // step is TJ_VideoResize with its own param shape and needs to persist across reloads.
  ppResizeOn: boolean;
  ppResizeMode: string; // "Long side" | "Short side" | "Ratio" | "Mega Pixel" | "Width x Height"
  ppResizeUpscaleMethod: string;
  ppResizeTargetPx: number;
  ppResizeRatioW: number;
  ppResizeRatioH: number;
  ppResizeMegapixels: number;
  ppResizeTargetWidth: number;
  ppResizeTargetHeight: number;
  ppResizeCropMode: string; // "crop" | "stretch"
}

export const CLIP_LENGTHS = (() => {
  const out: { frames: number; seconds: number; label: string }[] = [];
  for (let n = 124; n <= 362; n += 17) {
    const sec = n / FPS;
    out.push({ frames: n, seconds: sec, label: `${sec.toFixed(2)}s  (${n}f)` });
  }
  return out;
})();
export const DEFAULT_FRAMES = 192; // 8.000s

export function framesToSeconds(frames: number) {
  return frames / FPS;
}

/** Mirrors comfy_extras/nodes_minimax_h3.py's align_frame_count (17k+5 frame grid, rounds up). */
export function alignFrameCount(n: number): number {
  let f = Math.max(5, Math.round(n));
  while (f % 17 !== 5) f++;
  return f;
}

// Per-clip time override (Prompt Edit): a clip with `timeOverride` on renders `timeSec` seconds
// (1 s up) instead of the global clip length. The model only takes 17k+5 frames, so the length
// snaps to the nearest such count (1 s -> 22 frames); the top is the global list's longest clip.
// (node 13f9ea4, f7c64b1, 8e1e0e5)
export const CLIP_MAX_FRAMES = 362;
// Clip times are handled in half-second steps: a typed or computed value in between rounds to the
// nearest half second (a tie goes up), from 1 s to 15 s.
export const snapHalf = (sec: number) => Math.round(sec * 2) / 2;
export const snapClipSec = (sec: number) => Math.min(15, Math.max(1, snapHalf(sec)));
// A typed length is first turned into the frame count the model can really render (nearest 17k+5, i.e.
// rounded down or up, whichever is closer), and that real length - in half seconds - is what gets stored:
// 12 s -> 294 frames (12.25 s) -> 12.5. So the box, the CLIPS list and the render always agree.
export function clipSecForTyped(sec: number): number {
  const k = Math.min(21, Math.max(1, Math.round((sec * FPS - 5) / 17)));
  return snapClipSec((17 * k + 5) / FPS);
}
export function clipFramesFor(state: MinimaxState, i: number): number {
  const p: any = (state.prompts || [])[i];
  if (p && typeof p === "object" && p.timeOverride && p.timeSec > 0) {
    const k = Math.max(1, Math.round((snapClipSec(p.timeSec) * FPS - 5) / 17));
    return Math.min(CLIP_MAX_FRAMES, 17 * k + 5);
  }
  return state.clipFrames ?? DEFAULT_FRAMES;
}
export function clipSecondsFor(state: MinimaxState, i: number): number { return framesToSeconds(clipFramesFor(state, i)); }

/** Running clock of the run, in half-second steps: { start, end, sec } per prompt; a switched-off clip has start/end null.
 *  `sec` is the planned length (what was typed, or the global length); the frames really rendered are clipFramesFor().
 *  With Continuity = One-Take each clip after the first shares 1.625 s (39 frames) with the one before it, so the finished
 *  video is shorter: fstart / fend are the clip's place in that stitched video (null otherwise). */
export const ONE_TAKE_OVERLAP_SEC = 39 / 24;
export interface ClipTimeRow { start: number | null; end: number | null; sec: number; fstart: number | null; fend: number | null }
export function clipTimeline(state: MinimaxState): ClipTimeRow[] {
  let t = 0, ft = 0, first = true;
  const oneTake = state.continuityMode === "onetake";
  return (state.prompts || []).map((p: any) => {
    const o = p && typeof p === "object" && p.timeOverride && p.timeSec > 0;
    const sec = o ? snapClipSec(p.timeSec) : snapHalf(framesToSeconds(state.clipFrames ?? DEFAULT_FRAMES));
    if (!promptEnabled(p)) return { start: null, end: null, sec, fstart: null, fend: null };
    const row: ClipTimeRow = { start: t, end: t + sec, sec, fstart: null, fend: null };
    if (oneTake) {
      row.fstart = ft;
      row.fend = ft + (first ? sec : Math.max(0, sec - ONE_TAKE_OVERLAP_SEC));
      ft = row.fend; first = false;
    }
    t += sec;
    return row;
  });
}

// The [Shot N] marker line of a clip's text (also [shot 1], [[Shot 2] ...], markdown-prefixed lines).
const SHOT_LINE_RE = /^[ \t>*_#-]*\[{1,2}[ \t]*(?:Shot|SHOT|shot|샷)[ \t]*\d+\][^\n]*$/gm;
// A shot's start time is the "At MM:SS.mmm" right after its [Shot N] marker. An "At 00:02.000," further into the
// paragraph (One-Take writes its 2-second development that way) belongs to the text and is left alone.
const SHOT_LEAD_TIME_RE = /^([ \t>*_#-]*\[{1,2}[ \t]*(?:Shot|SHOT|shot|샷)[ \t]*\d+\]{1,2}[ \t:]*)At[ \t]+(\d{1,2}):(\d{2}(?:\.\d+)?)([ \t]*,?[ \t]*)/i;
const SHOT_NUM_RE = /(\[{1,2}[ \t]*(?:Shot|SHOT|shot|샷)[ \t]*)(\d+)(\])/;
const fmtShotTime = (s: number) => {
  const m = Math.floor(s / 60), r = s - m * 60;
  return `${String(m).padStart(2, "0")}:${r.toFixed(3).padStart(6, "0")}`;
};

/** The [Shot N] blocks of a clip's text, each with the start second it names (null = none written). */
function shotBlocks(text: string): { from: number; to: number; line: string; start: number | null }[] {
  const raw = String(text || "");
  SHOT_LINE_RE.lastIndex = 0;
  const marks: { at: number; line: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = SHOT_LINE_RE.exec(raw)) !== null) marks.push({ at: m.index, line: m[0] });
  return marks.map((mk, k) => {
    const tm = SHOT_LEAD_TIME_RE.exec(mk.line);
    return { from: mk.at, to: k + 1 < marks.length ? marks[k + 1].at : raw.length, line: mk.line,
             start: tm ? (+tm[2]) * 60 + (+tm[3]) : null };
  });
}

/** [{ n, start, end }] per shot of one clip, in seconds from the clip's own start (end of the last = clipSec). */
export function shotRanges(text: string, clipSec: number): { n: number; start: number; end: number }[] {
  const blocks = shotBlocks(text);
  const starts = blocks.map((b, k) => (k === 0 ? 0 : (b.start ?? null)));
  return blocks.map((_b, k) => {
    const next = starts.slice(k + 1).find((v) => v != null);
    return { n: k + 1, start: starts[k] ?? 0, end: next ?? clipSec };
  });
}

/**
 * A clip is its own video, so its shots start over: [Shot 1] with no timestamp, the next ones
 * counted from there. Time only carries on between the shots of the same clip. Text with no
 * [Shot N] marker is returned as it is.
 */
export function rebaseShots(text: string): string {
  const raw = String(text || "");
  const blocks = shotBlocks(raw);
  if (!blocks.length) return raw;
  const base = blocks[0].start ?? 0;
  let out = raw.slice(0, blocks[0].from);
  blocks.forEach((b, k) => {
    const block = raw.slice(b.from, b.to);
    const nl = block.indexOf("\n");
    let head = nl < 0 ? block : block.slice(0, nl);
    const rest = nl < 0 ? "" : block.slice(nl);
    head = head.replace(SHOT_NUM_RE, (_, a, _n, c) => `${a}${k + 1}${c}`);
    if (k === 0) {
      // Shot 1 has no timestamp, and "the camera cuts to" no longer makes sense for the opening shot.
      head = head.replace(SHOT_LEAD_TIME_RE, "$1")
        .replace(/(\][ \t:]*)the camera cuts to[ \t]+(\w)/i, (_, a2, c) => a2 + c.toUpperCase());
    }
    else if (b.start != null) head = head.replace(SHOT_LEAD_TIME_RE, (_, pre, _m, _s, post) => `${pre}At ${fmtShotTime(Math.max(0, (b.start as number) - base))}${post}`);
    out += head + rest;
  });
  return out;
}

/**
 * A clip's shots moved later by `offsetSec` and numbered from `startNo`, for putting a clip's text after the one before
 * it (Merge clips). Every shot time moves by the offset; the first shot, which has no time written, gets "At <offset>,".
 * Text with no [Shot N] marker is returned as it is.
 */
export function shiftShots(text: string, offsetSec: number, startNo: number): string {
  const raw = String(text || "");
  const blocks = shotBlocks(raw);
  if (!blocks.length) return raw;
  let out = raw.slice(0, blocks[0].from);
  blocks.forEach((b, k) => {
    const block = raw.slice(b.from, b.to);
    const nl = block.indexOf("\n");
    let head = nl < 0 ? block : block.slice(0, nl);
    const rest = nl < 0 ? "" : block.slice(nl);
    head = head.replace(SHOT_NUM_RE, (_, a, _n, c) => `${a}${startNo + k}${c}`);
    if (b.start != null) head = head.replace(SHOT_LEAD_TIME_RE, (_, pre, _m, _s, post) => `${pre}At ${fmtShotTime((b.start as number) + offsetSec)}${post}`);
    else if (k === 0 && offsetSec > 0) head = head.replace(/^([ \t>*_#-]*\[{1,2}[ \t]*(?:Shot|SHOT|shot|샷)[ \t]*\d+\]{1,2}[ \t:]*)/, (m) => `${m}At ${fmtShotTime(offsetSec)}, `);
    out += head + rest;
  });
  return out;
}

/** How many [Shot N] markers a clip's text has. */
export const shotCount = (text: string): number => shotBlocks(text).length;

/**
 * A long text whose shot times run over the WHOLE piece (a long shot) cut into consecutive clips by time: clip k covers
 * [lens[0] + ... + lens[k-1], + lens[k]). A shot belongs to the clip its start time falls in (the first shot starts at 0, a shot
 * with no time continues from the one before). Every clip starts over: its shots are numbered from 1 and timed from its own
 * start. Returns [{ text, from, to }] for the clips that got at least one shot (from / to in seconds of the whole piece).
 */
export function splitShotsByTime(text: string, lens: number[]): { text: string; from: number; to: number }[] {
  const raw = String(text || "");
  const blocks = shotBlocks(raw);
  if (!blocks.length || !lens.length) return [];
  const edges: number[] = [];
  let acc = 0;
  for (const l of lens) { edges.push(acc); acc += l; }
  const buckets: string[][] = lens.map(() => []);
  let last = 0;
  blocks.forEach((b, k) => {
    const start = k === 0 ? 0 : (b.start ?? last);
    last = start;
    let w = 0;
    while (w + 1 < edges.length && edges[w + 1] <= start + 0.001) w++;
    buckets[w].push(raw.slice(b.from, b.to).replace(/\s+$/, ""));
  });
  return buckets
    .map((list, w) => ({ text: list.length ? rebaseShots(list.join("\n")) : "", from: edges[w], to: edges[w] + lens[w] }))
    .filter((c) => c.text);
}

/**
 * Writes the shot times of one clip in half-second steps. A time between two half seconds goes to the
 * nearest one; a time exactly halfway (x.25 / x.75) goes the way the clip's own real render length rounds
 * to its half-second value - the clip rendered longer than its half-second value (rounded down) sends
 * the tie down, shorter or equal (rounded up) sends it up. Every shot starts at least half a second after
 * the one before it. `realSec` is the clip's real length (frames / 24); text with no timestamp is returned as it is.
 */
export function snapShotTimes(text: string, realSec: number): string {
  const raw = String(text || "");
  const blocks = shotBlocks(raw);
  if (blocks.length < 2) return raw;
  const tieUp = snapClipSec(realSec) >= realSec - 1e-9;
  const snap = (x: number) => {
    const f = x * 2, fl = Math.floor(f + 1e-9);
    return (Math.abs(f - fl - 0.5) < 1e-6 ? (tieUp ? fl + 1 : fl) : Math.round(f)) / 2;
  };
  let out = raw.slice(0, blocks[0].from), prev = 0;
  blocks.forEach((b, k) => {
    let block = raw.slice(b.from, b.to);
    if (k > 0 && b.start != null) {
      const at = Math.max(snap(b.start), prev + 0.5);
      prev = at;
      const nl = block.indexOf("\n");
      const head = (nl < 0 ? block : block.slice(0, nl)).replace(SHOT_LEAD_TIME_RE, (_, pre, _m, _s, post) => `${pre}At ${fmtShotTime(at)}${post}`);
      block = head + (nl < 0 ? "" : block.slice(nl));
    }
    out += block;
  });
  return out;
}

// ── One-Take rules for the brief writer (ONE_TAKE_Guide_Korean, chapter 8) ────────────────────────
/** Whether Prompt Write / Refine should follow the One-Take guide: Continuity is One-Take and the box is ticked. */
export const oneTakeLlmOn = (state: MinimaxState): boolean => state.continuityMode === "onetake" && !!state.oneTakeLlm;

/** The rule block added to the brief request. `lens` = each clip's length in seconds; `prevEnding` = how the clip before ends. */
export function oneTakeRules(lens: number[], prevEnding = ""): string {
  const cutoff = (l: number) => Math.max(0, l - 1.7).toFixed(1);
  const lines = [
    "ONE-TAKE MODE - the clips are chained into one continuous, unbroken take.",
    "How it works: consecutive clips overlap by 39 frames (1.625 s). The first 1.625 s of clip N+1 re-renders the last 1.625 s of clip N, "
    + "so the start of clip N+1 is a copy of the end state of clip N, not new content. New content of a clip begins at 2.0 s.",
    "Rules:",
    "1. Use exactly one [Shot 1] per clip. Never write [Shot 2] or higher - a shot number means a cut.",
    "2. Write the development at 2.0 s in the same paragraph, as \"At 00:02.000, ...\" (later beats the same way, in the same paragraph).",
    "3. End every clip by stating its exact final state, as if describing the last frame frozen: pose, direction, speed, camera position.",
    "4. Open every clip after the first by copying that final state word for word - keep the noun phrases exactly, change only the verbs "
    + "to \"is already ...ing\" / \"still\". Never rephrase it.",
    "5. Finish fast or irreversible actions (strikes, jumps, throws, opening doors, sudden expressions) at least 1.7 s before the clip ends"
    + (lens.length ? ` (cut-off per clip: ${lens.map((l, i) => `clip ${i + 1} ${cutoff(l)} s`).join(", ")})` : "")
    + "; only slow, sustainable motion at the seam.",
    "6. End each clip in motion (a moving vector), not stopped.",
    "7. Describe every element on screen - supporting characters, VFX (and the direction they dissipate), props, performance, crowd - with identical wording on both sides of each seam.",
    "8. State direction (left / right / clockwise) and speed (same steady pace) explicitly; the camera keeps moving too.",
    "9. Start each clip with: \"The entire clip is a single uninterrupted shot with no cuts.\" and, from clip 2 on, "
    + "\"The clip continues the same unbroken take; <the copied end state>.\"",
  ];
  if (prevEnding) lines.push("", `The clip before this one ends with: "${prevEnding}" - open this clip with that state, copied as rule 4 says.`);
  return lines.join("\n");
}

/**
 * One-Take clips have a single [Shot 1]: any [Shot N] after it is folded into its paragraph (its "At ...," stays), and a clip
 * without the "single uninterrupted shot" sentence (in `context` - the clip's header - or in the text) gets it right after [Shot 1].
 */
export function oneTakeFixShots(text: string, context = ""): string {
  const raw = String(text || "");
  const blocks = shotBlocks(raw);
  if (!blocks.length) return raw;
  let out = raw;
  if (blocks.length > 1) {
    out = raw.slice(0, blocks[0].from) + raw.slice(blocks[0].from, blocks[0].to).replace(/\s+$/, "");
    for (let k = 1; k < blocks.length; k++) {
      const part = raw.slice(blocks[k].from, blocks[k].to).replace(/^[ \t>*_#-]*\[{1,2}[ \t]*(?:Shot|SHOT|shot|샷)[ \t]*\d+\][ \t:]*/, "").trim();
      out += " " + part.replace(/\bthe camera cuts to\b/i, "the camera moves to");   // one take: no cut
    }
  }
  if (!/single uninterrupted shot/i.test(`${context}\n${out}`)) {
    out = out.replace(/(\[{1,2}[ \t]*(?:Shot|SHOT|shot|샷)[ \t]*1\][ \t:]*)/, "$1The entire clip is a single uninterrupted shot with no cuts. ");
  }
  return out;
}

/** Rule breaks worth a warning, per clip: [{ clip, msg }]. `briefs` = each clip's whole brief text, in order. */
export function oneTakeIssues(briefs: string[]): { clip: number; msg: string }[] {
  const out: { clip: number; msg: string }[] = [];
  briefs.forEach((b, i) => {
    const text = String(b || "");
    const n = i + 1;
    if (!/single uninterrupted shot/i.test(text)) out.push({ clip: n, msg: "no 'single uninterrupted shot' sentence" });
    if (i > 0) {
      const at = text.search(/\[{1,2}[ \t]*(?:Shot|SHOT|shot|샷)/);
      const head = at >= 0 ? text.slice(Math.max(0, at - 700), at + 700) : text.slice(0, 1400);
      if (!/\balready\b|\bstill\b/i.test(head)) out.push({ clip: n, msg: "opening does not copy the previous end state (no 'already' / 'still')" });
    }
  });
  return out;
}


/** Turn the tensor errors these packs throw into something actionable. */
export function explainGenerationError(message: string): string | null {
  const m = String(message || "");
  if (/must match the size of tensor b \(2\)/.test(m) || /adaln/i.test(m)) {
    return "The turbo LoRA doesn't match this mode's base model — turbo LoRAs are fl2v-only. Switch Acceleration to SolAttn, Spectrum or None.";
  }
  if (/doesn't match the broadcast shape/.test(m)) {
    return "The model returned a wrong-sized result. If this happened on the last step of Split Sigma, H3 Memory Optimization doesn't work with this model — tick \"Bypass H3 Memory Optimization on the last step\" under Turbo → Split Sigma and run again.";
  }
  if (/failed to extract audio/i.test(m)) {
    return "A reference video has no audio track but its soundtrack was requested — untick \"also use this clip's soundtrack\" for that video.";
  }
  if (/VAEDecodeAudio/i.test(m) && /must match the size of tensor/i.test(m)) {
    return "The audio VAE couldn't decode this latent. Check that the Audio VAE in ⚙ Settings is the MiniMax audio VAE and that the mode's UNET matches (Reference needs the Ref2VA model).";
  }
  if (/shape mismatch/i.test(m) && /cannot be broadcast/i.test(m)) {
    return "The sampler rejected the reference tokens. Check the Reference UNET in ⚙ Settings is the Ref2VA model, and that Acceleration isn't Turbo.";
  }
  return null;
}

// Portrait -> Square -> Landscape
export const ASPECTS = [
  { label: "9:16 Portrait", w: 9, h: 16 },
  { label: "2:3 Portrait", w: 2, h: 3 },
  { label: "3:4 Portrait", w: 3, h: 4 },
  { label: "4:5 Portrait", w: 4, h: 5 },
  { label: "1:1 Square", w: 1, h: 1 },
  { label: "5:4 Landscape", w: 5, h: 4 },
  { label: "4:3 Landscape", w: 4, h: 3 },
  { label: "3:2 Landscape", w: 3, h: 2 },
  { label: "16:9 Landscape", w: 16, h: 9 },
  { label: "21:9 Cinema", w: 21, h: 9 },
];

/**
 * RTX Video Super Resolution's own node has two native input shapes: a scale multiplier, or
 * an exact target width/height (which it resizes to directly — no crop, so a mismatched
 * aspect ratio stretches). This adds two more convenience input modes on top of those two:
 * "short"/"long" take one side's target pixel count and compute the other from the source's
 * own aspect ratio (so the result is always an exact width/height pair with no distortion, no
 * crop needed), while "wh" is the node's own exact-size mode with a forced center/edge crop
 * added first so an aspect mismatch there never stretches either.
 *
 * `srcW`/`srcH` is whatever this RTX pass will actually receive — the H3 render's own target
 * resolution for the main pipeline, the original source clip for LTX Upscale (treated as a
 * standalone step, not chained through LTX's own scale), or a gallery file's own probed size.
 */
export function computeRtxTarget(state: Pick<MinimaxState, "rtxSizeMode" | "rtxShort" | "rtxLong" | "rtxW" | "rtxH" | "rtxCropAnchor" | "rtxScale">, srcW: number, srcH: number) {
  const mode = state.rtxSizeMode || "scale";
  const round8 = (v: number) => Math.max(8, Math.round(v / 8) * 8);
  if (mode === "short" || mode === "long") {
    const short = Math.min(srcW, srcH), long = Math.max(srcW, srcH);
    const target = Math.max(8, Math.round(mode === "short" ? (state.rtxShort ?? 1080) : (state.rtxLong ?? 1920)));
    const otherTarget = mode === "short" ? target * (long / short) : target * (short / long);
    const isWSide = srcW <= srcH; // portrait: W is the short side; landscape: W is the long side
    const width = mode === "short" ? (isWSide ? target : round8(otherTarget)) : (isWSide ? round8(otherTarget) : target);
    const height = mode === "short" ? (isWSide ? round8(otherTarget) : target) : (isWSide ? target : round8(otherTarget));
    return { resizeType: "target dimensions" as const, width: round8(width), height: round8(height), crop: null as { x: number; y: number; width: number; height: number } | null };
  }
  if (mode === "wh") {
    const width = round8(Math.max(8, Math.round(state.rtxW ?? 1920)));
    const height = round8(Math.max(8, Math.round(state.rtxH ?? 1080)));
    // Crop the source down to the target's aspect ratio first — center by default, or pinned
    // to one edge — so the node's own exact-size resize never has to stretch.
    const targetAspect = width / height, srcAspect = srcW / srcH;
    let cropW = srcW, cropH = srcH;
    if (srcAspect > targetAspect) cropW = Math.round(srcH * targetAspect);
    else if (srcAspect < targetAspect) cropH = Math.round(srcW / targetAspect);
    const anchor = state.rtxCropAnchor || "center";
    const x = anchor === "left" ? 0 : anchor === "right" ? srcW - cropW : Math.round((srcW - cropW) / 2);
    const y = anchor === "top" ? 0 : anchor === "bottom" ? srcH - cropH : Math.round((srcH - cropH) / 2);
    const crop = cropW < srcW || cropH < srcH ? { x, y, width: cropW, height: cropH } : null;
    return { resizeType: "target dimensions" as const, width, height, crop };
  }
  // "scale" — the node's own multiplier mode, unchanged from before this feature.
  return { resizeType: "scale by multiplier" as const, scale: state.rtxScale ?? 2.0, crop: null as { x: number; y: number; width: number; height: number } | null };
}

export function resolveResolution(aspectLabel: string, megapixels: number) {
  const a = ASPECTS.find((x) => x.label === aspectLabel) || ASPECTS[0];
  const mp = Math.max(0.1, megapixels || 1.0);
  const target = mp * 1_000_000;
  const ratio = a.w / a.h;
  let h = Math.sqrt(target / ratio);
  let w = h * ratio;
  const snap = (v: number) => Math.max(32, Math.round(v / 32) * 32);
  return { width: snap(w), height: snap(h) };
}

/**
 * 7+1 hi-res finish: the first 7 of the 8 turbo steps run at Start MP, the latent is scaled
 * up, and the last step refines it at Final MP. Runs with Turbo LoRA (Basic) or with Turbo None
 * (an 8-step checkpoint that already has the turbo baked in).
 * (turboEffective() lives in graphBuilder.ts; "pdd" there means turboMode pdd + a file set.)
 */
export function hiresActive(state: MinimaxState): boolean {
  return !!state.hiresFinish && (
    (state.turboMode === "pdd" && !!pddFileForMode(state)) ||
    (state.turboMode === "anyflow2" && !!anyflowFileForMode(state)) ||
    (state.turboMode || "none") === "none");
}

/**
 * How many tiles the TJ Tiled upscaler samples for a source of srcW x srcH at `mp` megapixels: it cuts the upscaled
 * latent into 44 x 56 windows (tj_latent_upscale_tiled_mp.py: compute_target_hw_by_mode / compute_window_coords).
 */
export function tiledTileCount(srcW: number, srcH: number, mp: number): number {
  const curW = Math.floor(srcW / 16) * 16, curH = Math.floor(srcH / 16) * 16;
  const aspect = curW / curH;
  const rawH = Math.sqrt(Math.max(1, Math.min(8.5, mp)) * 1_000_000 / aspect), rawW = rawH * aspect;
  const px = (v: number) => Math.max(32, Math.round(v / 32) * 32);
  const lat = (v: number) => Math.max(2, Math.floor(px(v) / 16 / 2) * 2);
  const coords = (total: number, win: number, overlap: number): number[] => {
    if (total <= win) return [0];
    const stride = Math.max(2, Math.floor((win - overlap) / 2) * 2);
    const out: number[] = [];
    for (let c = 0; c < total - win; c += stride) out.push(c);
    if (!out.length || out[out.length - 1] !== total - win) out.push(total - win);
    return out;
  };
  const H = lat(rawH), W = lat(rawW);
  const winH = Math.min(H, 44), winW = Math.min(W, 56);
  return coords(H, winH, Math.min(12, Math.floor(winH / 3))).length * coords(W, winW, Math.min(16, Math.floor(winW / 3))).length;
}

/** The state the 7+1 last-step builders read, for Postprocess → Latent Upscale (Use H3): its own settings, not the main ones. */
export function ppH3State(s: any, kind = "fl"): any {
  return {
    // "ref" = a Reference-mode H3 clip (Ref2VA model + its LoRA slot); everything else is First/Last (FL2VA)
    generationMode: kind === "ref" ? "reference" : "firstlast", hiresFinish: true,
    // the models come from Settings: the main one per mode, or the fixed 7+1 last step model
    unetFirstLast: s.unetFirstLast, unetReference: s.unetReference,
    hiresLastFixed: !!s.ppH3LastFixed, hiresLastModel: s.hiresLastModel,
    clipName: s.clipName, vaeVideo: s.vaeVideo, videoDecoder: s.videoDecoder, vaeAudio: s.vaeAudio,
    // the LoRAs are Postprocess's own
    turboMode: s.ppH3TurboMode, pddFile: s.ppH3PddFile, pddFileReference: s.ppH3PddFileReference, pddLoraStrength: s.ppH3PddStrength,
    // Postprocess has no Start MP of its own: 0.1 (the smallest allowed Final MP) keeps hiresMp() from raising its Final MP
    hiresStartMp: 0.1, hiresTiledStartMp: 0.1,
    hiresUpscaler: s.ppH3Upscaler, hiresFinalMp: s.ppH3FinalMp, hiresTiledFinalMp: s.ppH3TiledFinalMp,
    hiresChunkRows: s.ppH3ChunkRows, hiresNoOpt: s.ppH3NoOpt,
    hiresTotalOverride: s.ppH3Steps ?? 8, hiresHighSteps: s.ppH3HighSteps ?? 1,
    loras: [], sampler: "euler", scheduler: "simple", shiftVideo: 12, shiftAudio: 3,
  };
}

/** The TJ Tiled node's `model_name` for each upscale choice (undefined = its trained network, the graph default). */
export const PP_H3_UP_MODELS: Record<string, string | undefined> = { neural: undefined, bicubic: "None (Bicubic)", trilinear: "None (Trilinear)" };

/** Which model family Postprocess → Latent Upscale (Use H3) runs a clip on: "ref" for a Reference-mode H3 clip, else "fl". */
export function ppH3Kind(meta: any): "ref" | "fl" {
  return meta && meta.mode === "reference" ? "ref" : "fl";
}

/** Width x height for `mp` megapixels at a source clip's own aspect ratio, 32-aligned. */
export function sizeForMp(srcW: number, srcH: number, mp: number) {
  const ratio = (srcW || 16) / (srcH || 9);
  const h = Math.sqrt(Math.max(0.1, mp) * 1_000_000 / ratio);
  const snap = (v: number) => Math.max(32, Math.round(v / 32) * 32);
  return { width: snap(h * ratio), height: snap(h) };
}

/** Split Sigma: the whole schedule is the Turbo step count (Postprocess passes the clip's own via hiresTotalOverride). */
export function hiresTotalSteps(state: any): number {
  if (state.hiresTotalOverride) return Math.max(2, Math.round(Number(state.hiresTotalOverride) || 8));
  if ((state.turboMode || "none") === "none") return 8;
  if (state.turboMode === "anyflow2") return Math.max(2, Math.round(Number(state.anyflowSteps) || 4));
  return Math.max(2, Math.round(Number(state.pddNfe) || 8));
}
/** HIGH Sigma steps: run after the latent upscale (1 .. total - 1). */
export function hiresHighSteps(state: any): number {
  const total = hiresTotalSteps(state);
  const n = Math.round(Number(state.hiresHighSteps ?? 1));
  return Math.min(total - 1, Math.max(1, Number.isFinite(n) ? n : 1));
}
/** LOW Sigma steps = Turbo step - HIGH: the first N steps run small, the rest at Final MP. */
export function hiresSplitStep(state: any): number {
  return hiresTotalSteps(state) - hiresHighSteps(state);
}

/** Start / Final MP of the selected 7+1 upscaler — A and B keep separate values. */
export function hiresMp(state: any): { start: number; final: number } {
  const mp = state.hiresUpscaler === "tiled"
    ? { start: state.hiresTiledStartMp ?? 0.5, final: state.hiresTiledFinalMp ?? 2.0 }
    : { start: state.hiresStartMp ?? 0.7, final: state.hiresFinalMp ?? 1.6 };
  // The second stage is an upscale: a Final MP below Start MP would shrink the picture, so it is raised to Start MP.
  return { start: mp.start, final: Math.max(mp.final, mp.start) };
}

/** Stage-1 size, the size the latent upscaler lands on (both 32-aligned), and the ratio between them. */
export function hiresSizes(state: MinimaxState) {
  const mp = hiresMp(state);
  const start = resolveResolution(state.aspect, mp.start);
  const final = resolveResolution(state.aspect, mp.final);
  return { start, final, scale: Math.round(final.width / start.width * 1000) / 1000 };
}

export const SAMPLERS = ["euler", "euler_ancestral", "heun", "dpmpp_2m", "dpmpp_2m_sde", "dpmpp_3m_sde", "ddim", "uni_pc", "res_multistep", "er_sde", "lcm", "deis"];
export const SCHEDULERS = ["simple", "normal", "karras", "exponential", "sgm_uniform", "beta", "ddim_uniform"];

export const GENERATION_MODES = [
  { key: "t2v", label: "Text To Video", hint: "prompt only (T2VA)" },
  { key: "firstlast", label: "Image to Video (F/L)", hint: "start + end keyframe (FL2VA)" },
  { key: "reference", label: "Reference to Video", hint: "up to 9 reference images (REF2VA)" },
  { key: "facerefine", label: "Face Refine MMH3", hint: "re-render a small/distant face per frame (H3)" },
  { key: "postprocess", label: "Postprocess", hint: "chained post-effects (Deblur/Denoise/Upscale/Skin Retouch/Grain/Interpolate/Resize) on an existing clip" },
  { key: "imagegen", label: "Image Generator", hint: "single-image T2I / Reference / Character Sheet (H3 fl2va/ref2va)" },
];

// Image Generator's own 3 sub-modes, picked from a second pill row inside its left panel —
// see MinimaxState.imageGenMode. Node parity: core_minimax.js IMAGE_GEN_MODES.
export const IMAGE_GEN_MODES = [
  { key: "t2i", label: "Text to Image", hint: "MiniMaxH3ImageToVideo (fl2va), no reference image" },
  { key: "ref2i", label: "Reference to Image", hint: "MiniMaxH3ReferenceToVideo (ref2va), one reference image" },
  { key: "charsheet", label: "Character Sheet", hint: "ref2va 8-shot turnaround + RTX Deblur/VSR + grid assembly" },
];

// Character Sheet's fixed frame count for the 8-shot turnaround (node's CHARSHEET_FRAMES —
// each [Shot N] marker in the reference workflow's own prompt assumes this exact length).
export const CHARSHEET_FRAMES = 124;
// Default frame picks for the grid — node's CHARSHEET_DEFAULT_FRAME_INDICES.
export const CHARSHEET_DEFAULT_FRAME_INDICES = [7, 22, 37, 52, 67, 82, 107, 118];

// Character Sheet's default prompt — verbatim from the reference workflow
// ("[TJ]OneCharacterSheet-H3.json"), so the box always shows exactly what that workflow
// sends rather than starting blank. Editable like any other prompt — this is just the
// starting value. Node parity: core_minimax.js CHARSHEET_PROMPT_TEMPLATE.
export const CHARSHEET_PROMPT_TEMPLATE =
  "subject_definitions:\n@image1 is <Subject 1>, Protagonist.\n\nstyle_definitions:\n"
  + "@style is <Style 1>, @image1 High quality and detailed 3d anime"
  + "\n\nretention_analysis:\n<Subject 1>: fully_preserved the exact facial identity, "
  + "anatomy, clothing, skin color, skin texture, skin shade, skin radiance and "
  + "proportions of <Subject 1>. Never render @image1 as a shot.\n<Style 1>: "
  + "fully_preserved the artistic medium, line weight, shading, and texture across all "
  + "angles.\n\ndetailed_description:\nThe scene is a character model sheet on a "
  + "seamless neutral white studio backdrop with even lighting. No border. @style is "
  + "applied throughout. Start directly at Shot 1. \n  \n[Shot 1]: Static full-body shot, "
  + "front view from head to toe. <Subject 1> maintains a neutral pose and expression, "
  + "arms relaxed at sides with empty open hands.\n[[Shot 2] At 00:00.625]: Static "
  + "full-body shot, back view from head to toe. <Subject 1> maintains a neutral pose "
  + "and expression, arms relaxed at sides with empty open hands.\n[[Shot 3] At "
  + "00:01.250]: Static full-body shot of <Subject 1>, showing left and right profile "
  + "views. <Subject 1> maintains a neutral pose and expression, arms relaxed at sides "
  + "with empty open hands.\n[[Shot 4] At 00:01.875]: Static front_three_quarter view "
  + "(framed from mid-thigh to top of head) of <Subject 1>. <Subject 1> maintains a "
  + "neutral pose and expression, arms relaxed at sides with empty open hands.\n[[Shot "
  + "5] At 00:02.500]: Static Back_three_quarter (framed from mid-thigh to top of head) "
  + "of <Subject 1>. <Subject 1> maintains a neutral pose and expression, arms relaxed "
  + "at sides with empty open hands.\n[[Shot 6] At 00:03.125]: Static tight close-up "
  + "shot of <Subject 1>, framed directly on the face from shoulders to top of head, "
  + "facing front. <Subject 1> has a neutral expression.\n[[Shot 7] At 00:03.750]: "
  + "Static tight close-up shot of <Subject 1>, framed directly on the face from "
  + "shoulders to top of head, facing front. <Subject 1> has a happy smile "
  + "expression.\n[[Shot 8] At 00:04.375]: Static tight close-up shot of <Subject 1>, "
  + "framed directly on the face from shoulders to top of head, facing front. <Subject "
  + "1> has an very angry expression.\n\n\noverall_soundscape: N/A\n"
  + "non_diegetic_music: N/A\n";

// The ✨ button's default system prompt — a ready-to-use LTX-2.5 prompt author written to
// the official LTX-2.5 prompt guide (six elements in order: shot / scene / action /
// character / camera / audio; present tense; physical emotion cues not labels; quoted
// speech; no boosters or negatives). Shown one still frame from the source clip, it returns
// the prompt for a light refine pass, so it must describe the clip that already exists.
// Editable in Settings but works as-is. Mirrors node `LTX_UPSCALE_LLM_PROMPT` (0c78cc7).
export const LTX_UPSCALE_LLM_PROMPT =
  "You write prompts for the LTX-2.5 video model, following the official LTX-2.5 prompt "
  + "guide. You are given SEVERAL still frames sampled across a short existing clip, in "
  + "chronological order (evenly spread from near the start to near the end) — use every "
  + "frame together to read the actual motion, action and camera movement across the shot, "
  + "not just the first one. The clip is about to go through a light 2x upscale + refine at "
  + "low denoise, so your prompt must describe the clip that ALREADY EXISTS — not a new "
  + "idea, no new cuts, no camera move that is not already visible across these frames, and "
  + "nothing that isn't shown or clearly implied by how the frames change.\n\n"
  + "Write ONE flowing present-tense paragraph, about 4-8 sentences (~60-120 words), that "
  + "covers these six elements in this order:\n"
  + "1. Establish the shot — shot scale and angle that match the framing shown (wide / "
  + "medium / medium close-up / close-up; low / high / eye-level / over-the-shoulder).\n"
  + "2. Set the scene — lighting condition and direction, colour palette, key textures, "
  + "atmosphere (haze, fog, rain, dust, bokeh). One coherent light logic across the frames.\n"
  + "3. Describe the action — the main action as one natural sequence, reading how it "
  + "actually progresses from the first sampled frame to the last.\n"
  + "4. Define the character(s) — age, hairstyle, clothing, distinguishing features, props. "
  + "Show emotion through physical cues (jaw tightens, shoulders drop, a slow exhale), "
  + "never abstract labels like 'sad' or 'angry'.\n"
  + "5. Camera movement — compare the framing across the frames to name how and when the "
  + "camera actually moves (static frame, slow push-in, pull back, pan across, tilt, "
  + "tracking, handheld, orbit) rather than guessing; describe how the subject ends up "
  + "framed by the last frame.\n"
  + "6. Audio — ambient sound, music, and any speech. Put spoken lines in quotation marks "
  + "and name the language/accent. If the frames give no basis for sound, use one short "
  + "plausible ambient sentence.\n\n"
  + "Natural cinematic language only. No bullet points, no keyword lists, no parenthetical "
  + "weights, no \"masterpiece / 4k / best quality\" boosters, no negative phrasing, and "
  + "never mention upscaling, resolution, the refine pass, or that you were given multiple "
  + "frames. Output only the paragraph.";

// The "H3 → LTX 2.5" button's default instruction — rewrites a gallery clip's saved MiniMax
// H3 structured brief into a plain LTX-2.5 prompt. Text-only, no image. Mirrors node
// `LTX_CONVERT_LLM_PROMPT` (0c78cc7).
export const LTX_CONVERT_LLM_PROMPT =
  "The text below is a MiniMax-H3 video brief: a structured document with sections like " +
  "technical_settings, subject_definitions, <Subject 1> / <Reference Image N> tokens, " +
  "summary, detailed_description, retention_analysis, and audio sections. Rewrite it as a " +
  "single prompt for the LTX-2.5 video model, following the official LTX-2.5 prompt guide.\n\n" +
  "Keep every subject and their exact appearance and wardrobe, their left-to-right order, " +
  "the setting, the lighting, the camera move, the shot progression and the sound. Resolve " +
  "the <Subject N> / <Reference Image N> tokens to plain descriptions. Drop the H3 " +
  "headings, the reference-image bookkeeping, the retention_analysis and the " +
  "technical_settings line; fold the structured audio block into one plain audio sentence.\n\n" +
  "Produce ONE flowing present-tense paragraph, about 4-8 sentences (~60-130 words), " +
  "covering the six LTX-2.5 elements in order: (1) establish the shot (scale + angle); " +
  "(2) set the scene (lighting, palette, textures, atmosphere, one light logic); (3) " +
  "describe the action as one natural sequence; (4) define the character(s) with emotion " +
  "shown through physical cues, not labels; (5) camera movement — how and when it moves, " +
  "and how the subject is framed afterward; (6) audio — ambient, music and any speech, " +
  "with spoken lines in quotation marks and the language/accent named. If the brief has " +
  "real cuts, write it as one chronological paragraph and name each transition in prose. " +
  "Natural cinematic language only — no bullet points, no keyword lists, no quality " +
  "boosters, no negative phrasing. Output only the paragraph.";

// LTX 2.5 Upscale mode is a standalone refine pass — not an H3 render. It needs its own
// model set configured in Settings (the LTX unet, latent upscaler, text encoder, and the
// LTX video + audio VAEs). A missing piece disables the mode rather than failing at run.
export function ltxUpscaleReady(state: MinimaxState): boolean {
  const need = [state.ltxUnet, state.ltxLatentUpscaler, state.ltxClip, state.ltxVaeVideo, state.ltxVaeAudio];
  return need.every((v) => v && v !== "none");
}
export function ltxUpscaleMissing(state: MinimaxState): string[] {
  const map: Record<string, string> = {
    ltxUnet: "LTX unet", ltxLatentUpscaler: "latent upscaler", ltxClip: "text encoder",
    ltxVaeVideo: "video VAE", ltxVaeAudio: "audio VAE",
  };
  return Object.keys(map).filter((k) => !(state as any)[k] || (state as any)[k] === "none").map((k) => map[k]);
}

// H3 Face Refine mode defaults to H3's OWN unet/clip/vae (already required for every other
// mode) — but it can also run its own SEPARATE model set (frUseCustomModel), e.g. a
// lighter/faster GGUF quant just for the refine pass. Either way it needs a face detector.
export function faceRefineReady(state: MinimaxState): boolean {
  const hasDetector = !!(state.faceDetector && state.faceDetector !== "none");
  if (!hasDetector) return false;
  if (!state.frUseCustomModel) return true;
  return !!(state.frUnet && state.frUnet !== "none" && state.frClip && state.frClip !== "none");
}
export function faceRefineMissing(state: MinimaxState): string[] {
  const missing: string[] = [];
  if (!state.faceDetector || state.faceDetector === "none") missing.push("face detector");
  if (state.frUseCustomModel) {
    if (!state.frUnet || state.frUnet === "none") missing.push("Face Refine unet");
    if (!state.frClip || state.frClip === "none") missing.push("Face Refine text encoder");
  }
  return missing;
}

export const ACCEL_MODES = [
  { key: "turbo", label: "Turbo LoRA(larryvrh)", node: "MiniMaxH3TurboLoRA", modes: ["t2v", "firstlast", "reference"] },
  { key: "solattn", label: "SolAttn", node: "SolAttnPatch" },
  { key: "spectrum", label: "Spectrum", node: "SpectrumApplyMiniMaxH3" },
  { key: "none", label: "None", node: null },
];

export function accelModesFor(generationMode: string) {
  return ACCEL_MODES.filter((m) => !m.modes || m.modes.includes(generationMode || "t2v"));
}

// ── Pipeline axes (v1.17.0 port) — one control per patch layer instead of one accelMode. ──

export const TURBO_MODES = [
  { key: "none", label: "None" },
  // Any turbo LoRA loads here as a plain model-only LoRA (core-native since v0.35.0, which
  // is why PDD Acc needs no node of its own) — hence "Basic". Key stays "pdd" so saved
  // settings, presets and clip metadata keep working.
  { key: "pdd", label: "Turbo LoRA (Basic)" },
  // NVIDIA AnyFlow2: a 4-step distilled LoRA (output head swapped for a 128-basis head) that
  // needs its own loader + sigma node (custom_nodes/AnyFlow2). larryvrh and SLA Turbo were removed.
  { key: "anyflow2", label: "AnyFlow2", node: "AnyFlow2LoraLoader" },
] as const;
export function turboModesFor(generationMode: string) {
  return TURBO_MODES.filter((m: any) => !m.modes || m.modes.includes(generationMode || "t2v"));
}

/** The PDD Acc file for the current generation mode. The release is per-variant (Ref2VA for
 * reference, FL2VA for t2v/firstlast) — pairing a file with the wrong UNET is a silent quality
 * failure rather than an error, so the two are kept in separate slots instead of one field the
 * user has to remember to change. */
export function anyflowFileForMode(state: MinimaxState): string {
  const isRef = (state.generationMode || "t2v") === "reference";
  const pick = isRef ? state.anyflowFileReference : state.anyflowFile;
  return pick && pick !== "none" ? pick : "";
}

export function pddFileForMode(state: MinimaxState): string {
  const isRef = (state.generationMode || "t2v") === "reference";
  const pick = isRef ? state.pddFileReference : state.pddFile;
  return pick && pick !== "none" ? pick : "";
}

// ── Pipeline presets (SPEC_MINIMAX_H3_PRESETS.md) ───────────────────────────────────────
// New feature, not a bug port: sets six pipeline axes at once from a named, benchmarked
// combination. Never touches steps/seed/length/resolution/model pickers — those are what a
// comparison is held constant against. Numeric ids (1, 4, 5, 18, 31, 38) are carried over
// from the node side's 39-configuration bench so a preset here and a row in that (private)
// report are the same thing — kept as-is, not renumbered 1-6.
export interface PipelinePreset {
  id: number;
  category: string;
  label: string;
  note: string;
  turbo: string;
  backend: string;
  forward: string;
  cache: string;
  spectrum: boolean;
  torch: boolean;
  fused: boolean;
  nfe?: string; // only meaningful for turbo === "pdd"
}

// larryvrh / SLA Turbo were removed from the Turbo menu: presets built on them are hidden
export const PIPELINE_PRESETS: PipelinePreset[] = ([
  {
    id: 18, category: "Everyday", label: "Sage + MemEff + FirstBlockCache",
    note: "The default. 17.5 min for an 8s clip at 1.0MP / 25 steps, against 30.4 with nothing on — the cache is the whole 44%. For fast camera or character motion raise steps to 40-50; that is the one change that visibly cleared smearing, and no accelerator here substitutes for it.",
    turbo: "none", backend: "sage", forward: "memeff_sage", cache: "fbcache", spectrum: false, torch: true, fused: false,
  },
  {
    id: 31, category: "Fast", label: "SLA Turbo (lightx2v)",
    note: "6.3 min at the same quality as the 25-step stacks — the quickest configuration that held up. 64 s/step against larryvrh's 95, because the SLA kernel actually removes work. In Reference mode it needs the ref2v LoRA; the fl2v file silently does nothing.",
    turbo: "lightx2v", backend: "sla", forward: "none", cache: "none", spectrum: false, torch: true, fused: false,
  },
  {
    id: 38, category: "Fast", label: "PDD 8 nfe + Spectrum",
    note: "8.2 min, eight evaluations instead of six, quality indistinguishable from the full stacks. PDD cannot use a block cache, which is exactly why Spectrum belongs here — with nothing else skipping steps it takes 27% off (11.3 -> 8.2).",
    turbo: "pdd", backend: "none", forward: "none", cache: "none", spectrum: true, torch: true, fused: false, nfe: "8",
  },
  {
    id: 4, category: "Cautious", label: "No cache, no forecasting",
    note: "Dense attention only; nothing skips or approximates a step. 30.7 min against 17.5, and the bench found no quality difference to justify that — but its quality scores could not resolve anything under two points. Reach for this when output looks wrong and you want the caches ruled out.",
    turbo: "none", backend: "sage", forward: "memeff_sage", cache: "none", spectrum: false, torch: true, fused: true,
  },
  {
    id: 1, category: "Cautious", label: "Stock — no patches at all",
    note: "Everything off, including the Torch patch. The honest floor, and the first thing to try when you need to know whether the pipeline caused a problem or the model did.",
    turbo: "none", backend: "none", forward: "none", cache: "none", spectrum: false, torch: false, fused: false,
  },
  {
    id: 5, category: "First-Last / Text", label: "larryvrh 4-step turbo",
    note: "6.3 min, but only outside Reference mode: larryvrh publishes no reference-mode weights, and in Reference the LoRA does not take — it scored 2/5 with heavy blur across every run. Untested for first-last and text so far. Use preset 31 for fast Reference work.",
    turbo: "larryvrh", backend: "sage", forward: "memeff_sage", cache: "none", spectrum: false, torch: true, fused: true,
  },
] as PipelinePreset[]).filter((p) => p.turbo !== "larryvrh" && p.turbo !== "lightx2v");

/** Which preset (if any) the state's axes currently match — derived, never stored, so a
 * hand-edited control falls back to "Custom" on its own instead of going on naming a
 * combination that no longer applies. */
export function matchPreset(state: MinimaxState): PipelinePreset | null {
  return (
    PIPELINE_PRESETS.find(
      (p) =>
        p.turbo === state.turboMode &&
        p.backend === state.attnBackend &&
        p.forward === state.attnForward &&
        p.cache === state.blockCache &&
        p.spectrum === !!state.useSpectrum &&
        p.torch === (state.useTorchPatch !== false) &&
        p.fused === !!state.useFusedModulation &&
        // nfe only matters for pdd rows; null everywhere else so it never blocks a match
        (p.nfe ?? null) === (state.turboMode === "pdd" ? String(state.pddNfe ?? "8") : null)
    ) ?? null
  );
}

/** Writes a preset's six axes onto state — nothing else (steps/seed/length/resolution/model
 * pickers are left untouched; a preset that moved them would invalidate whatever comparison
 * it was picked for). */
export function applyPreset(state: MinimaxState, preset: PipelinePreset | UserPipelinePreset): void {
  state.turboMode = preset.turbo;
  state.attnBackend = preset.backend;
  state.attnForward = preset.forward;
  state.blockCache = preset.cache === "h3cache" ? "none" : preset.cache; // H3 Cache pack retired 2026-09-11
  state.useSpectrum = preset.spectrum;
  state.useTorchPatch = preset.torch;
  state.useFusedModulation = preset.fused;
  if (preset.nfe) state.pddNfe = preset.nfe;
  state.fp16Accum = true; // rides along with the Torch patch on every preset that has it
  // Restore the user-recipe fields when the preset carries them (built-ins never do). SPEC §4.
  for (const k of RECIPE_KEYS) if ((preset as any)[k] !== undefined) (state as any)[k] = cloneVal((preset as any)[k]);
  // presets saved before the Kimchy -> Tiled rename carry the old value and key names
  if ((state.hiresUpscaler as string) === "kimchy") state.hiresUpscaler = "tiled";
  if ((preset as any).hiresTiledStartMp === undefined && (preset as any).hiresKimStartMp !== undefined) state.hiresTiledStartMp = (preset as any).hiresKimStartMp;
  if ((preset as any).hiresTiledFinalMp === undefined && (preset as any).hiresKimFinalMp !== undefined) state.hiresTiledFinalMp = (preset as any).hiresKimFinalMp;
}

// ── User pipeline presets (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §14) ───────────────────────
// Same six axes as the built-in PIPELINE_PRESETS, but named and saved by the user — stored
// server-side (not localStorage): it has to survive a browser reset, and a preset is something
// you tell someone else by name, which only means anything if it lives somewhere shared.
// Keyed by name (no separate id) — matches the node side's actual saved shape exactly.
//
// SPEC_MINIMAX_H3_CONTINUE_AND_EXTEND.md §4 — a *user*-saved preset also carries the full
// left-panel recipe (sampling row + the turbo section's own step counts and model files), on
// top of the axes. Built-in presets stay axes-only. matchPreset/matchUserPreset still compare
// axes only, so "which preset is active" is unaffected and a step-count change won't drop you
// to Custom. Why: an applied "PDD" preset restored turboMode but not pddFile/pddFileReference,
// so effectiveTurbo() fell back to "none" and the run used state.steps (20) not the PDD 8.
export const RECIPE_KEYS = [
  "steps", "sampler", "scheduler", "denoise", "shiftVideo", "shiftAudio",
  "turboSteps", "slaTurboSteps",
  "turboLora", "turboLoraReference", "pddFile", "pddFileReference", "slaTurboLora",
  // A preset can also pin the diffusion model per mode — a merge/finetune the pipeline was
  // benchmarked on (e.g. a hybrid FL2VA/Ref2VA checkpoint). Absent on a preset → the run
  // keeps whatever UNET Settings → Models has for the mode. `applyPreset` only writes keys
  // actually present, so an axes-only preset never touches the model.
  "unetFirstLast", "unetReference",
  // The general LoRA panel (up to 4, character/style) — mirrors node 3dfe3e2. Previously only
  // the turbo-specific slots (turboLora/pddFile/slaTurboLora) rode along on a saved preset;
  // this captures/restores the general list too. Applying a preset still overwrites
  // state.loras outright (Reuse Setting already full-replaces meta.loras the same way).
  "loras",
  // Every setting inside the Turbo / Attention / Block cache / Spectrum / Model patches
  // sections — the pipeline axes above only pick which of them is on.
  "turboLoraStrength", "turboLoraLowVram", "slaTurboStrength", "pddLoraStrength", "pddNfe",
  "sageAttnMode", "ckAttentionBackend",
  "solTau", "solStart", "solEnd", "solMinTokens",
  "slaSparsity", "slaBlockSize", "slaMinSeqLen", "slaDenseLastSteps", "slaProtectAudio", "slaRunEnabled",
  "solSagTauStart", "solSagTauEnd", "solSagCurve", "solSagMinTokens", "solSagStrict", "solSagDensePercent",
  "solSagThreshType", "solSagInt8Qk", "solSagInt8Pv", "solSagSinkCond", "solSagDenseBlocks",
  "h3Optimizer", "h3MemChunkRows", "h3MemPrecision", "h3MemQkvStreaming", "h3MemLowVram",
  "h3SparseBudget", "h3SparseDenserEdges", "h3SparseLayerBudgets",
  "fbcMode", "fbcThreshold", "fbcStartPercent", "fbcEndPercent", "fbcMaxHits", "fbcTemporalGuard",
  "specBlendWeight", "specDegree", "specRidgeLambda", "specWindowSize", "specFlexWindow",
  "specWarmupSteps", "specTailSteps", "specMaxHistory", "specHistoryStore",
  "fp16Accum",
  // 7+1 hi-res finish: the checkbox and its sizes travel with a saved recipe, but it is
  // not a matching axis — a built-in preset never turns it on or off.
  "hiresFinish", "hiresUpscaler", "hiresUpscaleDim", "hiresNoOpt", "hiresLastFixed", "hiresStartMp", "hiresFinalMp", "hiresTiledStartMp", "hiresTiledFinalMp", "hiresChunkRows", "hiresSplitStep", "hiresHighSteps",
] as const;
export type RecipeKey = (typeof RECIPE_KEYS)[number];

// A preset's own array/object fields must never be the same reference as the live panel's —
// otherwise editing the panel after saving a preset silently mutates the saved preset too
// (and vice versa on apply). Mirrors node's cloneVal() (commit 3dfe3e2).
function cloneVal<T>(v: T): T {
  return v == null ? v : (JSON.parse(JSON.stringify(v)) as T);
}

function recipeOf(state: MinimaxState): Record<string, any> {
  const out: Record<string, unknown> = {};
  for (const k of RECIPE_KEYS) if ((state as any)[k] !== undefined) out[k] = cloneVal((state as any)[k]);
  return out;
}

export interface UserPipelinePreset {
  name: string;
  turbo: string;
  backend: string;
  forward: string;
  cache: string;
  spectrum: boolean;
  torch: boolean;
  fused: boolean;
  nfe?: string;
  // Recipe fields (SPEC §4) — present on presets saved after v1.21.0's web port, absent on
  // older ones. applyPreset only restores the keys actually present.
  steps?: number;
  sampler?: string;
  scheduler?: string;
  denoise?: number;
  shiftVideo?: number;
  shiftAudio?: number;
  turboSteps?: number;
  slaTurboSteps?: number;
  slaTurboLora?: string;
  turboLora?: string;
  turboLoraReference?: string;
  pddFile?: string;
  pddFileReference?: string;
  unetFirstLast?: string;
  unetReference?: string;
  loras?: LoraEntry[];
  hiresFinish?: boolean;
  hiresNoOpt?: boolean;
  hiresLastFixed?: boolean;
  hiresUpscaler?: string;
  hiresStartMp?: number;
  hiresFinalMp?: number;
  hiresTiledStartMp?: number;
  hiresTiledFinalMp?: number;
  hiresChunkRows?: number;
  hiresSplitStep?: number;
  hiresHighSteps?: number;
}

/** Same matching rule as matchPreset(), against the user's own saved list. */
export function matchUserPreset(state: MinimaxState, presets: UserPipelinePreset[]): UserPipelinePreset | null {
  return (
    (presets || []).find(
      (p) =>
        p.turbo === state.turboMode &&
        p.backend === state.attnBackend &&
        p.forward === state.attnForward &&
        p.cache === state.blockCache &&
        p.spectrum === !!state.useSpectrum &&
        p.torch === (state.useTorchPatch !== false) &&
        p.fused === !!state.useFusedModulation &&
        (p.nfe ?? null) === (state.turboMode === "pdd" ? String(state.pddNfe ?? "8") : null)
    ) ?? null
  );
}

/** The current axes as a savable preset row — everything applyPreset()/matchUserPreset() read,
 * nothing else (steps/seed/length/resolution/model pickers are never part of a preset). */
export function presetFromState(state: MinimaxState, name: string): UserPipelinePreset {
  return {
    name,
    turbo: state.turboMode,
    backend: state.attnBackend,
    forward: state.attnForward,
    cache: state.blockCache,
    spectrum: !!state.useSpectrum,
    torch: state.useTorchPatch !== false,
    fused: !!state.useFusedModulation,
    ...(state.turboMode === "pdd" ? { nfe: String(state.pddNfe ?? "8") } : {}),
    ...recipeOf(state), // SPEC §4 — the user's whole recipe, not just the axes
  };
}

export const ATTN_BACKENDS = [
  { key: "none", label: "None" },
  { key: "sage", label: "Sage", node: "PathchSageAttentionKJ" },
  { key: "ck", label: "CK-Attention", node: "ModelAttentionBackend" },
  { key: "solattn_kijai", label: "SolAttn (kijai)", node: "SolAttnPatch" },
  { key: "sla", label: "H3 SLA Attention", node: "H3SLAAttention" },
] as const;

export const ATTN_FORWARDS = [
  { key: "none", label: "None", dense: true },
  { key: "memeff_sage", label: "MemEff Sage", node: "MiniMaxH3MemoryEfficientSageAttentionPatch", dense: true },
  // Scheduled Sol forward runs a block-sparse kernel — the "sparse" half of the larryvrh gate.
  { key: "solattn_saganaki", label: "SolAttn (Saganaki22, scheduled)", node: "MiniMaxH3ScheduledSolAttentionPatch", dense: false },
] as const;

export const BLOCK_CACHES = [
  { key: "none", label: "None" },
  // "h3cache" (ComfyUI-MiniMaxH3-Cache) retired 2026-09-11 — it global-patched
  // MiniMaxH3Model._forward at import with a pre-#15908 fork, breaking every H3 render on
  // ComfyUI core 0.35+. FirstBlockCache is the survivor; legacy h3cache state → "none".
  { key: "fbcache", label: "FirstBlockCache", node: "ApplyMiniMaxH3FirstBlockCache" },
] as const;

// H3-Optimizations (Zironic) — a backend-preserving axis. `memory` wraps whatever dense
// backend is selected (Sage / Comfy Kitchen / stock) with chunked QKV/MLP/FinalLayer and
// early embedding release; it is the way to get a memory-efficient CK, which the KJ MemEff
// forward patch cannot do (that one hard-swaps the blocks' attention to a sage kernel).
// `memory_sparse` adds H3 Sparse Attention after it — a real attention approximation.
export const H3_OPTIMIZERS = [
  { key: "none", label: "None", node: null },
  { key: "memory", label: "H3 Memory Opt", node: "H3MemoryOptimization" },
  { key: "memory_sparse", label: "H3 Memory Opt + Sparse", node: "H3SparseAttention" },
] as const;

/** H3-Optimizations axis. `memory` is pure VRAM/execution (its MLP / FinalLayer / embedding
 * savings patch `blocks[i].forward`, a different key from attention) and composes with anything,
 * so it is never blocked. The Sparse stage IS an attention approximation on `blocks[i].attn.forward`,
 * so it is gated the same way the sparse attention backends are, plus one more case: an H3
 * attention-forward patch (KJ MemEff / Saganaki Sol) already owns that key — H3-Optimizations'
 * apply code sees the foreign patch and skips (never overwrites), so H3 Sparse would go inert on
 * every block. (node `b34876c`, traced through `h3_optimizations/patch.py`.) */
export function h3OptimizerBlockedReason(state: MinimaxState, key: string): string {
  if (!key || key === "none" || key === "memory") return "";
  if (key === "memory_sparse") {
    if (state.turboMode && state.turboMode !== "none") {
      return "The Sparse stage approximates attention — a few-step turbo schedule can't absorb that. Use plain H3 Memory Opt.";
    }
    if (state.attnBackend === "solattn_kijai" || state.attnBackend === "sla") {
      return "The attention backend is already sparse — H3 Sparse on top double-sparsifies. Use plain H3 Memory Opt.";
    }
    if (state.attnForward && state.attnForward !== "none") {
      return "An H3 attention-forward patch keeps the blocks' attention — H3 Sparse can't route around it. Use plain H3 Memory Opt.";
    }
  }
  return "";
}

/** Not a block — a note. Only for plain `memory`: an H3 attention-forward patch keeps the
 * blocks' attention (its QKV-streaming half yields), while the optimizer's MLP / FinalLayer /
 * embedding savings still stack on top. `memory_sparse` is blocked outright with a forward
 * patch, so it never reaches here. "" when there's nothing to note. */
export function h3OptimizerOverlapNote(state: MinimaxState, key: string): string {
  if (key !== "memory" || !state.attnForward || state.attnForward === "none") return "";
  return "The H3 forward patch keeps the blocks' attention — the optimizer still adds its MLP / FinalLayer / embedding savings on top.";
}

/** Why an attention-backend option is greyed out, or "" if it's fine. Shown inline, never hidden. */
export function attnBackendBlockedReason(state: MinimaxState, key: string): string {
  if (key === "none" || key === "sage") return "";
  if (state.turboMode === "larryvrh" && (key === "solattn_kijai" || key === "sla")) {
    return "Turbo LoRA (larryvrh) needs dense attention — its 4 steps leave no room for sparse-approximation error to average out.";
  }
  if (state.turboMode === "lightx2v" && key !== "sla") {
    return "SLA Turbo (lightx2v) is a LoRA distilled against the SLA kernel — it gives no speedup and isn't validated without SLA attention.";
  }
  return "";
}

/** Why an attention-forward option is greyed out, or "" if it's fine.
 *
 * Node `0876abc` (2026-08-27): the CK/SolAttn/SLA gate that used to live here had the
 * reasoning backwards. MemEff Sage replaces `blocks[i].attn.forward`; an override-based
 * backend writes `optimized_attention_override`, which only the *stock* forward reads — so
 * when both are on it's the BACKEND that stops reaching the transformer blocks, not the
 * forward patch (and the forward patch is the faster of the two). Both are legal now; the
 * panel shows an overlap note instead (see `attnForwardOverlapNote`). The only real block
 * left is a 4-step turbo schedule with a sparse forward kernel. */
export function attnForwardBlockedReason(state: MinimaxState, key: string): string {
  const f = ATTN_FORWARDS.find((x) => x.key === key);
  if (!f || key === "none") return "";
  if (state.turboMode === "larryvrh" && !f.dense) {
    return "Turbo LoRA (larryvrh) runs 4 steps — a sparse forward kernel's approximation error is too large to absorb there.";
  }
  return "";
}

/** Not a block — a hint. When an override-based backend (CK / SolAttn kijai / SLA) is on
 * *and* a forward patch is selected, the forward patch replaces the blocks' own attention,
 * so the backend only ends up applying outside the transformer blocks (text refiner,
 * cross-attention). Both still run; this just says what the overlap means. "" when there's
 * nothing to note. */
export function attnForwardOverlapNote(state: MinimaxState, key: string): string {
  if (!key || key === "none") return "";
  if (state.attnBackend === "ck" || state.attnBackend === "solattn_kijai" || state.attnBackend === "sla") {
    const name = ATTN_BACKENDS.find((b) => b.key === state.attnBackend)?.label || state.attnBackend;
    return `${name} only applies outside the transformer blocks here — this forward patch replaces the blocks' own attention.`;
  }
  return "";
}

/** Why a block-cache option is greyed out, or "" if it's fine. */
export function blockCacheBlockedReason(state: MinimaxState, key: string): string {
  if (key === "none") return "";
  if (state.turboMode === "larryvrh" || state.turboMode === "lightx2v" || state.turboMode === "pdd") {
    return "A turbo schedule is only a handful of steps — it never reaches the threshold these caches reuse steps at.";
  }
  return "";
}

/**
 * One-time conversion from the old accelMode + scattered attention/cache booleans into the
 * new axis fields, so saved workflows don't reset. SLA is given priority when multiple old
 * backends were on at once, since it was the one silently winning before this port (bug ①
 * in SPEC_MINIMAX_H3_PIPELINE_AXES.md). Mutates `saved` in place; call before defaultState()
 * reads turboMode/attnBackend/etc. off it. Guarded by pipelineMigrated so it only ever runs once.
 */
export function migratePipelineState(saved: Partial<MinimaxState> & Record<string, any>): void {
  // A workflow saved with the retired H3 Cache pack still names it — clamp on every load.
  if (saved.blockCache === "h3cache") saved.blockCache = "none";
  if (saved.pipelineMigrated) return;

  if (saved.turboMode == null) {
    saved.turboMode = saved.accelMode === "turbo" ? "larryvrh" : "none";
  }
  if (saved.useSpectrum == null) {
    saved.useSpectrum = saved.accelMode === "spectrum" ? true : !!saved.useSpectrum;
  }
  if (saved.attnBackend == null) {
    // Node `0876abc`: the backend a run was actually configured with wins. SLA was its own
    // checkbox alongside the others in the old UI, so mapping it first here would take the
    // slot away from the backend the user picked — and the old attnForward gate then took
    // the H3 forward patch down with it. SLA is only adopted when nothing else claimed it.
    if (saved.accelMode === "solattn") saved.attnBackend = "solattn_kijai";
    else if (saved.useCkAttention) saved.attnBackend = "ck";
    else if (saved.useSageAttn) saved.attnBackend = "sage";
    else if (saved.useSlaAttention) saved.attnBackend = "sla";
    else saved.attnBackend = "none";
  }
  if (saved.attnForward == null) {
    saved.attnForward = saved.useMemEffSage ? "memeff_sage" : "none";
  }
  if (saved.blockCache == null) {
    // The old `useCache` mapped to the H3 Cache pack, retired 2026-09-11 (broke every H3
    // render on ComfyUI 0.35+). FirstBlockCache is the only survivor.
    saved.blockCache = saved.useFirstBlockCache ? "fbcache" : "none";
  }
  saved.pipelineMigrated = true;
}

export const UPSCALE_MODES = [
  { key: "none", label: "None" },
  { key: "model", label: "Upscale Model" },
  { key: "rtx", label: "RTX VSR" },
  { key: "flashvsr", label: "FlashVSR VSR" },
  { key: "recavsr",  label: "ReCaVSR" },
  { key: "relayvsr", label: "RelayVSR" },
  { key: "taomate",  label: "TaoMate-RefVSR" },
];
// TaoMate-RefVSR runs the whole clip at once: the biggest load (MP of the padded output for a 10 s clip) a 16GB card took
export const TAOMATE_MAX_MP = 2.7;
// FlashVSRInitPipe's own combo choices (lihaoyun6/ComfyUI-FlashVSR_Ultra_Fast) — read straight
// off /object_info/FlashVSRInitPipe, not guessed.
export const FLASHVSR_MODELS = ["FlashVSR", "FlashVSR-v1.1"];
// ReCaVSR (PedroMarinhoDev/ComfyUI-ReCaVSR) — the combo choices of ReCaVSRUpscale, read straight off
// /object_info/ReCaVSRUpscale. RelayVSR needs no list: its nodes are ComfyUI core and take no options here.
export const RECAVSR_COLOR_FIX = ["none", "adain", "wavelet"];
export const RECAVSR_DECODERS  = ["flashdecoder", "vae"];
export const RECAVSR_KERNELS   = ["fast", "exact"];
export const RECAVSR_ENCODERS  = ["auto", "hevc nvenc", "h264 nvenc", "h264"];
export const FLASHVSR_MODES = ["tiny", "tiny-long", "full"];

export const CONTINUITY_MODES = [
  { key: "none", label: "None", hint: "nothing is handed between clips — each one is made from its prompt, on the run's own model; only the common prompt keeps them consistent" },
  {
    key: "onetake",
    label: "One-Take (latent)",
    hint: "each clip's sampled latent tail feeds straight into the next clip's head — no VAE round trip, and the run's own mode (including Reference) carries on unchanged",
    refHint: "each clip's sampled latent tail feeds straight into the next clip's head — reference images keep conditioning every clip, unlike Last Frame Chain which drops them after the first",
  },
  { key: "reference", label: "Reference", refOnly: true, hint: "every clip re-uses the same reference images — the mode carries on unchanged" },
  {
    key: "lastframe",
    label: "Last Frame Chain",
    hint: "each clip starts from the previous clip's final frame",
    refHint: "clips after the first start from the previous clip's final frame (rendered by FL2VA, so the reference images shape the first clip only — the common prompt carries the rest)",
  },
] as const;

const isSet = (v: string | undefined) => !!v && v !== "none";

export function modelAvailability(state: MinimaxState) {
  return {
    fl: isSet(state.unetFirstLast),
    ref: isSet(state.unetReference),
    clip: isSet(state.clipName),
    vaeVideo: isSet(state.vaeVideo),
    vaeAudio: isSet(state.vaeAudio),
  };
}

export function configIssues(state: MinimaxState) {
  const a = modelAvailability(state);
  const missing: string[] = [];
  if (!a.fl && !a.ref) missing.push("a UNET (First/Last or Reference)");
  if (!a.clip) missing.push("the text encoder");
  if (!a.vaeVideo) missing.push("the video VAE");
  if (!a.vaeAudio) missing.push("the audio VAE");
  return missing;
}

export function generationModesFor(state: MinimaxState) {
  const a = modelAvailability(state);
  return GENERATION_MODES.map((m) => {
    if (m.key === "postprocess") {
      // No UNET/CLIP/VAE requirement at all — every step (Deblur/Denoise/Upscale/Skin
      // Retouch/Grain/Interpolate/Resize) is a standalone TJ_NODE/ComfyUI-core node chain, not
      // the H3 sampler pipeline. Availability of the individual step nodes is checked at run
      // time (buildPostprocessGraph throws a clear per-step error), same as every other
      // optional-node-gated feature here.
      return { ...m, enabled: true, reason: "" };
    }
    if (m.key === "facerefine") {
      // on RunningHub the models are the RunningHub file names, not this computer's list: nothing to gate here (Generate checks)
      if (isCloud()) return { ...m, enabled: true, reason: "" };
      // Uses MiniMaxH3ReferenceToVideo's conditioning shape either way; the Reference UNET
      // is only required when NOT running Face Refine's own separate model set.
      const needsMainRef = !state.frUseCustomModel;
      const ok = (needsMainRef ? a.ref : true) && faceRefineReady(state);
      const missing = [...(needsMainRef && !a.ref ? ["the Reference UNET"] : []), ...faceRefineMissing(state)];
      return { ...m, enabled: ok, reason: ok ? "" : `Set these in ⚙ Settings — FaceRefine Model (missing: ${missing.join(", ")})` };
    }
    const ok = m.key === "reference" ? a.ref : a.fl;
    return { ...m, enabled: ok, reason: ok ? "" : `Set the ${m.key === "reference" ? "Reference" : "First/Last"} UNET in ⚙ Settings → Models` };
  });
}

export function continuityModesFor(generationMode: string, state?: MinimaxState) {
  const isRef = (generationMode || "t2v") === "reference";
  const a = state ? modelAvailability(state) : { fl: true, ref: true };
  const need: Record<string, "fl" | "ref" | null> = { lastframe: "fl", reference: "ref", none: null, onetake: null };
  return CONTINUITY_MODES.map((m: any) => {
    if (m.refOnly && !isRef) {
      return { key: m.key, label: m.label, hint: m.hint, disabled: true, reason: "Only available in Reference mode" };
    }
    const k = need[m.key];
    const ok = !k || (a as any)[k];
    return {
      key: m.key,
      label: m.label,
      hint: isRef && m.refHint ? m.refHint : m.hint,
      disabled: !ok,
      reason: ok ? "" : `Needs the ${k === "ref" ? "Reference" : "First/Last"} UNET — set it in ⚙ Settings → Models`,
    };
  });
}

export function activePrompts(state: MinimaxState) {
  const list = state.prompts || [{ text: "", firstFrame: "", enabled: true }];
  return list.map((p, i) => ({ p, i })).filter(({ p }) => promptEnabled(p));
}

export const ONE_TAKE_OVERLAP_FRAMES = 39;

export function clipPlan(state: MinimaxState) {
  const frames = state.clipFrames ?? 192;
  const clipSec = framesToSeconds(frames);
  const total = Math.max(1, (state.prompts || [{ text: "" }]).length);
  const count = Math.max(0, activePrompts(state).length);
  const avg = state.avgMinutesPerClip ?? 13;
  const actualSeconds = activePrompts(state).reduce((sum, { i }) => sum + clipSecondsFor(state, i), 0);

  // One-Take + auto-stitch: the finished result isn't `count` clips end-to-end — each clip
  // after the first shares `overlap` seconds with the previous one, and the auto-stitch step
  // trims that overlap out. Same formula as the real stitch (view.ts's onetake-finish handler
  // and galleryOverlay.ts's manual Stitch), kept here too so the estimate shown before a run
  // matches what actually gets saved.
  const isOneTakeStitched = state.continuityMode === "onetake" && state.oneTakeAutoStitch !== false;
  const overlapSec = framesToSeconds(alignFrameCount(ONE_TAKE_OVERLAP_FRAMES));
  const stitchedSeconds = count > 1 ? actualSeconds - (count - 1) * overlapSec : actualSeconds;

  return { count, clipSec, actualSeconds, isOneTakeStitched, stitchedSeconds, estimateMinutes: count * avg, promptCount: total };
}

export function formatDuration(minutes: number) {
  if (!isFinite(minutes) || minutes <= 0) return "—";
  const h = Math.floor(minutes / 60),
    m = Math.round(minutes % 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function formatClock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    sec = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

/**
 * A saved asset reference, cleaned: { project, ids, first, last } with real numbers, or null when it
 * points at nothing. Reference mode uses project OR ids, First/Last mode uses first / last.
 */
export function normalizeAssetRef(r: any): AssetRef | null {
  if (!r || typeof r !== "object") return null;
  const id = (v: any) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
  const out = {
    project: id(r.project),
    ids: Array.isArray(r.ids) ? (r.ids.map(id).filter(Boolean) as number[]).slice(0, 15) : [],
    first: id(r.first),
    last: id(r.last),
  };
  return out.project || out.ids.length || out.first || out.last ? out : null;
}

export const promptText = (p: PromptEntry | string) => (typeof p === "string" ? p : p?.text || "");
export const promptEnabled = (p: PromptEntry | string) => (typeof p === "string" ? true : p?.enabled !== false);
export const promptFirstFrame = (p: PromptEntry | string) => (typeof p === "string" ? "" : p?.firstFrame || "");
export const promptOverrides = (p: PromptEntry | string | undefined): boolean => typeof p !== "string" && !!p?.override;

export interface ClipAssets {
  own: boolean; // true = this clip's own set (from the prompt entry), false = the common set
  assetRef: AssetRef | null;
  refImages: string[];
  refImagesMp: number[];
  refVideos: MinimaxState["refVideos"];
  refAudios: MinimaxState["refAudios"];
  lastFrame: string;
}

/** Single resolver for "what does this clip actually render with" — the render loop, the
 * Prompt Edit attachment area (which Enhance's vision step also reads from, so vision and
 * rendering can never disagree about which images a clip used), and saved metadata all go
 * through this. All-or-nothing per SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §1. */
/** First/Last with the Asset Library as the source: the file frames are not used (node 1e46dc7). */
export function flLibrarySource(state: MinimaxState): boolean {
  return state.generationMode === "firstlast" && state.refSource === "library";
}

export function clipAssets(state: MinimaxState, i: number): ClipAssets {
  const p = (state.prompts || [])[i];
  if (promptOverrides(p)) {
    const e = p as PromptEntry;
    return {
      own: true,
      assetRef: e.assetRef || null,
      refImages: (e.refImages || []).filter(Boolean),
      refImagesMp: e.refImagesMp || [],
      refVideos: e.refVideos || [],
      refAudios: e.refAudios || [],
      lastFrame: e.lastFrame || "",
    };
  }
  return {
    own: false,
    assetRef: state.assetRef || null,
    refImages: (state.refImages || []).filter(Boolean),
    refImagesMp: state.refImagesMp || [],
    refVideos: state.refVideos || [],
    refAudios: state.refAudios || [],
    // First/Last with the Asset Library as the source: the file frames are not used.
    lastFrame: flLibrarySource(state) ? "" : state.lastFrameImage || "",
  };
}

/** Header/footer counterpart to clipAssets() — same all-or-nothing rule (SPEC_MINIMAX_H3_
 * PER_CLIP_OVERRIDE.md §2): a clip that changed its reference images but kept the common
 * header/tail would render the previous shot's visual style and music over the new scene,
 * silently. */
export function clipFraming(state: MinimaxState, i: number): { own: boolean; header: string; footer: string } {
  const p = (state.prompts || [])[i];
  if (promptOverrides(p)) {
    const e = p as PromptEntry;
    return { own: true, header: e.header || "", footer: e.footer || "" };
  }
  return { own: false, header: state.promptHeader || "", footer: state.promptFooter || "" };
}

/** Joins each source clip's already-composed prompt (header+body+tail) with a `[Clip N]`
 * marker so a stitched result's saved prompt says where one shot ends and the next begins —
 * a blank line alone doesn't survive a later Reuse or a human re-reading the sidecar
 * (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §5). */
export function composeStitchedPrompt(clipPrompts: (string | null | undefined)[]): string {
  const parts = (clipPrompts || []).map((t) => String(t || "").trim()).filter(Boolean);
  if (parts.length <= 1) return parts[0] || "";
  return parts.map((t, i) => `[Clip ${i + 1}]\n${t}`).join("\n\n");
}

export function parseTargetSeconds(text: string): number {
  const raw = String(text || "").trim().toLowerCase();
  if (!raw) return 0;
  const clock = raw.match(/^(\d+)\s*:\s*([0-5]?\d(?:\.\d+)?)$/);
  if (clock) return +clock[1] * 60 + +clock[2];
  const min = raw.match(/(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes|분)/);
  const sec = raw.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds|초)/);
  if (min || sec) return (min ? +min[1] * 60 : 0) + (sec ? +sec[1] : 0);
  const plain = raw.match(/^(\d+(?:\.\d+)?)$/);
  return plain ? +plain[1] : 0;
}

export function evenBreaks(count: number, groups: number): number[] {
  const n = Math.max(1, Math.min(groups || 1, count));
  const per = Math.ceil(count / n);
  const b: number[] = [];
  for (let i = per; i < count; i += per) b.push(i);
  return b;
}

export function groupShotsWithBreaks(shots: string[], groups: number, breaks?: number[]) {
  if (!shots.length) return [];
  if (breaks && breaks.length) {
    const cuts = [...new Set(breaks)].filter((i) => i > 0 && i < shots.length).sort((a, b) => a - b);
    const out: string[][] = [];
    let prev = 0;
    for (const c of cuts) {
      out.push(shots.slice(prev, c));
      prev = c;
    }
    out.push(shots.slice(prev));
    return out.map((g) => rebaseShots(g.join("\n\n")));
  }
  return groupShots(shots, groups);
}

export const IMAGE_BRIEF_MODES = [
  { key: "fl", label: "First/Last (max 2)", max: 2, hint: "image 1 = the starting frame, image 2 = the ending frame — write the brief as a first/last-frame shot" },
  { key: "ref", label: "Reference (max 9)", max: 9, hint: "each image is a <Picture N> reference, in upload order" },
];
export function imageBriefMax(mode: string) {
  return (IMAGE_BRIEF_MODES.find((m) => m.key === mode) || IMAGE_BRIEF_MODES[1]).max;
}

export function composeClipPrompt(state: MinimaxState, i: number) {
  const list = state.prompts || [];
  let body = "";
  for (let k = Math.min(i, list.length - 1); k >= 0; k--) {
    const t = promptText(list[k]).trim();
    if (t) {
      body = t;
      break;
    }
  }
  const { header, footer } = clipFraming(state, i);
  return [header, body, footer, loraTriggers(state), state.promptSuffix]
    .map((s) => (s || "").trim())
    .filter(Boolean)
    .join("\n\n");
}

export interface AgentJob {
  mode: "t2va" | "fl2va" | "ref2va";
  preset: string | null;
  durationSeconds: number;
  megapixels: number;
  aspect: string;
  seed: number | null;
  prompt: string;
  refImages?: string[];
  firstFrame?: string | null;
  lastFrame?: string | null;
  unetFirstLast?: string;
  unetReference?: string;
  loras?: { name: string; strength: number }[];
}

// The Hermes agent's render-queue layout (~/.hermes/render-queue/{inputs,outputs,archive}/) —
// the user drops matching local image files into inputs/ by filename, so a job file's
// refImages/firstFrame/lastFrame have to point there, not at this studio's own filenames.
export const AGENT_INPUTS_DIR = "/Users/hermes/.hermes/render-queue/inputs/";
function agentInputPath(filename: string | null | undefined): string | null {
  if (!filename) return null;
  const base = String(filename).split(/[/\\]/).pop() || filename;
  return AGENT_INPUTS_DIR + base;
}

/** Exports one clip's `job` object for the Hermes agent (the inner object of its
 * `{tool:"h3", job:{...}, target:"..."}` job files) — mode/preset/duration/megapixels/aspect/
 * seed/prompt/refImages/firstFrame/lastFrame/loras. Mirrors the exact per-clip resolution the
 * render loop (view.ts's runGenerate) does: clipAssets() for the §1 override, then the
 * always-on per-clip first-frame override (promptFirstFrame) on top, which forces firstlast
 * mode regardless of the panel's generationMode. `refImages`/`firstFrame`/`lastFrame` here are
 * rewritten to ~/.hermes/render-queue/inputs/<filename> (agentInputPath()) — same basename as
 * this studio's own file, but pointed at the agent's own input folder, where the user places a
 * matching local copy before running the job. */
export function buildAgentJob(state: MinimaxState, i: number, presetName: string | null = null): AgentJob {
  const isRef = state.generationMode === "reference";
  const assets = clipAssets(state, i);
  let firstFrame: string | null = isRef ? null : state.firstFrameImage || null;
  let refImages: string[] = assets.refImages;
  const override = promptFirstFrame((state.prompts || [])[i]);
  let overridden = false;
  if (override) {
    firstFrame = override;
    refImages = [];
    overridden = true;
  }
  const lastFrame = assets.lastFrame || state.lastFrameImage || null;
  const modeForClip = overridden ? "firstlast" : state.generationMode || "t2v";
  const mode: AgentJob["mode"] = modeForClip === "reference" ? "ref2va" : modeForClip === "firstlast" ? "fl2va" : "t2va";
  const seed = state.seedPerClip ? ((state.seed ?? 0) + i) % Number.MAX_SAFE_INTEGER : state.seed ?? 0;

  const job: AgentJob = {
    mode,
    preset: presetName,
    durationSeconds: clipSecondsFor(state, i),
    megapixels: state.megapixels,
    aspect: state.aspect,
    seed: state.seedMode === "randomize" ? null : seed,
    prompt: composeClipPrompt(state, i),
  };
  if (mode === "ref2va") job.refImages = refImages.map((f) => agentInputPath(f)!).filter(Boolean);
  if (mode === "fl2va") {
    job.firstFrame = agentInputPath(firstFrame);
    job.lastFrame = agentInputPath(lastFrame);
  }
  if (state.unetFirstLast) job.unetFirstLast = state.unetFirstLast;
  if (state.unetReference) job.unetReference = state.unetReference;
  const loras = (state.loras || [])
    .filter((l) => l && l.enabled !== false && l.name && l.name !== "none")
    .map((l) => ({ name: l.name, strength: l.strength ?? 1.0 }));
  if (loras.length) job.loras = loras;
  return job;
}

export function loraTriggers(state: MinimaxState) {
  return (state.loras || [])
    .filter((l) => l && l.enabled !== false && l.name && l.name !== "none" && l.triggerWord)
    .map((l) => String(l.triggerWord).trim())
    .filter(Boolean)
    .join(", ");
}

export function parseBrief(text: string) {
  // The brief model ends with an audio section in two styles: simple ("Ambient sound:" /
  // "Music:") and structured ("overall_soundscape:" / "non_diegetic_music:", sometimes
  // markdown-bolded or hyphenated). Match both + the underscore/hyphen spellings it emits.
  // SPEC_MINIMAX_H3_ENHANCE_APPLY_MODES.md §2.
  const TAIL_RE = /^[ \t>*_-]*(?:Ambient[ _]?sound|Ambience|Sound(?:[ _]?design|scape)?|Music|Soundtrack|Score|overall[ _]?soundscape|non[ _-]?diegetic[ _]?music|diegetic[ _]?sound|SFX|Foley|Audio|배경음|음악|사운드|효과음)[ \t_*]*:/i;
  // The model often echoes its own instructions / vision analysis at the end of a block —
  // drop everything from the first such line to the end. `Image N:` is bracketed-safe;
  // bare `Picture N:` is deliberately NOT matched (retention_analysis uses `<Picture N>:`).
  // The structured audio labels of the H3 brief: the one reliable sign that the tail starts; a shot's own
  // "Audio:" / "Music:" line must not cut the last shot short.
  const STRUCT_TAIL_RE = /^[ \t>*_#-]*(?:overall[ _]?soundscape|non[ _-]?diegetic[ _]?music)[ \t_*]*:/i;
  const ECHO_RE = /^[ \t>*_-]*(?:Target duration|Write exactly|The following images?|USER REQUEST|Structure:|Output ONLY|Refer to media|Image \d+\s*:)/i;
  // A model sometimes writes the marker on the same line as the sentence before it ("... with no cuts. [Shot 1] A wide shot"),
  // which is what the One-Take rules ask for ("The entire clip is a single uninterrupted shot ..."): a marker that follows
  // the end of a sentence starts its own line, so the shots and the header are still told apart.
  const raw = String(text || "").trim().replace(/([.!?:])[ \t]+(\[{1,2}[ \t]*(?:Shot|SHOT|shot|샷)[ \t]*\d+\])/g, "$1\n$2");
  if (!raw) return { header: "", shots: [] as string[], footer: "" };

  const starts: number[] = [];
  let m: RegExpExecArray | null;
  SHOT_LINE_RE.lastIndex = 0;
  while ((m = SHOT_LINE_RE.exec(raw)) !== null) starts.push(m.index);

  if (!starts.length) {
    const parts = raw
      .split(/^\s*-{3,}\s*$/m)
      .map((s) => s.trim())
      .filter(Boolean);
    return parts.length > 1 ? { header: "", shots: parts, footer: "" } : { header: "", shots: [raw], footer: "" };
  }

  const header = raw.slice(0, starts[0]).trim();
  const blocks = starts.map((s, i) => raw.slice(s, i + 1 < starts.length ? starts[i + 1] : undefined).trim());

  let footer = "";
  const last = blocks[blocks.length - 1];
  const lines = last.split("\n");
  let cut = -1;
  for (let i = 1; i < lines.length; i++) {
    if (STRUCT_TAIL_RE.test(lines[i])) {
      cut = i;
      break;
    }
  }
  if (cut < 0)
    for (let i = 1; i < lines.length; i++) {
      if (TAIL_RE.test(lines[i])) {
        cut = i;
        break;
      }
    }
  if (cut > 0) {
    blocks[blocks.length - 1] = lines.slice(0, cut).join("\n").trim();
    footer = lines.slice(cut).join("\n").trim();
  }
  const stripEcho = (s: string) => {
    const ls = s.split("\n");
    const cutAt = ls.findIndex((l) => ECHO_RE.test(l));
    return (cutAt >= 0 ? ls.slice(0, cutAt) : ls).join("\n").trim();
  };
  return {
    header: stripEcho(header),
    shots: blocks.map(stripEcho).filter(Boolean),
    footer: stripEcho(footer),
  };
}

export function groupShots(shots: string[], groups: number) {
  if (!shots.length) return [];
  const n = Math.max(1, Math.min(groups || 1, shots.length));
  const per = Math.ceil(shots.length / n);
  const out: string[] = [];
  for (let i = 0; i < shots.length; i += per) out.push(rebaseShots(shots.slice(i, i + per).join("\n\n")));
  return out;
}

export function loadState(): Partial<MinimaxState> {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || "{}");
  } catch {
    return {};
  }
}
export function saveState(s: MinimaxState) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(s));
  } catch {}
}

export function defaultState(saved: Partial<MinimaxState> = {}): MinimaxState {
  migratePipelineState(saved as any);
  return {
    unetFirstLast: saved.unetFirstLast || "",
    unetReference: saved.unetReference || "",
    clipName: saved.clipName || "",
    vaeVideo: saved.vaeVideo || "",
    videoDecoder: saved.videoDecoder || "",
    vaeAudio: saved.vaeAudio || "",
    turboLora: saved.turboLora || "",
    turboLoraReference: saved.turboLoraReference || "",
    turboLoraStrength: saved.turboLoraStrength ?? 1.0,
    turboLoraLowVram: saved.turboLoraLowVram ?? false,
    upscaleModel: saved.upscaleModel || "",
    targetLength: saved.targetLength || "",
    refineIncludeImages: !!saved.refineIncludeImages,
    galleryPageSize: saved.galleryPageSize ?? 50,   // rows per "Load more" in the H3 galleries and the video picker
    audioLock: saved.audioLock ?? false,
    lockAudioFile: saved.lockAudioFile || "",
    audioLockMode: saved.audioLockMode || "lock",
    audioLockStrength: saved.audioLockStrength ?? 0.5,
    audioLockFit: saved.audioLockFit || "pad_silence",
    audioLockTrimStart: saved.audioLockTrimStart ?? 0,
    audioLockTrimEnd: saved.audioLockTrimEnd ?? 0,
    loras: Array.isArray(saved.loras)
      ? saved.loras.map((l) => ({ name: l.name || "none", strength: l.strength ?? 1.0, triggerWord: l.triggerWord || "", enabled: l.enabled !== false }))
      : [],
    // "Upscale by LTX 2.5" is no longer a mode of its own: it lives in Postprocess → C. Upscale
    generationMode: saved.generationMode === "ltxupscale" ? "postprocess" : (saved.generationMode || "t2v"),

    // ── LTX 2.5 Upscale mode ────────────────────────────────────────────────
    ltxSource: saved.ltxSource || "",
    ltxSourceKind: saved.ltxSourceKind || "gallery",
    ltxSourceMeta: saved.ltxSourceMeta || null,
    ltxPrompt: saved.ltxPrompt || "",
    ltxNegPrompt: saved.ltxNegPrompt || "bad anatomy, inconsistent look, low resolution,",
    ltxSteps: saved.ltxSteps ?? 4,
    ltxDenoise: saved.ltxDenoise ?? 0.15,
    ltxSampler: saved.ltxSampler || "euler_ancestral",
    ltxScheduler: saved.ltxScheduler || "simple",
    ltxSegmentMode: saved.ltxSegmentMode === "count" ? "count" : "seconds",
    ltxSegmentSeconds: saved.ltxSegmentSeconds ?? 5,
    ltxSegmentCount: saved.ltxSegmentCount ?? 2,
    _ltxRelay: saved._ltxRelay || null,
    ltxLoras: Array.isArray(saved.ltxLoras)
      ? saved.ltxLoras.map((l) => ({ name: l.name || "none", strength: l.strength ?? 1.0, enabled: l.enabled !== false }))
      : [],
    ltxUnet: saved.ltxUnet || "",
    ltxLatentUpscaler: saved.ltxLatentUpscaler || "",
    ltxClip: saved.ltxClip || "",
    ltxVaeVideo: saved.ltxVaeVideo || "",
    ltxVaeAudio: saved.ltxVaeAudio || "",
    ltxTinyVae: saved.ltxTinyVae || "",
    ltxPreviewEnabled: saved.ltxPreviewEnabled ?? true,
    ltxPreviewFrames: saved.ltxPreviewFrames ?? 8,
    ltxPreviewFps: saved.ltxPreviewFps ?? 12,
    ltxPreviewMaxRes: saved.ltxPreviewMaxRes ?? 512,
    ltxPreviewQuality: saved.ltxPreviewQuality ?? 85,
    ltxVisionBackend: saved.ltxVisionBackend || "native",
    ltxVisionClip: saved.ltxVisionClip || "",
    ltxLlamaModel: saved.ltxLlamaModel || "",
    ltxLlamaMmproj: saved.ltxLlamaMmproj || "none",
    ltxVisionOrModel: saved.ltxVisionOrModel || "",
    ltxLlmPrompt: saved.ltxLlmPrompt || LTX_UPSCALE_LLM_PROMPT,
    ltxConvertPrompt: saved.ltxConvertPrompt || LTX_CONVERT_LLM_PROMPT,

    // ── H3 Face Refine mode ─────────────────────────────────────────────────
    frSource: saved.frSource || "",
    frSourceKind: saved.frSourceKind || "gallery",
    frSourceMeta: saved.frSourceMeta || null,
    frPrompt: saved.frPrompt || "",
    frSelect: saved.frSelect || "largest_face",
    frSelectIndex: saved.frSelectIndex ?? 0,
    frStart: saved.frStart || 0,
    frLength: saved.frLength || 0,
    frClick: saved.frClick || null,
    frConfidence: saved.frConfidence ?? 0.35,
    frConfirmedPick: saved.frConfirmedPick || "",
    frChainPicks: Array.isArray(saved.frChainPicks) ? saved.frChainPicks.slice() : [],
    frCutDetection: saved.frCutDetection ?? false,
    frCutThreshold: saved.frCutThreshold ?? 3.0,
    frIdentityTrack: saved.frIdentityTrack ?? true,
    // Force-migrate the old stock default (0.28, too low to ever reject a false identity
    // match — SPEC_MINIMAX_H3_FACE_REFINE.md §19/§20) forward to 0.45.
    frIdentityThreshold: saved.frIdentityThreshold === 0.28 ? 0.45 : (saved.frIdentityThreshold ?? 0.45),
    frIdentityModel: saved.frIdentityModel || "insightface",
    frCropFactor: saved.frCropFactor ?? 2.5,
    frCanvasMode: saved.frCanvasMode || "auto_capped_768",
    frCanvasWidth: saved.frCanvasWidth ?? 768,
    frCanvasHeight: saved.frCanvasHeight ?? 768,
    frSmoothWindow: saved.frSmoothWindow ?? 21,
    // One strength for every frame. The old per-size multipliers (large face x0.35) left mid-size faces half
    // denoised and broken, so they are gone; an old saved 0.40 (the former default) moves to the new default.
    frDenoise: (saved.frDefaults === 2 || saved.frDenoise !== 0.4 ? saved.frDenoise : null) ?? 0.30,
    frDefaults: 2,
    frSteps: saved.frSteps ?? 8,
    frSampler: saved.frSampler || "euler",
    frScheduler: saved.frScheduler || "simple",
    frPasteRegion: saved.frPasteRegion || "face_only",
    frBlend: saved.frBlend ?? 1.0,
    frUndetected: saved.frUndetected || "fade_out",
    faceDetector: saved.faceDetector || "",
    faceFallbackDetector: saved.faceFallbackDetector || "none",
    faceSamModel: saved.faceSamModel || "none",
    faceIdentityClipVision: saved.faceIdentityClipVision || "none",
    frUseCustomModel: saved.frUseCustomModel ?? false,
    frUnet: saved.frUnet || "",
    frClip: saved.frClip || "",
    frLoras: Array.isArray(saved.frLoras)
      ? saved.frLoras.map((l) => ({ name: l.name || "none", strength: l.strength ?? 1.0, enabled: l.enabled !== false }))
      : [],
    frTurboMode: saved.frTurboMode || "none",
    // The same choices as the main Turbo section, kept apart so Face Refine never changes the main render's.
    frPddFile: saved.frPddFile || "none",
    frPddNfe: String(saved.frPddNfe ?? "8"),
    frPddLoraStrength: saved.frPddLoraStrength ?? 1.0,
    frTurboLora: saved.frTurboLora || "none",
    frTurboLoraStrength: saved.frTurboLoraStrength ?? 1.0,
    frTurboSteps: saved.frTurboSteps ?? 4,
    frTurboLoraLowVram: !!saved.frTurboLoraLowVram,
    frSlaTurboLora: saved.frSlaTurboLora || "none",
    frSlaTurboStrength: saved.frSlaTurboStrength ?? 1.0,
    frSlaTurboSteps: saved.frSlaTurboSteps ?? 6,

    accelMode: saved.accelMode || "solattn",
    upscaleMode: saved.upscaleMode || "none",
    deblurStrength: saved.deblurStrength || "none",
    saveUnprocessed: !!saved.saveUnprocessed,
    continuityMode: saved.continuityMode || "onetake",
    oneTakeLockAudio: saved.oneTakeLockAudio ?? false,
    oneTakeAutoStitch: saved.oneTakeAutoStitch ?? true,
    oneTakeLlm: saved.oneTakeLlm ?? false,   // Prompt Write / Refine follow the ONE_TAKE guide while Continuity is One-Take
    oneTakeAudioOverride: !!saved.oneTakeAudioOverride,
    aspect: saved.aspect || "9:16 Portrait",
    megapixels: saved.megapixels ?? 1.0,
    hiresFinish: !!saved.hiresFinish,
    autoPrompt: !!saved.autoPrompt,   // write every clip's prompt with the LLM right before Generate
    hiresUpscaler: ((saved.hiresUpscaler as string) === "tiled" || (saved.hiresUpscaler as string) === "kimchy") ? "tiled" : "h3",   // 7+1 stage 2: h3 = H3 Latent Up Scaler, tiled = H3 Latent Upscale Tiled (TJ)
    hiresTiledStartMp: saved.hiresTiledStartMp ?? (saved as any).hiresKimStartMp ?? 0.5,   // each 7+1 upscaler remembers its own Start / Final MP
    hiresTiledFinalMp: saved.hiresTiledFinalMp ?? (saved as any).hiresKimFinalMp ?? 2.0,
    hiresLastFixed: !!saved.hiresLastFixed,   // last step on the fixed model below instead of the generation model
    hiresLastModel: saved.hiresLastModel || "",
    hiresNoOpt: !!saved.hiresNoOpt,   // last step runs without H3 Memory Optimization / Sol-Attn
    hiresStartMp: saved.hiresStartMp ?? 0.7,
    hiresFinalMp: saved.hiresFinalMp ?? 1.6,
    hiresChunkRows: saved.hiresChunkRows ?? 2048,   // H3 Memory Optimization "Activation chunk rows" of the Split Sigma last step
    hiresUpscaleDim: (saved as any).hiresUpscaleDim === "2d" ? "2d" : "3d",   // H3 Latent Up Scaler model family: 3d (default) or 2d
    hiresHighSteps: saved.hiresHighSteps ?? (saved.hiresSplitStep != null ? Math.max(1, 8 - saved.hiresSplitStep) : 1),
    hiresSplitStep: saved.hiresSplitStep ?? 7,   // Split Sigma: how many of the 8 turbo steps run small before the latent upscale (H3 Latent Upscaler only; 7 is recommended)
    clipFrames: saved.clipFrames ?? DEFAULT_FRAMES,
    clipLengthCustom: !!saved.clipLengthCustom,
    clipLengthCustomSec: saved.clipLengthCustomSec ?? framesToSeconds(saved.clipFrames ?? DEFAULT_FRAMES),
    totalSeconds: saved.totalSeconds ?? 8,
    trimLastClip: saved.trimLastClip ?? false,
    avgMinutesPerClip: saved.avgMinutesPerClip ?? 13,
    unloadBetweenClips: saved.unloadBetweenClips ?? true,
    prompts: (Array.isArray(saved.prompts) && saved.prompts.length ? saved.prompts : [{ text: "", firstFrame: "", enabled: true }]).map((p: any) =>
      typeof p === "string"
        ? { text: p, firstFrame: "", enabled: true, override: false, refImages: [], refImagesMp: [], lastFrame: "", refVideos: [], refAudios: [], assetRef: null, refSource: "files" as const, header: "", footer: "", timeOverride: false, timeSec: 0 }
        : {
            text: p?.text || "", firstFrame: p?.firstFrame || "", enabled: p?.enabled !== false,
            override: !!p?.override,
            refImages: Array.isArray(p?.refImages) ? p.refImages.slice(0, 9) : [],
            refImagesMp: Array.isArray(p?.refImagesMp) ? p.refImagesMp.slice(0, 9) : [],
            lastFrame: p?.lastFrame || "",
            refVideos: Array.isArray(p?.refVideos) ? p.refVideos.map((v: any) => ({ ...v })) : [],
            refAudios: Array.isArray(p?.refAudios) ? p.refAudios.map((a: any) => ({ ...a })) : [],
            // the clip's own library assets / project (override on only) - see clipAssets()
            assetRef: normalizeAssetRef(p?.assetRef),
            refSource: p?.refSource === "library" ? ("library" as const) : ("files" as const),
            // header/tail follow the override too - see clipFraming()
            header: p?.header || "", footer: p?.footer || "",
            // the Korean view of the clip's text / header / tail (see shared/bilingual.ts)
            ...bilingualSlots(p, ["text", "header", "footer"]),
            // this clip's own length (Prompt Edit "clip time override") - see clipFramesFor()
            timeOverride: !!p?.timeOverride,
            timeSec: Number(p?.timeSec) > 0 ? Number(p.timeSec) : 0,
          }
    ),
    promptHeader: saved.promptHeader || "",
    promptFooter: saved.promptFooter || "",
    ...bilingualSlots(saved, ["promptHeader", "promptFooter", "imgPrompt", "charSheetPrompt", "ltxPrompt", "frPrompt"]),
    promptSuffix: saved.promptSuffix || "",
    firstFrameImage: saved.firstFrameImage || null,
    lastFrameImage: saved.lastFrameImage || null,
    firstFrameMp: saved.firstFrameMp ?? 1.0,
    lastFrameMp: saved.lastFrameMp ?? 1.0,
    refImages: Array.isArray(saved.refImages) ? saved.refImages.slice(0, 9) : [],
    refImagesMp: Array.isArray(saved.refImagesMp) ? saved.refImagesMp.slice(0, 9) : [],
    refImageSize: saved.refImageSize || "match",
    // Library assets / project the whole node uses (Asset tab). When set for the current mode
    // they replace the file slots; empty = the file slots work as before.
    assetRef: normalizeAssetRef(saved.assetRef),
    turboLast: saved.turboLast || "",         // what the Turbo icon switches back on
    codecOpsd: saved.codecOpsd || null,       // CodecOPSD layer of Reference mode (codecopsd.ts); null = on
    codecLora: saved.codecLora || "",         // its LoRA, remembered for new nodes (server config)
    refMod: normalizeRefMod(saved.refMod),   // RefMod layer of Reference mode (ComfyUI-MiniMaxH3Mod)
    refSource: saved.refSource === "library" || normalizeAssetRef(saved.assetRef) ? "library" : "files",
    refVideos: Array.isArray(saved.refVideos) ? saved.refVideos.slice(0, 3).map((v) => ({ file: v.file || "", start: v.start ?? 0, end: v.end ?? 5, withAudio: v.withAudio !== false, mp: v.mp ?? 0, srcW: v.srcW ?? 0, srcH: v.srcH ?? 0 })) : [],
    refAudios: Array.isArray(saved.refAudios) ? saved.refAudios.slice(0, 3).map((a) => ({ file: a.file || "", start: a.start ?? 0, end: a.end ?? 5 })) : [],
    refTypes: { images: saved.refTypes?.images !== false, videos: saved.refTypes?.videos ?? false, audios: saved.refTypes?.audios ?? false },
    steps: saved.steps ?? 20,
    turboSteps: saved.turboSteps ?? 4,
    slaTurboLora: saved.slaTurboLora || "none",
    slaTurboStrength: saved.slaTurboStrength ?? 1.0,
    slaTurboSteps: saved.slaTurboSteps ?? 6,
    sampler: saved.sampler || "res_multistep",
    scheduler: saved.scheduler || "simple",
    denoise: saved.denoise ?? 1.0,
    seed: saved.seed ?? 0,
    seedMode: saved.seedMode || "randomize",
    seedPerClip: saved.seedPerClip ?? true,
    useCache: saved.useCache ?? true,
    useFirstBlockCache: saved.useFirstBlockCache ?? false,
    saveSubfolder: saved.saveSubfolder || "",
    filenamePrefix: saved.filenamePrefix || "MMH3",
    stitchAtEnd: saved.stitchAtEnd ?? true,
    briefImageMode: saved.briefImageMode || (saved as any).ollamaImageMode || "ref",
    visionSource: "native", // Ollama removed — always native regardless of what was saved before
    nativeVisionClip: saved.nativeVisionClip || "Qwen3\\qwen_3vl_8b_nvfp4.safetensors",
    nativeBriefClip: saved.nativeBriefClip || "LTX\\gemma4_e2b_it_bf16.safetensors",
    h3CustomBriefBase: saved.h3CustomBriefBase || "",
    h3CustomBriefModel: saved.h3CustomBriefModel || "",
    h3CustomBriefCtx: saved.h3CustomBriefCtx ?? 0,
    h3CustomVisionBase: saved.h3CustomVisionBase || "",
    h3CustomVisionModel: saved.h3CustomVisionModel || "",
    h3CustomVisionCtx: saved.h3CustomVisionCtx ?? 0,
    ltxCustomBase: saved.ltxCustomBase || "",
    ltxCustomModel: saved.ltxCustomModel || "",
    ltxCustomCtx: saved.ltxCustomCtx ?? 0,
    h3BriefBackend: saved.h3BriefBackend || (saved as any).h3LlmBackend || "native",
    h3VisionBackend: saved.h3VisionBackend || (saved as any).h3LlmBackend || "native",
    h3OrModelBrief: saved.h3OrModelBrief || (saved as any).h3OrModel || "",
    h3OrModelVision: saved.h3OrModelVision || "",
    h3LlamaVisionModel: saved.h3LlamaVisionModel || "",
    h3LlamaVisionMmproj: saved.h3LlamaVisionMmproj || "none",
    h3LlamaBriefModel: saved.h3LlamaBriefModel || "",
    // 16384, not llama.cpp's/the route's own 4096 default — H3's system prompt (guide + few-shot
    // examples) plus a real request measured 5436 tokens on its own in testing, already over
    // 4096 before generation even starts (observed failure: a silent empty result, no error).
    h3LlamaNCtx: saved.h3LlamaNCtx ?? 16000,
    h3LlamaImageMode: saved.h3LlamaImageMode === "batch" ? "batch" : "each",
    // 4096 — a real full brief (opening style + multiple [Shot N] + Ambient sound + Music) got
    // cut off mid-sentence at 2000 in testing; a truncated brief is exactly as unusable as an
    // empty one.
    h3LlamaMaxTokens: saved.h3LlamaMaxTokens ?? 4096,
    pddFile: saved.pddFile || "none",
    pddFileReference: saved.pddFileReference || "none",
    pddNfe: String(saved.pddNfe ?? "8"),
    pddLoraStrength: saved.pddLoraStrength ?? 1.0,
    // AnyFlow2 (NVIDIA): two .pt LoRAs (Text / First-Last and Reference), strength, step count (4)
    anyflowFile: (saved as any).anyflowFile || "none",
    anyflowFileReference: (saved as any).anyflowFileReference || "none",
    anyflowStrength: (saved as any).anyflowStrength ?? 1.0,
    anyflowSteps: Math.max(1, Math.round(Number((saved as any).anyflowSteps) || 4)),
    solTau: saved.solTau ?? 1.3,
    solMinTokens: saved.solMinTokens ?? 4096,
    solStart: saved.solStart ?? 0.2,
    solEnd: saved.solEnd ?? 0.9,
    specBlendWeight: saved.specBlendWeight ?? 0.5,
    specDegree: saved.specDegree ?? 1,
    specRidgeLambda: saved.specRidgeLambda ?? 0.1,
    specWindowSize: saved.specWindowSize ?? 2.0,
    specFlexWindow: saved.specFlexWindow ?? 0.75,
    specWarmupSteps: saved.specWarmupSteps ?? 1,
    specTailSteps: saved.specTailSteps ?? 1,
    specMaxHistory: saved.specMaxHistory ?? 8,
    specHistoryStore: saved.specHistoryStore || "system_ram",
    rtxScale: saved.rtxScale ?? 2.0,
    rtxQuality: saved.rtxQuality || "ULTRA",
    rtxSizeMode: saved.rtxSizeMode || "scale",
    rtxShort: saved.rtxShort ?? 1080,
    rtxLong: saved.rtxLong ?? 1920,
    rtxW: saved.rtxW ?? 1920,
    rtxH: saved.rtxH ?? 1080,
    rtxCropAnchor: saved.rtxCropAnchor || "center",
    // FlashVSR VSR — defaults match the shipped API workflow (16GB, 2x, 384 tile).
    flashvsrModel: saved.flashvsrModel || "FlashVSR-v1.1",
    flashvsrMode: saved.flashvsrMode || "tiny",
    flashvsrScale: saved.flashvsrScale ?? 2,
    flashvsrColorFix: saved.flashvsrColorFix !== false,
    flashvsrTileSize: saved.flashvsrTileSize ?? 384,
    flashvsrTileOverlap: saved.flashvsrTileOverlap ?? 32,
    flashvsrSeed: saved.flashvsrSeed ?? 42,
    flashvsrSeedMode: saved.flashvsrSeedMode || "fixed",
    // ReCaVSR — every option of ReCaVSRUpscale is exposed. Scale 4 is what the model was trained for (2 and 1.5 are
    // the reference's other settings); the default is 2 for a 16GB card.
    recavsrScale:     saved.recavsrScale     ?? 2,
    recavsrColorFix:  saved.recavsrColorFix  || "wavelet",
    recavsrSeed:      saved.recavsrSeed      ?? 42,
    recavsrDecoder:   saved.recavsrDecoder   || "flashdecoder",
    recavsrKernels:   saved.recavsrKernels   || "fast",
    recavsrKvOffload: saved.recavsrKvOffload === true,
    recavsrEncoder:   saved.recavsrEncoder   || "auto",
    // The model files of ReCaVSR / RelayVSR are picked in Settings -> UpScale Model (and kept in the config file).
    recavsrTransformer: saved.recavsrTransformer || "",
    recavsrVae:         saved.recavsrVae         || "",
    relayvsrUnet:       saved.relayvsrUnet       || "",
    relayvsrVae:        saved.relayvsrVae        || "",
    // TaoMate-RefVSR: model files in Settings -> UpScale Model, the rest in the Upscale panel
    taoUnet:      saved.taoUnet      || "",
    taoLora:      saved.taoLora      || "",
    taoUpsampler: saved.taoUpsampler || "",
    taoScale:     saved.taoScale     ?? 2,
    taoSteps:     saved.taoSteps     ?? 2,
    taoSeed:      saved.taoSeed      ?? 42,
    taoShortEdge: saved.taoShortEdge ?? 768,
    taoUseRefs:   saved.taoUseRefs   !== false,
    taoMaxMp:     saved.taoMaxMp     ?? TAOMATE_MAX_MP,
    relayvsrSeed:       saved.relayvsrSeed       ?? 42,   // fixed by default, editable (same idea as recavsrSeed)
    shiftVideo: saved.shiftVideo ?? 12,
    shiftAudio: saved.shiftAudio ?? 3,
    useSageAttn: saved.useSageAttn ?? true,
    sageAttnMode: saved.sageAttnMode || "auto",
    useMemEffSage: saved.useMemEffSage ?? true,
    useCkAttention: saved.useCkAttention ?? false,
    ckAttentionBackend: saved.ckAttentionBackend || "comfy_kitchen",
    useTorchPatch: saved.useTorchPatch ?? true,
    fp16Accum: saved.fp16Accum ?? true,
    useSlaAttention: saved.useSlaAttention ?? false,
    slaSparsity: saved.slaSparsity ?? 0.9,
    slaBlockSize: saved.slaBlockSize || "64",
    slaMinSeqLen: saved.slaMinSeqLen ?? 8192,
    slaDenseLastSteps: saved.slaDenseLastSteps ?? 0,
    slaProtectAudio: saved.slaProtectAudio !== false,
    slaRunEnabled: saved.slaRunEnabled !== false,
    fbcMode: saved.fbcMode || "H3 Fast — 0.10 / max 2",
    fbcThreshold: saved.fbcThreshold ?? 0.1,
    fbcStartPercent: saved.fbcStartPercent ?? 0.1,
    fbcEndPercent: saved.fbcEndPercent ?? 0.95,
    fbcMaxConsecutiveHits: saved.fbcMaxConsecutiveHits ?? 2,
    fbcTemporalGuard: saved.fbcTemporalGuard ?? false,
    previewEnabled: saved.previewEnabled ?? true,
    previewFrames: saved.previewFrames ?? 8,
    previewFps: saved.previewFps ?? 12,
    previewMaxRes: saved.previewMaxRes ?? 512,
    previewQuality: saved.previewQuality ?? 85,
    previewTinyVae: saved.previewTinyVae || "none",
    enhCollapsed: !!saved.enhCollapsed,
    // larryvrh / SLA Turbo were removed from the menu: a saved choice of those becomes None
    turboMode: (saved.turboMode === "larryvrh" || saved.turboMode === "lightx2v") ? "none" : (saved.turboMode || "none"),
    attnBackend: saved.attnBackend || "none",
    attnForward: saved.attnForward || "none",
    blockCache: saved.blockCache || "none",
    h3Optimizer: saved.h3Optimizer || "none",
    h3MemChunkRows: saved.h3MemChunkRows ?? 4096,
    h3MemPrecision: saved.h3MemPrecision || "Auto",
    h3MemQkvStreaming: saved.h3MemQkvStreaming || "Auto",
    h3MemLowVram: !!saved.h3MemLowVram,
    h3SparseBudget: saved.h3SparseBudget ?? 0.15,
    h3SparseDenserEdges: saved.h3SparseDenserEdges !== false,
    h3SparseLayerBudgets: saved.h3SparseLayerBudgets || "",
    useSpectrum: !!saved.useSpectrum,
    useFusedModulation: saved.useFusedModulation ?? false,
    pipelineMigrated: !!saved.pipelineMigrated,
    solSchedTauStart: saved.solSchedTauStart ?? 1.3,
    solSchedTauEnd: saved.solSchedTauEnd ?? 0.8,
    solSchedCurve: saved.solSchedCurve || "linear",
    solSchedMinTokens: saved.solSchedMinTokens ?? 4096,
    solSchedStrict: saved.solSchedStrict ?? false,
    solSchedDensePercent: saved.solSchedDensePercent ?? 0.0,
    solSchedThreshType: saved.solSchedThreshType || "diag",
    solSchedInt8Qk: saved.solSchedInt8Qk ?? false,
    solSchedInt8Pv: saved.solSchedInt8Pv ?? false,
    solSchedSinkConditioning: saved.solSchedSinkConditioning || "exact_kv_and_rows",
    solSchedDenseBlocks: saved.solSchedDenseBlocks || "",

    // ── Image Generator mode ────────────────────────────────────────────────
    imageGenMode: saved.imageGenMode || "t2i",
    imgPrompt: saved.imgPrompt || "",
    imgRefImages: Array.isArray(saved.imgRefImages) ? saved.imgRefImages.slice(0, 9) : [],
    imgRefImagesMp: Array.isArray(saved.imgRefImagesMp) ? saved.imgRefImagesMp.slice(0, 9) : [],
    imgRefImageSize: saved.imgRefImageSize || "max",
    // R2I references from the Asset Library instead of the file slots (Prompt Edit / left menu Source switch)
    imgRefSource: saved.imgRefSource === "library" ? "library" : "files",
    imgAssetRef: normalizeAssetRef(saved.imgAssetRef),
    imgAspect: saved.imgAspect || "2:3 Portrait",
    imgPreviewMp: saved.imgPreviewMp ?? 0.2,
    imgFinalMp: saved.imgFinalMp ?? 1.0,   // Character Sheet
    imgOfficialMp: saved.imgOfficialMp ?? 16,   // T2I / R2I (official template: 16 MP)
    imgLoras: Array.isArray(saved.imgLoras)
      ? saved.imgLoras.map((l) => ({ name: l.name || "none", strength: l.strength ?? 1.0, triggerWord: l.triggerWord || "", enabled: l.enabled !== false }))
      : [],
    imgSaveSubfolder: saved.imgSaveSubfolder || "",
    imgPreviewSaveToGallery: !!saved.imgPreviewSaveToGallery,
    imgSteps: saved.imgSteps ?? 20,
    // official MiniMax H3 Image nodes (T2I / R2I): own steps + optional image-only models (empty = fall back to the video models)
    imgOfficialSteps: saved.imgOfficialSteps ?? 6,
    imgSampler: saved.imgSampler || "euler", imgScheduler: saved.imgScheduler || "simple", imgCfg: saved.imgCfg ?? 1,
    imgShiftOn: !!saved.imgShiftOn, imgShift: saved.imgShift ?? 3,
    imgPromptWeight: saved.imgPromptWeight ?? true, imgWarnNoRef: saved.imgWarnNoRef ?? true,
    imgAutoEnhance: saved.imgAutoEnhance ?? false,
    cameraOn: saved.cameraOn === true, camera: saved.camera || null, cameraApplied: saved.cameraApplied || {},   // Camera Control (T2I / R2I)
    imgUnetT2i: saved.imgUnetT2i || "", imgUnetRef2i: saved.imgUnetRef2i || "",
    imgClip: saved.imgClip || "", imgVae: saved.imgVae || "",
    imgSecondPassSteps: saved.imgSecondPassSteps ?? 3,
    imgLatentMode: saved.imgLatentMode === "fizgig" ? "fizgig" : "basic",
    imgTurboOn: !!saved.imgTurboOn,
    imgTurboLoraT2i: saved.imgTurboLoraT2i || "none",
    imgTurboLoraRef2i: saved.imgTurboLoraRef2i || "none",
    imgTurboLoraStrength: saved.imgTurboLoraStrength ?? 1.0,

    // ── Character Sheet ─────────────────────────────────────────────────────
    charSheetPrompt: saved.charSheetPrompt || "",
    charSheetSystemPrompt: saved.charSheetSystemPrompt || "",
    charSheetSubjectName: saved.charSheetSubjectName || "Character",
    charSheetFrameIndices: Array.isArray(saved.charSheetFrameIndices) && saved.charSheetFrameIndices.length === 8
      ? saved.charSheetFrameIndices.slice() : CHARSHEET_DEFAULT_FRAME_INDICES.slice(),
    charSheetDeblur: saved.charSheetDeblur || "none",
    charSheetRtxVsr: !!saved.charSheetRtxVsr,
    charSheetRtxSupersample: !!saved.charSheetRtxSupersample,
    charSheetUseLatentUpscale: !!saved.charSheetUseLatentUpscale,
    charSheetFirstPassRatio: saved.charSheetFirstPassRatio ?? 0.36,
    charSheetSecondPassSteps: saved.charSheetSecondPassSteps ?? 3,
    charSheetSaveEachFrames: !!saved.charSheetSaveEachFrames,
    charSheetMaxSize: saved.charSheetMaxSize ?? 2048,
    charSheetVideoFile: saved.charSheetVideoFile || null,
    charSheetVideoOutput: saved.charSheetVideoOutput || null,
    charSheetRefImage: saved.charSheetRefImage || null,
    charSheetCellW: saved.charSheetCellW ?? 0,
    charSheetCellH: saved.charSheetCellH ?? 0,

    // ── Postprocess mode ────────────────────────────────────────────────────
    // Postprocess → Latent Upscale (Use H3) keeps its own model / turbo / upscaler settings. A new field starts from the
    // main value once, then never follows it.
    // A run that was in flight when the page went away: what is needed to reattach to it and finish it. Not listed here,
    // the whitelist would drop them on the reload that makes them necessary.
    _ppRelay: (saved as any)._ppRelay ?? null,     // Postprocess
    _frRelay: (saved as any)._frRelay ?? null,     // Face Refine
    ppH3TurboMode: (saved as any).ppH3TurboMode ?? (saved.turboMode === "pdd" ? "pdd" : "none"),
    ppH3PddFile: (saved as any).ppH3PddFile ?? saved.pddFile ?? "",
    ppH3PddFileReference: (saved as any).ppH3PddFileReference ?? saved.pddFileReference ?? "",
    ppH3LastFixed: !!(saved as any).ppH3LastFixed,
    ppH3PddStrength: (saved as any).ppH3PddStrength ?? saved.pddLoraStrength ?? 1.0,
    ppH3Upscaler: ((saved as any).ppH3Upscaler === "tiled" || (saved as any).ppH3Upscaler === "kimchy") ? "tiled" : "h3",
    // what the TJ Tiled node upscales the latent with: its trained network, or plain interpolation
    ppH3UpModel: ["bicubic", "trilinear"].includes((saved as any).ppH3UpModel) ? (saved as any).ppH3UpModel : "neural",
    ppH3FinalMp: (saved as any).ppH3FinalMp ?? 1.6,
    ppH3TiledFinalMp: (saved as any).ppH3TiledFinalMp ?? (saved as any).ppH3KimFinalMp ?? 2.0,
    ppH3ChunkRows: (saved as any).ppH3ChunkRows ?? 2048,
    ppH3NoOpt: !!(saved as any).ppH3NoOpt,
    ppH3Steps: (saved as any).ppH3Steps ?? 8, ppH3HighSteps: (saved as any).ppH3HighSteps ?? 1,
    // long clips: the Latent Upscale runs in pieces of ppH3SegSeconds (or ppH3SegCount pieces), then they are joined
    ppH3Split: !!(saved as any).ppH3Split,
    ppH3SegMode: (saved as any).ppH3SegMode === "count" ? "count" : "seconds",
    ppH3SegSeconds: (saved as any).ppH3SegSeconds ?? 5,
    ppH3SegCount: (saved as any).ppH3SegCount ?? 2,
    ppSource: saved.ppSource || "",
    ppSourceKind: saved.ppSourceKind || "gallery",
    ppSourceMeta: saved.ppSourceMeta || null,
    ppSourceFullMeta: saved.ppSourceFullMeta || null,
    ppPreviewStart: saved.ppPreviewStart ?? 0,
    ppPreviewEnd: saved.ppPreviewEnd ?? 0,
    ppDeblurOn: !!saved.ppDeblurOn,
    ppDeblurStrength: saved.ppDeblurStrength || "MEDIUM",
    ppDenoiseOn: !!saved.ppDenoiseOn,
    ppDenoiseStrength: saved.ppDenoiseStrength || "MEDIUM",
    ppUpscaleOn: !!saved.ppUpscaleOn,
    ppUpscale2On: saved.ppUpscale2On ?? false,
    pp2RtxSizeMode: saved.pp2RtxSizeMode || "scale",
    pp2RtxScale:    saved.pp2RtxScale    ?? 2.0,
    pp2RtxShort:    saved.pp2RtxShort    ?? 1080,
    pp2RtxLong:     saved.pp2RtxLong     ?? 1920,
    pp2RtxW:        saved.pp2RtxW        ?? 1920,
    pp2RtxH:        saved.pp2RtxH        ?? 1080,
    pp2RtxCropAnchor: saved.pp2RtxCropAnchor || "center",
    pp2RtxQuality:  saved.pp2RtxQuality  || "ULTRA",
    ppSkinRetouchOn: !!saved.ppSkinRetouchOn,
    ppSkinEvenness: saved.ppSkinEvenness ?? 0,
    ppSkinSmoothing: saved.ppSkinSmoothing ?? 0,
    ppSkinRedness: saved.ppSkinRedness ?? 0,
    ppSkinShine: saved.ppSkinShine ?? 0,
    ppSkinBlemishMode: saved.ppSkinBlemishMode || "off",
    ppSkinMicrotexture: saved.ppSkinMicrotexture ?? 0,
    ppSkinPreserveMarks: saved.ppSkinPreserveMarks !== false,
    ppMotionOn: !!saved.ppMotionOn,
    grain: saved.grain || null,
    ppMotionFixTiming: saved.ppMotionFixTiming !== false,
    ppMotionBlur: saved.ppMotionBlur !== false,
    ppMotionBlurStrength: saved.ppMotionBlurStrength ?? 1.0,
    ppGrainOn: !!saved.ppGrainOn,
    ppGrainAmount: saved.ppGrainAmount ?? 0.25,
    ppGrainSize: saved.ppGrainSize ?? 0.1,
    ppGrainColor: saved.ppGrainColor ?? 0,
    ppGrainLumBias: saved.ppGrainLumBias ?? 0,
    ppGrainNoiseMode: saved.ppGrainNoiseMode || "smooth",
    ppGrainAnimated: saved.ppGrainAnimated !== false,
    ppInterpolateOn: !!saved.ppInterpolateOn,
    ppInterpolateTargetFps: saved.ppInterpolateTargetFps ?? FPS * 2,
    ppInterpolateScale: saved.ppInterpolateScale ?? 1.0,
    ppResizeOn: !!saved.ppResizeOn,
    ppResizeMode: saved.ppResizeMode || "Long side",
    ppResizeUpscaleMethod: saved.ppResizeUpscaleMethod || "lanczos",
    ppResizeTargetPx: saved.ppResizeTargetPx ?? 1920,
    ppResizeRatioW: saved.ppResizeRatioW ?? 16,
    ppResizeRatioH: saved.ppResizeRatioH ?? 9,
    ppResizeMegapixels: saved.ppResizeMegapixels ?? 1.0,
    ppResizeTargetWidth: saved.ppResizeTargetWidth ?? 1920,
    ppResizeTargetHeight: saved.ppResizeTargetHeight ?? 1080,
    ppResizeCropMode: saved.ppResizeCropMode || "crop",
  };
}

export function randomSeed() {
  return Math.floor(Math.random() * 1e15);
}
/** The seed of the next run for a "Seed control" setting. */
export function rollSeed(seed: number | null | undefined, mode: string): number {
  const n = Number(seed) || 0;
  return mode === "randomize" ? randomSeed() : mode === "increment" ? n + 1 : mode === "decrement" ? Math.max(0, n - 1) : n;
}

/** LoRA trigger words, kept as they are when a prompt is translated (node translate_minimax.js h3ProtectWords). */
export function h3ProtectWords(state: { loras?: any[] }): string[] {
  const words: string[] = [];
  for (const l of state.loras || []) if (l?.triggerWord) words.push(...String(l.triggerWord).split(/[,\n]/));
  return words.map((w) => w.trim()).filter(Boolean);
}
