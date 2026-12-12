// core.ts — Image Studio ONE's UPSCALE tab (node web/upscale/studio_upscale.js): state, graph, metadata.
import { VOSR_DEFAULTS, buildVosrUpscaleGraph, type VosrState } from "../../shared/vosrUpscale";

export { C, el, clear, BRAND, SEEDVR2_ATTN_MODES, SEEDVR2_COLOR_MODES } from "../krea2/core";

export const API = "/upscale_one";
export const SUBFOLDER = "one_upscale";
export const PREFIX = `${SUBFOLDER}/UP`;
const LS_KEY = "tj_upscale_one_state_v1";

export type UpscaleKind = "kandinsky" | "vosr" | "seedvr2";
export const METHODS: { key: UpscaleKind; label: string }[] = [
  { key: "kandinsky", label: "Kandinsky" },
  { key: "vosr", label: "VOSR" },
  { key: "seedvr2", label: "SeedVR2" },
];

export interface UpResult { source: string; filename: string; subfolder: string; meta: any }
export type UpscaleState = Omit<VosrState, "upscaleMethod"> & {
  upscaleMethod: UpscaleKind;
  upscaleImage: string | null;
  seed: number;
  kdModel: string; kdWeights: string; kdScale: string; kdCreativity: number;
  upscaleDitModel: string; upscaleVaeModel: string; upscaleResolution: number; upscaleMaxResolution: number;
  upscaleBatchSize: number; upscaleBlocksToSwap: number; upscaleAttentionMode: string; upscaleColorCorrection: string;
  upscaleOffloadDevice: string; upscaleInputNoiseScale: number; upscaleLatentNoiseScale: number;
  results?: Partial<Record<UpscaleKind, UpResult>>;
  saveSubfolder: string; // fixed folder (the shared gallery code reads it)
  mode?: string;         // written by "Send to" from the standalone gallery page
};

const DEFAULTS = {
  ...VOSR_DEFAULTS, upscaleMethod: "kandinsky", upscaleImage: null, seed: 42,
  kdModel: "", kdWeights: "", kdScale: "x2", kdCreativity: 4,
  upscaleDitModel: "none", upscaleVaeModel: "none", upscaleResolution: 2048, upscaleMaxResolution: 4096, upscaleBatchSize: 1,
  upscaleBlocksToSwap: 0, upscaleAttentionMode: "sdpa", upscaleColorCorrection: "lab", upscaleOffloadDevice: "cpu",
  upscaleInputNoiseScale: 0, upscaleLatentNoiseScale: 0,
};

// what is written next to each result (only the fields of the method that made it)
export const META_KEYS: Record<UpscaleKind, string[]> = {
  kandinsky: ["kdModel", "kdWeights", "kdScale", "kdCreativity"],
  vosr: ["vosrModel", "vosrDtype", "vosrScale", "vosrColorAlignment", "vosrTileSize", "vosrTileOverlap", "vosrVaeTileSize", "vosrVaeTileOverlap", "seed"],
  seedvr2: ["upscaleDitModel", "upscaleVaeModel", "upscaleResolution", "upscaleMaxResolution", "upscaleBatchSize", "upscaleBlocksToSwap", "upscaleAttentionMode", "upscaleColorCorrection", "upscaleOffloadDevice", "upscaleInputNoiseScale", "upscaleLatentNoiseScale", "seed"],
};

export function loadState(): Partial<UpscaleState> {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}"); } catch { return {}; }
}
export function saveState(s: UpscaleState) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch {}
}
export function defaultState(saved?: any): UpscaleState {
  return { ...DEFAULTS, ...(saved || {}), saveSubfolder: SUBFOLDER } as UpscaleState;
}

export const metaLine = (m: any): string => {
  if (!m?.method) return "";
  const how = ({
    kandinsky: () => `${m.kdScale} · creativity ${m.kdCreativity}`,
    vosr: () => `x${m.vosrScale}`,
    seedvr2: () => `${m.upscaleResolution}px · ${m.upscaleDitModel}`,
  } as Record<string, () => string>)[m.method]?.() || "";
  return `${METHODS.find((x) => x.key === m.method)?.label || m.method} · ${how} · ${m.sourceWidth}×${m.sourceHeight} → ${m.width}×${m.height} · ${m.seconds}s`;
};

export function buildUpscaleTabGraph(s: UpscaleState): Record<string, any> {
  if (!s.upscaleImage) throw new Error("원본 이미지를 넣어 주세요.");
  const load = { class_type: "LoadImage", inputs: { image: s.upscaleImage } };
  const save = (from: string) => ({ class_type: "SaveImage", inputs: { images: [from, 0], filename_prefix: PREFIX } });
  if (s.upscaleMethod === "vosr") return buildVosrUpscaleGraph(s as any, PREFIX);
  if (s.upscaleMethod === "kandinsky") {
    if (!s.kdModel) throw new Error("Kandinsky 모델 폴더를 선택하세요 (models/kandinsky_imagesr).");
    if (!s.kdWeights) throw new Error("Kandinsky transformer 파일을 선택하세요.");
    return {
      "UP:load": load,
      "UP:model": { class_type: "LoadKandinskyImageSR", inputs: { model: s.kdModel, transformer_weights: s.kdWeights, compile_vae_decoder: false, compile_vae_encoder: false, compile_dit: false, attention: "native" } },
      "UP:run": { class_type: "KandinskyImageSRUpscale", inputs: { imagesr_model: ["UP:model", 0], image: ["UP:load", 0], scale: s.kdScale, creativity: s.kdCreativity } },
      "UP:save": save("UP:run"),
    };
  }
  if (s.upscaleMethod === "seedvr2") {
    if (!s.upscaleDitModel || s.upscaleDitModel === "none") throw new Error("SeedVR2 DiT 모델을 선택하세요.");
    if (!s.upscaleVaeModel || s.upscaleVaeModel === "none") throw new Error("SeedVR2 VAE 모델을 선택하세요.");
    const off = s.upscaleOffloadDevice || "cpu";
    return {
      "UP:dit": { class_type: "SeedVR2LoadDiTModel", inputs: { model: s.upscaleDitModel, device: "cuda:0", blocks_to_swap: s.upscaleBlocksToSwap, swap_io_components: false, offload_device: off, cache_model: true, attention_mode: s.upscaleAttentionMode } },
      "UP:vae": { class_type: "SeedVR2LoadVAEModel", inputs: { model: s.upscaleVaeModel, device: "cuda:0", encode_tiled: true, encode_tile_size: 1024, encode_tile_overlap: 128, decode_tiled: true, decode_tile_size: 1024, decode_tile_overlap: 128, tile_debug: "false", offload_device: off, cache_model: false } },
      "UP:load": load,
      "UP:run": { class_type: "SeedVR2VideoUpscaler", inputs: { image: ["UP:load", 0], dit: ["UP:dit", 0], vae: ["UP:vae", 0], seed: s.seed % 4294967295, resolution: s.upscaleResolution, max_resolution: s.upscaleMaxResolution, batch_size: s.upscaleBatchSize, uniform_batch_size: false, color_correction: s.upscaleColorCorrection, temporal_overlap: 0, prepend_frames: 0, input_noise_scale: s.upscaleInputNoiseScale, latent_noise_scale: s.upscaleLatentNoiseScale, offload_device: off, enable_debug: false } },
      "UP:save": save("UP:run"),
    };
  }
  throw new Error("업스케일 방식을 선택하세요.");
}
