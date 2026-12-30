// llmSettingsStore.ts — the image tools' LLM panel settings (backend, models, Connect Custom
// URL/model/context, Vision Task, Model Format, …) live on the SERVER (/tj_shared/llm_settings),
// so every browser and origin — the node and this web twin — sees the same ones.
// localStorage (`tj_studio_one_llm_settings`) is only a synchronous read cache of that copy:
// it is refreshed from the server before any panel is built (the top-level await below), and
// every save is pushed back. The server never holds an API key.
// Port of the node's web/shared/llm_panel.js (node 8290b40).
import { getComfyBase } from "./comfyBase";

const LS_KEY = "tj_studio_one_llm_settings";

// credentials: "include" — external access is behind Cloudflare Access (see comfyBase.ts).
const fetchApi = (path: string, opts?: RequestInit) => fetch(`${getComfyBase()}${path}`, { ...opts, credentials: "include" });

function readLLMSettings(): any {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}"); } catch { return {}; }
}

// A panel's copy of the settings is taken when the panel is built; writing all of it back later would put old values over
// what another tool, page or tab saved since (a model or backend that was just changed). So a copy handed out here records
// the keys assigned to it, and saveLLMSettings() saves only those.
const dirtyKeys = new WeakMap<object, Set<string>>();
const targets = new WeakMap<object, any>();
export function trackLLM<T extends object>(base: T): T {
  const dirty = new Set<string>();
  const p = new Proxy(base, { set(t: any, k, v) { t[k] = v; dirty.add(String(k)); return true; } });
  dirtyKeys.set(p, dirty);
  targets.set(p, base);
  return p;
}

/** Fills in values the user did not choose (defaults) without marking them as changed, so they are never saved over the stored ones. */
export function seedLLM(p: object, values: Record<string, any>) {
  Object.assign(targets.get(p) ?? p, values);
}

/** Re-reads the stored settings into a copy from loadLLMSettings() without marking anything as changed — for a panel that
 *  stays mounted while another panel (Settings) saves. Keys the copy changed but has not saved yet are kept. */
export function reloadLLMSettings(p: object) {
  const t = targets.get(p);
  if (!t) return;
  const dirty = dirtyKeys.get(p);
  const s = readLLMSettings();
  for (const k of Object.keys(s)) if (!dirty?.has(k)) t[k] = s[k];
}

export function loadLLMSettings(): any {
  return trackLLM(readLLMSettings());
}

let _pushTimer: number | undefined;
let _pushPending: Record<string, any> = {};
// Only the keys that were just changed go to the server (it merges them). Sending this browser's whole cached copy let a page
// that had been open for a while put an old value (e.g. the mmproj file) back over what was saved from another page or tab.
function pushLLMSettings(patch: any) {
  Object.assign(_pushPending, patch);
  clearTimeout(_pushTimer);
  _pushTimer = window.setTimeout(() => {
    const body = _pushPending; _pushPending = {};
    fetchApi("/tj_shared/llm_settings", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: body }),
    }).catch(() => {});
  }, 300);
}

export function saveLLMSettings(patch: any) {
  const dirty = dirtyKeys.get(patch);
  if (dirty) {
    const only: Record<string, any> = {};
    for (const k of dirty) only[k] = patch[k];
    dirty.clear();
    patch = only;
  }
  if (!Object.keys(patch).length) return;
  const s = readLLMSettings();
  Object.assign(s, patch);
  try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch {}
  pushLLMSettings(patch);
}

// True once the server's copy has arrived. Until then nothing may be filled in and saved by itself: an empty local copy
// would put values nobody chose over the saved ones.
let _synced = false;
export const llmSynced = () => _synced;
async function syncLLMSettingsFromServer(limit = 0): Promise<boolean> {
  try {
    const ctl = new AbortController();
    const timer = limit ? window.setTimeout(() => ctl.abort(), limit) : undefined;
    const r = await fetchApi("/tj_shared/llm_settings", { signal: ctl.signal, cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);   // the page's own server answers for a ComfyUI that is not running
    const d = await r.json();
    clearTimeout(timer);
    const server = d.settings || {};
    const local = readLLMSettings();
    // a change made here that is still on its way to the server wins over the copy just read
    if (Object.keys(server).length) { try { localStorage.setItem(LS_KEY, JSON.stringify({ ...local, ...server, ..._pushPending })); } catch {} }
    else if (Object.keys(local).length) pushLLMSettings(local);   // first run: adopt what this browser had
    _synced = true;
  } catch { /* server unreachable: keep the local copy */ }
  return _synced;
}
// The page waits 3 seconds at most. A server that is still busy (or not running yet) is asked again in the background.
export const whenLLMSynced: Promise<void> = (await syncLLMSettingsFromServer(3000)) ? Promise.resolve() : (async () => {
  while (!(await syncLLMSettingsFromServer())) await new Promise((r) => setTimeout(r, 5000));
})();
