// core.ts — QWEN IMAGE 2.1 ONE STUDIO 상수/상태/헬퍼.
// 원본 근거: ComfyUI-TJ_NODE_STUDIO_ONE/web/qwen21/core_qwen21.js + web/one_node_qwen21.js.
// 백엔드 nodes.py의 SUBFOLDER("one_qwen21")/API 접두사("/qwenimage21_one")와 반드시 일치해야 한다.
// 2511과 달리 Faceswap 모드가 없고, Model Sampling은 ModelSamplingFlux(max_shift/base_shift)를
// 쓰며, QwenImage21Cache/PathchSageAttentionKJ 토글이 있다. Model Override(node input socket)와
// Language 셀렉터는 이 웹앱이 LiteGraph 노드가 아니므로 2511 포팅 때와 동일하게 이식하지 않는다
// (src/tools/qwen2511/view.ts·settings.ts에 그 두 기능이 없는 것이 그 전례).
export { C, BRAND } from "../../identity";
export { el, clear } from "../../shared/ui";

export const SUBFOLDER = "one_qwen21";
export const API = "/qwenimage21_one";
export const LS_KEY = "qwenimage21_one_tj_state_v1";

export type Q21Mode = "t2i" | "i2i" | "edit" | "inpaint" | "pose" | "angle";
export type I2ISubMode = "i2i" | "ref2img";
export type PaintSubMode = "inpaint" | "outpaint";

// POSE mode — VNCCS PoseStudio LoRA. Image 1 is a SAM3D-Body render of the pose image
// (extracted server-side before the main generation), Image 2 is the character.
export const POSE_SYSTEM_PROMPT_DEFAULT =
  "replace the pose of <image 2> with the pose of <image 1>. keep the character of <image 2>.";
export const POSE_SAM3D_MODEL_DEFAULT = "sam_3d_body_dinov3_bf16.safetensors";

export interface LoraEntry {
  name: string;
  strength: number;
  triggerWord: string;
  enabled: boolean;
}
export interface RefImage {
  filename: string;
}

const ALL_TARGETS: { mode: Q21Mode; label: string; field: string; subMode?: PaintSubMode }[] = [
  { mode: "i2i", label: "→ I2I", field: "i2iImage" },
  { mode: "edit", label: "→ Edit", field: "editImage1" },
  { mode: "inpaint", label: "→ Inpaint", field: "inpaintImage", subMode: "inpaint" },
  { mode: "inpaint", label: "→ Outpaint", field: "inpaintImage", subMode: "outpaint" },
  { mode: "pose", label: "→ Pose (Character)", field: "poseCharacterImage" },
  { mode: "angle", label: "→ Angle", field: "angleCameraImage" },
];
export const SEND_TO: Record<Q21Mode, typeof ALL_TARGETS> = {
  t2i: ALL_TARGETS,
  i2i: ALL_TARGETS.filter((t) => t.mode !== "i2i"),
  edit: ALL_TARGETS.filter((t) => t.mode !== "edit"),
  inpaint: ALL_TARGETS.filter((t) => t.mode !== "inpaint"),
  pose: ALL_TARGETS.filter((t) => t.mode !== "pose"),
  angle: ALL_TARGETS.filter((t) => t.mode !== "angle"),
};

export interface Q21State {
  mode: Q21Mode;
  model: string;
  textEncoder: string;
  vae: string;

  prompt: string;
  promptsByMode: Record<string, string>;
  /** Korean view / newest mark / view of each mode's prompt (shared/bilingual.ts) */
  promptSlots: Record<string, any>;
  negativePrompt: string;
  promptSuffix: string;
  // Ref to Image / Edit 참조 이미지 자동 다운스케일 — 0(기본)=끔, 업로드한 그대로 전송.
  // 4K급 참조 이미지가 인코딩을 느리게 만들고 VRAM을 많이 먹는다는 지적으로 추가됨.
  refMaxMegapixels: number;

  width: number;
  height: number;
  resolution: number; // TextEncodeQwenImage21's own `resolution` int input

  steps: number;
  cfg: number;
  sampler: string;
  scheduler: string;
  seed: number;
  seedMode: string;

  // Turbo LoRA (picked in Settings) + the Turbo Mode switch above SEED; see shared/turboLora.ts
  turboLora: string;
  grain?: any;   // Film Grain (shared/filmGrain.ts)
  turboStrength: number;
  turboSteps: number; // 0 = 8
  stepsBeforeTurbo: Record<string, number | null> | null;
  turboMode: boolean;
  /** Camera Control (shared/cameraControl.ts): switch, camera state, per mode the LLM result that carries it */
  cameraOn: boolean;
  camera: any;
  cameraApplied: Record<string, { sig: string; text: string }>;

  maxShift: number;
  baseShift: number;

  useCache: boolean;
  useSageAttention: boolean;

