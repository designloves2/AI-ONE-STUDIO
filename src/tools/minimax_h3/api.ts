import { getComfyBase } from "../../shared/comfyBase";
import { isOfflineStatus } from "../../shared/comfyOffline";
import { nativeGenNode, loadNativeLLMOpts } from "../../shared/nativeLlmOpts";
import { LLM_LIVE_CLIENT_ID, noteNativeGraph } from "../../shared/llmLive";
// api.ts — MiniMax H3의 백엔드 호출 (원본 web/minimax/api_minimax.js 이식).
// 프롬프트 에디터의 LLM(Ollama) 기능은 ComfyUI가 서빙하는 `/minimax_h3_one/llm/*` 라우트를
// 그대로 부르므로, 이 파일만으로도 ComfyUI가 CORS 허용 상태로 켜져 있으면 바로 동작한다
// (§3-2 comfy-client.ts 전체가 완성되기 전에도 이 기능만은 먼저 살아있게 하기 위함).
import { API, SUBFOLDER, type UserPipelinePreset } from "./core";

// TODO(§3-2): comfy-client.ts가 완성되면 이 BASE/fetchApi를 그쪽 공용 클라이언트로 교체.
const BASE = getComfyBase();

async function fetchApi(path: string, opts?: RequestInit) {
  // credentials: "include" — see comfyClient.ts. External access is behind Cloudflare Access;
  // the CF_Authorization cookie only rides cross-origin fetches with credentials included.
  return fetch(`${BASE}${path}`, { ...opts, credentials: "include" });
}

export interface ModelLists {
  diffusion_models?: string[];
  text_encoders?: string[];
  vaes?: string[];
  loras?: string[];
  upscale_models?: string[];
  recavsr_models?: string[];   // ReCaVSR transformer / flashdecoder files (models/recavsr)
  vae_approx?: string[];
  // pdd_acc folder dropped 2026-09-11 — PDD is core-native since ComfyUI v0.35.0 and the
  // Acc file is a plain model-only LoRA now, picked from `loras`.
  // LTX 2.5 Upscale mode (node 8427b5b):
  latent_upscale_models?: string[];
  text_encoders_all?: string[]; // safetensors + gguf — the LTX text encoder can be either
  // H3 Face Refine model tab (SPEC_MINIMAX_H3_FACE_REFINE.md §15):
  face_detectors?: string[];
  face_fallback_detectors?: string[];
  sam_models?: string[];
  clip_vision?: string[];
  [key: string]: string[] | undefined;
}

// models/vae_approx 목록 — ModelPreviewOverrideKJ(KJNodes)의 optional tiny_vae 콤보에 쓰인다.
// 원본 노드는 이 목록을 자기 /minimax_h3_one/models 응답에 vae_approx 필드로 얹어서 준다(같은
// 백엔드를 쓰는 이 사이트도 getModels()가 갱신되는 대로 그대로 받는다). 아직 그 필드가 없는
// 예전 백엔드에서도 동작하도록, ComfyUI 코어의 범용 /object_info를 폴백으로 쓴다.
export async function getPreviewTinyVaeOptions(modelData?: ModelLists): Promise<string[]> {
  if (modelData?.vae_approx?.length) return ["none", ...modelData.vae_approx.filter((v) => v !== "none")];
  try {
    const r = await fetchApi("/object_info/ModelPreviewOverrideKJ");
    if (!r.ok) return ["none"];
    const d = await r.json();
    const opts = d?.ModelPreviewOverrideKJ?.input?.optional?.tiny_vae?.[1]?.options;
    return Array.isArray(opts) && opts.length ? opts : ["none"];
  } catch {
    return ["none"];
  }
}

export async function getModels(): Promise<ModelLists> {
  try {
    const r = await fetchApi(`${API}/models`);
    if (!r.ok) return {};
    return await r.json();
  } catch {
    return {};
  }
}

