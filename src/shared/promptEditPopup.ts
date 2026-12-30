// promptEditPopup.ts — shared single-screen "Prompt Edit" popup (image drop/URL/gallery,
// Vision Task + Settings shortcut, Model Format + Aesthetic, Extra Instructions, Seed +
// seed-mode, Image→Prompt Write / Prompt Enhance / APPLY action row, footer backend/model
// summary, collapsible debug log) — config-driven factory so all 6 image tools can reuse it.
// 원본 근거: ComfyUI-TJ_NODE_STUDIO_ONE/web/shared/llm_panel.js attachLLMPanel (node db35f86 +
// 0177783/70626c8/e1988ca/71826f4/0757b7c) — single merged screen replacing the old
// Edit/Enhance/Image→Prompt 3-tab layout. DOM conventions (el()/C/BRAND) follow
// src/tools/minimax_h3/promptEdit.ts, this repo's other full-screen popup.
import { el } from "./ui";
import { recordPrompt, markMachine, unmark, historyButton } from "./promptHistory";
import { nativeNums } from "./nativeLlmOpts";
import { attachBilingual, type BilingualHandle } from "./bilingualUi";
import { fieldSetBoth, fieldSetView, fieldFill, fieldText, translateText } from "./bilingual";
import { useKoFor, nodeKeyOf } from "./koSetting";
import { saveLLMSettings, loadLLMSettings, seedLLM, llmSynced, whenLLMSynced } from "./llmSettingsStore";
import { fillModelSelect, ggufModels, isNativeModel, llmModels, modelMissing, showModel, watchLLMModels, type LlmModelLists } from "./llmModels";
import { translateLlm } from "./translateConfig";
import { C, BRAND } from "../identity";
import { reloadLLMSettings } from "./llmSettingsStore";
import { createLlmBackendGroup, backendName, type LlmBackendState } from "./llmBackendPanel";
import { sameOriginSrc } from "./sameOriginImage";
import { getComfyBase } from "./comfyBase";

// Per-prompt options (vision task / model format / aesthetic / extra instructions / seed) live
// on the same localStorage-backed object as the backend fields — matches node's single
// tj_studio_one_llm_settings blob so Settings and this popup never disagree.
export interface PromptEditLlmState extends LlmBackendState {
  vision_task?: string;
  model_format?: string;
  aesthetic?: string;
  extra_instructions?: string;
  seed?: number;
  seed_mode?: string; // "randomize" | "fixed" | "increment" | "decrement"
  gguf_model?: string;
  mmproj_file?: string;
  n_gpu_layers?: number;
  n_ctx?: number;
  max_tokens?: number;
  temperature?: number;
}

export interface PromptEditPopupConfig {
  /** Camera Control (cameraControl.ts): its sentence goes with every Write / Enhance / Refine request. */
  camera?: { llmText(): Promise<string>; markResult(text: string): void } | null;
  /** Wraps fetch with this tool's ComfyUI base + credentials (same as its api.ts). */
  fetchApi: (path: string, opts?: RequestInit) => Promise<Response>;
  getPrompt: () => string;
  setPrompt: (text: string) => void;
  persist: () => void;
  /** Opens this tool's gallery picker; calls back with the picked input/ filename. */
  openImageGalleryPicker: (onPick: (filename: string) => void) => void;
  /** input/ view URL builder for a filename. */
  viewUrl: (filename: string) => string;
  llm: PromptEditLlmState;
  saveLlm: () => void;
  /** Opens the tool's own Settings overlay, scrolled/focused at the LLM section if possible. */
  openSettings?: () => void;
  title?: string; // header title text, default "Prompt Edit"
  /** The tool's main PROMPT textarea — Refine (run from the main header) disables it and covers it with a busy
   *  overlay while the LLM works (node attachLLMPanel `getPromptTA`). */
  getPromptTA?: () => HTMLTextAreaElement | null;
  /**
   * This tool's own Model Format preset (e.g. "Qwen Image 2.1 (T2I)"), applied once the real
   * model_formats list arrives from the server — but only while the field is still empty or on
   * the shared generic default ("Universal Natural Language"), never overwriting a value the
   * user already deliberately changed. Setting this inside show() itself (before the async
   * model list loads) would race the <select>'s real options never being there yet to match
   * against — every per-tool default lives here instead, applied from loadModelsOnce()'s own
   * populateSelect() call once the list is actually populated.
   */
  defaultModelFormat?: string | (() => string);
  /** A tool's own system prompt for Prompt Enhance (a string, or a function of the current mode), sent as system_override in
   *  place of the generic Model Format one. Refine keeps its own instruction (node attachLLMPanel `systemPrompt`). */
  systemPrompt?: string | (() => string);
  /** KO / EN button on the popup's text box (node attachLLMPanel `bilingual`): { target: the object holding the prompt's slots,
   *  key: slot name (or a function), protect: words to keep, onError, getMainBil: the main prompt box's KO / EN handle }. With it
   *  the box edits the field's slots, and Write / Enhance / Refine results are English with the Korean view written after. */
  bilingual?: { target: () => any; key: string | (() => string); protect?: () => string[]; onError?: ((m: string) => void) | null; getMainBil?: () => BilingualHandle | null } | null;
}

export interface PromptEditPopupHandle {
  el: HTMLElement;
  show(): void;
  hide(): void;
  /** Same Prompt Enhance call the popup's own button makes (node `llmApi.enhance()`), for callers that run
   *  it programmatically — the image tools' "Auto Enhance" checkbox. Puts `prompt` in the popup's text box,
   *  enhances it in place (errors alert like the button's) and returns the box's text afterwards. */
  enhance(prompt: string): Promise<string>;
  /** Refine on the tool's main prompt without opening Prompt Edit (node `llmApi.refine()`): instruction popup -> LLM ->
   *  original / refined compare -> Apply writes the current mode's prompt back. */
  refine(): Promise<void>;
  /** Prompt Enhance on the main prompt box without opening Prompt Edit (node `llmApi.enhanceMain()`). */
  enhanceMain(): Promise<void>;
  /** 🕘 History: put a kept prompt back into the box (it counts as the user's text again). */
  loadPrompt(text: string): void;
  /** Set the Model Format to the tool's current default (a function `defaultModelFormat` follows the tool's mode), also over a format the
   *  user picked by hand — called when the mode changes (node attachLLMPanel `syncFormat`). */
  syncFormat(): void;
}

function selStyle(sel: HTMLSelectElement) {
  Object.assign(sel.style, { background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "7px 8px", fontSize: "12px", width: "100%", boxSizing: "border-box" });
  return sel;
}
function mkSelect(options: string[], value: string, onChange: (v: string) => void) {
  const s = el("select", {});
  options.forEach((o) => s.appendChild(el("option", { value: o, text: o, ...(o === value ? { selected: "selected" } : {}) })));
  s.addEventListener("change", () => onChange(s.value));
  return selStyle(s);
}
function fieldCol(labelText: string, control: HTMLElement) {
  const wrap = el("div", { style: { flex: "1", display: "flex", flexDirection: "column", gap: "3px", minWidth: "0" } });
  wrap.append(el("div", { text: labelText, style: { color: C.muted, fontSize: "11px" } }), control);
  return wrap;
}

