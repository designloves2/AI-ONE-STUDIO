// graphBuilder.ts — MiniMax H3 워크플로 그래프 빌더 (원본: web/minimax/graph_builder_minimax.js)
// state를 ComfyUI API 그래프(JSON)로 조립한다. 순수 로직이라 거의 그대로 이식.
import type { MinimaxState, LoraEntry } from "./core";
import { refModActive, addRefModToGraph } from "./refmod";
import { codecActive, codecOf, addCodecLora, swapCodecEncode } from "./codecopsd";
import { randomSeed, SUBFOLDER, FPS, resolveResolution, computeRtxTarget, hiresActive, hiresSizes, hiresMp, hiresSplitStep, hiresTotalSteps, framesToSeconds, ONE_TAKE_OVERLAP_FRAMES, attnForwardBlockedReason, blockCacheBlockedReason, h3OptimizerBlockedReason, pddFileForMode, anyflowFileForMode, CHARSHEET_FRAMES, CHARSHEET_DEFAULT_FRAME_INDICES, TAOMATE_MAX_MP } from "./core";

export { ONE_TAKE_OVERLAP_FRAMES };

const N = {
  unet: "MM:unet",
  clip: "MM:clip",
  vaeV: "MM:vae_video",
  vaeA: "MM:vae_audio",
  sage: "MM:sage",
  memSage: "MM:mem_sage",
  solSched: "MM:sol_sched",
  fusedMod: "MM:fused_mod",
  ckAttn: "MM:ck_attn",
  torch: "MM:torch",
  shift: "MM:sigma_shift",
  fbcache: "MM:fbcache",
  h3mem: "MM:h3_mem",
  h3sparse: "MM:h3_sparse",
  sla: "MM:sla_attn",
  sol: "MM:solattn",
  spectrum: "MM:spectrum",
  turbo: "MM:turbo_lora",
  slaTurboLora: "MM:sla_turbo_lora",
  pdd: "MM:pdd_acc",
  preview: "MM:preview",
  cond: "MM:cond",
  freeClipVram: "MM:free_clip_vram",
  refModLoader: "MM:refmod_loader",
  refModApply: "MM:refmod_apply",
  refModApplyHr: "MM:refmod_apply_hr",
  noise: "MM:noise",
  sampSel: "MM:sampler_sel",
  sched: "MM:scheduler",
  guider: "MM:guider",
  sampler: "MM:sampler",
  decode: "MM:decode",
  decodeA: "MM:decode_audio",
  upModel: "MM:upscale_model",
  upApply: "MM:upscale",
  rtx: "MM:rtx",
  rtxCrop: "MM:rtx_crop",
  fvsrPipe: "MM:flashvsr_pipe",
  fvsr: "MM:flashvsr",
  deblurR: "MM:deblur",
  video: "MM:video",
  save: "MM:save_video",
  videoRaw: "MM:video_raw",
  saveRaw: "MM:save_video_raw",
  lastF: "MM:last_frame",
  saveLF: "MM:save_last_frame",
  tailF: "MM:tail_frames",
  tailPrev: "MM:tail_preview",
  loadFirst: "MM:load_first",
  loadLast: "MM:load_last",
  loadFirstResize: "MM:load_first_resize",
  loadLastResize: "MM:load_last_resize",
  ref: (i: number) => `MM:ref_${i}`,
  refResize: (i: number) => `MM:ref_resize_${i}`,
  refVid: (i: number) => `MM:refvid_${i}`,
  refVidResize: (i: number) => `MM:refvid_resize_${i}`,
  refAud: (i: number) => `MM:refaud_${i}`,
  refAudTrim: (i: number) => `MM:refaud_trim_${i}`,
  audioLock: "MM:audio_lock",
  lockAud: "MM:lock_audio",
  lockAudTrim: "MM:lock_audio_trim",
  chkLoad: "MM:h3_chk_load",
  continuation: "MM:h3_continuation",
  hrSplit: "MM:hr_split_sigmas",
  hrSep: "MM:hr_separate",
  hrUp: "MM:hr_latent_upscale",
  hrCat: "MM:hr_concat",
  hrLock: "MM:hr_audio_lock",
  hrShift: "MM:hr_sigma_shift",
  hrPdd: "MM:hr_turbo_lora",
  codecLora: "MM:codecopsd_lora",
  codecLoraHr: "MM:hr_codecopsd_lora",
  taoSampler: "MM:tao_sampler",
  hrUnet: "MM:hr_unet",
  hrMem: "MM:hr_h3_mem",
  hrSparse: "MM:hr_block_sparse",
  hrGuider: "MM:hr_guider",
  hrSampler: "MM:hr_sampler",
  hrCond: "MM:hr_cond",
  hrTiled: "MM:hr_tiled_upscale",
  hrNeg: "MM:hr_tiled_negative",
  hrEnc: "MM:hr_encode",
  hrAv0: "MM:hr_av_source",
  hrAudSep: "MM:hr_audio_sep",
  hrFirst: "MM:hr_first_frame",
  hrLast: "MM:hr_last_frame",
  hrDecode: "MM:hr_decode",
  hrCond2: "MM:hr_cond_final",
  hrLora: (i: number) => `MM:hr_lora${i}`,
  chkSave: "MM:h3_chk_save",
};
export const NODE_IDS = N;

export const TAIL_CANDIDATES = 8;

type Graph = Record<string, any>;
type Avail = Record<string, boolean>;
const has = (avail: Avail | undefined, name: string) => !!(avail && avail[name]);

export function previewNodeKey(nodeId: string | number) {
  return `MMH3_preview_${nodeId}`;
}

// Builds the RTXVideoSuperResolution node (+ an optional ImageCrop node ahead of it for the
// "wh" size mode's forced crop, per computeRtxTarget) and returns the final image link plus
// the {method, ...} descriptor buildPreset()/gallery cards already display.
function buildRtxNode(
  g: Graph,
  ids: { crop: string; rtx: string },
  images: any,
  state: Parameters<typeof computeRtxTarget>[0],
  srcW: number,
  srcH: number
) {
  const t = computeRtxTarget(state, srcW, srcH);
  if (t.crop) {
    g[ids.crop] = { class_type: "ImageCrop", inputs: {
      image: images, width: t.crop.width, height: t.crop.height, x: t.crop.x, y: t.crop.y,
    } };
    images = [ids.crop, 0];
  }
  g[ids.rtx] = t.resizeType === "scale by multiplier"
    ? { class_type: "RTXVideoSuperResolution", inputs: {
        images, resize_type: "scale by multiplier", "resize_type.scale": t.scale, quality: (state as any).rtxQuality || "ULTRA",
      } }
    : { class_type: "RTXVideoSuperResolution", inputs: {
        images, resize_type: "target dimensions",
        "resize_type.width": t.width, "resize_type.height": t.height, quality: (state as any).rtxQuality || "ULTRA",
      } };
  const upscaleUsed = t.resizeType === "scale by multiplier"
    ? { method: "rtx" as const, scale: t.scale, quality: (state as any).rtxQuality || "ULTRA" }
    : { method: "rtx" as const, width: t.width, height: t.height, quality: (state as any).rtxQuality || "ULTRA" };
  return { images: [ids.rtx, 0], upscaleUsed };
}

// Writes the final video-save step: VHS_VideoCombine's nvenc_h264-mp4 format (real NVIDIA
// GPU/NVENC hardware encoding) when the pack is installed, falling back to ComfyUI core's
// CreateVideo -> SaveVideo pair (CPU software encoding via PyAV/libx264) otherwise — same
// "missing pack disables the feature, not the whole prompt" policy as every other optional
// node here. VHS reports its saved file under a `gifs` key; api.ts already normalizes that
// the same way `images` is read for every save node, so nothing downstream needs to change.
function saveVideoNode(
  g: Graph,
  ids: { video: string; save: string },
  images: any,
  audio: any,
  fps: number,
  filenamePrefix: string,
  avail: Avail | undefined,
  preview = false
) {
  if (has(avail, "VHS_VideoCombine")) {
    g[ids.save] = { class_type: "VHS_VideoCombine", inputs: {
      images, audio, frame_rate: fps, loop_count: 0,
      filename_prefix: filenamePrefix, format: "video/nvenc_h264-mp4",
      // preview:true (Postprocess's Preview button) never writes into the real output/ gallery —
      // save_output:false routes VHS's own save into ComfyUI's temp/ dir instead (the caller is
      // responsible for pointing `filenamePrefix` at TEMP_PREVIEW_SUBFOLDER when preview is set).
      pingpong: false, save_output: !preview,
    } };
  } else {
    g[ids.video] = { class_type: "CreateVideo", inputs: { images, fps, audio } };
    g[ids.save] = { class_type: "SaveVideo", inputs: {
      video: [ids.video, 0], filename_prefix: filenamePrefix, format: "auto", codec: "auto",
    } };
  }
}

export interface FlashVSRParams {
  model?: string;
  mode?: string;
  scale?: number;
  colorFix?: boolean;
  tileSize?: number;
  tileOverlap?: number;
  seed?: number;
}

// FlashVSR VSR (lihaoyun6/ComfyUI-FlashVSR_Ultra_Fast) — shared by the inline per-clip upscale
// (buildClipGraph) and the gallery's standalone post-process (buildUpscaleGraph). Only 8 fields
// are exposed in the UI (model/mode/scale/color fix/tile size/tile overlap/seed/seed control);
// everything else below is fixed at the values from the shipped API workflow
// ([TJ]FlashVSR-Upscale.json) and never surfaced.
function buildFlashVSR(g: Graph, pipeId: string, nodeId: string, p: FlashVSRParams, images: any) {
  // Seed 0 means a random seed. Set on the params object itself so flashvsrUsed() (clip metadata) records the seed that ran.
  if (p && p.seed != null && Number(p.seed) === 0) p.seed = randomSeed();
  g[pipeId] = { class_type: "FlashVSRInitPipe", inputs: {
    model: p.model || "FlashVSR-v1.1",
    mode: p.mode || "tiny",
    alt_vae: "none",
    force_offload: true,
    precision: "bf16",
    device: "cuda:0",
    attention_mode: "sparse_sage_attention",
  } };
  g[nodeId] = { class_type: "FlashVSRNodeAdv", inputs: {
    pipe: [pipeId, 0],
    frames: images,
    // FlashVSRNodeAdv's own `scale` is an INT combo, 2-4 only (no 1x, no fractional).
    scale: Math.min(4, Math.max(2, Math.round(p.scale ?? 2))),
    color_fix: p.colorFix !== false,
    tiled_vae: true,
    tiled_dit: true,
    tile_size: p.tileSize ?? 384,
    tile_overlap: p.tileOverlap ?? 32,
    unload_dit: false,
    sparse_ratio: 2,
    kv_ratio: 3,
    local_range: 11,
    seed: p.seed ?? 42,
  } };
}
// ReCaVSR (PedroMarinhoDev/ComfyUI-ReCaVSR) and RelayVSR (ComfyUI core) — two more video super-resolution methods, used by the
// inline per-clip Upscale and by Postprocess. Node ids are made per caller (the "MM:" and "PPX:" families).
function vsrIds(prefix: string) {
  return {
    rcLoad: `${prefix}recavsr_load`, rcVae: `${prefix}recavsr_vae`, rcUp: `${prefix}recavsr`, rcFrames: `${prefix}recavsr_frames`,
    rlUnet: `${prefix}relayvsr_unet`, rlVae: `${prefix}relayvsr_vae`, rlCond: `${prefix}relayvsr_cond`,
    rlSamp: `${prefix}relayvsr_sampler`, rlDec: `${prefix}relayvsr_decode`,
  };
}
const VSR_MM = vsrIds("MM:");
const VSR_PP = vsrIds("PPX:");

export interface RecaVsrParams {
  transformer?: string; vae?: string; scale?: number; colorFix?: string; seed?: number; decoder?: string; kernels?: string;
  kvOffload?: boolean; encoder?: string;
}
export interface RelayVsrParams { unet?: string; vae?: string; seed?: number }

/** ReCaVSR: ReCaVSRLoader -> ReCaVSRUpscale (frames in, a VIDEO out) -> GetVideoComponents (frames again, so the rest of the
 *  graph — audio, saving, the next step — works on frames like every other method). Returns the frames link. */
function buildReCaVSR(g: Graph, ids: ReturnType<typeof vsrIds>, p: RecaVsrParams, images: any, fps: number, avail: Avail | undefined) {
  if (!has(avail, "ReCaVSRUpscale") || !has(avail, "ReCaVSRLoader") || !has(avail, "GetVideoComponents"))
    throw new Error("ReCaVSR is not installed (ReCaVSRLoader / ReCaVSRUpscale) — run install_requirements and restart ComfyUI.");
  if (!p.transformer) throw new Error("ReCaVSR: no transformer file selected — pick one in Settings → UpScale Model.");
  const decoder = p.decoder || "flashdecoder";
  if (decoder === "vae" && !p.vae) throw new Error("ReCaVSR: the 'vae' decoder needs the Wan 2.2 VAE — pick it in Settings → UpScale Model.");
  g[ids.rcLoad] = { class_type: "ReCaVSRLoader", inputs: { transformer: p.transformer } };
  const inputs: Record<string, any> = {
    model: [ids.rcLoad, 0], images,
    scale: Math.min(8, Math.max(0.5, p.scale ?? 2)),
    color_fix: p.colorFix || "wavelet",
    seed: Math.max(0, Math.round(Number(p.seed ?? 42)) || 0),
    decoder,
    kernels: p.kernels || "fast",
    kv_offload: !!p.kvOffload,
    encoder: p.encoder || "auto",
    fps: Math.round(fps || FPS) || FPS,
  };
  if (decoder === "vae") {
    g[ids.rcVae] = { class_type: "VAELoader", inputs: { vae_name: p.vae } };
    inputs.vae = [ids.rcVae, 0];
  }
  g[ids.rcUp] = { class_type: "ReCaVSRUpscale", inputs };
  g[ids.rcFrames] = { class_type: "GetVideoComponents", inputs: { video: [ids.rcUp, 0] } };
  return [ids.rcFrames, 0];
}
/** VAE Decode of an H3 video: CrispVAE when the server can use it, else `vae` (TJH3VideoDecode in the node pack decides when it runs). */
function decodeVideo(samples: any, vae: any, decoder: string | undefined, avail: Avail | undefined) {
  return has(avail, "TJH3VideoDecode")
    ? { class_type: "TJH3VideoDecode", inputs: { samples, vae, decoder: decoder || "" } }
    : { class_type: "VAEDecode", inputs: { samples, vae } };
}

export function recavsrUsed(p: RecaVsrParams) {
  return {
    method: "recavsr" as const, scale: p.scale ?? 2, colorFix: p.colorFix || "wavelet", decoder: p.decoder || "flashdecoder",
    kernels: p.kernels || "fast", kvOffload: !!p.kvOffload, encoder: p.encoder || "auto", seed: p.seed ?? 42,
    transformer: p.transformer || "",
  };
}
function recavsrParamsFromState(state: MinimaxState): RecaVsrParams {
  return {
    transformer: state.recavsrTransformer, vae: state.recavsrVae, scale: state.recavsrScale, colorFix: state.recavsrColorFix,
    seed: state.recavsrSeed, decoder: state.recavsrDecoder, kernels: state.recavsrKernels,
    kvOffload: state.recavsrKvOffload, encoder: state.recavsrEncoder,
  };
}

/** RelayVSR: UNETLoader -> RelayVSRConditioning -> KSampler (1 step, cfg 1) -> VSRDecode. The upscale factor is the model's own
 *  (the x2 file doubles, the x4 file quadruples). Returns the frames link. */
function buildRelayVSR(g: Graph, ids: ReturnType<typeof vsrIds>, p: RelayVsrParams, images: any, avail: Avail | undefined) {
  if (!has(avail, "RelayVSRConditioning") || !has(avail, "VSRDecode"))
    throw new Error("RelayVSR is not available (RelayVSRConditioning / VSRDecode are ComfyUI core nodes) — update ComfyUI.");
  if (!p.unet) throw new Error("RelayVSR: no model selected — pick the RelayVSR UNET in Settings → UpScale Model.");
  if (!p.vae) throw new Error("RelayVSR: no VAE selected — pick the RelayVSR VAE in Settings → UpScale Model.");
  g[ids.rlUnet] = { class_type: "UNETLoader", inputs: { unet_name: p.unet, weight_dtype: "default" } };
  g[ids.rlCond] = { class_type: "RelayVSRConditioning", inputs: { model: [ids.rlUnet, 0], images } };
  g[ids.rlSamp] = { class_type: "KSampler", inputs: {
    model: [ids.rlUnet, 0], positive: [ids.rlCond, 0], negative: [ids.rlCond, 0], latent_image: [ids.rlCond, 1],
    seed: p.seed ?? 42, steps: 1, cfg: 1, sampler_name: "euler", scheduler: "simple", denoise: 1,
  }};
  // the Flash decoder must have the model's factor: picking the x4 model is enough, its decoder follows
  const factor = p.unet.match(/relayvsr_x([24])_/i)?.[1];
  const vae = factor ? p.vae.replace(/(relayvsr_flash_vae_x)[24]/i, `$1${factor}`) : p.vae;
  g[ids.rlVae] = { class_type: "VAELoader", inputs: { vae_name: vae } };
  g[ids.rlDec] = { class_type: "VSRDecode", inputs: { vae: [ids.rlVae, 0], samples: [ids.rlSamp, 0], images, detail: 1 } };
  return [ids.rlDec, 0];
}
export function relayvsrUsed(p: RelayVsrParams) {
  return { method: "relayvsr" as const, model: p.unet || "", vae: p.vae || "", seed: p.seed ?? 42 };
}
function relayvsrParamsFromState(state: MinimaxState): RelayVsrParams {
  return { unet: state.relayvsrUnet, vae: state.relayvsrVae, seed: state.relayvsrSeed ?? 42 };
}

export interface TaoMateParams {
  unet?: string; lora?: string; upsampler?: string; scale?: number; steps?: number; seed?: number; maxMp?: number; shortEdge?: number;
  refs?: string[]; clipName?: string; vaeVideo?: string; videoDecoder?: string; vaeAudio?: string; srcW?: number; srcH?: number; frames?: number; fps?: number; hasAudio?: boolean;
}
/** TaoMate-RefVSR (1Kynx/ComfyUI-TaoMate-RefVSR): the finished frames go back through MiniMax H3 Ref2VA with the RefVSR LoRA —
 *  VIDEO → Prepare (VAE encode) → latent upsampler → 1–2 Euler steps from sigma 0.5 → decode → Finish (crops the padding).
 *  The whole clip runs at once, so the output size is what decides whether it fits the card; p.maxMp stops a run that does not.
 *  l = links { images, audio, clip, vae, audioVae } (missing loaders are added). Returns the frames link. */
export const TAOMATE_NODES = ["TaoMateUpsamplerLoader", "TaoMateVSRPrepare", "TaoMateVSRConditioning", "TaoMateVSRSampling", "TaoMateVSRFinish", "MiniMaxH3LatentUpscaleWithModel"];
const TAOMATE_PROMPT = "Restore natural detail and clarity. Preserve the original content, style, framing, lighting, colors and motion. "
  + "Use any reference images only for details that match the scene. Keep textures stable across frames without introducing new elements.";
/** What the run costs: the working area (sides padded to 128 px, as the node does) × scale², scaled to a 10 s (243 frame) clip. */
export function taomateLoad(w: number, h: number, frames: number, scale: number) {
  const pad = (v: number) => Math.ceil(v / 128) * 128;
  return pad(w) * pad(h) * scale * scale / 1e6 * (Math.max(1, frames || 243) / 243);
}
function buildTaoMate(g: Graph, prefix: string, p: TaoMateParams, l: { images: any; audio?: any; clip?: any; vae?: any; audioVae?: any }, avail: Avail | undefined) {
  const miss = TAOMATE_NODES.filter(n => !has(avail, n));
  if (miss.length) throw new Error(`TaoMate-RefVSR is not installed (${miss.join(", ")}) — run install_requirements and restart ComfyUI.`);
  for (const [v, name] of [[p.unet, "H3 Ref2VA model"], [p.lora, "RefVSR LoRA"], [p.upsampler, "latent upsampler"]])
    if (!v || v === "none") throw new Error(`TaoMate-RefVSR: no ${name} selected — pick it in Settings → UpScale Model.`);
  const scale = Math.min(4, Math.max(2, Math.round(p.scale ?? 2)));
  const load = p.srcW && p.srcH ? taomateLoad(p.srcW, p.srcH, p.frames || 0, scale) : 0, max = p.maxMp ?? TAOMATE_MAX_MP;
  if (load > max) throw new Error(`TaoMate-RefVSR: ${p.srcW}×${p.srcH} ×${scale} (${p.frames || "?"} frames) needs a load of ${load.toFixed(1)}, above the limit of ${max}. `
    + "Generate smaller (about 0.5 MP) or shorter, or raise Max load if your GPU has more than 16 GB.");
  const id = (n: string) => `${prefix}tao_${n}`, add = (n: string, class_type: string, inputs: Record<string, any>): any => { g[id(n)] = { class_type, inputs }; return [id(n), 0]; };
  const clip = l.clip || add("clip", "CLIPLoader", { clip_name: p.clipName, type: "minimax", device: "default" });
  const vae = l.vae || add("vae", "VAELoader", { vae_name: p.vaeVideo });
  const audioVae = l.audioVae || add("audio_vae", "VAELoader", { vae_name: p.vaeAudio });
  const video = add("video", "CreateVideo", { images: l.images, fps: p.fps || FPS, ...(l.audio ? { audio: l.audio } : {}) });
  const prep = add("prepare", "TaoMateVSRPrepare", { video, vae, audio_vae: audioVae, scale, output_width: 0, output_height: 0 });
  const upModel = add("up_model", "TaoMateUpsamplerLoader", { model_name: p.upsampler });
  const up = add("upsample", "MiniMaxH3LatentUpscaleWithModel", { model: upModel, samples: prep, width: [id("prepare"), 1], height: [id("prepare"), 2] });
  const cond: Record<string, any> = { clip, vae, prompt: TAOMATE_PROMPT, short_edge: Math.round((p.shortEdge ?? 768) / 32) * 32 };
  (p.refs || []).filter(Boolean).slice(0, 9).forEach((image, i) => { cond[`reference_${i + 1}`] = add(`ref${i}`, "LoadImage", { image }); });
  const conditioning = add("cond", "TaoMateVSRConditioning", cond);
  let model = add("unet", "UNETLoader", { unet_name: p.unet, weight_dtype: "default" });
  model = add("lora", "LoraLoaderModelOnly", { model, lora_name: p.lora, strength_model: 1 });
  if (has(avail, "ModelAttentionBackend")) model = add("attn", "ModelAttentionBackend", { model, attention: "comfy kitchen attention" });
  if (has(avail, "BlockSparseAttention")) model = add("sparse", "BlockSparseAttention", { model,
    selection: "spark-attn", "selection.keep_percent": 20, start_percent: 0, end_percent: 1, dense_blocks: "",
    min_tokens: 12288, extra_tokens: 256, sink_conditioning: "exact_kv_and_rows", verbose: false });
  add("inputs", "TaoMateVSRSampling", { model, samples: up, steps: Math.min(4, Math.max(1, Math.round(p.steps ?? 2))), sigma: 0.5, seed: p.seed ?? 42 });
  add("guider", "BasicGuider", { model: [id("inputs"), 0], conditioning });
  add("sampler_sel", "KSamplerSelect", { sampler_name: "euler" });
  const out = add("sampler", "SamplerCustomAdvanced", { noise: [id("inputs"), 2], guider: [id("guider"), 0], sampler: [id("sampler_sel"), 0],
    sigmas: [id("inputs"), 3], latent_image: [id("inputs"), 1] });
  const dec = decodeVideo(out, vae, p.videoDecoder, avail);
  const frames = add("decode", dec.class_type, dec.inputs);
  const fin = add("finish", "TaoMateVSRFinish", { images: frames, info: [id("prepare"), 3] });
  return add("frames", "GetVideoComponents", { video: fin });
}
export function taomateUsed(p: TaoMateParams) {
  return { method: "taomate" as const, scale: p.scale ?? 2, steps: p.steps ?? 2, seed: p.seed ?? 42, references: (p.refs || []).filter(Boolean).length, lora: p.lora || "" };
}
/** Settings of the TaoMate method from the panel state; refs = the clip's own reference pictures (input files). */
export function taomateParamsFromState(state: MinimaxState, refs: (string | null | undefined)[] = []): TaoMateParams {
  return {
    unet: state.taoUnet, lora: state.taoLora, upsampler: state.taoUpsampler, scale: state.taoScale, steps: state.taoSteps, seed: state.taoSeed,
    maxMp: state.taoMaxMp, shortEdge: state.taoShortEdge, refs: state.taoUseRefs === false ? [] : ((refs || []).filter(Boolean) as string[]).slice(0, 3),
    clipName: state.clipName, vaeVideo: state.vaeVideo, videoDecoder: state.videoDecoder, vaeAudio: state.vaeAudio,
  };
}