export interface MmhConfig {
  unet_first_last?: string;
  unet_reference?: string;
  hires_last_model?: string;
  clip_name?: string;
  vae_video?: string;
  vae_audio?: string;
  img_unet_t2i?: string; img_unet_ref2i?: string; img_clip?: string; img_vae?: string;   // Image Generator (official H3 Image nodes) models
  turbo_lora?: string;
  turbo_lora_strength?: number;
  pdd_file?: string;
  pdd_file_reference?: string;
  turbo_lora_reference?: string;
  sla_turbo_lora?: string;
  sla_turbo_strength?: number;
  sla_turbo_steps?: number;
  pdd_nfe?: string | number;
  pdd_lora_strength?: number;
  anyflow_file?: string;
  anyflow_file_reference?: string;
  anyflow_strength?: number;
  anyflow_steps?: number;
  turbo_mode?: string;
  upscale_model?: string;
  recavsr_transformer?: string; recavsr_vae?: string; relayvsr_unet?: string; relayvsr_vae?: string;
  tao_unet?: string; tao_lora?: string; tao_upsampler?: string; codec_lora?: string;
  save_subfolder?: string;
  prompt_suffix?: string;
  avg_minutes_per_clip?: number;
  preview_tiny_vae?: string;
  preview_enabled?: boolean;
  preview_frames?: number;
  preview_fps?: number;
  preview_max_res?: number;
  preview_quality?: number;
  turbo_lora_low_vram?: boolean;
  sampler?: string;
  scheduler?: string;
  denoise?: number;
  shift_video?: number;
  shift_audio?: number;
  use_sage_attn?: boolean;
  sage_attn_mode?: string;
  use_mem_eff_sage?: boolean;
  use_torch_patch?: boolean;
  fp16_accum?: boolean;
  use_ck_attention?: boolean;
  ck_attention_backend?: string;
  use_sla_attention?: boolean;
  sla_sparsity?: number;
  sla_block_size?: string;
  sla_min_seq_len?: number;
  sla_dense_last_steps?: number;
  sla_protect_audio?: boolean;
  fbc_mode?: string;
  fbc_threshold?: number;
  fbc_start_percent?: number;
  fbc_end_percent?: number;
  fbc_max_consecutive_hits?: number;
  fbc_temporal_guard?: boolean;
  vision_source?: string;
  native_vision_clip?: string;
  native_brief_clip?: string;
  // "Connect Custom" endpoints (Brief / Vision) — the API key is never part of the config.
  h3_custom_brief_base?: string;
  h3_custom_brief_model?: string;
  h3_custom_brief_ctx?: number;
  h3_custom_vision_base?: string;
  h3_custom_vision_model?: string;
  h3_custom_vision_ctx?: number;
  // LTX Upscale's own Connect Custom endpoint.
  ltx_custom_base?: string;
  ltx_custom_model?: string;
  ltx_custom_ctx?: number;
  h3_llm_backend?: string;     // pre-split; node migrates to brief + vision backend
  h3_brief_backend?: string;
  h3_vision_backend?: string;
  h3_or_model?: string;         // pre-split; still returned by the node as the brief value
  h3_or_model_brief?: string;
  h3_or_model_vision?: string;
  // Llama GGUF (local llama.cpp) — Vision picks its own GGUF model independently of Brief,
  // plus its own mmproj; LTX Upscale has no paired "brief" row, own model + mmproj.
  h3_llama_vision_model?: string;
  h3_llama_vision_mmproj?: string;
  h3_llama_brief_model?: string;
  h3_llama_n_ctx?: number;
  h3_llama_image_mode?: string;
  h3_llama_max_tokens?: number;
  ltx_llama_model?: string;
  ltx_llama_mmproj?: string;
  // LTX 2.5 Upscale mode — its own model set (node 8427b5b)
  ltx_unet?: string;
  ltx_latent_upscaler?: string;
  ltx_clip?: string;
  ltx_vae_video?: string;
  ltx_vae_audio?: string;
  ltx_tiny_vae?: string;
  ltx_preview_enabled?: boolean;
  ltx_preview_frames?: number;
  ltx_preview_fps?: number;
  ltx_preview_max_res?: number;
  ltx_preview_quality?: number;
  ltx_llm_prompt?: string;
  ltx_convert_prompt?: string;
  ltx_vision_backend?: string;
  ltx_vision_clip?: string;
  ltx_vision_or_model?: string;
  // H3 Face Refine mode
  face_detector?: string;
  face_fallback_detector?: string;
  face_sam_model?: string;
  face_identity_clip_vision?: string;
  face_use_custom_model?: boolean;
  face_unet?: string;
  face_clip?: string;
  filename_prefix?: string;
  stitch_at_end?: boolean;
  trim_last_clip?: boolean;
  unload_between_clips?: boolean;
  user_presets?: UserPipelinePreset[];
  // Image Generator's Turbo LoRA (T2I/Ref2I) and Character Sheet's Post finish settings —
  // remember the LAST SET VALUE as an install-wide default, same persist pattern as the
  // main pipeline's turbo_lora. Node parity: nodes.py's /minimax_h3_one/config response
  // (node commit 1ccf315).
  img_steps?: number;
  img_turbo_on?: boolean;
  img_turbo_lora_t2i?: string;
  img_turbo_lora_ref2i?: string;
  img_turbo_lora_strength?: number;
  charsheet_deblur?: string;
  charsheet_rtx_vsr?: boolean;
  charsheet_rtx_supersample?: boolean;
  charsheet_use_latent_upscale?: boolean;
  charsheet_first_pass_ratio?: number;
  charsheet_second_pass_steps?: number;
  charsheet_system_prompt?: string;
  charsheet_save_each_frames?: boolean;
  charsheet_max_size?: number;
}

export async function getConfig(): Promise<MmhConfig> {
  try {
    const r = await fetchApi(`${API}/config`);
    if (!r.ok) return {};
    return await r.json();
  } catch {
    return {};
  }
}

