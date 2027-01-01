// RunningHub client: run a ComfyUI API-format graph in the cloud. Standalone (Node 18+, no dependencies, nothing of this
// app): the API key, the input files and the output folder are given by the caller. Port of the node pack's
// runninghub_backend.py; rules in docs/specs/SPEC_RUNNINGHUB.md there.
//
//   const rh = createRunningHub({ apiKey, workflowId, outputDir, readInput, instanceType });
//   const task = await rh.submit(graph);          // { taskId, ids, prefixes, tips }
//   const r = await rh.poll(task);                // { state: "QUEUED"|"RUNNING"|"WAIT" } | { state: "FAILED", error }
//                                                 // | { state: "SUCCESS", byNode, cost }
//   await rh.cancel(task.taskId);
//
// readInput(name) -> { data: Buffer, filename } : the file a LoadImage / LoadAudio / VHS_LoadVideo node names.
// byNode is keyed by the CALLER's node ids, shaped like ComfyUI's history outputs:
//   { images | gifs | audio: [{ filename, subfolder, type: "output" }] }, saved under outputDir.
// submit() throws a RunningHubError; code 421 means the account's task slots are full (try again in ~10 s).
// Every submit that is accepted costs points.
import fs from 'node:fs/promises';
import path from 'node:path';

const MODEL_EXT = /\.(safetensors|pth|pt|gguf|ckpt)$/i;
const FILE_INPUTS = { LoadImage: 'image', LoadAudio: 'audio', VHS_LoadVideo: 'video', H3FaceSelect: 'video' };
// helper nodes that can be taken out of the graph: class -> the input that passes straight through
const PASS_THROUGH = { TJ_FreeTextEncoderVRAM: 'trigger', ModelPreviewOverrideKJ: 'model', H3MemoryOptimization: 'model' };
// files RunningHub keeps under another name: ours -> theirs
const RH_NAMES = {
  'moss_image_edit_lora_rank_64_bf16.safetensors': 'Moss_image_edit_adapter.safetensors',
  'moss-8step-lora.safetensors': 'MOSS-Image-SFT-8steps-lora-v2.safetensors',
  'moge_3_vitg_fp16.safetensors': 'moge_2_vitl_normal_fp16.safetensors',   // MoGe 3 is not in RunningHub's list
};
const SAVE_NODES = new Set(['VHS_VideoCombine', 'SaveVideo', 'SaveImage', 'SaveAudio', 'SaveAudioMP3', 'SaveAudioOpus', 'SaveAudioAdvanced']);
const AUDIO = ['flac', 'mp3', 'opus', 'wav'];
const OUTPUT_EXT = ['mp4', 'png', 'jpg', 'jpeg', 'webp', ...AUDIO];
const UPLOAD_LIMIT = 30 * 1024 * 1024;

export class RunningHubError extends Error {
  constructor(message, code) { super(message); this.name = 'RunningHubError'; this.code = code; }
}

const isLink = (v) => Array.isArray(v) && v.length === 2 && typeof v[0] === 'string';