/** Normalizes a flashvsr params object into the shape saved as clip metadata's upscale.* field. */
export function flashvsrUsed(p: FlashVSRParams) {
  return {
    method: "flashvsr" as const,
    model: p.model || "FlashVSR-v1.1",
    mode: p.mode || "tiny",
    scale: p.scale ?? 2,
    colorFix: p.colorFix !== false,
    tileSize: p.tileSize ?? 384,
    tileOverlap: p.tileOverlap ?? 32,
    seed: p.seed ?? 42,
  };
}
/** state.flashvsr* -> the FlashVSRParams shape buildFlashVSR/flashvsrUsed take, so
 * buildClipGraph's inline path and the gallery's own opts.flashvsr passthrough share one shape. */
function flashvsrParamsFromState(state: MinimaxState): FlashVSRParams {
  return {
    model: state.flashvsrModel, mode: state.flashvsrMode, scale: state.flashvsrScale,
    colorFix: state.flashvsrColorFix, tileSize: state.flashvsrTileSize,
    tileOverlap: state.flashvsrTileOverlap, seed: state.flashvsrSeed,
  };
}

/** Resolves turboMode "larryvrh"/"pdd" down to "none" if its file isn't actually set.
 * PDD is core-native since ComfyUI v0.35.0 (#15908) — the ComfyUI-converted Acc file loads
 * as a plain model-only LoRA (no apply node, no dedicated pack), so only a missing file
 * forces the fallback now, same shape as larryvrh's below. */
export function turboEffective(state: MinimaxState, avail?: Avail): string {
  // larryvrh / SLA Turbo were removed from the Turbo menu; an old saved state falls back to normal steps
  if (state.turboMode === "larryvrh" || state.turboMode === "lightx2v") return "none";
  if (state.turboMode === "anyflow2") {
    if (!anyflowFileForMode(state)) return "none";
    if (avail && Object.keys(avail).length && (!avail.AnyFlow2LoraLoader || !avail.AnyFlow2Sigmas)) return "none";
    return "anyflow2";
  }
  if (state.turboMode === "pdd") {
    if (!pddFileForMode(state)) return "none";
    return "pdd";
  }
  return state.turboMode || "none";
}

/** Why the selected turbo is not running (null when it is, or when Turbo is off) — the node's effectiveTurbo().reason. */
export function turboFallbackReason(state: MinimaxState, avail?: Avail): string | null {
  const want = state.turboMode || "none";
  if (want === "none" || turboEffective(state, avail) !== "none") return null;
  if (want === "larryvrh" || want === "lightx2v") return "This Turbo method was removed — pick Turbo LoRA (Basic) or AnyFlow2.";
  if (want === "anyflow2") {
    if (!anyflowFileForMode(state)) return "No AnyFlow2 LoRA (.pt) set for this mode — turbo skipped.";
    return "The AnyFlow2 nodes are not installed (custom_nodes/AnyFlow2) — turbo skipped.";
  }
  return "No PDD Acc file set for this mode — turbo skipped.";
}

// Turbo methods that distil a fixed sampler contract (12/3 shift, euler): Turbo LoRA (Basic) and AnyFlow2.
export const isDistilled = (state: MinimaxState, avail?: Avail): boolean => { const m = turboEffective(state, avail); return m === "pdd" || m === "anyflow2"; };
// The LoRA node of that turbo. AnyFlow2 needs its own loader (fused-layer mapping + basis head).
function distilledLoraNode(state: MinimaxState, avail: Avail | undefined, model: any): any {
  if (turboEffective(state, avail) === "anyflow2")
    return { class_type: "AnyFlow2LoraLoader", inputs: { model, lora_name: anyflowFileForMode(state), strength: state.anyflowStrength ?? 1.0 } };
  return { class_type: "LoraLoaderModelOnly", inputs: { model, lora_name: pddFileForMode(state), strength_model: state.pddLoraStrength ?? 1.0 } };
}
// The sigma schedule: AnyFlow2 has its own (4 steps, t2va / ref2va), everything else a BasicScheduler.
function sigmasNode(state: MinimaxState, avail: Avail | undefined, model: any, scheduler: string | undefined, steps: number, denoise: number): any {
  if (turboEffective(state, avail) === "anyflow2")
    return { class_type: "AnyFlow2Sigmas", inputs: { steps, mode: state.generationMode === "reference" ? "ref2va" : "t2va" } };
  return { class_type: "BasicScheduler", inputs: { model, scheduler: scheduler || "simple", steps, denoise } };
}
// The H3 latent upscaler node for Split Sigma: the 3D model (default) or the 2D one (state.hiresUpscaleDim).
function h3LatentUpNode(state: MinimaxState, latent: any, width: number, height: number): any {
  if (state.hiresUpscaleDim === "2d") return { class_type: "MinimaxH3LatentUpscalerNode2D", inputs: {
    latent, model_name: "minimax_h3_latent_upscaler_2d_conv_v1_bf16.safetensors",
    mode: "target dimensions", "mode.width": width, "mode.height": height, sharpness: 1, align: 32,
    temporal_chunking: "chunked", "temporal_chunking.chunk_frames": 32, force_unload: true, device: "cuda", precision: "fp16",
  }};
  return { class_type: "MinimaxH3LatentUpscaler3D", inputs: {
    latent, model_name: "minimax_h3_latent_upscaler_3d_bf16.safetensors",
    mode: "target dimensions", "mode.width": width, "mode.height": height,
    align: 32, enable_temporal_chunking: true, force_unload: true, device: "cuda", precision: "fp16",
  }};
}
const h3LatentUpClass = (state: MinimaxState): string => state.hiresUpscaleDim === "2d" ? "MinimaxH3LatentUpscalerNode2D" : "MinimaxH3LatentUpscaler3D";

/**
 * The larryvrh turbo LoRA for the current mode.
 *
 * Reference mode has its own slot because a turbo LoRA is trained against one base
 * model, but it falls back to the main one when unset — that keeps a setup that only
 * ever filled the main slot working in Reference mode exactly as it did before.
 */
export function turboLoraForMode(state: MinimaxState): string {
  const isRef = (state.generationMode || "t2v") === "reference";
  const pick = (isRef && state.turboLoraReference && state.turboLoraReference !== "none")
    ? state.turboLoraReference
    : state.turboLora;
  return pick && pick !== "none" ? pick : "";
}

/** The step count a run will actually sample at — goes through turboEffective() first, so a
 * turbo that's selected but can't run (no LoRA/file set, pack missing) correctly falls back to
 * the normal step count instead of reporting a turbo number the run won't use. */
export function effectiveSteps(state: MinimaxState, avail?: Avail): number {
  const eff = turboEffective(state, avail);
  if (hiresActive(state)) return hiresTotalSteps(state);
  if (eff === "anyflow2") return Math.max(1, Math.round(Number(state.anyflowSteps) || 4));
  // Turbo LoRA (Basic): an ordinary step count — any turbo LoRA can be loaded, so there is
  // no fixed list. pddNfe is the saved key (string) from when this was a dedicated mode.
  if (eff === "pdd") return Math.max(1, Math.round(Number(state.pddNfe) || 8));
  return state.steps ?? 20;
}

function buildAudioLock(g: Graph, state: MinimaxState, avail: Avail | undefined, clipIndex: number, frames: number): boolean {
  if (!state.audioLock) return false;
  if (!has(avail, "TJ_H3_AudioLock")) throw new Error("Audio lock needs the TJ_H3_AudioLock node — install the TJ_NODE pack, or switch the lock off.");
  if (!state.lockAudioFile) throw new Error("Audio lock is on but no audio file is selected — pick one under Lock audio in the left panel.");

  const clipSeconds = framesToSeconds(frames);
  const trimStart = Math.max(0, state.audioLockTrimStart || 0);
  const startSec = trimStart + clipIndex * clipSeconds;

  g[N.lockAud] = { class_type: "LoadAudio", inputs: { audio: state.lockAudioFile } };
  let audioLink: any = [N.lockAud, 0];

  if (has(avail, "TrimAudioDuration")) {
    g[N.lockAudTrim] = { class_type: "TrimAudioDuration", inputs: { audio: audioLink, start_index: startSec, duration: clipSeconds } };
    audioLink = [N.lockAudTrim, 0];
  }

  g[N.audioLock] = {
    class_type: "TJ_H3_AudioLock",
    inputs: {
      av_latent: [N.cond, 1],
      audio: audioLink,
      audio_vae: [N.vaeA, 0],
      mode: state.audioLockMode || "lock",
      strength: state.audioLockStrength ?? 0.5,
      fit: state.audioLockFit || "pad_silence",
      get_name_av_latent: "(none)",
      get_name_audio: "(none)",
      get_name_audio_vae: "(none)",
      auto_set: false,
    },
  };
  return true;
}

function buildOneTake(g: Graph, state: MinimaxState, avail: Avail | undefined, clipIndex: number, prevCheckpointName: string | null, defaultLatent: any) {
  if (state.continuityMode !== "onetake") return defaultLatent;
  if (!has(avail, "TJ_H3_LatentContinuation")) throw new Error("One-Take needs the TJ_H3_LatentContinuation node — install/update the TJ_NODE pack, or switch Continuity to something else.");
  if (clipIndex === 0 || !prevCheckpointName) return defaultLatent;
  if (!has(avail, "TJ_H3_LoadLatentCheckpoint")) throw new Error("One-Take needs the TJ_H3_LoadLatentCheckpoint node — install/update the TJ_NODE pack.");

  // TJ_NODE가 strict 입력을 새로 필수로 추가했다(기본 true — 없으면 검증 실패: "Required input
  // is missing: strict"). 이 경로는 clipIndex>=1일 때만 타서 이전 클립의 체크포인트가 반드시
  // 있어야 하므로, 없으면 에러가 나는 게 맞는 기존 동작과 정확히 같은 strict:true로 명시한다.
  g[N.chkLoad] = { class_type: "TJ_H3_LoadLatentCheckpoint", inputs: { checkpoint_name: prevCheckpointName, strict: true } };
  g[N.continuation] = {
    class_type: "TJ_H3_LatentContinuation",
    inputs: { overlap_frames: ONE_TAKE_OVERLAP_FRAMES, lock_audio: !!state.oneTakeLockAudio, prev_latent: [N.chkLoad, 0], target_latent: defaultLatent },
  };
  return [N.continuation, 0];
}

function saveOneTakeCheckpoint(g: Graph, state: MinimaxState, avail: Avail | undefined, checkpointName: string | null, latent: any = [N.sampler, 0]) {
  if (state.continuityMode !== "onetake" || !checkpointName) return;
  if (!has(avail, "TJ_H3_SaveLatentCheckpoint")) return;
  g[N.chkSave] = { class_type: "TJ_H3_SaveLatentCheckpoint", inputs: { latent, checkpoint_name: checkpointName } };
}

/**
 * 7+1 stage 2. The stage-1 latent's video part goes up to the final size and the last sigma
 * interval refines it on a model chain rebuilt for that one step: same UNET, user LoRAs and
 * turbo LoRA, then H3 Memory Optimization and Sol-Attn block-sparse attention with fixed
 * values (the bigger latent is what makes them necessary). The conditioning is stage 1's.
 * With state.hiresUpscaler === "tiled" the upscale and the last step are one TJLatentUpscaleTiledMP
 * node instead (it upscales the video latent and refines it itself, audio passes through).
 * Returns the final latent link.
 * `avLatent` is the stage-1 AV latent (default: the clip sampler's x0). `schedule` builds the last
 * sigma interval here from the stage's own shifted model when there is no stage 1 to take it from.
 */
function buildHiresStage(g: Graph, state: MinimaxState, avail: Avail | undefined, hires: { final: { width: number; height: number } }, condLink: any, lowSigmas: any, lockAudio: boolean, avLatent: any = [N.sampler, 1], schedule: { scheduler?: string } | null = null, noUpscale = false) {
  const tiled = state.hiresUpscaler === "tiled" && !noUpscale;
  if (tiled && !has(avail, "TJLatentUpscaleTiledMP"))
    throw new Error("Split Sigma H3 Latent Upscale Tiled (TJ) needs the H3-Latent-Upscale-Tiled-TJ- pack — install it (github.com/designloves2/H3-Latent-Upscale-Tiled-TJ-), or pick H3 Latent Upscaler.");
  const needed = tiled ? [] : noUpscale ? ["BlockSparseAttention"] : [h3LatentUpClass(state), "BlockSparseAttention"];
  if (!state.hiresNoOpt) needed.push("H3MemoryOptimization");
  for (const n of needed)
    if (!has(avail, n)) throw new Error(`Split Sigma needs ${n} — install it, or switch Split Sigma off.`);

  let latent: any = null;
  if (noUpscale) {
    // the caller upscales afterwards: sample the latent as it is, audio re-locked
    latent = avLatent;
    if (lockAudio) {
      g[N.hrLock] = { class_type: "TJ_H3_AudioLock", inputs: { ...g[N.audioLock].inputs, av_latent: latent } };
      latent = [N.hrLock, 0];
    }
  } else if (!tiled) {
    g[N.hrSep] = { class_type: "LTXVSeparateAVLatent", inputs: { av_latent: avLatent } };
    g[N.hrUp] = h3LatentUpNode(state, [N.hrSep, 0], hires.final.width, hires.final.height);
    g[N.hrCat] = { class_type: "LTXVConcatAVLatent", inputs: {
      video_latent: [N.hrUp, 0], audio_latent: [N.hrSep, 1],
    }};
    latent = [N.hrCat, 0];
    // The separate/concat round trip drops the lock's denoise mask, so lock the same audio again.
    if (lockAudio) {
      g[N.hrLock] = { class_type: "TJ_H3_AudioLock", inputs: { ...g[N.audioLock].inputs, av_latent: latent } };
      latent = [N.hrLock, 0];
    }
  }

  // The last step may run on its own checkpoint (Settings → Models → 7+1 last step model).
  const fixedUnet = !!state.hiresLastFixed;
  if (fixedUnet) {
    if (!state.hiresLastModel || state.hiresLastModel === "none")
      throw new Error("Split Sigma last step is set to a fixed model but none is selected — open ⚙ Settings → Models.");
    g[N.hrUnet] = unetNode(state.hiresLastModel);
  }
  let m = [fixedUnet ? N.hrUnet : N.unet, 0];
  (state.loras || []).forEach((lora, i) => {
    if (!lora?.name || lora.name === "none" || lora.enabled === false) return;
    const strength = parseFloat(String(lora.strength ?? 1.0));
    if (!(strength > 0)) return;
    g[N.hrLora(i)] = { class_type: "LoraLoaderModelOnly", inputs: { model: m, lora_name: lora.name, strength_model: strength } };
    m = [N.hrLora(i), 0];
  });
  // Turbo None: the checkpoint already is the 8-step model, so no LoRA and the user's own shift.
  const pdd = isDistilled(state, avail);
  if (pdd) {
    g[N.hrPdd] = distilledLoraNode(state, avail, m);
    m = [N.hrPdd, 0];
  }
  if (g[N.codecLora]) m = addCodecLora(g, state, N.codecLoraHr, m);   // same as the LOW steps (Postprocess has none)
  g[N.hrShift] = { class_type: "MiniMaxH3SigmaShift", inputs: { model: m,
    shift_video: pdd ? 12 : (state.shiftVideo ?? 12), shift_audio: pdd ? 3 : (state.shiftAudio ?? 3) } };
  let stageModel = [N.hrShift, 0];
  if (schedule) {
    g[N.sched] = sigmasNode(state, avail, stageModel, schedule.scheduler, hiresTotalSteps(state), 1);
    g[N.hrSplit] = { class_type: "SplitSigmas", inputs: { sigmas: [N.sched, 0], step: hiresSplitStep(state) } };
    lowSigmas = [N.hrSplit, 1];
  }
  if (!state.hiresNoOpt) {
    g[N.hrMem] = { class_type: "H3MemoryOptimization", inputs: {
      model: stageModel,
      fused_qkv: "auto", preserve_precision: true, embedding_memory_mode: "Auto",
      mlp_memory: "auto", chunk_rows: Math.round(state.hiresChunkRows ?? 2048), precision_mode: "Preserve native",
      qkv_streaming_mode: "Forced", kitchen_v_memory_mode: "Lower VRAM (slower)",
    }};
    stageModel = [N.hrMem, 0];
  }
  if (tiled) {
    // The TJ Tiled node takes the memory-optimised model without Sol-Attn and the whole stage-1 AV latent.
    const mp = hiresMp(state).final;
    if (!(mp >= 1 && mp <= 8.5)) throw new Error("H3 Latent Upscale Tiled (TJ) supports Final MP 1.0 – 8.5.");
    g[N.hrNeg] = { class_type: "ConditioningZeroOut", inputs: { conditioning: condLink } };
    g[N.hrTiled] = { class_type: "TJLatentUpscaleTiledMP", inputs: {
      model: stageModel, conditioning: condLink, latent: avLatent,
      noise: [N.noise, 0], sampler: [N.sampSel, 0], sigmas: lowSigmas, negative: [N.hrNeg, 0],
      model_name: "minimax_h3_latent_upscaler_3d_bf16.safetensors",
      upscale_by: "megapixels", target_megapixels: mp, scale: 2, align: 32, precision: "fp16", cfg: 1, color_match: true,
    }};
    return [N.hrTiled, 0];
  }
  g[N.hrSparse] = { class_type: "BlockSparseAttention", inputs: {
    model: stageModel,
    selection: "sol-attn", "selection.tau": 1.3,
    start_percent: 0.2, end_percent: 1, dense_blocks: "",
    min_tokens: 12288, extra_tokens: 256, sink_conditioning: "exact_kv_and_rows", verbose: true,
  }};
  stageModel = [N.hrSparse, 0];

  g[N.hrGuider] = { class_type: "BasicGuider", inputs: { model: stageModel, conditioning: condLink } };
  g[N.hrSampler] = { class_type: "SamplerCustomAdvanced", inputs: {
    noise: [N.noise, 0], guider: [N.hrGuider, 0], sampler: [N.sampSel, 0],
    sigmas: lowSigmas, latent_image: latent,
  }};
  return [N.hrSampler, 0];
}

/**
 * Postprocess → Latent Upscale (Use H3): a finished 8-step clip goes back through the last sigma interval.
 * H3 Latent Upscaler: video → VAE encode → latent upscale → the last step at the final size (the 7+1 stage 2, whole
 * picture, first and last frame as keyframes) → decode.
 * H3 Latent Upscale Tiled (TJ): video → VAE encode → one step at the clip's own size (whole picture, keyframes) → TJ Tiled
 * (upscale, then its tile step) → decode. The TJ Tiled node cuts the picture into tiles and a keyframe block cannot be
 * cut with it, so its tile step runs on the prompt alone; the step before it is what carries the images.
 * Clip audio is locked into the latent and the clip's own soundtrack passes through unchanged.
 * o = { images, audio, hasAudio, promptText, frames, srcSize: {width, height}, finalSize: {width, height}, seed }
 * Returns { images, audio } for the rest of the Postprocess chain.
 */