export async function saveConfig(patch: MmhConfig) {
  try {
    return await fetchApi(`${API}/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
  } catch {
    return null;
  }
}

/** User pipeline presets (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §14) live in this same shared
 * config, not localStorage — has to survive a browser reset. */
export async function getUserPresets(): Promise<UserPipelinePreset[]> {
  const cfg = await getConfig();
  return Array.isArray(cfg.user_presets) ? cfg.user_presets : [];
}
export async function saveUserPresets(list: UserPipelinePreset[]) {
  return saveConfig({ user_presets: list });
}

// Every preview run that opts out of the real output/ gallery (Postprocess's Preview button)
// lands in one shared scratch folder under ComfyUI's own temp/ (core.ts's TEMP_PREVIEW_SUBFOLDER)
// — Settings → Output reports its size here and can clear it, scoped to just that one subfolder.
export async function getTempSize(): Promise<{ ok: boolean; bytes?: number; count?: number }> {
  try {
    const r = await fetchApi(`${API}/temp_size`);
    return await r.json();
  } catch {
    return { ok: false };
  }
}
export async function clearTempFiles(): Promise<{ ok: boolean; removed?: number }> {
  try {
    const r = await fetchApi(`${API}/temp_clear`, { method: "POST" });
    return await r.json();
  } catch {
    return { ok: false };
  }
}

export const MMH3_OPTIONAL_NODES = [
  "PathchSageAttentionKJ",
  "ModelPreviewOverrideKJ",
  "ModelPatchTorchSettings",
  "MiniMaxH3MemoryEfficientSageAttentionPatch",
  "MiniMaxH3ScheduledSolAttentionPatch",
  "MiniMaxH3FusedModulation",
  "ModelAttentionBackend",
  "H3SLAAttention",
  // H3-Optimizations (Zironic) — backend-preserving VRAM optimizer + optional sparse attention.
  "H3MemoryOptimization",
  "H3SparseAttention",
  // "MiniMaxH3Cache" (ComfyUI-MiniMaxH3-Cache) retired 2026-09-11 — global-patched a
  // pre-#15908 forward, broke every H3 render on ComfyUI 0.35+.
  "ApplyMiniMaxH3FirstBlockCache",
  "MiniMaxH3TurboSampler",
  "MiniMaxH3TurboLoRA",
  "SolAttnPatch",
  "SpectrumApplyMiniMaxH3",
  "RTXVideoSuperResolution",
  // Gallery post-processing (Upscale/Interpolate on an already-finished clip) —
  // SPEC_GALLERY_UPSCALE_INTERPOLATE.md. RIFEInterpolation is "RIFE Frame Interpolation"
  // (image/animation category) — NOT ComfyUI-Frame-Interpolation's RIFE VFI, a different node
  // with a different interface (source_fps/target_fps pair vs an integer multiplier).
  "RIFEInterpolation",
  // 7+1 hi-res finish stage 2 (Sol-Attn block-sparse attention) — node 7d258f8 adds it to both lists.
  "BlockSparseAttention",
  // 7+1 Upscaler B — designloves2/H3-Latent-Upscale-Tiled-TJ-
  "TJLatentUpscaleTiledMP",
  // ComfyUI-MiniMaxH3Mod (RefMod): reusable saved references injected into the conditioning (optional pack)
  "MiniMaxH3RefModsLoader", "MiniMaxH3RefModApply",
  // Image Generator's "Use Fizgig Latent" option — shootthesound/ComfyUI-Fizgig-H3-Still
  // (true one-frame H3 latent + a decode that doesn't band a lone frame)
  "FizgigH3StillLatent", "FizgigH3StillDecode",
  "UpscaleModelLoader",
  "ImageUpscaleWithModel",
  // video/audio save via VHS's nvenc_h264-mp4 format (real GPU encoding) — falls back to core
  // CreateVideo/SaveVideo (CPU) when not installed.
  "VHS_VideoCombine",
  "VHS_LoadVideo",
  "LoadAudio",
  "TrimAudioDuration",
  "TJ_H3_AudioLock",
  // Reference Asset Library nodes (ship with TJ_NODE) — a clip that uses library assets / a project
  "TJ_H3Reference", "TJ_H3ImageToVideo",
  "TJ_H3_LatentContinuation",
  "TJ_H3_SaveLatentCheckpoint",
  "TJ_H3_LoadLatentCheckpoint",
  "TJ_MultiImageLoader",
  "TextGenerate",
  "TJStudioOneTextOutput",
  "TJ_FreeTextEncoderVRAM",
  // LTX 2.5 Upscale mode — GGUF text-encoder path (node a7d5c69). The LTXV* / core loaders it
  // uses otherwise are ComfyUI core.
  "TJ_LTX25ClipLoaderGGUF",
  // PDD Acc turbo mode is core-native since ComfyUI v0.35.0 (#15908) — no "MiniMaxH3PDDAccApply"
  // node, the Acc file loads through LoraLoaderModelOnly. SPEC_MINIMAX_H3_PDD_AND_TELEMETRY.md.
  // RTX Deblur — SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §15.
  "TJ_RTXDeblur",
  // FlashVSR VSR (lihaoyun6/ComfyUI-FlashVSR_Ultra_Fast) — main Upscale accordion + gallery.
  "FlashVSRInitPipe", "FlashVSRNodeAdv",
  // ReCaVSR (PedroMarinhoDev/ComfyUI-ReCaVSR) and RelayVSR (ComfyUI core: RelayVSRConditioning / VSRDecode) — two more
  // Upscale / Postprocess methods; GetVideoComponents (core) turns ReCaVSR's VIDEO back into frames.
  "MiniMaxH3ImageConditioning", "ConditioningZeroOut", "ResizeImageMaskNode",
  "ReCaVSRLoader", "ReCaVSRUpscale",
  // TaoMate-RefVSR (1Kynx/ComfyUI-TaoMate-RefVSR) — Upscale / Postprocess; the latent upscale node is ComfyUI core
  "TaoMateUpsamplerLoader", "TaoMateVSRPrepare", "TaoMateVSRConditioning", "TaoMateVSRSampling", "TaoMateVSRFinish", "MiniMaxH3LatentUpscaleWithModel",
  // CodecOPSD (Kiteretsu77/CodecOPSD) — on / off layer of Reference mode
  "CodecOPSDRef2VAEncode", "CodecOPSDLoRA",
  "RelayVSRConditioning", "VSRDecode", "GetVideoComponents",
  // Postprocess mode (PORT_LEDGER row 428) — Deblur/Denoise/Upscale(RTX VSR TJ)/Skin Retouch/
  // Resize are TJ_NODE-native; GLSLShader/SplitImageWithAlpha are ComfyUI core (Add Grain step —
  // GLSLShader's own IMAGE0 output is RGBA, SplitImageWithAlpha strips it back to RGB for
  // whatever runs after Grain). Node's own port hit a real bug omitting SplitImageWithAlpha
  // from this list — "not installed" fired even when it was — so both are registered here from
  // day one.
  "TJ_NODE_RTXDenoise",
  "TJ_NODE_RTXVSR",
  "TJ_SkinRetouch",
  // ships with TJ_NODE v2.39.0+ — "Motion Smooth (TJ)", Postprocess item G
  "TJ_MotionSmooth",
  // ships with TJ_NODE v2.40.0+ — "Film Grain (TJ)", Postprocess item E (replaces the GLSLShader path)
  "TJ_FilmGrain",
  // Split Sigma 2D latent upscaler, and the Turbo menu's NVIDIA AnyFlow2 (custom_nodes/AnyFlow2)
  "MinimaxH3LatentUpscaler3D", "MinimaxH3LatentUpscalerNode2D",
  "AnyFlow2LoraLoader", "AnyFlow2Sigmas",
  "TJ_VideoResize",
  "GLSLShader", "SplitImageWithAlpha",
];
export const MMH3_CORE_NODES = ["MiniMaxH3ImageToVideo", "MiniMaxH3ReferenceToVideo", "MiniMaxH3SigmaShift", "SamplerCustomAdvanced", "CreateVideo", "SaveVideo"];

export interface NodeAvailability {
  ok: boolean;
  /** ComfyUI did not answer at all: nothing is known about its nodes. */
  offline?: boolean;
  available: Record<string, boolean>;
  core_ok: boolean;
  missing_core: string[];
  missing_optional: string[];
  // The node's /node_availability route (v1.20.3+) names the exact install
  // script so the "packs missing" banner can show a copy-paste command. Absent
  // on older backends — depBanner falls back to sensible defaults.
  install_dir?: string;
  install_script_win?: string;
  install_script_nix?: string;
}

/** Which pipeline nodes this ComfyUI install actually has (no LiteGraph registry here — pure backend query). */
export async function getNodeAvailability(): Promise<NodeAvailability> {
  const all = [...MMH3_CORE_NODES, ...MMH3_OPTIONAL_NODES];
  // `available` stays empty so that the next run asks again
  const offline: NodeAvailability = { ok: false, offline: true, available: {}, core_ok: false, missing_core: [], missing_optional: [] };
  let r: Response;
  try { r = await fetchApi(`${API}/node_availability`); } catch { return offline; }
  if (isOfflineStatus(r.status)) return offline;
  try {
    const d = await r.json();
    const available: Record<string, boolean> = d.available || {};
    const missingCore = MMH3_CORE_NODES.filter((n) => !available[n]);
    // RunningHub backend: local packs are not "missing", they simply do not apply
    const missingOptional = d.cloud ? [] : MMH3_OPTIONAL_NODES.filter((n) => !available[n]);
    return {
      ok: true, available, core_ok: missingCore.length === 0,
      missing_core: missingCore, missing_optional: missingOptional,
      install_dir: d.install_dir, install_script_win: d.install_script_win, install_script_nix: d.install_script_nix,
    };
  } catch {
    const available: Record<string, boolean> = {};
    for (const n of all) available[n] = false;
    return { ok: false, available, core_ok: false, missing_core: MMH3_CORE_NODES, missing_optional: MMH3_OPTIONAL_NODES };
  }
}

// ── 프롬프트 세트 — 서버 파일로 저장되는 이름 붙은 프롬프트 묶음(원본 A5) ─────
export interface PromptSetSummary {
  name: string;
  count: number;
}
// v2 (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §7) — a prompt set now also carries the images/
// video/audio it takes to reproduce a Reference/First-Last piece, not just the text. `prompts[]`
// entries are saved whole (override/refImages/etc. included), not trimmed to text/firstFrame/
// enabled, so a set built with per-clip overrides round-trips intact. The server route this
// posts to is shared with the node build, which already writes/reads all of these fields — see
// that side's payload version bump for the matching whitelist fix.
export interface PromptSetData {
  clipFrames?: number;
  promptHeader?: string;
  promptFooter?: string;
  promptHeaderKo?: string;
  promptFooterKo?: string;
  prompts: Record<string, any>[];
  generationMode?: string;
  refTypes?: { images?: boolean; videos?: boolean; audios?: boolean };
  refImages?: string[];
  refImagesMp?: number[];
  firstFrameImage?: string | null;
  lastFrameImage?: string | null;
  refVideos?: { file: string; start: number; end: number; withAudio?: boolean }[];
  refAudios?: { file: string; start: number; end: number }[];
}

export async function listPromptSets(): Promise<PromptSetSummary[]> {
  const r = await fetchApi(`${API}/prompt_sets`);
  const d = await r.json();
  return d.sets || [];
}
export async function getPromptSet(name: string): Promise<PromptSetData> {
  const r = await fetchApi(`${API}/prompt_sets/get?name=${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
  return r.json();
}
export async function savePromptSet(payload: { name: string } & PromptSetData) {
  const r = await fetchApi(`${API}/prompt_sets/save`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "save failed");
  return d;
}
export async function deletePromptSet(name: string) {
  const r = await fetchApi(`${API}/prompt_sets/delete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "delete failed");
  return d;
}

/** Which of these input/-folder filenames no longer exist — SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md
 * §8. A prompt set remembers filenames, and input/ gets cleaned out independently of any set, so
 * a name can go stale silently. One batched call (not one HEAD per file) against a shared,
 * cross-tool route — not under the minimax_h3-specific API prefix. Names come from saved state,
 * not a trusted path, so this never assumes they're safe to use as-is beyond the existence check
 * itself. On any failure, nothing is reported missing — a ghost badge is a nuisance, but wrongly
 * flagging every image as missing because the route was briefly unreachable is worse. */
export async function checkInputExists(names: string[]): Promise<string[]> {
  const unique = [...new Set((names || []).filter(Boolean))];
  if (!unique.length) return [];
  try {
    const r = await fetchApi("/tj_shared/input_exists", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ names: unique }) });
    if (!r.ok) return [];
    const d = await r.json();
    return Array.isArray(d.missing) ? d.missing : [];
  } catch {
    return [];
  }
}

export async function getLoraTriggers(loraName: string): Promise<{ ok: boolean; triggers?: string[] }> {
  try {
    const r = await fetchApi(`${API}/lora_triggers?name=${encodeURIComponent(loraName)}`);
    return await r.json();
  } catch {
    return { ok: false };
  }
}

export async function getSystemPrompt(name = "minimax") {
  try {
    const r = await fetchApi(`${API}/llm/system_prompt?name=${encodeURIComponent(name)}`);
    if (r.status === 404) return { ok: false, instruction: "", needsRestart: true };
    return await r.json();
  } catch {
    return { ok: false, instruction: "" };
  }
}

export async function uploadImage(file: File): Promise<string> {
  const fd = new FormData();
  fd.append("image", file);
  fd.append("subfolder", "");
  fd.append("type", "input");
  const r = await fetchApi("/upload/image", { method: "POST", body: fd });
  if (!r.ok) throw new Error(`upload failed (${r.status})`);
  const d = await r.json();
  return d.name;
}

export function viewUrl(filename: string) {
  return `${BASE}/view?filename=${encodeURIComponent(filename)}&type=input`;
}

export function outputViewUrl(filename: string, subfolder = "", type = "output") {
  return `${BASE}/view?filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(subfolder)}&type=${type}&t=${Date.now()}`;
}

/** Upload a non-image asset (video/audio) into ComfyUI's input folder. */
export async function uploadMedia(file: File): Promise<string> {
  const fd = new FormData();
  fd.append("image", file);
  fd.append("subfolder", "");
  fd.append("type", "input");
  const r = await fetchApi("/upload/image", { method: "POST", body: fd });
  if (!r.ok) throw new Error(`upload failed (${r.status})`);
  const d = await r.json();
  return d.name;
}

export interface MediaInfo {
  ok: boolean;
  duration?: number;
  fps?: number;
  has_audio?: boolean;
  width?: number;
  height?: number;
}

/** Duration / audio-track presence for an input file. */
export async function getMediaInfo(file: string): Promise<MediaInfo> {
  try {
    const r = await fetchApi(`${API}/media_info?file=${encodeURIComponent(file)}`);
    if (!r.ok) return { ok: false };
    return await r.json();
  } catch {
    return { ok: false };
  }
}

export interface VideoInfo {
  ok: boolean;
  width?: number;
  height?: number;
  frames?: number;
  fps?: number;
  duration?: number;
  [key: string]: any;
}

/** Width/height/frame count for chunk-sizing a gallery post-process job (SPEC_MINIMAX_H3_
 * PER_CLIP_OVERRIDE.md §16) — throws on failure so the caller's own catch can fall back to a
 * single whole-file chunk rather than silently misreporting frame count as 0. */
export async function getVideoInfo(filename: string, subfolder?: string, type?: string): Promise<VideoInfo> {
  const r = await fetchApi(`${API}/video_info`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename, subfolder: subfolder || "", type: type || "input" }),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "video_info failed");
  return d;
}

export async function getMediaFiles(): Promise<{ videos: string[]; audios: string[] }> {
  const grab = async (node: string, field: string) => {
    try {
      const r = await fetchApi(`/object_info/${node}`);
      if (!r.ok) return [];
      const d = await r.json();
      const inp = d?.[node]?.input;
      const spec = (inp?.required || {})[field] || (inp?.optional || {})[field];
      const opts = Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options || [];
      return Array.isArray(opts) ? opts.filter((x: any) => typeof x === "string") : [];
    } catch {
      return [];
    }
  };
  const [videos, audios] = await Promise.all([grab("VHS_LoadVideo", "video"), grab("LoadAudio", "audio")]);
  return { videos, audios };
}

/** Copy a generated frame back into ComfyUI's input/ so the next clip can LoadImage it. */
export async function copyOutputToInput(filename: string, subfolder?: string, type?: string): Promise<string> {
  const r = await fetchApi(`${API}/copy_to_input`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename, subfolder: subfolder || "", type: type || "output" }),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "copy failed");
  return d.filename;
}

/** Copy a rendered clip's last frame into input/ (to seed a continuation). The route finds
 * `frames/<stem>_last*.png` next to the clip (stripping SaveVideo's trailing `_NNNNN_` off the
 * stem), else extracts the final frame with ffmpeg. Returns the input-folder filename.
 * SPEC_MINIMAX_H3_CONTINUE_AND_EXTEND.md §1. */
export async function getClipLastFrame(filename: string, subfolder = ""): Promise<string> {
  const r = await fetchApi(`${API}/clip_last_frame`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename, subfolder }),
  });
  const d = await r.json();
  if (!d.ok || !d.filename) throw new Error(d.error || "could not read the last frame");
  return d.filename;
}

/** Deletes a copy previously made by copyOutputToInput/copy_to_input — server refuses any
 * filename that doesn't start with the pack prefix (mmh3_), so it can never touch a user's own
 * input asset. Fire-and-forget: a failed cleanup is cosmetic, never worth failing the caller. */
export function discardInputCopy(filename: string) {
  fetchApi(`${API}/discard_input`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename }),
  }).catch(() => {});
}

export interface FaceScanShot {
  frame: number;
  faces: number;
  jpg?: string;
  boxes?: [number, number, number, number][];
}
export interface FaceScanResult {
  ok?: boolean;
  error?: string;
  busy?: boolean;
  cached?: boolean;
  shots: FaceScanShot[];
}

/** H3 Face Refine's own pre-scan route (SPEC_MINIMAX_H3_FACE_REFINE.md §6-A) — NOT under the
 * `/minimax_h3_one` prefix (a separate route registered by the pack's own backend), so this
 * calls fetchApi with the bare path rather than `${API}/...`. Decodes the WHOLE clip into
 * memory up front (CPU/RAM, not GPU/VRAM) — callers must cap `frame_load_cap` on a long clip
 * (see the byte-budget formula next to CHUNK_BUDGET_BYTES in galleryOverlay.ts) or a long/large
 * source can exhaust system RAM and hang the whole ComfyUI process (hit for real, 2026-09-12 —
 * SPEC §13). Only ever call this when nothing else is queued/running — the node's own lesson
 * (SPEC §21) is that scanning during another render can wedge the ComfyUI process. */
export async function scanFaceRefine(body: {
  video: string; detector: string; confidence: number; cut_detection: string; cut_threshold: number;
  skip_first_frames?: number; frame_load_cap?: number; select_every_nth?: number; select?: string;
}): Promise<FaceScanResult> {
  const r = await fetchApi("/h3_facerefine/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      skip_first_frames: 0, select_every_nth: 1,
      // Numbering MUST match H3FaceSelect's own manual-mode numbering ("left_most") or a pick
      // made here refines a different face at render time — picker_api.py defaults `select`
      // to "largest_face" when omitted, which disagrees with H3FaceSelect's manual ranking
      // (real bug: picked box 1, box 2 got refined instead — SPEC §20). Always send "manual".
      select: "manual",
      ...body,
    }),
  });
  const d = await r.json();
  if (d.error) throw new Error(d.error + (d.busy ? " (retry once the queue is clear)" : ""));
  return d;
}

export async function setLastResult(nodeId: string | number, opts: { image?: any; videoPath?: string } = {}) {
  const body: Record<string, any> = { unique_id: String(nodeId) };
  if (opts.image !== undefined) body.image = opts.image;
  if (opts.videoPath !== undefined) body.video_path = opts.videoPath;
  await fetchApi(`${API}/set_last_image`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});
}

export async function saveMeta(filename: string, subfolder: string, stateObj: any) {
  try {
    await fetchApi(`${API}/save_meta`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filename, subfolder: subfolder || "", meta: stateObj }) });
  } catch (e) {
    console.warn("[MMH3] saveMeta:", e);
  }
}

export async function pickChainFrame(images: { filename: string; subfolder: string; type: string }[]): Promise<{ ok: boolean; picked?: any; steppedBack?: boolean; checked?: any } | null> {
  try {
    const r = await fetchApi(`${API}/pick_chain_frame`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ images }) });
    const d = await r.json();
    return d.ok ? d : null;
  } catch (e) {
    console.warn("[MMH3] pickChainFrame:", e);
    return null;
  }
}

export interface StitchAudioOverride {
  filename: string;
  subfolder?: string;
  type?: "input" | "output";
  start?: number;
}

export async function stitchClips(
  clips: any[],
  filenamePrefix: string,
  trimSeconds: number | null,
  overlapSeconds: number | null,
  overrideAudio?: StitchAudioOverride | null
) {
  const r = await fetchApi(`${API}/stitch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clips,
      filename_prefix: filenamePrefix,
      trim_seconds: trimSeconds ?? null,
      overlap_seconds: overlapSeconds ?? null,
      override_audio: overrideAudio || null,
    }),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "stitch failed");
  return d;
}