const title = (v) => String(v).toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** TJ post-process nodes -> nodes RunningHub has (Deno RTX VSR, core resize). */
function postNodes(g) {
  const resize = (input, kind, extra) => ({ class_type: 'ResizeImageMaskNode', inputs: {
    input, resize_type: kind, scale_method: 'lanczos', ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [`resize_type.${k}`, v])) } });
  for (const [id, node] of Object.entries(g)) {
    const kind = node.class_type;
    const i = node.inputs;
    if (kind === 'TJ_RTXDeblur' || kind === 'TJ_NODE_RTXDenoise') {
      g[id] = { class_type: 'DenoRTXVFXVideoFinisher', inputs: {
        images: i.images, first_pass: kind === 'TJ_RTXDeblur' ? 'Deblur' : 'Denoise', first_quality: title(i.strength ?? 'MEDIUM'),
        upscale_pass: 'Off', upscale_quality: 'High', resize_type: 'Same Size', scale: 1, megapixels: 4, width: 1920, height: 1080,
        divisible_by: '1', ratio_preset: '16:9', resize_method: 'Center Crop (Fill)' } };
    } else if (kind === 'TJ_NODE_RTXVSR') {
      const how = i.resize_type;
      const vsr = {
        images: i.images, mode: `VSR ${title(i.quality ?? 'ULTRA')}`, resize_type: 'Scale', scale: i.scale ?? 2, megapixels: 2,
        width: i.width ?? 1920, height: i.height ?? 1080, divisible_by: '1', device: 0, ratio_preset: '16:9', resize_method: 'Center Crop (Fill)' };
      if (how === 'target dimensions' || how === 'target dimensions (crop to fit)') vsr.resize_type = 'Manual';
      if (how === 'short edge' || how === 'long edge') {   // x2 first, then down to the asked edge
        vsr.scale = 2;
        g[`${id}_vsr`] = { class_type: 'DenoRTXVFXEasyUpscale', inputs: vsr };
        const side = how === 'short edge' ? 'shorter' : 'longer';
        g[id] = resize([`${id}_vsr`, 0], `scale ${side} dimension`, { [`${side}_size`]: i.edge ?? 1080 });
      } else g[id] = { class_type: 'DenoRTXVFXEasyUpscale', inputs: vsr };
    } else if (kind === 'TJ_VideoResize') {
      if (i.mode === 'Long side' || i.mode === 'Short side') {
        const side = i.mode === 'Long side' ? 'longer' : 'shorter';
        g[id] = resize(i.images, `scale ${side} dimension`, { [`${side}_size`]: i.target_px ?? 1080 });
      } else if (i.mode === 'Mega Pixel') g[id] = resize(i.images, 'scale total pixels', { megapixels: i.megapixels ?? 1 });
      else if (i.mode === 'Width x Height') g[id] = resize(i.images, 'scale dimensions', { width: i.target_width ?? 1280, height: i.target_height ?? 720, crop: i.crop_mode === 'crop' ? 'center' : 'disabled' });
      else throw new RunningHubError('RunningHub: Resize의 Ratio 방식은 지원하지 않습니다. Long side / Short side / Mega Pixel / Width x Height를 고르세요.');
    } else if (kind === 'FlashVSRInitPipe') i.device = 'cuda';   // RunningHub's copy only knows "cuda"
    else if (kind === 'GLSLShader') throw new RunningHubError('RunningHub에서는 Film Grain이 색 점을 만듭니다. 끄고 실행한 뒤 로컬에서 Grain을 적용하세요.');
    else if (kind === 'TJ_SkinRetouch') throw new RunningHubError('RunningHub에는 Skin Retouch 노드가 없습니다. 끄거나 로컬 GPU로 실행하세요.');
    else if (kind === 'TJ_FilmGrain') throw new RunningHubError('RunningHub에는 Film Grain (TJ) 노드가 없습니다. 끄거나 로컬 GPU로 실행하세요.');
    else if (kind === 'TJ_MotionSmooth') throw new RunningHubError('RunningHub에는 Motion Smooth 노드가 없습니다. 끄거나 로컬 GPU로 실행하세요.');
  }
}

/** -> { graph (numeric ids), ids: { numeric id: caller's node id } }. Throws for nodes only a local ComfyUI has. */
// same files under another name on RunningHub (the user's own renames); a name the user chose wins
export const KNOWN_NAMES = { 'z-Image-Vae.safetensors': 'ae.safetensors' };