export function addH3LastStep(g: Graph, state0: MinimaxState, avail: Avail | undefined, o: any): { images: any; audio: any } {
  const state: MinimaxState = { ...state0, hiresFinish: true };
  const ref = state.generationMode === "reference";
  const tiled = state.hiresUpscaler === "tiled";
  if (!hiresActive(state))
    throw new Error("Latent Upscale (Use H3) needs an 8-step model: Turbo = PDD, or Turbo None with an 8-step checkpoint.");
  if (!String(o.promptText || "").trim()) throw new Error("Latent Upscale (Use H3): the prompt is empty.");
  if (tiled && !has(avail, "TJLatentUpscaleTiledMP"))
    throw new Error("H3 Latent Upscale Tiled (TJ) needs the H3-Latent-Upscale-Tiled-TJ- pack — install it (github.com/designloves2/H3-Latent-Upscale-Tiled-TJ-), or pick H3 Latent Upscaler.");
  if (!tiled && !has(avail, h3LatentUpClass(state))) throw new Error(`Latent Upscale (Use H3) needs ${h3LatentUpClass(state)} — install it.`);
  const unet = requireModels(state);
  g[N.unet] = unetNode(unet);
  g[N.clip] = { class_type: "CLIPLoader", inputs: { clip_name: state.clipName, type: "minimax", device: "default" } };
  g[N.vaeV] = { class_type: "VAELoader", inputs: { vae_name: state.vaeVideo } };
  g[N.vaeA] = { class_type: "VAELoader", inputs: { vae_name: state.vaeAudio } };

  const prompt = String(o.promptText).trim();
  // keyframes and references are encoded at the canvas size inside the conditioning, so each size has its own
  const condAt = (id: string, size: { width: number; height: number }, keyframes: boolean) => {
    g[id] = ref
      ? { class_type: "MiniMaxH3ReferenceToVideo", inputs: {
          clip: [N.clip, 0], vae: [N.vaeV, 0], audio_vae: [N.vaeA, 0], prompt,
          width: size.width, height: size.height, length: o.frames, ref_image_size: o.refImageSize || "match" } }
      : { class_type: "MiniMaxH3ImageToVideo", inputs: {
          clip: [N.clip, 0], vae: [N.vaeV, 0], prompt, width: size.width, height: size.height, length: o.frames } };
    if (ref) {
      // the clip's saved reference images (only when all of them are still in the input folder)
      (o.refImages || []).slice(0, 9).forEach((name: string, i: number) => {
        if (!name) return;
        g[`${id}_ref${i}`] = { class_type: "LoadImage", inputs: { image: name } };
        g[id].inputs[`ref_images.ref_image_${i}`] = resizeToMp(g, `${id}_refmp${i}`, [`${id}_ref${i}`, 0], (o.refImagesMp || [])[i]);
      });
    }
    if (!ref && keyframes && !o.noKeyframes) {
      g[id].inputs.first_frame = [N.hrFirst, 0];
      g[id].inputs.last_frame = [N.hrLast, 0];
    }
    return [id, 0];
  };
  g[N.hrFirst] = { class_type: "ImageFromBatch", inputs: { image: o.images, batch_index: 0, length: 1 } };
  // ImageFromBatch clamps the index to the last frame.
  g[N.hrLast] = { class_type: "ImageFromBatch", inputs: { image: o.images, batch_index: 4095, length: 1 } };
  // A samples once at the final size; TJ Tiled samples first at the clip's own size
  const cond1 = condAt(N.hrCond, tiled ? o.srcSize : o.finalSize, true);

  g[N.hrEnc] = { class_type: "VAEEncode", inputs: { pixels: o.images, vae: [N.vaeV, 0] } };
  let lockAudio = false;
  let audioSource: any = [N.hrCond, 1];
  if (o.hasAudio) {
    if (!has(avail, "TJ_H3_AudioLock")) throw new Error("Latent Upscale (Use H3) needs the TJ_H3_AudioLock node (TJ_NODE pack) to carry the clip's audio.");
    g[N.audioLock] = { class_type: "TJ_H3_AudioLock", inputs: {
      av_latent: [N.hrCond, 1], audio: o.audio, audio_vae: [N.vaeA, 0],
      mode: "lock", strength: state.audioLockStrength ?? 0.5, fit: state.audioLockFit || "pad_silence",
      get_name_av_latent: "(none)", get_name_audio: "(none)", get_name_audio_vae: "(none)", auto_set: false,
    }};
    audioSource = [N.audioLock, 0];
    lockAudio = true;
  }
  g[N.hrAudSep] = { class_type: "LTXVSeparateAVLatent", inputs: { av_latent: audioSource } };
  g[N.hrAv0] = { class_type: "LTXVConcatAVLatent", inputs: { video_latent: [N.hrEnc, 0], audio_latent: [N.hrAudSep, 1] } };

  g[N.noise] = { class_type: "RandomNoise", inputs: { noise_seed: o.seed ?? 0 } };
  const pdd = isDistilled(state, avail);
  g[N.sampSel] = { class_type: "KSamplerSelect", inputs: { sampler_name: pdd ? "euler" : (state.sampler || "er_sde") } };

  let latent: any;
  if (!tiled) {
    latent = buildHiresStage(g, state, avail, { final: o.finalSize }, cond1, null, lockAudio,
      [N.hrAv0, 0], { scheduler: state.scheduler });
    g[N.hrDecode] = decodeVideo(latent, [N.vaeV, 0], state.videoDecoder, avail);
    return { images: [N.hrDecode, 0], audio: o.audio };
  }

  // TJ Tiled, step 1: the clip's own size
  const step1 = buildHiresStage(g, state, avail, { final: o.srcSize }, cond1, null, lockAudio,
    [N.hrAv0, 0], { scheduler: state.scheduler }, true);
  const lowSigmas = [N.hrSplit, 1];
  // the stage model after Memory Optimization (no Sol-Attn), as the TJ Tiled node takes it
  const memModel = state.hiresNoOpt ? [N.hrShift, 0] : [N.hrMem, 0];

  // TJ Tiled, step 2: it upscales and samples tile by tile, so its prompt stands alone
  const cond2 = condAt(N.hrCond2, o.finalSize, false);
  g[N.hrNeg] = { class_type: "ConditioningZeroOut", inputs: { conditioning: cond2 } };
  const mp = hiresMp(state).final;
  if (!(mp >= 1 && mp <= 8.5)) throw new Error("H3 Latent Upscale Tiled (TJ) supports Final MP 1.0 – 8.5.");
  g[N.hrTiled] = { class_type: "TJLatentUpscaleTiledMP", inputs: {
    model: memModel, conditioning: cond2, latent: step1,
    noise: [N.noise, 0], sampler: [N.sampSel, 0], sigmas: lowSigmas, negative: [N.hrNeg, 0],
    model_name: o.upscalerModel || "minimax_h3_latent_upscaler_3d_bf16.safetensors",
    upscale_by: "megapixels", target_megapixels: mp, scale: 2, align: 32, precision: "fp16", cfg: 1, color_match: true,
  }};
  latent = [N.hrTiled, 0];
  g[N.hrDecode] = decodeVideo(latent, [N.vaeV, 0], state.videoDecoder, avail);
  return { images: [N.hrDecode, 0], audio: o.audio };
}

function requireModels(state: MinimaxState): string {
  const mode = state.generationMode || "t2v";
  const unet = mode === "reference" ? state.unetReference : state.unetFirstLast;
  if (!unet || unet === "none") throw new Error(`No ${mode === "reference" ? "Reference" : "First/Last"} UNET selected — open ⚙ Settings → Models.`);
  if (!state.clipName || state.clipName === "none") throw new Error("No text encoder selected — open ⚙ Settings → Models.");
  if (!state.vaeVideo || state.vaeVideo === "none") throw new Error("No video VAE selected — open ⚙ Settings → Models.");
  if (!state.vaeAudio || state.vaeAudio === "none") throw new Error("No audio VAE selected — open ⚙ Settings → Models.");
  return unet;
}

function unetNode(name: string) {
  if ((name || "").toLowerCase().endsWith(".gguf")) return { class_type: "UnetLoaderGGUF", inputs: { unet_name: name } };
  return { class_type: "UNETLoader", inputs: { unet_name: name, weight_dtype: "default" } };
}

function buildModelChain(g: Graph, state: MinimaxState, avail: Avail | undefined) {
  const unet = requireModels(state);
  g[N.unet] = unetNode(unet);
  let m: any = [N.unet, 0];

  // ── Attention backend (L6/L7) — single-select axis, so these never stack by construction
  // (unlike the old independent booleans, which let SLA silently overwrite Sage/SolAttn since
  // none of them checked for an existing optimized_attention_override — bug ① in
  // SPEC_MINIMAX_H3_PIPELINE_AXES.md). "sla" is applied later in applySla(), after preview,
  // per H3SLAAttention's own placement requirement.
  if (state.attnBackend === "ck" && has(avail, "ModelAttentionBackend")) {
    g[N.ckAttn] = { class_type: "ModelAttentionBackend", inputs: { model: m, attention: state.ckAttentionBackend === "pytorch" ? "pytorch attention" : "comfy kitchen attention" } };
    m = [N.ckAttn, 0];
  } else if (state.attnBackend === "sage" && has(avail, "PathchSageAttentionKJ")) {
    g[N.sage] = { class_type: "PathchSageAttentionKJ", inputs: { model: m, sage_attention: state.sageAttnMode || "auto" } };
    m = [N.sage, 0];
  } else if (state.attnBackend === "solattn_kijai" && has(avail, "SolAttnPatch")) {
    g[N.sol] = {
      class_type: "SolAttnPatch",
      inputs: { model: m, tau: state.solTau ?? 1.3, start_percent: state.solStart ?? 0.2, end_percent: state.solEnd ?? 0.9, min_tokens: state.solMinTokens ?? 4096, int8_qk: true, sink_conditioning: "exact_kv_and_rows", morton: false, morton_curve: "2d_frame", int8_pv: true, verbose: false, use_tma: false, dense_blocks: "" },
    };
    m = [N.sol, 0];
  }

  // ── Attention forward patch (L5) — blocked whenever attnBackend replaces attn.forward
  // itself (ck/solattn_kijai/sla), since the override those backends rely on is only ever
  // consulted by the *stock* forward — replacing it makes the selected backend never run
  // (bug ② in the spec). Only meaningful stacked with "sage" or "none".
  if (!attnForwardBlockedReason(state, state.attnForward)) {
    if (state.attnForward === "memeff_sage" && has(avail, "MiniMaxH3MemoryEfficientSageAttentionPatch")) {
      g[N.memSage] = { class_type: "MiniMaxH3MemoryEfficientSageAttentionPatch", inputs: { model: m } };
      m = [N.memSage, 0];
    } else if (state.attnForward === "solattn_saganaki" && has(avail, "MiniMaxH3ScheduledSolAttentionPatch")) {
      g[N.solSched] = {
        class_type: "MiniMaxH3ScheduledSolAttentionPatch",
        inputs: {
          model: m, enabled: true,
          tau_start: state.solSchedTauStart ?? 1.3, tau_end: state.solSchedTauEnd ?? 0.8,
          curve: state.solSchedCurve || "linear", min_tokens: state.solSchedMinTokens ?? 4096,
          strict: !!state.solSchedStrict, dense_percent: state.solSchedDensePercent ?? 0.0,
          thresh_type: state.solSchedThreshType || "diag", int8_qk: !!state.solSchedInt8Qk, int8_pv: !!state.solSchedInt8Pv,
          sink_conditioning: state.solSchedSinkConditioning || "exact_kv_and_rows", dense_blocks: state.solSchedDenseBlocks || "",
        },
      };
      m = [N.solSched, 0]; // output 1 is the tau_graph IMAGE — left unconnected, matching the spec's "if unused, leave it"
    }
  }

  if (state.useTorchPatch && has(avail, "ModelPatchTorchSettings")) {
    g[N.torch] = { class_type: "ModelPatchTorchSettings", inputs: { model: m, enable_fp16_accumulation: state.fp16Accum !== false } };
    m = [N.torch, 0];
  }

  // ── Fused Modulation (L4) — independent checkbox, safe with every other axis (it calls
  // adaln_proj as a module, so Turbo's LoRA injection there survives).
  if (state.useFusedModulation && has(avail, "MiniMaxH3FusedModulation")) {
    g[N.fusedMod] = { class_type: "MiniMaxH3FusedModulation", inputs: { model: m, enabled: true } };
    m = [N.fusedMod, 0];
  }

  // PDD's head bank is trained against a 12/3 shift and its wrapper hard-errors on anything
  // else — mid-render, not at graph-build time — so pin it here rather than let a changed
  // slider turn into a failed run partway through.
  const pddShiftForced = isDistilled(state, avail);
  g[N.shift] = {
    class_type: "MiniMaxH3SigmaShift",
    inputs: { model: m, shift_video: pddShiftForced ? 12 : state.shiftVideo ?? 12, shift_audio: pddShiftForced ? 3 : state.shiftAudio ?? 3 },
  };
  m = [N.shift, 0];

  (state.loras || []).forEach((lora: LoraEntry, i: number) => {
    if (!lora?.name || lora.name === "none" || lora.enabled === false) return;
    const strength = parseFloat(String(lora.strength ?? 1.0));
    if (!(strength > 0)) return;
    const id = `MM:lora${i}`;
    g[id] = { class_type: "LoraLoaderModelOnly", inputs: { model: m, lora_name: lora.name, strength_model: strength } };
    m = [id, 0];
  });

  // ── Block cache (L3) — blocked entirely under either Turbo mode (the same approximation
  // stacked on an already-distilled/4-step model isn't validated). "h3cache" (MiniMaxH3Cache)
  // was retired 2026-09-11 — it global-patched a pre-#15908 forward and broke every H3 render
  // on ComfyUI core 0.35+; FirstBlockCache is the only survivor.
  if (!blockCacheBlockedReason(state, state.blockCache)) {
    if (state.blockCache === "fbcache" && has(avail, "ApplyMiniMaxH3FirstBlockCache")) {
      g[N.fbcache] = {
        class_type: "ApplyMiniMaxH3FirstBlockCache",
        inputs: {
          model: m, mode: state.fbcMode || "H3 Fast — 0.10 / max 2",
          threshold: state.fbcThreshold ?? 0.1, start_percent: state.fbcStartPercent ?? 0.1,
          end_percent: state.fbcEndPercent ?? 0.95, max_consecutive_hits: state.fbcMaxConsecutiveHits ?? 2,
          temporal_guard: !!state.fbcTemporalGuard,
        },
      };
      m = [N.fbcache, 0];
    }
  }

  // ── H3-Optimizations (Zironic): VRAM + optional sparse, backend-preserving ─
  // Unlike the KJ forward patch, H3 Memory Optimization does NOT replace the blocks'
  // attention — it wraps the selected dense backend (sage / comfy kitchen / stock) with
  // chunked QKV/MLP/FinalLayer and early embedding release, so it's how you get a
  // memory-efficient CK. Its nodes are order-independent and reconcile at prepare-sampling,
  // so placement here (after the caches, inside Spectrum's wrapper) is safe. The Sparse
  // stage is gated exactly like the sparse backends.
  const h3opt = state.h3Optimizer || "none";
  if ((h3opt === "memory" || h3opt === "memory_sparse") && has(avail, "H3MemoryOptimization")) {
    g[N.h3mem] = {
      class_type: "H3MemoryOptimization",
      inputs: {
        model: m,
        // Legacy serialized slots — ignored by execution but kept as required inputs.
        fused_qkv: "auto",
        preserve_precision: true,
        embedding_memory_mode: "Auto",
        // Authoritative controls.
        mlp_memory: "auto",
        chunk_rows: Math.round(state.h3MemChunkRows ?? 4096),
        precision_mode: state.h3MemPrecision || "Auto",
        qkv_streaming_mode: state.h3MemQkvStreaming || "Auto",
        kitchen_v_memory_mode: state.h3MemLowVram ? "Lower VRAM (slower)" : "Standard",
      },
    };
    m = [N.h3mem, 0];
  }
  if (h3opt === "memory_sparse" && !h3OptimizerBlockedReason(state, "memory_sparse") && has(avail, "H3SparseAttention")) {
    g[N.h3sparse] = {
      class_type: "H3SparseAttention",
      inputs: {
        model: m,
        video_budget: state.h3SparseBudget ?? 0.15,
        denser_early_late_steps: state.h3SparseDenserEdges !== false,
        layer_video_budgets: state.h3SparseLayerBudgets || "",
      },
    };
    m = [N.h3sparse, 0];
  }

  // ── Turbo (L8, weights) — larryvrh's own LoRA node, the SLA turbo LoRA, or PDD's plain model-only LoRA.
  const turboWeights = turboEffective(state, avail);
  if (turboWeights === "larryvrh" && has(avail, "MiniMaxH3TurboLoRA")) {
    g[N.turbo] = { class_type: "MiniMaxH3TurboLoRA", inputs: { model: m, lora_name: turboLoraForMode(state), strength: state.turboLoraStrength ?? 1.0, low_vram: !!state.turboLoraLowVram } };
    m = [N.turbo, 0];
  } else if (turboWeights === "lightx2v") {
    // An ordinary LoRA — the speedup comes from the SLA kernel it was distilled
    // against, which applySla() installs later.
    g[N.slaTurboLora] = { class_type: "LoraLoaderModelOnly", inputs: { model: m, lora_name: state.slaTurboLora, strength_model: state.slaTurboStrength ?? 1.0 } };
    m = [N.slaTurboLora, 0];
  } else if (turboWeights === "pdd") {
    // Core-native since ComfyUI v0.35.0 (#15908 "Support PDD LoRA"). The ComfyUI-converted
    // Acc checkpoint (not the raw alibaba-pai file — its DiffSynth key names map to nothing
    // and it silently applies 0 patches) is an ordinary model-only LoRA that expands
    // video_out / audio_out into an N-interval head bank; core's FinalLayer.forward detects
    // the bank from the weight shape and picks the head(s) spanning each step's sigma range
    // off the sampler's own schedule. So there's no apply node, no emitted sigmas, no
    // on-grid contract — a plain BasicScheduler at the distilled step count feeds it (see
    // the sigmas wiring in buildClipGraph below). Needs core >= v0.35.0.
    g[N.pdd] = distilledLoraNode(state, avail, m);
    m = [N.pdd, 0];
  } else if (turboWeights === "anyflow2") {
    // NVIDIA AnyFlow2: own loader (fused-layer mapping, 128-basis head) + own 4-step sigmas below
    g[N.pdd] = distilledLoraNode(state, avail, m);
    m = [N.pdd, 0];
  }

  // CodecOPSD's LoRA works on the reference rows only and goes after the turbo LoRA (its encoder is swapped in at the end)
  if (codecActive(state, avail)) m = addCodecLora(g, state, N.codecLora, m);

  // ── Spectrum (L1) — independent of attnBackend/blockCache; complementary with block
  // caches (different axis — Spectrum skips whole steps, caches skip blocks within a step).
  if (state.useSpectrum && has(avail, "SpectrumApplyMiniMaxH3")) {
    g[N.spectrum] = {
      class_type: "SpectrumApplyMiniMaxH3",
      inputs: {
        model: m, enabled: true,
        blend_weight: state.specBlendWeight ?? 0.5, degree: Math.round(state.specDegree ?? 1), ridge_lambda: state.specRidgeLambda ?? 0.1,
        window_size: state.specWindowSize ?? 2.0, flex_window: state.specFlexWindow ?? 0.75, warmup_steps: Math.round(state.specWarmupSteps ?? 1),
        tail_actual_steps: Math.round(state.specTailSteps ?? 1), max_history: Math.round(state.specMaxHistory ?? 8), debug: false,
        history_storage: state.specHistoryStore || "system_ram", bootstrap_first_forecast: true,
      },
    };
    m = [N.spectrum, 0];
  }

  return m;
}

function applyPreview(g: Graph, state: MinimaxState, avail: Avail | undefined, modelLink: any, nodeId: string | number | null) {
  if (!state.previewEnabled || !has(avail, "ModelPreviewOverrideKJ") || nodeId == null) return modelLink;
  const key = previewNodeKey(nodeId);
  const inputs: Record<string, any> = {
    model: modelLink,
    max_resolution: state.previewMaxRes ?? 512,
    jpeg_quality: state.previewQuality ?? 85,
    suppress_default_preview: true,
    preview_frames: Math.max(1, state.previewFrames ?? 8),
    preview_fps: state.previewFps ?? 12,
  };
  // "none"(기본)이면 필드를 아예 안 보내 노드가 Latent2RGB(진짜 VAE 없이 근사)로 폴백하게 둔다 —
  // 원본 노드(graph_builder_minimax.js)와 동일한 조건. models/vae_approx의 Tiny VAE를 지정하면
  // 그걸로 실제 디코드해서 더 정확한(대신 스텝마다 조금 더 느린) 프리뷰를 낸다.
  if (state.previewTinyVae && state.previewTinyVae !== "none") inputs.tiny_vae = state.previewTinyVae;
  g[key] = { class_type: "ModelPreviewOverrideKJ", inputs, _meta: { title: `MMH3 preview #${nodeId}` } };
  return [key, 0];
}

// H3 SLA Attention wants to be last before the sampler (its own README: "place it after your
// LoRA loader, last before the sampler"), so it goes after preview, not inside buildModelChain.
// Enabling it lives in Settings; the node's own `enabled` bypass is the left-panel per-run
// checkbox, so the node stays in the graph either way once turned on in Settings — flipping
// the left-panel box just toggles sparse vs dense passthrough.
function applySla(g: Graph, state: MinimaxState, avail: Avail | undefined, modelLink: any) {
  // Selected either as the attention backend outright, or implied by the lightx2v turbo LoRA,
  // which is worthless without it.
  const wantSla = state.attnBackend === "sla" || state.turboMode === "lightx2v";
  if (!wantSla || !has(avail, "H3SLAAttention")) return modelLink;
  g[N.sla] = {
    class_type: "H3SLAAttention",
    inputs: {
      model: modelLink,
      sparsity_ratio: state.slaSparsity ?? 0.9,
      block_size: state.slaBlockSize || "64",
      min_seq_len: state.slaMinSeqLen ?? 8192,
      dense_last_steps: state.slaDenseLastSteps ?? 0,
      protect_audio: state.slaProtectAudio !== false,
      enabled: state.slaRunEnabled !== false,
    },
  };
  return [N.sla, 0];
}

// Per-card megapixel override for a keyframe/reference image — 0 (or unset) means "send as
// uploaded, no resize". ImageScaleToTotalPixels is a ComfyUI core node, so no availability gate.
function resizeToMp(g: Graph, key: string, imageLink: any, mp: number | undefined) {
  if (!((mp ?? 0) > 0)) return imageLink;
  g[key] = { class_type: "ImageScaleToTotalPixels", inputs: { image: imageLink, upscale_method: "lanczos", megapixels: mp, resolution_steps: 1 } };
  return [key, 0];
}

function buildConditioning(g: Graph, state: MinimaxState, promptText: string, width: number, height: number, frames: number, opts: { firstFrame?: string | null; lastFrame?: string | null; refImages?: string[] }, avail?: Avail, key: string = N.cond) {
  const mode = state.generationMode || "t2v";
  const { firstFrame, lastFrame, refImages } = opts || {};

  if (mode === "reference") {
    // A clip that uses library assets / a project: TJ_H3Reference loads and orders them itself
    // (images, videos with their soundtrack, audio) and has the same outputs as the core node,
    // so nothing downstream changes. The file slots are not used for this clip.
    const ref = state.assetRef;
    if (ref && (ref.project || (ref.ids || []).length)) {
      const libInputs: Record<string, any> = {
        clip: [N.clip, 0], vae: [N.vaeV, 0], audio_vae: [N.vaeA, 0],
        prompt: promptText, width, height, length: frames,
        ref_image_size: state.refImageSize || "match",
        match_check: "warn",
      };
      if (ref.project) {
        libInputs.mode = "project";
        libInputs.project = String(ref.project);
      } else {
        const ids = ref.ids.slice(0, 15);
        libInputs.mode = "assets";
        libInputs.asset_count = ids.length;
        ids.forEach((id, i) => { libInputs[`asset_${i + 1}`] = String(id); });
      }
      g[key] = { class_type: "TJ_H3Reference", inputs: libInputs };
      return;
    }
    const inputs: Record<string, any> = { clip: [N.clip, 0], vae: [N.vaeV, 0], audio_vae: [N.vaeA, 0], prompt: promptText, width, height, length: frames, ref_image_size: state.refImageSize || "match" };
    (refImages || []).slice(0, 9).forEach((name, i) => {
      if (!name) return;
      g[N.ref(i)] = { class_type: "LoadImage", inputs: { image: name } };
      inputs[`ref_images.ref_image_${i}`] = resizeToMp(g, N.refResize(i), [N.ref(i), 0], (state.refImagesMp || [])[i]);
    });

    // Reference videos. VHS_LoadVideo does the whole job in one node: force_rate pins the
    // 24fps the model expects, skip/cap are the in/out points in frames. Its AUDIO output
    // is the same clip's soundtrack, paired by index when the "use soundtrack" box is on.
    if (has(avail, "VHS_LoadVideo")) {
      (state.refVideos || []).slice(0, 3).forEach((v, i) => {
        if (!v || !v.file) return;
        const start = Math.max(0, Number(v.start) || 0);
        const end = Math.max(start, Number(v.end) || 0);
        const skip = Math.round(start * FPS);
        const cap = Math.max(0, Math.round((end - start) * FPS));
        g[N.refVid(i)] = { class_type: "VHS_LoadVideo", inputs: { video: v.file, force_rate: FPS, custom_width: 0, custom_height: 0, frame_load_cap: cap, skip_first_frames: skip, select_every_nth: 1 } };
        // Downscale to v.mp megapixels (never upscale: skipped when the probed source is already
        // smaller). Without this the video keeps its own size and every frame becomes tokens.
        const tooBig = !v.srcW || !v.srcH || v.srcW * v.srcH > (v.mp || 0) * 1e6;
        inputs[`ref_videos.ref_video_${i}`] = (v.mp || 0) > 0 && tooBig
          ? resizeToMp(g, N.refVidResize(i), [N.refVid(i), 0], v.mp) : [N.refVid(i), 0];
        if (v.withAudio !== false) inputs[`ref_video_audios.ref_video_audio_${i}`] = [N.refVid(i), 2];
      });
    }

    // Standalone reference audio, trimmed to the requested window.
    (state.refAudios || []).slice(0, 3).forEach((a, i) => {
      if (!a || !a.file) return;
      g[N.refAud(i)] = { class_type: "LoadAudio", inputs: { audio: a.file } };
      let link: any = [N.refAud(i), 0];
      const start = Math.max(0, Number(a.start) || 0);
      const end = Math.max(start, Number(a.end) || 0);
      const dur = end - start;
      if ((start > 0 || dur > 0) && has(avail, "TrimAudioDuration")) {
        g[N.refAudTrim(i)] = { class_type: "TrimAudioDuration", inputs: { audio: link, start_index: start, duration: dur > 0 ? dur : 60.0 } };
        link = [N.refAudTrim(i), 0];
      }
      inputs[`ref_audios.ref_audio_${i}`] = link;
    });

    g[key] = { class_type: "MiniMaxH3ReferenceToVideo", inputs };
    return;
  }

  const inputs: Record<string, any> = { clip: [N.clip, 0], vae: [N.vaeV, 0], prompt: promptText, width, height, length: frames };
  // Library First / Last frames: TJ_H3ImageToVideo wraps the same core node and takes an
  // asset id per frame; a frame without an asset still comes from its file as before.
  const lib = mode === "firstlast" ? state.assetRef : null;
  const libFirst = lib?.first || null, libLast = lib?.last || null;
  if (mode === "firstlast") {
    if (libFirst) inputs.first_asset = String(libFirst);
    else if (firstFrame) {
      g[N.loadFirst] = { class_type: "LoadImage", inputs: { image: firstFrame } };
      inputs.first_frame = resizeToMp(g, N.loadFirstResize, [N.loadFirst, 0], state.firstFrameMp);
    }
    if (libLast) inputs.last_asset = String(libLast);
    else if (lastFrame) {
      g[N.loadLast] = { class_type: "LoadImage", inputs: { image: lastFrame } };
      inputs.last_frame = resizeToMp(g, N.loadLastResize, [N.loadLast, 0], state.lastFrameMp);
    }
  }
  g[key] = { class_type: libFirst || libLast ? "TJ_H3ImageToVideo" : "MiniMaxH3ImageToVideo", inputs };
}