export interface QueueStatus {
  running: number;
  pending: number;
  runningPromptIds: string[];
  pendingPromptIds: string[];
}

/**
 * ComfyUI의 실제 큐 상태 — 페이지를 새로고침하면 이 사이트가 자체적으로 추적하던 진행 중인
 * 생성(clip relay loop)은 다 끊기지만, ComfyUI 서버 자체는 그 작업을 계속 처리한다. 새로고침
 * 직후에도 "지금 뭔가 돌고 있다/기다리고 있다"는 사실만큼은 놓치지 않도록 별도로 폴링한다.
 */
export async function getQueueStatus(): Promise<QueueStatus> {
  try {
    const r = await fetchApi("/queue");
    if (!r.ok) return { running: 0, pending: 0, runningPromptIds: [], pendingPromptIds: [] };
    const d = await r.json();
    const running = (d.queue_running || []) as any[];
    const pending = (d.queue_pending || []) as any[];
    return {
      running: running.length,
      pending: pending.length,
      runningPromptIds: running.map((e) => e[1]),
      pendingPromptIds: pending.map((e) => e[1]),
    };
  } catch {
    return { running: 0, pending: 0, runningPromptIds: [], pendingPromptIds: [] };
  }
}

export async function freeMemory(opts: { unloadModels?: boolean; emptyCache?: boolean } = {}) {
  try {
    await fetchApi("/free", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ unload_models: opts.unloadModels ?? true, free_memory: opts.emptyCache ?? true }) });
  } catch {}
}

