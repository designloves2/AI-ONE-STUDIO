// graphBuilder.ts — QWEN IMAGE 2.1 그래프 빌더.
// 원본 근거: web/qwen21/graph_builder_qwen21.js — TextEncodeQwenImage21 하나가 clip/vae/prompt/
// negative_prompt/resolution + images.image_1..10을 받아 (positive, negative, latent)를 직접 만든다
// (2511의 FluxKontextImageScale+VAEEncode+TextEncodeQwenImageEditPlus+FluxKontextMultiReferenceLatentMethod
// 체인과 다르다). Model Sampling도 2511의 ModelSamplingAuraFlow+CFGNorm이 아니라 ModelSamplingFlux
// (max_shift/base_shift)이고, QwenImage21Cache(device="auto", dtype="default" 필수)와
// PathchSageAttentionKJ 토글이 있다.
import type { Q21State, LoraEntry } from "./core";
import { SUBFOLDER, POSE_SYSTEM_PROMPT_DEFAULT, POSE_SAM3D_MODEL_DEFAULT } from "./core";
import { buildVosrUpscaleGraph } from "../../shared/vosrUpscale";

const P = "Q21";

function saveNode(link: any, state: Q21State) {
  const folder = state.saveSubfolder || SUBFOLDER;
  if (state.outputMode === "preview") return { class_type: "PreviewImage", inputs: { images: link } };
  return { class_type: "SaveImage", inputs: { images: link, filename_prefix: (state as any)._seqName ? `${folder}/${(state as any)._seqName}` : `${folder}/Q21` } };   // Folder Sequence: own file name
}

function buildPromptText(state: Q21State, mode: string): string {
  const base = mode in state.promptsByMode ? state.promptsByMode[mode] : state.prompt || "";
  const parts = [base];
  (state.loras || []).forEach((l: LoraEntry) => {
    if (l.enabled !== false && l.name && l.name !== "none" && l.triggerWord) parts.push(l.triggerWord);
  });
  if (state.promptSuffix) parts.push(state.promptSuffix);
  return parts.filter(Boolean).join(", ");
}

function buildBaseGraph(state: Q21State) {
  const model = state.model || "";
  const clip = state.textEncoder || "";
  const vae = state.vae || "";
  if (!model) throw new Error("No model selected. Configure in ⚙ Settings.");
  if (!clip) throw new Error("No text encoder selected. Configure in ⚙ Settings.");
  if (!vae) throw new Error("No VAE selected. Configure in ⚙ Settings.");

  const g: Record<string, any> = {};

  if (model.toLowerCase().endsWith(".gguf")) {
    g[`${P}:unet`] = { class_type: "UnetLoaderGGUF", inputs: { unet_name: model } };
  } else {
    g[`${P}:unet`] = { class_type: "UNETLoader", inputs: { unet_name: model, weight_dtype: "default" } };
  }
  // CLIP — Qwen3-VL 텍스트 인코더 (2.1 전용, 2511의 Qwen2.5-VL과 다름)
  g[`${P}:clip`] = { class_type: "CLIPLoader", inputs: { clip_name: clip, type: "qwen_image", device: "default" } };
  g[`${P}:vae`] = { class_type: "VAELoader", inputs: { vae_name: vae } };

  let modelOut: any = [`${P}:unet`, 0];

  (state.loras || []).forEach((lora: LoraEntry, i: number) => {
    if (!lora.name || lora.name === "none" || lora.enabled === false || !(+(lora.strength || 0) > 0)) return;
    const id = `${P}:lora${i}`;
    g[id] = { class_type: "LoraLoaderModelOnly", inputs: { model: modelOut, lora_name: lora.name, strength_model: +(lora.strength ?? 1) } };
    modelOut = [id, 0];
  });

  // ModelSamplingFlux — 2.1은 max_shift/base_shift를 쓴다 (2511의 AuraFlow+CFGNorm 조합이 아님)
  g[`${P}:modelSamp`] = {
    class_type: "ModelSamplingFlux",
    inputs: { model: modelOut, max_shift: state.maxShift ?? 0.69, base_shift: state.baseShift ?? 0.5, width: state.width || 1024, height: state.height || 1024 },
  };
  modelOut = [`${P}:modelSamp`, 0];

  // QwenImage21Cache — device/dtype은 실제 /object_info 확인 결과 필수 입력이라 노드 UI에는
  // 없어도 그래프에는 항상 하드코딩해서 넣는다 (원본 주석: 생략 시 "Required input is missing").
  if (state.useCache !== false) {
    g[`${P}:cache`] = { class_type: "QwenImage21Cache", inputs: { model: modelOut, device: "auto", dtype: "default" } };
    modelOut = [`${P}:cache`, 0];
  }

  if (state.useSageAttention) {
    g[`${P}:sage`] = { class_type: "PathchSageAttentionKJ", inputs: { model: modelOut, sage_attention: "auto" } };
    modelOut = [`${P}:sage`, 0];
  }

  return { g, modelLink: modelOut, clipLink: [`${P}:clip`, 0], vaeLink: [`${P}:vae`, 0] };
}

