// The local ComfyUI beside the RunningHub backend (node SPEC_RELAY_V1_76_0): a job only this computer can run is run
// there, the asset library / RefMod routes are forwarded to it, and its result files are copied into the cloud gallery.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { adaptGraph, RunningHubError } from './runninghub.mjs';
import { longFetch } from './longfetch.mjs';

/** node classes only a local ComfyUI has (what a screen may offer in RunningHub mode only when it is installed here) */
export const RH_LOCAL = /^(TJ_H3_|TJ_H3Reference$|TJLatentUpscaleTiledMP$|TJ_SkinRetouch$|TJ_MotionSmooth$|TJ_FilmGrain$|ReCaVSR|TaoMate|CodecOPSD|Krea2EfficientEdit$|MiniMaxH3RefMod|TJ_NODE_Krea2UnetLoaderGGUF$|ApplyMiniMaxH3FirstBlockCache$|H3SparseAttention$)/;

let target = () => ({ url: 'http://127.0.0.1:8188', headers: {} });
/** serve.mjs / vite.config.ts say where their ComfyUI is */
export function setLocalComfy(fn) { target = fn; }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isLink = (v) => Array.isArray(v) && v.length === 2 && typeof v[0] === 'string';

async function call(route, init = {}, timeout = 60_000) {
  const t = target();
  return fetch(new URL(route, t.url), { ...init, headers: { ...(t.headers ?? {}), ...(init.headers ?? {}) }, signal: AbortSignal.timeout(timeout) });
}
const getJson = async (route, timeout = 8000) => { try { const r = await call(route, {}, timeout); return r.ok ? await r.json() : null; } catch { return null; } };
const postJson = (route, body, timeout) => call(route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, timeout);

export const localAlive = async () => !!(await getJson('/system_stats', 4000))?.system;
export const objectInfo = async (name) => (await getJson(`/object_info/${encodeURIComponent(name)}`)) ?? {};
export const localAvailability = async () => (await getJson('/minimax_h3_one/node_availability', 15_000))?.available ?? {};

const LOOPBACK = ['127.0.0.1', 'localhost', '[::1]'];
const onThisPc = (url) => { try { return LOOPBACK.includes(new URL(url).hostname); } catch { return false; } };
/** An LLM request for a server on this computer goes through the node pack while its Basalt switch is on, so Basalt can leave or take
 *  the GPU for it (node v1.102.0). -> the pack's answer, or null = call `base` directly: it is on another computer, ComfyUI is closed or
 *  elsewhere, the switch is off, or the pack does not have `route`. */
export async function viaPack(base, route, body, timeoutMs = 290_000) {
  if (!onThisPc(base) || !onThisPc(target().url) || !(await getJson('/tj_shared/basalt'))?.enabled) return null;
  let r;
  const t = target();
  try { r = await longFetch(new URL(route, t.url).href, { method: 'POST', headers: { ...(t.headers ?? {}), 'content-type': 'application/json', 'X-TJ-Node': '1' }, body: JSON.stringify(body) }, timeoutMs); }
  catch (e) { throw new Error(`the local ComfyUI did not answer the LLM request: ${e.name === 'TimeoutError' ? `timed out after ${timeoutMs / 1000}s` : e.cause?.code ?? e.message}`); }
  if (r.status === 404 || r.status === 405) return null;
  const d = await r.json().catch(() => null);
  if (!d?.ok) throw new Error(d?.error ?? `the local ComfyUI answered HTTP ${r.status}`);
  return d;
}

/** "" = RunningHub can run this graph; otherwise why not. The same rules as the send conversion. */
export function localReason(graph) {
  const g = structuredClone(graph);
  // turned into plain files at submit
  for (const node of Object.values(g)) if (node.class_type === 'TJ_H3Reference') node.class_type = 'MiniMaxH3ReferenceToVideo';
  try { adaptGraph(g); return ''; } catch (e) { if (e instanceof RunningHubError) return e.message; throw e; }
}

/** the bytes of a file in the local ComfyUI, or null */
export async function localFile(filename, subfolder = '', type = 'input') {
  try {
    const r = await call(`/view?${new URLSearchParams({ filename, subfolder, type })}`, {}, 900_000);
    return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
  } catch { return null; }
}