export async function interrupt(promptId?: string) {
  try {
    await fetchApi("/interrupt", promptId ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt_id: promptId }) } : { method: "POST" });
  } catch {}
}

export interface GalleryVideo {
  filename: string;
  subfolder?: string;
  type?: string;
  meta?: any;
}

export async function listVideos(subfolder?: string, opts: { offset?: number; limit?: number } = {}): Promise<{ videos: GalleryVideo[] } & Record<string, any>> {
  const { offset = 0, limit = 120 } = opts;
  const r = await fetchApi(`${API}/videos?offset=${offset}&limit=${limit}&subfolder=${encodeURIComponent(subfolder || "")}`);
  if (!r.ok) return { videos: [] };
  return r.json();
}

export interface GalleryImage {
  filename: string;
  subfolder: string;
  size?: number;
  mtime?: number;
  favorite?: boolean;
  prompt?: string;
  meta?: Record<string, any>;
  [key: string]: any;
}

// Image Generator's own dedicated listing (/minimax_h3_one/images) — separate route from
// /videos above, so the H3 image gallery is its own thing, not a filtered view of the
// video gallery's data. Node parity: api_minimax.js listImages.
export async function listImages(subfolder?: string, opts: { offset?: number; limit?: number; scope?: string } = {}): Promise<{ images: GalleryImage[] } & Record<string, any>> {
  const { offset = 0, limit = 120, scope = "" } = opts;
  // scope "" = the images (the server leaves the <folder>/frames last-frame extracts out); scope "frames" = only those frames
  const r = await fetchApi(`${API}/images?offset=${offset}&limit=${limit}&subfolder=${encodeURIComponent(subfolder || SUBFOLDER)}${scope ? `&scope=${encodeURIComponent(scope)}` : ""}`);
  if (!r.ok) return { images: [] };
  return r.json();
}