// TextEncodeQwenImage21을 0~10장의 레퍼런스 이미지와 함께 배선. latentLink는 이미지가 1장 이상일
// 때만 의미 있는(노드가 직접 만든) latent다.
function addConditioning(
  g: Record<string, any>,
  clipLink: any,
  vaeLink: any,
  positiveText: string,
  negativeText: string,
  resolution: number,
  imageLinks: any[]
) {
  const inputs: Record<string, any> = { clip: clipLink, vae: vaeLink, prompt: positiveText || "", negative_prompt: negativeText || "", resolution: resolution || 1024 };
  (imageLinks || []).slice(0, 10).forEach((link, i) => {
    inputs[`images.image_${i + 1}`] = link;
  });
  g[`${P}:enc`] = { class_type: "TextEncodeQwenImage21", inputs };
  return { posLink: [`${P}:enc`, 0], negLink: [`${P}:enc`, 1], latentLink: [`${P}:enc`, 2] };
}

function addKSampler(g: Record<string, any>, modelLink: any, latentLink: any, state: Q21State, denoise: number, posLink: any, negLink: any) {
  g[`${P}:sampler`] = {
    class_type: "KSampler",
    inputs: {
      model: modelLink,
      positive: posLink,
      negative: negLink,
      latent_image: latentLink,
      seed: state.seed ?? 0,
      steps: state.steps ?? 20,
      cfg: state.cfg ?? 1.0,
      sampler_name: state.sampler || "euler",
      scheduler: state.scheduler || "simple",
      denoise,
    },
  };
}

// Ref to Image / Edit 참조 이미지 자동 다운스케일 — 0(또는 미설정)이면 "업로드한 그대로 전송".
// ImageScaleToTotalPixels은 ComfyUI 코어 노드라 별도 pack 가용성 체크가 필요 없다 (MiniMax H3의
// resizeToMp와 동일한 패턴). 4K급 참조 이미지가 인코딩을 느리게 하고 VRAM을 많이 먹는다는
// 지적으로 추가됨.
function resizeToMp(g: Record<string, any>, key: string, imageLink: any, mp: number | undefined) {
  if (!((mp ?? 0) > 0)) return imageLink;
  g[key] = { class_type: "ImageScaleToTotalPixels", inputs: { image: imageLink, upscale_method: "lanczos", megapixels: mp, resolution_steps: 1 } };
  return [key, 0];
}

function addDecodeAndSave(g: Record<string, any>, vaeLink: any, state: Q21State) {
  g[`${P}:decode`] = { class_type: "VAEDecode", inputs: { samples: [`${P}:sampler`, 0], vae: vaeLink } };
  g[`${P}:save`] = saveNode([`${P}:decode`, 0], state);
}

// ── T2I ─────────────────────────────────────────────────────────────────
export function buildT2IGraph(state: Q21State): Record<string, any> {
  const { g, modelLink, clipLink, vaeLink } = buildBaseGraph(state);
  const promptText = buildPromptText(state, "t2i");
  g[`${P}:latent`] = { class_type: "EmptyLatentImage", inputs: { width: state.width || 1024, height: state.height || 1024, batch_size: 1 } };
  const { posLink, negLink } = addConditioning(g, clipLink, vaeLink, promptText, state.negativePrompt || "", state.resolution || state.width || 1024, []);
  addKSampler(g, modelLink, [`${P}:latent`, 0], state, 1.0, posLink, negLink);
  addDecodeAndSave(g, vaeLink, state);
  return g;
}