/** Asset Library references -> plain files + the core node (the node pack does it with the library's own loader). */
export async function expandAssets(graph, inputDir) {
  if (!Object.values(graph).some((n) => n.class_type === 'TJ_H3Reference')) return graph;
  let r;
  try { r = await postJson('/tj_studio_one/runninghub/expand', { graph }, 900_000); }
  catch { throw new RunningHubError('에셋 라이브러리 참조에는 이 PC의 ComfyUI가 켜져 있어야 합니다.'); }
  const d = await r.json().catch(() => null);
  if (!d?.ok) throw new RunningHubError(d?.error ?? '에셋 라이브러리 참조를 바꾸지 못했습니다. 원노드 팩을 업데이트하고 ComfyUI를 다시 시작하세요.');
  for (const node of Object.values(d.graph)) {
    for (const v of Object.values(node.inputs)) {
      if (typeof v !== 'string' || !/^rh_asset_[0-9a-f]+\.(png|mp4|flac)$/.test(v)) continue;
      const data = await localFile(v);
      if (!data) throw new RunningHubError(`input file not found: ${v}`);
      fs.mkdirSync(inputDir, { recursive: true });
      fs.writeFileSync(path.join(inputDir, v), data);
    }
  }
  return d.graph;
}

// inputs that name a file in ComfyUI's input folder
const FILE_INPUTS = { LoadImage: 'image', LoadImageMask: 'image', LoadAudio: 'audio', LoadVideo: 'file', VHS_LoadVideo: 'video', VHS_LoadVideoFFmpeg: 'video', H3FaceSelect: 'video' };

async function prepare(source, readInput) {
  const graph = structuredClone(source);
  const info = new Map();
  const sent = new Map();
  // the name of our copy in the local input folder (each file is sent once)
  const copy = async (name) => {
    if (!sent.has(name)) {
      let file;
      try { file = await readInput(name); } catch { sent.set(name, name); }   // already in the local input folder
      if (file) {
        const form = new FormData();
        form.set('image', new Blob([file.data]), file.filename);
        form.set('type', 'input');
        const r = await call('/upload/image', { method: 'POST', body: form }, 900_000);
        if (!r.ok) throw new Error(`could not copy ${name} to the local ComfyUI (HTTP ${r.status})`);
        const d = await r.json();
        sent.set(name, d.subfolder ? `${d.subfolder}/${d.name}` : d.name);
      }
    }
    return sent.get(name);
  };
  for (const node of Object.values(graph)) {
    // the screens list RunningHub's flat file names; the same file here may sit in a sub folder
    for (const [key, value] of Object.entries(node.inputs)) {
      if (typeof value !== 'string' || !/\.(safetensors|pth|pt|gguf|ckpt)$/i.test(value)) continue;
      if (!info.has(node.class_type)) info.set(node.class_type, (await objectInfo(node.class_type))[node.class_type]?.input ?? {});
      const spec = info.get(node.class_type);
      const field = spec.required?.[key] ?? spec.optional?.[key];
      const list = Array.isArray(field?.[0]) ? field[0] : field?.[1]?.options;
      if (!list || list.includes(value)) continue;
      const base = (v) => String(v).replaceAll('\\', '/').split('/').pop();
      const same = list.filter((n) => base(n) === base(value));
      if (same.length === 1) node.inputs[key] = same[0];
    }
    const field = FILE_INPUTS[node.class_type];
    const name = field && node.inputs[field];
    if (typeof name === 'string' && name) node.inputs[field] = await copy(name);
    if (node.class_type === 'TJ_MultiImageLoader') {   // names its files in a JSON list
      let list;
      try { list = JSON.parse(node.inputs.image_paths_json); } catch { /* left as it is */ }
      if (!Array.isArray(list)) continue;
      // a full path or anything that is not a name stays as it is
      for (const [i, v] of list.entries()) if (typeof v === 'string' && v && !/^([\\/]|[a-z]:)/i.test(v)) list[i] = await copy(v);
      node.inputs.image_paths_json = JSON.stringify(list);
    }
  }
  return graph;
}

/** Pick Faces: the clip sits in the cloud input folder, so hand the local ComfyUI a copy and let it scan that */
export async function scanFaces(body, readInput) {
  let file;
  try { file = await readInput(body.video); } catch { /* already in the local input folder */ }
  if (file) {
    const form = new FormData();
    form.set('image', new Blob([file.data]), file.filename);
    form.set('type', 'input');
    form.set('overwrite', 'true');
    const r = await call('/upload/image', { method: 'POST', body: form }, 900_000);
    if (!r.ok) return { error: `could not copy the clip to the local ComfyUI (HTTP ${r.status})` };
    const d = await r.json();
    body = { ...body, video: d.subfolder ? `${d.subfolder}/${d.name}` : d.name };
  }
  const r = await postJson('/h3_facerefine/scan', body, 900_000);
  return (await r.json().catch(() => null)) ?? { error: `face scan failed (HTTP ${r.status})` };
}