// ══════════════════════════════════════════════════════════════════════════
// Refine — revise an already-written prompt from a typed instruction, then show the result
// ══════════════════════════════════════════════════════════════════════════
// Port of node llm_panel.js runRefine (5a52038 + f7debf6): instruction popup → LLM → original /
// English / Korean side by side → Re:Refine / Apply / Close. Overlays are fixed to the window (z 100000) so
// they sit above Prompt Edit. Phone (≤767px) stacks the two compare columns — web-only adaptation.
let lastRefineInstruction = "";

function injectRingStyle() {
  if (document.getElementById("tj-llm-ring-style")) return;
  const st = document.createElement("style");
  st.id = "tj-llm-ring-style";
  st.textContent = `
    @keyframes tj-llm-spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
    .tj-llm-ring { width: 40px; height: 40px; border-radius: 50%; border: 4px solid rgba(255,255,255,0.15); border-top-color: #7eff7e; animation: tj-llm-spin 0.9s linear infinite; }
  `;
  document.head.appendChild(st);
}

/** Dim overlay with spinner + label (node `_makeBusyOverlay`). */
export function makeBusyOverlay(label: string) {
  injectRingStyle();
  const ov = document.createElement("div");
  Object.assign(ov.style, { position: "absolute", inset: "0", background: "rgba(0,0,0,0.6)", display: "none", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "10px", zIndex: "10", pointerEvents: "all", backdropFilter: "blur(1px)" });
  const ring = document.createElement("div"); ring.className = "tj-llm-ring";
  const lbl = document.createElement("div"); lbl.textContent = label || "";
  Object.assign(lbl.style, { color: "#ccc", fontSize: "12px", letterSpacing: "0.03em" });
  ov.append(ring, lbl);
  return { el: ov, setLabel: (s: string) => { lbl.textContent = s; } };
}

function refineOverlay() {
  const ov = document.createElement("div");
  Object.assign(ov.style, { position: "fixed", inset: "0", zIndex: "100000", background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "inherit" });
  const box = document.createElement("div");
  Object.assign(box.style, { background: "#1b1b1b", border: `1px solid ${BRAND}`, borderRadius: "10px", padding: "16px", display: "flex", flexDirection: "column", gap: "10px", boxSizing: "border-box", color: "#ddd", maxHeight: "90vh" });
  ov.appendChild(box);
  document.body.appendChild(ov);
  return { ov, box };
}
function refineBtn(text: string, bg: string) {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = text;
  Object.assign(b.style, { background: bg, color: "#fff", border: "none", borderRadius: "6px", padding: "8px 16px", cursor: "pointer", fontSize: "13px", fontWeight: "700" });
  return b;
}
function refineTitle(text: string) {
  const d = document.createElement("div");
  d.textContent = text;
  Object.assign(d.style, { color: "#fff", fontSize: "14px", fontWeight: "700" });
  return d;
}

function askRefineInstruction(): Promise<string | null> {
  return new Promise((resolve) => {
    const { ov, box } = refineOverlay();
    box.style.width = "min(560px, 92vw)";
    const ta = document.createElement("textarea");
    ta.value = lastRefineInstruction; ta.rows = 5;
    ta.placeholder = "e.g. Make it nighttime, and change the red dress to a blue coat.";
    Object.assign(ta.style, { background: "#2a2a2a", color: "#ddd", border: "1px solid #444", borderRadius: "6px", padding: "8px 10px", fontSize: "13px", fontFamily: "inherit", resize: "vertical", outline: "none" });
    if (window.innerWidth <= 767) ta.style.fontSize = "16px"; // no iOS zoom on focus
    const btnRow = document.createElement("div");
    Object.assign(btnRow.style, { display: "flex", gap: "8px", justifyContent: "flex-end" });
    const ok = refineBtn("Refine", BRAND);
    const cancel = refineBtn("Cancel", "#444");
    const done = (v: string | null) => { ov.remove(); resolve(v); };
    ok.addEventListener("click", () => done(ta.value.trim() || null));
    cancel.addEventListener("click", () => done(null));
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) ok.click(); if (e.key === "Escape") cancel.click(); });
    btnRow.append(cancel, ok);
    box.append(refineTitle("🔧 Refine prompt"),
      Object.assign(document.createElement("div"), { textContent: "What should change in the current prompt?" }),
      ta, btnRow);
    ta.focus();
  });
}

/**
 * Refine result: English on the left (editable, what is applied), its Korean translation on the right (read-only, written
 * while the window is open). Resolves { action, text, ko }; `ko` is "" when the English was edited after the translation (the
 * caller then translates it again). Node `_showRefineResult` (v1.49.2); no word comparison any more.
 */
function showRefineResult(refined: string, protect: string[], withKo = true): Promise<{ action: "apply" | "again" | "close"; text: string; ko: string }> {
  return new Promise((resolve) => {
    const { ov, box } = refineOverlay();
    const phone = window.innerWidth <= 767;
    box.style.width = "min(1100px, 96vw)"; box.style.height = "min(680px, 90vh)";
    const cols = document.createElement("div");
    Object.assign(cols.style, { display: "flex", gap: "12px", flex: "1", minHeight: "0", flexDirection: phone ? "column" : "row" });
    const mk = (title: string, text: string, editable: boolean) => {
      const c = document.createElement("div");
      Object.assign(c.style, { flex: "1", display: "flex", flexDirection: "column", gap: "4px", minWidth: "0", minHeight: "0", position: "relative" });
      const h = document.createElement("div");
      h.textContent = title; Object.assign(h.style, { color: "#aaa", fontSize: "12px" });
      const ta = document.createElement("textarea");
      ta.value = text; ta.readOnly = !editable;
      Object.assign(ta.style, {
        flex: "1", background: editable ? "#2a2a2a" : "#161616", color: editable ? "#fff" : "#bbb",
        border: `1px solid ${editable ? BRAND : "#333"}`, borderRadius: "6px", padding: "10px",
        fontSize: phone ? "16px" : "13px", fontFamily: "inherit", resize: "none", outline: "none",
      });
      c.append(h, ta); cols.appendChild(c);
      return { ta, col: c };
    };
    const en = mk("English (you can edit it before applying)", refined, true);
    const ko = mk("한국어 (번역)", "", false);
    const veil = document.createElement("div");
    Object.assign(veil.style, {
      position: "absolute", left: "0", right: "0", bottom: "0", top: "18px", display: "flex", alignItems: "center", justifyContent: "center",
      background: "rgba(0,0,0,0.6)", color: "#fff", fontSize: "12px", fontWeight: "600", borderRadius: "6px", cursor: "progress",
    });
    veil.textContent = "⏳ 번역중 (한국어로)…";
    ko.col.appendChild(veil);

    let translated = "", koOk = false, editedAfter = false;
    function translateKo() {
      veil.style.display = "flex";
      return translateText(en.ta.value, "ko", translateLlm(), { protect })
        .then((out) => { translated = out; koOk = true; editedAfter = false; ko.ta.value = out; })
        .catch((e: any) => { ko.ta.value = "Translation failed: " + (e?.message || e); })
        .finally(() => { veil.style.display = "none"; });
    }
    if (withKo) void translateKo();
    else {
      // automatic translation is off for this tool: a one-time translation on request
      veil.style.display = "none";
      const once = refineBtn("EN → KO", BRAND);
      Object.assign(once.style, { position: "absolute", top: "40px", right: "8px", padding: "4px 10px", fontSize: "11px" });
      once.addEventListener("click", () => { once.remove(); void translateKo(); });
      ko.col.appendChild(once);
    }
    en.ta.addEventListener("input", () => { editedAfter = true; });

    const btnRow = document.createElement("div");
    Object.assign(btnRow.style, { display: "flex", gap: "8px", justifyContent: "flex-end" });
    const again = refineBtn("Re:Refine", BRAND);
    const apply = refineBtn("Apply", "#2e8b57");
    const close = refineBtn("Close", "#444");
    const done = (v: "apply" | "again" | "close") => { ov.remove(); resolve({ action: v, text: en.ta.value, ko: koOk && !editedAfter ? translated : "" }); };
    again.addEventListener("click", () => done("again"));
    apply.addEventListener("click", () => done("apply"));
    close.addEventListener("click", () => done("close"));
    btnRow.append(again, apply, close);
    box.append(refineTitle("🔧 Prompt Refine result"), cols, btnRow);
  });
}

