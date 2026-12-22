// thinkingSetting.ts - the one "Thinking" switch for every LLM call of every tool (prompt writing, picture analysis, translation,
// MusicMaker). Off by default. It lives in the shared server setting as `llama_thinking` (translateConfig.ts), where it began as
// the translation switch; the server reads it for the calls it makes, thinkingOn() is for graphs built in the page.
// Port of ComfyUI-TJ_NODE_STUDIO_ONE/web/shared/thinking_setting.js (node v1.101.0).
import { getTranslateConfig, loadTranslateConfig, onTranslateConfig, setTranslateConfig } from "./translateConfig";

export async function thinkingOn(): Promise<boolean> { await loadTranslateConfig(); return !!getTranslateConfig().llama_thinking; }

const TIP = "Off: the model answers at once. On: it reasons first - slower, and it needs more output tokens. "
  + "Used by every LLM call in every node. Some models cannot turn thinking off.";

/** "Thinking" label + select. Saves at once and follows a change made in any other tool. */
export function thinkingRow(): HTMLElement {
  const row = document.createElement("label");
  row.dataset.tjThinking = "1";
  row.title = TIP;
  row.style.cssText = "display:flex;flex-direction:column;gap:4px;font-size:11px;color:#ddd";
  const name = document.createElement("span");
  name.textContent = "Thinking (all LLM calls, every node)";
  const sel = document.createElement("select");
  sel.style.cssText = "width:100%;box-sizing:border-box;padding:6px;font-size:12px;border-radius:6px;border:1px solid #444;background:#1a1a1a;color:#ddd;font-family:inherit";
  for (const [v, text] of [["off", "Off (answer at once)"], ["on", "On (model default)"]]) {
    const o = document.createElement("option"); o.value = v; o.textContent = text; sel.appendChild(o);
  }
  const show = () => { sel.value = getTranslateConfig().llama_thinking ? "on" : "off"; };
  show();
  loadTranslateConfig().then(show);
  onTranslateConfig(show);
  sel.addEventListener("change", () => setTranslateConfig({ llama_thinking: sel.value === "on" }));
  row.append(name, sel);
  return row;
}
