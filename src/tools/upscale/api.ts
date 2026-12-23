// api.ts — REST calls of the UPSCALE tab (/upscale_one, served by the node pack).
import { comfyApi } from "../krea2/comfyClient";
import { createRunner } from "../../shared/comfyRun";
import type { GalleryImage } from "../krea2/api";
import { API, SUBFOLDER } from "./core";

export { uploadImage, viewUrl, outputViewUrl, getSeedVR2Models } from "../krea2/api";
export const { queuePrompt, interrupt } = createRunner("upscale", comfyApi);

async function jsonFetch(path: string, opts?: RequestInit) {
  const r = await comfyApi.fetchApi(path, opts);
  if (!r.ok) throw new Error(`${path} → ${r.status}`);
  return r.json();
}
const post = (path: string, body: any) =>
  jsonFetch(`${API}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const q = (filename: string, subfolder: string) => `filename=${encodeURIComponent(filename)}&subfolder=${encodeURIComponent(subfolder || "")}`;

export async function getGallery(opts: { offset?: number; limit?: number; subfolder?: string; favonly?: boolean } = {}): Promise<{ images: GalleryImage[]; total: number }> {
  const { offset = 0, limit = 48, subfolder = SUBFOLDER, favonly = false } = opts;
  try {
    return await jsonFetch(`${API}/gallery?offset=${offset}&limit=${limit}&subfolder=${encodeURIComponent(subfolder)}&favonly=${favonly ? 1 : 0}`);
  } catch {
    return { images: [], total: 0 };
  }
}
export async function updateImageMeta(filename: string, subfolder: string, patch: any): Promise<void> {
  await post("/update_meta", { filename, subfolder, patch }).catch(() => {});
}
export async function deleteImage(filename: string, subfolder: string): Promise<void> {
  await post("/delete", { filename, subfolder }).catch(() => {});
}
export async function openImageFolder(filename: string, subfolder: string): Promise<void> {
  await post("/open_folder", { filename, subfolder }).catch(() => {});
}
export async function loadMeta(filename: string, subfolder: string): Promise<any> {
  try {
    const d = await jsonFetch(`${API}/meta?${q(filename, subfolder)}`);
    return d && d.ok ? d.meta : null;
  } catch {
    return null;
  }
}
export async function saveMeta(filename: string, subfolder: string, meta: any): Promise<void> {
  await post("/save_meta", { filename, subfolder, meta }).catch(() => {});
}
export async function copyOutputToInput(filename: string, subfolder: string, type = "output"): Promise<string> {
  const d = await post("/copy_to_input", { filename, subfolder: subfolder || "", type });
  if (!d.ok) throw new Error(d.error || "copy failed");
  return d.filename;
}