  loras: LoraEntry[];

  // I2I — plain
  i2iImage: string | null;
  i2iWidth: number | null;
  i2iHeight: number | null;
  i2iLockRatio: boolean;
  i2iDenoise: number;

  // I2I — Ref to Image sub-mode
  i2iSubMode: I2ISubMode;
  refImages: RefImage[];
  refWidth: number;
  refHeight: number;
  refDenoise: number;

  // Edit
  editImage1: string | null;
  folderSeqOn: boolean;
  folderSeqLimit: number;
  previewBg: string;
  editImage2: string | null;
  editRefImages: RefImage[];
  editAnnotImage: string | null;
  editAnnotStrokes: any[];
  editRefAnnotations: Record<number, string>;
  editRefAnnotationStrokes: Record<number, any[]>;
  editSizeSource: string;

  // Paint (Inpaint / Outpaint)
  paintSubMode: PaintSubMode;
  inpaintImage: string | null;
  inpaintAnnotImage: string | null;
  inpaintAnnotStrokes: any[];
  inpaintDenoise: number;
  outpaintUp: number;
  outpaintDown: number;
  outpaintLeft: number;
  outpaintRight: number;
  outpaintPadR: number;
  outpaintPadG: number;
  outpaintPadB: number;

  // Upscale (SeedVR2)
  upscaleImage: string | null;
  upscaleMethod: "vosr" | "seedvr2";
  vosrModel: string;
  vosrDtype: string;
  vosrScale: number;
  vosrColorAlignment: string;
  vosrTileSize: number;
  vosrTileOverlap: number;
  vosrVaeTileSize: number;
  vosrVaeTileOverlap: number;
  upscaleDitModel: string;
  upscaleVaeModel: string;
  upscaleResolution: number;
  upscaleMaxResolution: number;
  upscaleBatchSize: number;
  upscaleBlocksToSwap: number;
  upscaleColorCorrection: string;
  upscaleAttentionMode: string;
  upscaleOffloadDevice: string;
  upscaleInputNoiseScale: number;
  upscaleLatentNoiseScale: number;

  autoEnhance: boolean;

  outputMode: string;
  saveSubfolder: string;

  // POSE mode (VNCCS PoseStudio LoRA) — Image 1 is the pose picture: either a 3D view of the SAM3D-Body pose
  // (Preview & Angle / Load 3D Pose, captured when you Generate) or, without it, an automatic SAM3D render of
  // poseImageRaw. Image 2 is the character. poseMeshFile/poseMeshSub is the GLB shown in the 3D viewer,
  // poseCamera its orbit/zoom state. The result size is Image 1's, Image 2's, or poseCustomW x poseCustomH.
  poseImageRaw: string | null;
  poseSizeMode: "image1" | "image2" | "custom";
  posePicW: number | null;
  posePicH: number | null;
  poseCustomW: number;
  poseCustomH: number;
  poseCharW: number | null;
  poseCharH: number | null;
  poseMeshFile: string | null;
  poseMeshSub: string;
  poseCamera: { position: [number, number, number]; target: [number, number, number] } | null;
  poseCharacterImage: string | null;

  // ANGLE mode (QMA camera-angle LoRA) — same panel and keys as Qwen 2511's ANGLE
  angleCameraImage: string | null;
  angleHorizontal: number;
  angleVertical: number;
  angleZoom: number;
  angleLoraModel: string;
  angleLoraStrength: number;

  // Settings — VNCCS PoseStudio LoRA + SAM3D model file + editable/resettable system prompt.
  poseLoraModel: string;
  poseLoraStrength: number;
  poseSamModel: string;
  poseSystemPrompt: string;
}

// ComfyUI's full KSampler lists (node bd435ee) — read once from /object_info, short lists only as a fallback.
export { SAMPLERS, SCHEDULERS } from "../../shared/samplerLists";
import { vosrState } from "../../shared/vosrUpscale";
export const LORA_UI_CAP = 3;
export const MAX_REF_IMAGES = 10;
export const MAX_EDIT_EXTRA = 9; // Images 2–10

export const SEEDVR2_ATTN_MODES = ["sdpa", "flash_attn_2", "flash_attn_3", "sageattn_2", "sageattn_3"];
export const SEEDVR2_COLOR_MODES = ["lab", "wavelet", "wavelet_adaptive", "hsv", "adain", "none"];

export const RESOLUTIONS: { label: string; w: number; h: number }[] = [
  { label: "1024 × 1024", w: 1024, h: 1024 },
  { label: "1024 × 1536", w: 1024, h: 1536 },
  { label: "1536 × 1024", w: 1536, h: 1024 },
  { label: "1920 × 1088", w: 1920, h: 1088 },
  { label: "1088 × 1920", w: 1088, h: 1920 },
  { label: "1280 × 720", w: 1280, h: 720 },
  { label: "720 × 1280", w: 720, h: 1280 },
  { label: "Custom", w: 0, h: 0 },
];

