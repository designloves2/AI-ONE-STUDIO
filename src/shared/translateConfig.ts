// translateConfig.ts — the one Korean <-> English model setting every tool shares.
// Port of ComfyUI-TJ_NODE_STUDIO_ONE/web/shared/translate_config.js (node v1.49.0).
//
// It lives on the server (config_translate.json), not in a tool: any tool can change it and the server pushes the
// new value to every open page ("tj_translate_config"), so all tools see the same setting at the same moment.
// `llama_thinking` / `thinking_effort` are the Thinking setting of ALL LLM calls, not only of translation (thinkingSetting.ts).
// translateLlm() is the `llm(system, user) => text` function bilingual.ts needs.
import { tjPath, tjHeaders } from "./tjMark";
import { isVertexProxy, translateInTurn } from "./gpuGate";
import { isCloud } from "./cloudMode";
import { getComfyBase } from "./comfyBase";
import { comfyFetch, onComfyMessage } from "./comfySocket";
import { writeBriefNative } from "../tools/minimax_h3/api";
import { setTranslationsFirst, type LlmFn } from "./bilingual";
import { onBasalt } from "./basaltSetting";
import { OR_MODEL_MISSING_TRANSLATE } from "./orModelGuard";
import { isNativeModel, nativeModelMessage } from "./llmModels";

export interface TranslateConfig {
  backend: "native" | "openrouter" | "llamagguf" | "custom";
  native_clip: string; or_model: string; llama_model: string;
  llama_n_ctx: number; llama_max_tokens: number; llama_thinking: boolean; thinking_effort: string;
  custom_base: string; custom_model: string; custom_ctx: number;
}

const DEFAULTS: TranslateConfig = {
  backend: "native", native_clip: "", or_model: "", llama_model: "",
  llama_n_ctx: 16000, llama_max_tokens: 4096, llama_thinking: false, thinking_effort: "",
  custom_base: "", custom_model: "", custom_ctx: 0,
};

let cfg: TranslateConfig = { ...DEFAULTS };
let loaded: Promise<TranslateConfig> | null = null;
const listeners = new Set<(c: TranslateConfig) => void>();
const notify = () => listeners.forEach((fn) => { try { fn(cfg); } catch (e) { console.warn("[translate] listener:", e); } });

// the server pushes this whenever any tool saves the setting
onComfyMessage("tj_translate_config", (data) => { cfg = { ...DEFAULTS, ...(data || {}) }; notify(); });

// Translating on Basalt: a generation is sent after the translations, or they would wait until it is over and Basalt has loaded again.
setTranslationsFirst(() => cfg.backend === "custom" && onBasalt(cfg.custom_base));

/** The current setting (what the last load or push said). */
export function getTranslateConfig(): TranslateConfig { return cfg; }

/** The translation model, for thinkingRow(). */
export const translateModels = () => [cfg.backend === "openrouter" ? { backend: "openrouter", model: cfg.or_model }
  : { backend: cfg.backend, role: "translate", base_url: cfg.custom_base, model: cfg.custom_model }];

/** Load it from the server once (later calls reuse the first answer). */
export function loadTranslateConfig(): Promise<TranslateConfig> {
  if (!loaded) {
    loaded = comfyFetch("/tj_shared/translate_config").then((r) => r.json())
      .then((d) => { cfg = { ...DEFAULTS, ...d }; notify(); return cfg; })
      .catch(() => cfg);
  }
  return loaded;
}

/** Call `fn(cfg)` whenever the setting changes (from this tool or any other). Returns an unsubscribe function. */
export function onTranslateConfig(fn: (c: TranslateConfig) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

/** Save a change: shown here at once, stored on the server, pushed to every other tool. */
export async function setTranslateConfig(patch: Partial<TranslateConfig>) {
  cfg = { ...cfg, ...patch };
  notify();
  try {
    const r = await comfyFetch("/tj_shared/translate_config", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
    });
    const d = await r.json();
    if (d?.config) { cfg = { ...DEFAULTS, ...d.config }; notify(); }
  } catch (e) { console.warn("[translate] save failed:", e); }
}

/** `(system, user) => text` for the shared translate backend. (A browser fetch has no 60 s limit, so a slow local model just waits.) */
export function translateLlm(): LlmFn {
  return async (system, user) => {
    await loadTranslateConfig();
    const c = cfg;
    if (c.backend === "native") {
      if (!isNativeModel(c.native_clip)) throw new Error(nativeModelMessage("Translation LLM"));
      return writeBriefNative(c.native_clip, system, user);
    }
    if (c.backend === "openrouter" && !String(c.or_model || "").trim()) throw new Error(OR_MODEL_MISSING_TRANSLATE);
    // RunningHub mode: never wait for ever, but longer than the app server does (a model that thinks may take 600 s)
    const limit = c.llama_thinking ? 660 : 300;
    const call = async () => {
      try {
        return await (await comfyFetch(tjPath("/tj_shared/translate_llm"), {
          method: "POST", headers: tjHeaders(), body: JSON.stringify({ system, user }),
          signal: isCloud() ? AbortSignal.timeout(limit * 1000) : undefined,
        })).json();
      } catch (e: any) {
        if (e?.name === "TimeoutError") throw new Error(`Translate failed: no answer within ${limit} seconds.`);
        throw e;
      }
    };
    // OpenRouter and the Vertex proxy do not use this GPU; the other backends wait for their turn (gpuGate.ts)
    const free = isCloud() || c.backend === "openrouter" || (c.backend === "custom" && (await isVertexProxy(getComfyBase(), (c as any).custom_base)));
    const d: any = free ? await call() : await translateInTurn(getComfyBase(), call);
    if (!d.ok) throw new Error(d.error || "Translate failed");
    return d.text;
  };
}
