// RunningHub mode, MiniMax H3 video: the node-pack routes that need files rather than a GPU (list, thumbnail, probe,
// last frame, stitch). Port of the same routes in the node pack's nodes.py; ffmpeg comes from this computer.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { setRoute } from './sets.mjs';
import { RH_LOCAL, localAvailability } from './local.mjs';

// what RunningHub has of the H3 pipeline: the core nodes and the VHS save/load. Every optional patch is a local pack.
const NODES = [
  'MiniMaxH3ImageToVideo', 'MiniMaxH3ReferenceToVideo', 'MiniMaxH3SigmaShift', 'MiniMaxH3ImageConditioning', 'ConditioningZeroOut', 'SamplerCustomAdvanced', 'CreateVideo', 'SaveVideo',
  'VHS_VideoCombine', 'VHS_LoadVideo', 'LoadAudio', 'TrimAudioDuration', 'UpscaleModelLoader', 'ImageUpscaleWithModel',
  // Face Refine
  'H3FaceSelect', 'H3FaceTrackCrop', 'H3InjectVideoLatent', 'H3PerFrameDenoise', 'H3FaceTransformInfo',
  'H3FaceStitchPlus', 'H3FaceFlowLock', 'H3FaceToneMatch',  // swapped for H3FaceStitch when the graph is sent
  // Split Sigma (7+1)
  'MinimaxH3LatentUpscaler3D', 'BlockSparseAttention', 'H3MemoryOptimization',  // the last one is taken out on the way
   'ModelPatchTorchSettings', 'PathchSageAttentionKJ', 'MiniMaxH3MemoryEfficientSageAttentionPatch',
  // post-processing; the TJ ones are swapped for RunningHub nodes (or refused with a reason) when the graph is sent
  'FlashVSRInitPipe', 'FlashVSRNodeAdv', 'RelayVSRConditioning', 'VSRDecode', 'RIFEInterpolation', 'ResizeImageMaskNode', 'RTXVideoSuperResolution',
  'TJ_RTXDeblur', 'TJ_NODE_RTXDenoise', 'TJ_NODE_RTXVSR', 'TJ_VideoResize', 'TJ_SkinRetouch', 'TJ_MotionSmooth', 'TJ_FilmGrain', 'GLSLShader',
];

const run = (exe, args, timeout = 900_000) => new Promise((resolve, reject) => {
  execFile(exe, args, { timeout, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
    if (!err) return resolve(stdout);
    reject(new Error(err.code === 'ENOENT' ? `${path.basename(exe)} was not found on this computer (install ffmpeg)` : String(stderr || err.message).slice(0, 800)));
  });
});
export const ffmpeg = (args, timeout) => run(process.env.AOS_FFMPEG || 'ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', ...args], timeout);
async function probe(file) {
  const out = await run(process.env.AOS_FFPROBE || 'ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,nb_frames,duration', '-of', 'json', file], 30_000);
  const s = JSON.parse(out || '{}').streams?.[0];
  if (!s) throw new Error('ffprobe returned nothing');
  const [num, den] = String(s.r_frame_rate || '24/1').split('/').map(Number);
  const fps = num / (den || 1) || 24;
  const frames = /^\d+$/.test(s.nb_frames ?? '') ? Number(s.nb_frames) : Math.round(Number(s.duration || 0) * fps);
  return { fps, width: s.width || 0, height: s.height || 0, frames, rate: s.r_frame_rate || '24' };
}

