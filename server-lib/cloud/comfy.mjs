// RunningHub mode: this server answers the ComfyUI / node-pack routes the image tools call, so the screens need no
// changes. Files live in <cloud dir>/files/{input,output}; generation goes through runninghub.mjs.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { load, save, dir } from './store.mjs';
import { createRunningHub, KNOWN_NAMES } from './runninghub.mjs';
import { h3Route } from './h3.mjs';
import { RH_LOCAL, localReason, localAlive, localFile, objectInfo, expandAssets, runLocal, forward, scanFaces } from './local.mjs';
import { musicRoute } from './music.mjs';
import { foundNames, typedNames, recheckIfStale, seedvr2Problem } from './models.mjs';

const catalog = JSON.parse(fs.readFileSync(new URL('./data/rh_models.json', import.meta.url), 'utf8'));
const paths = JSON.parse(fs.readFileSync(new URL('../../comfy_paths.json', import.meta.url), 'utf8'));
export const comfyPaths = [...paths.paths, ...(paths.originPreserved ?? [])];
export const NEEDS_LOCAL = 'Needs the local server (not available with the RunningHub backend).';

/** route prefix of each image tool -> [family in the catalog, gallery key, default output folder] */
const TOOLS = {
  z_image_turbo: ['zimage', 'zimage', 'one_z-image'], flux_klein: ['klein', 'klein', 'one_flux2-klein'], krea2_one: ['krea2', 'krea2', 'one_krea2'],
  sdxl_one: ['sdxl', 'sdxl_one', 'one_sdxl'], qwen2511_one: ['qwen2511', 'qwen2511', 'one_qwen2511'], qwenimage21_one: ['qwen21', 'qwen21', 'one_qwen21'],
  ideogram46_one: ['ideogram46', 'ideogram46', 'one_ideogram46'],
  anima_one: ['anima', 'anima', 'one_anima'], moss_one: ['moss', 'moss', 'one_moss'],
  minimax_h3_one: ['h3', 'minimax_h3', 'one_minimax_h3'],
  upscale_one: ['upscale', 'upscale', 'one_upscale'],
};

const SAMPLERS = ['euler', 'euler_ancestral', 'heun', 'dpm_2', 'dpmpp_2m', 'dpmpp_2m_sde', 'dpmpp_3m_sde', 'er_sde', 'res_multistep', 'uni_pc', 'jkass_quality'];

export class Reply extends Error {
  constructor(body, status = 200) { super('reply'); this.body = body; this.status = status; }
}

// ── files ───────────────────────────────────────────────────────────────────
const rootOf = (type) => path.join(dir(), 'files', type === 'input' || type === 'temp' ? type : 'output');
function filePath(type, subfolder = '', filename = '') {
  const root = path.resolve(rootOf(type));
  const p = path.resolve(root, String(subfolder), String(filename));
  if (p !== root && !p.startsWith(root + path.sep)) throw new Reply({ ok: false, error: 'invalid path' }, 400);
  return p;
}
/** "sub/name.png [output]" as a graph names an input file */
function annotated(name) {
  const m = /^(.*?)(?: \[(input|output|temp)\])?$/.exec(String(name));
  return filePath(m[2] || 'input', '', m[1]);
}
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.flac': 'audio/flac', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.m4a': 'audio/mp4' };
const metaFile = (file) => `${file}.meta.json`;
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };

function walk(folder, out = []) {
  let list = [];
  try { list = fs.readdirSync(folder, { withFileTypes: true }); } catch { return out; }
  for (const e of list) {
    const p = path.join(folder, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
function listImages(type, q, favorites = new Set()) {
  const offset = Math.max(0, Number(q.get('offset')) || 0);
  const limit = Math.min(Math.max(1, Number(q.get('limit')) || 20), 200);
  const root = path.resolve(rootOf(type));
  let files = walk(filePath(type, q.get('subfolder') ?? '')).filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
  if (q.get('favonly') === '1') files = files.filter((f) => favorites.has(path.basename(f)));
  const items = files.map((f) => ({ f, mtime: fs.statSync(f).mtimeMs / 1000 })).sort((a, b) => b.mtime - a.mtime);
  return {
    total: items.length, offset, limit,
    images: items.slice(offset, offset + limit).map(({ f, mtime }) => {
      const subfolder = path.relative(root, path.dirname(f)).replaceAll('\\', '/');
      const filename = path.basename(f);
      return { filename, subfolder, mtime, key: `${subfolder}/${filename}`, has_meta: fs.existsSync(metaFile(f)), favorite: favorites.has(filename) };
    }),
  };
}

// ── models ──────────────────────────────────────────────────────────────────
export function modelLists() {
  const added = typedNames();
  const found = foundNames();
  recheckIfStale();
  const kinds = ['diffusion_models', 'checkpoints', 'text_encoders', 'vaes', 'loras', 'model_patches', 'face_detectors', 'upscale_models', 'controlnets'];
  return Object.fromEntries(kinds.map((k) => [k, [...new Set([...(catalog.lists[k] ?? []), ...(added[k] ?? []), ...(found[k] ?? [])])]]));
}

// ── model choice ────────────────────────────────────────────────────────────
const MODEL_INPUT = /^(unet_name|clip_name\d?|vae_name|ckpt_name|lora_name|model_name|control_net_name)$/;
const base = (v) => path.posix.basename(String(v ?? '').split(path.win32.sep).join('/'));
/** why this graph must not be sent: a model that was not chosen, or one RunningHub does not have. Nothing is swapped. */
export function modelProblem(graph) {
  const known = new Set([...Object.values(catalog.lists).flat(), ...Object.values(typedNames()).flat(), ...Object.values(foundNames()).flat(), ...Object.keys(KNOWN_NAMES)].map(base));
  for (const node of Object.values(graph)) {
    if (/^SeedVR2Load(DiT|VAE)Model$/.test(node?.class_type)) continue;   // asked of RunningHub itself (seedvr2Problem)
    for (const [key, value] of Object.entries(node?.inputs ?? {})) {
      if (!(MODEL_INPUT.test(key) || (node.class_type === 'ModelPatchLoader' && key === 'name')) || Array.isArray(value)) continue;
      const name = base(value);
      if (!name || name === 'none') return `설정에서 H3 모델을 선택하세요 (${node.class_type} · ${key})`;
      if (!known.has(name)) return `RunningHub에 없는 모델입니다: ${name}. 모델 설정에서 🔎 RunningHub로 골라 주세요.`;
    }
  }
  return '';
}

// ── jobs ────────────────────────────────────────────────────────────────────
const jobs = new Map();     // prompt_id -> job
const sockets = new Map();  // clientId -> Set<socket>
let counter = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function frame(text) {
  const data = Buffer.from(text);
  const n = data.length;
  const head = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : Buffer.alloc(10);
  if (n >= 65536) { head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, data]);
}
function emit(clientId, type, data) {
  for (const s of sockets.get(clientId) ?? []) s.write(frame(JSON.stringify({ type, data })));
}
/** the /ws upgrade, spoken just far enough to push events to the page */
export function acceptSocket(req, socket) {
  const key = req.headers['sec-websocket-key'];
  const origin = req.headers.origin;
  let same = !origin;
  try { same ||= new URL(origin).host === req.headers.host; } catch { /* bad origin */ }
  if (!key || !same) return socket.destroy();
  const accept = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const id = new URL(req.url, 'http://x').searchParams.get('clientId') ?? '';
  if (!sockets.has(id)) sockets.set(id, new Set());
  sockets.get(id).add(socket);
  const drop = () => { sockets.get(id)?.delete(socket); socket.destroy(); };
  socket.on('data', (d) => { if ((d[0] & 15) === 8) drop(); });
  socket.on('error', drop);
  socket.on('close', drop);
}

function client(instanceType = '') {
  const c = load('runninghub');
  return createRunningHub({
    apiKey: c.apiKey, workflowId: c.workflowId, instanceType, outputDir: rootOf('output'),
    ...(process.env.AOS_RUNNINGHUB_URL ? { host: process.env.AOS_RUNNINGHUB_URL } : {}),
    // a file the asset library copied sits in the local ComfyUI's input folder
    readInput: async (name) => {
      try { return await readCloudInput(name); } catch (e) {
        const data = await localFile(path.posix.basename(name), path.posix.dirname(name) === '.' ? '' : path.posix.dirname(name));
        if (!data) throw e;
        return { data, filename: path.posix.basename(name) };
      }
    },
  });
}
async function readCloudInput(name) {
  const file = annotated(name);
  if (!fs.existsSync(file)) throw new Error(`input file not found: ${name}`);
  return { data: fs.readFileSync(file), filename: path.basename(file) };
}

async function runJob(job) {
  const done = (type, extra) => {
    job.finished = true;
    emit(job.clientId, type, { prompt_id: job.id, ...extra });
  };
  try {
    emit(job.clientId, 'execution_start', { prompt_id: job.id });
    if (job.local) {
      job.state = 'LOCAL';
      const outputs = await runLocal(job, { readInput: readCloudInput, rootOf, emit: (type, data) => emit(job.clientId, type, data) });
      if (!outputs) return done('execution_interrupted');
      job.outputs = outputs;
      for (const [node, output] of Object.entries(outputs)) emit(job.clientId, 'executed', { prompt_id: job.id, node, output });
      return done('execution_success');
    }
    const rh = client(job.instanceType);   // 48GB only when H3 asked for it
    const graph = await expandAssets(job.graph, rootOf('input'));
    let task;
    for (;;) {
      if (job.cancelled) return done('execution_interrupted');
      try { job.state = 'QUEUED'; task = await rh.submit(graph); break; }
      catch (e) { if (e.code !== 421) throw e; job.state = 'SLOTS'; await sleep(10_000); }   // every task slot is busy: wait, then try again
    }
    job.taskId = task.taskId;
    let asked;
    const cancel = () => (asked ??= rh.cancel(task.taskId).catch((e) => ({ ok: false, error: e.message })).then((c) => {
      console.log(`[runninghub] task ${task.taskId} cancel:`, c.ok ? 'accepted' : c.error);
      return c.ok || /NOT_FOUND/.test(String(c.error)) ? '' : c.error || '응답 없음';
    }));
    job.send = cancel;   // Stop cancels at once
    const stop = async () => {
      const refused = await cancel();
      if (refused) throw new Error(`RunningHub 취소 실패: ${refused}\n작업이 계속 돌면 과금됩니다. 작업 번호 ${task.taskId}`);
      return done('execution_interrupted');
    };
    let failures = 0, gone = 0;
    for (;;) {
      if (job.cancelled) return await stop();
      await sleep(5000);
      let r;
      try { r = await rh.poll(task); failures = 0; }
      catch (e) { if (++failures < 6) continue; await cancel(); throw e; }   // giving up: it must not run on and be charged
      if (r.code === 807 && ++gone > 2) throw new Error('RunningHub에서 취소됐거나 만료된 작업입니다');
      if (r.state === 'RUNNING') job.started ??= Date.now();
      job.state = r.state;
      if (r.state === 'FAILED') throw new Error(r.error || 'the RunningHub task failed');
      if (r.state !== 'SUCCESS') continue;
      job.outputs = r.byNode;
      job.cost = r.cost;
      console.log(`[runninghub] task ${task.taskId} done`, r.cost);
      if (!Object.keys(r.byNode).length) throw new Error('RunningHub finished but returned no file');
      for (const [node, output] of Object.entries(r.byNode)) emit(job.clientId, 'executed', { prompt_id: job.id, node, output });
      return done('execution_success');
    }
  } catch (e) {
    job.error = e.message;
    console.log('[runninghub]', e.message);
    // no money / no membership: the page shows where to fix it
    if (/\b(416|801|436)\b|NOT_ENOUGH_WALLET|APIKEY_UNSUPPORTED_FREE_USER|TASK_USER_EXCLAPI_REQUIRED/.test(e.message)) lastPay = { at: Date.now(), error: e.message };
    done('execution_error', { exception_message: e.message });
  }
}

const history = (job) => ({
  prompt: [job.number, job.id, job.graph, {}, []],
  outputs: job.outputs ?? {},
  status: { status_str: job.error ? 'error' : 'success', completed: !job.error, messages: job.error ? [['execution_error', { exception_message: job.error }]] : [] },
});
const active = () => [...jobs.values()].filter((j) => !j.finished);
let lastPay;

// ── routes ──────────────────────────────────────────────────────────────────
async function body(req, limit = 64 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Reply({ ok: false, error: 'request is too large' }, 413);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
const jsonBody = async (req) => { try { return JSON.parse((await body(req)).toString('utf8') || '{}'); } catch (e) { if (e instanceof Reply) throw e; return {}; } };

function sendFile(req, res, file) {
  let stat;
  try { stat = fs.statSync(file); if (!stat.isFile()) throw 0; } catch { res.writeHead(404); return res.end(); }
  const headers = { 'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache' };
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
    if (start > end) { res.writeHead(416, { 'content-range': `bytes */${stat.size}` }); return res.end(); }
    res.writeHead(206, { ...headers, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${stat.size}` });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'content-length': stat.size });
  return fs.createReadStream(file).pipe(res);
}

async function toolRoute(req, q, prefix, name) {
  const [family, key, folder] = TOOLS[prefix];
  const favorites = () => new Set(load(`favorites_${key}`).items ?? []);
  const post = req.method === 'POST';
  if (name === 'models') return modelLists();
  // Klein builds its graph from the node pack's templates (copied to data/klein)
  const template = prefix === 'flux_klein' && /^workflow_(t2i|i2i|edit|inpaint|outpaint|faceswap|remove_bg)$/.exec(name);
  if (template) return readJson(new URL(`./data/klein/${template[1]}_workflow.json`, import.meta.url), null);
  // no model is filled in here: the user picks every one (the built-in names are only choices in the lists)
  if (name === 'config' && !post) return { save_subfolder: folder, ...load(`config_${key}`) };
  if (name === 'config') { save(`config_${key}`, await jsonBody(req)); return { ok: true }; }
  if (name === 'gallery') return listImages('output', new URLSearchParams([...q, ['subfolder', q.get('subfolder') || folder]]), favorites());
  if (name === 'lora_triggers') return { ok: false, triggers: [] };
  if (name === 'bgremoval_models' || name === 'seedvr2_models') return { models: [] };
  if (name === 'set_last_image' || name === 'free_memory') return { ok: true };
  if (name === 'meta') {
    const meta = readJson(metaFile(filePath('output', q.get('subfolder') ?? '', q.get('filename') ?? '')), null);
    return meta ? { ok: true, meta } : { ok: false, error: 'no metadata' };
  }
  if (!post) return null;
  if (!['save_meta', 'update_meta', 'delete', 'copy_to_input'].includes(name)) return null;
  const b = await jsonBody(req);
  const file = filePath(b.type ?? 'output', b.subfolder ?? '', b.filename ?? '');
  if (!b.filename || !fs.existsSync(file)) return { ok: false, error: 'file not found' };
  if (name === 'save_meta') fs.writeFileSync(metaFile(file), JSON.stringify(b.meta ?? {}));
  if (name === 'update_meta') {
    fs.writeFileSync(metaFile(file), JSON.stringify({ ...readJson(metaFile(file), {}), ...b.patch }));
    if (b.patch && 'favorite' in b.patch) {
      const set = favorites();
      set[b.patch.favorite === true ? 'add' : 'delete'](b.filename);
      save(`favorites_${key}`, { items: [...set] });
    }
  }
  if (name === 'delete') { fs.rmSync(file); fs.rmSync(metaFile(file), { force: true }); }
  if (name === 'copy_to_input') {
    const filename = `${family}_${Date.now()}_${path.basename(file)}`;
    fs.mkdirSync(rootOf('input'), { recursive: true });
    fs.copyFileSync(file, filePath('input', '', filename));
    return { ok: true, filename };
  }
  return { ok: true, filename: b.filename };
}

async function shared(req, q, p) {
  const post = req.method === 'POST';
  if (p === '/tj_shared/input_gallery') return listImages('input', q);
  if (p === '/tj_shared/output_gallery') return listImages('output', q);
  if (p === '/tj_shared/gallery_folders') {
    const root = path.resolve(rootOf(q.get('root') === 'input' ? 'input' : 'output'));
    const folders = [...new Set(walk(root).map((f) => path.relative(root, path.dirname(f)).replaceAll('\\', '/')).filter(Boolean))].sort();
    return { folders };
  }
  if (p === '/tj_shared/input_exists' && post) {
    const b = await jsonBody(req);
    return { missing: (b.names ?? []).filter((n) => typeof n === 'string' && n && (path.basename(n) !== n || !fs.existsSync(filePath('input', '', n)))) };
  }
  if (p === '/tj_shared/sensitive_media') {
    let items = new Set(load('sensitive_media').items ?? []);
    if (!post) return { ok: true, items: [...items].sort() };
    const b = await jsonBody(req);
    if (Array.isArray(b.add)) b.add.forEach((k) => items.add(k));
    else if (Array.isArray(b.items)) items = new Set(b.items);
    else if (b.key) items[b.on ? 'add' : 'delete'](b.key);
    save('sensitive_media', { items: [...items] });
    return { ok: true, items: [...items].sort() };
  }
  if (p === '/tj_shared/prompt_history') {
    const b = post ? await jsonBody(req) : {};
    const node = String(post ? b.node : q.get('node')).toLowerCase();
    if (!/^[a-z0-9_]{1,40}$/.test(node)) throw new Reply({ ok: false, error: 'bad node' }, 400);
    let items = load(`history_${node}`).items ?? [];
    if (!post) return { ok: true, items };
    const text = String(b.text ?? '').trim().slice(0, 60000);
    if (b.action === 'add' && text) items = [{ id: crypto.randomUUID().slice(0, 12), text, ko: String(b.ko ?? ''), mode: String(b.mode ?? ''), t: Math.floor(Date.now() / 1000) }, ...items.filter((i) => i.text !== text)];
    if (b.action === 'delete') items = items.filter((i) => !(b.ids ?? []).includes(i.id));
    if (b.action === 'clear') items = [];
    items = items.slice(0, Math.max(1, Math.min(1000, Number(b.max) || 50)));
    save(`history_${node}`, { items });
    return { ok: true, items };
  }
  return null;
}

/** answers a ComfyUI-side request in RunningHub mode; false = not a ComfyUI path (the app itself) */
export async function comfyRoute(req, res) {
  const url = new URL(req.url, 'http://x');
  const q = url.searchParams;
  let p = url.pathname;
  if (!comfyPaths.some((x) => p === x || p.startsWith(`${x}/`))) return false;
  if (p.startsWith('/api/')) p = p.slice(4);
  const send = (code, value) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(value));
  };
  try {
    const post = req.method === 'POST';
    if (p === '/view' || p === '/tj_shared/thumb') {
      sendFile(req, res, filePath(q.get('type') || 'output', q.get('subfolder') ?? '', q.get('filename') ?? ''));
      return true;
    }
    if (p === '/prompt' && post) {
      const b = await jsonBody(req);
      if (!b.prompt) return send(400, { error: { message: 'no graph' } }), true;
      // a ComfyUI-native LLM graph must not become a paid RunningHub task
      if (Object.values(b.prompt).some((n) => n?.class_type === 'TextGenerate')) return send(400, { error: { message: 'ComfyUI TextGenerate needs the local server. Choose Open Router or Connect Custom in Settings > LLM.' } }), true;
      // only this computer can run it: the whole job goes to the local ComfyUI (no points)
      const why = localReason(b.prompt);
      if (why && !(await localAlive())) return send(400, { error: { message: why } }), true;
      if (!why) {
        const problem = modelProblem(b.prompt) || await seedvr2Problem(b.prompt).catch(() => '');
        if (problem) return send(400, { error: { message: problem } }), true;
        const c = load('runninghub');
        if (!c.apiKey || !c.workflowId) return send(400, { error: { message: 'Set the RunningHub API key and workflow ID first.' } }), true;
      }
      const job = { id: crypto.randomUUID(), number: ++counter, clientId: b.client_id ?? '', graph: b.prompt, local: !!why, instanceType: b.instanceType === 'plus' ? 'plus' : '' };
      jobs.set(job.id, job);
      if (jobs.size > 200) jobs.delete(jobs.keys().next().value);
      send(200, { prompt_id: job.id, number: job.number, node_errors: {} });
      runJob(job);
      return true;
    }
    if (p === '/queue') return send(200, { rh_pay: lastPay, queue_running: active().map((j) => [j.number, j.id, {}, { rh_state: j.state, rh_seconds: j.started ? Math.floor((Date.now() - j.started) / 1000) : 0 }, []]), queue_pending: [] }), true;
    if (p === '/interrupt' && post) {
      const b = await jsonBody(req);
      const job = b.prompt_id ? jobs.get(b.prompt_id) : active().at(-1);   // only the one task the user stopped
      if (job) { job.cancelled = true; job.send?.(); }
      return send(200, {}), true;
    }
    if (p === '/history' || p.startsWith('/history/')) {
      const id = p.slice('/history/'.length);
      const list = [...jobs.values()].filter((j) => j.finished && (!id || j.id === id));
      return send(200, Object.fromEntries(list.map((j) => [j.id, history(j)]))), true;
    }
    if (p === '/upload/image' || p === '/upload/mask') {
      const form = await new Response(await body(req), { headers: { 'content-type': req.headers['content-type'] } }).formData();
      const file = form.get('image');
      const type = form.get('type') || 'input';
      const subfolder = String(form.get('subfolder') ?? '');
      let name = path.basename(file.name || 'upload.png');
      const data = Buffer.from(await file.arrayBuffer());
      const folder = filePath(type, subfolder);
      fs.mkdirSync(folder, { recursive: true });
      const ext = path.extname(name);
      for (let i = 1; form.get('overwrite') !== 'true' && fs.existsSync(path.join(folder, name)) && !fs.readFileSync(path.join(folder, name)).equals(data); i++) {
        name = `${path.basename(file.name || 'upload.png', ext)} (${i})${ext}`;
      }
      fs.writeFileSync(filePath(type, subfolder, name), data);
      return send(200, { name, subfolder, type }), true;
    }
    if (p === '/free') return send(200, {}), true;
    // the Music settings read the sampler names from here
    if (p === '/object_info/KSamplerSelect') return send(200, { KSamplerSelect: { input: { required: { sampler_name: [SAMPLERS] } } } }), true;
    if (p.startsWith('/object_info')) {
      const node = decodeURIComponent(p.split('/')[2] ?? '');
      return send(200, RH_LOCAL.test(node) ? await objectInfo(node) : {}), true;
    }
    if (p === '/h3_facerefine/scan') {
      if (!(await localAlive())) return send(200, { error: 'Pick Faces needs the ComfyUI on this computer.' }), true;
      return send(200, await scanFaces(await jsonBody(req), readCloudInput)), true;
    }
    // the asset library and the RefMod files live in the local ComfyUI
    if (/^\/(tj_node|refmods)(\/|$)/.test(p)) return forward(req, res), true;
    // the same settings block as with a ComfyUI, kept in this server's own file; the key is never sent back
    if (p === '/tj_studio_one/runninghub/account') {
      const key = load('runninghub').apiKey;
      if (!key) return send(200, { ok: false, error: 'no API key' }), true;
      try {
        const r = await fetch((process.env.AOS_RUNNINGHUB_URL || 'https://www.runninghub.ai') + '/uc/openapi/accountStatus', {
          method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ apikey: key }), signal: AbortSignal.timeout(30_000) });
        const d = await r.json();
        return send(200, { ok: d.code === 0, coins: d.data?.remainPoint ?? d.data?.remainCoins, type: d.data?.apiType ?? '', error: d.code === 0 ? '' : `${d.code} ${d.msg}` }), true;
      } catch (e) { return send(200, { ok: false, error: e.cause?.code ?? e.message }), true; }
    }
    if (p === '/tj_studio_one/runninghub/config') {
      if (post) {
        if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')) return send(403, { error: 'Only on the computer that runs the server (open it as localhost).' }), true;
        const b = await jsonBody(req);
        const patch = Object.fromEntries(['workflowId'].filter((k) => k in b).map((k) => [k, String(b[k]).trim()]));
        if (String(b.apiKey ?? '').trim()) patch.apiKey = String(b.apiKey).trim();
        save('runninghub', patch);
      }
      const c = load('runninghub');
      return send(200, { hasKey: !!c.apiKey, workflowId: c.workflowId ?? '' }), true;
    }
    if (p === '/tj_studio_one/runninghub/check' && post) return send(200, { local: localReason((await jsonBody(req)).graph ?? {}) }), true;
    const [, prefix, name, action] = p.split('/');
    const helpers = { Reply, dir, rootOf, filePath, walk, readJson, metaFile, jsonBody, listImages, sendFile, modelLists };
    if (prefix === 'minimax_h3_one') {
      const a = await h3Route(req, res, q, name, helpers, action);
      if (a) return a === true ? true : (send(200, a), true);
    }
    if (prefix === 'music_one') {
      const a = await musicRoute(req, res, q, p.slice('/music_one/'.length), helpers);
      if (a) return a === true ? true : (send(200, a), true);
    }
    const answer = Object.hasOwn(TOOLS, prefix) ? await toolRoute(req, q, prefix, name) : await shared(req, q, p);
    if (answer) return send(200, answer), true;
    console.log('[runninghub] not available:', req.method, p);
    send(503, { ok: false, error: NEEDS_LOCAL });
  } catch (e) {
    if (e instanceof Reply) send(e.status, e.body);
    else { console.log('[runninghub]', req.method, p, e.message); send(500, { ok: false, error: e.message }); }
  }
  return true;
}