// ── I2I (plain) ─────────────────────────────────────────────────────────
export function buildI2IGraph(state: Q21State): Record<string, any> {
  if (!state.i2iImage) throw new Error("No source image uploaded.");
  const { g, modelLink, clipLink, vaeLink } = buildBaseGraph(state);
  const promptText = buildPromptText(state, "i2i");
  g[`${P}:loadImg1`] = { class_type: "LoadImage", inputs: { image: state.i2iImage } };
  let imgLink: any = [`${P}:loadImg1`, 0];
  if (state.i2iWidth && state.i2iHeight) {
    g[`${P}:i2iScale`] = { class_type: "ImageScale", inputs: { image: imgLink, width: state.i2iWidth, height: state.i2iHeight, upscale_method: "lanczos", crop: "disabled" } };
    imgLink = [`${P}:i2iScale`, 0];
  }
  const { posLink, negLink } = addConditioning(g, clipLink, vaeLink, promptText, state.negativePrompt || "", state.i2iWidth || state.width || 1024, [imgLink]);
  // The encoder's own latent output is empty: a denoise below 1 needs the source picture as the starting latent.
  // Sizes that are not a multiple of 16 come out grainy.
  let startLink = imgLink;
  if (!(state.i2iWidth && state.i2iHeight)) {
    g[`${P}:i2iMp`] = { class_type: "ImageScaleToTotalPixels", inputs: { image: imgLink, upscale_method: "lanczos", megapixels: 1.0, resolution_steps: 16 } };
    startLink = [`${P}:i2iMp`, 0];
  }
  g[`${P}:i2iLatent`] = { class_type: "VAEEncode", inputs: { pixels: startLink, vae: vaeLink } };
  addKSampler(g, modelLink, [`${P}:i2iLatent`, 0], state, state.i2iDenoise ?? 0.75, posLink, negLink);
  addDecodeAndSave(g, vaeLink, state);
  return g;
}

// ── I2I — Ref to Image (최대 10장, 자체 출력 크기) ─────────────────────────
export function buildRefToImageGraph(state: Q21State): Record<string, any> {
  const refs = (state.refImages || []).filter((r) => r?.filename).slice(0, 10);
  if (!refs.length) throw new Error("Add at least one reference image.");
  const { g, modelLink, clipLink, vaeLink } = buildBaseGraph(state);
  const promptText = buildPromptText(state, "ref2img");

  const imageLinks = refs.map((r, i) => {
    const id = `${P}:refImg${i}`;
    g[id] = { class_type: "LoadImage", inputs: { image: r.filename } };
    return resizeToMp(g, `${P}:refImgMp${i}`, [id, 0], state.refMaxMegapixels);
  });

  g[`${P}:latent`] = { class_type: "EmptyLatentImage", inputs: { width: state.refWidth || 1024, height: state.refHeight || 1024, batch_size: 1 } };
  const { posLink, negLink } = addConditioning(g, clipLink, vaeLink, promptText, state.negativePrompt || "", state.refWidth || 1024, imageLinks);
  addKSampler(g, modelLink, [`${P}:latent`, 0], state, state.refDenoise ?? 1.0, posLink, negLink);
  addDecodeAndSave(g, vaeLink, state);
  return g;
}

