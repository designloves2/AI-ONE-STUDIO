// Which model files RunningHub has (port of the node pack's runninghub_backend.py `_missing_on_rh`).
// RunningHub gives no model list, but its validation says "value not in list" per file. Every graph sent here is
// invalid on purpose (a loader wired into SaveImage), so nothing runs and nothing is charged. Never add a valid
// output node to it. Nothing is selected for the user: found names only become choices in the lists.
import fs from 'node:fs';
import path from 'node:path';
import { load, save } from './store.mjs';

// list kind -> [the loader RunningHub validates the name with, its input, the local model folders of that kind]
const CHECK = {
  diffusion_models: ['WanVideoModelLoader', 'model', ['diffusion_models', 'unet']], // its UNETLoader does not check
  text_encoders: ['CLIPLoader', 'clip_name', ['text_encoders', 'clip']],
  vaes: ['VAELoader', 'vae_name', ['vae']],
  loras: ['LoraLoaderModelOnly', 'lora_name', ['loras']],
  upscale_models: ['UpscaleModelLoader', 'model_name', ['upscale_models']],
};
const EXT = /\.(safetensors|pth|pt|ckpt)$/i;
const DAY = 86_400_000;

async function post(route, body) {
  const host = process.env.AOS_RUNNINGHUB_URL || 'https://www.runninghub.ai';
  const key = load('runninghub').apiKey;
  const r = await fetch(host + route, {
    method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ apiKey: key, ...body }), signal: AbortSignal.timeout(300_000),
  });
  return r.json();
}

/** -> the set of names RunningHub does not have */
async function missingOf(kind, names) {
  const [loader, field] = CHECK[kind];
  const graph = {};
  names.forEach((name, i) => {
    graph[String(2 * i + 1)] = { class_type: loader, inputs: { [field]: name } };
    graph[String(2 * i + 2)] = { class_type: 'SaveImage', inputs: { filename_prefix: 'x', images: [String(2 * i + 1), 0] } };
  });
  const res = await post('/task/openapi/create', { workflowId: load('runninghub').workflowId, workflow: JSON.stringify(graph) });
  if (res.code === 0) { // must never happen; do not leave a task running
    await post('/task/openapi/cancel', { taskId: String(res.data?.taskId) });
    throw new Error('RunningHub accepted the check graph (cancelled)');
  }
  const text = String(res.msg);
  const errors = text.includes('{') ? JSON.parse(text.slice(text.indexOf('{'))).node_errors : null;
  if (!errors || !Object.keys(errors).length) throw new Error(`RunningHub: ${res.code} ${text.slice(0, 200)}`);
  return new Set(Object.values(errors).flatMap((n) => n.errors ?? [])
    .filter((e) => e.type === 'value_not_in_list' && e.extra_info?.input_name === field).map((e) => e.extra_info.received_value));
}

const base = (v) => String(v).trim().replaceAll('\\', '/').split('/').pop();

function localNames(root, folders) {
  return folders.flatMap((f) => {
    try { return fs.readdirSync(path.join(root, f), { recursive: true }).map(base).filter((n) => EXT.test(n)); }
    catch { return []; }
  });
}

/** names found on RunningHub, per kind */
export function foundNames() {
  const seen = load('rh_check').seen ?? {};
  return Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, Object.keys(v).filter((n) => v[n])]));
}

/** the typed names, without those RunningHub was found not to have (they stay in the input box, just not choosable) */
export function typedNames() {
  const seen = load('rh_check').seen ?? {};
  return Object.fromEntries(Object.entries(load('rh_names')).map(([k, v]) => [k, v.filter((n) => seen[k]?.[base(n)] !== false)]));
}

let running = null;
/** asks about the local files and the typed names not asked about yet; everything again after a day (or refresh) */
export function checkModels(refresh = false) {
  running ??= (async () => {
    const cfg = load('runninghub');
    if (!cfg.apiKey || !cfg.workflowId) return { ok: false, error: 'RunningHub API key / workflow id is not set' };
    const cache = load('rh_check');
    const stale = refresh || Date.now() - (cache.full ?? 0) > DAY;
    const seen = stale ? {} : cache.seen ?? {};
    // one folder per line: models can be spread over several drives
    const roots = String(load('rh_models_dir').dir ?? '').split(/[\n;]/).map((r) => r.trim()).filter(Boolean);
    const added = load('rh_names');
    let error = '';
    try {
      for (const [kind, [, , folders]] of Object.entries(CHECK)) {
        seen[kind] ??= {};
        const names = [...roots.flatMap((root) => localNames(root, folders)), ...(added[kind] ?? []).map(base)];
        const fresh = [...new Set(names)].filter((n) => n && !Object.hasOwn(seen[kind], n)).sort();
        for (let i = 0; i < fresh.length; i += 250) {
          const part = fresh.slice(i, i + 250);
          const missing = await missingOf(kind, part);
          for (const n of part) seen[kind][n] = !missing.has(n);
        }
      }
    } catch (e) { error = e.message; }
    // a failed full check must not throw away what was known
    const kept = error && stale ? Object.fromEntries(Object.keys(CHECK).map((k) => [k, { ...cache.seen?.[k], ...seen[k] }])) : seen;
    save('rh_check', { full: error ? cache.full ?? 0 : stale ? Date.now() : cache.full, seen: kept });
    const all = Object.values(kept).flatMap((v) => Object.values(v));
    // for the names the user typed: true / false, or null when this kind cannot be checked
    const typed = Object.entries(added).flatMap(([kind, list]) => list.map((n) => ({ kind, name: n, found: kept[kind]?.[base(n)] ?? null })));
    return { ok: !error, error, checked: all.length, found: all.filter(Boolean).length, typed };
  })().finally(() => { running = null; });
  return running;
}

/** the once-a-day re-check, in the background, only after the user has run one */
export function recheckIfStale() {
  const full = load('rh_check').full;
  if (full && Date.now() - full > DAY) checkModels().catch(() => {});
}