// Same /delete route the video gallery already uses — delete is filename+subfolder generic.
export async function deleteImage(filename: string, subfolder?: string): Promise<{ ok: boolean; error?: string }> {
  const r = await fetchApi(`${API}/delete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filename, subfolder: subfolder || "" }) });
  return r.json();
}

export function clipViewUrl(filename: string, subfolder?: string) {
  return `${BASE}/view?filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(subfolder || "")}&type=output`;
}

export function thumbUrl(filename: string, subfolder?: string) {
  return `${BASE}${API}/thumb?filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(subfolder || "")}`;
}

export async function revealOutputFolder(subfolder?: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetchApi(`${API}/reveal`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subfolder: subfolder || SUBFOLDER }) });
    if (r.status === 404) return { ok: false, error: "restart ComfyUI to enable this" };
    return await r.json();
  } catch (e: any) {
    return { ok: false, error: String(e) };
  }
}

export async function deleteVideo(filename: string, subfolder?: string): Promise<{ ok: boolean; error?: string }> {
  const r = await fetchApi(`${API}/delete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filename, subfolder: subfolder || "" }) });
  return r.json();
}

// The page's shared websocket client: ComfyUI sends a prompt's progress events only to the client that queued it, and the LLM live line
// (shared/llmLive.ts) listens on that socket.
const CLIENT_ID = LLM_LIVE_CLIENT_ID;