export function adaptGraph(source) {
  const g = structuredClone(source);
  for (const node of Object.values(g)) {
    for (const [k, v] of Object.entries(node.inputs ?? {})) {
      const known = typeof v === 'string' && KNOWN_NAMES[v.replaceAll('\\', '/').split('/').pop()];
      if (known) node.inputs[k] = known;
    }
  }
  for (const [id, node] of Object.entries(g)) {
    const through = PASS_THROUGH[node.class_type];
    if (!through) continue;
    const from = node.inputs[through];
    delete g[id];
    for (const other of Object.values(g)) {
      for (const [k, v] of Object.entries(other.inputs)) if (isLink(v) && v[0] === id) other.inputs[k] = from;
    }
  }
  for (const node of Object.values(g)) {   // no CrispVAE there: the clip is decoded by the Video VAE it is wired to
    if (node.class_type === 'TJH3VideoDecode') { node.class_type = 'VAEDecode'; delete node.inputs.decoder; }
  }
  postNodes(g);
  // Face Refine: RunningHub has the base pack only, so the Plus stages become its own stitch.
  for (const [id, node] of Object.entries(g)) {
    const i = node.inputs;
    if (node.class_type === 'H3FaceStitchPlus') {
      const keep = Object.fromEntries(['base_images', 'refined_crops', 'transform', 'paste_region', 'blend', 'undetected_frames'].map((k) => [k, i[k]]));
      g[id] = { class_type: 'H3FaceStitch', inputs: { ...keep, mask_dilation: 16, feather: 6, colour_match: 1.0 } };
    } else if (node.class_type === 'H3FaceFlowLock' || node.class_type === 'H3FaceToneMatch') {
      const from = i[node.class_type === 'H3FaceFlowLock' ? 'refined_images' : 'processed_images'];
      const toneSrc = i.source_images;
      delete g[id];
      if (toneSrc && g[toneSrc[0]]?.class_type === 'VHS_LoadVideoFFmpeg') delete g[toneSrc[0]];
      for (const other of Object.values(g)) {
        for (const [k, v] of Object.entries(other.inputs)) if (isLink(v) && v[0] === id) other.inputs[k] = from;
      }
    }
  }
  // Face Refine: RunningHub has no audio lock. The latent passes straight through and the source's own audio is saved.
  if (Object.values(g).some((n) => n.class_type === 'H3FaceStitch')) {
    for (const [id, node] of Object.entries(g)) {
      if (node.class_type !== 'TJ_H3_AudioLock') continue;
      const sources = [node.inputs.av_latent, node.inputs.audio];   // outputs 0 and 1
      delete g[id];
      for (const other of Object.values(g)) {
        for (const [k, v] of Object.entries(other.inputs)) if (isLink(v) && v[0] === id) other.inputs[k] = sources[v[1]];
      }
    }
  }
  // Enhanced KSampler (TJ) for Krea 2 = the original enhancer it was ported from + a plain KSampler
  for (const [id, node] of Object.entries(g)) {
    const inputs = node.inputs;
    if (node.class_type !== 'TJ_EnhancedKSampler' || inputs.enhance_arch !== 'krea2') continue;
    const plain = Object.fromEntries(Object.entries(inputs).filter(([k]) => !/^(enhance_|adv_)/.test(k)));
    if (inputs.enhance_enabled) {
      g[`${id}_enhance`] = { class_type: 'Krea2T-Enhancer-Advanced', inputs: { model: inputs.model, enabled: true, strength: inputs.enhance_strength ?? 1, text_scale: inputs.adv_text_scale ?? 1 } };
      plain.model = [`${id}_enhance`, 0];
    }
    g[id] = { class_type: 'KSampler', inputs: plain };
  }
  // a graph that only previews its result would have nothing to download
  for (const node of Object.values(g)) {
    if (node.class_type === 'PreviewImage' && !Object.values(g).some((n) => SAVE_NODES.has(n.class_type))) {
      node.class_type = 'SaveImage';
      node.inputs.filename_prefix = 'runninghub/RH';
    }
  }
  const local = [...new Set(Object.values(g).map((n) => n.class_type).filter((c) => /^(TJ_|TJLatent|MiniMaxH3RefMod|ReCaVSR|TaoMate|CodecOPSD|Krea2EfficientEdit$|LTXDirector|LTXChunk|ApplyMiniMaxH3FirstBlockCache$|H3SparseAttention$)/.test(c)))].sort();
  if (local.length) {
    throw new RunningHubError(`RunningHub cannot run these local nodes: ${local.join(', ')}`);
  }
  const renumber = new Map(Object.keys(g).map((old, i) => [old, String(i + 1)]));
  const graph = {};
  const ids = {};
  for (const [old, node] of Object.entries(g)) {
    const inputs = {};
    for (let [k, v] of Object.entries(node.inputs)) {
      if (isLink(v) && renumber.has(v[0])) v = [renumber.get(v[0]), v[1]];
      // RunningHub keeps models in one flat list (the detector folders stay)
      else if (typeof v === 'string' && MODEL_EXT.test(v) && !/^(bbox|segm)\//.test(v)) {
        v = v.replaceAll('\\', '/').split('/').pop();
        v = RH_NAMES[v] ?? v;
      }
      inputs[k] = v;
    }
    if (node.class_type === 'VHS_VideoCombine' && String(inputs.format).includes('nvenc')) {
      // NVENC can run out of memory on a shared cloud card; encode on the CPU
      Object.assign(inputs, { format: 'video/h264-mp4', pix_fmt: 'yuv420p', crf: 19, save_metadata: false, trim_to_audio: false });
    }
    graph[renumber.get(old)] = { class_type: node.class_type, inputs };
    ids[renumber.get(old)] = old;
  }
  return { graph, ids };
}