// ── EDIT (Image 1 + Images 2–10, 각 이미지별 드로잉 주석은 추가 레퍼런스로 취급) ────
export function buildEditGraph(state: Q21State): Record<string, any> {
  if (!state.editImage1) throw new Error("No Image 1 uploaded for Edit mode.");
  const { g, modelLink, clipLink, vaeLink } = buildBaseGraph(state);
  const promptText = buildPromptText(state, "edit");

  // Draw annotation is a flattened composite of the SAME image (original + magenta marks
  // baked in) — it replaces that image's own slot, it is not a second reference image. Using
  // both the raw original AND the annotated version as two separate images.image_N entries
  // shifted every image index after it (a real bug: annotating Image 1 pushed the user's own
  // Image 2 to <image3>, so a prompt referencing "<image2>" silently pointed at the
  // annotation instead of their actual second upload). User: "이미지 1 + Draw annotation =
  // 합쳐서 이미지 1이어야되... Draw annotation이 2번이 아니야."
  g[`${P}:loadImg1`] = { class_type: "LoadImage", inputs: { image: state.editAnnotImage || state.editImage1 } };
  // Folder Sequence (state._seqSize = { w, h, origW, origH }): the output keeps Image 1's own size — Image 1 is only
  // scaled down when it is over the long-edge Limit, the encoder runs at resolution 0 (= each image's own size,
  // rounded to 32) and the decoded image is scaled back to the exact w x h at the end.
  const seq = (state as any)._seqSize as { w: number; h: number; origW: number; origH: number } | undefined;
  let img1: any = [`${P}:loadImg1`, 0];
  if (seq && (seq.w !== seq.origW || seq.h !== seq.origH)) {
    g[`${P}:seqLimit`] = { class_type: "ImageScale", inputs: { image: img1, upscale_method: "lanczos", width: seq.w, height: seq.h, crop: "disabled" } };
    img1 = [`${P}:seqLimit`, 0];
  }
  const imageLinks: any[] = [seq ? img1 : resizeToMp(g, `${P}:loadImg1Mp`, img1, state.refMaxMegapixels)];

  if (state.editImage2) {
    g[`${P}:loadImg2`] = { class_type: "LoadImage", inputs: { image: state.editImage2 } };
    imageLinks.push(resizeToMp(g, `${P}:loadImg2Mp`, [`${P}:loadImg2`, 0], state.refMaxMegapixels));
  }

  (state.editRefImages || []).forEach((r, i) => {
    if (!r?.filename) return;
    const id = `${P}:editRef${i}`;
    const annot = state.editRefAnnotations?.[i];
    g[id] = { class_type: "LoadImage", inputs: { image: annot || r.filename } };
    imageLinks.push(resizeToMp(g, `${P}:editRefMp${i}`, [id, 0], state.refMaxMegapixels));
  });

  const { posLink, negLink, latentLink } = addConditioning(g, clipLink, vaeLink, promptText, state.negativePrompt || "", seq ? 0 : (state.width || 1024), imageLinks.slice(0, 10));
  addKSampler(g, modelLink, latentLink, state, 1.0, posLink, negLink);
  addDecodeAndSave(g, vaeLink, state);
  if (seq && (seq.w % 32 || seq.h % 32)) {
    g[`${P}:seqExact`] = { class_type: "ImageScale", inputs: { image: [`${P}:decode`, 0], upscale_method: "lanczos", width: seq.w, height: seq.h, crop: "disabled" } };
    g[`${P}:save`] = saveNode([`${P}:seqExact`, 0], state);
  }
  return g;
}

// ── INPAINT — 마스크 파일 없음: 마킹된(annotated) 이미지 하나만 <image1>로 전송 ─────
// 원본은 annotation으로 "대체"된다 — EDIT의 Image 1과 동일한 원칙(원본+마킹을 별도 두 장으로
// 보내면 인덱스가 밀리는 버그가 있었다). 사용자 확정: "인페인트의 Draw mask 방식도 같은 방식
// (병합)". 원본을 따로 보내지 않아도 되는 이유: 인페인트 자체가 "이 마킹된 이미지를 보고, 마킹된
// 영역을 채워라"는 단일 이미지 컨디셔닝이라 원본 별도 참조가 필요 없다.
export function buildInpaintGraph(state: Q21State): Record<string, any> {
  if (!state.inpaintImage) throw new Error("No source image for inpaint.");
  if (!state.inpaintAnnotImage) throw new Error("Draw on the image and commit the annotation first.");

  const { g, modelLink, clipLink, vaeLink } = buildBaseGraph(state);
  const promptText = buildPromptText(state, "inpaint");

  g[`${P}:loadImg1`] = { class_type: "LoadImage", inputs: { image: state.inpaintAnnotImage } };

  const { posLink, negLink, latentLink } = addConditioning(g, clipLink, vaeLink, promptText, state.negativePrompt || "", state.width || 1024, [
    [`${P}:loadImg1`, 0],
  ]);
  // SetLatentNoiseMask 없음 — 노드가 직접 만든 latent에서 완전 denoise, 전부 이미지 컨디셔닝.
  // That latent is empty, so anything below 1.0 gives noise.
  addKSampler(g, modelLink, latentLink, state, 1.0, posLink, negLink);
  addDecodeAndSave(g, vaeLink, state);
  return g;
}

