// api.ts — Ideogram 4.6 server calls (node web/ideogram46/api_ideogram46.js, API="/ideogram46_one").
import { comfyApi, queuePrompt as comfyQueue } from "../qwen21/comfyClient";
import { rhMaybe, rhDone } from "../../shared/rhScreen";
import { API, SUBFOLDER } from "./core";

export { uploadImage, viewUrl, outputViewUrl, interrupt, freeMemory, getQueueStatus } from "../qwen21/api";

async function json(path: string, opts?: RequestInit) {
  const r = await comfyApi.fetchApi(path, opts);
  if (!r.ok) throw new Error(`${path} → ${r.status}`);
  return r.json();
}
const post = (path: string, body: any) => json(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export async function getModels(): Promise<any> { try { return await json(`${API}/models`); } catch { return {}; } }
export async function getConfig(): Promise<any> { try { return await json(`${API}/config`); } catch { return {}; } }
export async function saveConfig(patch: any) { await post(`${API}/config`, patch).catch(() => {}); }
export async function getLoraTriggers(name: string) { return json(`${API}/lora_triggers?name=${encodeURIComponent(name)}`); }

export async function getGallery({ offset = 0, limit = 48, subfolder = SUBFOLDER, favonly = false } = {}) {
  try { return await json(`${API}/gallery?offset=${offset}&limit=${limit}&subfolder=${encodeURIComponent(subfolder)}&favonly=${favonly ? 1 : 0}`); }
  catch { return { images: [], total: 0 }; }
}
export async function updateImageMeta(filename: string, subfolder: string, patch: any) { await post(`${API}/update_meta`, { filename, subfolder, patch }).catch(() => {}); }
export async function deleteImage(filename: string, subfolder: string) { await post(`${API}/delete`, { filename, subfolder }).catch(() => {}); }
export async function openImageFolder(filename: string, subfolder: string) { await post(`${API}/open_folder`, { filename, subfolder }).catch(() => {}); }
export async function copyOutputToInput(filename: string, subfolder: string, type = "output"): Promise<string> {
  const d = await post(`${API}/copy_to_input`, { filename, subfolder: subfolder || "", type });
  if (!d.ok) throw new Error(d.error || "copy failed");
  return d.filename;
}
export async function loadMeta(filename: string, subfolder: string): Promise<any> {
  try { const d = await json(`${API}/meta?filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(subfolder || "")}`); return d.ok ? d.meta : null; }
  catch { return null; }
}
export async function saveMeta(filename: string, subfolder: string, meta: any) { await post(`${API}/save_meta`, { filename, subfolder: subfolder || "", meta }).catch(() => {}); }

/** The generation graph: through the screen's RunningHub switch, else this computer. */
export async function generateGraph(graph: any, onProgress: (v: number, m: number) => void) {
  const rh = await rhMaybe(graph, "ideogram46");
  if (rh) return rh;
  try { return await comfyQueue(graph, { local: true, onProgress }); } finally { rhDone("ideogram46"); }
}

/** Runs an enhance graph (one PreviewAny output) on this computer and returns its text. */
export async function queueText(graph: any): Promise<string> {
  const done = await comfyQueue(graph, { local: true });
  const text = done.byNode["IG:text"]?.text?.[0];
  if (!text) throw new Error("Magic Prompt returned no text");
  return text;
}
