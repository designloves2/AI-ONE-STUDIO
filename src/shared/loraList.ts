// loraList.ts — LoRA pickers that follow the LoRA folder.
// Every LoRA dropdown used to get its list once (when the tool opened or Settings loaded), so a LoRA added
// to the folder afterwards stayed invisible until a reload. loraSelect() asks ComfyUI for the current list
// when the pointer enters the picker or it gets focus (before the dropdown opens), at most once per few seconds
// for all pickers together, and only rebuilds the options when the list really changed.
import { getComfyBase } from "./comfyBase";
import { searchableSelect, type SearchableSelectHandle } from "./ui";
import { addRhSearch } from "./rhModelSearch";

const FRESH_MS = 3000;
let cached: string[] | null = null;
let fetchedAt = 0;
let inflight: Promise<string[]> | null = null;

/** The current LoRA file names (the same list as LoraLoader's lora_name). Empty list when ComfyUI cannot be reached. */
export function fetchLoraNames(force = false): Promise<string[]> {
  if (!force && cached && Date.now() - fetchedAt < FRESH_MS) return Promise.resolve(cached);
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const r = await fetch(`${getComfyBase()}/object_info/LoraLoaderModelOnly`, { credentials: "include", cache: "no-store" });
      const d = await r.json();
      const spec = d?.LoraLoaderModelOnly?.input?.required?.lora_name;
      const list = Array.isArray(spec?.[0]) ? spec[0] : Array.isArray(spec?.[1]?.options) ? spec[1].options : null;
      if (Array.isArray(list)) { cached = list.filter((n: any) => typeof n === "string"); fetchedAt = Date.now(); }
    } catch { /* keep the last list */ }
    return cached || [];
  })().finally(() => { inflight = null; });
  return inflight;
}

/** Runs `refresh` when the pointer enters `target` or it gets focus. */
export function refreshOnApproach(target: HTMLElement, refresh: () => void) {
  target.addEventListener("pointerenter", refresh);
  target.addEventListener("focusin", refresh);
}

/** searchableSelect for LoRA names; re-reads the LoRA folder on approach. `onList` gets each new list. */
export function loraSelect(options: string[], value: string, onChange: (v: string) => void, onList?: (names: string[]) => void, runningHub = true): SearchableSelectHandle {
  // runningHub false: a tool the node does not connect to RunningHub (LTX 2.5) gets no 🔎 button
  const base = searchableSelect(options, value, onChange);
  const h = runningHub ? addRhSearch(base, "LORA", onChange, "", value) : base;
  const keepNone = options.includes("none");
  let shown = options.join("\n");
  refreshOnApproach(h.el, () => {
    fetchLoraNames().then((names) => {
      if (!names.length) return;
      const list = [...(keepNone ? ["none"] : []), ...names.filter((n) => n && n !== "none")];
      const cur = h.value;
      if (cur && !list.includes(cur)) list.push(cur);   // keep a saved name that is gone from the folder visible
      const key = list.join("\n");
      if (key === shown) return;                       // unchanged: never rebuild an open dropdown
      shown = key;
      h.setOptions(list);
      onList?.(names);
    });
  });
  return h;
}