/** h = the file helpers of comfy.mjs; returns null for a route that is not answered here */
export async function h3Route(req, res, q, name, h, action = '') {
  const post = req.method === 'POST';
  if (name === 'prompt_sets') return setRoute(req, q, 'h3_prompt_sets', action, h);
  if (name === 'node_availability') {
    // what only this computer can run is offered when it is installed here; CrispVAE is for jobs that run here for another
    // reason, it never keeps one here (adaptGraph turns its node into VAEDecode)
    const local = Object.entries(await localAvailability()).filter(([n]) => RH_LOCAL.test(n) || n === 'TJH3VideoDecode' || n === 'MiniMaxH3CrispVAELoader');
    return { ok: true, cloud: true, available: { ...Object.fromEntries(NODES.map((n) => [n, true])), ...Object.fromEntries(local) }, core_ok: true, missing_core: [], missing_optional: [] };
  }
  if (name === 'images') return h.listImages('output', new URLSearchParams([...q, ['subfolder', q.get('subfolder') || 'one_minimax_h3']]));
  if (name === 'videos') {
    const offset = Math.max(0, Number(q.get('offset')) || 0);
    const limit = Math.min(Math.max(1, Number(q.get('limit')) || 60), 300);
    const root = path.resolve(h.rootOf('output'));
    const found = h.walk(h.filePath('output', q.get('subfolder') || 'one_minimax_h3'))
      .filter((f) => /\.(mp4|webm|mkv|mov)$/i.test(f))
      .map((f) => ({ f, stat: fs.statSync(f) }))
      .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
    const videos = found.slice(offset, offset + limit).map(({ f, stat }) => {
      const meta = h.readJson(h.metaFile(f), {});
      const filename = path.basename(f);
      return {
        filename, subfolder: path.relative(root, path.dirname(f)).replaceAll('\\', '/'), mtime: stat.mtimeMs / 1000, size: stat.size,
        is_full: filename.toLowerCase().includes('_full'), meta, prompt: meta.prompt ?? '', favorite: !!(meta.favorite || meta.favourite),
      };
    });
    return { videos, total: found.length, offset, limit };
  }
  if (name === 'thumb') {
    const video = h.filePath('output', q.get('subfolder') ?? '', q.get('filename') ?? '');
    if (!fs.existsSync(video)) throw new h.Reply({ error: 'not found' }, 404);
    const thumbs = path.join(h.dir(), 'thumbs');
    const thumb = path.join(thumbs, `${crypto.createHash('sha1').update(`${video}|${fs.statSync(video).mtimeMs}`).digest('hex')}.jpg`);
    if (!fs.existsSync(thumb)) {
      fs.mkdirSync(thumbs, { recursive: true });
      await ffmpeg(['-i', video, '-frames:v', '1', '-vf', 'scale=320:-2', thumb], 30_000);
    }
    h.sendFile(req, res, thumb);
    return true;
  }
  if (!post) return null;
  if (name === 'discard_input') return { ok: true };
  if (!['video_info', 'clip_last_frame', 'stitch', 'splice'].includes(name)) return null;
  const b = await h.jsonBody(req);
  try {
    if (name === 'video_info') {
      const file = h.filePath(b.type === 'output' ? 'output' : 'input', b.subfolder ?? '', b.filename ?? '');
      const { rate, ...info } = await probe(file);
      return { ok: true, ...info };
    }
    if (name === 'clip_last_frame') {
      const src = h.filePath('output', b.subfolder ?? '', b.filename ?? '');
      if (!fs.existsSync(src)) return { ok: false, error: 'clip not found' };
      const filename = `mmh3_seed_${crypto.randomUUID().slice(0, 8)}.png`;
      fs.mkdirSync(h.rootOf('input'), { recursive: true });
      await ffmpeg(['-sseof', '-1', '-i', src, '-update', '1', '-q:v', '2', h.filePath('input', '', filename)], 60_000);
      return { ok: true, filename };
    }
    if (name === 'splice') return await splice(b, h);
    return await stitch(b, h);
  } catch (e) {
    if (e instanceof h.Reply) throw e;
    return { ok: false, error: e.message };
  }
}

/** a refined range back into its source: source[:start] + clip + source[start+frames:], with the source's audio
 *  (node nodes.py /minimax_h3_one/splice) */