export interface BuildClipOpts {
  nodeId: string | number;
  promptText: string;
  seed: number;
  firstFrame?: string | null;
  lastFrame?: string | null;
  refImages?: string[] | null;
  clipIndex?: number;
  saveLastFrame?: boolean;
  // The tail-frame PreviewImage batch only exists so pickChainFrame() can step back past a
  // fade-to-black when chaining Last Frame Chain — eight temp PNGs per clip, wasted in every
  // other continuity mode. Defaults true so other callers are unaffected; the relay loop passes
  // rs.continuityMode === "lastframe". See SPEC_MINIMAX_H3_TEMP_FILE_CLEANUP.md.
  saveTailPreviews?: boolean;
  prevCheckpointName?: string | null;
  checkpointName?: string | null;
}

export function buildClipGraph(state: MinimaxState, avail: Avail | undefined, opts: BuildClipOpts) {
  const { nodeId, promptText, seed, firstFrame = null, lastFrame = null, refImages = null, clipIndex = 0, saveLastFrame = true, saveTailPreviews = true, prevCheckpointName = null, checkpointName = null } = opts;

  const frames = state.clipFrames || 192;
  // 7+1: conditioning and stage 1 run at Start MP; everything after the latent upscale
  // (decode, RTX target, the clip's recorded size) is the final size.
  const hires = hiresActive(state) ? hiresSizes(state) : null;
  const { width, height } = hires ? hires.start : resolveResolution(state.aspect, state.megapixels);
  const outW = hires ? hires.final.width : width, outH = hires ? hires.final.height : height;
  const folder = (state.saveSubfolder || SUBFOLDER).replace(/\\/g, "/");
  const stem = state.filenamePrefix || "MMH3";

  const g: Graph = {};

  const modelLink0 = buildModelChain(g, state, avail);
  g[N.clip] = { class_type: "CLIPLoader", inputs: { clip_name: state.clipName, type: "minimax", device: "default" } };
  g[N.vaeV] = { class_type: "VAELoader", inputs: { vae_name: state.vaeVideo } };
  g[N.vaeA] = { class_type: "VAELoader", inputs: { vae_name: state.vaeAudio } };

  const modelLink = applySla(g, state, avail, applyPreview(g, state, avail, modelLink0, nodeId));

  const fullPrompt = String(promptText || "").trim();
  const condOpts = { firstFrame, lastFrame, refImages: refImages ?? state.refImages };
  buildConditioning(g, state, fullPrompt, width, height, frames, condOpts, avail);
  // 7+1: keyframe / reference images are encoded at the canvas size inside the conditioning,
  // so stage 2 (a bigger latent) needs its own copy built at the final size. Plain text
  // conditioning carries no image tokens and is shared.
  const mode = state.generationMode || "t2v";
  // The TJ Tiled upscaler samples the picture in tiles, and a First/Last keyframe is a full-picture token block
  // that cannot be cut into tiles, so for it stage 2 gets the prompt alone.
  const tiledFl = !!hires && state.hiresUpscaler === "tiled" && mode === "firstlast";
  const hrCond = !!hires && (mode === "reference" || tiledFl
    || (mode === "firstlast" && !!(firstFrame || lastFrame || state.assetRef?.first || state.assetRef?.last)));
  if (hrCond) {
    if (tiledFl) buildConditioning(g, { ...state, assetRef: null } as MinimaxState, fullPrompt, outW, outH, frames, { ...condOpts, firstFrame: null, lastFrame: null }, avail, N.hrCond);
    else buildConditioning(g, state, fullPrompt, outW, outH, frames, condOpts, avail, N.hrCond);
  }

  // 텍스트 인코더(N.clip)로 할 인코딩은 여기서 끝 — N.cond가 유일한 소비자라, 디퓨즈
  // 모델 샘플링 들어가기 전에 그 VRAM을 콕 집어 내린다(unload_all_models처럼 전부 내리는
  // 게 아니라 이 clip 하나만). 노드가 없는 서버(ComfyUI-TJ_NODE 미설치)에서는 조용히
  // 건너뛰고 conditioning을 그대로 통과시킨다.
  // With 7+1 the trigger is the stage-2 copy, so both encodes finish before the clip goes.
  let condLink: any = [N.cond, 0];
  let hrCondLink: any = hrCond ? [N.hrCond, 0] : condLink;
  // RefMod (ComfyUI-MiniMaxH3Mod): saved references added on top of the Reference conditioning (stage 2 gets the same ones)
  if (refModActive(state, avail)) {
    const rm = addRefModToGraph(g, state, { cond: condLink, hrCond: hrCond ? hrCondLink : null },
      { loader: N.refModLoader, apply: N.refModApply, hrApply: N.refModApplyHr });
    condLink = rm.cond;
    hrCondLink = rm.hrCond || condLink;
  }
  if (has(avail, "TJ_FreeTextEncoderVRAM")) {
    g[N.freeClipVram] = { class_type: "TJ_FreeTextEncoderVRAM", inputs: { clip: [N.clip, 0], trigger: hrCond ? hrCondLink : condLink } };
    // That node re-runs every time, so whatever hangs off it is never cached. With Split Sigma only stage 2 goes through
    // it: the LOW steps stay reusable when just the upscaler or the final MP changes.
    if (hires) hrCondLink = [N.freeClipVram, 0];
    else condLink = hrCondLink = [N.freeClipVram, 0];
  }

  const turboEff = turboEffective(state, avail);
  const useTurboSampler = turboEff === "larryvrh" && has(avail, "MiniMaxH3TurboSampler");
  const steps = effectiveSteps(state, avail);

  g[N.noise] = { class_type: "RandomNoise", inputs: { noise_seed: seed ?? 0 } };
  let samplerUsed: string;
  if (useTurboSampler) {
    g[N.sampSel] = { class_type: "MiniMaxH3TurboSampler", inputs: {} };
    samplerUsed = "MiniMaxH3TurboSampler";
  } else if (turboEff === "pdd" || turboEff === "anyflow2") {
    // PDD distils a mean velocity per interval, which is what one Euler step consumes — an
    // ancestral or multistep sampler would evaluate between the points the head bank was
    // trained for, so the sampler is fixed here even though the schedule is now a plain one.
    samplerUsed = "euler";
    g[N.sampSel] = { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } };
  } else {
    samplerUsed = state.sampler || "er_sde";
    g[N.sampSel] = { class_type: "KSamplerSelect", inputs: { sampler_name: samplerUsed } };
  }
  g[N.sched] = sigmasNode(state, avail, modelLink, state.scheduler, steps, state.denoise ?? 1.0);
  g[N.guider] = { class_type: "BasicGuider", inputs: { model: modelLink, conditioning: condLink } };

  const lockAudio = buildAudioLock(g, state, avail, clipIndex, frames);
  const preOneTakeLatent = lockAudio ? [N.audioLock, 0] : [N.cond, 1];
  const latentImage = buildOneTake(g, state, avail, clipIndex, prevCheckpointName, preOneTakeLatent);

  // Core-native PDD (v0.35.0+) reads the sampler's own schedule per step and maps it onto its
  // head bank, so BasicScheduler feeds it like any other run — no special sigma wiring.
  // 7+1 cuts that schedule after step 7: stage 1 takes the high part, stage 2 the last step.
  let sigmas: any = [N.sched, 0];
  if (hires) {
    g[N.hrSplit] = { class_type: "SplitSigmas", inputs: { sigmas, step: hiresSplitStep(state) } };
    sigmas = [N.hrSplit, 0];
  }
  g[N.sampler] = { class_type: "SamplerCustomAdvanced", inputs: { noise: [N.noise, 0], guider: [N.guider, 0], sampler: [N.sampSel, 0], sigmas, latent_image: latentImage } };
  // 7+1 One-Take hands the next clip the low-res stage-1 result (its x0 estimate).
  saveOneTakeCheckpoint(g, state, avail, checkpointName, hires ? [N.sampler, 1] : [N.sampler, 0]);
  const finalSamples = hires ? buildHiresStage(g, state, avail, hires, hrCondLink, [N.hrSplit, 1], lockAudio) : [N.sampler, 0];

  g[N.decode] = decodeVideo(finalSamples, [N.vaeV, 0], state.videoDecoder, avail);
  g[N.decodeA] = { class_type: "VAEDecodeAudio", inputs: { samples: finalSamples, vae: [N.vaeA, 0] } };

  let images: any = [N.decode, 0];
  // The decoded frames as they are, before any deblur/upscale — kept so the run loop can also
  // save the un-processed clip when the panel asks for it.
  const preProcImages: any = [N.decode, 0];
  // What the frame pipeline actually did, for the clip's sidecar — resolveResolution() below
  // only knows the pre-decode size, so the gallery needs these to badge an inline-deblurred /
  // upscaled clip and to show its real dimensions. Set only inside the branch that wires the
  // node, never recomputed from raw state.
  let deblurUsed: string | null = null;
  let upscaleUsed: { method: "model"; model: string } | { method: "rtx"; scale: number; quality: string } | { method: "rtx"; width: number; height: number; quality: string } | ReturnType<typeof flashvsrUsed> | ReturnType<typeof recavsrUsed> | ReturnType<typeof relayvsrUsed> | ReturnType<typeof taomateUsed> | null = null;
  // Deblur runs on the decoded frames before any upscale, at their own resolution. It is
  // independent of the upscale setting: Upscale = None still deblurs.
  if (state.deblurStrength && state.deblurStrength !== "none" && has(avail, "TJ_RTXDeblur")) {
    g[N.deblurR] = { class_type: "TJ_RTXDeblur", inputs: { images, strength: state.deblurStrength } };
    images = [N.deblurR, 0];
    deblurUsed = state.deblurStrength;
  }
  const up = state.upscaleMode || "none";
  if (up === "model" && state.upscaleModel && state.upscaleModel !== "none") {
    g[N.upModel] = { class_type: "UpscaleModelLoader", inputs: { model_name: state.upscaleModel } };
    g[N.upApply] = { class_type: "ImageUpscaleWithModel", inputs: { upscale_model: [N.upModel, 0], image: images } };
    images = [N.upApply, 0];
    upscaleUsed = { method: "model", model: state.upscaleModel };
  } else if (up === "rtx" && has(avail, "RTXVideoSuperResolution")) {
    const r = buildRtxNode(g, { crop: N.rtxCrop, rtx: N.rtx }, images, state, outW, outH);
    images = r.images; upscaleUsed = r.upscaleUsed;
  } else if (up === "flashvsr" && has(avail, "FlashVSRNodeAdv")) {
    const fvsrParams = flashvsrParamsFromState(state);
    buildFlashVSR(g, N.fvsrPipe, N.fvsr, fvsrParams, images);
    images = [N.fvsr, 0];
    upscaleUsed = flashvsrUsed(fvsrParams);
  } else if (up === "recavsr") {
    const rcParams = recavsrParamsFromState(state);
    images = buildReCaVSR(g, VSR_MM, rcParams, images, FPS, avail);
    upscaleUsed = recavsrUsed(rcParams);
  } else if (up === "relayvsr") {
    const rlParams = relayvsrParamsFromState(state);
    images = buildRelayVSR(g, VSR_MM, rlParams, images, avail);
    upscaleUsed = relayvsrUsed(rlParams);
  } else if (up === "taomate") {
    const tmParams: TaoMateParams = { ...taomateParamsFromState(state, mode === "reference" && !state.assetRef ? condOpts.refImages : []), srcW: outW, srcH: outH, frames, fps: FPS };
    images = buildTaoMate(g, "MM:", tmParams, { images, audio: lockAudio ? [N.audioLock, 1] : [N.decodeA, 0], clip: [N.clip, 0], vae: [N.vaeV, 0], audioVae: [N.vaeA, 0] }, avail);
    upscaleUsed = taomateUsed(tmParams);
  }

  const clipTag = String(clipIndex + 1).padStart(3, "0");
  saveVideoNode(g, { video: N.video, save: N.save }, images,
    lockAudio ? [N.audioLock, 1] : [N.decodeA, 0], FPS, `${folder}/${stem}_clip${clipTag}`, avail);

  // SPEC_MINIMAX_H3_INLINE_POSTPROCESS_META.md §6 — "Also save the clip before deblur /
  // upscale": a second file straight off the decode, before deblur/upscale touched it. Only
  // worth writing when something actually ran; the run loop saves its sidecar and drops it
  // into the gallery, but it never joins the stitch or the last-frame chain — the processed
  // clip stays the real one.
  const saveRawToo = !!state.saveUnprocessed && !!(deblurUsed || upscaleUsed);
  if (saveRawToo) {
    saveVideoNode(g, { video: N.videoRaw, save: N.saveRaw }, preProcImages,
      lockAudio ? [N.audioLock, 1] : [N.decodeA, 0], FPS, `${folder}/${stem}_clip${clipTag}_raw`, avail);
  }

  if (saveLastFrame) {
    g[N.lastF] = { class_type: "ImageFromBatch", inputs: { image: images, batch_index: Math.max(0, frames - 1), length: 1 } };
    g[N.saveLF] = { class_type: "SaveImage", inputs: { images: [N.lastF, 0], filename_prefix: `${folder}/frames/${stem}_clip${clipTag}_last` } };
    if (saveTailPreviews) {
      const tail = Math.min(TAIL_CANDIDATES, frames);
      g[N.tailF] = { class_type: "ImageFromBatch", inputs: { image: images, batch_index: Math.max(0, frames - tail), length: tail } };
      g[N.tailPrev] = { class_type: "PreviewImage", inputs: { images: [N.tailF, 0] } };
    }
  }

  const codec = codecActive(state, avail);
  const codecExpand = codec && swapCodecEncode(g);   // true: Asset Library references still have to be expanded (expandForCodec)
  return {
    graph: g, codecExpand,
    meta: {
      codecOpsd: codec ? { lora: codecOf(state).lora, strength: codecOf(state).strength } : null,
      width: outW, height: outH, frames, steps, seed, videoNode: N.save, lastFrameNode: N.saveLF,
      hires: hires ? { startW: width, startH: height, scale: hires.scale } : null,
      // SPEC_MINIMAX_H3_PDD_AND_TELEMETRY.md #3 — steps/sampler alone are misleading on any
      // turbo-mode clip (turbo overrides both); these make the clip self-describing after the
      // fact instead of needing to re-derive it from turboMode + availability.
      stepsEffective: steps, samplerUsed,
      turboFile:
        turboEff === "larryvrh" ? turboLoraForMode(state) || null
        : turboEff === "lightx2v" ? (state.slaTurboLora || null)
        : turboEff === "pdd" ? pddFileForMode(state) || null
        : turboEff === "anyflow2" ? (anyflowFileForMode(state) || null)
        : null,
      pddNfe: turboEff === "pdd" ? String(state.pddNfe ?? "8") : null,
      // null when the pipeline didn't run it; the save path re-probes the output only when
      // `upscale` is set (deblur alone never changes the size).
      deblur: deblurUsed,
      upscale: upscaleUsed,
      // §6 — the run loop saves this node's output as a separate un-processed `_raw` clip.
      rawVideoNode: saveRawToo ? N.saveRaw : null,
    },
  };
}

// ── LTX 2.5 Upscale mode (generationMode "ltxupscale") ───────────────────────
// A standalone 2x latent-upscale + light refine pass over a finished/uploaded clip. Nothing
// about an H3 render is involved — its own model set (Settings → LTX 2.5 Upscale), its own
// euler_ancestral / BasicScheduler(steps 3, denoise 0.15) refine, its own LTX video+audio
// VAEs. The source is read with VHS_LoadVideo (audio passes straight through); its first
// frame anchors LTXVImgToVideoInplace so colour/identity don't drift. Mirrors node
// graph_builder_minimax.js `buildLtxUpscaleGraph` (node 8427b5b), built from the verified
// MiniMaxH3-LTX-2-5-Upscale.json. LTX 2.5 nodes are ComfyUI core — no new pack.
const L = {
  load: "LX:load", unet: "LX:unet", clip: "LX:clip", vaeV: "LX:vae_v", vaeA: "LX:vae_a",
  lora: (i: number) => `LX:lora${i}`,
  upmodel: "LX:up_model", ckAttn: "LX:ck_attn", sol: "LX:sol", preview: "LX:preview",
  txtPos: "LX:txt_pos", txtNeg: "LX:txt_neg", cond: "LX:cond", freePos: "LX:free_pos",
  freeNeg: "LX:free_neg", guider: "LX:guider", enc: "LX:vae_encode", upsamp: "LX:upsampler",
  firstF: "LX:first_frame", i2v: "LX:i2v_inplace", audEnc: "LX:aud_encode", concat: "LX:concat",
  noise: "LX:noise", sampSel: "LX:sampler_sel", sched: "LX:scheduler", sampler: "LX:sampler",
  sep: "LX:separate", decV: "LX:decode_v", decA: "LX:decode_a", deblur: "LX:deblur",
  upApply: "LX:up_apply", upLoad: "LX:up_load", rtx: "LX:rtx", rtxCrop: "LX:rtx_crop",
  video: "LX:video", save: "LX:save",
};

export interface LtxUpscaleOpts {
  nodeId?: string | number | null;
  sourceFile?: string; // filename in ComfyUI's input/ (omitted when `into` is used)
  fps?: number;
  window?: { skip: number; cap: number } | null; // one segment of the source when split for VRAM
  saveSuffix?: string; // per-segment SaveVideo filename suffix, e.g. "_seg00"
  // Segment 2+ of a split run must anchor LTXVImgToVideoInplace on the PREVIOUS segment's own
  // finished output, not on the original source clip at that same time boundary (sourceFile
  // never changes across segments, only the skip/cap window does — anchoring on the original
  // there is a real seam bug: the refine loses continuity with what the prior segment actually
  // produced). A filename already in input/ (the caller reads it via getClipLastFrame on the
  // previous segment's output) — omitted/null for segment 1, which still anchors on the clip's
  // own true first frame. Mirrors node `ca8a194`.
  anchorImage?: string | null;
  /** Adds the refine to an existing graph (Postprocess → C. Upscale) and returns { images, audio } instead of saving. */
  into?: { g: Record<string, any>; images: any; audio: any } | null;
}