// ── OUTPAINT — ImagePadKJ 캔버스 확장 (2511과 동일한 접근) ─────────────────────
export function buildOutpaintGraph(state: Q21State): Record<string, any> {
  if (!state.inpaintImage) throw new Error("No source image for outpaint.");
  const total = (state.outpaintUp || 0) + (state.outpaintDown || 0) + (state.outpaintLeft || 0) + (state.outpaintRight || 0);
  if (total <= 0) throw new Error("Set at least one expansion value (Up/Down/Left/Right).");

  const { g, modelLink, clipLink, vaeLink } = buildBaseGraph(state);

  const padR = state.outpaintPadR ?? 0;
  const padG = state.outpaintPadG ?? 0;
  const padB = state.outpaintPadB ?? 0;
  const padColor = `rgb(${padR}, ${padG}, ${padB})`;
  const sysPrompt = `Extend the composition of this image. Replace all black or ${padColor} areas with a logical continuation of the background and foreground. Ensure the transition is invisible and the new elements perfectly match the perspective and color palette of the original image. Scene description: `;
  const promptText = sysPrompt + buildPromptText(state, "outpaint");

  g[`${P}:loadImg1`] = { class_type: "LoadImage", inputs: { image: state.inpaintImage } };
  g[`${P}:padImg`] = {
    class_type: "ImagePadKJ",
    inputs: {
      image: [`${P}:loadImg1`, 0],
      left: Math.max(0, state.outpaintLeft || 0),
      top: Math.max(0, state.outpaintUp || 0),
      right: Math.max(0, state.outpaintRight || 0),
      bottom: Math.max(0, state.outpaintDown || 0),
      extra_padding: 0,
      pad_mode: "color",
      color: `${padR}, ${padG}, ${padB}`,
    },
  };

  const { posLink, negLink, latentLink } = addConditioning(g, clipLink, vaeLink, promptText, state.negativePrompt || "", state.width || 1024, [[`${P}:padImg`, 0]]);
  addKSampler(g, modelLink, latentLink, state, 1.0, posLink, negLink);
  addDecodeAndSave(g, vaeLink, state);
  return g;
}

// ── UPSCALE (SeedVR2) — 모델 계열 독립, 2511과 동일 노드 세트 ────────────────
export function buildUpscaleGraph(state: Q21State): Record<string, any> {
  if (!state.upscaleImage) throw new Error("No source image uploaded for upscale.");
  if (state.upscaleMethod !== "seedvr2") return buildVosrUpscaleGraph(state, `${state.saveSubfolder || SUBFOLDER}/Q21_up`);
  if (!state.upscaleDitModel || state.upscaleDitModel === "none") throw new Error("Select a SeedVR2 DiT model.");
  if (!state.upscaleVaeModel || state.upscaleVaeModel === "none") throw new Error("Select a SeedVR2 VAE model.");

  const ditOffload = state.upscaleOffloadDevice && state.upscaleOffloadDevice !== "none" ? state.upscaleOffloadDevice : "cpu";
  const folder = state.saveSubfolder || SUBFOLDER;

  return {
    "UP:dit": { class_type: "SeedVR2LoadDiTModel", inputs: { model: state.upscaleDitModel, device: "cuda:0", blocks_to_swap: state.upscaleBlocksToSwap ?? 0, swap_io_components: false, offload_device: ditOffload, cache_model: ditOffload !== "none", attention_mode: state.upscaleAttentionMode || "sdpa" } },
    "UP:vae": { class_type: "SeedVR2LoadVAEModel", inputs: { model: state.upscaleVaeModel, device: "cuda:0", encode_tiled: true, encode_tile_size: 1024, encode_tile_overlap: 128, decode_tiled: true, decode_tile_size: 1024, decode_tile_overlap: 128, tile_debug: "false", offload_device: ditOffload, cache_model: false } },
    "UP:load": { class_type: "LoadImage", inputs: { image: state.upscaleImage } },
    "UP:run": { class_type: "SeedVR2VideoUpscaler", inputs: { image: ["UP:load", 0], dit: ["UP:dit", 0], vae: ["UP:vae", 0], seed: (state.seed ?? 42) % 4294967295, resolution: state.upscaleResolution ?? 2048, max_resolution: state.upscaleMaxResolution ?? 4096, batch_size: state.upscaleBatchSize ?? 1, uniform_batch_size: false, color_correction: state.upscaleColorCorrection || "lab", temporal_overlap: 0, prepend_frames: 0, input_noise_scale: state.upscaleInputNoiseScale ?? 0, latent_noise_scale: state.upscaleLatentNoiseScale ?? 0, offload_device: ditOffload, enable_debug: false } },
    "UP:save": { class_type: "SaveImage", inputs: { images: ["UP:run", 0], filename_prefix: `${folder}/Q21_up` } },
  };
}