async function splice(b, h) {
  const src = h.filePath('input', '', b.source ?? '');
  const sub = b.clip?.subfolder ?? '';
  const part = h.filePath('output', sub, b.clip?.filename ?? '');
  if (!fs.existsSync(src) || !fs.existsSync(part)) return { ok: false, error: 'a video file is missing' };
  const fps = Math.round(Number(b.fps)) || 24;
  const start = Math.max(0, Math.round(Number(b.start_frame)) || 0), frames = Math.max(0, Math.round(Number(b.frames)) || 0);
  const info = JSON.parse(await run(process.env.AOS_FFPROBE || 'ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', src], 60_000));
  const tail = frames > 0 && start + frames < Math.round(Number(info.format?.duration) * fps);
  if (!start && !tail) return { ok: true, skipped: true };
  const chains = [], labels = [];
  const add = (label, chain) => { chains.push(`${chain},setpts=PTS-STARTPTS,setsar=1${label}`); labels.push(label); };
  if (start) add('[a]', `[0:v]fps=${fps},trim=end_frame=${start}`);
  add('[b]', `[1:v]fps=${fps}`);
  if (tail) add('[c]', `[0:v]fps=${fps},trim=start_frame=${start + frames}`);
  chains.push(`${labels.join('')}concat=n=${labels.length}:v=1:a=0[v]`);
  const audio = (info.streams ?? []).some((x) => x.codec_type === 'audio');
  if (audio) chains.push('[0:a]anull[au]');
  const filename = `${path.parse(part).name}_full.mp4`;
  await ffmpeg(['-i', src, '-i', part, '-filter_complex', chains.join(';'), '-map', '[v]', ...(audio ? ['-map', '[au]', '-c:a', 'aac', '-b:a', '192k'] : []),
    '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '5.1', '-movflags', '+faststart', h.filePath('output', sub, filename)]);
  return { ok: true, filename, subfolder: sub };
}

async function stitch(b, h) {
  const clips = (b.clips ?? []).map((c) => h.filePath('output', c.subfolder ?? '', c.filename ?? '')).filter((f) => fs.existsSync(f));
  if (!clips.length) return { ok: false, error: 'none of the clip files were found' };
  const prefix = String(b.filename_prefix || 'one_minimax_h3/MMH3_full').replaceAll('\\', '/');
  const sub = path.posix.dirname(prefix) === '.' ? 'one_minimax_h3' : path.posix.dirname(prefix);
  const ts = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const filename = `${path.posix.basename(prefix)}_${ts}.mp4`;
  fs.mkdirSync(h.filePath('output', sub), { recursive: true });
  const out = h.filePath('output', sub, filename);
  const overlap = Number(b.overlap_seconds) || 0;
  if (overlap > 0 && clips.length > 1) {
    const { width, height, rate } = await probe(clips[0]);
    const fit = width && height ? `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,` : '';
    const cut = overlap.toFixed(3);
    const filters = clips.flatMap((_, i) => [
      `[${i}:v]${i ? `trim=start=${cut},` : ''}${fit}setpts=PTS-STARTPTS[v${i}]`,
      `[${i}:a]${i ? `atrim=start=${cut},` : ''}asetpts=PTS-STARTPTS[a${i}]`,
    ]);
    filters.push(`${clips.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${clips.length}:v=1:a=1[outv][outa]`);
    await ffmpeg([...clips.flatMap((c) => ['-i', c]), '-filter_complex', filters.join(';'), '-map', '[outv]', '-map', '[outa]',
      '-fps_mode', 'cfr', '-r', rate, '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '5.1',
      '-c:a', 'aac', '-movflags', '+faststart', out]);
  } else {
    const list = path.join(h.filePath('output', sub), `.concat_${ts}.txt`);
    fs.writeFileSync(list, clips.map((c) => `file '${c.replaceAll('\\', '/').replaceAll("'", "'\\''")}'`).join('\n'));
    try { await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out]); }
    finally { fs.rmSync(list, { force: true }); }
  }
  // "Replace with Audio Lock source": the stitched file's sound is swapped for the locked track
  const oa = b.override_audio;
  const audio = oa?.filename ? h.filePath(oa.type === 'output' ? 'output' : 'input', oa.subfolder ?? '', oa.filename) : '';
  if (audio && fs.existsSync(audio)) {
    const tmp = `${out}.audio.mp4`;
    await ffmpeg(['-i', out, '-ss', String(Math.max(0, Number(oa.start) || 0)), '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', tmp]);
    fs.renameSync(tmp, out);
  }
  return { ok: true, filename, subfolder: sub, path: out, clip_count: clips.length };
}