export function buildLtxUpscaleGraph(state: MinimaxState, avail: Avail | undefined, opts: LtxUpscaleOpts) {
  const { nodeId = null, sourceFile, fps = FPS, window = null, saveSuffix = "", anchorImage = null, into = null } = opts;
  if (!sourceFile && !into) throw new Error("LTX Upscale: pick a source clip (gallery or upload).");
  const need: Record<string, string> = {
    ltxUnet: "LTX unet", ltxLatentUpscaler: "latent upscaler", ltxClip: "text encoder",
    ltxVaeVideo: "video VAE", ltxVaeAudio: "audio VAE",
  };
  const missing = Object.keys(need).filter((k) => !(state as any)[k] || (state as any)[k] === "none").map((k) => need[k]);
  if (missing.length) throw new Error(`LTX Upscale: set these in ⚙ Settings → LTX 2.5 Upscale — ${missing.join(", ")}`);

  const g: Record<string, any> = into ? into.g : {};
  const folder = (state.saveSubfolder || SUBFOLDER).replace(/\\/g, "/");
  const stem = state.filenamePrefix || "MMH3";
  const isGguf = (s: string) => String(s || "").toLowerCase().endsWith(".gguf");

  // ── source ────────────────────────────────────────────────────────────────
  if (!into) g[L.load] = { class_type: "VHS_LoadVideo", inputs: {
    video: sourceFile, force_rate: 0, custom_width: 0, custom_height: 0,
    frame_load_cap: window ? Math.max(1, window.cap | 0) : 0,
    skip_first_frames: window ? Math.max(0, window.skip | 0) : 0,
    select_every_nth: 1, format: "AnimateDiff",
  } };
  // IMAGE = [L.load, 0], frame_count = [L.load, 1], audio = [L.load, 2]
  const srcImages: any = into ? into.images : [L.load, 0];
  const srcAudio: any = into ? into.audio : [L.load, 2];

  // ── loaders ───────────────────────────────────────────────────────────────
  g[L.unet] = isGguf(state.ltxUnet)
    ? { class_type: "UnetLoaderGGUF", inputs: { unet_name: state.ltxUnet } }
    : { class_type: "UNETLoader", inputs: { unet_name: state.ltxUnet, weight_dtype: "default" } };
  let model: any = [L.unet, 0];

  g[L.clip] = isGguf(state.ltxClip)
    ? { class_type: "TJ_LTX25ClipLoaderGGUF", inputs: { clip_name: state.ltxClip } }
    : { class_type: "CLIPLoader", inputs: { clip_name: state.ltxClip, type: "ltxv", device: "default" } };
  const clip: any = [L.clip, 0];

  g[L.vaeV] = { class_type: "VAELoader", inputs: { vae_name: state.ltxVaeVideo } };
  g[L.vaeA] = { class_type: "VAELoader", inputs: { vae_name: state.ltxVaeAudio } };
  const vaeV: any = [L.vaeV, 0], vaeA: any = [L.vaeA, 0];

  g[L.upmodel] = { class_type: "LatentUpscaleModelLoader", inputs: { model_name: state.ltxLatentUpscaler } };

  // ── LTX LoRA chain (own list — a different model from H3, so never state.loras) ──
  (state.ltxLoras || []).forEach((lora, i) => {
    if (!lora?.name || lora.name === "none" || lora.enabled === false) return;
    const s = parseFloat(String(lora.strength ?? 1.0));
    if (!(s > 0)) return;
    g[L.lora(i)] = { class_type: "LoraLoaderModelOnly", inputs: { model, lora_name: lora.name, strength_model: s } };
    model = [L.lora(i), 0];
  });

  // ── model patches (verified combo: comfy-kitchen attention → Sol-Attn → preview) ──
  if (has(avail, "ModelAttentionBackend")) {
    g[L.ckAttn] = { class_type: "ModelAttentionBackend", inputs: { model, attention: "comfy kitchen attention" } };
    model = [L.ckAttn, 0];
  }
  if (has(avail, "SolAttnPatch")) {
    g[L.sol] = { class_type: "SolAttnPatch", inputs: {
      model, tau: 1.3, start_percent: 0.2, end_percent: 0.9, min_tokens: 4096,
      int8_qk: true, sink_conditioning: "exact_kv_and_rows", morton: false, morton_curve: "2d_frame",
      int8_pv: true, verbose: false, use_tma: false, dense_blocks: "",
    } };
    model = [L.sol, 0];
  }
  if ((state.ltxPreviewEnabled ?? true) && has(avail, "ModelPreviewOverrideKJ") && nodeId != null) {
    // Same key the JS live-preview listener matches on (previewNodeKey) — the inline
    // "LX:preview" id used before had a colon, which ComfyUI truncates in
    // hidden.unique_id for dynamic-expansion paths, so the frames never reached the UI.
    const key = previewNodeKey(nodeId);
    const pin: any = {
      model, max_resolution: state.ltxPreviewMaxRes ?? 512, jpeg_quality: state.ltxPreviewQuality ?? 85,
      suppress_default_preview: true, preview_frames: Math.max(1, state.ltxPreviewFrames ?? 8),
      preview_fps: state.ltxPreviewFps ?? fps,
    };
    const tv = state.ltxTinyVae;
    if (tv && tv !== "none") pin.tiny_vae = tv;
    g[key] = { class_type: "ModelPreviewOverrideKJ", inputs: pin, _meta: { title: `MMH3 LTX preview #${nodeId}` } };
    model = [key, 0];
  }

  // ── conditioning ──────────────────────────────────────────────────────────
  g[L.txtPos] = { class_type: "CLIPTextEncode", inputs: { text: String(state.ltxPrompt || ""), clip } };
  g[L.txtNeg] = { class_type: "CLIPTextEncode", inputs: {
    text: String(state.ltxNegPrompt || "bad anatomy, inconsistent look, low resolution,"), clip,
  } };
  g[L.cond] = { class_type: "LTXVConditioning", inputs: { frame_rate: fps, positive: [L.txtPos, 0], negative: [L.txtNeg, 0] } };
  let condPos: any = [L.cond, 0], condNeg: any = [L.cond, 1];
  if (has(avail, "TJ_FreeTextEncoderVRAM")) {
    g[L.freePos] = { class_type: "TJ_FreeTextEncoderVRAM", inputs: { clip, trigger: [L.cond, 0] } };
    g[L.freeNeg] = { class_type: "TJ_FreeTextEncoderVRAM", inputs: { clip, trigger: [L.cond, 1] } };
    condPos = [L.freePos, 0]; condNeg = [L.freeNeg, 0];
  }
  g[L.guider] = { class_type: "LTXVDualCFGGuider", inputs: { video_cfg: 1, audio_cfg: 1, model, positive: condPos, negative: condNeg } };

  // ── latent: encode → 2x latent upscale → first-frame anchor → concat with audio ──
  g[L.enc] = { class_type: "VAEEncode", inputs: { pixels: srcImages, vae: vaeV } };
  g[L.upsamp] = { class_type: "LTXVLatentUpsampler", inputs: { samples: [L.enc, 0], upscale_model: [L.upmodel, 0], vae: vaeV } };
  let anchorLink: any;
  if (anchorImage) {
    g[L.firstF] = { class_type: "LoadImage", inputs: { image: anchorImage } };
    anchorLink = [L.firstF, 0];
  } else {
    g[L.firstF] = { class_type: "ImageFromBatch", inputs: { image: srcImages, batch_index: 0, length: 1 } };
    anchorLink = [L.firstF, 0];
  }
  g[L.i2v] = { class_type: "LTXVImgToVideoInplace", inputs: { strength: 1, bypass: false, vae: vaeV, image: anchorLink, latent: [L.upsamp, 0] } };
  g[L.audEnc] = { class_type: "LTXVAudioVAEEncode", inputs: { audio: srcAudio, audio_vae: vaeA } };
  g[L.concat] = { class_type: "LTXVConcatAVLatent", inputs: { video_latent: [L.i2v, 0], audio_latent: [L.audEnc, 0] } };

  // ── refine sample ─────────────────────────────────────────────────────────
  // Seed comes from the node's fixed bottom Seed / Mode row (state.seed), not a mode-local
  // field — one seed control for every mode.
  const seed = state.seedMode === "randomize" ? Math.floor(Math.random() * 1e15) : (state.seed ?? 0);
  const steps = Math.max(1, Math.round(state.ltxSteps ?? 3));
  g[L.noise] = { class_type: "RandomNoise", inputs: { noise_seed: seed } };
  g[L.sampSel] = { class_type: "KSamplerSelect", inputs: { sampler_name: state.ltxSampler || "euler_ancestral" } };
  g[L.sched] = { class_type: "BasicScheduler", inputs: {
    model, scheduler: state.ltxScheduler || "simple", steps, denoise: state.ltxDenoise ?? 0.15,
  } };
  g[L.sampler] = { class_type: "SamplerCustomAdvanced", inputs: {
    noise: [L.noise, 0], guider: [L.guider, 0], sampler: [L.sampSel, 0], sigmas: [L.sched, 0], latent_image: [L.concat, 0],
  } };

  // ── decode ────────────────────────────────────────────────────────────────
  g[L.sep] = { class_type: "LTXVSeparateAVLatent", inputs: { av_latent: [L.sampler, 0] } };
  g[L.decV] = { class_type: "VAEDecodeTiled", inputs: {
    tile_size: 512, overlap: 64, temporal_size: 4096, temporal_overlap: 32, samples: [L.sep, 0], vae: vaeV,
  } };
  g[L.decA] = { class_type: "LTXVAudioVAEDecode", inputs: { samples: [L.sep, 1], audio_vae: vaeA } };
  let images: any = [L.decV, 0];
  if (into) return { images, audio: [L.decA, 0] } as any; // add-on mode: the caller keeps building

  // ── optional RTX finisher (reuses the H3 node's deblur / RTX VSR settings) ──
  let deblurUsed: string | null = null;
  let upscaleUsed: any = null;
  if (state.deblurStrength && state.deblurStrength !== "none" && has(avail, "TJ_RTXDeblur")) {
    g[L.deblur] = { class_type: "TJ_RTXDeblur", inputs: { images, strength: state.deblurStrength } };
    images = [L.deblur, 0]; deblurUsed = state.deblurStrength;
  }
  const up = state.upscaleMode || "none";
  if (up === "model" && state.upscaleModel && state.upscaleModel !== "none") {
    g[L.upLoad] = { class_type: "UpscaleModelLoader", inputs: { model_name: state.upscaleModel } };
    g[L.upApply] = { class_type: "ImageUpscaleWithModel", inputs: { upscale_model: [L.upLoad, 0], image: images } };
    images = [L.upApply, 0]; upscaleUsed = { method: "model", model: state.upscaleModel };
  } else if (up === "rtx" && has(avail, "RTXVideoSuperResolution")) {
    // Standalone RTX pass, not chained through LTX's own scale — sized off the original
    // source clip's own resolution (state.ltxSourceMeta), same as everywhere else RTX runs.
    const sm = state.ltxSourceMeta || ({} as any);
    const r = buildRtxNode(g, { crop: L.rtxCrop, rtx: L.rtx }, images, state, sm.w || 1280, sm.h || 720);
    images = r.images; upscaleUsed = r.upscaleUsed;
  }

  // ── output ────────────────────────────────────────────────────────────────
  saveVideoNode(g, { video: L.video, save: L.save }, images, [L.decA, 0], fps, `${folder}/${stem}_LTXUP${saveSuffix}`, avail);

  const usedLoras = (state.ltxLoras || [])
    .filter((l) => l?.name && l.name !== "none" && l.enabled !== false)
    .map((l) => ({ name: l.name, strength: l.strength ?? 1.0 }));

  return {
    graph: g,
    meta: {
      ltxUpscale: true, steps, denoise: state.ltxDenoise ?? 0.15,
      sampler: state.ltxSampler || "euler_ancestral", scheduler: state.ltxScheduler || "simple",
      seed, source: sourceFile, fps, loras: usedLoras, deblur: deblurUsed, upscale: upscaleUsed,
      videoNode: L.save, lastFrameNode: null,
    },
  };
}

// ── H3 Face Refine — SPEC_MINIMAX_H3_FACE_REFINE.md ─────────────────────────────────────
// Post-process an existing clip: detect/track a face, crop it to fill a canvas, re-render
// just that crop through H3 as img2img (H3InjectVideoLatent — H3 has no stock img2img path),
// then put the refined crop back with ComfyUI-H3-FaceRefine-Plus (stitch, flow lock, tone match). Same "source clip → own graph
// → single queue → gallery save" shape as buildLtxUpscaleGraph above.
const FR = {
  load: "FR:load",
  select: "FR:select", // H3FaceSelect — Manual Select only
  track: "FR:track",
  inject: "FR:inject",
  denoise: "FR:denoise",
  stitch: "FR:stitch",
  flow: "FR:flow",
  toneSrc: "FR:toneSrc",
  tone: "FR:tone",
  video: "FR:video",
  save: "FR:save",
  lora: (i: number) => `FR:lora${i}`, // Face Refine's own LoRA chain — §17, never state.loras
};

export interface FaceRefineOpts {
  nodeId?: string | number | null;
  sourceFile: string; // filename in ComfyUI's input/
  promptText: string;
  seed?: number;
  refImages?: string[] | null;
  // Multi-person chain (§12): each chain step calls this with its own single pick instead
  // of reading state.frConfirmedPick, so the step never touches the shared state.
  confirmedPickOverride?: string;
  // no local backend to scan with: the face clicked in the video, in source pixels (Manual only)
  click?: { x: number; y: number; frame: number } | null;
}

export function buildFaceRefineGraph(state: MinimaxState, avail: Avail | undefined, opts: FaceRefineOpts) {
  const { nodeId = null, sourceFile, promptText, seed, refImages, confirmedPickOverride, click } = opts;
  if (!sourceFile) throw new Error("Face Refine: pick a source clip (gallery or upload).");
  if (!state.faceDetector || state.faceDetector === "none")
    throw new Error("Face Refine: set a face detector in ⚙ Settings — FaceRefine Model.");
  for (const n of ["H3FaceStitchPlus", "H3FaceFlowLock", "H3FaceToneMatch"])
    if ((avail as any)?.[n] === false) throw new Error("Face Refine needs ComfyUI-H3-FaceRefine-Plus. Run install_requirements, then restart ComfyUI.");
  const clicked = state.frSelect === "manual" ? click || null : null;
  const isManual = state.frSelect === "manual" && !clicked;
  const confirmedPick = confirmedPickOverride ?? state.frConfirmedPick;
  if (isManual && !String(confirmedPick || "").trim())
    throw new Error("Face Refine: pick a face for every shot first (Pick Faces button) — Select is set to Manual.");

  const g: Record<string, any> = {};
  const folder = (state.saveSubfolder || SUBFOLDER).replace(/\\/g, "/");
  const stem = state.filenamePrefix || "MMH3";
  const cutMode = state.frCutDetection ? "auto (pyscenedetect)" : "none";
  // the range to refine, in 24 fps frames
  const skip = Math.round((state.frStart || 0) * FPS), cap = Math.round((state.frLength || 0) * FPS);

  // ── source + (optional) manual face pick ──────────────────────────────────
  // H3FaceSelect replaces the plain video loader when Manual Select is on: it detects once,
  // up front, and hands its boxes to the tracker via face_pick so the tracker skips its own
  // detection pass. Ranking-rule modes (largest_face etc.) skip this node entirely.
  let imagesLink: any, audioLink: any, facePickLink: any = null;
  if (isManual && has(avail, "H3FaceSelect")) {
    g[FR.select] = { class_type: "H3FaceSelect", inputs: {
      video: sourceFile, detector: state.faceDetector, confidence: state.frConfidence ?? 0.35,
      select: "manual", select_index: 0, confirmed_pick: confirmedPick || "",
      cut_detection: cutMode, cut_threshold: state.frCutThreshold ?? 3.0,
      skip_first_frames: skip, frame_load_cap: cap, select_every_nth: 1,
    } };
    imagesLink = [FR.select, 0]; audioLink = [FR.select, 1]; facePickLink = [FR.select, 2];
  } else {
    g[FR.load] = { class_type: "VHS_LoadVideo", inputs: {
      video: sourceFile, force_rate: skip || cap ? FPS : 0, custom_width: 0, custom_height: 0,
      frame_load_cap: cap, skip_first_frames: skip, select_every_nth: 1, format: "AnimateDiff",
    } };
    imagesLink = [FR.load, 0]; audioLink = [FR.load, 2];
  }

  // ── track + crop ───────────────────────────────────────────────────────────
  const trackInputs: Record<string, any> = {
    images: imagesLink, detector: state.faceDetector, confidence: state.frConfidence ?? 0.35,
    crop_factor: state.frCropFactor ?? 2.5,
    canvas_width: state.frCanvasWidth ?? 768, canvas_height: state.frCanvasHeight ?? 768,
    canvas_mode: state.frCanvasMode || "auto_capped_768",
    smooth_window: state.frSmoothWindow ?? 21, size_smooth_window: 51,
    smooth_method: "gaussian", size_mode: "per_frame",
    identity_track: state.frIdentityTrack !== false,
    // 0.45 (not the pack's own stock 0.28) — SPEC_MINIMAX_H3_FACE_REFINE.md §19/§20:
    // 0.28 let continuity tracking drift onto the wrong person uncorrected.
    identity_threshold: state.frIdentityThreshold ?? 0.45,
    fallback_detector: state.faceFallbackDetector || "none",
  };
  if (facePickLink) {
    trackInputs.face_pick = facePickLink; // detection already done by H3FaceSelect
  } else {
    trackInputs.select = state.frSelect || "largest_face";
    trackInputs.cut_detection = cutMode;
    trackInputs.cut_threshold = state.frCutThreshold ?? 3.0;
  }
  if (clicked) Object.assign(trackInputs, { select: "closest_to_xy", X: clicked.x, Y: clicked.y, frame_index: clicked.frame });
  if (state.frIdentityModel) trackInputs.identity_model = state.frIdentityModel;
  g[FR.track] = { class_type: "H3FaceTrackCrop", inputs: trackInputs };
  // RETURN_NAMES = (crops, transform, preview, report, canvas_w, canvas_h, frame_count)
  const canvasW: any = [FR.track, 4], canvasH: any = [FR.track, 5], frameCount: any = [FR.track, 6];
  const cropsLink: any = [FR.track, 0], transformLink: any = [FR.track, 1];

  // ── loaders + model chain ─────────────────────────────────────────────────
  // Face Refine always conditions like Reference mode (refs + prompt, no first/last
  // keyframes) — generationMode is coerced to "reference" for this call only, on a shallow
  // copy, so the real state/main render is never touched. frUseCustomModel (§15) swaps in
  // Face Refine's OWN unet/clip file (GGUF-aware) instead of H3's Reference model.
  const useCustomModel = !!state.frUseCustomModel;
  const unetFile = useCustomModel ? state.frUnet : state.unetReference;
  const clipFile = useCustomModel ? state.frClip : state.clipName;
  if (useCustomModel && (!unetFile || unetFile === "none"))
    throw new Error("Face Refine: set its own UNET in ⚙ Settings → FaceRefine Model (or turn off 'use a separate model').");
  if (useCustomModel && (!clipFile || clipFile === "none"))
    throw new Error("Face Refine: set its own text encoder in ⚙ Settings → FaceRefine Model (or turn off 'use a separate model').");
  // CodecOPSD belongs to Reference video only: its LoRA must not come along with the borrowed mode
  const refState: MinimaxState = { ...state, generationMode: "reference", unetReference: unetFile, codecOpsd: { ...(state as any).codecOpsd, on: false } };
  // Face Refine's OWN turbo settings — the same choices as the main Turbo section (None / Turbo LoRA
  // (Basic) / larryvrh / SLA), independent of the main render's. refState is a shallow copy, so the
  // real `state` is untouched; Face Refine always runs Reference-style, hence the Reference LoRA slots.
  refState.turboMode = state.frTurboMode || "none";
  refState.pddFileReference = state.frPddFile;
  refState.pddNfe = state.frPddNfe;
  refState.pddLoraStrength = state.frPddLoraStrength;
  refState.turboLoraReference = state.frTurboLora;
  refState.turboLoraStrength = state.frTurboLoraStrength;
  refState.turboSteps = state.frTurboSteps;
  refState.turboLoraLowVram = state.frTurboLoraLowVram;
  refState.slaTurboLora = state.frSlaTurboLora;
  refState.slaTurboStrength = state.frSlaTurboStrength;
  refState.slaTurboSteps = state.frSlaTurboSteps;
  refState.hiresFinish = false;   // 7+1 is a clip-render mode
  const modelLink0 = buildModelChain(g, refState, avail);
  g[N.clip] = String(clipFile || "").toLowerCase().endsWith(".gguf")
    ? { class_type: "CLIPLoaderGGUF", inputs: { clip_name: clipFile, type: "minimax" } }
    : { class_type: "CLIPLoader", inputs: { clip_name: clipFile, type: "minimax", device: "default" } };
  g[N.vaeV] = { class_type: "VAELoader", inputs: { vae_name: state.vaeVideo } };
  g[N.vaeA] = { class_type: "VAELoader", inputs: { vae_name: state.vaeAudio } };

  // ── Face Refine's OWN LoRA chain (e.g. a face-detail LoRA) — never state.loras, which
  // buildModelChain already applied above for the main render's own LoRA list. Same pattern
  // as LTX Upscale's ltxLoras: its own list, applied closest to the sampler. ──
  let modelLoraLink = modelLink0;
  (state.frLoras || []).forEach((lora, i) => {
    if (!lora?.name || lora.name === "none" || lora.enabled === false) return;
    const s = parseFloat(String(lora.strength ?? 1.0));
    if (!(s > 0)) return;
    g[FR.lora(i)] = { class_type: "LoraLoaderModelOnly", inputs: { model: modelLoraLink, lora_name: lora.name, strength_model: s } };
    modelLoraLink = [FR.lora(i), 0];
  });

  // Live sampling preview — same ModelPreviewOverrideKJ + previewNodeKey(nodeId) wiring
  // buildClipGraph uses, so Face Refine streams into the same preview box every other mode
  // already shows.
  const modelLink1 = applyPreview(g, refState, avail, modelLoraLink, nodeId);
  const modelLink = applySla(g, refState, avail, modelLink1);

  // ── conditioning — width/height/length come from the TRACKER's outputs (links, not
  // literals): canvas_mode "auto_*" only knows the real size once the crop is built. ──
  buildConditioning(g, refState, String(promptText || "").trim(), canvasW, canvasH, frameCount,
    { refImages: refImages ?? state.refImages }, avail);

  // ── img2img: encode the tracked crops into the video stream (H3 has no stock path) ──
  // H3 renders 17k+5 frames. A clip off that grid was filled up with reference content, which bled into its last frames:
  // repeat the last crop instead (16 = the most that can be missing; the inject node cuts off what is too much).
  g["FR:tail_frame"] = { class_type: "ImageFromBatch", inputs: { image: cropsLink, batch_index: -1, length: 1 } };
  g["FR:tail"] = { class_type: "RepeatImageBatch", inputs: { image: ["FR:tail_frame", 0], amount: 16 } };
  g["FR:padded"] = { class_type: "ImageBatch", inputs: { image1: cropsLink, image2: ["FR:tail", 0] } };
  g[FR.inject] = { class_type: "H3InjectVideoLatent", inputs: {
    av_latent: [N.cond, 1], images: ["FR:padded", 0], vae: [N.vaeV, 0],
  } };

  // ── audio lock — our own node (TJ_H3_AudioLock), never a third-party AudioLock pack ──
  g[N.audioLock] = { class_type: "TJ_H3_AudioLock", inputs: {
    av_latent: [FR.inject, 0], audio: audioLink, audio_vae: [N.vaeA, 0],
    mode: "lock", strength: 0.5, fit: "pad_silence",
    get_name_av_latent: "(none)", get_name_audio: "(none)", get_name_audio_vae: "(none)",
    auto_set: false,
  } };

  // ── per-frame denoise: the same strength for every face size (1.0 / 1.0). The base pack's own gentler
  // large-face default (0.35) left half-denoised streaks on the face in our tests. ──
  g[FR.denoise] = { class_type: "H3PerFrameDenoise", inputs: {
    model: modelLink, av_latent: [N.audioLock, 0], transform: transformLink,
    denoise_multiplier_small_face: 1.0, denoise_multiplier_large_face: 1.0,
    scale_mode: "absolute_px", face_px_small: 30.0, face_px_large: 120.0,
    gamma: 1.0, smooth_frames: 9,
  } };
  // RETURN_NAMES = (av_latent, report, model) — this model MUST reach the sampler, not
  // modelLink: the two things it patches are the MODEL, not the latent.
  const denoisedModel: any = [FR.denoise, 2];

  // ── sample ─────────────────────────────────────────────────────────────────
  // A turbo accelerator needs its OWN step count / sampler to mean anything (PDD's head
  // bank is trained for its exact NFE grid, larryvrh needs its dedicated sampler node) — same
  // coordination buildClipGraph does. frSteps/frSampler only apply with no turbo active;
  // frDenoise still trims the resulting schedule either way.
  const turboMode = turboEffective(refState, avail);
  const useTurboSampler = turboMode === "larryvrh" && has(avail, "MiniMaxH3TurboSampler");
  const steps = turboMode === "none" ? Math.max(1, Math.round(state.frSteps ?? 8)) : effectiveSteps(refState, avail);

  const useSeed = state.seedMode === "randomize" ? Math.floor(Math.random() * 1e15) : (seed ?? state.seed ?? 0);
  g[N.noise] = { class_type: "RandomNoise", inputs: { noise_seed: useSeed } };
  if (useTurboSampler) {
    g[N.sampSel] = { class_type: "MiniMaxH3TurboSampler", inputs: {} };
  } else if (turboMode === "pdd") {
    g[N.sampSel] = { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } };
  } else {
    g[N.sampSel] = { class_type: "KSamplerSelect", inputs: { sampler_name: state.frSampler || "euler" } };
  }
  g[N.sched] = { class_type: "BasicScheduler", inputs: {
    model: denoisedModel, scheduler: state.frScheduler || "simple", steps, denoise: state.frDenoise ?? 0.30,
  } };
  let condLink: any = [N.cond, 0];
  if (has(avail, "TJ_FreeTextEncoderVRAM")) {
    g[N.freeClipVram] = { class_type: "TJ_FreeTextEncoderVRAM", inputs: { clip: [N.clip, 0], trigger: condLink } };
    condLink = [N.freeClipVram, 0];
  }
  g[N.guider] = { class_type: "BasicGuider", inputs: { model: denoisedModel, conditioning: condLink } };
  g[N.sampler] = { class_type: "SamplerCustomAdvanced", inputs: {
    noise: [N.noise, 0], guider: [N.guider, 0], sampler: [N.sampSel, 0], sigmas: [N.sched, 0],
    latent_image: [FR.denoise, 0],
  } };
  g[N.decode] = decodeVideo([N.sampler, 0], [N.vaeV, 0], state.videoDecoder, avail);

  // ── put the refined crop back (ComfyUI-H3-FaceRefine-Plus), then save ────────
  // StitchPlus keeps the shot's own colour and light, FlowLock removes the wobble the pass adds, ToneMatch evens out
  // the rest. detail_gain 1.4 makes up for the softening of the paste (1.0 lost about half the sharpness). Tested values; there is nothing to set in the panel.
  g[FR.stitch] = { class_type: "H3FaceStitchPlus", inputs: {
    base_images: imagesLink, refined_crops: [N.decode, 0], transform: transformLink,
    paste_region: state.frPasteRegion || "face_only", mask_dilation: 24, feather: 24,
    tone_mode: "freq_sep", lowpass_face_frac: 0.15, detail_gain: 1.4, blend: state.frBlend ?? 1.0,
    undetected_frames: state.frUndetected || "fade_out",
  } };
  g[FR.flow] = { class_type: "H3FaceFlowLock", inputs: {
    refined_images: [FR.stitch, 0], base_images: imagesLink,
    sigma_frac: 1 / 150, threshold: 4, base_offset: 0,
  } };
  // ToneMatch compares with the source read as BT.709, which only the ffmpeg loader does (same range as above)
  g[FR.toneSrc] = { class_type: "VHS_LoadVideoFFmpeg", inputs: {
    video: sourceFile, force_rate: skip || cap ? FPS : 0, custom_width: 0, custom_height: 0,
    frame_load_cap: cap, start_time: skip / FPS, format: "AnimateDiff",
  } };
  g[FR.tone] = { class_type: "H3FaceToneMatch", inputs: {
    processed_images: [FR.flow, 0], source_images: [FR.toneSrc, 0],
    sigma_luma_frac: 0.01, sigma_chroma_frac: 1 / 300, source_offset: 0, lip_fix: true, face_detector: String(state.faceDetector).split(/[\\/]/).pop(),
  } };

  saveVideoNode(g, { video: FR.video, save: FR.save }, [FR.tone, 0], [N.audioLock, 1], FPS, `${folder}/${stem}_FACEREFINE`, avail);

  const usedLoras = (state.frLoras || []).filter((l) => l?.name && l.name !== "none" && l.enabled !== false)
    .map((l) => ({ name: l.name, strength: l.strength ?? 1.0 }));
  return {
    graph: g,
    meta: {
      faceRefine: true, source: sourceFile, select: state.frSelect,
      denoise: state.frDenoise ?? 0.30, steps, turboMode, loras: usedLoras,
      seed: useSeed, videoNode: FR.save, lastFrameNode: null,
    },
  };
}

