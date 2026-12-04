// graph.mjs — official MiniMax H3 Image graph (Text to Image / Reference to Image).
// Port of src/tools/minimax_h3/graphBuilder.ts buildOfficialImageGraph + core.ts ASPECTS / resolveResolution.

export const SUBFOLDER = "one_minimax_h3";

export const ASPECTS = {
  "9:16 Portrait": [9, 16], "2:3 Portrait": [2, 3], "3:4 Portrait": [3, 4], "4:5 Portrait": [4, 5],
  "1:1 Square": [1, 1], "5:4 Landscape": [5, 4], "4:3 Landscape": [4, 3], "3:2 Landscape": [3, 2],
  "16:9 Landscape": [16, 9], "21:9 Cinema": [21, 9],
};

export const snap32 = (v) => Math.max(32, Math.round(v / 32) * 32);

export function resolveResolution(aspect, megapixels) {
  const [aw, ah] = ASPECTS[aspect];
  const target = Math.max(0.1, megapixels || 1.0) * 1_000_000;
  const h = Math.sqrt(target / (aw / ah));
  return { width: snap32(h * (aw / ah)), height: snap32(h) };
}

export function buildOfficialImageGraph(o) {
  const g = {};
  g.unet = { class_type: "UNETLoader", inputs: { unet_name: o.unet, weight_dtype: "default" } };
  let model = ["unet", 0];
  o.loras.slice(0, 4).forEach((l, i) => {
    if (!l || l.enabled === false || !l.name || l.name === "none") return;
    g[`lora_${i}`] = { class_type: "LoraLoaderModelOnly", inputs: { lora_name: l.name, strength_model: l.strength ?? 1.0, model } };
    model = [`lora_${i}`, 0];
  });
  if (o.shiftOn) {
    const sh = Math.max(0.01, Number(o.shift ?? 3));
    g.shift = o.hasH3Shift
      ? { class_type: "MiniMaxH3SigmaShift", inputs: { model, shift_video: sh, shift_audio: 3 } }
      : { class_type: "ModelSamplingAuraFlow", inputs: { model, shift: sh } };
    model = ["shift", 0];
  }
  g.clip = { class_type: "CLIPLoader", inputs: { clip_name: o.clip, type: "minimax", device: "default" } };
  g.vae = { class_type: "VAELoader", inputs: { vae_name: o.vae } };

  const cond = { clip: ["clip", 0], vae: ["vae", 0], prompt: o.prompt, width: o.width, height: o.height };
  o.refImages.slice(0, 9).forEach((name, i) => {
    g[`ref_${i}`] = { class_type: "LoadImage", inputs: { image: name } };
    let link = [`ref_${i}`, 0];
    const mp = Number(o.refImageMps?.[i] ?? 1.0);
    if (mp > 0) { // 0 = send as uploaded
      g[`refmp_${i}`] = { class_type: "ResizeImageMaskNode", inputs: { input: link, resize_type: "scale total pixels", "resize_type.megapixels": mp, scale_method: "area" } };
      link = [`refmp_${i}`, 0];
    }
    g[`refsnap_${i}`] = { class_type: "ResizeImageMaskNode", inputs: { input: link, resize_type: "scale to multiple", "resize_type.multiple": 32, scale_method: "area" } };
    cond[`images.image_${i}`] = [`refsnap_${i}`, 0];
  });
  if (o.subMode === "t2i" && o.promptWeight) {
    g.black = { class_type: "EmptyImage", inputs: { width: 1024, height: 1024, batch_size: 1, color: 0 } };
    cond["images.image_0"] = ["black", 0];
  }
  g.cond = { class_type: "MiniMaxH3ImageConditioning", inputs: cond };
  g.neg = { class_type: "ConditioningZeroOut", inputs: { conditioning: ["cond", 0] } };
  g.sampler = { class_type: "KSampler", inputs: {
    model, positive: ["cond", 0], negative: ["neg", 0], latent_image: ["cond", 1],
    seed: o.seed, steps: Math.max(1, Math.round(o.steps)), cfg: o.cfg, sampler_name: o.sampler, scheduler: o.scheduler, denoise: 1 } };
  g.decode = { class_type: "VAEDecode", inputs: { samples: ["sampler", 0], vae: ["vae", 0] } };
  g.save = { class_type: "SaveImage", inputs: { filename_prefix: o.filenamePrefix, images: ["decode", 0] } };
  return { graph: g, saveNode: "save" };
}