function purpleBtn(text: string) {
  return el("button", {
    type: "button", text,
    style: { background: BRAND, color: "#fff", border: "none", borderRadius: "6px", padding: "9px 14px", cursor: "pointer", fontSize: "13px", fontWeight: "700", whiteSpace: "nowrap" },
  });
}

export function createPromptEditPopup(cfg: PromptEditPopupConfig): PromptEditPopupHandle {
  const llm = cfg.llm;
  // defaults only: not marked as changed, so they are never saved over the stored settings
  seedLLM(llm, {
    vision_task: llm.vision_task || "Caption + Format (apply model_format below)",
    // The tool's own default format is not a choice: it is used by this popup's calls but never written to the shared settings
    // (every other tool would then ask the LLM with this tool's format).
    model_format: (typeof cfg.defaultModelFormat === "function" ? cfg.defaultModelFormat() : cfg.defaultModelFormat) || llm.model_format || "Universal Natural Language",
    aesthetic: llm.aesthetic || "None (no aesthetic injection)",
    extra_instructions: llm.extra_instructions || "",
    seed: llm.seed ?? 0,
    seed_mode: llm.seed_mode || "randomize",
  });
  function saveLLM() { cfg.saveLlm(); }
  /** A value filled in by the popup itself: saved only once the server's settings have arrived. */
  function autoSet(key: string, value: any) {
    if (!llmSynced()) seedLLM(llm, { [key]: value });
    else if (llm[key] !== value) { llm[key] = value; saveLLM(); }
  }

  const ov = el("div", { style: { position: "fixed", inset: "0", zIndex: "10001", background: "rgba(0,0,0,0.85)", display: "none", alignItems: "center", justifyContent: "center" } });
  const box = el("div", { style: { background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "12px", width: "min(980px, 94vw)", height: "min(680px, 90vh)", display: "flex", flexDirection: "column", gap: "8px" } });

  // ── header ──────────────────────────────────────────────────────────────
  const hdr = el("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexShrink: "0" } });
  hdr.append(el("div", { text: cfg.title || "Prompt Edit", style: { color: "#fff", fontSize: "14px", fontWeight: "700", flex: "1" } }));
  const doneBtn = purpleBtn("✓ Done");
  doneBtn.addEventListener("click", () => { applyNow(); hide(); });
  const closeBtn = el("button", { type: "button", text: "Close", style: { background: C.bg2, color: C.err, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "9px 12px", cursor: "pointer", fontSize: "13px" } });
  closeBtn.addEventListener("click", () => hide());
  hdr.append(doneBtn, closeBtn);

  // ── top row: image col + right col ────────────────────────────────────
  const topRow = el("div", { style: { display: "flex", gap: "12px", flexShrink: "0", alignItems: "stretch" } });

  const imgCol = el("div", { style: { display: "flex", flexDirection: "column", width: "220px", flexShrink: "0" } });
  const imgDropZone = el("div", {
    style: { border: "none", borderRadius: "8px", padding: "6px", textAlign: "center", cursor: "pointer", color: C.muted, fontSize: "12px", background: C.bg2, flex: "1", display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", position: "relative", minHeight: "150px" },
  });
  imgDropZone.textContent = "Drop image, or click";
  const fileInput = el("input", { type: "file", accept: "image/*", style: { display: "none" } }) as HTMLInputElement;
  let imageB64: string | null = null;
  const imgPreview = el("img", { style: { position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "contain", display: "none", borderRadius: "4px" } }) as HTMLImageElement;
  const imgClearBtn = el("button", {
    type: "button", text: "✕",
    style: { position: "absolute", top: "2px", right: "2px", zIndex: "2", display: "none", background: "rgba(0,0,0,0.7)", color: "#fff", border: "none", borderRadius: "3px", width: "16px", height: "16px", fontSize: "10px", cursor: "pointer", lineHeight: "1" },
  });
  imgClearBtn.addEventListener("click", (e) => { e.stopPropagation(); imageB64 = null; imgPreview.style.display = "none"; imgClearBtn.style.display = "none"; syncButtons(); });
  const imgGalleryBtn = el("button", {
    type: "button", text: "🖼", title: "Load from gallery",
    style: { position: "absolute", bottom: "4px", left: "4px", zIndex: "2", background: "rgba(0,0,0,0.65)", color: "#fff", border: "none", borderRadius: "4px", width: "22px", height: "22px", fontSize: "12px", cursor: "pointer", padding: "0" },
  });
  imgGalleryBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    cfg.openImageGalleryPicker((filename) => resizeAndSetImage(cfg.viewUrl(filename)));
  });
  imgDropZone.append(fileInput, imgPreview, imgClearBtn, imgGalleryBtn);
  imgDropZone.addEventListener("click", (e) => { if (e.target !== imgClearBtn && e.target !== imgGalleryBtn) fileInput.click(); });
  imgDropZone.addEventListener("dragover", (e) => { e.preventDefault(); imgDropZone.style.outline = `2px dashed ${BRAND}`; });
  imgDropZone.addEventListener("dragleave", () => { imgDropZone.style.outline = "none"; });
  imgDropZone.addEventListener("drop", (e) => {
    e.preventDefault(); imgDropZone.style.outline = "none";
    const file = e.dataTransfer?.files?.[0];
    if (file) loadImageFile(file);
  });
  fileInput.addEventListener("change", () => { if (fileInput.files?.[0]) loadImageFile(fileInput.files[0]); });
  // Ctrl+V anywhere in the open popup: an image on the clipboard goes into the drop zone.
  // Plain text pastes (into the prompt box etc.) are left alone.
  ov.addEventListener("paste", (e) => {
    const item = [...(e.clipboardData?.items || [])].find((i) => i.kind === "file" && i.type.startsWith("image/"));
    const f = item?.getAsFile();
    if (!f) return;
    e.preventDefault();
    loadImageFile(f);
  });

  const MAX_IMG_MP = 1_000_000;
  function resizeAndSetImage(src: string): Promise<void> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        let w = img.naturalWidth, h = img.naturalHeight;
        const mp = w * h;
        if (mp > MAX_IMG_MP) { const scale = Math.sqrt(MAX_IMG_MP / mp); w = Math.round(w * scale); h = Math.round(h * scale); }
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        (canvas.getContext("2d") as CanvasRenderingContext2D).drawImage(img, 0, 0, w, h);
        const resized = canvas.toDataURL("image/jpeg", 1.0);
        imageB64 = resized;
        imgPreview.src = resized; imgPreview.style.display = "block";
        imgClearBtn.style.display = "block";
        syncButtons();
        resolve();
      };
      sameOriginSrc(src).then((s) => { img.src = s; }, () => { img.src = src; });
    });
  }
  function loadImageFile(file: File) {
    const reader = new FileReader();
    reader.onload = (ev) => resizeAndSetImage(String(ev.target?.result));
    reader.readAsDataURL(file);
  }
  imgCol.appendChild(imgDropZone);

  const rightCol = el("div", { style: { flex: "1", display: "flex", flexDirection: "column", gap: "8px", minWidth: "0" } });

  const urlRow = el("div", { style: { display: "flex", gap: "8px" } });
  const urlInput = el("input", { type: "text", placeholder: "Image URL…", style: { flex: "1", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "8px 10px", fontSize: "12px", minWidth: "0", boxSizing: "border-box" } }) as HTMLInputElement;
  const btnDl = purpleBtn("↓ Download");
  btnDl.addEventListener("click", async () => {
    const url = urlInput.value.trim();
    if (!url) { alert("Enter a URL"); return; }
    btnDl.textContent = "…"; (btnDl as HTMLButtonElement).disabled = true;
    try {
      const resp = await cfg.fetchApi("/tj_studio_one/llm/download_image", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) });
      const d = await resp.json();
      if (!d.ok) throw new Error(d.error || "unknown error");
      await resizeAndSetImage(d.b64);
    } catch (e: any) { alert("Download error: " + (e.message || e)); }
    finally { btnDl.textContent = "↓ Download"; (btnDl as HTMLButtonElement).disabled = false; }
  });
  urlRow.append(urlInput, btnDl);

  const vtSel = mkSelect([llm.vision_task!], llm.vision_task!, (v) => { llm.vision_task = v; saveLLM(); });
  const settingsBtn = purpleBtn("⚙ Settings");
  settingsBtn.addEventListener("click", () => cfg.openSettings?.());
  const row2 = el("div", { style: { display: "flex", gap: "8px", alignItems: "flex-end" } });
  row2.append(fieldCol("Vision Task", vtSel), settingsBtn);

  // "이 팝업 인스턴스에서 사용자가 실제로 건드렸는지"만 기준으로 기본값 적용 여부를
  // 판단한다 — model_format은 모든 ONE STUDIO 도구가 공유하는 전역 localStorage 키라서,
  // 전역값이 "Universal Natural Language"인지로 비교하면 다른 도구가 마지막으로 저장해둔
  // 값이 남아있을 때 항상 실패해서 이 도구 고유의 기본값이 절대 안 먹혔다(실제 버그).
  let modelFormatTouched = false;
  const modelFmtSel = mkSelect([llm.model_format!], llm.model_format!, (v) => { llm.model_format = v; modelFormatTouched = true; saveLLM(); });
  const aestheticSel = mkSelect([llm.aesthetic!], llm.aesthetic!, (v) => { llm.aesthetic = v; saveLLM(); });
  const row3 = el("div", { style: { display: "flex", gap: "8px" } });
  row3.append(fieldCol("Model Format", modelFmtSel), fieldCol("Aesthetic", aestheticSel));

  const extraInstrTA = el("textarea", {
    style: { background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "8px 10px", fontSize: "12px", width: "100%", boxSizing: "border-box", resize: "none", fontFamily: "inherit", flex: "1" },
    rows: "2",
  }) as HTMLTextAreaElement;
  extraInstrTA.value = llm.extra_instructions || "";
  extraInstrTA.addEventListener("input", () => { llm.extra_instructions = extraInstrTA.value; saveLLM(); });
  const extraCol = el("div", { style: { display: "flex", flexDirection: "column", flex: "1", minHeight: "0" } });
  extraCol.append(el("div", { text: "Extra Instructions", style: { color: C.muted, fontSize: "11px" } }), extraInstrTA);

  const seedInput = el("input", { type: "number", min: "0", step: "1", style: { background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "8px 10px", fontSize: "12px", width: "100%", boxSizing: "border-box" } }) as HTMLInputElement;
  seedInput.value = String(llm.seed ?? 0);
  seedInput.addEventListener("input", () => { llm.seed = parseInt(seedInput.value, 10) || 0; saveLLM(); });
  const seedModeLabels = { randomize: "Random", fixed: "Fixed", increment: "+1", decrement: "-1" } as const;
  const seedModeSel = mkSelect(["Random", "Fixed", "+1", "-1"], seedModeLabels[(llm.seed_mode as keyof typeof seedModeLabels) || "randomize"], (label) => {
    llm.seed_mode = ({ Random: "randomize", Fixed: "fixed", "+1": "increment", "-1": "decrement" } as Record<string, string>)[label];
    saveLLM();
  });
  function applySeedControl(): number {
    const mode = llm.seed_mode || "randomize";
    if (mode === "randomize") llm.seed = Math.floor(Math.random() * 1e15);
    else if (mode === "increment") llm.seed = (llm.seed || 0) + 1;
    else if (mode === "decrement") llm.seed = Math.max(0, (llm.seed || 0) - 1);
    saveLLM();
    seedInput.value = String(llm.seed);
    return llm.seed!;
  }
  const seedRow = el("div", { style: { display: "flex", gap: "8px", flexShrink: "0" } });
  seedRow.append(fieldCol("Seed", seedInput), fieldCol("Seed Mode", seedModeSel));

  rightCol.append(urlRow, row2, row3, extraCol, seedRow);
  topRow.append(imgCol, rightCol);

  // ── prompt textarea + busy overlay ────────────────────────────────────
  const taWrap = el("div", { style: { flex: "1", display: "flex", position: "relative", minHeight: "0" } });
  const promptTA = el("textarea", {
    style: { flex: "1", background: C.bg0, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "10px", fontSize: "13px", fontFamily: "inherit", resize: "none", outline: "none" },
  }) as HTMLTextAreaElement;
  const busyOv = el("div", {
    style: { position: "absolute", inset: "0", background: "rgba(0,0,0,0.6)", display: "none", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "10px", zIndex: "10" },
  });
  injectRingStyle();
  const busyLabel = el("div", { text: "", style: { color: "#ccc", fontSize: "12px", letterSpacing: "0.03em" } });
  busyOv.appendChild(el("div", { className: "tj-llm-ring" }));
  busyOv.appendChild(busyLabel);
  // KO / EN button on the popup's text box (the box then edits the field's slots directly)
  const bilCfg = cfg.bilingual || null;
  const bilKey = (): string => (typeof bilCfg?.key === "function" ? bilCfg.key() : (bilCfg?.key as string));
  let bil: BilingualHandle | null = null;
  taWrap.append(promptTA, busyOv);
  if (bilCfg) {
    bil = attachBilingual(promptTA, { target: bilCfg.target, key: bilCfg.key, protect: bilCfg.protect, onError: bilCfg.onError, persist: () => cfg.persist(), onInput: () => syncButtons() });
    taWrap.insertBefore(bil.el, busyOv);
  }
  // What the main prompt box shows after the popup changed the prompt.
  function syncMain(text: string) {
    if (bil) { bilCfg?.getMainBil?.()?.refresh(); return; }
    const pta = cfg.getPromptTA?.(); if (pta) pta.value = text;
  }
  // A Write / Enhance / Refine result is English; its Korean view is written right after (not waited for).
  const hNode = (): string => nodeKeyOf(ov);
  function setResult(text: string, ko = "") {
    markMachine(hNode(), text);
    if (!bil || !bilCfg) { promptTA.value = text; return; }
    const o = bilCfg.target(), k = bilKey();
    fieldSetBoth(o, k, text, ko);
    fieldSetView(o, k, "en");
    bil.refresh(); syncMain(text); cfg.persist();
    if (!String(text || "").trim() || String(ko || "").trim() || !useKoFor(ov)) return;
    fieldFill(o, k, "ko", translateLlm(), { protect: bilCfg.protect?.() || [] })
      .then(() => { cfg.persist(); bil?.refresh(); syncMain(text); })
      .catch(() => { /* the KO / EN button writes it later */ });
  }
  function setBusy(on: boolean, label?: string) {
    if (label) busyLabel.textContent = label;
    busyOv.style.display = on ? "flex" : "none";
    promptTA.disabled = on;
  }

  // ── action row ─────────────────────────────────────────────────────────
  const actionRow = el("div", { style: { display: "flex", gap: "10px", flexShrink: "0" } });
  const btnWrite = purpleBtn("🖼 Image → Prompt Write");
  btnWrite.style.flex = "1";
  // Image -> Prompt Write works from the image alone, unless this box is ticked: then the text already in the prompt box is merged in.
  const writeCol = el("div", { style: { flex: "1", display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" } });
  const useExistingChk = el("input", { type: "checkbox" }) as HTMLInputElement;
  useExistingChk.checked = loadLLMSettings().write_use_existing === true;
  useExistingChk.addEventListener("change", () => saveLLMSettings({ write_use_existing: useExistingChk.checked }));
  const useExistingLabel = el("label", { style: { display: "flex", alignItems: "center", gap: "5px", color: "#aaa", fontSize: "11px", cursor: "pointer" } },
    [useExistingChk, el("span", { text: "Use the existing text (merge the box with the image)" })]);
  writeCol.append(btnWrite, useExistingLabel);
  const btnEnhance = purpleBtn("✨ Prompt Enhance");
  btnEnhance.style.flex = "1";
  const btnRefine = purpleBtn("🔧 Refine");
  btnRefine.style.flex = "1";
  const applyBtn = purpleBtn("✓ APPLY");
  applyBtn.style.flex = "1";
  // Four equal buttons: Image → Prompt Write / Prompt Enhance / Refine / APPLY.
  actionRow.append(writeCol, btnEnhance, btnRefine, applyBtn);
  const btnHistory = historyButton(btnRefine, () => nodeKeyOf(ov), (t: string) => loadPrompt(t)) as HTMLButtonElement;
  btnHistory.style.flex = "0 0 auto";
  actionRow.appendChild(btnHistory);
  if (window.innerWidth <= 767) { actionRow.style.flexWrap = "wrap"; [writeCol, btnEnhance, btnRefine, applyBtn].forEach((b) => { b.style.minWidth = "46%"; }); }

  function syncButtons() {
    (btnWrite as HTMLButtonElement).disabled = !imageB64;
    btnWrite.style.opacity = imageB64 ? "1" : "0.45";
    const hasText = promptTA.value.trim().length > 0;
    (btnEnhance as HTMLButtonElement).disabled = !hasText;
    btnEnhance.style.opacity = hasText ? "1" : "0.45";
    (btnRefine as HTMLButtonElement).disabled = !hasText;
    btnRefine.style.opacity = hasText ? "1" : "0.45";
  }
  promptTA.addEventListener("input", syncButtons);

  function applyNow() {
    if (bil) { cfg.persist(); syncMain(promptTA.value); return; }   // the popup box already edits the field's slots
    cfg.setPrompt(promptTA.value);
    cfg.persist();
  }
  applyBtn.addEventListener("click", applyNow);

  // ── footer summary + debug log ────────────────────────────────────────
  const footerBar = el("div", { style: { display: "flex", gap: "16px", flexShrink: "0", flexWrap: "wrap", fontSize: "11px", color: C.muted, padding: "2px 2px 0" } });
  const footerEnhance = el("span", {});
  const footerVision = el("span", {});
  footerBar.append(footerEnhance, footerVision);
  const backendLabel = backendName;
  const line = (backend: string | undefined, orModel?: string, customModel?: string) => backendLabel(backend) + " · " + ((backend === "openrouter" ? orModel
    : backend === "custom" ? customModel
    : String((backend === "comfy" ? (isNativeModel(llm.text_encoder_name) ? llm.text_encoder_name : "") : llm.gguf_model) || "").split(/[\\/]/).pop()) || "(model not set)");
  function refreshFooter() {
    footerEnhance.textContent = "Enhance: " + line(llm.backend_text, llm.or_model, llm.custom_model_text);
    footerVision.textContent = "Image→Prompt: " + line(llm.backend_vision, llm.or_model_vision, llm.custom_model_vision);
  }

  const debugToggleBtn = el("button", {
    type: "button", text: "🔍 show what was actually sent",
    style: { alignSelf: "flex-start", background: "transparent", color: C.muted, border: "none", fontSize: "11px", cursor: "pointer", textDecoration: "underline", padding: "0", flexShrink: "0" },
  });
  const debugPre = el("pre", {
    style: { display: "none", background: "#111", color: "#9c9", border: `1px solid ${C.border}`, borderRadius: "6px", padding: "8px", fontSize: "10px", lineHeight: "1.4", maxHeight: "150px", overflow: "auto", whiteSpace: "pre-wrap", flexShrink: "0", margin: "0" },
  });
  let lastDebug = "";
  debugToggleBtn.addEventListener("click", () => {
    const show = debugPre.style.display === "none";
    debugPre.style.display = show ? "block" : "none";
    debugPre.textContent = lastDebug || "(nothing sent yet)";
  });
  function setLastDebug(text: string) {
    lastDebug = text || "";
    if (debugPre.style.display !== "none") debugPre.textContent = lastDebug || "(nothing sent yet)";
  }

  // ── LLM backend blocks (collapsed into a small strip under the action row —
  //    Settings owns the full picker, this is just enough to switch backend fast) ──
  const backendGroup = createLlmBackendGroup(llm, saveLLM);
  const enhBackendBlock = backendGroup.makeBlock("text");
  const visionBackendBlock = backendGroup.makeBlock("vision");
  // "Local GGUF" backend had no model picker at all in either role — createLlmBackendGroup's
  // shared block leaves `localOnly` for the caller to fill (its own interface comment: "caller
  // pushes its GGUF/GPU/ctx rows here"), same gap already found and fixed in ITDA's App
  // Settings. Text role only needs the GGUF model; vision role also needs mmproj (multimodal
  // projector), matching every other place this shared block is filled (e.g.
  // krea2/promptTools.ts's ggufSelE/ggufSelI/mmprojSel).
  const ggufSelText = mkSelect([llm.gguf_model || "Loading…"], llm.gguf_model || "", (v) => { llm.gguf_model = v; saveLLM(); ggufSelVision.value = v; });
  const rowGgufText = fieldCol("GGUF Model", ggufSelText);
  enhBackendBlock.localOnly.push(rowGgufText);
  enhBackendBlock.el.insertBefore(rowGgufText, enhBackendBlock.el.firstChild!.nextSibling);
  enhBackendBlock.syncFromState();

  const ggufSelVision = mkSelect([llm.gguf_model || "Loading…"], llm.gguf_model || "", (v) => { llm.gguf_model = v; saveLLM(); ggufSelText.value = v; });
  const mmprojSel = mkSelect([llm.mmproj_file || "none"], llm.mmproj_file || "none", (v) => { llm.mmproj_file = v; saveLLM(); });
  const rowGgufVision = fieldCol("GGUF Model", ggufSelVision);
  const rowMmproj = fieldCol("mmproj", mmprojSel);
  visionBackendBlock.localOnly.push(rowGgufVision, rowMmproj);
  visionBackendBlock.el.insertBefore(rowMmproj, visionBackendBlock.el.firstChild!.nextSibling);
  visionBackendBlock.el.insertBefore(rowGgufVision, visionBackendBlock.el.firstChild!.nextSibling);
  visionBackendBlock.syncFromState();
  const backendStrip = el("div", { style: { display: "none", flexDirection: "row", gap: "10px", flexShrink: "0" } });
  const backendToggleBtn = el("button", {
    type: "button", text: "▾ backend settings",
    style: { alignSelf: "flex-start", background: "transparent", color: C.muted, border: "none", fontSize: "11px", cursor: "pointer", textDecoration: "underline", padding: "0", flexShrink: "0" },
  });
  backendToggleBtn.addEventListener("click", () => {
    const show = backendStrip.style.display === "none";
    backendStrip.style.display = show ? "flex" : "none";
  });
  const enhBlockWrap = el("div", { style: { flex: "1", minWidth: "0" } }, [enhBackendBlock.el]);
  const visionBlockWrap = el("div", { style: { flex: "1", minWidth: "0" } }, [visionBackendBlock.el]);
  backendStrip.append(enhBlockWrap, visionBlockWrap);

  box.append(hdr, topRow, actionRow, taWrap, footerBar, backendToggleBtn, backendStrip, debugToggleBtn, debugPre);
  ov.appendChild(box);
  ov.addEventListener("click", (e) => { if (e.target === ov) hide(); });

  // ── Image → Prompt Write ───────────────────────────────────────────────
  async function doWrite() {
    if (!imageB64) return;
    const missing = modelMissing(llm, "vision");
    if (missing) { alert(missing); return; }
    applySeedControl();
    const existingText = useExistingChk.checked ? promptTA.value.trim() : "";
    if (existingText) recordPrompt(hNode(), existingText, "write");
    let contextInstruction = existingText
      ? `The user has already written this description — use it as context and produce ONE integrated, polished prompt that incorporates it with what you see in the image. Rewrite it as a single cohesive prompt; do not simply append your description after it.\n\nExisting text:\n${existingText}`
      : "";
    if (llm.extra_instructions) contextInstruction += (contextInstruction ? "\n\n" : "") + llm.extra_instructions;
    (btnWrite as HTMLButtonElement).disabled = true;
    setBusy(true, "Analyzing image…");
    try {
      const cam = (await cfg.camera?.llmText()) || "";
      if (cam) contextInstruction += (contextInstruction ? "\n\n" : "") + cam;
      const r = await cfg.fetchApi("/tj_studio_one/llm/image_to_prompt", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image_b64: imageB64,
          backend: llm.backend_vision || "custom",
          or_model: llm.or_model_vision || llm.or_model,
          custom_base: llm.custom_base_vision,
          custom_model: llm.custom_model_vision,
          custom_ctx: llm.custom_ctx_vision,
          gguf_model: llm.gguf_model,
          mmproj_file: llm.mmproj_file,
          text_encoder_name: llm.text_encoder_name,
          clip_loader_type: llm.clip_loader_type,
          vision_task: llm.vision_task,
          model_format: llm.model_format,
          aesthetic: llm.aesthetic,
          custom_instruction: contextInstruction,
          n_gpu_layers: llm.n_gpu_layers,
          n_ctx: llm.n_ctx,
          max_tokens: llm.max_tokens,
          temperature: llm.temperature,
          seed: llm.seed,
          ...nativeNums(llm.backend_vision || "custom"),
        }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || "error");
      setResult(d.result);
      cfg.camera?.markResult(d.result);
      setLastDebug(d.debug_thought);
      syncButtons();
    } catch (e: any) { alert("LLM error: " + (e.message || e)); }
    finally { setBusy(false); syncButtons(); }
  }
  btnWrite.addEventListener("click", doWrite);

  // ── Prompt Enhance ─────────────────────────────────────────────────────
  async function doEnhance() {
    const prompt = promptTA.value.trim();
    if (!prompt) return;
    recordPrompt(hNode(), prompt, "enhance");
    const missing = modelMissing(llm, "text");
    if (missing) { alert(missing); return; }
    applySeedControl();
    (btnEnhance as HTMLButtonElement).disabled = true;
    setBusy(true, "Enhancing prompt…");
    try {
      const sysPrompt = typeof cfg.systemPrompt === "function" ? cfg.systemPrompt() : cfg.systemPrompt; // may depend on the current mode
      const cam = (await cfg.camera?.llmText()) || "";
      const r = await cfg.fetchApi("/tj_studio_one/llm/enhance", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: cam ? `${prompt}\n\n${cam}` : prompt,
          backend: llm.backend_text || "custom",
          or_model: llm.or_model,
          custom_base: llm.custom_base_text,
          custom_model: llm.custom_model_text,
          custom_ctx: llm.custom_ctx_text,
          gguf_model: llm.gguf_model,
          text_encoder_name: llm.text_encoder_name,
          clip_loader_type: llm.clip_loader_type,
          n_gpu_layers: llm.n_gpu_layers,
          n_ctx: llm.n_ctx,
          max_tokens: llm.max_tokens,
          temperature: llm.temperature,
          seed: llm.seed,
          model_format: llm.model_format,
          aesthetic: llm.aesthetic,
          extra_instructions: llm.extra_instructions,
          ...nativeNums(llm.backend_text || "custom"),
          ...(sysPrompt ? { system_override: sysPrompt } : {}),
        }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || "error");
      setResult(d.result);
      cfg.camera?.markResult(d.result);
      setLastDebug(d.debug_thought);
      syncButtons();
    } catch (e: any) { alert("LLM error: " + (e.message || e)); }
    finally { setBusy(false); syncButtons(); }
  }
  btnEnhance.addEventListener("click", doEnhance);

  // ── Refine ─────────────────────────────────────────────────────────────
  // Same /llm/enhance route with `refine_instruction` (server builds the revise-only system text).
  async function callRefine(prompt: string, instruction: string): Promise<string> {
    applySeedControl();
    const r = await cfg.fetchApi("/tj_studio_one/llm/enhance", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt, refine_instruction: instruction,
        backend: llm.backend_text || llm.backend || "custom",
        or_model: llm.or_model_text || llm.or_model,
        custom_base: llm.custom_base_text, custom_model: llm.custom_model_text, custom_ctx: llm.custom_ctx_text,
        gguf_model: llm.gguf_model, text_encoder_name: llm.text_encoder_name, clip_loader_type: llm.clip_loader_type,
        n_gpu_layers: llm.n_gpu_layers, n_ctx: llm.n_ctx, max_tokens: llm.max_tokens,
        temperature: llm.temperature, seed: llm.seed,
        model_format: llm.model_format, aesthetic: llm.aesthetic, extra_instructions: llm.extra_instructions,
        ...nativeNums(llm.backend_text || llm.backend || "custom"),
      }),
    });
    const d = await r.json();
    if (!d.ok) throw new Error(d.error || "error");
    return d.result;
  }
  /** Whole Refine flow on `getText()`'s prompt; `setBusy` shows the caller's busy state, `onApply` gets the accepted text. */
  async function runRefine(o: { getText: () => string; onApply: (t: string, ko: string) => void; setBusy?: (on: boolean) => void; protect?: () => string[]; withKo?: () => boolean }) {
    const current = (o.getText() || "").trim();
    if (!current) { alert("Nothing to refine yet — write a prompt first."); return; }
    recordPrompt(hNode(), current, "refine");
    const missing = modelMissing(llm, "text");
    if (missing) { alert(missing); return; }
    let instruction = await askRefineInstruction();
    while (instruction) {
      lastRefineInstruction = instruction;
      let refined: string;
      o.setBusy?.(true);
      try {
        const cam = (await cfg.camera?.llmText()) || "";
        refined = await callRefine(cam ? `${current}\n\n${cam}` : current, instruction);
      }
      catch (e: any) { alert("LLM error: " + (e.message || e)); return; }
      finally { o.setBusy?.(false); }
      const res = await showRefineResult(refined, o.protect?.() || [], o.withKo ? o.withKo() : true);
      if (res.action === "apply") { markMachine(hNode(), res.text); o.onApply(res.text, res.ko); cfg.camera?.markResult(res.text); return; }
      if (res.action === "close") return;
      instruction = await askRefineInstruction();
    }
  }
  // Inside Prompt Edit: works on the popup's own text; the accepted result lands back in it.
  btnRefine.addEventListener("click", () => runRefine({
    getText: () => promptTA.value,
    onApply: (text, ko) => { setResult(text, ko); syncButtons(); },
    protect: () => bilCfg?.protect?.() || [],
    withKo: () => useKoFor(ov),
    setBusy: (on) => { (btnRefine as HTMLButtonElement).disabled = on; setBusy(on, "Refining the prompt…"); if (!on) syncButtons(); },
  }));
  // Main PROMPT box (no Prompt Edit needed): reads/writes the current mode's prompt; the box is
  // disabled and covered by an overlay while the LLM runs.
  let mainBusy: ReturnType<typeof makeBusyOverlay> | null = null;
  function setMainBusy(on: boolean, label = "Prompt: Refine. The results window will appear shortly.") {
    const pta = cfg.getPromptTA?.(); if (!pta?.parentElement) return;
    if (!mainBusy) {
      mainBusy = makeBusyOverlay(label);
      pta.parentElement.style.position = "relative";
      pta.parentElement.appendChild(mainBusy.el);
    }
    if (on) mainBusy.setLabel(label);
    Object.assign(mainBusy.el.style, { inset: "auto", top: pta.offsetTop + "px", left: pta.offsetLeft + "px", width: pta.offsetWidth + "px", height: pta.offsetHeight + "px", borderRadius: "6px", display: on ? "flex" : "none" });
    pta.disabled = on;
  }
  function refineMain() {
    reload();
    return runRefine({
      setBusy: setMainBusy,
      getText: () => (bil && bilCfg ? fieldText(bilCfg.target(), bilKey()) : cfg.getPrompt()),   // what the box shows: Korean or English
      protect: () => bilCfg?.protect?.() || [],
      withKo: () => useKoFor(ov),
      onApply: (text, ko) => {
        if (bil) { setResult(text, ko); syncButtons(); return; }
        cfg.setPrompt(text); promptTA.value = text; cfg.persist(); syncButtons();
      },
    });
  }

  // What the main box shows goes in, the result comes back into it.
  async function enhanceMain() {
    const text = (bil && bilCfg ? fieldText(bilCfg.target(), bilKey()) : cfg.getPrompt()) || "";
    if (!text.trim()) { alert("Nothing to enhance yet — write a prompt first."); return; }
    reload();
    promptTA.value = text;
    setMainBusy(true, "Prompt: Enhance…");
    try {
      await doEnhance();
      if (!bil) { cfg.setPrompt(promptTA.value); syncMain(promptTA.value); }
      cfg.persist();
    } finally { setMainBusy(false); }
  }

  // defaultModelFormat may be a function of the tool's current mode (H3 Image Generator: Text to Image / Reference to Image).
  const resolveDefaultFormat = (): string => (typeof cfg.defaultModelFormat === "function" ? cfg.defaultModelFormat() : cfg.defaultModelFormat) || "";
  /** `force` (a mode switch) sets it even after the user picked another format by hand. */
  function syncFormat() {
    const want = resolveDefaultFormat();
    if (!want) return;
    // Set it even while the format list is not loaded yet (the popup loads it only when it is first opened, but Auto Enhance runs
    // without opening it): the list is filled from llm.model_format later, and the request reads llm.model_format.
    seedLLM(llm, { model_format: want });
    if (Array.from(modelFmtSel.options).some((o) => o.value === want)) modelFmtSel.value = want;
  }

  // ── load model lists once ─────────────────────────────────────────────
  let modelsLoaded = false;
  function populateSelect(sel: HTMLSelectElement, opts: string[], current: string) {
    if (!opts?.length) return;
    sel.innerHTML = "";
    opts.forEach((m) => sel.appendChild(el("option", { value: m, text: m, ...(m === current ? { selected: "selected" } : {}) })));
  }
  function fillLocalModels(d: LlmModelLists) {
    backendGroup.fillTextEncodersAll(d.text_encoders || [], d.clip_loader_types || []);
    [ggufSelText, ggufSelVision].forEach((sel) => fillModelSelect(sel, ggufModels(d.gguf), llm.gguf_model));
    if (d.mmproj?.length) populateSelect(mmprojSel, ["none", ...d.mmproj.filter((m: string) => m !== "none")], llm.mmproj_file || "none");
  }
  watchLLMModels(box, (d) => { if (!d.ok) return; if (modelsLoaded) { backendGroup.setLocalMissing(false); fillLocalModels(d); } else loadModelsOnce(); });
  function loadModelsOnce() {
    if (modelsLoaded) return;
    modelsLoaded = true;
    llmModels().then((d) => {
      if (!d.ok && !d.error) { modelsLoaded = false; return; }   // no answer yet (server busy): asked again when the lists arrive or the popup is opened
      if (d.or_model_text && !llm.or_model) autoSet("or_model", d.or_model_text);
      if (d.or_model_vision && !llm.or_model_vision) autoSet("or_model_vision", d.or_model_vision);
      const orModels: string[] = Array.isArray(d.or_models) ? d.or_models : [];
      backendGroup.setLocalMissing(!d.ok);   // the chosen backend stays as it is; the note says what is missing
      backendGroup.fillAll(orModels, d.openrouter_key_hint || "");
      fillLocalModels(d);
      if (d.vision_tasks?.length) populateSelect(vtSel, d.vision_tasks, llm.vision_task!);
      if (d.model_formats?.length) {
        const def = resolveDefaultFormat();
        const shouldApplyDefault = def && d.model_formats.includes(def) && !modelFormatTouched;
        if (shouldApplyDefault) seedLLM(llm, { model_format: def });
        else if (def && !modelFormatTouched) seedLLM(llm, { model_format: loadLLMSettings().model_format || "Universal Natural Language" });   // the server does not know the default
        populateSelect(modelFmtSel, d.model_formats, llm.model_format!);
      }
      if (d.aesthetics?.length) populateSelect(aestheticSel, d.aesthetics, llm.aesthetic!);
      refreshFooter();
    }).catch(() => {});
  }

  // Settings may have saved other values since this popup was built: read them again. The format stays this popup's own.
  function reload() {
    const format = modelFormatTouched ? llm.model_format : resolveDefaultFormat();
    reloadLLMSettings(llm);
    if (format && (!modelsLoaded || Array.from(modelFmtSel.options).some((o) => o.value === format))) seedLLM(llm, { model_format: format });
  }
  function readStored() {
    reload();
    backendGroup.syncAll();
    [ggufSelText, ggufSelVision].forEach((sel) => showModel(sel, llm.gguf_model));
    extraInstrTA.value = llm.extra_instructions || "";
    seedInput.value = String(llm.seed ?? 0);
  }
  // built before the server's settings arrived: take the real ones when they do
  if (!llmSynced()) whenLLMSynced.then(() => {
    readStored();
    useExistingChk.checked = loadLLMSettings().write_use_existing === true;
    refreshFooter();
    modelsLoaded = false;
    if (ov.style.display !== "none") loadModelsOnce();
  });
  function show() {
    ov.style.display = "flex";
    readStored();
    if (bil) bil.refresh(); else promptTA.value = cfg.getPrompt();
    debugPre.style.display = "none";
    setLastDebug("");
    syncButtons();
    refreshFooter();
    loadModelsOnce();
  }
  function hide() { ov.style.display = "none"; }

  async function enhance(prompt: string): Promise<string> {
    if (bil && bilCfg) {
      const o = bilCfg.target(), k = bilKey();
      fieldSetBoth(o, k, prompt, ""); fieldSetView(o, k, "en"); bil.refresh();
      await doEnhance();
      return String(o[k] || "");
    }
    promptTA.value = prompt;
    await doEnhance();
    return promptTA.value;
  }

  /** 🕘 History: a kept prompt goes back into the box (it is the user's text again, not a model result). */
  function loadPrompt(text: string) {
    unmark(hNode(), text);
    if (bil && bilCfg) {
      const o = bilCfg.target(), k = bilKey();
      fieldSetBoth(o, k, text, ""); fieldSetView(o, k, "en");
      bil.refresh(); syncMain(text); cfg.persist();
    } else { promptTA.value = text; cfg.setPrompt(text); cfg.persist(); }
    syncButtons();
  }
  return { el: ov, show, hide, enhance, refine: refineMain, enhanceMain, syncFormat, loadPrompt };
}