// ── Gallery post-processing: Upscale / Interpolate on a single finished clip ──
// SPEC_GALLERY_UPSCALE_INTERPOLATE.md. Standalone one-off graphs, unrelated to the per-clip
// pipeline above, so they get their own plain node-id strings instead of sharing the N map.

export interface UpscaleGraphOpts {
  // "none" is a real choice, not an absence — SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §15: with
  // deblur beside it, Upscale = None is what lets this graph run a deblur-only pass.
  method: "model" | "rtx" | "flashvsr" | "none";
  upscaleModel?: string;
  rtxScale?: number;
  rtxQuality?: string;
  // Same size-mode fields as the main/LTX Upscale RTX panels (see computeRtxTarget) — srcW/srcH
  // is this file's own probed resolution, from the gallery's metadata.
  rtxSizeMode?: string;
  rtxShort?: number;
  rtxLong?: number;
  rtxW?: number;
  rtxH?: number;
  rtxCropAnchor?: string;
  srcW?: number;
  srcH?: number;
  flashvsr?: FlashVSRParams;
  // RTX Deblur — a pre-pass before upscale, at the input's own resolution, independent of
  // whether an upscale follows. "none" | "LOW" | "MEDIUM" | "HIGH" | "ULTRA".
  deblur?: string;
  // §16 chunking (below) slices one source into several bounded VHS_LoadVideo reads instead
  // of one whole-file load. Both default to the old whole-file behavior, so a caller that
  // never chunks doesn't need to know these exist.
  skipFirstFrames?: number;
  frameLoadCap?: number;
  // Overrides the computed _upscaled/_deblur suffix when set (chunking passes "" — the chunk
  // files are joined and renamed afterward, so an interim suffix would just be thrown away).
  saveSuffix?: string;
}

export function buildUpscaleGraph(inputFilename: string, folder: string, stem: string, opts: UpscaleGraphOpts, avail?: Avail) {
  const g: Record<string, any> = {};
  // force_rate 0 keeps the file's own timing — the frame count and audio come back alongside
  // the images so the re-encode stays in sync with the original (resampling to a fixed FPS
  // here, on a file that may already be a re-encode of a re-encode, drifted audio sync).
  g.load = { class_type: "VHS_LoadVideo", inputs: { video: inputFilename, force_rate: 0, custom_width: 0, custom_height: 0, frame_load_cap: opts.frameLoadCap ?? 0, skip_first_frames: opts.skipFirstFrames ?? 0, select_every_nth: 1 } };
  let images: any = ["load", 0];

  // Deblur is a pre-pass, not part of upscaling: it sharpens at the input's own resolution and
  // runs whether or not an upscale follows. A separate `if` (not nested in the upscale branch)
  // is what lets the caller ask for deblur alone via method:"none" below.
  const deblurOn = !!opts.deblur && opts.deblur !== "none";
  if (deblurOn) {
    if (!has(avail, "TJ_RTXDeblur")) throw new Error("TJ_RTXDeblur is not installed — restart ComfyUI after updating this pack.");
    g.deblur = { class_type: "TJ_RTXDeblur", inputs: { images, strength: opts.deblur } };
    images = ["deblur", 0];
  }

  if (opts.method === "none") {
    // deblur-only: nothing else touches the frames
    if (!deblurOn) throw new Error("Nothing to do — pick deblur, an upscale, or both.");
  } else if (opts.method === "rtx") {
    const r = buildRtxNode(g, { crop: "rtxCrop", rtx: "rtx" }, images, opts as any, opts.srcW || 1280, opts.srcH || 720);
    images = r.images;
  } else if (opts.method === "flashvsr") {
    buildFlashVSR(g, "fvsrPipe", "fvsr", opts.flashvsr || {}, images);
    images = ["fvsr", 0];
  } else {
    g.upModel = { class_type: "UpscaleModelLoader", inputs: { model_name: opts.upscaleModel } };
    g.upApply = { class_type: "ImageUpscaleWithModel", inputs: { upscale_model: ["upModel", 0], image: images } };
    images = ["upApply", 0];
  }

  // deblur-only gets its own suffix — otherwise a "_upscaled" file that never touched the
  // upscaler would misname what actually happened to it.
  const suffix = opts.saveSuffix !== undefined ? opts.saveSuffix : opts.method === "none" ? "_deblur" : "_upscaled";
  saveVideoNode(g, { video: "video", save: "save" }, images, ["load", 2], FPS, `${folder}/${stem}${suffix}`, avail);
  // FlashVSR is a tiled post-process with its own progress ticks on the same submission —
  // callers that want to distinguish them from the (nonexistent, here) sampler's own progress
  // watch this node id too (see queuePrompt's samplerNode array support).
  return { graph: g, saveNode: "save", fvsrNode: opts.method === "flashvsr" ? "fvsr" : null };
}

export interface InterpolateGraphOpts {
  targetFps: number;
  scale: number;
  batchSize: number;
  useFp16: boolean;
  skipFirstFrames?: number;
  frameLoadCap?: number;
  saveSuffix?: string;
}

export function buildInterpolateGraph(inputFilename: string, folder: string, stem: string, opts: InterpolateGraphOpts, avail?: Avail) {
  const g: Record<string, any> = {};
  g.load = { class_type: "VHS_LoadVideo", inputs: { video: inputFilename, force_rate: 0, custom_width: 0, custom_height: 0, frame_load_cap: opts.frameLoadCap ?? 0, skip_first_frames: opts.skipFirstFrames ?? 0, select_every_nth: 1 } };
  g.rife = {
    class_type: "RIFEInterpolation",
    inputs: {
      images: ["load", 0],
      source_fps: FPS,
      target_fps: opts.targetFps,
      scale: opts.scale,
      model_name: "flownet.pkl",
      batch_size: opts.batchSize,
      use_fp16: opts.useFp16,
    },
  };
  // Encode at target_fps, not FPS — the clip keeps its original running time and just moves
  // more smoothly; encoding at the source rate would turn the extra frames into slow motion
  // and desync the audio.
  const suffix = opts.saveSuffix !== undefined ? opts.saveSuffix : `_${opts.targetFps}fps`;
  saveVideoNode(g, { video: "video", save: "save" }, ["rife", 0], ["load", 2], opts.targetFps, `${folder}/${stem}${suffix}`, avail);
  return { graph: g, saveNode: "save" };
}

// Gallery Resize post-process — mainly for downscaling / adjusting a finished clip's frame
// size. width/height/crop are computed client-side by the caller (galleryOverlay.ts's
// computeResizeTarget) from the source clip's own resolution + the chosen mode
// (Long/Short/Ratio/MegaPixel/WxH) — this function just runs whatever exact numbers it's
// given through ComfyUI core's own ImageScale, which already does everything needed:
// `crop:"disabled"` scales both dimensions to the given width/height exactly (used for Long/
// Short/WxH-stretch, where the caller already computed an aspect-preserving or intentionally
// distorted target); `crop:"center"` scales to COVER the target box then centre-crops the
// excess (used for Ratio and WxH-crop) — since the caller sizes the crop target to touch one
// full source dimension, the cover-scale factor comes out to exactly 1.0 and this is a pure
// crop, not a lossy scale+crop.
export interface ResizeGraphOpts {
  width: number;
  height: number;
  crop: "disabled" | "center";
  skipFirstFrames?: number;
  frameLoadCap?: number;
  saveSuffix?: string;
}

export function buildResizeGraph(inputFilename: string, folder: string, stem: string, opts: ResizeGraphOpts) {
  const g: Record<string, any> = {};
  g.load = { class_type: "VHS_LoadVideo", inputs: { video: inputFilename, force_rate: 0, custom_width: 0, custom_height: 0, frame_load_cap: opts.frameLoadCap ?? 0, skip_first_frames: opts.skipFirstFrames ?? 0, select_every_nth: 1 } };
  g.resize = { class_type: "ImageScale", inputs: { image: ["load", 0], upscale_method: "lanczos", width: opts.width, height: opts.height, crop: opts.crop } };
  const suffix = opts.saveSuffix !== undefined ? opts.saveSuffix : `_${opts.width}x${opts.height}`;
  g.video = { class_type: "CreateVideo", inputs: { images: ["resize", 0], fps: FPS, audio: ["load", 2] } };
  g.save = { class_type: "SaveVideo", inputs: { video: ["video", 0], filename_prefix: `${folder}/${stem}${suffix}`, format: "auto", codec: "auto" } };
  return { graph: g, saveNode: "save" };
}

// ── Postprocess (generationMode "postprocess") ──────────────────────────────────────────────
//
// A chained post-effect pipeline applied to an already-rendered/uploaded clip, separate from
// generation — Deblur -> Denoise -> Upscale(FlashVSR/RTX VSR(TJ)/Model) -> Skin Retouch ->
// Add Grain -> Interpolate -> Resize, in that fixed order. Every step is independently optional
// (opts.<step>.enabled); a disabled step is simply skipped, so any subset can chain. Node parity:
// graph_builder_minimax.js buildPostprocessGraph (PORT_LEDGER row 428).
const PPX = {
  load: "PPX:load",
  deblur: "PPX:deblur",
  denoise: "PPX:denoise",
  rtxCrop: "PPX:rtx_crop",
  rtx: "PPX:rtx",
  rtx2: "PPX:rtx_pass2",
  fvsrPipe: "PPX:flashvsr_pipe",
  fvsr: "PPX:flashvsr",
  upModel: "PPX:upscale_model",
  upApply: "PPX:upscale",
  skinRetouch: "PPX:skin_retouch",
  motion: "PPX:motion_smooth",
  grain: "PPX:grain",
  grainDealpha: "PPX:grain_dealpha",
  rife: "PPX:rife",
  resize: "PPX:resize",
  video: "PPX:video",
  save: "PPX:save",
};

// Film-grain fragment shader for GLSLShader (ComfyUI core) — verbatim from the node's own
// reference "Flim Grain.json" export: pcg-hash based grain, smooth or grainy noise mode,
// luminance-weighted (less grain in highlights), optional per-channel color grain.
const GRAIN_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D u_image0;
uniform vec2 u_resolution;
uniform float u_float0; // grain amount      [0.0 – 1.0]   typical: 0.2–0.8
uniform float u_float1; // grain size        [0.3 – 3.0]   lower = finer grain
uniform float u_float2; // color amount      [0.0 – 1.0]   0 = monochrome, 1 = RGB grain
uniform float u_float3; // luminance bias    [0.0 – 1.0]   0 = uniform, 1 = shadows only
uniform int   u_int0;   // noise mode        [0 or 1]      0 = smooth, 1 = grainy

in vec2 v_texCoord;
layout(location = 0) out vec4 fragColor0;

uint pcg(uint v) {
    uint state = v * 747796405u + 2891336453u;
    uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
}

uint hash2d(uvec2 p) {
    return pcg(p.x + pcg(p.y));
}

float hashf(uvec2 p) {
    return float(hash2d(p)) / float(0xffffffffu);
}

float hashf(uvec2 p, uint offset) {
    return float(pcg(hash2d(p) + offset)) / float(0xffffffffu);
}

float toGaussian(uvec2 p) {
    float sum = hashf(p, 0u) + hashf(p, 1u) + hashf(p, 2u) + hashf(p, 3u);
    return (sum - 2.0) * 0.7;
}

float toGaussian(uvec2 p, uint offset) {
    float sum = hashf(p, offset) + hashf(p, offset + 1u)
              + hashf(p, offset + 2u) + hashf(p, offset + 3u);
    return (sum - 2.0) * 0.7;
}

float smoothNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    uvec2 ui = uvec2(i);
    float a = toGaussian(ui);
    float b = toGaussian(ui + uvec2(1u, 0u));
    float c = toGaussian(ui + uvec2(0u, 1u));
    float d = toGaussian(ui + uvec2(1u, 1u));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float smoothNoise(vec2 p, uint offset) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    uvec2 ui = uvec2(i);
    float a = toGaussian(ui, offset);
    float b = toGaussian(ui + uvec2(1u, 0u), offset);
    float c = toGaussian(ui + uvec2(0u, 1u), offset);
    float d = toGaussian(ui + uvec2(1u, 1u), offset);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
    vec4 color = texture(u_image0, v_texCoord);
    float luma = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec2 grainUV = v_texCoord * u_resolution / max(u_float1, 0.01);
    uvec2 grainPixel = uvec2(grainUV);
    float g;
    vec3 grainRGB;
    if (u_int0 == 1) {
        g = toGaussian(grainPixel);
        grainRGB = vec3(
            toGaussian(grainPixel, 100u),
            toGaussian(grainPixel, 200u),
            toGaussian(grainPixel, 300u)
        );
    } else {
        g = smoothNoise(grainUV);
        grainRGB = vec3(
            smoothNoise(grainUV, 100u),
            smoothNoise(grainUV, 200u),
            smoothNoise(grainUV, 300u)
        );
    }
    float lumWeight = mix(1.0, 1.0 - luma, clamp(u_float3, 0.0, 1.0));
    float strength = u_float0 * 0.15;
    vec3 grainColor = mix(vec3(g), grainRGB, clamp(u_float2, 0.0, 1.0));
    color.rgb += grainColor * strength * lumWeight;
    fragColor0 = vec4(clamp(color.rgb, 0.0, 1.0), color.a);
}
`;

export interface PostprocessGraphOpts {
  inputFile: string;
  folder: string;
  stem: string;
  skipFirstFrames?: number;
  frameLoadCap?: number;
  saveSuffix?: string;
  preview?: boolean;
  deblur?: { enabled?: boolean; strength?: string };
  denoise?: { enabled?: boolean; strength?: string };
  upscale?: {
    enabled?: boolean;
    method?: "flashvsr" | "recavsr" | "relayvsr" | "taomate" | "rtx" | "model" | "h3lat" | "ltx" | "none";
    // h3lat: Latent Upscale (Use H3) — the state its builders read + { promptText, frames, srcSize, finalSize, hasAudio, seed, upscalerModel }
    h3State?: any; h3?: any;
    // ltx: LTX 2.5 Upscale — the LTX settings state + an optional first-frame anchor file (split pieces)
    ltxState?: any; ltxAnchor?: string | null;
    modelName?: string;
    rtxScale?: number; rtxQuality?: string; rtxSizeMode?: string;
    rtxShort?: number; rtxLong?: number; rtxW?: number; rtxH?: number; rtxCropAnchor?: string;
    srcW?: number; srcH?: number;
    flashvsr?: FlashVSRParams;
    recavsr?: RecaVsrParams; relayvsr?: RelayVsrParams; taomate?: TaoMateParams | null;
    // Two-pass upscale (flashvsr / model only): an RTX VSR (TJ) pass after the first method.
    // pass2 carries its own RTX settings, independent of the rtx* fields above.
    twoPass?: boolean;
    pass2?: {
      rtxSizeMode?: string; rtxScale?: number; rtxShort?: number; rtxLong?: number;
      rtxW?: number; rtxH?: number; rtxCropAnchor?: string; rtxQuality?: string;
    };
  };
  skinRetouch?: {
    enabled?: boolean; evenness?: number; smoothing?: number; redness?: number; shine?: number;
    blemishMode?: string; preserveMarks?: boolean; microtextureStrength?: number;
  };
  motionSmooth?: { enabled?: boolean; fixTiming?: boolean; motionBlur?: boolean; blurStrength?: number };
  grain?: { enabled?: boolean; amount?: number; size?: number; color?: number; lumBias?: number; noiseMode?: string; animated?: boolean };
  interpolate?: { enabled?: boolean; targetFps?: number; scale?: number; modelName?: string; batchSize?: number; useFp16?: boolean };
  resize?: {
    enabled?: boolean; mode?: string; upscaleMethod?: string; targetPx?: number;
    ratioW?: number; ratioH?: number; megapixels?: number; targetWidth?: number; targetHeight?: number; cropMode?: string;
  };
}

export function buildPostprocessGraph(opts: PostprocessGraphOpts, avail?: Avail) {
  const { inputFile, folder, stem, skipFirstFrames = 0, frameLoadCap = 0, saveSuffix = "_post", preview = false } = opts;
  const deblur = opts.deblur || {}, denoise = opts.denoise || {}, upscale = opts.upscale || {};
  const skinRetouch = opts.skinRetouch || {}, motionSmooth = opts.motionSmooth || {}, grain = opts.grain || {};
  const interpolate = opts.interpolate || {}, resize = opts.resize || {};
  const g: Graph = {};
  const usedSteps: string[] = [];

  g[PPX.load] = { class_type: "VHS_LoadVideo", inputs: {
    video: inputFile, force_rate: 0, custom_width: 0, custom_height: 0,
    frame_load_cap: frameLoadCap, skip_first_frames: skipFirstFrames, select_every_nth: 1,
  } };
  let images: any = [PPX.load, 0];
  let audio: any = [PPX.load, 2];
  let fps = FPS;

  // A. Deblur
  if (deblur.enabled && deblur.strength && deblur.strength !== "none") {
    if (!has(avail, "TJ_RTXDeblur")) throw new Error("RTX Deblur (TJ_RTXDeblur) is not installed.");
    g[PPX.deblur] = { class_type: "TJ_RTXDeblur", inputs: { images, strength: deblur.strength } };
    images = [PPX.deblur, 0];
    usedSteps.push("deblur");
  }

  // B. Denoise
  if (denoise.enabled && denoise.strength && denoise.strength !== "none") {
    if (!has(avail, "TJ_NODE_RTXDenoise")) throw new Error("RTX Denoise (TJ_NODE_RTXDenoise) is not installed.");
    g[PPX.denoise] = { class_type: "TJ_NODE_RTXDenoise", inputs: { images, strength: denoise.strength } };
    images = [PPX.denoise, 0];
    usedSteps.push("denoise");
  }

  // C. Upscale — TJ_NODE's own "RTX VSR (TJ)" (TJ_NODE_RTXVSR), deliberately NOT the third-party
  // RTXVideoSuperResolution buildUpscaleGraph/buildRtxNode use elsewhere: Deblur/Denoise already
  // depend on TJ_NODE here, so keeping VSR on the same pack avoids a second dependency.
  let upscaleUsedInfo: any = null;
  if (upscale.enabled && upscale.method && upscale.method !== "none") {
    if (upscale.method === "flashvsr") {
      if (!has(avail, "FlashVSRNodeAdv")) throw new Error("FlashVSRInitPipe/FlashVSRNodeAdv is not installed.");
      buildFlashVSR(g, PPX.fvsrPipe, PPX.fvsr, upscale.flashvsr || {}, images);
      images = [PPX.fvsr, 0];
      upscaleUsedInfo = flashvsrUsed(upscale.flashvsr || {});
    } else if (upscale.method === "recavsr") {
      images = buildReCaVSR(g, VSR_PP, upscale.recavsr || {}, images, fps, avail);
      upscaleUsedInfo = recavsrUsed(upscale.recavsr || {});
    } else if (upscale.method === "relayvsr") {
      images = buildRelayVSR(g, VSR_PP, upscale.relayvsr || {}, images, avail);
      upscaleUsedInfo = relayvsrUsed(upscale.relayvsr || {});
    } else if (upscale.method === "taomate") {
      // the source is resampled to 24 fps by the node, so the rest of the chain (and the saved file) runs at 24 fps
      images = buildTaoMate(g, "PPX:", { ...upscale.taomate!, fps }, { images, audio: upscale.taomate!.hasAudio === false ? null : audio }, avail);
      upscaleUsedInfo = taomateUsed(upscale.taomate!);
    } else if (upscale.method === "h3lat") {
      const r = addH3LastStep(g, upscale.h3State, avail, { images, audio, ...upscale.h3 });
      images = r.images;
      upscaleUsedInfo = { method: "h3lat", upscaler: upscale.h3State.hiresUpscaler === "tiled" ? "tiled" : "h3",
        width: upscale.h3.finalSize.width, height: upscale.h3.finalSize.height };
    } else if (upscale.method === "ltx") {
      // LTX 2.5 latent upscale + refine on the frames so far; the clip's audio goes through LTX's audio VAE.
      const r = buildLtxUpscaleGraph(upscale.ltxState, avail, { into: { g, images, audio }, fps, anchorImage: upscale.ltxAnchor || null });
      images = r.images; audio = r.audio;
      upscaleUsedInfo = { method: "ltx", steps: Math.max(1, Math.round(upscale.ltxState.ltxSteps ?? 4)),
        denoise: upscale.ltxState.ltxDenoise ?? 0.15 };
    } else if (upscale.method === "rtx") {
      if (!has(avail, "TJ_NODE_RTXVSR")) throw new Error("RTX VSR (TJ_NODE_RTXVSR) is not installed.");
      const t = computeRtxTarget({
        rtxSizeMode: upscale.rtxSizeMode as any, rtxScale: upscale.rtxScale, rtxShort: upscale.rtxShort,
        rtxLong: upscale.rtxLong, rtxW: upscale.rtxW, rtxH: upscale.rtxH, rtxCropAnchor: upscale.rtxCropAnchor as any,
      } as any, upscale.srcW || 1280, upscale.srcH || 720);
      if (t.crop) {
        g[PPX.rtxCrop] = { class_type: "ImageCrop", inputs: { image: images, width: t.crop.width, height: t.crop.height, x: t.crop.x, y: t.crop.y } };
        images = [PPX.rtxCrop, 0];
      }
      g[PPX.rtx] = { class_type: "TJ_NODE_RTXVSR", inputs: {
        images, resize_type: t.resizeType, scale: t.scale ?? 2.0,
        width: t.width ?? 1920, height: t.height ?? 1080, quality: upscale.rtxQuality || "ULTRA",
      } };
      images = [PPX.rtx, 0];
      upscaleUsedInfo = t.resizeType === "scale by multiplier"
        ? { method: "rtx", scale: t.scale, quality: upscale.rtxQuality || "ULTRA" }
        : { method: "rtx", width: t.width, height: t.height, quality: upscale.rtxQuality || "ULTRA" };
    } else {
      if (!upscale.modelName || upscale.modelName === "none") throw new Error("No upscale model selected.");
      g[PPX.upModel] = { class_type: "UpscaleModelLoader", inputs: { model_name: upscale.modelName } };
      g[PPX.upApply] = { class_type: "ImageUpscaleWithModel", inputs: { upscale_model: [PPX.upModel, 0], image: images } };
      images = [PPX.upApply, 0];
      upscaleUsedInfo = { method: "model", model: upscale.modelName };
    }
    // Two-pass upscale: FlashVSR / Model first, then RTX VSR (TJ) on its result. Only those two
    // methods offer it — RTX as the first pass would just be RTX twice. The second pass has its
    // own settings (upscale.pass2), independent of the standalone RTX ones. The first pass's
    // output size is not known here, so the short / long edge and crop-to-fit sizing is done by
    // the node itself from the frames it receives (needs a TJ_NODE with those resize_type values).
    if (upscale.twoPass && upscale.method !== "rtx") {
      if (!has(avail, "TJ_NODE_RTXVSR")) throw new Error("2-pass Upscale needs RTX VSR (TJ_NODE_RTXVSR), which is not installed.");
      const p2 = upscale.pass2 || {};
      const mode2 = p2.rtxSizeMode || "scale";
      const inputs2: any = { images, resize_type: "scale by multiplier", scale: 2.0, width: 1920, height: 1080,
                             quality: p2.rtxQuality || "ULTRA" };
      let info2: any;
      if (mode2 === "short" || mode2 === "long") {
        inputs2.resize_type = mode2 === "short" ? "short edge" : "long edge";
        inputs2.edge = Math.max(8, Math.round(mode2 === "short" ? (p2.rtxShort ?? 1080) : (p2.rtxLong ?? 1920)));
        info2 = { method: "rtx", [mode2]: inputs2.edge };
      } else if (mode2 === "wh") {
        inputs2.resize_type = "target dimensions (crop to fit)";
        inputs2.width = Math.max(8, Math.round(p2.rtxW ?? 1920));
        inputs2.height = Math.max(8, Math.round(p2.rtxH ?? 1080));
        inputs2.crop_anchor = p2.rtxCropAnchor || "center";
        info2 = { method: "rtx", width: inputs2.width, height: inputs2.height, crop: inputs2.crop_anchor };
      } else {
        inputs2.scale = Math.max(1, p2.rtxScale ?? 2.0);
        info2 = { method: "rtx", scale: inputs2.scale };
      }
      g[PPX.rtx2] = { class_type: "TJ_NODE_RTXVSR", inputs: inputs2 };
      images = [PPX.rtx2, 0];
      upscaleUsedInfo = { ...upscaleUsedInfo, secondPass: { ...info2, quality: inputs2.quality } };
    }
    usedSteps.push(upscale.twoPass && upscale.method !== "rtx" ? "upscale (2-pass)" : "upscale");
  }

  // D. Skin Retouch — right after Upscale (matches the reference tool's own layout).
  if (skinRetouch.enabled) {
    if (!has(avail, "TJ_SkinRetouch")) throw new Error("Skin Retouch (TJ_SkinRetouch) is not installed.");
    g[PPX.skinRetouch] = { class_type: "TJ_SkinRetouch", inputs: {
      images,
      evenness: skinRetouch.evenness ?? 0,
      smoothing: skinRetouch.smoothing ?? 0,
      redness: skinRetouch.redness ?? 0,
      shine: skinRetouch.shine ?? 0,
      blemish_mode: skinRetouch.blemishMode || "off",
      preserve_marks: skinRetouch.preserveMarks !== false,
      microtexture_strength: skinRetouch.microtextureStrength ?? 0,
    } };
    images = [PPX.skinRetouch, 0];
    usedSteps.push("skin retouch");
  }

  // Motion Smooth (accordion G) — TJ_MotionSmooth (TJ_NODE v2.39.0+): re-times frames whose timing is off with
  // RIFE 4.9 and adds motion blur only where things move. Frame count / fps / size do not change, so the
  // audio stays in sync. Placed before Grain (grain must not be blurred) and before Interpolate (which
  // changes the frame rate this node's timing check relies on). Needs rife49.pth (the node says so itself).
  if (motionSmooth.enabled) {
    if (!has(avail, "TJ_MotionSmooth")) throw new Error("Motion Smooth (TJ_MotionSmooth) is not installed — update ComfyUI-TJ_NODE to v2.39.0 or newer.");
    const fixT = motionSmooth.fixTiming !== false, blurOn = motionSmooth.motionBlur !== false;
    if (!fixT && !blurOn) throw new Error("Motion Smooth: turn on Fix timing and/or Motion blur.");
    g[PPX.motion] = { class_type: "TJ_MotionSmooth", inputs: {
      images, fix_timing: fixT, motion_blur: blurOn,
      blur_strength: Math.max(0, Math.min(3, Number(motionSmooth.blurStrength ?? 1.0))),
    } };
    images = [PPX.motion, 0];
    usedSteps.push("motion smooth");
  }

  // E. Add Grain — GLSLShader (ComfyUI core). images/floats/ints are COMFY_AUTOGROW_V3 groups;
  // the real required API keys, confirmed against a live /prompt validator error (two earlier
  // guesses both wrong), are dotted flat keys — "images.image0" / "floats.u_float0..3" /
  // "ints.u_int0" — NOT a nested {images:{image0:...}} object and NOT a bare "image0".
  if (grain.enabled && has(avail, "TJ_FilmGrain")) {
    // Film Grain (TJ) — TJ_NODE v2.40.0+: one node, one IMAGE output, no float RGBA copy of every frame.
    g[PPX.grain] = { class_type: "TJ_FilmGrain", inputs: {
      images,
      amount: grain.amount ?? 0.25,
      size: grain.size ?? 0.1,
      color: grain.color ?? 0,
      lum_bias: grain.lumBias ?? 0,
      noise_mode: grain.noiseMode === "grainy" ? "grainy" : "smooth",
      seed: 0,
      animated: grain.animated !== false,
    } };
    images = [PPX.grain, 0];
    usedSteps.push("grain");
  } else if (grain.enabled) {
    if (!has(avail, "GLSLShader")) throw new Error("GLSLShader is not installed (ComfyUI core is out of date).");
    g[PPX.grain] = { class_type: "GLSLShader", inputs: {
      fragment_shader: GRAIN_FRAGMENT_SHADER,
      size_mode: "from_input",
      "images.image0": images,
      "floats.u_float0": grain.amount ?? 0.25,
      "floats.u_float1": grain.size ?? 0.1,
      "floats.u_float2": grain.color ?? 0,
      "floats.u_float3": grain.lumBias ?? 0,
      "ints.u_int0": grain.noiseMode === "grainy" ? 1 : 0,
    } };
    // GLSLShader's IMAGE0 output is RGBA even for an RGB input — everything downstream
    // (RIFEInterpolation/TJ_VideoResize/the video save) expects [N,H,W,3] and throws otherwise.
    // SplitImageWithAlpha (ComfyUI core) strips it back to RGB; its MASK output is discarded.
    if (!has(avail, "SplitImageWithAlpha")) throw new Error("SplitImageWithAlpha is not installed (ComfyUI core is out of date).");
    g[PPX.grainDealpha] = { class_type: "SplitImageWithAlpha", inputs: { image: [PPX.grain, 0] } };
    images = [PPX.grainDealpha, 0];
    usedSteps.push("grain");
  }

  // F. Interpolate — RIFEInterpolation, same shape as buildInterpolateGraph.
  if (interpolate.enabled) {
    if (!has(avail, "RIFEInterpolation")) throw new Error("RIFE Frame Interpolation is not installed.");
    const dstFps = Math.max(fps, Number(interpolate.targetFps) || fps * 2);
    g[PPX.rife] = { class_type: "RIFEInterpolation", inputs: {
      images, source_fps: fps, target_fps: dstFps,
      scale: interpolate.scale ?? 1.0,
      model_name: interpolate.modelName || "flownet.pkl",
      batch_size: Math.max(1, Math.round(interpolate.batchSize ?? 8)),
      use_fp16: interpolate.useFp16 !== false,
    } };
    images = [PPX.rife, 0];
    fps = dstFps;
    usedSteps.push("interpolate");
  }

  // Resize (accordion H, always last) — TJ_VideoResize.
  if (resize.enabled) {
    if (!has(avail, "TJ_VideoResize")) throw new Error("Video Resize (TJ) is not installed.");
    g[PPX.resize] = { class_type: "TJ_VideoResize", inputs: {
      images,
      mode: resize.mode || "Long side",
      upscale_method: resize.upscaleMethod || "lanczos",
      target_px: Math.max(8, Math.round(resize.targetPx ?? 1920)),
      ratio_w: Math.max(1, Math.round(resize.ratioW ?? 16)),
      ratio_h: Math.max(1, Math.round(resize.ratioH ?? 9)),
      megapixels: Math.max(0.01, resize.megapixels ?? 1.0),
      target_width: Math.max(8, Math.round(resize.targetWidth ?? 1920)),
      target_height: Math.max(8, Math.round(resize.targetHeight ?? 1080)),
      crop_mode: resize.cropMode || "crop",
    } };
    images = [PPX.resize, 0];
    usedSteps.push("resize");
  }

  if (!usedSteps.length) throw new Error("Nothing to do — enable at least one Postprocess effect.");

  // preview:true routes save_output:false at TEMP_PREVIEW_SUBFOLDER (the caller is responsible
  // for passing that as `folder` on a preview run) — never touches the real output/ gallery.
  saveVideoNode(g, { video: PPX.video, save: PPX.save }, images, audio, fps, `${folder}/${stem}${saveSuffix}`, avail, preview);
  return { graph: g, saveNode: PPX.save, usedSteps, upscaleUsedInfo };
}

// ── Image Generator (generationMode "imagegen", state.imageGenMode "t2i" | "ref2i") ───────
//
// Not a separate image model — the same H3 video pipeline (MiniMaxH3ImageToVideo /
// MiniMaxH3ReferenceToVideo) run at a short fixed length (8 frames) and read back as a
// single still. Node parity: graph_builder_minimax.js buildImageGenGraph. A cheap first
// pass at the "preview" resolution, then — only for a real (non-preview) run — a second
// pass through MinimaxH3LatentUpscaler3D up to the "final" resolution. A user-facing Turbo
// switch (off by default) optionally patches in one LoRA — separate slots for T2I/Ref2I
// (imgTurboLoraT2i/imgTurboLoraRef2i), same reasoning as the main pipeline's own
// turboLora/turboLoraReference split, since a turbo LoRA is trained against one base model.
// With Turbo on, the second pass keeps the reference workflow's own fixed 3-step sigma
// schedule; with Turbo off, both passes run a plain schedule at the user's own step count.
const IMG = {
  unet: "IMG:unet", sage: "IMG:sage", memSage: "IMG:mem_sage",
  lora: (i: number) => `IMG:lora_${i}`,
  turboLora: "IMG:turbo_lora",
  clip: "IMG:clip", vaeV: "IMG:vae_video",
  ref: (i: number) => `IMG:ref_image_${i}`,
  cond: "IMG:cond", fizLatent: "IMG:fizgig_latent",
  noise: "IMG:noise", sampSel1: "IMG:sampler_sel1", sched: "IMG:scheduler",
  guider1: "IMG:guider1", sampler1: "IMG:sampler1",
  sepAV: "IMG:sep_av", latentUp: "IMG:latent_up", concatAV: "IMG:concat_av",
  sampSel2: "IMG:sampler_sel2", guider2: "IMG:guider2", sigmas2: "IMG:sigmas2", sampler2: "IMG:sampler2",
  decode: "IMG:decode", frame: "IMG:frame", save: "IMG:save",
};

// The reference workflow's own fixed second-pass schedules, by step count — user-selectable
// (3/4/5), not derived: each is its own hand-tuned sigma curve, not a subdivision of the others.
export const IMG_PASS2_SIGMAS_BY_STEPS: Record<number, string> = {
  3: "0.9035, 0.6316, 0.3158, 0.0000",
  4: "0.9035, 0.8000, 0.6316, 0.3158, 0.0000",
  5: "0.9231, 0.8780, 0.8000, 0.6316, 0.3158, 0.0000",
};
// Frame count for the short clip a still is read back from — fixed, not user-facing (the
// reference workflow's own PrimitiveInt value); ImageFromBatch's batch_index below always
// matches it, so this is the one place both must agree if it's ever changed.
const IMG_LENGTH = 8;

function buildImageLoraChain(g: Graph, state: MinimaxState, modelLink: any, max = 3) {
  const loras: LoraEntry[] = Array.isArray(state.imgLoras) ? state.imgLoras : [];
  let link = modelLink;
  loras.slice(0, max).forEach((l, i) => {
    if (!l || l.enabled === false || !l.name || l.name === "none") return;
    g[IMG.lora(i)] = { class_type: "LoraLoaderModelOnly", inputs: {
      lora_name: l.name, strength_model: l.strength ?? 1.0, model: link,
    } };
    link = [IMG.lora(i), 0];
  });
  return link;
}

export interface ImageGenOpts {
  subMode: "t2i" | "ref2i";
  final: boolean; // false = preview pass only; true = full run (adds latent-upscale 2nd pass, saves for real)
  refImages?: string[]; // ref2i only — up to 9 filenames already in ComfyUI's input/
  refImageSize?: string; // "match" | "max"
  prompt: string;
  seed: number;
  previewRes: { width: number; height: number };
  finalRes: { width: number; height: number };
  filenamePrefix: string;
  steps?: number; // first-pass step count only; default 20 (a plain, non-turbo render needs 20+ steps — turbo LoRAs are trained for far fewer)
  secondPassSteps?: number; // 3 | 4 | 5 (default 3) — which fixed sigma schedule (IMG_PASS2_SIGMAS_BY_STEPS) the latent-upscale second pass uses; independent of steps and Turbo
  turboOn?: boolean;
  turboLora?: string;
  turboLoraStrength?: number;
  savePreview?: boolean; // false (default) = a !final run's still goes to PreviewImage instead of SaveImage
  // "basic" (default) = the 8-frame clip latent read back as a still, preview pass then latent
  // upscale + 2nd pass; "fizgig" = ComfyUI-Fizgig-H3-Still's true one-frame latent and its own
  // decode, one single pass at the resolution being rendered (preview res for a preview, final
  // res for a real run — no 2nd pass).
  latentMode?: "basic" | "fizgig";
}

export function buildImageGenGraph(state: MinimaxState, avail: Avail | undefined, opts: ImageGenOpts) {
  const { subMode, final, refImages, refImageSize, prompt, seed, previewRes, finalRes, filenamePrefix,
    steps, secondPassSteps, turboOn, turboLora, turboLoraStrength, savePreview } = opts;
  const fizgig = opts.latentMode === "fizgig";
  if (fizgig && !(has(avail, "FizgigH3StillLatent") && has(avail, "FizgigH3StillDecode")))
    throw new Error("Use Fizgig Latent needs ComfyUI-Fizgig-H3-Still (github.com/shootthesound/ComfyUI-Fizgig-H3-Still) — install it and restart ComfyUI, or switch to Use Basic Latent.");
  const renderRes = fizgig && final ? finalRes : previewRes;
  const refList = (refImages || []).filter(Boolean).slice(0, 9);
  if (subMode === "ref2i" && !refList.length) throw new Error("Reference to Image needs at least one reference image.");
  const g: Graph = {};

  const unetName = subMode === "ref2i" ? state.unetReference : state.unetFirstLast;
  if (!unetName || unetName === "none") throw new Error(
    `${subMode === "ref2i" ? "Reference" : "First/Last"} UNET is not set — check ⚙ Settings → Models.`);
  g[IMG.unet] = { class_type: "UNETLoader", inputs: { unet_name: unetName, weight_dtype: "default" } };
  let model: any = [IMG.unet, 0];

  if (has(avail, "PathchSageAttentionKJ")) {
    g[IMG.sage] = { class_type: "PathchSageAttentionKJ", inputs: { sage_attention: "auto", allow_compile: true, model } };
    model = [IMG.sage, 0];
  }
  if (has(avail, "MiniMaxH3MemoryEfficientSageAttentionPatch")) {
    g[IMG.memSage] = { class_type: "MiniMaxH3MemoryEfficientSageAttentionPatch", inputs: { model } };
    model = [IMG.memSage, 0];
  }
  model = buildImageLoraChain(g, state, model);

  // Turbo LoRA — user-selectable, off by default (goes after the user LoRA chain so it
  // sits closest to the sampler, same ordering the main pipeline's own turbo LoRA uses).
  if (turboOn && turboLora && turboLora !== "none") {
    g[IMG.turboLora] = { class_type: "LoraLoaderModelOnly", inputs: {
      model, lora_name: turboLora, strength_model: turboLoraStrength ?? 1.0,
    } };
    model = [IMG.turboLora, 0];
  }

  g[IMG.clip] = { class_type: "CLIPLoader", inputs: { clip_name: state.clipName, type: "minimax", device: "default" } };
  g[IMG.vaeV] = { class_type: "VAELoader", inputs: { vae_name: state.vaeVideo } };

  const condInputs: Record<string, any> = {
    clip: [IMG.clip, 0], vae: [IMG.vaeV, 0],
    prompt, width: renderRes.width, height: renderRes.height, length: IMG_LENGTH,
  };
  if (subMode === "ref2i") {
    condInputs.ref_image_size = refImageSize || "max";
    refList.forEach((name, i) => {
      g[IMG.ref(i)] = { class_type: "LoadImage", inputs: { image: name } };
      condInputs[`ref_images.ref_image_${i}`] = [IMG.ref(i), 0];
    });
    g[IMG.cond] = { class_type: "MiniMaxH3ReferenceToVideo", inputs: condInputs };
  } else {
    g[IMG.cond] = { class_type: "MiniMaxH3ImageToVideo", inputs: condInputs };
  }

  // The conditioning node's own LATENT output stays unconnected in Fizgig mode — only its
  // conditioning is used; the one-frame latent comes from the Fizgig node at the same size.
  let startLatent: any = [IMG.cond, 1];
  if (fizgig) {
    g[IMG.fizLatent] = { class_type: "FizgigH3StillLatent", inputs: {
      width: renderRes.width, height: renderRes.height, batch_size: 1,
    } };
    startLatent = [IMG.fizLatent, 0];
  }

  const stepCount = Math.max(1, Math.round(steps ?? 20));
  g[IMG.noise] = { class_type: "RandomNoise", inputs: { noise_seed: seed ?? 0 } };
  g[IMG.sampSel1] = { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } };
  g[IMG.sched] = { class_type: "BasicScheduler", inputs: { scheduler: "simple", steps: stepCount, denoise: 1, model } };
  g[IMG.guider1] = { class_type: "BasicGuider", inputs: { model, conditioning: [IMG.cond, 0] } };
  g[IMG.sampler1] = { class_type: "SamplerCustomAdvanced", inputs: {
    noise: [IMG.noise, 0], guider: [IMG.guider1, 0], sampler: [IMG.sampSel1, 0],
    sigmas: [IMG.sched, 0], latent_image: startLatent,
  } };

  let decodeSamples: any;
  if (fizgig || !final) {
    // Preview: decode the cheap first pass directly, at the preview resolution.
    decodeSamples = [IMG.sampler1, 0];
  } else {
    // Real run: latent-upscale the first pass's video component up to the final
    // resolution, re-attach its (unused) audio component, and run the fixed 3-step
    // second pass — exactly the reference workflow's own two-pass shape.
    if (!has(avail, "MinimaxH3LatentUpscaler3D")) throw new Error("MinimaxH3LatentUpscaler3D is not installed.");
    g[IMG.sepAV] = { class_type: "LTXVSeparateAVLatent", inputs: { av_latent: [IMG.sampler1, 1] } };
    g[IMG.latentUp] = { class_type: "MinimaxH3LatentUpscaler3D", inputs: {
      model_name: "minimax_h3_latent_upscaler_3d_bf16.safetensors",
      mode: "target dimensions", "mode.width": finalRes.width, "mode.height": finalRes.height,
      align: 32, enable_temporal_chunking: true, force_unload: true, device: "cuda", precision: "fp16",
      latent: [IMG.sepAV, 0],
    } };
    g[IMG.concatAV] = { class_type: "LTXVConcatAVLatent", inputs: {
      video_latent: [IMG.latentUp, 0], audio_latent: [IMG.sepAV, 1],
    } };
    g[IMG.sampSel2] = { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } };
    g[IMG.guider2] = { class_type: "BasicGuider", inputs: { model, conditioning: [IMG.cond, 0] } };
    // One of the reference workflow's own fixed sigma schedules — the second pass refines an
    // already-upscaled latent, not a from-scratch sample, so it doesn't need (and Turbo on/off
    // doesn't change) the first pass's own step count.
    const pass2Sigmas = IMG_PASS2_SIGMAS_BY_STEPS[secondPassSteps ?? 3] || IMG_PASS2_SIGMAS_BY_STEPS[3];
    g[IMG.sigmas2] = { class_type: "ManualSigmas", inputs: { sigmas: pass2Sigmas } };
    g[IMG.sampler2] = { class_type: "SamplerCustomAdvanced", inputs: {
      noise: [IMG.noise, 0], guider: [IMG.guider2, 0], sampler: [IMG.sampSel2, 0],
      sigmas: [IMG.sigmas2, 0], latent_image: [IMG.concatAV, 0],
    } };
    decodeSamples = [IMG.sampler2, 0];
  }

  // A Fizgig still is already one frame — nothing to pick out of a clip.
  let stillImage: any;
  if (fizgig) {
    g[IMG.decode] = { class_type: "FizgigH3StillDecode", inputs: { samples: decodeSamples, vae: [IMG.vaeV, 0] } };
    stillImage = [IMG.decode, 0];
  } else {
    g[IMG.decode] = { class_type: "VAEDecode", inputs: { samples: decodeSamples, vae: [IMG.vaeV, 0] } };
    g[IMG.frame] = { class_type: "ImageFromBatch", inputs: { batch_index: IMG_LENGTH, length: 1, image: [IMG.decode, 0] } };
    stillImage = [IMG.frame, 0];
  }
  // A preview the user hasn't opted to keep goes to PreviewImage (ComfyUI's own temp/
  // folder) instead of SaveImage, so it never lands in the output folder the H3 image
  // gallery scans — nothing to clean up afterward. A real (final) run always saves.
  g[IMG.save] = (final || savePreview)
    ? { class_type: "SaveImage", inputs: { filename_prefix: filenamePrefix, images: stillImage } }
    : { class_type: "PreviewImage", inputs: { images: stillImage } };

  return { graph: g, saveNode: IMG.save };
}

// ── Character Sheet (imageGenMode "charsheet") ─────────────────────────────────────────
//
// Two separate graphs, deliberately: the H3 render (124-frame ref2va turnaround) is the
// expensive part and only needs to run once; picking different frames for the sheet's 8
// cells afterward (pick a shot, scrub the raw video, replace, repeat) re-runs only the
// cheap grid-assembly graph against the ALREADY-SAVED video, not the whole render again.
// Node parity: graph_builder_minimax.js buildCharacterSheetVideoGraph/GridGraph.
const CS = {
  unet: "CS:unet", sage: "CS:sage", memSage: "CS:mem_sage",
  lora: (i: number) => `CS:lora_${i}`,
  shift: "CS:shift",
  clip: "CS:clip", vaeV: "CS:vae_video",
  ref: (i: number) => `CS:ref_image_${i}`,
  cond: "CS:cond",
  noise: "CS:noise", sampSel: "CS:sampler_sel", sched: "CS:scheduler",
  guider: "CS:guider", sampler: "CS:sampler",
  sepAV: "CS:sep_av", latentUp: "CS:latent_up", concatAV: "CS:concat_av",
  sampSel2: "CS:sampler_sel2", guider2: "CS:guider2", sigmas2: "CS:sigmas2", sampler2: "CS:sampler2",
  decode: "CS:decode", deblur: "CS:deblur", rtxCrop: "CS:rtx_crop", rtx: "CS:rtx", rtxDown: "CS:rtx_downsize",
  video: "CS:video", save: "CS:save",
};

export interface CharacterSheetVideoOpts {
  refImages: string[]; // 1-9 filenames already in ComfyUI's input/
  refImageSize?: string; // "match" | "max"
  prompt: string;
  deblur?: string; // "none" | "LOW" | "MEDIUM" | "HIGH" | "ULTRA"
  rtx?: { rtxScale?: number; rtxQuality?: string } | null; // fixed scale=2.0/ULTRA per the reference workflow
  rtxSupersample?: boolean; // after RTX VSR, resize back down to width/height instead of leaving it upscaled
  useLatentUpscale?: boolean; // cheap first pass at firstPassRes, then latent-upscale to width/height
  firstPassRes?: { width: number; height: number } | null;
  secondPassSteps?: number; // 3 | 4 | 5 (default 3) — only read when useLatentUpscale is true; which of IMG_PASS2_SIGMAS_BY_STEPS the second pass uses
  width: number;
  height: number;
  seed: number;
  filenamePrefix: string;
}

/**
 * The H3 render only — ref2va at CHARSHEET_FRAMES length, sigma-shifted, up to 3 user
 * LoRAs, optional Deblur/RTX VSR on the decoded frames, saved as a plain video (no audio —
 * a character sheet has no dialogue to preserve).
 */
export function buildCharacterSheetVideoGraph(state: MinimaxState, avail: Avail | undefined, opts: CharacterSheetVideoOpts) {
  const { refImages, refImageSize, prompt, deblur = "none", rtx = null, rtxSupersample = false,
    useLatentUpscale = false, firstPassRes, secondPassSteps, width, height, seed, filenamePrefix } = opts;
  const refList = (refImages || []).filter(Boolean).slice(0, 9);
  if (!refList.length) throw new Error("Character Sheet needs at least one reference image.");
  if (!state.unetReference || state.unetReference === "none")
    throw new Error("Reference UNET is not set — check ⚙ Settings → Models.");
  const g: Graph = {};

  g[CS.unet] = { class_type: "UNETLoader", inputs: { unet_name: state.unetReference, weight_dtype: "default" } };
  let model: any = [CS.unet, 0];
  if (has(avail, "PathchSageAttentionKJ")) {
    g[CS.sage] = { class_type: "PathchSageAttentionKJ", inputs: { sage_attention: "auto", allow_compile: false, model } };
    model = [CS.sage, 0];
  }
  if (has(avail, "MiniMaxH3MemoryEfficientSageAttentionPatch")) {
    g[CS.memSage] = { class_type: "MiniMaxH3MemoryEfficientSageAttentionPatch", inputs: { model } };
    model = [CS.memSage, 0];
  }
  model = buildImageLoraChain(g, state, model);
  g[CS.shift] = { class_type: "MiniMaxH3SigmaShift", inputs: { model, shift_video: 12, shift_audio: 3 } };
  model = [CS.shift, 0];

  g[CS.clip] = { class_type: "CLIPLoader", inputs: { clip_name: state.clipName, type: "minimax", device: "default" } };
  g[CS.vaeV] = { class_type: "VAELoader", inputs: { vae_name: state.vaeVideo } };

  const passRes = useLatentUpscale && firstPassRes ? firstPassRes : { width, height };
  const condInputs: Record<string, any> = {
    clip: [CS.clip, 0], vae: [CS.vaeV, 0],
    prompt, width: passRes.width, height: passRes.height, length: CHARSHEET_FRAMES, ref_image_size: refImageSize || "max",
  };
  refList.forEach((name, i) => {
    g[CS.ref(i)] = { class_type: "LoadImage", inputs: { image: name } };
    condInputs[`ref_images.ref_image_${i}`] = [CS.ref(i), 0];
  });
  g[CS.cond] = { class_type: "MiniMaxH3ReferenceToVideo", inputs: condInputs };

  g[CS.noise] = { class_type: "RandomNoise", inputs: { noise_seed: seed ?? 0 } };
  g[CS.sampSel] = { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } };
  g[CS.sched] = { class_type: "BasicScheduler", inputs: { scheduler: "simple", steps: 8, denoise: 1, model } };
  g[CS.guider] = { class_type: "BasicGuider", inputs: { model, conditioning: [CS.cond, 0] } };
  g[CS.sampler] = { class_type: "SamplerCustomAdvanced", inputs: {
    noise: [CS.noise, 0], guider: [CS.guider, 0], sampler: [CS.sampSel, 0],
    sigmas: [CS.sched, 0], latent_image: [CS.cond, 1],
  } };

  let decodeSamples: any = [CS.sampler, 0];
  if (useLatentUpscale) {
    if (!has(avail, "MinimaxH3LatentUpscaler3D")) throw new Error("MinimaxH3LatentUpscaler3D is not installed.");
    g[CS.sepAV] = { class_type: "LTXVSeparateAVLatent", inputs: { av_latent: [CS.sampler, 1] } };
    g[CS.latentUp] = { class_type: "MinimaxH3LatentUpscaler3D", inputs: {
      model_name: "minimax_h3_latent_upscaler_3d_bf16.safetensors",
      mode: "target dimensions", "mode.width": width, "mode.height": height,
      align: 32, enable_temporal_chunking: true, force_unload: true, device: "cuda", precision: "fp16",
      latent: [CS.sepAV, 0],
    } };
    g[CS.concatAV] = { class_type: "LTXVConcatAVLatent", inputs: { video_latent: [CS.latentUp, 0], audio_latent: [CS.sepAV, 1] } };
    g[CS.sampSel2] = { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } };
    g[CS.guider2] = { class_type: "BasicGuider", inputs: { model, conditioning: [CS.cond, 0] } };
    g[CS.sigmas2] = { class_type: "ManualSigmas", inputs: {
      sigmas: IMG_PASS2_SIGMAS_BY_STEPS[secondPassSteps ?? 3] || IMG_PASS2_SIGMAS_BY_STEPS[3],
    } };
    g[CS.sampler2] = { class_type: "SamplerCustomAdvanced", inputs: {
      noise: [CS.noise, 0], guider: [CS.guider2, 0], sampler: [CS.sampSel2, 0],
      sigmas: [CS.sigmas2, 0], latent_image: [CS.concatAV, 0],
    } };
    decodeSamples = [CS.sampler2, 0];
  }
  g[CS.decode] = { class_type: "VAEDecode", inputs: { samples: decodeSamples, vae: [CS.vaeV, 0] } };
  let images: any = [CS.decode, 0];

  if (deblur && deblur !== "none") {
    if (!has(avail, "TJ_RTXDeblur")) throw new Error("RTX Deblur (TJ_RTXDeblur) is not installed.");
    g[CS.deblur] = { class_type: "TJ_RTXDeblur", inputs: { images, strength: deblur } };
    images = [CS.deblur, 0];
  }
  if (rtx) {
    if (!has(avail, "RTXVideoSuperResolution")) throw new Error("RTXVideoSuperResolution is not installed.");
    const rtxState = { rtxSizeMode: "scale", rtxScale: rtx.rtxScale ?? 2.0, rtxQuality: rtx.rtxQuality || "ULTRA", rtxShort: 0, rtxLong: 0, rtxW: 0, rtxH: 0, rtxCropAnchor: "center" };
    const r = buildRtxNode(g, { crop: CS.rtxCrop, rtx: CS.rtx }, images, rtxState, width, height);
    images = r.images;
    if (rtxSupersample) {
      g[CS.rtxDown] = { class_type: "ImageScale", inputs: { image: images, upscale_method: "lanczos", width, height, crop: "center" } };
      images = [CS.rtxDown, 0];
    }
  }

  // No audio track — a character sheet has no dialogue to carry, and VHS_VideoCombine's
  // audio input is optional.
  if (has(avail, "VHS_VideoCombine")) {
    g[CS.save] = { class_type: "VHS_VideoCombine", inputs: {
      images, frame_rate: FPS, loop_count: 0, filename_prefix: filenamePrefix,
      format: "video/nvenc_h264-mp4", pingpong: false, save_output: true,
    } };
  } else {
    g[CS.video] = { class_type: "CreateVideo", inputs: { images, fps: FPS } };
    g[CS.save] = { class_type: "SaveVideo", inputs: { video: [CS.video, 0], filename_prefix: filenamePrefix, format: "auto", codec: "auto" } };
  }
  return { graph: g, saveNode: CS.save };
}

const CSG = {
  load: "CSG:load", ref: "CSG:ref", refResize: "CSG:ref_resize",
  frame: (i: number) => `CSG:frame_${i}`,
  frameSave: (i: number) => `CSG:frame_save_${i}`,
  batch: "CSG:batch", grid: "CSG:grid", scaleMax: "CSG:scale_max", save: "CSG:save",
};

export interface CharacterSheetGridOpts {
  videoFile: string; // the raw sheet video, already in ComfyUI's input/
  refImage: string; // the reference photo, already in ComfyUI's input/ (cell 0)
  frameIndices?: number[]; // up to 8 frame numbers (0-based) into the video
  cellWidth: number;
  cellHeight: number;
  maxDimension?: number; // final ImageScaleToMaxDimension cap (default 2048)
  saveEachFrames?: boolean;
  framesFilenamePrefix: string;
  filenamePrefix: string;
}

/**
 * Assemble (or re-assemble) the sheet image from an already-rendered Character Sheet
 * video — the reference photo as cell 0, then one frame per index in `frameIndices` (8 by
 * default) as cells 1-N, in a 3-column grid. Cheap and fast: no H3 model touched.
 */
export function buildCharacterSheetGridGraph(opts: CharacterSheetGridOpts, avail: Avail | undefined) {
  const { videoFile, refImage, frameIndices, cellWidth, cellHeight, maxDimension = 2048,
    saveEachFrames = false, framesFilenamePrefix, filenamePrefix } = opts;
  const indices = (frameIndices && frameIndices.length ? frameIndices : CHARSHEET_DEFAULT_FRAME_INDICES).slice(0, 8);
  for (const n of ["BatchImagesNode", "ImageGrid", "ImageScaleToMaxDimension"]) {
    if (!has(avail, n)) throw new Error(`${n} is not installed.`);
  }
  const g: Graph = {};

  g[CSG.load] = { class_type: "VHS_LoadVideo", inputs: {
    video: videoFile, force_rate: 0, custom_width: 0, custom_height: 0,
    frame_load_cap: 0, skip_first_frames: 0, select_every_nth: 1,
  } };
  g[CSG.ref] = { class_type: "LoadImage", inputs: { image: refImage } };
  g[CSG.refResize] = { class_type: "ImageScale", inputs: {
    image: [CSG.ref, 0], upscale_method: "lanczos", width: cellWidth, height: cellHeight, crop: "center",
  } };

  const batchInputs: Record<string, any> = { "images.image0": [CSG.refResize, 0] };
  indices.forEach((idx, i) => {
    g[CSG.frame(i)] = { class_type: "ImageFromBatch", inputs: { batch_index: idx, length: 1, image: [CSG.load, 0] } };
    batchInputs[`images.image${i + 1}`] = [CSG.frame(i), 0];
    if (saveEachFrames) {
      g[CSG.frameSave(i)] = { class_type: "SaveImage", inputs: {
        filename_prefix: `${framesFilenamePrefix}_shot${i + 1}`, images: [CSG.frame(i), 0],
      } };
    }
  });
  g[CSG.batch] = { class_type: "BatchImagesNode", inputs: batchInputs };
  g[CSG.grid] = { class_type: "ImageGrid", inputs: {
    columns: 3, cell_width: cellWidth, cell_height: cellHeight, padding: 8, images: [CSG.batch, 0],
  } };
  g[CSG.scaleMax] = { class_type: "ImageScaleToMaxDimension", inputs: {
    upscale_method: "area", largest_size: maxDimension, image: [CSG.grid, 0],
  } };
  g[CSG.save] = { class_type: "SaveImage", inputs: { filename_prefix: filenamePrefix, images: [CSG.scaleMax, 0] } };
  return { graph: g, saveNode: CSG.save };
}

// ── Official MiniMax H3 Image nodes — Text to Image / Reference to Image ────────────
//
// UNETLoader → (LoRAs) → KSampler, CLIPLoader(minimax) + VAELoader →
// MiniMaxH3ImageConditioning (+ ConditioningZeroOut as the negative) → VAEDecode → Save.
// Character Sheet does NOT use this: it keeps buildImageGenGraph's video-pipeline route.
const IMGO = {
  unet: "IMGO:unet", clip: "IMGO:clip", vae: "IMGO:vae", cond: "IMGO:cond", neg: "IMGO:neg",
  sampler: "IMGO:sampler", decode: "IMGO:decode", save: "IMGO:save",
  ref: (i: number) => `IMGO:ref_${i}`, refMp: (i: number) => `IMGO:refmp_${i}`, refSnap: (i: number) => `IMGO:refsnap_${i}`,
};

export interface OfficialImageOpts {
  subMode: "t2i" | "ref2i";
  final: boolean;
  refImages?: string[] | null;
  refImageMps?: number[];   // per reference image: megapixels to scale it to, 0 = send as uploaded
  prompt: string;
  seed: number;
  previewRes: { width: number; height: number };
  finalRes: { width: number; height: number };
  filenamePrefix: string;
  steps?: number;
  savePreview?: boolean;
  sampler?: string; scheduler?: string; cfg?: number;
  shiftOn?: boolean; shift?: number;
  promptWeight?: boolean;   // T2I only: pure-black 1024x1024 as reference image 0
  warnNoRef?: boolean;      // R2I: false = run without a reference instead of throwing
}

export function buildOfficialImageGraph(state: MinimaxState, avail: Avail | undefined, opts: OfficialImageOpts) {
  const { subMode, final, refImages, refImageMps, prompt, seed, previewRes, finalRes, filenamePrefix, steps, savePreview, sampler, scheduler, cfg, shiftOn, shift, promptWeight, warnNoRef } = opts;
  for (const n of ["MiniMaxH3ImageConditioning", "ConditioningZeroOut"])
    if (!has(avail, n)) throw new Error(`${n} is not available — update ComfyUI to a version with the official MiniMax H3 Image nodes, then restart.`);
  const refList = (refImages || []).filter(Boolean).slice(0, 9);
  if (subMode === "ref2i" && !refList.length && warnNoRef !== false) throw new Error("Reference to Image needs at least one reference image.");
  if (refList.length && !has(avail, "ResizeImageMaskNode")) throw new Error("ResizeImageMaskNode is not available — update ComfyUI.");
  const pick = (own: string | undefined, fallback: string | undefined) => (own && own !== "none") ? own : fallback;
  const unetName = subMode === "ref2i" ? state.imgUnetRef2i : state.imgUnetT2i;
  const clipName = pick(state.imgClip, state.clipName), vaeName = state.imgVae;
  if (!unetName || unetName === "none") throw new Error("모델을 선택하세요: Image MODEL (⚙ Settings → H3 Model → Image Generator models)");
  if (!clipName || clipName === "none") throw new Error("Image CLIP is not set — check ⚙ Settings → H3 Model.");
  if (!vaeName || vaeName === "none") throw new Error("모델을 선택하세요: Image VAE (⚙ Settings → H3 Model → Image Generator models)");
  const res = final ? finalRes : previewRes;
  const g: Graph = {};
  g[IMGO.unet] = { class_type: "UNETLoader", inputs: { unet_name: unetName, weight_dtype: "default" } };
  let model: any = buildImageLoraChain(g, state, [IMGO.unet, 0], 4);   // the LoRA panel allows 4; Character Sheet's chain stays at 3
  if (shiftOn) {
    const sh = Math.max(0.01, Number(shift ?? 3));
    if (has(avail, "MiniMaxH3SigmaShift")) g["IMGO:shift"] = { class_type: "MiniMaxH3SigmaShift", inputs: { model, shift_video: sh, shift_audio: 3 } };
    else g["IMGO:shift"] = { class_type: "ModelSamplingAuraFlow", inputs: { model, shift: sh } };
    model = ["IMGO:shift", 0];
  }
  g[IMGO.clip] = { class_type: "CLIPLoader", inputs: { clip_name: clipName, type: "minimax", device: "default" } };
  g[IMGO.vae] = { class_type: "VAELoader", inputs: { vae_name: vaeName } };

  const condInputs: Record<string, any> = { clip: [IMGO.clip, 0], vae: [IMGO.vae, 0], prompt, width: res.width, height: res.height };
  refList.forEach((name, i) => {
    g[IMGO.ref(i)] = { class_type: "LoadImage", inputs: { image: name } };
    let link: any = [IMGO.ref(i), 0];
    const mp = Number(refImageMps?.[i] ?? 1.0);
    if (mp > 0) {   // 0 = send as uploaded
      g[IMGO.refMp(i)] = { class_type: "ResizeImageMaskNode", inputs: {
        input: link, resize_type: "scale total pixels", "resize_type.megapixels": mp, scale_method: "area" } };
      link = [IMGO.refMp(i), 0];
    }
    g[IMGO.refSnap(i)] = { class_type: "ResizeImageMaskNode", inputs: {
      input: link, resize_type: "scale to multiple", "resize_type.multiple": 32, scale_method: "area" } };
    condInputs[`images.image_${i}`] = [IMGO.refSnap(i), 0];
  });
  if (subMode === "t2i" && promptWeight !== false) {
    g["IMGO:black"] = { class_type: "EmptyImage", inputs: { width: 1024, height: 1024, batch_size: 1, color: 0 } };
    condInputs["images.image_0"] = ["IMGO:black", 0];
  }
  g[IMGO.cond] = { class_type: "MiniMaxH3ImageConditioning", inputs: condInputs };
  g[IMGO.neg] = { class_type: "ConditioningZeroOut", inputs: { conditioning: [IMGO.cond, 0] } };
  g[IMGO.sampler] = { class_type: "KSampler", inputs: {
    model, positive: [IMGO.cond, 0], negative: [IMGO.neg, 0], latent_image: [IMGO.cond, 1],
    seed: seed ?? 0, steps: Math.max(1, Math.round(steps ?? 6)), cfg: cfg ?? 1, sampler_name: sampler || "euler", scheduler: scheduler || "simple", denoise: 1 } };
  g[IMGO.decode] = { class_type: "VAEDecode", inputs: { samples: [IMGO.sampler, 0], vae: [IMGO.vae, 0] } };
  g[IMGO.save] = (final || savePreview)
    ? { class_type: "SaveImage", inputs: { filename_prefix: filenamePrefix, images: [IMGO.decode, 0] } }
    : { class_type: "PreviewImage", inputs: { images: [IMGO.decode, 0] } };
  return { graph: g, saveNode: IMGO.save, sampler: IMGO.sampler };
}

// ── H3 image gallery post-process (Deblur + RTX VSR only) ─────────────────────────────
//
// The dedicated H3 image gallery keeps only Deblur/RTX VSR from the video gallery's wider
// post-process set (no Interpolate/Resize/Stitch — video-only concepts). Same shape as
// buildUpscaleGraph but LoadImage/SaveImage instead of VHS_LoadVideo/VHS_VideoCombine — a
// still has no audio/fps/chunking to carry through. Node parity: buildImageUpscaleGraph.
const IMGPP = { load: "IMGPP:load", deblur: "IMGPP:deblur", rtxCrop: "IMGPP:rtx_crop", rtx: "IMGPP:rtx", save: "IMGPP:save" };

export interface ImageUpscaleOpts {
  inputFile: string; // filename already in ComfyUI's input folder
  deblur?: string; // "none" | "LOW" | "MEDIUM" | "HIGH" | "ULTRA"
  rtx?: { rtxScale?: number; rtxQuality?: string; srcW?: number; srcH?: number } | null;
  folder: string;
  stem: string;
  saveSuffix?: string;
}

export function buildImageUpscaleGraph(opts: ImageUpscaleOpts, avail: Avail | undefined) {
  const { inputFile, deblur = "none", rtx = null, folder, stem, saveSuffix = "_post" } = opts;
  const g: Graph = {};
  g[IMGPP.load] = { class_type: "LoadImage", inputs: { image: inputFile } };
  let image: any = [IMGPP.load, 0];
  let used = false;

  if (deblur && deblur !== "none") {
    if (!has(avail, "TJ_RTXDeblur")) throw new Error("RTX Deblur (TJ_RTXDeblur) is not installed.");
    g[IMGPP.deblur] = { class_type: "TJ_RTXDeblur", inputs: { images: image, strength: deblur } };
    image = [IMGPP.deblur, 0];
    used = true;
  }
  if (rtx) {
    if (!has(avail, "RTXVideoSuperResolution")) throw new Error("RTXVideoSuperResolution is not installed.");
    const rtxState = { rtxSizeMode: "scale", rtxScale: rtx.rtxScale ?? 2.0, rtxQuality: rtx.rtxQuality || "ULTRA", rtxShort: 0, rtxLong: 0, rtxW: 0, rtxH: 0, rtxCropAnchor: "center" };
    const r = buildRtxNode(g, { crop: IMGPP.rtxCrop, rtx: IMGPP.rtx }, image, rtxState, rtx.srcW || 1024, rtx.srcH || 1024);
    image = r.images;
    used = true;
  }
  if (!used) throw new Error("Nothing to do — enable Deblur, RTX VSR, or both.");

  g[IMGPP.save] = { class_type: "SaveImage", inputs: { filename_prefix: `${folder}/${stem}${saveSuffix}`, images: image } };
  return { graph: g, saveNode: IMGPP.save };
}
