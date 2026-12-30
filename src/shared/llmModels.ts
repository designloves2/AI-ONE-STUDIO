// llmModels.ts — the one place every LLM / Translation settings panel reads its local model lists from (/tj_studio_one/llm/models).
// The server scans the folders on every request, so the answer is kept for 3 seconds only: a file added while the page
// is open shows up the next time a panel is looked at.
// Port of ComfyUI-TJ_NODE_STUDIO_ONE/web/shared/llm_models.js (node v1.101.4) + fillLocalModels' `fill` and modelMissing from llm_panel.js.
import { getComfyBase } from "./comfyBase";
import { OR_MODEL_MISSING } from "./orModelGuard";

export interface LlmModelLists {
  ok?: boolean; error?: string; local_available?: boolean;
  gguf: string[]; mmproj: string[]; text_encoders: string[];
  [k: string]: any;
}

const GAP = 3000;
let last: LlmModelLists | null = null, at = 0, pending: Promise<LlmModelLists> | null = null;

/** The current lists. `{ ok: false }` without an `error` = the server has not answered yet (not the same as "not installed"). */
export async function llmModels(): Promise<LlmModelLists> {
  if (last && Date.now() - at < GAP) return last;
  if (!pending) pending = (async () => {
    try {
      const r = await fetch(`${getComfyBase()}/tj_studio_one/llm/models`, { credentials: "include", cache: "no-store" });
      const d = await r.json();
      if (!Array.isArray(d.gguf) && !Array.isArray(d.text_encoders)) throw new Error("no model lists");   // the page's own server answering for a ComfyUI that is not running
      last = d; at = Date.now();
    } catch { /* server busy: keep the previous lists */ }
    pending = null;
    return last || { ok: false, gguf: [], mmproj: [], text_encoders: [] };
  })();
  return pending;
}

// ComfyUI Native loads its model with CLIPLoader: safetensors only. GGUF files belong to the Local GGUF backend.
export const isNativeModel = (name?: string) => /\.safetensors$/i.test(String(name || ""));
export const nativeModels = (list?: string[]) => (list || []).filter(isNativeModel);
export const ggufModels = (list?: string[]) => (list || []).filter((m) => /\.gguf$/i.test(m));
export const nativeModelMessage = (where = "LLM") => `ComfyUI Native 모델이 선택되지 않았습니다. 설정 > ${where} 에서 safetensors 모델을 선택하세요.`;
const GGUF_MODEL_MISSING = "Local GGUF 모델이 선택되지 않았습니다. 설정 > LLM 에서 모델을 선택하거나 백엔드를 OpenRouter / Connect Custom 으로 바꾸세요.";

/** Why the chosen backend cannot run yet (no model picked), or "" when it can. */
export function modelMissing(l: any, role: "text" | "vision"): string {
  const b = l["backend_" + role] || l.backend || "custom";
  if (b === "openrouter") return String(l["or_model_" + role] || l.or_model || "").trim() ? "" : OR_MODEL_MISSING;
  if (b === "comfy") return isNativeModel(l.text_encoder_name) ? "" : nativeModelMessage("LLM");
  if (b === "custom") return "";
  return l.gguf_model ? "" : GGUF_MODEL_MISSING;
}

// Select options for a model box: nothing chosen, or a chosen file that is gone, shows as such instead of as the first file.
export const noModelText = (list: string[]) => (list.length ? "— choose a model —" : "— no model file found —");
export const modelChoices = (list: string[], value?: string): (string | { value: string; label: string })[] =>
  list.includes(value || "") ? list : [{ value: "", label: noModelText(list) }, ...list];
export const chosen = (list: string[], value?: string) => (list.includes(value || "") ? value! : "");

/** Fills a model box. A choice that is not in the list (none yet, a removed file, a GGUF under ComfyUI Native) shows
 *  "choose a model": no model is ever picked for the user. */
export function fillModelSelect(sel: HTMLSelectElement, list: string[], value?: string) {
  const add = (v: string, text: string) => { const o = document.createElement("option"); o.value = v; o.textContent = text; sel.appendChild(o); };
  sel.innerHTML = "";
  if (!list.includes(value || "")) add("", noModelText(list));
  list.forEach((m) => add(m, m));
  sel.value = chosen(list, value);
}
/** Shows `value` in a box that is already filled (a pick made in another box or panel). */
export function showModel(sel: HTMLSelectElement, value?: string) {
  const has = (v: string) => [...sel.options].some((o) => o.value === v);
  if (has(value || "")) sel.value = value || "";
  else if (has("")) sel.value = "";
}

const signature = (d: LlmModelLists) => JSON.stringify([d.gguf, d.mmproj, d.text_encoders]);

/** Calls apply(lists) when the model folders changed: checked when `el` comes into view, when the window gets focus back
 *  and when the mouse enters `el`. Nothing happens while the lists are the same, so an open dropdown is left alone. */
export function watchLLMModels(el: HTMLElement, apply: (d: LlmModelLists) => void) {
  let sig: string | null = null, shown = false, seen = false;
  llmModels().then((d) => { if (sig === null) sig = signature(d); });
  const look = async () => {
    if (el.isConnected) seen = true;
    else { if (seen) stop(); return; }
    if (!shown) return;
    const d = await llmModels(), now = signature(d);
    if (sig !== null && now !== sig) { sig = now; apply(d); } else sig = now;
  };
  const io = new IntersectionObserver((entries) => {
    const now = entries[entries.length - 1].isIntersecting;
    if (now && !shown) { shown = true; look(); }
    shown = now;
  });
  const stop = () => { io.disconnect(); window.removeEventListener("focus", look); };
  io.observe(el);
  window.addEventListener("focus", look);
  el.addEventListener("pointerenter", look);
}