/**
 * Submits a small graph straight to /prompt and polls /history (no websocket needed —
 * polling is simpler than wiring up the progress socket this early). These native
 * Text/Image→Brief graphs run an actual local LLM model load + token generation, which can
 * genuinely take a couple minutes on a slow/large model (confirmed live: a real run logged
 * "Prompt executed in 129.19 seconds", just over the old 120s timeout, causing a false
 * "timed out waiting for ComfyUI" even though generation had already finished successfully) —
 * Some local models run even longer than that, so this is generous (20 min) rather than tight —
 * pair it with the Stop button (interrupt()) in promptEdit.ts rather than trying to guess a
 * "safe" ceiling, since a genuinely stuck run should be cancelled by the user, not by a timer.
 */
async function submitGraph(promptGraph: Record<string, any>, timeoutMs = 1_200_000): Promise<Record<string, any>> {
  const resp = await fetchApi("/prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: promptGraph, client_id: CLIENT_ID }),
  });
  const data = await resp.json();
  if (data.error) {
    const detail = data.node_errors ? ` (${Object.keys(data.node_errors).join(", ")})` : "";
    throw new Error((data.error.message || "queue failed") + detail);
  }
  const promptId = data.prompt_id as string;
  noteNativeGraph(promptGraph, promptId);   // a TextGenerate graph shows the LLM live line
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 700));
    const h = await fetchApi(`/history/${promptId}`);
    const hd = await h.json();
    const entry = hd[promptId];
    if (!entry) continue;
    if (entry.status?.completed) return entry.outputs || {};
    if (entry.status?.status_str === "error") throw new Error("native generation failed");
  }
  throw new Error("timed out waiting for ComfyUI");
}

// Keep every reference picture whole: pad to the batch size. A core without "Pad" yet stretches
// instead (nothing is cut off).
async function batchFit(): Promise<string> {
  try {
    const d = await (await fetchApi("/object_info/TJ_MultiImageLoader")).json();
    if (d.TJ_MultiImageLoader.input.required.scale_method[0].includes("Pad")) return "Pad";
  } catch {}
  return "Force Fit";
}

/** Native Image → Brief analysis — batches images through one CLIP call, no Ollama.
 * clipType picks the text-encoder architecture the CLIPLoader decodes with — H3's own vision
 * CLIP needs "minimax" (the default, every existing H3 call site relies on it); LTX Upscale's
 * vision CLIP needs "ltxv" (same type graphBuilder.ts's own LTX text encoder loads with) —
 * loading an LTX checkpoint as "minimax" (or vice versa) doesn't error cleanly, it just
 * produces garbage/empty output. */
export async function analyzeImagesNative(clipName: string, images: string[], promptText: string, clipType: string = "minimax"): Promise<string> {
  // LTX's GGUF text encoders load through TJ_LTX25ClipLoaderGGUF, not core CLIPLoader — same
  // branch graphBuilder.ts's buildLtxUpscaleGraph uses for the render path.
  const isGgufLtx = clipType === "ltxv" && clipName.toLowerCase().endsWith(".gguf");
  const g = {
    clip: isGgufLtx
      ? { class_type: "TJ_LTX25ClipLoaderGGUF", inputs: { clip_name: clipName } }
      : { class_type: "CLIPLoader", inputs: { clip_name: clipName, type: clipType, device: "default" } },
    batch: {
      class_type: "TJ_MultiImageLoader",
      inputs: {
        image_paths_json: JSON.stringify(images),
        auto_set: true,
        match_mode: "Megapixel",
        resize_input: "none",
        edge_size: 1024,
        custom_width: 1024,
        custom_height: 1536,
        megapixel: 1.0,
        interpolation: "lanczos",
        scale_method: await batchFit(),
        pad_color: loadNativeLLMOpts().pad_color,
        batch_select: "",
      },
    },
    gen: await nativeGenNode(["clip", 0], promptText, { images: ["batch", 0], maxLength: 1024 }),
    out: { class_type: "TJStudioOneTextOutput", inputs: { text: ["gen", 0] } },
  };
  const outputs = await submitGraph(g);
  const text = outputs?.out?.text?.[0];
  if (!text) throw new Error("native analysis produced no text");
  return text;
}

/** Native brief writing — text-only counterpart to analyzeImagesNative(). clipType: see there. */
export async function writeBriefNative(clipName: string, systemPrompt: string, userPrompt: string, clipType: string = "minimax"): Promise<string> {
  const isGgufLtx = clipType === "ltxv" && clipName.toLowerCase().endsWith(".gguf");
  const g = {
    clip: isGgufLtx
      ? { class_type: "TJ_LTX25ClipLoaderGGUF", inputs: { clip_name: clipName } }
      : { class_type: "CLIPLoader", inputs: { clip_name: clipName, type: clipType, device: "default" } },
    gen: await nativeGenNode(["clip", 0], `${systemPrompt}\n\n${userPrompt}`, { images: null, maxLength: 2048 }),
    out: { class_type: "TJStudioOneTextOutput", inputs: { text: ["gen", 0] } },
  };
  const outputs = await submitGraph(g);
  const text = outputs?.out?.text?.[0];
  if (!text) throw new Error("native brief-writing produced no text");
  return text;
}