/** <outputDir>/<folder of prefix>/<stem>_00001.<ext>, never overwriting */
async function saveResult(outputDir, prefix, ext, data) {
  const root = path.resolve(outputDir);
  const clean = String(prefix || 'runninghub/RH').replaceAll('\\', '/');
  const subfolder = path.posix.dirname(clean) === '.' ? '' : path.posix.dirname(clean);
  const stem = path.posix.basename(clean);
  const folder = path.resolve(root, subfolder);
  if (folder !== root && !folder.startsWith(root + path.sep)) throw new RunningHubError('bad output folder');
  await fs.mkdir(folder, { recursive: true });
  let n = 0;
  for (const name of await fs.readdir(folder)) {
    const m = name.startsWith(`${stem}_`) && /^(\d+)/.exec(name.slice(stem.length + 1));
    if (m) n = Math.max(n, Number(m[1]));
  }
  for (;;) {
    const filename = `${stem}_${String(++n).padStart(5, '0')}.${ext}`;
    try {
      await fs.writeFile(path.join(folder, filename), data, { flag: 'wx' });
      return { filename, subfolder, type: 'output' };
    } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

export function createRunningHub({ apiKey, workflowId, outputDir, readInput, instanceType = '', host = 'https://www.runninghub.ai' }) {
  async function post(route, { json, form, timeout = 300_000 }) {
    let r;
    try {
      r = await fetch(host + route, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, ...(json ? { 'content-type': 'application/json' } : {}) },
        body: json ? JSON.stringify(json) : form,
        signal: AbortSignal.timeout(timeout),
      });
    } catch (e) { throw new RunningHubError(`cannot reach RunningHub: ${e.cause?.code ?? e.message}`); }
    try { return await r.json(); } catch { throw new RunningHubError(`RunningHub ${route} answered HTTP ${r.status}`); }
  }

  async function uploadInputs(graph) {
    const done = new Map();
    for (const node of Object.values(graph)) {
      const field = FILE_INPUTS[node.class_type];
      const name = field && node.inputs[field];
      if (!name) continue;
      if (!done.has(name)) {
        if (!readInput) throw new RunningHubError(`input file not found: ${name}`);
        const { data, filename } = await readInput(name);
        if (data.length > UPLOAD_LIMIT) throw new RunningHubError(`${name} is over RunningHub's 30 MB upload limit`);
        const form = new FormData();
        form.set('apiKey', apiKey);
        form.set('fileType', 'input');
        form.set('file', new Blob([data]), filename);
        const res = await post('/task/openapi/upload', { form });
        if (res.code !== 0) throw new RunningHubError(`upload failed: ${res.msg}`, res.code);
        done.set(name, res.data.fileName);
      }
      node.inputs[field] = done.get(name);
    }
  }

  function ready() {
    if (!apiKey || !workflowId) throw new RunningHubError('Set the RunningHub API key and workflow ID first.');
  }

  return {
    async submit(source) {
      ready();
      const { graph, ids } = adaptGraph(source);
      const prefixes = {};
      for (const [id, node] of Object.entries(graph)) if (SAVE_NODES.has(node.class_type)) prefixes[ids[id]] = node.inputs.filename_prefix;
      await uploadInputs(graph);
      const res = await post('/task/openapi/create', {
        json: { apiKey, workflowId, workflow: JSON.stringify(graph), ...(instanceType === 'plus' ? { instanceType } : {}) },
      });
      if (res.code !== 0) {
        // 433: the graph was refused; node_errors name the missing model files and nodes
        const detail = res.data?.node_errors ?? res.data?.promptTips;
        throw new RunningHubError(`RunningHub: ${res.code} ${res.msg}${detail ? ` ${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 2000)}` : ''}`, res.code);
      }
      return { taskId: String(res.data.taskId), ids, prefixes, tips: String(res.data.promptTips ?? '').slice(0, 2000) };
    },

    async poll({ taskId, ids, prefixes }) {
      ready();
      const task = { apiKey, taskId: String(taskId) };
      const status = await post('/task/openapi/status', { json: task, timeout: 60_000 });
      const state = status.code === 0 ? status.data : 'WAIT';
      if (status.code !== 0) return { state, code: status.code, msg: status.msg };
      if (state !== 'SUCCESS' && state !== 'FAILED') return { state };
      const res = await post('/task/openapi/outputs', { json: task, timeout: 60_000 });
      if (res.code !== 0) {
        const why = res.data?.failedReason ?? {};
        return { state: 'FAILED', error: `${why.node_name ?? ''} ${why.exception_message || res.msg}`.trim() };
      }
      const byNode = {};
      let cost = {};
      for (const item of res.data ?? []) {
        const node = ids[String(item.nodeId)];
        const prefix = prefixes[node];
        const url = String(item.fileUrl ?? '');
        const ext = String(item.fileType ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
        const spent = Object.fromEntries(['taskCostTime', 'consumeCoins', 'chargedPoint'].filter((k) => item[k]).map((k) => [k, item[k]]));
        if (Object.keys(spent).length) cost = spent;
        if (!prefix || !/^https?:\/\//.test(url) || (host.startsWith('https') && !url.startsWith('https://')) || !OUTPUT_EXT.includes(ext)) continue;
        const r = await fetch(url, { signal: AbortSignal.timeout(900_000) });   // no API key to the file host
        if (!r.ok) throw new RunningHubError(`download failed: HTTP ${r.status}`);
        const kind = ext === 'mp4' ? 'gifs' : AUDIO.includes(ext) ? 'audio' : 'images';
        ((byNode[node] ??= {})[kind] ??= []).push(await saveResult(outputDir, prefix, ext, Buffer.from(await r.arrayBuffer())));
      }
      return { state: 'SUCCESS', byNode, cost };
    },

    async cancel(taskId) {
      ready();
      const res = await post('/task/openapi/cancel', { json: { apiKey, taskId: String(taskId) }, timeout: 60_000 });
      return { ok: res.code === 0, error: res.msg };
    },
  };
}
