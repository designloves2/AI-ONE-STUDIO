// promptHeader.ts — two buttons of the main PROMPT header of the image tools: "✨ Prompt Enhance" (left of Refine) and
// "⌨️ Save Prompt" (right of Prompt Edit, saves into Prompt Preset). Port of node web/shared/prompt_header.js (v1.68.0).
// Web only: the header wraps instead of staying on one line (narrow windows and phones).
import { historyButton } from "./promptHistory";
import { nodeKeyOf } from "./koSetting";
import { getTemplates, saveTemplates, type TemplatePool } from "./promptTemplatesApi";

const BRAND = "#7612DA";

function h(tag: string, css: string, text?: string): any {
  const e = document.createElement(tag);
  if (css) e.style.cssText = css;
  if (text !== undefined) e.textContent = text;
  return e;
}

// Name popup → the current (English) prompt is added to the tool's own preset list.
function openSaveDialog(pool: TemplatePool, prompt: string) {
  const ov = h("div", "position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;font-family:'Segoe UI',sans-serif;");
  const box = h("div", "width:420px;max-width:92vw;background:#161616;border:1px solid #333;border-radius:10px;padding:14px;display:flex;flex-direction:column;gap:8px;color:#dedede;");
  const name = h("input", "background:#0f0f0f;color:#dedede;border:1px solid #333;border-radius:6px;padding:7px 8px;font-size:13px;font-family:inherit;outline:none;");
  name.type = "text";
  name.placeholder = "Preset name";
  if (window.innerWidth <= 767) name.style.fontSize = "16px"; // no iOS zoom on focus
  const preview = h("div", "max-height:140px;overflow-y:auto;scrollbar-width:thin;font-size:11px;color:#8a8a8a;white-space:pre-wrap;word-break:break-word;border:1px solid #2a2a2a;border-radius:6px;padding:7px;", prompt);
  const note = h("div", "font-size:11px;color:#d9b45b;min-height:14px;");
  const row = h("div", "display:flex;justify-content:flex-end;gap:8px;");
  const button = (text: string, bg: string) => { const b = h("button", `cursor:pointer;border:none;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:700;font-family:inherit;color:#fff;background:${bg};`, text); b.type = "button"; return b; };
  const cancel = button("Cancel", "#333"), save = button("Save", BRAND);
  const close = () => ov.remove();
  let replace: string | null = null; // name that already exists and was confirmed to be replaced
  async function submit() {
    const n = name.value.trim();
    if (!n) { note.textContent = "Enter a name."; name.focus(); return; }
    save.disabled = true;
    try {
      const list = await getTemplates(pool); // throws when not really read, so a list is never overwritten blind
      const at = list.findIndex((t) => t.name === n);
      if (at >= 0 && replace !== n) { replace = n; note.textContent = "A preset with this name exists. Press again to replace it."; save.textContent = "Replace"; return; }
      if (at >= 0) list[at] = { name: n, prompt }; else list.push({ name: n, prompt });
      await saveTemplates(pool, list);
      note.style.color = "#7fd18b";
      note.textContent = "Saved to Prompt Preset.";
      setTimeout(close, 800);
    } catch (e: any) { note.textContent = "Save failed: " + e.message; }
    finally { save.disabled = false; }
  }
  save.addEventListener("click", submit);
  cancel.addEventListener("click", close);
  name.addEventListener("input", () => { replace = null; save.textContent = "Save"; note.textContent = ""; });
  ov.addEventListener("keydown", (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === "Escape") close(); else if (e.key === "Enter" && e.target === name) void submit(); });
  row.append(cancel, save);
  box.append(h("div", "font-size:13px;font-weight:700;", "⌨️ Save Prompt"), name, preview, note, row);
  ov.appendChild(box);
  document.body.appendChild(ov);
  name.focus();
}

/** Call after the header has its Refine and Prompt Edit buttons. */
export function mountPromptButtons(header: HTMLElement, o: {
  enhance: () => Promise<void>;
  pool: TemplatePool;
  refine: HTMLElement;
  edit: HTMLElement;
  ensureEnglish: () => Promise<unknown>;
  getPrompt: () => string;
  loadPrompt?: (text: string) => void; // 🕘 History: load a kept prompt into the box
  keepLayout?: boolean; // the header already wraps / aligns its own way (MiniMax H3)
}) {
  const like = (src: HTMLElement, text: string, title: string) => {
    const b = h("button", src.style.cssText, text);
    b.type = "button";
    b.title = title;
    return b as HTMLButtonElement;
  };
  const enhance = like(o.refine, "✨ Prompt Enhance", "Enhance the current prompt (no need to open Prompt Edit)");
  enhance.addEventListener("click", async () => {
    enhance.disabled = true;
    try { await o.enhance(); } catch (e: any) { alert(e.message); } finally { enhance.disabled = false; }
  });
  const save = like(o.edit, "⌨️ Save Prompt", "Save the current prompt into Prompt Preset");
  save.addEventListener("click", async () => {
    if (!o.getPrompt().trim()) { alert("Nothing to save yet — write a prompt first."); return; }
    try { await o.ensureEnglish(); } catch (e: any) { alert(e.message); return; } // presets hold the English prompt
    openSaveDialog(o.pool, o.getPrompt().trim());
  });
  const history = historyButton(o.refine, () => nodeKeyOf(header) || o.pool, (text: string) => o.loadPrompt?.(text)) as HTMLButtonElement;
  o.refine.before(enhance);
  enhance.before(history);
  o.edit.after(save);
  if (!o.keepLayout) {
    header.style.flexWrap = "wrap";
    header.style.justifyContent = "flex-end";
  }
  return { enhance, save, history };
}