// ── POSE (VNCCS PoseStudio LoRA) ────────────────────────────────────────────────
// Phase 1: extract a SAM3D-Body render from the pose image. Queued and awaited BEFORE the main
// generation — its result becomes <image1>. Mirrors the user-supplied reference workflow's own node
// chain and parameter values (method="gaussian" for Smooth, mesh/default/full_body for Render) 1:1.
// "Preview & Angle" runs the same chain up to a GLB (buildPoseMeshGraph) that the 3D viewer
// shows; the viewer's capture then replaces this render as <image1>. (node 6e11eae, 460eee9, 9e50f1c)
function addPoseSam(g: Record<string, any>, state: Q21State) {
  g[`${P}:loadPose`] = { class_type: "LoadImage", inputs: { image: state.poseImageRaw } };
  g[`${P}:samLoader`] = { class_type: "SAM3DBody_Loader", inputs: { model_file: state.poseSamModel || POSE_SAM3D_MODEL_DEFAULT } };
  g[`${P}:samPredict`] = {
    class_type: "SAM3DBody_Predict",
    inputs: { sam3d_body_model: [`${P}:samLoader`, 0], image: [`${P}:loadPose`, 0], run_hand_refinement: true, fov: 0, batch_size: 64 },
  };
  g[`${P}:samSmooth`] = {
    class_type: "SAM3DBody_Smooth",
    inputs: { mhr_pose_data: [`${P}:samPredict`, 0], strength: 1, method: "gaussian", window: 7, rotation_threshold_degrees: 15 },
  };
}

export function buildPoseMeshGraph(state: Q21State): Record<string, any> {
  if (!state.poseImageRaw) throw new Error("Upload the pose image first (Image 1).");
  const g: Record<string, any> = {};
  addPoseSam(g, state);
  g[`${P}:meshFile`] = {
    class_type: "BuildPoseFile",
    inputs: {
      pose_data: [`${P}:samSmooth`, 0], format: "glb", "format.mesh_style": "body_mesh",
      "format.mesh_style.bone_vis": "off", "format.mesh_style.shader": "default", "format.bone_smooth_window": 0,
      fps: 24, camera_translation: "off", track_index: -1, sam3d_body_model: [`${P}:samLoader`, 0],
    },
  };
  g[`${P}:meshSave`] = { class_type: "SaveGLB", inputs: { mesh: [`${P}:meshFile`, 0], filename_prefix: `${state.saveSubfolder || SUBFOLDER}/pose/Q21_pose3d` } };
  return g;
}

export function buildPoseExtractGraph(state: Q21State): Record<string, any> {
  if (!state.poseImageRaw) throw new Error("Upload the pose image first (Image 1).");
  const folder = state.saveSubfolder || SUBFOLDER;
  const g: Record<string, any> = {};
  addPoseSam(g, state);
  g[`${P}:samRender`] = {
    class_type: "SAM3DBody_Render",
    inputs: {
      pose_data: [`${P}:samSmooth`, 0], width: 0, height: 0,
      render_style: "mesh", "render_style.shader": "default", "render_style.opacity": 1,
      "render_style.person_palette_falloff": 0.6, "render_style.region": "full_body",
    },
  };
  g[`${P}:samSave`] = { class_type: "SaveImage", inputs: { images: [`${P}:samRender`, 0], filename_prefix: `${folder}/pose/Q21_pose_render` } };
  return g;
}