/** copy one result into the cloud folders, never overwriting a different file -> the entry the page gets */
async function keep(item, rootOf) {
  const data = await localFile(item.filename, item.subfolder ?? '', item.type ?? 'output');
  if (!data) return item;
  const root = path.resolve(rootOf(item.type));
  const folder = path.resolve(root, item.subfolder ?? '');
  if (folder !== root && !folder.startsWith(root + path.sep)) throw new Error('bad output folder');
  fs.mkdirSync(folder, { recursive: true });
  const ext = path.extname(item.filename);
  const stem = path.basename(item.filename, ext);
  let name = path.basename(item.filename);
  for (let i = 1; fs.existsSync(path.join(folder, name)) && !fs.readFileSync(path.join(folder, name)).equals(data); i++) name = `${stem} (${i})${ext}`;
  fs.writeFileSync(path.join(folder, name), data);
  return { ...item, filename: name };
}

/** the local ComfyUI's progress events, passed on under our prompt id */
function relay(clientId, ids, emit) {
  if (typeof WebSocket !== 'function') return null;
  try {
    const ws = new WebSocket(`${target().url.replace(/^http/, 'ws').replace(/\/$/, '')}/ws?clientId=${clientId}`);
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (/^(executed|execution_|status)/.test(m.type)) return;   // the result is reported after the files are copied
      if (m.type === 'tj_local_llm_idle') return;   // this socket closes with the job, so the page's line would never be taken away
      if (m.data?.prompt_id && m.data.prompt_id !== ids.local) return;
      emit(m.type, m.data?.prompt_id ? { ...m.data, prompt_id: ids.own } : m.data);
    };
    ws.onerror = () => {};
    return ws;
  } catch { return null; }
}

/** runs job.graph on the local ComfyUI -> outputs keyed by node id, or null when the user stopped it */
export async function runLocal(job, { readInput, rootOf, emit }) {
  const clientId = crypto.randomUUID();
  const ids = { own: job.id, local: null };
  const graph = await prepare(job.graph, readInput);
  if (job.cancelled) return null;
  const ws = relay(clientId, ids, emit);
  try {
    // X-TJ-Node: a local Basalt LLM leaves the GPU for this job (node v1.102.0); jobs that go to RunningHub never get here
    const r = await call('/prompt', { method: 'POST', headers: { 'content-type': 'application/json', 'X-TJ-Node': '1' }, body: JSON.stringify({ prompt: graph, client_id: clientId }) }, 120_000);
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.prompt_id) throw new Error(`local ComfyUI: ${d.error?.message ?? r.status} ${JSON.stringify(d.node_errors ?? {}).slice(0, 1500)}`);
    ids.local = d.prompt_id;
    job.started = Date.now();
    let misses = 0;
    for (;;) {
      if (job.cancelled) {
        // only our own prompt: others share this ComfyUI
        await postJson('/queue', { delete: [d.prompt_id] }).catch(() => {});
        const q = await getJson('/queue');
        if (q?.queue_running?.some((x) => x[1] === d.prompt_id)) await postJson('/interrupt', { prompt_id: d.prompt_id }).catch(() => {});
        return null;
      }
      await sleep(2000);
      const h = await getJson(`/history/${d.prompt_id}`, 15_000);
      if (!h) { if (++misses > 150) throw new Error('the local ComfyUI stopped answering'); continue; }
      misses = 0;
      const done = h[d.prompt_id];
      if (!done) continue;
      if (done.status?.status_str === 'error') {
        const why = done.status.messages?.find((m) => m[0] === 'execution_error')?.[1];
        throw new Error(why?.exception_message ?? 'the local run failed (see the ComfyUI console)');
      }
      const outputs = {};
      for (const [node, output] of Object.entries(done.outputs ?? {})) {
        outputs[node] = {};
        for (const [key, list] of Object.entries(output)) {
          outputs[node][key] = Array.isArray(list)
            ? await Promise.all(list.map((x) => (x && typeof x === 'object' && x.filename ? keep(x, rootOf) : x)))
            : list;
        }
      }
      return outputs;
    }
  } finally { ws?.close(); }
}

/** forwards a request as it is (asset library, RefMod files). The cross-site check was already done by the caller. */
export function forward(req, res) {
  const t = target();
  const url = new URL(t.url);
  const headers = { ...req.headers, ...(t.headers ?? {}), host: url.host };
  if (headers.origin) headers.origin = url.origin;
  if (headers.referer) headers.referer = `${url.origin}/`;
  const up = (url.protocol === 'https:' ? https : http).request(
    { host: url.hostname, port: url.port || (url.protocol === 'https:' ? 443 : 80), path: req.url, method: req.method, headers },
    (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); },
  );
  up.on('error', () => {
    if (!res.headersSent) res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: '이 PC의 ComfyUI가 켜져 있어야 합니다.' }));
  });
  req.pipe(up);
}
