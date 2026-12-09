// The cloud (RunningHub) backend of this server. Used by serve.mjs and by the Vite dev server.
//   GET/POST /aos/cloud/mode    {mode: "local" | "cloud"}  - which backend the whole server uses (never switched by itself)
//   GET/POST /aos/cloud/files   {names: {kind: [..]}}      - model file names the user added for RunningHub
//                               {modelsDir, check}        - the local model folder, and which names RunningHub has (free)
// In "cloud" mode the ComfyUI routes are answered here (llm.mjs, comfy.mjs) instead of being forwarded.
import { spawn } from 'node:child_process';
import { load, save, dir } from './store.mjs';
import { checkModels, seedvr2Names } from './models.mjs';
import { llmRoute } from './llm.mjs';
import { searchModels } from './search.mjs';
export { setLocalComfy } from './local.mjs';
import { localAlive } from './local.mjs';
import { comfyRoute, acceptSocket, modelLists } from './comfy.mjs';

const MAX_BODY = 64 * 1024 * 1024;
const RH_PAGES = {
  recharge: 'https://www.runninghub.ai/ko/vip-rights/9',
  subscribe: 'https://www.runninghub.ai/ko/vip-rights/2?defaultPlan=year_top&trackSource=nav_pricing',
};
/** only ever called with one of the fixed addresses above; no shell */
function openInBrowser(url) {
  const [exe, args] = process.platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(exe, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}
// Keys are shared by the apps that use this folder, the backend switch is not: each app that copies this file sets its own name.
const MODE_FILE = 'backend_web';
// A computer that has never had a ComfyUI (a first install, RunningHub only) cannot run locally: whatever is saved, it is RunningHub.
// "Never" = no probe of this server's ComfyUI has ever answered; once one has, the saved choice is honoured again.
let comfySeen = !!load('comfy_seen').seen, comfyDown = false;
async function probeComfy() {
  const alive = await localAlive();
  comfyDown = !alive;
  if (alive && !comfySeen) { comfySeen = true; save('comfy_seen', { seen: true }); }
}
setTimeout(() => { probeComfy(); setInterval(probeComfy, 5000).unref(); }, 1500).unref();
const noLocal = () => !comfySeen && comfyDown;
export const cloudMode = () => load(MODE_FILE).mode === 'cloud' || noLocal();

function send(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw new Error('request is too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
/** another web page must not be able to change settings or spend points through the visitor's browser */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
/** keys and the points-spending switch can only be changed on this computer (the server is also reachable over LAN / tunnel) */
const onThisPc = (req) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '');

/** true when the request was answered here */
export async function handleCloud(req, res) {
  const p = new URL(req.url, 'http://x').pathname;
  // the desktop app has no browser window of its own: open one of the two RunningHub pages on this computer
  if (p === '/aos/open' && req.method === 'POST') {
    const url = sameOrigin(req) && onThisPc(req) && String(req.headers['content-type'] ?? '').includes('application/json') && RH_PAGES[(await readJson(req).catch(() => ({}))).page];
    if (url) openInBrowser(url);
    return send(res, url ? 200 : 403, { ok: !!url }), true;
  }
  const isMode = p === '/aos/cloud/mode';
  const isFiles = p === '/aos/cloud/files';
  if (p === '/aos/cloud/seedvr2' && req.method === 'GET') {
    try { send(res, 200, { ok: true, ...await seedvr2Names() }); }
    catch (e) { send(res, 200, { ok: false, error: e.message }); }
    return true;
  }
  if (p === '/aos/cloud/models/search' && req.method === 'GET') {
    const u = new URL(req.url, 'http://x').searchParams;
    try { send(res, 200, { ok: true, ...await searchModels({ type: u.get('type'), q: u.get('q') ?? '', page: u.get('page') ?? 1 }) }); }
    catch (e) { send(res, 200, { ok: false, error: e.message }); }
    return true;
  }
  if (!isMode && !isFiles && !cloudMode()) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) {
    send(res, 403, { ok: false, error: 'request refused' });
    return true;
  }
  // is this computer's ComfyUI there? (the green-dot items are locked without it)
  if (p === '/aos/cloud/local') return send(res, 200, { alive: await localAlive() }), true;
  const route = !isMode && !isFiles ? llmRoute(req.method, p) : null;
  if (!isMode && !isFiles && !route) return comfyRoute(req, res);
  try {
    if (req.method === 'POST' && !String(req.headers['content-type'] ?? '').includes('application/json')) return send(res, 403, { ok: false, error: 'request refused' }), true;
    const body = req.method === 'POST' ? await readJson(req) : {};
    if (req.method === 'POST' && (isMode || body.openrouter_key != null || body.modelsDir != null) && !onThisPc(req)) {
      send(res, 403, { ok: false, error: 'Only on the computer that runs the server (open it as localhost).' });
      return true;
    }
    if (isMode) {
      if (req.method === 'POST' && body.mode !== 'cloud' && noLocal()) return send(res, 200, { ok: false, error: 'There is no ComfyUI on this computer, so only RunningHub can be used.' }), true;
      if (req.method === 'POST') save(MODE_FILE, { mode: body.mode === 'cloud' ? 'cloud' : 'local' });
      send(res, 200, { ok: true, mode: cloudMode() ? 'cloud' : 'local' });
    } else if (isFiles) {
      if (body.modelsDir != null) save('rh_models_dir', { dir: String(body.modelsDir).trim() });
      if (body.names) {
        const names = Object.entries(body.names ?? {}).filter(([k, v]) => Object.hasOwn(modelLists(), k) && Array.isArray(v));
        save('rh_names', Object.fromEntries(names.map(([k, v]) => [k, v.map((x) => String(x).trim()).filter(Boolean)])));
      }
      const check = body.check ? await checkModels(!!body.refresh) : undefined;
      send(res, 200, { ok: true, names: load('rh_names'), missing: Object.values(load('rh_check').seen ?? {}).flatMap((v) => Object.keys(v).filter((n) => v[n] === false)), kinds: Object.keys(modelLists()), folder: dir(), modelsDir: load('rh_models_dir').dir ?? '', check });
    } else send(res, 200, await route(body, new URL(req.url, 'http://x').searchParams));
  } catch (e) {
    send(res, 200, { ok: false, error: e.message });
  }
  return true;
}

/** the websocket: true when it was taken over here */
export function handleCloudUpgrade(req, socket) {
  if (!cloudMode() || new URL(req.url, 'http://x').pathname !== '/ws') return false;
  acceptSocket(req, socket);
  return true;
}