// Phase 2: main generation. modelLink comes from the pose LoRA, not the general LoRA list
// (Settings-configured, fixed) — the reference workflow has no ModelSamplingFlux for this
// path, so this builds its own minimal base graph instead of reusing buildBaseGraph.
function buildPoseBaseGraph(state: Q21State) {
  const model = state.model || "";
  const clip = state.textEncoder || "";
  const vae = state.vae || "";
  if (!model) throw new Error("No model selected. Configure in ⚙ Settings.");
  if (!clip) throw new Error("No text encoder selected. Configure in ⚙ Settings.");
  if (!vae) throw new Error("No VAE selected. Configure in ⚙ Settings.");
  if (!state.poseLoraModel || state.poseLoraModel === "none") throw new Error("Select the VNCCS PoseStudio LoRA in ⚙ Settings.");

  const g: Record<string, any> = {};
  if (model.toLowerCase().endsWith(".gguf")) {
    g[`${P}:unet`] = { class_type: "UnetLoaderGGUF", inputs: { unet_name: model } };
  } else {
    g[`${P}:unet`] = { class_type: "UNETLoader", inputs: { unet_name: model, weight_dtype: "default" } };
  }
  g[`${P}:clip`] = { class_type: "CLIPLoader", inputs: { clip_name: clip, type: "qwen_image", device: "default" } };
  g[`${P}:vae`] = { class_type: "VAELoader", inputs: { vae_name: vae } };

  g[`${P}:poseLora`] = {
    class_type: "LoraLoaderModelOnly",
    inputs: { model: [`${P}:unet`, 0], lora_name: state.poseLoraModel, strength_model: +(state.poseLoraStrength ?? 1) },
  };
  let modelOut: any = [`${P}:poseLora`, 0];

  (state.loras || []).forEach((lora: LoraEntry, i: number) => {
    if (!lora.name || lora.name === "none" || lora.enabled === false || !(+(lora.strength || 0) > 0)) return;
    const id = `${P}:lora${i}`;
    g[id] = { class_type: "LoraLoaderModelOnly", inputs: { model: modelOut, lora_name: lora.name, strength_model: +(lora.strength ?? 1) } };
    modelOut = [id, 0];
  });

  if (state.useCache !== false) {
    g[`${P}:cache`] = { class_type: "QwenImage21Cache", inputs: { model: modelOut, device: "auto", dtype: "default" } };
    modelOut = [`${P}:cache`, 0];
  }
  if (state.useSageAttention) {
    g[`${P}:sage`] = { class_type: "PathchSageAttentionKJ", inputs: { model: modelOut, sage_attention: "auto" } };
    modelOut = [`${P}:sage`, 0];
  }
  return { g, modelLink: modelOut, clipLink: [`${P}:clip`, 0], vaeLink: [`${P}:vae`, 0] };
}

export function buildPoseGraph(state: Q21State, poseRenderFilename: string, latentSize: { w: number; h: number } | null = null): Record<string, any> {
  if (!state.poseCharacterImage) throw new Error("Upload the character image (Image 2).");
  if (!poseRenderFilename) throw new Error("Pose extraction failed — no render produced.");
  const { g, modelLink, clipLink, vaeLink } = buildPoseBaseGraph(state);

  const sysPrompt = (state.poseSystemPrompt || POSE_SYSTEM_PROMPT_DEFAULT).trim();
  const userPrompt = buildPromptText(state, "pose");
  const promptText = [sysPrompt, userPrompt].filter(Boolean).join(" ");

  g[`${P}:loadPoseRender`] = { class_type: "LoadImage", inputs: { image: poseRenderFilename } };
  g[`${P}:loadCharacter`] = { class_type: "LoadImage", inputs: { image: state.poseCharacterImage } };
  const imageLinks = [
    resizeToMp(g, `${P}:poseRenderMp`, [`${P}:loadPoseRender`, 0], state.refMaxMegapixels),
    resizeToMp(g, `${P}:characterMp`, [`${P}:loadCharacter`, 0], state.refMaxMegapixels),
  ];

  const cond = addConditioning(g, clipLink, vaeLink, promptText, state.negativePrompt || "", state.resolution || state.width || 1024, imageLinks);
  let latentLink = cond.latentLink;
  if (latentSize) {
    g[`${P}:emptyLatent`] = { class_type: "EmptyLatentImage", inputs: { width: latentSize.w, height: latentSize.h, batch_size: 1 } };
    latentLink = [`${P}:emptyLatent`, 0];
  }
  addKSampler(g, modelLink, latentLink, state, 1.0, cond.posLink, cond.negLink);
  addDecodeAndSave(g, vaeLink, state);
  return g;
}

export function buildGraph(state: Q21State): Record<string, any> {
  if (state.mode === "i2i") return state.i2iSubMode === "ref2img" ? buildRefToImageGraph(state) : buildI2IGraph(state);
  if (state.mode === "edit") return buildEditGraph(state);
  if (state.mode === "inpaint") return state.paintSubMode === "outpaint" ? buildOutpaintGraph(state) : buildInpaintGraph(state);
  if (state.mode === "upscale") return buildUpscaleGraph(state);
  return buildT2IGraph(state);
}