// ── Refine on the shared LLM settings, for a tool's own Prompt Edit (node llm_panel.js runRefine, exported through
//    llmPanelParts for the H3 Image Generator's editor). Same request as the popup's own Refine. ─────────────────────
async function callRefineShared(prompt: string, instruction: string): Promise<string> {
  const l: any = loadLLMSettings();
  const mode = l.seed_mode || "randomize";
  if (mode === "randomize") l.seed = Math.floor(Math.random() * 1e15);
  else if (mode === "increment") l.seed = (l.seed || 0) + 1;
  else if (mode === "decrement") l.seed = Math.max(0, (l.seed || 0) - 1);
  saveLLMSettings(l);
  const backend = l.backend_text || l.backend || "custom";
  const r = await fetch(`${getComfyBase()}/tj_studio_one/llm/enhance`, {
    method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt, refine_instruction: instruction, backend,
      or_model: l.or_model_text || l.or_model,
      custom_base: l.custom_base_text, custom_model: l.custom_model_text, custom_ctx: l.custom_ctx_text,
      gguf_model: l.gguf_model, text_encoder_name: l.text_encoder_name, clip_loader_type: l.clip_loader_type,
      n_gpu_layers: l.n_gpu_layers, n_ctx: l.n_ctx, max_tokens: l.max_tokens, temperature: l.temperature, seed: l.seed,
      model_format: l.model_format, aesthetic: l.aesthetic, extra_instructions: l.extra_instructions,
      ...nativeNums(backend),
    }),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "error");
  return d.result;
}
export async function runRefineShared(o: { getText: () => string; onApply: (t: string, ko: string) => void; setBusy?: (on: boolean) => void; protect?: () => string[]; withKo?: () => boolean; camera?: { llmText(): Promise<string>; markResult(text: string): void } | null }) {
  const current = (o.getText() || "").trim();
  if (!current) { alert("Nothing to refine yet — write a prompt first."); return; }
  const missing = modelMissing(loadLLMSettings(), "text");
  if (missing) { alert(missing); return; }
  let instruction = await askRefineInstruction();
  while (instruction) {
    lastRefineInstruction = instruction;
    let refined: string;
    o.setBusy?.(true);
    try {
      const cam = (await o.camera?.llmText()) || "";
      refined = await callRefineShared(cam ? `${current}\n\n${cam}` : current, instruction);
    }
    catch (e: any) { alert("LLM error: " + (e.message || e)); return; }
    finally { o.setBusy?.(false); }
    const res = await showRefineResult(refined, o.protect?.() || [], o.withKo ? o.withKo() : true);
    if (res.action === "apply") { o.onApply(res.text, res.ko); o.camera?.markResult(res.text); return; }
    if (res.action === "close") return;
    instruction = await askRefineInstruction();
  }
}