/**
 * OpenRouter counterparts to analyzeImagesNative / writeBriefNative — used when the H3 LLM
 * backend is set to "openrouter" in Settings. The key lives server-side (.env, shared with the
 * music + image nodes); the model id is passed through. 원본 근거: api_minimax.js (node d1bc4d6).
 */
export async function analyzeImagesOpenRouter(images: string[], promptText: string, orModel?: string): Promise<string> {
  const r = await fetchApi(`${API}/llm/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ images, prompt: promptText, or_model: orModel || "" }),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "OpenRouter analyze failed");
  return d.text;
}

export async function writeBriefOpenRouter(systemPrompt: string, userPrompt: string, orModel?: string, maxTokens = 2000): Promise<string> {
  const r = await fetchApi(`${API}/llm/write_brief`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ system: systemPrompt, user: userPrompt, or_model: orModel || "", max_tokens: maxTokens }),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "OpenRouter brief failed");
  return d.text;
}

// "Connect Custom" backend — any OpenAI-style Chat Completions server. The endpoint is
// { baseUrl, model, context, role? }; role picks which stored API key the server uses
// ("vision" / "brief" by default, "ltx" for LTX Upscale). The key itself is only ever sent by
// customLLMControls' Connect & test (shared/customLlmControls.ts).
export interface CustomEndpoint { baseUrl: string; model: string; context?: number; role?: string }

export async function analyzeImagesCustom(images: string[], promptText: string, ep: CustomEndpoint): Promise<string> {
  const r = await fetchApi(`${API}/llm/custom_analyze`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ images, prompt: promptText, base_url: ep.baseUrl, model: ep.model, context: ep.context || 0, role: ep.role }),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "Custom vision failed");
  return d.text;
}

export async function writeBriefCustom(systemPrompt: string, userPrompt: string, ep: CustomEndpoint): Promise<string> {
  const r = await fetchApi(`${API}/llm/custom_write_brief`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ system: systemPrompt, user: userPrompt, base_url: ep.baseUrl, model: ep.model, context: ep.context || 0, role: ep.role }),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "Custom brief failed");
  return d.text;
}

/**
 * Local Llama.cpp GGUF vision — describes ONE image. This is the same
 * /tj_studio_one/llm/image_to_prompt route the image tools' shared Enhance/Image→Prompt panel
 * already uses, served by this pack's own backend (dynamically loads TJ_NODE's
 * image_to_prompt.py). Unlike the native TextGenerate path, it takes one image per call — no
 * true multi-image batching — so the caller loops this once per reference image.
 */
export async function analyzeImageLlama(imageB64: string, ggufModel: string, mmprojFile: string, customInstruction: string, nCtx?: number, maxTokens?: number): Promise<string> {
  const r = await fetchApi(`/tj_studio_one/llm/image_to_prompt`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      image_b64: imageB64, backend: "local",
      gguf_model: ggufModel || "", mmproj_file: mmprojFile || "none",
      vision_task: "Caption (plain description)",
      custom_instruction: customInstruction || "",
      n_ctx: nCtx || 16000,
      max_tokens: maxTokens || 1200,
    }),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "Llama GGUF vision failed");
  return d.result;
}

/**
 * Local Llama.cpp GGUF vision, ALL images in ONE request ("Analyze images: all at once").
 * Same route as analyzeImageLlama; the server hands the pictures to the core LLMSession,
 * which sends each as its own image part and runs the model once. Only for models that
 * can take several pictures - the page offers it as a GGUF setting (h3LlamaImageMode).
 */
export async function analyzeImagesLlamaBatch(imagesB64: string[], ggufModel: string, mmprojFile: string, customInstruction: string, nCtx: number, maxTokens: number): Promise<string> {
  const r = await fetchApi("/tj_studio_one/llm/image_to_prompt", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      images_b64: imagesB64, backend: "local",
      gguf_model: ggufModel || "", mmproj_file: mmprojFile || "none",
      custom_instruction: customInstruction || "",
      n_ctx: nCtx || 16000,
      max_tokens: maxTokens || 1200,
    }),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "Llama GGUF vision failed");
  return d.result;
}

/** Local Llama.cpp GGUF brief writing — /tj_studio_one/llm/enhance with model_format
 *  "Minimax H3 (Video)", the same instruction TJ_NODE's model_formats.json entry supplies to
 *  the native/OpenRouter paths (that route builds its own system prompt server-side from
 *  model_format). n_ctx defaults to 16000, not the route's own 4096 default — the H3
 *  instruction (guide text + few-shot examples) plus a real user request measured 5436 tokens
 *  on its own in testing, already over 4096 before generation even starts (observed failure: a
 *  silent empty result, no error — the request just had no room left to answer in). max_tokens
 *  defaults to 4096: a real full brief (opening style + multiple [Shot N] + Ambient sound +
 *  Music) got cut off mid-sentence at 2000 in testing — a truncated brief is exactly as
 *  unusable as an empty one, so this needs real headroom, not just enough to avoid an error. */
export async function writeBriefLlama(userPrompt: string, ggufModel: string, nCtx?: number, maxTokens?: number): Promise<string> {
  const r = await fetchApi(`/tj_studio_one/llm/enhance`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: userPrompt, backend: "local",
      gguf_model: ggufModel || "",
      n_ctx: nCtx || 16000,
      model_format: "Minimax H3 (Video)",
      purpose: "Video",
      max_tokens: maxTokens || 4096,
    }),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "Llama GGUF brief failed");
  return d.result;
}