export const MODES: { key: Q21Mode; label: string }[] = [
  { key: "t2i", label: "T2I" },
  { key: "i2i", label: "I2I" },
  { key: "edit", label: "EDIT" },
  { key: "inpaint", label: "PAINT" },
  { key: "pose", label: "POSE" },
  { key: "angle", label: "ANGLE" },
];

export function loadState(): Partial<Q21State> {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || "{}");
  } catch {
    return {};
  }
}
export function saveState(s: Q21State) {
  try {
    // 드로잉 오버레이/마스크 데이터 등 무거운 필드는 저장하지 않는다 — 원본 core_qwen21.js의
    // saveState SKIP 목록과 동일한 의도(용량 폭증 방지). 이 웹포트는 그 필드들을 애초에 갖지
    // 않으므로 그대로 저장한다.
    localStorage.setItem(LS_KEY, JSON.stringify(s));
  } catch {}
}

export function snap8(v: number) {
  return Math.max(8, Math.round(v / 8) * 8);
}

export function defaultState(saved: Partial<Q21State> = {}): Q21State {
  return {
    mode: saved.mode && (saved.mode as string) !== "upscale" ? (saved.mode as any) : "t2i",   // upscaling moved to the UPSCALE tab
    model: saved.model || "",
    textEncoder: saved.textEncoder || "",
    vae: saved.vae || "",

    prompt: saved.prompt || "",
    promptSlots: saved.promptSlots ? { ...saved.promptSlots } : {},
    promptsByMode: saved.promptsByMode ? { ...saved.promptsByMode } : {},
    negativePrompt: saved.negativePrompt || "",
    promptSuffix: saved.promptSuffix || "",
    refMaxMegapixels: saved.refMaxMegapixels || 0,

    width: saved.width || 1024,
    height: saved.height || 1024,
    resolution: saved.resolution || 1024,

    steps: saved.steps !== undefined ? saved.steps : 20,
    cfg: saved.cfg !== undefined ? saved.cfg : 1.0,
    sampler: saved.sampler || "euler",
    scheduler: saved.scheduler || "simple",
    seed: saved.seed ?? 0,
    seedMode: saved.seedMode || "randomize",

    turboLora: saved.turboLora || "",
    grain: saved.grain || null,   // Film Grain switch + options (shared/filmGrain.ts)
    turboStrength: saved.turboStrength ?? 1,
    turboSteps: saved.turboSteps ?? 0,
    stepsBeforeTurbo: saved.stepsBeforeTurbo ?? null,
    turboMode: saved.turboMode ?? false,
    cameraOn: saved.cameraOn ?? false,
    camera: saved.camera || null,
    cameraApplied: saved.cameraApplied || {},

    maxShift: saved.maxShift ?? 0.69,
    baseShift: saved.baseShift ?? 0.5,

    useCache: saved.useCache !== false,
    useSageAttention: saved.useSageAttention ?? false,

    loras: Array.isArray(saved.loras)
      ? saved.loras.map((l) => ({ name: l.name || "none", strength: l.strength ?? 1, triggerWord: l.triggerWord || "", enabled: l.enabled !== false }))
      : [],

    i2iImage: saved.i2iImage || null,
    i2iWidth: saved.i2iWidth || null,
    i2iHeight: saved.i2iHeight || null,
    i2iLockRatio: saved.i2iLockRatio ?? true,
    i2iDenoise: saved.i2iDenoise ?? 0.75,

    i2iSubMode: (saved.i2iSubMode as I2ISubMode) || "i2i",
    refImages: Array.isArray(saved.refImages) ? saved.refImages.slice(0, MAX_REF_IMAGES) : [],
    refWidth: saved.refWidth || 1024,
    refHeight: saved.refHeight || 1024,
    refDenoise: saved.refDenoise ?? 1.0,

    editImage1: saved.editImage1 || null,
    folderSeqOn: !!saved.folderSeqOn,   // EDIT: 📁 Folder Sequence section open
    folderSeqLimit: (saved.folderSeqLimit ?? 0) > 0 ? saved.folderSeqLimit! : 2048,   // long edge limit (px)
    previewBg: typeof saved.previewBg === "string" ? saved.previewBg : "",   // preview background: "" (default) | "checker" | #rrggbb
    editImage2: saved.editImage2 || null,
    editRefImages: Array.isArray(saved.editRefImages) ? saved.editRefImages : [],
    editAnnotImage: saved.editAnnotImage || null,
    editAnnotStrokes: Array.isArray(saved.editAnnotStrokes) ? saved.editAnnotStrokes : [],
    editRefAnnotations: saved.editRefAnnotations && typeof saved.editRefAnnotations === "object" ? { ...saved.editRefAnnotations } : {},
    editRefAnnotationStrokes: saved.editRefAnnotationStrokes && typeof saved.editRefAnnotationStrokes === "object" ? { ...saved.editRefAnnotationStrokes } : {},
    editSizeSource: saved.editSizeSource || "img1",

    paintSubMode: saved.paintSubMode || "inpaint",
    inpaintImage: saved.inpaintImage || null,
    inpaintAnnotImage: saved.inpaintAnnotImage || null,
    inpaintAnnotStrokes: Array.isArray(saved.inpaintAnnotStrokes) ? saved.inpaintAnnotStrokes : [],
    inpaintDenoise: saved.inpaintDenoise ?? 0.85,
    outpaintUp: saved.outpaintUp ?? 0,
    outpaintDown: saved.outpaintDown ?? 0,
    outpaintLeft: saved.outpaintLeft ?? 0,
    outpaintRight: saved.outpaintRight ?? 0,
    outpaintPadR: saved.outpaintPadR ?? 0,
    outpaintPadG: saved.outpaintPadG ?? 0,
    outpaintPadB: saved.outpaintPadB ?? 0,

    upscaleImage: saved.upscaleImage || null,
    ...vosrState(saved),
    upscaleDitModel: saved.upscaleDitModel || "none",
    upscaleVaeModel: saved.upscaleVaeModel || "none",
    upscaleResolution: saved.upscaleResolution ?? 2048,
    upscaleMaxResolution: saved.upscaleMaxResolution ?? 4096,
    upscaleBatchSize: saved.upscaleBatchSize ?? 1,
    upscaleBlocksToSwap: saved.upscaleBlocksToSwap ?? 0,
    upscaleColorCorrection: saved.upscaleColorCorrection || "lab",
    upscaleAttentionMode: saved.upscaleAttentionMode || "sdpa",
    upscaleOffloadDevice: saved.upscaleOffloadDevice && saved.upscaleOffloadDevice !== "none" ? saved.upscaleOffloadDevice : "cpu",
    upscaleInputNoiseScale: saved.upscaleInputNoiseScale ?? 0,
    upscaleLatentNoiseScale: saved.upscaleLatentNoiseScale ?? 0,

    autoEnhance: saved.autoEnhance ?? false,

    outputMode: saved.outputMode || "save",
    saveSubfolder: saved.saveSubfolder || "",

    poseImageRaw: saved.poseImageRaw || null,
    poseSizeMode: saved.poseSizeMode === "image1" || saved.poseSizeMode === "custom" ? saved.poseSizeMode : "image2",   // result size: Image 1's / Image 2's size, or poseCustomW x poseCustomH
    posePicW: saved.posePicW || null,   // natural size of Image 1
    posePicH: saved.posePicH || null,
    poseCustomW: saved.poseCustomW || 1024,
    poseCustomH: saved.poseCustomH || 1536,
    poseCharW: saved.poseCharW || null,   // natural size of Image 2
    poseCharH: saved.poseCharH || null,
    poseMeshFile: saved.poseMeshFile || null,
    poseMeshSub: saved.poseMeshSub || "",
    poseCamera: saved.poseCamera || null,
    poseCharacterImage: saved.poseCharacterImage || null,

    angleCameraImage: saved.angleCameraImage || null,
    angleHorizontal: saved.angleHorizontal ?? 0,
    angleVertical: saved.angleVertical ?? 0,
    angleZoom: saved.angleZoom ?? 5,
    angleLoraModel: saved.angleLoraModel || "none",
    angleLoraStrength: saved.angleLoraStrength ?? 1,

    poseLoraModel: saved.poseLoraModel || "none",
    poseLoraStrength: saved.poseLoraStrength ?? 1,
    poseSamModel: saved.poseSamModel || POSE_SAM3D_MODEL_DEFAULT,
    poseSystemPrompt: saved.poseSystemPrompt ?? POSE_SYSTEM_PROMPT_DEFAULT,
  };
}

// PAINT 모드는 서브모드(inpaint/outpaint)별로 프롬프트가 독립적이어야 한다 — 원본 effectiveKey.
export function effectiveModeKey(state: Q21State, mode: Q21Mode): string {
  return mode === "inpaint" && state.paintSubMode === "outpaint" ? "outpaint" : mode;
}
export function getModePrompt(state: Q21State, mode?: Q21Mode): string {
  const key = effectiveModeKey(state, mode || state.mode);
  return state.promptsByMode[key] ?? "";
}
export function setModePrompt(state: Q21State, mode: Q21Mode, text: string) {
  const key = effectiveModeKey(state, mode);
  state.promptsByMode[key] = text;
  if (mode === state.mode) state.prompt = text;
}

export function randomSeed() {
  return Math.floor(Math.random() * 1e15);
}
