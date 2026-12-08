// RunningHub mode, MusicMaker: the node-pack routes that only need files (playlist, meta, tags, download, presets).
// Port of the /music_one routes in the node pack's nodes.py. Config and LLM routes are in llm.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { load, save } from './store.mjs';
import { ffmpeg } from './h3.mjs';
import { setRoute } from './sets.mjs';

export const MUSIC_FOLDER = 'one_music';
const AUDIO = /\.(flac|mp3|wav|opus|m4a|ogg)$/i;
// what RunningHub has of the music pipelines. YuE2 cover (SheetSage2) is untested there, ComfyUI TextGenerate is local.
const NODES = [
  'UNETLoader', 'VAELoader', 'VAEDecodeAudio', 'SaveAudioAdvanced', 'CLIPLoader', 'MiniMaxMusic3TextEncode', 'EmptyMiniMaxMusic3LatentAudio',
  'ConditioningZeroOut', 'KSampler', 'DualCLIPLoader', 'TextEncodeAceStepAudio1.5', 'EmptyAceStep1.5LatentAudio', 'ModelSamplingAuraFlow',
  'KSamplerSelect', 'BasicScheduler', 'SamplerCustom', 'CLIPTextEncode', 'VAEDecodeAudioTiled', 'LoraLoaderModelOnly',
  'YuE2GenerateMusic', 'YuE2GenerateABC', 'EmptyYuE2LatentAudio',
];
const ENGINES = { acestep: 'Ace-Step 1.5', yue2: 'YuE2', minimax: 'MiniMax Music 3' };

/** write title / lyrics / cover into the file itself (no re-encode); a computer without ffmpeg just keeps the plain file */
async function tagFile(file, meta) {
  const ext = path.extname(file).slice(1).toLowerCase();
  const cover = meta.coverImage ? path.join(path.dirname(file), 'covers', path.basename(String(meta.coverImage))) : '';
  const art = cover && fs.existsSync(cover) && ['mp3', 'flac'].includes(ext);
  const tags = {
    title: String(meta.title ?? '').trim(), artist: 'AI ONE STUDIO', album: 'MusicMaker', comment: String(meta.caption || meta.captionBrief || '').trim(),
    encoded_by: ENGINES[meta.engine], lyrics: String(meta.lyrics ?? '').trim(), MMM_SEED: meta.seed,
  };
  const tmp = `${file}.tagtmp.${ext}`;
  try {
    await ffmpeg(['-i', file, ...(art ? ['-i', cover] : []), '-map', '0:a', '-c:a', 'copy',
      ...(art ? ['-map', '1:v', '-c:v', 'mjpeg', '-disposition:v', 'attached_pic', '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)'] : []),
      ...(ext === 'mp3' ? ['-id3v2_version', '3'] : []),
      ...Object.entries(tags).flatMap(([k, v]) => (v || v === 0 || k === 'title' || k === 'comment' ? ['-metadata', `${k}=${v ?? ''}`] : [])),
      tmp], 180_000);
    fs.renameSync(tmp, file);
  } catch (e) {
    console.log('[runninghub] music tag embed failed:', e.message);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** h = the file helpers of comfy.mjs; p = the path after /music_one/; null = not answered here */
export async function musicRoute(req, res, q, p, h) {
  const post = req.method === 'POST';
  const [name, action = ''] = p.split('/');
  if (name === 'lyrics_presets' || name === 'style_presets') return setRoute(req, q, `music_${name}`, action, h);
  if (name === 'models') return h.modelLists();
  if (name === 'node_availability') return { ok: true, cloud: true, available: Object.fromEntries(NODES.map((n) => [n, true])), missing_core: [], missing_optional: [] };
  if (name === 'set_last_audio') return { ok: true };
  const favorites = () => new Set(load('favorites_music').items ?? []);
  const subfolder = (v) => String(v ?? '').trim() || load('config_music').save_subfolder || MUSIC_FOLDER;
  if (name === 'playlist') {
    const offset = Math.max(0, Number(q.get('offset')) || 0);
    const limit = Math.min(Math.max(1, Number(q.get('limit')) || 30), 300);
    const root = path.resolve(h.rootOf('output'));
    const fav = favorites();
    const sort = q.get('sort') || 'newest';
    const rows = h.walk(h.filePath('output', subfolder(q.get('subfolder'))))
      .filter((f) => AUDIO.test(f) && !f.includes('.tagtmp.') && (q.get('favonly') !== '1' || fav.has(path.basename(f))))
      .map((f) => ({ f, mtime: fs.statSync(f).mtimeMs / 1000 }))
      .sort((a, b) => (sort === 'title' ? path.basename(a.f).localeCompare(path.basename(b.f)) : sort === 'oldest' ? a.mtime - b.mtime : b.mtime - a.mtime));
    const tracks = rows.slice(offset, offset + limit).map(({ f, mtime }) => {
      const meta = h.readJson(h.metaFile(f), {});
      const filename = path.basename(f);
      return {
        filename, subfolder: path.relative(root, path.dirname(f)).replaceAll('\\', '/'), mtime, has_meta: fs.existsSync(h.metaFile(f)),
        favorite: fav.has(filename), title: meta.title || path.parse(filename).name, seconds: meta.seconds, instrumental: !!meta.instrumental,
        cover: meta.coverImage || '', engine: meta.engine || '', badge: meta._badge || '', caption: meta.caption || meta.captionBrief || '',
      };
    });
    return { tracks, total: rows.length, offset, limit };
  }
  if (name === 'meta' || name === 'download') {
    const file = h.filePath('output', subfolder(q.get('subfolder')), q.get('filename') ?? '');
    const meta = h.readJson(h.metaFile(file), null);
    if (name === 'meta') return meta ? { ok: true, meta } : { ok: false, error: 'no metadata' };
    const title = String(meta?.title || path.parse(file).name).trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120) || 'track';
    res.setHeader('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(title + path.extname(file))}`);
    h.sendFile(req, res, file);
    return true;
  }
  if (!post || !['save_meta', 'update_meta', 'delete'].includes(name)) return null;
  const b = await h.jsonBody(req);
  const sub = subfolder(b.subfolder);
  if (name === 'delete') {
    let removed = 0;
    for (const filename of b.filenames?.length ? b.filenames : [b.filename].filter(Boolean)) {
      const file = h.filePath('output', sub, filename);
      if (!fs.existsSync(file) || !AUDIO.test(file)) continue;
      fs.rmSync(file, { maxRetries: 10, retryDelay: 200, recursive: true });   // a track just played stays open for a moment
      fs.rmSync(h.metaFile(file), { force: true });
      removed++;
    }
    return { ok: true, removed };
  }
  const file = h.filePath('output', sub, b.filename ?? '');
  if (!b.filename || !fs.existsSync(file)) return { ok: false, error: 'file not found' };
  const meta = name === 'save_meta' ? b.meta ?? {} : { v: 1, ...h.readJson(h.metaFile(file), {}), ...b.patch };
  fs.writeFileSync(h.metaFile(file), JSON.stringify(meta));
  if (b.patch && 'favorite' in b.patch) {
    const set = favorites();
    set[b.patch.favorite === true ? 'add' : 'delete'](b.filename);
    save('favorites_music', { items: [...set] });
  }
  if (name === 'save_meta' || ['title', 'lyrics', 'caption', 'captionBrief', 'coverImage'].some((k) => k in (b.patch ?? {}))) await tagFile(file, meta);
  return { ok: true, filename: b.filename };
}
