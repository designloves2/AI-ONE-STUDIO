// promptEdit.ts — MiniMax H3 전체화면 프롬프트 에디터 (Ollama LLM enhance 포함).
// 원본: web/minimax/ui_prompt_edit_minimax.js. 오버레이 자체가 이미 풀스크린으로 설계돼
// 있던 부분이라 레이아웃은 원본을 그대로 따르되, 저장된 프롬프트 세트(서버 파일 저장)
// 기능은 백엔드 연결 단계(§4-2)로 미뤘다 — 지금은 로컬 state(localStorage)까지만.
import type { MinimaxState, PromptEntry } from "./core";
import { H3_SYSTEM_PROMPT_BASE, H3_SYSTEM_PROMPT_REF, H3_REALISM_RULES } from "./systemPromptH3";
import {
  clipAssets,
  flLibrarySource,
  clipFraming,
  activePrompts,
  clipSecondsFor,
  clipFramesFor,
  clipTimeline,
  snapHalf,
  clipSecForTyped,
  shotRanges,
  rebaseShots,
  shiftShots,
  shotCount,
  splitShotsByTime,
  ONE_TAKE_OVERLAP_SEC,
  h3ProtectWords,
  snapShotTimes,
  oneTakeLlmOn,
  oneTakeRules,
  oneTakeFixShots,
  oneTakeIssues,
  evenBreaks,
  groupShotsWithBreaks,
  imageBriefMax,
  parseBrief,
  parseTargetSeconds,
  promptEnabled,
  promptFirstFrame,
  promptOverrides,
  promptText,
  normalizeAssetRef,
} from "./core";
import { mountLibraryRefs, emptyAssetRef, sourceToggle } from "../../shared/reflibRefpanel";
import { libraryRefFor, libraryContextCached } from "../../shared/reflibLlm";
import { attachAtComplete } from "../../shared/reflibAt";
import { reflib } from "../../shared/reflibApi";
import { button, clear, el, confirmDialog, promptDialog, promptTextareaDialog } from "../../shared/ui";
import { openImageGalleryPicker, INPUT_TOOL_ID } from "../../shared/imageGalleryPicker";
import { C, BRAND } from "../../identity";
import { attachBilingual } from "../../shared/bilingualUi";
import { fieldEdit, fieldSetBoth, fieldFill, ensureEnglish, koKey } from "../../shared/bilingual";
import { translateLlm } from "../../shared/translateConfig";
import { getUseKo } from "../../shared/koSetting";
import { recordPrompt, markMachine, unmark, historyButton } from "../../shared/promptHistory";
import { OR_MODEL_MISSING } from "../../shared/orModelGuard";
import { buildClipMediaSlots, dragReorder } from "./imagesPanel";
import { openVideoGalleryPicker } from "./videoPicker";
import { openAudioGalleryPicker } from "../../shared/audioGalleryPicker";
import {
  analyzeImagesNative,
  analyzeImagesOpenRouter,
  analyzeImagesCustom,
  writeBriefCustom,
  analyzeImageLlama,
  analyzeImagesLlamaBatch,
  writeBriefOpenRouter,
  writeBriefLlama,
  deletePromptSet,
  getModels,
  getPromptSet,
  getSystemPrompt,
  interrupt,
  listPromptSets,
  savePromptSet,
  uploadImage,
  viewUrl,
  writeBriefNative,
} from "./api";

// Downsized/JPEG-encoded base64 of an input/ file — Llama GGUF vision takes one image per
// call (no true multi-image batching like native TextGenerate has), read straight off the
// same /view route the rest of this file already uses for previews.
export async function imageToB64(filename: string): Promise<string> {
  const resp = await fetch(viewUrl(filename));
  const blob = await resp.blob();
  const bitmap = await createImageBitmap(blob);
  const targetPixels = 1024 * 1024;
  const scale = Math.min(1, Math.sqrt(targetPixels / (bitmap.width * bitmap.height)));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  (canvas.getContext("2d") as CanvasRenderingContext2D).drawImage(bitmap, 0, 0, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
  return dataUrl.split(",")[1] || "";
}

function normPrompt(p: PromptEntry | string): PromptEntry {
  return typeof p === "string" ? { text: p, firstFrame: "", enabled: true } : p;
}

// The model renders a clip for at most this long. A clip whose set time is above it (after a merge) is flagged red.
const MAX_CLIP_SEC = 15;
const overMaxSec = (p: any): boolean => !!(p && typeof p === "object" && p.timeOverride && p.timeSec > MAX_CLIP_SEC);

export interface PromptEditHandle {
  el: HTMLElement;
  show(): void;
  hide(): void;
  syncCommon(): void;
  // Main-screen shortcuts — open the popup already on the given clip (or whichever is
  // currently selected) and immediately fire Prompt Write / Prompt Refine, as if the user had
  // opened the popup and clicked the button themselves.
  openWrite(clipIndex?: number | null): void;
  openRefine(clipIndex?: number | null): void;
  /** The merge dialog from the main screen's own Merge clips button (the popup behind it stays hidden). */
  openMerge(): Promise<void>;
  /** Auto Prompt: write every enabled clip's prompt in one go, no review. Throws on the first failure. */
  autoWrite(): Promise<void>;
  /** An H3 first/last-frame brief for a finished video (Postprocess → Latent Upscale (Use H3)). */
  writeFromVideo(o: { base?: string; frames: string[]; seconds: number; onStage?: (s: string) => void }): Promise<string>;
}

export function createPromptEditOverlay(
  state: MinimaxState,
  ctx: {
    persist: () => void;
    showPopup: (msg: string, isError?: boolean) => void;
    currentPlan: () => { count: number; clipSec: number; promptCount: number; actualSeconds: number };
    // Filenames confirmed missing from ComfyUI's input/ folder (SPEC_MINIMAX_H3_PER_CLIP_
    // OVERRIDE.md §8) — same set the left panel's Images accordion uses.
    missingAssets?: Set<string>;
    // Re-runs the missing-asset check (one batch, common + every clip's own set) and re-renders.
    checkMissingAssets?: () => void;
    // Locks every clip's prompt field on the main screen (via a busy banner) whenever this
    // popup's own Write/Refine — or the main screen's own — is running an LLM call, since
    // both edit the same underlying state.prompts.
    setPromptBusy?: (busy: boolean, label?: string) => void;
    // Opens the Settings LLM pickers (Brief / Vision) in a popup; onChange runs after every pick and on close.
    openLlmQuickSettings?: (onChange?: () => void) => void;
    // Re-renders the pills / left panel / prompt list (a library choice changes what they show).
    refreshModes?: () => void;
  },
  onApply?: () => void
): PromptEditHandle {
  const ov = el("div", {
    class: "aos-prompt-edit-ov fixed inset-0 z-[9999] flex-col p-3 gap-2 box-border",
    style: { display: "none", background: "rgba(11,11,11,0.985)" },
  });
  ov.appendChild(el("style", { text: "@keyframes mmh3-spin{to{transform:rotate(360deg)}}" }));

  let selected = 0;
  let systemPrompt = "";
  let clipModels: string[] = [];
  let busy = false;
  let enhMode: "text" | "image" = "text";

  // ── header ──────────────────────────────────────────────────────────────
  const hdr = el("div", { class: "flex items-center gap-2 shrink-0", style: { position: "relative" } });
  hdr.appendChild(el("div", { text: "📝 Prompt Edit", class: "text-white text-sm font-bold" }));
  // True center of the whole header, independent of how wide the title/buttons on either
  // side are — so it reads as one glance: what mode is this popup working with.
  const hdrModeTag = el("div", {
    style: {
      position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)",
      fontSize: "11px", fontWeight: "700", color: BRAND, whiteSpace: "nowrap", pointerEvents: "none",
    },
  });
  hdr.appendChild(hdrModeTag);
  const srcTag = el("div", { class: "text-[10px] flex-1", style: { color: C.muted } });
  hdr.appendChild(srcTag);
  const resetBtn = el("button", {
    type: "button", text: "↺ Reset", title: "Reset prompts, header and footer",
    style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "5px 11px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` },
  });
  resetBtn.addEventListener("click", () => (resetConfirmOv.style.display = "flex"));
  hdr.appendChild(resetBtn);
  const closeBtn = button("✕ Close", () => hide(), "danger");
  hdr.appendChild(closeBtn);

  // ── reset confirm — 원본 ui_prompt_edit_minimax.js와 동일: 프롬프트를 1개(빈 값)로,
  // header/footer를 비운다. body에 직접 붙이는 이유는 원본 주석 그대로: 오버레이가
  // fixed로 뷰포트 중앙에 항상 보이게 하기 위해서다.
  const resetConfirmOv = el("div", { style: { display: "none", position: "fixed", inset: "0", zIndex: "99999", background: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" } });
  const resetConfirmBox = el("div", { style: { background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "18px 20px", width: "340px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: "10px", boxShadow: "0 8px 30px rgba(0,0,0,0.5)" } });
  resetConfirmBox.appendChild(el("div", { text: "Reset prompt settings?", style: { color: "#fff", fontSize: "13px", fontWeight: "700" } }));
  resetConfirmBox.appendChild(el("div", { text: "This clears every prompt down to one, plus the common header/footer.", style: { color: C.muted, fontSize: "11.5px", lineHeight: "1.5" } }));
  const resetBtnRow = el("div", { style: { display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "4px" } });
  const resetCancelBtn = el("button", { type: "button", text: "Cancel", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11.5px", padding: "6px 14px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` } });
  const resetConfirmBtn = button("Reset", () => {
    state.prompts = [{ text: "", firstFrame: "", enabled: true }];
    fieldSetBoth(state, "promptHeader", "", "");
    fieldSetBoth(state, "promptFooter", "", "");
    selected = 0;
    ctx.persist();
    resetConfirmOv.style.display = "none";
    renderAll();
    ctx.showPopup?.("Prompts reset.", false);
  }, "danger");
  resetCancelBtn.addEventListener("click", () => (resetConfirmOv.style.display = "none"));
  resetBtnRow.append(resetCancelBtn, resetConfirmBtn);
  resetConfirmBox.appendChild(resetBtnRow);
  resetConfirmOv.appendChild(resetConfirmBox);
  resetConfirmOv.addEventListener("click", (e) => { if (e.target === resetConfirmOv) resetConfirmOv.style.display = "none"; });
  document.body.appendChild(resetConfirmOv);

  // ── 프롬프트 세트 — 서버 파일로 저장되는 이름 붙은 묶음(원본 A5) ──────────
  const setsWrap = el("div", { class: "flex items-center gap-1.5 shrink-0" });
  const setsSel = el("select", { style: { flex: "1", minWidth: "0", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "5px 7px", fontSize: "11px", fontFamily: "inherit", outline: "none" } }) as HTMLSelectElement;
  function setBtn(text: string, title?: string) {
    return el("button", { type: "button", text, title, style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "5px 10px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, flexShrink: "0" } });
  }
  const setLoadBtn = setBtn("📂 Load", "Load this set — replaces all current prompts");
  const setSaveBtn = setBtn("💾 Save", "Save current prompts as a named set");
  const setDelBtn = setBtn("🗑 Delete", "Delete this set");
  setsWrap.append(setsSel, setLoadBtn, setSaveBtn, setDelBtn);

  async function refreshSetsList(selectName?: string) {
    try {
      const sets = await listPromptSets();
      const cur = selectName || setsSel.value;
      clear(setsSel);
      if (!sets.length) {
        setsSel.appendChild(el("option", { text: "(no saved sets)", value: "" }));
      } else {
        sets.forEach((s) => setsSel.appendChild(el("option", { text: `${s.name} · ${s.count}`, value: s.name })));
      }
      if (cur && sets.some((s) => s.name === cur)) setsSel.value = cur;
    } catch {
      clear(setsSel);
      setsSel.appendChild(el("option", { text: "(failed to load — check ComfyUI connection)", value: "" }));
    }
  }

  setLoadBtn.addEventListener("click", async () => {
    const name = setsSel.value;
    if (!name) return;
    try {
      const s = await getPromptSet(name);
      // Restore each entry whole (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §7) — trimming to just
      // text/firstFrame/enabled is exactly the bug that made override/refImages/etc. save fine
      // but vanish on the next load.
      state.prompts = (Array.isArray(s.prompts) && s.prompts.length ? s.prompts : [{ text: "", firstFrame: "", enabled: true }]).map((p: any) =>
        typeof p === "string" ? { text: p, firstFrame: "", enabled: true } : { ...p, text: p?.text || "", firstFrame: p?.firstFrame || "", enabled: p?.enabled !== false }
      );
      fieldSetBoth(state, "promptHeader", s.promptHeader || "", s.promptHeaderKo || "");
      fieldSetBoth(state, "promptFooter", s.promptFooter || "", s.promptFooterKo || "");
      // SPEC_MINIMAX_H3_CONTINUE_AND_EXTEND.md §2 — the prompt list just changed wholesale, so a
      // resume snapshot taken against the old list would restore the wrong enabled states.
      delete (state as any)._resumeSnapshot;
      // Guarded on presence, not just truthiness — a set saved before §7 has none of these
      // fields at all, and loading it must not wipe whatever is already on screen.
      if (s.generationMode) state.generationMode = s.generationMode;
      if (s.refTypes) (state as any).refTypes = s.refTypes;
      if (Array.isArray(s.refImages)) state.refImages = s.refImages.slice();
      if (Array.isArray(s.refImagesMp)) state.refImagesMp = s.refImagesMp.slice();
      if (s.firstFrameImage !== undefined) state.firstFrameImage = s.firstFrameImage || null;
      if (s.lastFrameImage !== undefined) state.lastFrameImage = s.lastFrameImage || null;
      if (Array.isArray(s.refVideos)) state.refVideos = JSON.parse(JSON.stringify(s.refVideos));
      if (Array.isArray(s.refAudios)) state.refAudios = JSON.parse(JSON.stringify(s.refAudios));
      selected = 0;
      ctx.persist();
      deriveModes();
      renderAll();
      onApply?.(); // generationMode may have just changed — the main view's mode buttons/Images panel need to see it
      ctx.checkMissingAssets?.(); // SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §8 — loaded filenames may no longer exist in input/
      const framesNote = s.clipFrames && s.clipFrames !== (state as any).clipFrames ? ` — saved at a different clip length (${s.clipFrames} frames vs current ${(state as any).clipFrames})` : "";
      ctx.showPopup(`Loaded "${name}"${framesNote}`, false);
    } catch (e: any) {
      ctx.showPopup(`Load failed: ${e.message || e}`, true);
    }
  });

  setSaveBtn.addEventListener("click", async () => {
    const existing = setsSel.value && setsSel.options.length && setsSel.value !== "" ? setsSel.value : "";
    const name = await promptDialog("Save this prompt set as:", existing || "");
    if (name == null) return;
    const trimmed = name.trim();
    if (!trimmed) { ctx.showPopup("Name can't be empty.", true); return; }
    const willOverwrite = [...setsSel.options].some((o) => o.value === trimmed);
    if (willOverwrite && !(await confirmDialog(`"${trimmed}" already exists — overwrite it?`))) return;
    try {
      await savePromptSet({
        name: trimmed,
        clipFrames: (state as any).clipFrames,
        promptHeader: state.promptHeader || "",
        promptFooter: state.promptFooter || "",
        promptHeaderKo: state.promptHeaderKo || "",   // the Korean view of the common pair
        promptFooterKo: state.promptFooterKo || "",
        prompts: (state.prompts || []).map((p) => (typeof p === "string" ? { text: p, firstFrame: "", enabled: true } : p)),
        // SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §7 — photos and clips are part of the set itself,
        // not an afterthought: reloading a Reference-mode set with none of this reproduces
        // nothing.
        generationMode: state.generationMode,
        refTypes: (state as any).refTypes,
        refImages: state.refImages || [],
        refImagesMp: state.refImagesMp || [],
        firstFrameImage: state.firstFrameImage || null,
        lastFrameImage: state.lastFrameImage || null,
        refVideos: JSON.parse(JSON.stringify(state.refVideos || [])),
        refAudios: JSON.parse(JSON.stringify(state.refAudios || [])),
      });
      await refreshSetsList(trimmed);
      ctx.showPopup(`Saved "${trimmed}".`, false);
    } catch (e: any) {
      ctx.showPopup(`Save failed: ${e.message || e}`, true);
    }
  });

  setDelBtn.addEventListener("click", async () => {
    const name = setsSel.value;
    if (!name) return;
    if (!(await confirmDialog(`Delete "${name}"? This can't be undone.`))) return;
    try {
      await deletePromptSet(name);
      await refreshSetsList();
      ctx.showPopup(`Deleted "${name}".`, false);
    } catch (e: any) {
      ctx.showPopup(`Delete failed: ${e.message || e}`, true);
    }
  });

  // ── common header/footer ───────────────────────────────────────────────
  function commonField(placeholder: string, get: () => string, set: (v: string) => void, sizeKey: string) {
    const ta = el("textarea", {
      placeholder,
      style: { width: "100%", boxSizing: "border-box", minHeight: "120px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px 8px", fontSize: "11.5px", lineHeight: "1.5", fontFamily: "inherit", outline: "none", resize: "vertical" },
    });
    // The box keeps the height the user dragged it to (remembered across sessions); it is never resized to its text.
    try { const h = localStorage.getItem(sizeKey); if (h) ta.style.height = h; } catch { /* default height */ }
    new ResizeObserver(() => {
      if (!ta.offsetHeight) return;   // popup hidden
      try { localStorage.setItem(sizeKey, `${ta.offsetHeight}px`); } catch { /* not remembered */ }
    }).observe(ta);
    ta.value = get() || "";
    ta.addEventListener("input", () => {
      set(ta.value);
      ctx.persist();
      refreshPreviewTag();
    });
    return ta;
  }

  // Per-field Undo / Clear (node v1.22.1), sat at the top-right of a field's label row.
  // `write(v)` puts the value through that field's real backing store + any side effects.
  // Undo steps back through values captured on focus and on Clear (per-field stack, cap 15);
  // `resetStack()` is called on clip switch so the shot field's Undo can't cross clips.
  function undoClearBtns(ta: HTMLTextAreaElement, write: (v: string) => void) {
    const stack: string[] = [];
    const paint = () => {
      // node v1.22.2 — white when the button can do something, muted grey otherwise.
      undoB.style.color = stack.length ? "#fff" : C.muted;
      clearB.style.color = ta.value ? "#fff" : C.muted;
    };
    const apply = (v: string) => {
      ta.value = v;
      write(v);
      ctx.persist();
      refreshPreviewTag();
      paint();
    };
    ta.addEventListener("focus", () => {
      if (stack[stack.length - 1] !== ta.value) stack.push(ta.value);
      if (stack.length > 15) stack.shift();
      paint();
    });
    ta.addEventListener("input", paint);
    const mk = (txt: string, tip: string, fn: () => void) => {
      const b = el("button", { type: "button", text: txt, title: tip, style: { cursor: "pointer", fontFamily: "inherit", fontSize: "9px", padding: "2px 7px", borderRadius: "4px", background: C.bg2, color: C.muted, border: `1px solid ${C.border}`, flexShrink: "0" } });
      b.addEventListener("click", (e) => { e.preventDefault(); fn(); });
      return b;
    };
    const undoB = mk("Undo", "Undo this field's last change", () => { if (stack.length) apply(stack.pop()!); });
    const clearB = mk("Clear", "Empty this field", () => { stack.push(ta.value); apply(""); });
    const row = el("div", { class: "flex gap-1 shrink-0" }, [undoB, clearB]) as HTMLDivElement & { resetStack: () => void; paint: () => void };
    row.resetStack = () => { stack.length = 0; paint(); };
    row.paint = paint;
    paint();
    return row;
  }
  // Per-clip override (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §2): when the current clip has
  // `override` on, these two boxes read/write prompts[selected].header/footer instead of the
  // common state.promptHeader/Footer. The header/footer, images, first/last frame, and
  // reference video/audio all follow the same clip's own override flag — an override clip that
  // kept the common header/tail would render the previous shot's visual style and music over
  // the new scene, silently, which is exactly the bug this all-or-nothing rule exists to avoid.
  const ownFraming = () => promptOverrides(state.prompts[selected]);
  const headerTA = commonField(
    "Common opening — visual style, grade, opening composition… (sent with every clip)",
    () => clipFraming(state, selected).header,
    (v) => {
      const p = state.prompts[selected];
      if (promptOverrides(p)) (p as PromptEntry).header = v;
      else state.promptHeader = v;
    },
    "mmh3_pe_header_h"
  );
  const footerTA = commonField(
    "Common tail — Ambient sound: … / Music: … (sent with every clip)",
    () => clipFraming(state, selected).footer,
    (v) => {
      const p = state.prompts[selected];
      if (promptOverrides(p)) (p as PromptEntry).footer = v;
      else state.promptFooter = v;
    },
    "mmh3_pe_footer_h"
  );
  // KO / EN on both boxes; the slot is the clip's own header / tail when it has its own, else the common pair.
  const framingTarget = (): any => (ownFraming() ? state.prompts[selected] : state);
  const headerKey = () => (ownFraming() ? "header" : "promptHeader");
  const footerKey = () => (ownFraming() ? "footer" : "promptFooter");
  const headerBil = attachBilingual(headerTA, { persist: () => ctx.persist(), protect: () => h3ProtectWords(state), onError: (m) => ctx.showPopup(m, true), target: framingTarget, key: headerKey });
  const footerBil = attachBilingual(footerTA, { persist: () => ctx.persist(), protect: () => h3ProtectWords(state), onError: (m) => ctx.showPopup(m, true), target: framingTarget, key: footerKey });
  const headerLabel = el("div", { text: "COMMON — HEADER", class: "text-[9.5px] tracking-wide flex-1", style: { color: C.muted } });
  const footerLabel = el("div", { text: "COMMON — SOUND / MUSIC", class: "text-[9.5px] tracking-wide flex-1", style: { color: C.muted } });
  const headerUC = undoClearBtns(headerTA, (v) => fieldEdit(framingTarget(), headerKey(), v));
  const footerUC = undoClearBtns(footerTA, (v) => fieldEdit(framingTarget(), footerKey(), v));
  const commonWrap = el("div", { class: "shrink-0 flex gap-2 flex-col sm:flex-row" });
  commonWrap.append(
    el("div", { class: "flex-1 flex flex-col gap-1" }, [
      el("div", { class: "flex items-center gap-1.5" }, [headerLabel, headerUC]),
      headerBil.el,
    ]),
    el("div", { class: "flex-1 flex flex-col gap-1" }, [
      el("div", { class: "flex items-center gap-1.5" }, [footerLabel, footerUC]),
      footerBil.el,
    ])
  );
  // Re-reads header/footer (and their labels) for whichever clip is now selected — called on
  // clip switch, override toggle, and panel open, per the spec's own three call sites.
  function refreshFraming() {
    const own = promptOverrides(state.prompts[selected]);
    headerBil.refresh();
    footerBil.refresh();
    headerUC.paint();
    footerUC.paint();
    headerLabel.textContent = own ? "THIS CLIP — HEADER" : "COMMON — HEADER";
    headerLabel.style.color = own ? BRAND : C.muted;
    footerLabel.textContent = own ? "THIS CLIP — SOUND / MUSIC" : "COMMON — SOUND / MUSIC";
    footerLabel.style.color = own ? BRAND : C.muted;
  }

  // ── body: clip list | editor ───────────────────────────────────────────
  const body = el("div", { class: "aos-prompt-edit-body flex-1 flex gap-2.5 min-h-0 flex-col md:flex-row" });
  const listCol = el("div", { class: "w-full md:w-[285px] shrink-0 flex flex-col gap-1.5" });
  const listHdr = el("div", { class: "flex items-center gap-1" });
  listHdr.appendChild(el("div", { text: "CLIPS", class: "text-[10px] tracking-wide", style: { color: C.muted } }));
  const onCountTag = el("div", { class: "text-[9.5px] flex-1", style: { color: C.muted } });
  listHdr.appendChild(onCountTag);
  const addClipBtn = el("button", { type: "button", text: "+", title: "Add clip prompt", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "2px 8px", borderRadius: "5px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` } });
  listHdr.appendChild(addClipBtn);
  const listBox = el("div", { class: "flex-1 overflow-y-auto flex flex-col gap-1 max-h-40 md:max-h-none" });
  listCol.append(listHdr, listBox);

  const editCol = el("div", { class: "flex-1 flex flex-col gap-1.5 min-w-0" });
  const editHdr = el("div", { class: "flex items-center gap-1.5" });
  const editTitle = el("div", { text: "Clip 1", class: "text-xs font-semibold flex-1" });
  const charCount = el("div", { class: "text-[10px]", style: { color: C.muted } });
  const editor = el("textarea", {
    placeholder: "Describe this clip…",
    style: { flex: "1", minHeight: "160px", boxSizing: "border-box", background: C.bg1, color: C.text, border: `1px solid ${C.border}`, borderRadius: "8px", padding: "12px", fontSize: "13px", lineHeight: "1.6", fontFamily: "inherit", outline: "none", resize: "none" },
  }) as HTMLTextAreaElement;
  editor.addEventListener("input", () => {
    state.prompts[selected] = normPrompt(state.prompts[selected]);
    state.prompts[selected].text = editor.value;
    ctx.persist();
    updateCount();
    renderList();
  });
  // Undo / Clear write the language the field is showing (the Korean view keeps the English text as it was).
  const editorUndoClear = undoClearBtns(editor, (v) => {
    state.prompts[selected] = normPrompt(state.prompts[selected]);
    fieldEdit(state.prompts[selected], "text", v);
    updateCount();
    renderList();
  });
  // KO / EN button: the English text is what the model gets, the Korean one is its view.
  const bilOpts = { persist: () => ctx.persist(), protect: () => h3ProtectWords(state), onError: (m: string) => ctx.showPopup(m, true) };
  const editorBil = attachBilingual(editor, { ...bilOpts, target: () => (state.prompts[selected] = normPrompt(state.prompts[selected])), key: "text" });
  editHdr.append(editTitle, charCount, editorUndoClear);

  // Continue this clip from a finished clip's last frame (planned resume) —
  // SPEC_MINIMAX_H3_CONTINUE_AND_EXTEND.md §2. Picking a clip seeds THIS entry's first frame
  // and, since a resume never re-renders what is already done, disables every earlier clip
  // (their "override for this clip" checkbox greys out too) and enables this one onward.
  // Clearing restores the enabled states from the snapshot taken when the pick was made.
  const firstFrameRow = el("div", { class: "shrink-0 flex items-center gap-2 flex-wrap text-[10.5px]", style: { color: C.muted } });
  const firstFrameThumb = el("img", { style: { width: "34px", height: "34px", objectFit: "cover", borderRadius: "5px", border: `1px solid ${C.border}`, display: "none" } }) as HTMLImageElement;
  const firstFrameNote = el("span", { text: "▶ Continue generating the clip.", style: { whiteSpace: "nowrap" } });
  const firstFrameGalleryBtn = el("button", { type: "button", text: "Select from the gallery", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "4px 10px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` } });
  const firstFrameClearBtn = el("button", { type: "button", text: "✕", title: "Stop continuing — restore all clips", style: { display: "none", cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "4px 9px", borderRadius: "6px", background: "transparent", color: C.muted, border: `1px solid ${C.border}` } });
  firstFrameGalleryBtn.addEventListener("click", () => {
    openVideoGalleryPicker((inputFilename, clip) => {
      if (!Array.isArray((state as any)._resumeSnapshot)) {
        (state as any)._resumeSnapshot = (state.prompts || []).map((p) => normPrompt(p).enabled !== false);
      }
      (state.prompts || []).forEach((raw, i) => {
        state.prompts[i] = normPrompt(raw);
        if (i === selected) state.prompts[i].firstFrame = inputFilename;
        state.prompts[i].enabled = i >= selected;
      });
      ctx.persist();
      renderFirstFrameRow();
      renderList();
      renderImageRow();
      ctx.showPopup(`Continuing from ${clip?.filename || "the selected clip"} — clips before this are off.`, false);
    }, { mode: "frame" });
  });
  firstFrameClearBtn.addEventListener("click", () => {
    state.prompts[selected] = normPrompt(state.prompts[selected]);
    state.prompts[selected].firstFrame = "";
    const snap = (state as any)._resumeSnapshot;
    if (Array.isArray(snap)) {
      (state.prompts || []).forEach((raw, i) => {
        state.prompts[i] = normPrompt(raw);
        state.prompts[i].enabled = snap[i] !== false;
      });
      delete (state as any)._resumeSnapshot;
    }
    ctx.persist();
    renderFirstFrameRow();
    renderList();
    renderImageRow();
  });
  // Insert-at-cursor tags — <Picture N>, <Subject N>, <Shot N> — into the clip editor. "N"
  // is inserted literally; the user replaces it with the actual number themselves.
  function insertTagAtCursor(ta: HTMLTextAreaElement, tag: string) {
    const s = ta.selectionStart ?? ta.value.length;
    const e = ta.selectionEnd ?? ta.value.length;
    const token = `<${tag} N>`;
    ta.value = ta.value.slice(0, s) + token + ta.value.slice(e);
    ta.focus();
    ta.setSelectionRange(s + token.length, s + token.length);
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }
  // Centered between "Select from the gallery" (left) and the Continue note (right) —
  // wrapped in a flex:1 div so justify-center actually centers it in the row.
  const tagBtnRow = el("div", { class: "flex-1 flex justify-center gap-1.5" },
    ["Picture", "Subject", "Shot"].map((tag) => {
      const b = el("button", {
        type: "button", text: tag, title: `Insert <${tag} N> at the cursor`,
        style: { cursor: "pointer", fontFamily: "inherit", fontSize: "10px", padding: "4px 8px", borderRadius: "5px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` },
      });
      // mousedown steals focus from the editor before click fires, collapsing its selection
      // to the end — preventDefault keeps the editor focused throughout.
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", () => insertTagAtCursor(editor, tag));
      return b;
    }));
  firstFrameRow.append(firstFrameThumb, firstFrameGalleryBtn, tagBtnRow, firstFrameNote, firstFrameClearBtn);
  const firstFrameHint = el("div", {
    text: "Resuming a multi-clip run: pick the last finished clip, then write the prompts for the "
      + "clips that still need rendering. This clip starts from that clip's final frame (First/Last), "
      + "the ones before it are switched off.",
    class: "shrink-0",
    style: { fontSize: "9.5px", color: C.muted, lineHeight: "1.5" },
  });
  function renderFirstFrameRow() {
    const name = promptFirstFrame(state.prompts[selected]);
    if (name) {
      firstFrameThumb.src = viewUrl(name);
      firstFrameThumb.style.display = "block";
      firstFrameNote.textContent = `Continuing from: ${name}`;
      firstFrameClearBtn.style.display = "inline-block";
    } else {
      firstFrameThumb.style.display = "none";
      firstFrameNote.textContent = "▶ Continue generating the clip.";
      firstFrameClearBtn.style.display = "none";
    }
  }

  // Same "busy, no per-step feedback" banner language as the video preview's own
  // frDetectBanner/fvsrBanner — dim cover + centered glowing text — over the one field a
  // Prompt Write/Refine run is actually about to overwrite.
  const editorWrap = el("div", { class: "flex-1 flex relative", style: { minHeight: "0" } });
  const editorBusyOv = el("div", {
    text: "✨ Writing the prompt…",
    class: "absolute inset-0 flex items-center justify-center text-center hidden",
    style: { zIndex: "5", background: "rgba(0,0,0,0.75)", padding: "0 16px", borderRadius: "8px", color: "#b57bff", fontSize: "18px", fontWeight: "700", textShadow: "0 0 12px rgba(181,123,255,0.5)" },
  });
  editorWrap.append(editorBil.el, editorBusyOv);
  function setEditorBusy(isBusy: boolean, busyLabel?: string) {
    editorBusyOv.textContent = busyLabel || "✨ Writing the prompt…";
    editorBusyOv.classList.toggle("hidden", !isBusy);
    (editor as HTMLTextAreaElement).disabled = isBusy;
    // Whichever of this popup's own Write/Refine OR the main screen's own Write/Refine
    // buttons is running an LLM call locks every clip's prompt field there too, since they
    // all edit the same underlying state.prompts.
    ctx.setPromptBusy?.(isBusy, busyLabel);
  }
  // Clip time override: the clip renders its own length instead of the global clip length. The
  // seconds snap to the model's frame grid (17k+5), so the note shows what is really rendered.
  const timeRow = el("div", { class: "flex items-center gap-2 shrink-0 flex-wrap" });
  const timeChk = el("input", { type: "checkbox" }) as HTMLInputElement;
  timeChk.style.cursor = "pointer";
  const timeChkLbl = el("label", { class: "flex items-center gap-1.5 text-[10.5px] cursor-pointer" }, [timeChk, el("span", { text: "clip time override" })]);
  const timeIn = el("input", { type: "number", min: "1", max: "15", step: "0.5", style: {
    width: "64px", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
    borderRadius: "6px", padding: "3px 6px", fontSize: "11px", fontFamily: "inherit", outline: "none", textAlign: "center",
  } }) as HTMLInputElement;
  const timeNote = el("div", { class: "text-[10px]", style: { color: C.muted } });
  function renderTimeRow() {
    const p = normPrompt((state.prompts || [])[selected] || "") as PromptEntry;
    const on = !!p.timeOverride;
    timeChk.checked = on;
    timeChkLbl.style.color = on ? "#ffb020" : C.muted;
    timeIn.disabled = !on;
    timeIn.style.opacity = on ? "1" : "0.4";
    if (on) timeIn.value = String(Number((p.timeSec || 0).toFixed(2)));
    else timeIn.value = "";
    renderOverrideRow();
    const global = state.clipFrames ?? 192;
    const over = overMaxSec(p);
    timeIn.style.borderColor = over ? C.err : C.border;
    timeNote.style.color = over ? C.err : C.muted;
    timeNote.textContent = over
      ? `set to ${p.timeSec}s - the model renders at most ${MAX_CLIP_SEC}s: set ${MAX_CLIP_SEC}s or less`
      : on
      ? `renders ${clipSecondsFor(state, selected).toFixed(2)}s (${clipFramesFor(state, selected)} frames)`
      : `global ${(global / 24).toFixed(2)}s`;
  }
  function timeChanged() {
    snapClipText(selected);
    editorBil.refresh();
    ctx.persist(); renderTimeRow(); renderList(); refreshPlanTag(); refreshPreviewTag(); ctx.refreshModes?.();
  }
  timeChk.addEventListener("change", () => {
    state.prompts[selected] = normPrompt(state.prompts[selected]);
    const p = state.prompts[selected] as PromptEntry;
    p.timeOverride = timeChk.checked;
    if (timeChk.checked && !(Number(p.timeSec) > 0)) p.timeSec = clipSecForTyped((state.clipFrames ?? 192) / 24);
    timeChanged();
  });
  // Typing: the red flag follows the value as it is typed (a value above 15 s stays red until it is 15 s or less);
  // on change the value is snapped to what the model can render.
  timeIn.addEventListener("input", () => {
    const v = parseFloat(timeIn.value);
    if (!(v > 0) || !state.prompts[selected]) return;
    state.prompts[selected] = normPrompt(state.prompts[selected]);
    (state.prompts[selected] as PromptEntry).timeSec = v;
    timeIn.style.borderColor = v > MAX_CLIP_SEC ? C.err : C.border;
    renderList();
  });
  timeIn.addEventListener("change", () => {
    state.prompts[selected] = normPrompt(state.prompts[selected]);
    const v = parseFloat(timeIn.value);
    if (v > 0) (state.prompts[selected] as PromptEntry).timeSec = clipSecForTyped(v);   // the real render length, in half seconds
    timeChanged();
  });
  function updateCount() {
    refreshPreviewTag();
  }

  const fmtSec = (sec: number) => String(snapHalf(sec));   // list times in half-second steps
  function renderList() {
    clear(listBox);
    let onCount = 0;
    const timeline = clipTimeline(state);
    (state.prompts || []).forEach((raw, i) => {
      const p = normPrompt(raw);
      if (promptEnabled(p)) onCount++;
      const active = i === selected;
      const on = promptEnabled(p);
      const overSec = overMaxSec(p);   // set longer than the model renders: red until the time is 15 s or less
      const item = el("div", {
        class: "flex gap-1 items-center cursor-pointer rounded-md px-1.5 py-1.5",
        style: { background: active ? C.bg3 : C.bg1, border: `1px solid ${overSec ? C.err : active ? BRAND : C.border}`, opacity: on ? "1" : "0.5" },
      }) as HTMLDivElement;
      if (overSec) item.title = `This clip is set to ${p.timeSec} s; the model renders at most ${MAX_CLIP_SEC} s. Set its time to ${MAX_CLIP_SEC} s or less.`;
      item.draggable = true;
      item.addEventListener("dragstart", (e: DragEvent) => {
        e.dataTransfer?.setData("text/plain", String(i));
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      });
      item.addEventListener("dragover", (e: DragEvent) => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = "move"; });
      item.addEventListener("drop", (e: DragEvent) => {
        e.preventDefault();
        const from = Number(e.dataTransfer?.getData("text/plain"));
        const to = i;
        if (!Number.isFinite(from) || from === to || !state.prompts) return;
        const [moved] = state.prompts.splice(from, 1);
        state.prompts.splice(to, 0, moved);
        // Keep the currently-open clip open across the reorder: follow it if it was the one
        // dragged, otherwise shift by ±1 only if the move crossed over it.
        if (selected === from) selected = to;
        else if (from < selected && to >= selected) selected -= 1;
        else if (from > selected && to <= selected) selected += 1;
        ctx.persist();
        renderList();
        loadSelected();
      });
      const cb = el("input", { type: "checkbox" });
      cb.checked = on;
      cb.className = "cursor-pointer";
      cb.addEventListener("click", (e) => e.stopPropagation());
      cb.addEventListener("change", () => {
        state.prompts[i] = normPrompt(state.prompts[i]);
        state.prompts[i].enabled = cb.checked;
        ctx.persist();
        renderList();
      });
      const num = el("div", { text: String(i + 1), class: "w-4 shrink-0 text-center text-[10px] font-bold", style: { color: active ? BRAND : C.muted } });
      // A clip with its own override reads orange-yellow in the list; one whose override is the Asset Library
      // reads pink. The running clock and each shot's range sit under / beside it.
      const ownClip = promptOverrides(p);
      const libClip = ownClip && p.refSource === "library";
      const labelColor = libClip ? "#ff6fb5" : ownClip ? "#ffb020" : C.text;
      const tl = timeline[i];
      const shots = shotRanges(promptText(p), tl.sec);
      const prev = el("div", { class: "flex-1 min-w-0 flex flex-col", style: { gap: "1px" } }, [
        el("div", { text: `${i + 1} - Clip Prompt #${i + 1}`, class: "text-[10.5px] truncate", style: { color: labelColor, fontWeight: ownClip ? "700" : "400" } }),
        el("div", { text: tl.start == null ? "off" : overSec ? `${fmtSec(p.timeSec as number)} sec ⚠ over ${MAX_CLIP_SEC}` : `${fmtSec(tl.start as number)}~${fmtSec(tl.end as number)} sec${p.timeOverride ? " ⏱" : ""}`,
          title: p.timeOverride ? "This clip has its own length" : "Global clip length",
          class: "text-[9.5px]", style: { color: overSec ? C.err : p.timeOverride ? "#ffb020" : C.muted, fontWeight: overSec ? "700" : "400" } }),
        // One-Take: each clip after the first overlaps the one before by 1.625 s, so its place in the stitched video is earlier-shorter.
        ...(tl.fstart != null ? [el("div", { text: `stitched ${fmtSec(tl.fstart)}~${fmtSec(tl.fend as number)} sec`,
          title: "Place in the finished One-Take video (1.625 s overlap with the previous clip removed)",
          class: "text-[9.5px]", style: { color: C.ok } })] : []),
      ]);
      const shotCol = shots.length ? el("div", { class: "flex flex-col shrink-0", style: { gap: "1px" } },
        shots.map((sh) => {
          // A shot that starts after the clip has ended is cut off: shown in red until the clip is longer
          // (clip time override) or the shots are re-timed.
          const late = sh.start >= tl.sec - 0.05;
          return el("div", { text: `[shot ${sh.n}] ${fmtSec(sh.start)}~${fmtSec(late ? sh.start : sh.end)}`,
            title: late ? `Starts at ${fmtSec(sh.start)}s, after this clip ends (${fmtSec(tl.sec)}s)` : "",
            class: "text-[9.5px] whitespace-nowrap", style: { color: late ? C.err : C.muted } });
        })) : null;
      const del = el("button", { type: "button", text: "✕", title: "Remove", style: { flexShrink: "0", cursor: "pointer", background: "transparent", color: C.muted, border: "none", fontSize: "10px", padding: "0 2px" } });
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        if ((state.prompts || []).length <= 1) state.prompts = [{ text: "", firstFrame: "", enabled: true }];
        else state.prompts.splice(i, 1);
        if (selected >= state.prompts.length) selected = state.prompts.length - 1;
        ctx.persist();
        renderList();
        loadSelected();
      });
      item.addEventListener("click", () => {
        selected = i;
        renderList();
        loadSelected();
      });
      item.append(cb, num, prev, ...(shotCol ? [shotCol] : []), del);
      listBox.appendChild(item);
    });
    onCountTag.textContent = onCount < (state.prompts || []).length ? `${onCount}/${(state.prompts || []).length} on` : "";
  }

  function loadSelected() {
    const list = state.prompts || [{ text: "", firstFrame: "", enabled: true }];
    if (selected >= list.length) selected = 0;
    editorBil.refresh();
    editTitle.textContent = `Clip ${selected + 1}`;
    renderTimeRow();
    editorUndoClear.resetStack(); // node v1.22.1 — the shot field's Undo stays within one clip
    refreshFraming();
    renderFirstFrameRow();
    renderImageRow();
    updateCount();
  }

  addClipBtn.addEventListener("click", () => {
    (state.prompts = state.prompts || []).push({ text: "", firstFrame: "", enabled: true });
    selected = state.prompts.length - 1;
    ctx.persist();
    renderList();
    loadSelected();
    editor.focus();
  });

  // ── LOCAL ENHANCE bar (native CLIP — Ollama support removed, SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §6) ──
  // Collapsible (§10) — collapsing hands this whole block's height to the clip editor above it.
  const enhWrap = el("div", { class: "shrink-0 rounded-lg p-2.5 flex flex-col gap-2", style: { background: C.bg1, border: `1px solid ${C.border}` } });
  const enhTop = el("div", { class: "flex items-center gap-2 flex-wrap" });
  const enhCollapseBtn = el("button", { type: "button", text: "▾", title: "Collapse", style: { cursor: "pointer", background: "transparent", color: C.muted, border: "none", fontSize: "11px", padding: "0 2px" } });
  const enhTitle = el("div", { text: "PROMPT WRITE / REFINE", class: "text-[10px] font-bold tracking-wide", style: { color: BRAND } });
  enhTop.append(enhCollapseBtn, enhTitle);
  function renderEnhCollapse() {
    const collapsed = !!state.enhCollapsed;
    enhCollapseBtn.textContent = collapsed ? "▸" : "▾";
    enhCollapseBtn.title = collapsed ? "Expand" : "Collapse";
    // Overrides renderImageRow()'s own enhMode-based display — a mode change while collapsed
    // must not silently reopen the image row underneath it.
    imgRow.style.display = collapsed || enhMode !== "image" ? "none" : "flex";
    enhBottom.style.display = collapsed ? "none" : "flex";
  }
  enhCollapseBtn.addEventListener("click", () => {
    state.enhCollapsed = !state.enhCollapsed;
    ctx.persist();
    renderEnhCollapse();
  });

  const statusTag = el("div", { text: "", class: "text-[10px] flex-1", style: { color: C.muted } });
  enhTop.appendChild(statusTag);

  // The source mode used to be two rows of manual toggle buttons (Text/Image, then
  // First-Last/Reference) — confusing, since the main screen's own generation mode already
  // says which images exist and what they mean. Both are now derived from
  // state.generationMode instead: t2v has no images to show, firstlast means the brief
  // writer sees the main screen's start/end frame, reference means it sees the main screen's
  // reference set. Recomputed at the start of every write/refine run so it can never go
  // stale if the main mode changed while this popup was open.
  const modeTag = el("div", { class: "text-[10px] font-bold", style: { color: C.muted } });
  function deriveModes() {
    const gm = state.generationMode || "t2v";
    enhMode = gm === "t2v" ? "text" : "image";
    state.briefImageMode = gm === "firstlast" ? "fl" : "ref";
    modeTag.textContent = gm === "t2v" ? "✨ Text → Brief"
      : gm === "firstlast" ? "🖼 Image → Brief (First/Last, from the main screen)"
      : "🖼 Image → Brief (Reference, from the main screen)";
    hdrModeTag.textContent = gm === "t2v" ? "Text To Video"
      : gm === "firstlast" ? "Image to Video (F/L)"
      : gm === "reference" ? "Reference to Video"
      : gm;
  }
  enhTop.appendChild(modeTag);

  const targetSel = el("select", { style: { background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px", fontSize: "12px", fontFamily: "inherit" } }, [
    el("option", { value: "one", text: "→ this clip" }),
    el("option", { value: "all", text: "→ split into all clips" }),
  ]);

  const enhBtn = el("button", { type: "button", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "7px 16px", borderRadius: "6px", background: BRAND, color: "#fff", border: "none", fontWeight: "700", display: "inline-flex", alignItems: "center", gap: "6px" } });
  const enhSpin = el("span", { text: "⟳", class: "hidden", style: { animation: "mmh3-spin 0.8s linear infinite", fontSize: "13px" } });
  const enhBtnLabel = el("span", { text: "✨ Prompt Write" });
  enhBtn.append(enhSpin, enhBtnLabel);

  // Refine — revises an ALREADY-WRITTEN prompt from a typed instruction, instead of writing a
  // fresh one from scratch. Modeled on ComfyUI-MiniMaxH3-Prompt-Writer's assemble_refinement():
  // text-only (no re-attached images), current prompt + the instruction go to the same brief
  // model, and the result goes through the exact same review overlay as Prompt Write.
  const refineBtn = el("button", { type: "button", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "7px 16px", borderRadius: "6px", background: C.bg2, color: "#fff", border: `1px solid ${BRAND}`, fontWeight: "700", display: "inline-flex", alignItems: "center", gap: "6px" } });
  const refineSpin = el("span", { text: "⟳", class: "hidden", style: { animation: "mmh3-spin 0.8s linear infinite", fontSize: "13px" } });
  const refineBtnLabel = el("span", { text: "🔧 Prompt Refine" });
  refineBtn.append(refineSpin, refineBtnLabel);

  // native(ComfyUI 그래프로 도는 로컬 LLM)만 인터럽트가 확실히 먹는다 — Ollama/llama.cpp 같은
  // 외부 서버 경유(non-native) 호출은 ComfyUI 큐 밖이라 /interrupt로 못 멈출 확률이 높아서
  // native일 때만 이 버튼을 보여준다.
  const enhStopBtn = el("button", { type: "button", text: "■ Stop", title: "Interrupt the local LLM (ComfyUI queue)", style: { display: "none", cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "7px 12px", borderRadius: "6px", background: "#c0392b", color: "#fff", border: "none", fontWeight: "700" } });
  enhStopBtn.addEventListener("click", async () => {
    enhStopBtn.setAttribute("disabled", "true");
    await interrupt().catch(() => {});
  });

  const lenIn = el("input", { type: "text", placeholder: "3:20", style: { width: "74px", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px", fontSize: "12px", fontFamily: "inherit", outline: "none", textAlign: "center" } }) as HTMLInputElement;
  lenIn.value = state.targetLength || "";
  lenIn.title = "Target length for the whole piece — 3:20 or 200s. Blank = one shot per prompt already in the editor.";
  const lenTag = el("div", { class: "text-[10px] whitespace-nowrap", style: { color: C.muted } });

  function targetPlan() {
    const plan = ctx.currentPlan();
    const secs = parseTargetSeconds(lenIn.value);
    if (!(secs > 0)) return { shots: plan.count, seconds: plan.actualSeconds ?? plan.count * plan.clipSec, clipSec: plan.clipSec, fromField: false };
    const shots = Math.max(1, Math.round(secs / plan.clipSec));
    return { shots, seconds: shots * plan.clipSec, clipSec: plan.clipSec, fromField: true };
  }
  function renderLenTag() {
    const t = targetPlan();
    lenTag.textContent = t.fromField ? `→ ${t.shots} clips × ${t.clipSec.toFixed(2)}s = ${t.seconds.toFixed(1)}s` : `→ ${t.shots} clip${t.shots > 1 ? "s" : ""} (from the editor)`;
  }
  lenIn.addEventListener("input", () => {
    state.targetLength = lenIn.value;
    ctx.persist();
    renderLenTag();
  });

  // Per-clip override (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §1) — the actual render-time
  // reference set (refImages/refImagesMp/refVideos/refAudios/lastFrame), the same fields the
  // left panel's Images accordion edits. Enhance's vision step reads the same resolved list via
  // clipAssets() rather than a separate copy, so there is only ever one active image set per
  // clip, seen by both rendering and vision. Unchecked reads/writes the common state.* set,
  // checked reads/writes this clip's own prompts[selected].* copy, seeded from common on first
  // check. Row ② (this status line + the checkbox) is its own row, separate from the
  // First/Last|Reference mode buttons in row ③ below — those two are unrelated axes (how many
  // images vision reads vs. whether this clip has its own set at all).
  const overrideStatusText = el("span", { text: "Common (shared by all clips)", class: "text-[10.5px] font-semibold" });
  const overrideLabel = el("label", { class: "flex items-center gap-1.5 cursor-pointer text-[10.5px]", style: { color: C.muted, marginLeft: "auto", flexShrink: "0" } });
  const overrideCb = el("input", { type: "checkbox" }) as HTMLInputElement;
  overrideCb.style.cursor = "pointer";
  overrideLabel.append(overrideCb, el("span", { text: "override for this clip" }));
  const overrideRow = el("div", { class: "flex items-center justify-between gap-2" }, [overrideStatusText]);
  overrideCb.addEventListener("change", () => {
    const p = normPrompt(state.prompts[selected]) as PromptEntry;
    state.prompts[selected] = p;
    if (overrideCb.checked && !p.override) {
      p.override = true;
      p.refImages = (state.refImages || []).slice();
      p.refImagesMp = (state.refImagesMp || []).slice();
      p.refVideos = JSON.parse(JSON.stringify(state.refVideos || []));
      p.refAudios = JSON.parse(JSON.stringify(state.refAudios || []));
      if (!p.assetRef) {
        p.refSource = state.refSource || "files";
        p.assetRef = state.assetRef ? { ...state.assetRef, ids: [...(state.assetRef.ids || [])] } : null;
      }
      p.lastFrame = state.lastFrameImage || "";
      p.header = state.promptHeader || "";
      p.footer = state.promptFooter || "";
    } else {
      p.override = overrideCb.checked;
    }
    // Ticking it unfolds LOCAL ENHANCE (where the references are edited) if it is folded; an unfolded one stays as it is.
    if (overrideCb.checked && state.enhCollapsed) { state.enhCollapsed = false; renderEnhCollapse(); }
    ctx.persist();
    refreshFraming();
    renderImageRow();
    renderList();
    renderOverrideRow();
    ctx.refreshModes?.();
  });
  function renderOverrideRow() {
    const own = promptOverrides(state.prompts[selected]);
    overrideCb.checked = own;
    overrideStatusText.textContent = own ? "This clip only" : "Common (shared by all clips)";
    overrideStatusText.style.color = own ? BRAND : C.muted;
    // SPEC_MINIMAX_H3_CONTINUE_AND_EXTEND.md §2 — a clip switched off by "Continue generating
    // the clip" won't render, so its per-clip override is meaningless: grey the checkbox.
    const offForResume = normPrompt(state.prompts[selected]).enabled === false;
    overrideCb.disabled = offForResume;
    overrideLabel.style.color = own ? BRAND : C.text;
    overrideLabel.style.opacity = offForResume ? "0.4" : "1";
    overrideLabel.style.cursor = offForResume ? "not-allowed" : "pointer";
  }

  timeRow.append(timeChkLbl, timeIn, el("div", { text: "sec", class: "text-[10px]", style: { color: C.muted } }), timeNote, overrideLabel);
  editCol.append(editHdr, timeRow, editorWrap, firstFrameRow, firstFrameHint);
  body.append(listCol, editCol);

  const imgRow = el("div", { style: { display: "none", flexDirection: "column", gap: "6px" } });
  function renderImageRow() {
    clear(imgRow);
    imgRow.style.display = enhMode === "image" ? "flex" : "none";
    renderEnhCollapse();
    if (enhMode !== "image") return;

    // First/Last mode has nothing to attach here — the two frames are the main screen's own
    // start/end images (or this clip's "Continue generating the clip" override, below), so
    // this is a read-only preview of what Prompt Write/Refine will actually send, not a
    // second place to edit them.
    if (state.briefImageMode === "fl") {
      // First/Last gets the same Source switch as Reference, kept in step with the main screen
      // (state.refSource): Files / Gallery shows the main screen's frames (read-only here, they are
      // set there or via "Continue generating the clip"); Asset Library shows the frames picked from
      // the Asset tab - the common ones, or this clip's own with the override ticked.
      renderOverrideRow();
      const flModelLine = el("div", { style: { minWidth: "220px" } });
      const ownFL = promptOverrides(state.prompts[selected]);
      const pFL = normPrompt(state.prompts[selected]) as PromptEntry;
      state.prompts[selected] = pFL;
      const useLibFL = (ownFL ? pFL.refSource : state.refSource) === "library";
      const srcToggleFL = sourceToggle(useLibFL ? "library" : "files", (src: string) => {
        if (ownFL) { pFL.refSource = src as "files" | "library"; if (src === "files") pFL.assetRef = null; }
        else { state.refSource = src as "files" | "library"; if (src === "files") state.assetRef = null; }
        ctx.persist(); renderImageRow(); ctx.refreshModes?.();
      });
      let flBody: HTMLElement;
      if (useLibFL) {
        flBody = mountLibraryRefs({
          mode: "firstlast",
          note: ownFL ? "This clip only: First / Last frames from the Asset tab." : "Common: First / Last frames from the Asset tab.",
          getRef: () => (ownFL ? pFL.assetRef : state.assetRef) || emptyAssetRef(),
          onChange: (ref: any) => {
            const n = normalizeAssetRef(ref);
            if (ownFL) pFL.assetRef = n; else state.assetRef = n;
            ctx.persist(); ctx.refreshModes?.();
          },
        }).el;
      } else {
        const ff = promptFirstFrame(state.prompts[selected]) || (flLibrarySource(state) ? "" : state.firstFrameImage || "");
        const lf = clipAssets(state, selected).lastFrame || (flLibrarySource(state) ? "" : state.lastFrameImage || "");
        const thumb = (src: string, tag: string) => {
          const box = el("div", {
            class: "w-[72px] h-[72px] rounded-md flex items-center justify-center overflow-hidden shrink-0",
            style: { border: `1px solid ${C.border}`, background: "#000" },
          });
          if (src) box.appendChild(el("img", { src: viewUrl(src), class: "w-full h-full object-cover" }));
          else box.appendChild(el("div", { text: "none", class: "text-[10px]", style: { color: C.muted } }));
          return el("div", { class: "flex flex-col gap-1 items-center" }, [box, el("div", { text: tag, class: "text-[9.5px]", style: { color: C.muted } })]);
        };
        flBody = el("div", { class: "flex flex-col gap-1.5" }, [
          el("div", { text: "First/Last frame — set on the main screen, or via \"Continue generating the clip\" below.", class: "text-[10px] leading-relaxed", style: { color: C.muted } }),
          el("div", { class: "flex gap-3" }, [thumb(ff, "Start"), thumb(lf, "End")]),
        ]);
      }
      imgRow.append(overrideRow, srcToggleFL, flBody, flModelLine);
      renderModelLine(flModelLine);
      return;
    }
    renderOverrideRow();
    const assets = clipAssets(state, selected);
    const max = imageBriefMax(state.briefImageMode);

    // Row ③ — three columns: images (always) / reference video / reference audio (the latter
    // two only when this clip has its own set — editing the common ones is the left panel's job).
    const cols = el("div", { class: "flex gap-3 items-start flex-wrap" });

    const imgCol = el("div", { class: "flex flex-col gap-1.5", style: { minWidth: "0" } });
    const grid = el("div", { class: "flex gap-1.5 flex-wrap", style: { maxWidth: "534px" } });
    function setImages(list: string[]) {
      const p = normPrompt(state.prompts[selected]) as PromptEntry;
      state.prompts[selected] = p;
      const filtered = list.filter(Boolean).slice(0, 9);
      if (assets.own) p.refImages = filtered; else state.refImages = filtered;
      ctx.persist();
      renderImageRow();
    }
    function slot(i: number) {
      const images = assets.refImages;
      const name = images[i];
      // Ghost tile (§8) — the filename is remembered but gone from input/.
      const missing = !!name && !!ctx.missingAssets?.has(name);
      const box = el("div", {
        class: "relative w-[54px] h-[54px] shrink-0 rounded-md overflow-hidden flex items-center justify-center",
        style: { background: "#000", border: `1px ${missing ? "dashed" : "solid"} ${missing ? C.warn : C.border}`, cursor: name ? "default" : "pointer" },
        title: missing ? `Missing from the input folder:\n${name}` : "",
      });
      if (missing) {
        box.append(
          el("div", { text: "⚠", style: { fontSize: "13px", color: C.warn } }),
          el("div", { text: name, class: "absolute bottom-0 inset-x-0 leading-tight break-all pointer-events-none", style: { color: C.warn, fontSize: "6.5px", background: "rgba(0,0,0,0.6)" } })
        );
        const x = el("button", { type: "button", text: "✕", title: "Remove", style: { position: "absolute", top: "0", right: "0", cursor: "pointer", fontSize: "11px", background: "rgba(0,0,0,0.6)", color: "#fff", border: "none", padding: "1px 4px" } });
        x.addEventListener("click", (e) => {
          e.stopPropagation();
          const list = images.slice();
          list.splice(i, 1);
          setImages(list);
        });
        box.appendChild(x);
      } else if (name) {
        box.appendChild(el("img", { src: viewUrl(name), class: "w-full h-full object-cover" }));
        const x = el("button", { type: "button", text: "✕", title: "Remove", style: { position: "absolute", top: "0", right: "0", cursor: "pointer", fontSize: "11px", background: "rgba(0,0,0,0.6)", color: "#fff", border: "none", padding: "1px 4px" } });
        x.addEventListener("click", (e) => {
          e.stopPropagation();
          const list = images.slice();
          list.splice(i, 1);
          setImages(list);
        });
        box.appendChild(x);
        // <Picture N> is the prompt token that names this slot.
        dragReorder(box, i, (from, to) => {
          const list = images.slice();
          const [moved] = list.splice(from, 1);
          list.splice(to, 0, moved);
          setImages(list);
        });
      } else {
        box.appendChild(el("div", { text: "+img", class: "text-[9px] pointer-events-none", style: { color: C.muted } }));
        const inp = el("input", { type: "file", accept: "image/*", style: { display: "none" } }) as HTMLInputElement;
        async function take(f: File) {
          if (!f) return;
          try {
            const uploaded = await uploadImage(f);
            const list = images.slice();
            list[i] = uploaded;
            setImages(list);
          } catch (e: any) {
            ctx.showPopup(`Upload failed: ${e.message} (check that ComfyUI is running)`, true);
          }
        }
        box.addEventListener("click", () => inp.click());
        inp.addEventListener("change", async () => {
          if (inp.files?.[0]) await take(inp.files[0]);
          inp.value = "";
        });
        // 드래그앤드롭 — 탐색기로 찾는 방식(클릭) 외에 파일을 끌어다 놓아도 업로드된다.
        box.addEventListener("dragover", (e) => { e.preventDefault(); box.style.borderColor = BRAND; });
        box.addEventListener("dragleave", () => { box.style.borderColor = C.border; });
        box.addEventListener("drop", async (e) => {
          e.preventDefault();
          box.style.borderColor = C.border;
          const f = e.dataTransfer?.files?.[0];
          if (f) await take(f);
        });
        box.appendChild(inp);

        // 다른 도구들의 이미지 업로드 슬롯과 동일한 갤러리 선택 버튼 — 여기만 빠져 있었다.
        const galleryBtn = el("button", { type: "button", text: "🖼", title: "Pick from gallery", style: { position: "absolute", bottom: "1px", left: "1px", zIndex: "1", cursor: "pointer", fontSize: "9px", background: "rgba(0,0,0,0.65)", color: "#fff", border: "none", borderRadius: "3px", width: "16px", height: "16px", padding: "0" } });
        galleryBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          openImageGalleryPicker((name) => {
            const list = images.slice();
            list[i] = name;
            setImages(list);
          }, INPUT_TOOL_ID);
        });
        box.appendChild(galleryBtn);
      }
      return box;
    }
    const filled = assets.refImages.length;
    const count = Math.min(9, filled + 1);
    for (let i = 0; i < count; i++) grid.appendChild(slot(i));

    const note = el("div", { class: "text-[10px] leading-relaxed", style: { color: C.muted } });
    note.textContent = `${filled}/9 image(s) for this clip. Prompt Write reads the first ${Math.min(filled, max)}.`;
    // The Brief / Vision line runs the full width of the panel, under the band: inside the
    // image column the long model paths wrapped into several short lines.
    const modelLine = el("div", { style: { minWidth: "220px" } });
    // Library assets / project for whoever owns this attach area (this clip when overriding,
    // else the node's common set) - when set they replace the file slots below.
    const own = assets.own;
    const pOwn = normPrompt(state.prompts[selected]) as PromptEntry;
    state.prompts[selected] = pOwn;
    const libBlock = mountLibraryRefs({
      mode: "reference", sideReport: true,
      note: own ? "This clip only: assets or a project from the Asset tab." : "Common: assets or a project from the Asset tab.",
      getRef: () => (own ? pOwn.assetRef : state.assetRef) || emptyAssetRef(),
      getPrompt: () => editor.value || "",
      onChange: (ref: any) => {
        const n = normalizeAssetRef(ref);
        if (own) pOwn.assetRef = n; else state.assetRef = n;
        ctx.persist(); ctx.refreshModes?.();
      },
    });
    // One source at a time: the file slots (images, video, audio) or the library. Switching to
    // Files drops the library choice so nothing stays active out of sight.
    const useLib = (own ? pOwn.refSource : state.refSource) === "library";
    const srcToggle = sourceToggle(useLib ? "library" : "files", (src: string) => {
      if (own) { pOwn.refSource = src as "files" | "library"; if (src === "files") pOwn.assetRef = null; }
      else { state.refSource = src as "files" | "library"; if (src === "files") state.assetRef = null; }
      ctx.persist(); renderImageRow(); ctx.refreshModes?.();
    });
    if (useLib) {
      // The Asset Library block takes the whole width: the picker on the left, the Load result beside it.
      imgCol.style.width = "100%"; imgCol.style.flex = "1";
      imgCol.append(srcToggle, libBlock.el);
    }
    else imgCol.append(srcToggle, grid, note);
    cols.appendChild(imgCol);

    if (assets.own && !useLib) {
      // Render inputs, never shown to the vision model — feeding clips to it would restrict
      // which model can be used and cost far more time, for something that helps write a
      // prompt rather than make the video. Same slots the left panel uses (buildClipMediaSlots),
      // pointed at this clip's own arrays.
      const p = normPrompt(state.prompts[selected]) as PromptEntry;
      state.prompts[selected] = p;
      const vids = p.refVideos || (p.refVideos = []);
      const auds = p.refAudios || (p.refAudios = []);
      const vidCol = el("div", { class: "flex flex-col gap-1.5" }, [
        el("div", { text: "Reference video (this clip)", class: "text-[9.5px] tracking-wide", style: { color: C.muted } }),
        buildClipMediaSlots("video", vids, ctx, renderImageRow, (onPicked) => openVideoGalleryPicker(onPicked), ctx.missingAssets),
      ]);
      cols.appendChild(vidCol);
      const audCol = el("div", { class: "flex flex-col gap-1.5" }, [
        el("div", { text: "Reference audio (this clip)", class: "text-[9.5px] tracking-wide", style: { color: C.muted } }),
        buildClipMediaSlots("audio", auds, ctx, renderImageRow, (onPicked) => openAudioGalleryPicker(onPicked), ctx.missingAssets),
      ]);
      cols.appendChild(audCol);
    }

    imgRow.append(overrideRow, cols, modelLine);
    renderModelLine(modelLine);
    renderEnhCollapse();
  }

  const enhBottom = el("div", { class: "flex items-center gap-2 flex-wrap" });
  enhBottom.append(targetSel, el("div", { text: "Length", class: "text-[11px]", style: { color: C.muted } }), lenIn, lenTag);
  enhWrap.append(enhTop, imgRow, enhBottom);

  // Brief / Vision line — full model names, one per row, clickable: opens the LLM Setting
  // popup (the Settings pickers for these two) so the model can be changed without leaving
  // Prompt Edit. Mirrors the node's renderModelSel (node 9378d44).
  function renderModelLine(target: HTMLElement) {
    clear(target);
    const needImage = enhMode === "image";
    const bBackend = state.h3BriefBackend;
    const vBackend = state.h3VisionBackend;
    const bOR = bBackend === "openrouter", vOR = vBackend === "openrouter";
    const bLlama = bBackend === "llamagguf", vLlama = vBackend === "llamagguf";
    const bCustom = bBackend === "custom", vCustom = vBackend === "custom";
    const customName = (base: string, model: string) => model ? `Custom:${model}${base ? ` @ ${base}` : ""}` : null;
    // Full names, nothing cut off: the line wraps instead of ending in an ellipsis.
    const brief = bCustom ? customName(state.h3CustomBriefBase, state.h3CustomBriefModel)
      : bLlama ? (state.h3LlamaBriefModel ? `Llama:${state.h3LlamaBriefModel}` : null)
      : bOR ? `OR:${state.h3OrModelBrief || "default"}`
      : (state.nativeBriefClip || null);
    // Vision has no GGUF model of its own — it reuses Brief's, only the mmproj differs.
    const vision = vCustom ? customName(state.h3CustomVisionBase, state.h3CustomVisionModel)
      : vLlama ? (state.h3LlamaVisionModel ? `Llama:${state.h3LlamaVisionModel}+${state.h3LlamaVisionMmproj || "none"}` : null)
      : vOR ? `OR:${state.h3OrModelVision || "default"}`
      : (state.nativeVisionClip || null);
    const openQuick = () => ctx.openLlmQuickSettings?.(() => { renderImageRow(); });
    const lineStyle: Record<string, string> = { fontSize: "10px", color: C.text, cursor: "pointer", lineHeight: "1.5",
      whiteSpace: "normal", overflowWrap: "anywhere", textDecoration: "underline dotted", textUnderlineOffset: "2px" };
    const anyNative = !bOR && !bLlama && !bCustom || needImage && !vOR && !vLlama && !vCustom;
    if (anyNative && !clipModels.length) {
      target.appendChild(el("div", {
        text: "Could not load the CLIP list — check the ComfyUI connection",
        title: "Click to open LLM Setting", onclick: openQuick,
        style: { ...lineStyle, fontSize: "10.5px", color: C.warn },
      }));
      return;
    }
    if (!brief || (needImage && !vision)) {
      target.appendChild(el("div", {
        text: !brief ? "Brief: not set — click to pick a CLIP/GGUF model or switch backend."
                     : "Vision: not set — click to pick a CLIP/GGUF model or switch backend.",
        title: "Click to open LLM Setting",
        onclick: openQuick,
        style: { ...lineStyle, fontSize: "10.5px", color: C.warn },
      }));
      return;
    }
    // Brief and Vision each get their own line, so a long model path stays on one line.
    const lines = needImage ? [`Brief: ${brief}`, `Vision: ${vision}`] : [`Brief: ${brief}`];
    target.appendChild(el("div", {
      title: "Click to change the Brief / Vision models",
      onclick: openQuick,
      style: { cursor: "pointer" },
    }, lines.map((t) => el("div", { text: t, style: lineStyle }))));
  }

  async function refreshEnhanceModels() {
    if (!clipModels.length) {
      statusTag.textContent = "Loading CLIP list…";
      const d = await getModels();
      clipModels = (d.text_encoders || []).filter((x) => x !== "none");
      statusTag.textContent = clipModels.length ? `${clipModels.length} CLIP(s) found` : "⚠ Could not fetch the text encoder list from ComfyUI";
      statusTag.style.color = clipModels.length ? C.muted : C.warn;
    }
    renderImageRow();
  }

  async function loadSystemPrompt() {
    const d = await getSystemPrompt("minimax");
    systemPrompt = d.instruction || "";
    if (systemPrompt) {
      srcTag.textContent = `system prompt: ${d.name || "Minimax H3"} (${d.source === "TJ_NODE" ? "from TJ_NODE" : "built-in"})`;
    } else {
      srcTag.textContent = d.needsRestart ? "⚠ The ComfyUI backend doesn't support this route yet (restart needed)" : "system prompt unavailable — check the ComfyUI connection";
      srcTag.style.color = C.warn;
    }
  }

  // Labeled key:value header block, same shape as ComfyUI-MiniMaxH3-Prompt-Writer's
  // assemble_request() user_content ("Mode: ...\nDuration: ...\n\nReference manifest...\n\n
  // Creative brief:\n...") — the label wording is copied closely; what differs is only our
  // own output shape (shot-separated brief text, not their 6-section MiniMax H3 schema — our
  // own system prompt already governs that, this is just the same technique for framing
  // the request).
  // "원테이크 / 원 테이크 / onetake / one take / one-take" in the prompt switches on the One-Take mode and its prompt
  // rules by itself (Continuity = One-Take (latent), "Write prompts with the One-Take rules" ticked).
  const ONE_TAKE_WORD = /원\s*테이크|one[\s-]*take/i;
  // `viaMenu`: the One-Take item of the Write menu asks for it too, no keyword needed.
  function autoOneTake(text: string, viaMenu = false) {
    if (oneTakeLlmOn(state) || !(viaMenu || ONE_TAKE_WORD.test(text || ""))) return;
    state.continuityMode = "onetake";
    state.oneTakeLlm = true;
    ctx.persist();
    ctx.refreshModes?.();   // redraws the Continuity panel; it falls back to None when One-Take cannot run here
    if (state.continuityMode === "onetake") {
      ctx.showPopup(`${viaMenu ? "One-Take Write" : "One-Take found in the prompt"}: Continuity is now One-Take (latent) and the One-Take prompt rules are on.`, false);
    } else {
      ctx.showPopup(`${viaMenu ? "One-Take Write" : "One-Take found in the prompt"}, but One-Take (latent) is not available here (update the TJ_NODE pack) - writing without it.`, true);
    }
  }

  let writeTarget = "all";   // set by doWrite: "one" = this clip, "all" = split into all clips
  // What the Write in progress is (the Prompt Write menu): "single" = the normal Write; "longshot" = ONE prompt whose shot times run
  // over the whole piece, cut into clips in the result window; "onetake" = clips written with the One-Take rules from a total length.
  // The result window keeps the kind (reviewWriteKind) so it applies the answer the same way.
  let writeKind = "single", reviewWriteKind = "single";
  const oneTakeNow = () => writeKind === "onetake" || oneTakeLlmOn(state);
  const oneTakeReview = () => reviewWriteKind === "onetake" || oneTakeLlmOn(state);
  const fmtClock = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${(sec - Math.floor(sec / 60) * 60).toFixed(3).padStart(6, "0")}`;
  function buildUserPrompt(baseText: string, imageSummary: string, lib: any = null) {
    const one = writeTarget === "one";
    const t0 = targetPlan();
    // Each clip has its own length (clip time override), so the request lists them.
    const lens = one ? [clipSecondsFor(state, selected)]
      : t0.fromField ? Array.from({ length: t0.shots }, (_, k) => clipSecondsFor(state, k))
      : activePrompts(state).map(({ i }: { i: number }) => clipSecondsFor(state, i));
    const t = { shots: one ? 1 : t0.shots, seconds: lens.reduce((a, b) => a + b, 0) || t0.seconds, clipSec: lens[0] || t0.clipSec };
    const sameLen = lens.every((sec) => Math.abs(sec - lens[0]) < 0.001);
    const modeLabel = state.generationMode === "reference" ? "Reference"
      : state.briefImageMode === "fl" ? "First/Last frame" : "Text/Image → Brief";
    const lines = [
      `Mode: ${modeLabel}`,
      sameLen
        ? `Target duration: ${t.seconds.toFixed(2)} seconds total, split into ${t.shots} shot(s) of ~${t.clipSec.toFixed(2)}s each.`
        : `Target duration: ${t.seconds.toFixed(2)} seconds total, split into ${t.shots} clips of ${lens.map((sec) => `${sec.toFixed(2)}s`).join(", ")}.`,
    ];
    if (writeKind === "longshot" && !one) {
      // a long shot: ONE brief timed over the whole piece (the clips are cut from it afterwards)
      const edges: number[] = []; let acc = 0;
      for (const l of lens) { edges.push(acc); acc += l; }
      lines.push(
        `LONG SHOT. Write ONE brief for the whole piece, ${t.seconds.toFixed(1)} seconds in total, as one continuous long shot. `
        + `Shot times run over the WHOLE piece: "At MM:SS.mmm" is counted from the start of the piece (from 00:00.000 up to ${fmtClock(t.seconds)}), `
        + `never restarted for a clip. Every time stays below ${fmtClock(t.seconds)}: 11.5 seconds is written 00:11.500, never 01:11.500.`,
        `The piece will afterwards be cut into ${t.shots} consecutive clips (${edges.map((e, k) => `${fmtClock(e)}-${fmtClock(e + lens[k])}`).join(", ")}). `
        + "Start a new [Shot N] inside every one of those windows, at about the time the window opens, so every clip gets its own opening "
        + "and the shots cover the whole length without gaps. Keep the same people, place, light and style from one window to the next.",
        "The long shot is ONE event moving forward in time, not the same moment filmed again. Every window picks up exactly where the previous window "
        + "ended (the same pose, position, direction and speed it ended on), and its first [Shot N] opens from that state: never restart from the "
        + "piece's opening pose, and never repeat an earlier window's action (a person already walking does not stand still again). "
        + "The camera angle, framing and lens may change from one window to the next, and the place may move on with the action, but the action itself keeps going.",
        "The reference pictures are used as the original image only in the FIRST window (its opening matches them). In every later window they only "
        + "keep the people, outfits, style and place consistent: those windows are not tied to the pictures' composition or pose and do not start from it.",
        "Write the shared header sections (subject_definitions, summary, retention_analysis, SCENARIO, technical_settings) once, then the "
        + "[Shot N] blocks in order (the first [Shot 1] has no timestamp), then overall_soundscape and non_diegetic_music once. "
        + "Do not separate clips with --- : this is a single brief.",
      );
    } else if (t.shots > 1) {
      lines.push(
        `Write exactly ${t.shots} clips, separated by a line containing only ---. Every clip is its own video: write each one `
        + "as a full brief with the labels subject_definitions:, summary:, retention_analysis:, SCENARIO:, technical_settings:, "
        + "detailed_description: (followed by the [Shot N] blocks), overall_soundscape: and non_diegetic_music:.",
        "Time restarts in every clip: each clip begins at [Shot 1] with no timestamp, and the later shots of the SAME clip use "
        + "\"At MM:SS.mmm\" counted from that clip's own start. Never continue the time or the shot numbers from one clip to the next. "
        + "The shots of a clip must add up to that clip's own length.",
      );
    }
    if (oneTakeNow()) {
      // The clip before the one being written (target "one"): how it ends is what this one has to open with.
      let prevEnding = "";
      if (one && selected > 0) {
        const prev = promptText(normPrompt(state.prompts[selected - 1])).trim();
        prevEnding = (prev.split(/\n\s*\n/).pop() || "").replace(/\s+/g, " ").slice(-600);
      }
      lines.push("", oneTakeRules(lens, prevEnding));
    }
    // Library references are named by @token (the library node turns them into the model's tags),
    // so the numbered-tag manifest is replaced by the token list.
    const refCount = lib ? 0 : state.generationMode === "reference" ? (state.refImages || []).length : 0;
    lines.push(
      "",
      "Reference manifest:",
      lib ? lib.text : refCount ? `${refCount} reference image(s) supplied; refer to them as <Picture 1>…<Picture ${refCount}>.` : "None"
    );
    if (imageSummary) {
      if (state.briefImageMode === "fl") {
        lines.push("", "The following images were analyzed in order: image 1 is the STARTING frame, image 2 is the ENDING frame.", "", imageSummary);
      } else {
        lines.push("", `The following images were analyzed in order — use <Picture 1>…<Picture ${imageSummary.split("\n").length}> references for this brief.`, "", imageSummary);
      }
    }
    lines.push("", H3_REALISM_RULES);
    lines.push("", "Creative brief:", baseText || "(no text supplied — base the brief on the image analysis above)");
    // A last, plain restatement of the rules a long system prompt's earlier instructions are
    // most likely to drift away from, placed as the very last thing the model reads before
    // writing — the same "final contract" technique ComfyUI-MiniMaxH3-Prompt-Writer uses (its
    // assembly.py's _final_contract() appends a mode-specific grounding check to the end of
    // the USER message, not the system prompt, specifically for this recency effect; wording
    // below is adapted from that same closing paragraph). The frame-anchored scenario's own
    // instruction to invent a bridging action between two frames is a documented exception,
    // which is why this says "only the minimum needed" rather than banning invention outright.
    lines.push(
      "",
      "Final grounding check: stay grounded in what the request and any images/video/audio "
      + "actually show — invent only the minimum needed to connect frames or fulfill the request, "
      + "never unrelated actions, props, on-screen text, dialogue, or locations. An explicit user "
      + "instruction always outranks a default assumption. Treat every explicitly assigned reference "
      + "role (voice, motion, style, etc.) as exclusive — use only that role's content, do not also "
      + "pull in its other visible traits. Do not invent music or ambient sound beyond what the "
      + "request asks for or clearly implies. Never pad solely to reach a length — use only what the "
      + "target duration above actually needs. Return only the complete brief text, no commentary "
      + "outside it."
    );
    return lines.join("\n");
  }

  // Refine: revise an already-written prompt from a typed instruction. Structure and wording
  // closely follow ComfyUI-MiniMaxH3-Prompt-Writer's assemble_refinement(): the opening
  // "rewrite / return only / do not discuss" instruction, current-prompt + revision-instruction
  // block, a reference-preservation rule (their version is scoped to <Audio N> tags because
  // that node's Reference mode uses audio/video assets we don't; ours is <Picture N>, the only
  // reference tag our own brief format uses), and a final grounding check appended last for the
  // same recency effect — text-only, no images re-attached, exactly like their version ("media
  // is intentionally not attached"). The OUTPUT stays our own shot-separated brief format
  // throughout; only the prompt-construction technique is borrowed.
  function buildRefineUserPrompt(currentPrompt: string, instruction: string, imageSummary = "", lib: any = null, common: { header?: string; footer?: string } | null = null) {
    const lines: string[] = [
      "Rewrite the current H3 brief according to the revision instruction. Return only the complete revised brief. Do not discuss the changes.",
      "",
      "Current prompt:",
      currentPrompt || "(empty)",
      "",
    ];
    // The Common opening / tail is put around this prompt when the clip is made, so it is not in the text above:
    // show it, or the rewrite repeats or contradicts it.
    const commonHeader = (common?.header || "").trim(), commonFooter = (common?.footer || "").trim();
    if (commonHeader || commonFooter) {
      lines.push(
        "Common prompt (placed before and after the current prompt when the video is made — read it so the revised "
        + "brief fits it: do not repeat it, do not contradict it, and do not include it in your answer):",
        ...(commonHeader ? ["Opening:", commonHeader] : []),
        ...(commonFooter ? ["Tail:", commonFooter] : []),
        "",
      );
    }
    if (imageSummary) {
      lines.push(
        state.briefImageMode === "fl"
          ? "The images currently attached were analyzed in order: image 1 is the STARTING frame, the last one is the ENDING frame. They may differ from what the current prompt describes — update the prompt so it matches these images."
          : `The images currently attached were analyzed in order and are the <Picture 1>…<Picture ${imageSummary.split("\n").length}> references. They may differ from what the current prompt describes — update the prompt so it matches these images.`,
        "",
        imageSummary,
        "",
      );
    }
    if (lib) lines.push(lib.text, "");
    if (oneTakeLlmOn(state)) {
      lines.push("This brief is one clip of a One-Take run: keep a single [Shot 1] (later beats as \"At 00:02.000, ...\" in the same paragraph), "
        + "keep the clip ending in motion with its exact end state, and keep the opening that copies the previous clip's end state, "
        + "unless the instruction asks otherwise.", "");
    }
    lines.push(
      "Revision instruction:",
      instruction,
      "",
      lib
        ? "Reference revision rule: preserve each existing @token that the revision instruction does not ask to change. Only add or remove an @token when the instruction's meaning actually calls for it, and use only the tokens listed above."
        : "Reference revision rule: preserve each existing <Picture N> tag that the revision instruction does not ask to change. Only add, remove, or renumber a <Picture N> tag when the instruction's meaning actually calls for it.",
      "",
      "Final grounding check: keep everything from the current prompt that the " + (imageSummary ? "instruction or the attached images don't call for changing. " : "instruction doesn't ask you to change. ") + "Apply only what the instruction actually asks for — do not invent unrelated actions, props, on-screen text, dialogue, locations, music or ambient sound beyond what it asks for or clearly implies. Return only the complete revised prompt, no commentary outside it.",
    );
    return lines.join("\n");
  }

  const VISION_SYSTEM_PROMPT = "Describe this image factually and concisely for a video director: subject appearance, pose, expression, setting, lighting. Plain prose, no formatting, no preamble, 2-4 sentences.";

  let progTimer: number | undefined;
  let progStart = 0;
  let progStage = "";
  function progressStart() {
    progStart = Date.now();
    progTimer = window.setInterval(progressTick, 1000);
    progressTick();
  }
  function progressStage(text: string) {
    progStage = text;
    progressTick();
  }
  function progressTick() {
    const s = Math.round((Date.now() - progStart) / 1000);
    statusTag.textContent = s > 30 ? `${progStage} (${s}s) — a cold model load can take a while past this point` : `${progStage} (${s}s)`;
    statusTag.style.color = BRAND;
  }
  function progressStop() {
    if (progTimer) window.clearInterval(progTimer);
    progTimer = undefined;
  }

  // Auto Prompt has nobody to show a popup to: a problem throws so Generate stops.
  const failWrite = (auto: boolean, msg: string) => { if (auto) throw new Error(msg); ctx.showPopup(msg, true); };
  function briefBackendCheck(auto = false): { briefOR: boolean; briefLlama: boolean; briefCustom: boolean } | null {
    const briefOR = state.h3BriefBackend === "openrouter";
    const briefLlama = state.h3BriefBackend === "llamagguf";
    const briefCustom = state.h3BriefBackend === "custom";
    if (!briefOR && !briefLlama && !briefCustom && !state.nativeBriefClip) {
      failWrite(auto, "Set a Brief CLIP (or switch the Brief backend to OpenRouter/Llama GGUF in Settings).");
      return null;
    }
    if (briefOR && !String(state.h3OrModelBrief || (state as any).h3OrModel || "").trim()) {
      failWrite(auto, OR_MODEL_MISSING);
      return null;
    }
    if (briefLlama && !state.h3LlamaBriefModel) {
      failWrite(auto, "No Llama GGUF brief model set — pick one in Settings.");
      return null;
    }
    if (briefCustom && !(state.h3CustomBriefBase && state.h3CustomBriefModel)) {
      failWrite(auto, "Connect Custom (Brief) needs an API base URL and a model ID - set them in Settings.");
      return null;
    }
    return { briefOR, briefLlama, briefCustom };
  }

  // First/Last frames picked from the Asset Library for the clip being edited (null = file frames).
  function flLibraryIds(): { first: string | null; last: string | null } {
    const a = clipAssets(state, selected);
    const p: any = (state.prompts || [])[selected] || {};
    const lib: any = (a.own ? p.refSource : state.refSource) === "library" ? a.assetRef : null;
    return { first: lib?.first || null, last: lib?.last || null };
  }

  // The vision pass reads pictures from input/, so a library frame is copied there first, scaled
  // to 1 MP like every other picture sent to the vision model (one fixed name per asset, overwritten each time).
  async function libraryFrameFile(id: string): Promise<string> {
    const bitmap = await createImageBitmap(await (await fetch(reflib.fileUrl({ id }))).blob());
    const scale = Math.min(1, Math.sqrt(1024 * 1024 / (bitmap.width * bitmap.height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const jpg = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b as Blob), "image/jpeg", 0.92));
    return uploadImage(new File([jpg], `h3lib_${id}.jpg`, { type: "image/jpeg" }));
  }

  // attachedImages() plus the First/Last frames of the Asset Library, which are not file names.
  async function attachedImagesResolved(): Promise<string[]> {
    if (enhMode === "image" && state.briefImageMode === "fl") {
      const { first, last } = flLibraryIds();
      if (first || last) return Promise.all([first, last].filter(Boolean).map((x) => libraryFrameFile(x as string)));
    }
    return attachedImages();
  }

  // The pictures this clip will actually be made from — the First/Last pair shown in the
  // preview row, or the reference set (this clip's own, or the main screen's).
  function attachedImages(): string[] {
    if (enhMode !== "image") return [];
    // Library assets are described from their library record instead (see libraryContext).
    if (libraryRefFor(clipAssets(state, selected), state.generationMode)) return [];
    if (state.briefImageMode === "fl") {
      const ff = promptFirstFrame(state.prompts[selected]) || (flLibrarySource(state) ? "" : state.firstFrameImage || "");
      const lf = clipAssets(state, selected).lastFrame || (flLibrarySource(state) ? "" : state.lastFrameImage || "");
      return [ff, lf].filter(Boolean);
    }
    return clipAssets(state, selected).refImages.slice(0, imageBriefMax(state.briefImageMode)).filter(Boolean);
  }

  // The library references of the clip being edited, described for the LLM (null for a file clip).
  // Cached for a few seconds (shared with the main prompt boxes): typing "@" asks for it on every keystroke.
  const libraryContextForClip = () => libraryContextCached(libraryRefFor(clipAssets(state, selected), state.generationMode));
  attachAtComplete(editor, async () => (await libraryContextForClip())?.items || []);

  // Vision pass shared by Prompt Write and Prompt Refine: returns the "Image N: ..." text.
  async function describeImages(images: string[], onStage: (s: string) => void = progressStage): Promise<string> {
    if (!images.length) return "";
    const visionOR = state.h3VisionBackend === "openrouter";
    const visionLlama = state.h3VisionBackend === "llamagguf";
    const visionCustom = state.h3VisionBackend === "custom";
    let imageSummary: string;
    if (visionLlama && state.h3LlamaImageMode === "batch" && images.length > 1) {
      // Setting "Analyze images: All images at once": one request carrying every picture. Only for models that accept
      // several pictures; the answer must keep them apart, so ask for "Image N:" lines like the other batch paths.
      onStage(`Analyzing ${images.length} images…`);
      const prompt = `${VISION_SYSTEM_PROMPT} There are ${images.length} images, in order. Describe each one separately, each on its own line starting with "Image N: ".`;
      const all: string[] = [];
      for (const im of images) all.push(await imageToB64(im));
      imageSummary = String(await analyzeImagesLlamaBatch(all, state.h3LlamaVisionModel, state.h3LlamaVisionMmproj, prompt, state.h3LlamaNCtx, state.h3LlamaMaxTokens) || "").trim();
    } else if (visionLlama) {
      // The shared /tj_studio_one/llm/image_to_prompt route takes one image per call, so loop client-side.
      const lines: string[] = [];
      for (let i = 0; i < images.length; i++) {
        onStage(`Analyzing image ${i + 1}/${images.length}…`);
        const b64 = await imageToB64(images[i]);
        const desc = await analyzeImageLlama(b64, state.h3LlamaVisionModel, state.h3LlamaVisionMmproj, VISION_SYSTEM_PROMPT, state.h3LlamaNCtx, state.h3LlamaMaxTokens);
        lines.push(String(desc || "").trim());
      }
      imageSummary = lines.join("\n");
    } else {
      onStage(visionOR
        ? `Analyzing ${images.length} image(s) (OpenRouter)…`
        : `Analyzing ${images.length} image(s) (native, one batch)…`);
      const prompt = `${VISION_SYSTEM_PROMPT} There are ${images.length} images, in order. Describe each one separately, each on its own line starting with "Image N: ".`;
      imageSummary = (visionCustom
        ? await analyzeImagesCustom(images, prompt, { baseUrl: state.h3CustomVisionBase, model: state.h3CustomVisionModel, context: state.h3CustomVisionCtx })
        : visionOR
        ? await analyzeImagesOpenRouter(images, prompt, state.h3OrModelVision || state.h3OrModelBrief)
        : await analyzeImagesNative(state.nativeVisionClip, images, prompt)).trim();
    }
    // The vision model doesn't reliably number its own lines (a real 4-image run came back
    // 1/4/5/6), and the brief model is told they are <Picture 1>…<Picture N> strictly by
    // position — so re-label every line by its actual position.
    return imageSummary
      .split("\n")
      .filter((line) => line.trim())
      .map((line, i) => line.replace(/^\s*(?:Image|Picture)\s*\d+\s*:/i, `Image ${i + 1}:`))
      .join("\n");
  }

  // Both Write and Refine check the vision backend the same way.
  function visionBackendCheck(auto = false): boolean {
    const visionOR = state.h3VisionBackend === "openrouter";
    const visionLlama = state.h3VisionBackend === "llamagguf";
    const visionCustom = state.h3VisionBackend === "custom";
    if (!visionOR && !visionLlama && !visionCustom && !state.nativeVisionClip) {
      failWrite(auto, "Set a Vision CLIP (or switch the Vision backend to OpenRouter/Llama GGUF in Settings).");
      return false;
    }
    if (visionOR && !String(state.h3OrModelVision || state.h3OrModelBrief || "").trim()) {
      failWrite(auto, OR_MODEL_MISSING);
      return false;
    }
    if (visionLlama && !state.h3LlamaVisionModel) {
      failWrite(auto, "No Llama GGUF vision model set — pick one in Settings.");
      return false;
    }
    if (visionCustom && !(state.h3CustomVisionBase && state.h3CustomVisionModel)) {
      failWrite(auto, "Connect Custom (Vision) needs an API base URL and a model ID - set them in Settings.");
      return false;
    }
    return true;
  }

  // `auto` (Auto Prompt, run when Generate is pressed): nothing is asked or reviewed - the clip's whole
  // text goes to the model as one request and the whole answer replaces it. Problems throw so Generate stops.
  async function doWrite(opts?: { auto?: boolean; kind?: string }) {
    const auto = opts?.auto === true;
    if (busy) return;
    recordUserClip();
    writeKind = !auto && (opts?.kind === "longshot" || opts?.kind === "onetake") ? opts.kind : "single";
    // A long shot is made of separate clips (no chaining), each rendered from the references, so it only works in Reference mode.
    if (writeKind === "longshot" && state.generationMode !== "reference") {
      state.generationMode = "reference";
      ctx.persist();
      ctx.refreshModes?.();
      if (state.generationMode === "reference") ctx.showPopup("Long Shot Write: switched to Reference mode (a long shot is rendered from the reference images).", false);
      else { failWrite(auto, "Long Shot Write needs Reference mode - the Reference UNET is not set (Settings > Models)."); return; }
    }
    deriveModes(); renderImageRow();
    const images = await attachedImagesResolved();
    const lib = await libraryContextForClip();
    if (lib?.error) { failWrite(auto, `Library references: ${lib.error}`); return; }

    const backends = briefBackendCheck(auto);
    if (!backends) return;
    const { briefOR, briefLlama, briefCustom } = backends;
    if (images.length && !visionBackendCheck(auto)) return;
    // a long shot / One-Take write is always for the whole piece (the dropdown only decides a normal Write)
    const target = auto ? "one" : writeKind !== "single" ? "all" : targetSel.value;
    writeTarget = target;
    // A clip that already has its own header and sound / music is written from all three together.
    const clipOwn = target === "one" && ownFraming() ? (state.prompts[selected] as PromptEntry) : null;
    const base = [clipOwn?.header, editor.value, clipOwn?.footer].map((x) => (x || "").trim()).filter(Boolean).join("\n\n");
    if (!base && !images.length && !lib) {
      if (auto) return;
      ctx.showPopup("Write something first (or add an image).", true);
      return;
    }
    autoOneTake(base, writeKind === "onetake");
    // The model gets the guide for the mode being rendered: Reference (Ref2VA) has its own, the rest share one.
    const sys = auto ? (state.generationMode === "reference" ? H3_SYSTEM_PROMPT_REF : H3_SYSTEM_PROMPT_BASE) : systemPrompt;
    busy = true;
    enhBtn.setAttribute("disabled", "true");
    refineBtn.setAttribute("disabled", "true");
    enhSpin.classList.remove("hidden");
    setEditorBusy(true, "✨ Writing the prompt…");
    enhStopBtn.style.display = "inline-flex";
    enhStopBtn.removeAttribute("disabled");
    progressStart();
    try {
      const imageSummary = await describeImages(images);
      progressStage("Writing brief…");
      const text = (briefCustom
        ? await writeBriefCustom(sys, buildUserPrompt(base, imageSummary, lib), { baseUrl: state.h3CustomBriefBase, model: state.h3CustomBriefModel, context: state.h3CustomBriefCtx })
        : briefLlama
        ? await writeBriefLlama(buildUserPrompt(base, imageSummary, lib), state.h3LlamaBriefModel, state.h3LlamaNCtx, state.h3LlamaMaxTokens)
        : briefOR
        ? await writeBriefOpenRouter(sys, buildUserPrompt(base, imageSummary, lib), state.h3OrModelBrief,
            // a full brief per clip is long: the room for the answer grows with the clip count
            Math.min(16000, 2200 * (writeTarget === "one" ? 1 : Math.max(1, targetPlan().shots)) + 1500))
        : await writeBriefNative(state.nativeBriefClip, sys, buildUserPrompt(base, imageSummary, lib))).trim();
      if (!text) throw new Error("empty response");
      if (auto) {
        state.prompts[selected] = normPrompt(state.prompts[selected]);
        fieldSetBoth(state.prompts[selected], "text", text, "");   // header / sound-music left alone; the Korean view is written when the KO / EN button is used
        statusTag.textContent = "written";
        statusTag.style.color = C.ok;
        return;
      }
      openReview(text, target);
      statusTag.textContent = "review the result";
      statusTag.style.color = C.ok;
    } catch (e: any) {
      statusTag.textContent = `⚠ ${String(e.message || e).slice(0, 90)}`;
      statusTag.style.color = C.err;
      if (auto) throw new Error(`Auto Prompt failed: ${e.message || e}`);
      ctx.showPopup(`Prompt Write failed: ${e.message || e} — check that ComfyUI is running with CORS allowed.`, true);
    } finally {
      progressStop();
      busy = false;
      enhBtn.removeAttribute("disabled");
      refineBtn.removeAttribute("disabled");
      enhSpin.classList.add("hidden");
      setEditorBusy(false);
      enhStopBtn.style.display = "none";
    }
  }
  // ── Prompt Write menu ────────────────────────────────────────────────────
  // The Write button first asks which kind of prompt to write: Single Shot (the normal Write), Long Shot (one prompt over a total
  // length you give, cut into clips in the result window) or One-Take (clips chained into one unbroken take: total length, written
  // with the One-Take rules, then cut into clips in the result window).
  const writeMenuOv = el("div", { style: {
    display: "none", position: "absolute", inset: "0", zIndex: "11", background: "rgba(0,0,0,0.6)",
    alignItems: "center", justifyContent: "center", boxSizing: "border-box",
  } });
  const writeMenuPanel = el("div", { style: {
    width: "min(560px, 92%)", display: "flex", flexDirection: "column", gap: "8px", padding: "14px", boxSizing: "border-box",
    background: "rgba(11,11,11,0.985)", border: `1px solid ${BRAND}`, borderRadius: "10px", boxShadow: "0 8px 30px rgba(0,0,0,0.6)",
  } });
  writeMenuOv.appendChild(writeMenuPanel);
  type WritePick = { kind: string; totalSec?: number } | null;
  let writeMenuDone: ((r: WritePick) => void) | null = null;
  function closeWriteMenu(result: WritePick) {
    writeMenuOv.style.display = "none";
    const done = writeMenuDone; writeMenuDone = null;
    done?.(result);
  }
  writeMenuOv.addEventListener("click", (e) => { if (e.target === writeMenuOv) closeWriteMenu(null); });
  const menuSmallBtn = (text: string, on: () => void, primary = false) => {
    const b = el("button", { type: "button", text, style: {
      cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "7px 14px", borderRadius: "6px",
      background: primary ? BRAND : C.bg2, color: primary ? "#fff" : C.text, border: primary ? "none" : `1px solid ${C.border}`,
      fontWeight: primary ? "700" : "400" } });
    b.addEventListener("click", on);
    return b;
  };
  function writeKindBtn(title: string, desc: string, on: () => void) {
    const b = el("button", { type: "button", style: {
      cursor: "pointer", fontFamily: "inherit", textAlign: "left", display: "flex", flexDirection: "column", gap: "3px",
      padding: "10px 12px", borderRadius: "8px", background: C.bg1, border: `1px solid ${C.border}`, color: C.text } }, [
      el("div", { text: title, style: { fontSize: "12.5px", fontWeight: "700", color: BRAND } }),
      el("div", { text: desc, style: { fontSize: "10.5px", color: C.muted, lineHeight: "1.5" } }),
    ]);
    b.addEventListener("mouseenter", () => { b.style.borderColor = BRAND; });
    b.addEventListener("mouseleave", () => { b.style.borderColor = C.border; });
    b.addEventListener("click", on);
    return b;
  }
  function showWriteKinds() {
    clear(writeMenuPanel);
    writeMenuPanel.append(
      el("div", { text: "✨ Prompt Write — which kind?", style: { color: "#fff", fontSize: "13px", fontWeight: "700" } }),
      writeKindBtn("Single Shot Write", "One clip. The normal Write: this clip, or split into all clips (the dropdown next to the Write button).",
        () => closeWriteMenu({ kind: "single" })),
      writeKindBtn("Long Shot Write", "One long shot over a total length you give. The whole prompt is written on that timeline, then cut into clips in the result window - each clip gets its own shot numbers and times.",
        () => showWriteTotal("longshot")),
      writeKindBtn("One-Take Write", "Clips chained into one unbroken take. You give the total length; it is written with the One-Take rules (the end of each clip copied into the start of the next), then cut into clips in the result window.",
        () => showWriteTotal("onetake")),
      el("div", { style: { display: "flex", justifyContent: "flex-end" } }, [menuSmallBtn("Cancel", () => closeWriteMenu(null))]),
    );
  }
  function showWriteTotal(kind: string) {
    clear(writeMenuPanel);
    const plan = ctx.currentPlan() || { count: 1, clipSec: 8 };
    const input = el("input", { type: "text", placeholder: "30s, 0:30, 1분 20초", style: {
      width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
      borderRadius: "6px", padding: "8px 10px", fontSize: "13px", fontFamily: "inherit", outline: "none" } }) as HTMLInputElement;
    input.value = state.targetLength || "";
    const hint = el("div", { style: { fontSize: "11px", color: C.muted, lineHeight: "1.5" } });
    const paint = () => {
      const secs = parseTargetSeconds(input.value);
      if (!(secs > 0)) { hint.style.color = C.muted; hint.textContent = "Type the total length."; return; }
      const n = Math.max(1, Math.round(secs / plan.clipSec));
      hint.style.color = C.text;
      hint.textContent = `→ ${n} clip(s) × ${plan.clipSec.toFixed(2)} s = ${(n * plan.clipSec).toFixed(1)} s`
        + (kind === "onetake" ? ` · the stitched video is about ${(n * plan.clipSec - (n - 1) * ONE_TAKE_OVERLAP_SEC).toFixed(1)} s (the ${ONE_TAKE_OVERLAP_SEC.toFixed(3)} s overlap of every clip after the first is removed)` : "");
    };
    const go = () => {
      const secs = parseTargetSeconds(input.value);
      if (!(secs > 0)) { hint.style.color = C.err; hint.textContent = "Type the total length first."; return; }
      closeWriteMenu({ kind, totalSec: secs });
    };
    input.addEventListener("input", paint);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    paint();
    writeMenuPanel.append(
      el("div", { text: kind === "longshot" ? "✨ Long Shot Write — total length" : "✨ One-Take Write — total length", style: { color: "#fff", fontSize: "13px", fontWeight: "700" } }),
      el("div", { text: kind === "longshot"
        ? "How long is the whole long shot? The prompt is written with times counted over this whole length."
        : "How long should the whole take be? The clips are written one after another with the One-Take rules.", style: { fontSize: "10.5px", color: C.muted, lineHeight: "1.5" } }),
      input, hint,
      el("div", { style: { display: "flex", justifyContent: "space-between", gap: "8px" } }, [
        menuSmallBtn("← Back", showWriteKinds),
        el("div", { style: { display: "flex", gap: "8px" } }, [menuSmallBtn("Cancel", () => closeWriteMenu(null)), menuSmallBtn("✨ Write", go, true)]),
      ]),
    );
    setTimeout(() => input.focus(), 40);
  }
  function askWriteKind(): Promise<WritePick> {
    return new Promise((resolve) => { writeMenuDone = resolve; showWriteKinds(); writeMenuOv.style.display = "flex"; });
  }
  async function onWriteClick() {
    if (busy) return;
    const pick = await askWriteKind();
    if (!pick) return;
    if (pick.kind !== "single") {
      // the plan (how many clips, how long) reads the target length field
      lenIn.value = `${Math.round((pick.totalSec as number) * 100) / 100}s`;
      state.targetLength = lenIn.value;
      ctx.persist(); renderLenTag();
    }
    await doWrite({ kind: pick.kind });
  }
  enhBtn.addEventListener("click", () => { void onWriteClick(); });

  // Refine — text-only unless "Include Images" is ticked (then the attached images get the same vision pass as Prompt Write).
  let lastRefineInstruction = "";
  async function doRefine() {
    if (busy) return;
    deriveModes();
    const backends = briefBackendCheck();
    if (!backends) return;
    const { briefOR, briefLlama, briefCustom } = backends;
    const current = (editor.value || "").trim();
    if (!current) { ctx.showPopup("Nothing to refine — write a prompt first (or use Prompt Write).", true); return; }
    recordPrompt(HV, current, (state as any).generationMode || "");
    // Re-send the currently attached images with the request, for when the pictures were
    // swapped after the prompt was written. Lives in this dialog because Refine is reached
    // from two buttons (the main screen's and the Prompt Edit popup's) and both land here.
    // Only offered when the mode has images; the choice is saved the moment it is toggled.
    let includeImagesChk: HTMLInputElement | null = null;
    if (enhMode === "image") {
      includeImagesChk = el("input", { type: "checkbox", style: { margin: "0", cursor: "pointer" } }) as HTMLInputElement;
      includeImagesChk.checked = !!state.refineIncludeImages;
      const chk = includeImagesChk;
      chk.addEventListener("change", () => { state.refineIncludeImages = chk.checked; ctx.persist(); });
    }
    const includeImagesRow = includeImagesChk && el("label", {
      title: "Analyze the images currently attached (main screen / this clip) and refine the prompt to match them",
      style: { display: "flex", alignItems: "center", gap: "6px", fontSize: "11.5px", color: C.text, cursor: "pointer" },
    }, [includeImagesChk, el("span", { text: "Include Images" })]);

    const instruction = await promptTextareaDialog("Revise the current prompt how?", {
      defaultValue: lastRefineInstruction, tags: ["Picture", "Subject", "Shot"], okLabel: "Refine", extra: includeImagesRow,
    });
    if (!instruction || !instruction.trim()) return;
    lastRefineInstruction = instruction.trim();
    autoOneTake(`${current}\n${lastRefineInstruction}`);

    const images = includeImagesChk?.checked ? await attachedImagesResolved() : [];
    const lib = await libraryContextForClip();
    if (lib?.error) { ctx.showPopup(`Library references: ${lib.error}`, true); return; }
    if (includeImagesChk?.checked && !images.length && !lib) { ctx.showPopup("Include Images is on, but no image is attached.", true); return; }
    const visionBackend = state.h3VisionBackend;
    if (images.length) {
      if (visionBackend === "llamagguf" && !state.h3LlamaVisionModel) { ctx.showPopup("No Llama GGUF vision model set - pick one in Settings.", true); return; }
      if (visionBackend === "custom" && !(state.h3CustomVisionBase && state.h3CustomVisionModel)) { ctx.showPopup("Connect Custom (Vision) needs an API base URL and a model ID - set them in Settings.", true); return; }
      if (!["openrouter", "llamagguf", "custom"].includes(visionBackend) && !state.nativeVisionClip) { ctx.showPopup("No vision CLIP set - pick one in Settings, or switch the Vision backend to OpenRouter/Llama GGUF.", true); return; }
    }
    busy = true;
    enhBtn.setAttribute("disabled", "true");
    refineBtn.setAttribute("disabled", "true");
    refineSpin.classList.remove("hidden");
    setEditorBusy(true, "🔧 Refining the prompt…");
    enhStopBtn.style.display = "inline-flex";
    enhStopBtn.removeAttribute("disabled");
    progressStart();
    try {
      const imageSummary = await describeImages(images);
      progressStage("Refining brief…");
      const userPrompt = buildRefineUserPrompt(current, lastRefineInstruction, imageSummary, lib, clipFraming(state, selected));
      const text = (briefCustom
        ? await writeBriefCustom(systemPrompt, userPrompt, { baseUrl: state.h3CustomBriefBase, model: state.h3CustomBriefModel, context: state.h3CustomBriefCtx })
        : briefLlama
        ? await writeBriefLlama(userPrompt, state.h3LlamaBriefModel, state.h3LlamaNCtx, state.h3LlamaMaxTokens)
        : briefOR
        ? await writeBriefOpenRouter(systemPrompt, userPrompt, state.h3OrModelBrief)
        : await writeBriefNative(state.nativeBriefClip, systemPrompt, userPrompt)).trim();
      if (!text) throw new Error("empty response");
      openReview(text, "one", "refine");
      statusTag.textContent = "review the result";
      statusTag.style.color = C.ok;
    } catch (e: any) {
      statusTag.textContent = `⚠ ${String(e.message || e).slice(0, 90)}`;
      statusTag.style.color = C.err;
      ctx.showPopup(`Prompt Refine failed: ${e.message || e} — check that ComfyUI is running with CORS allowed.`, true);
    } finally {
      progressStop();
      busy = false;
      enhBtn.removeAttribute("disabled");
      refineBtn.removeAttribute("disabled");
      refineSpin.classList.add("hidden");
      setEditorBusy(false);
      enhStopBtn.style.display = "none";
    }
  }
  refineBtn.addEventListener("click", doRefine);

  // ── review overlay ──────────────────────────────────────────────────────
  // SPEC_MINIMAX_H3_ENHANCE_APPLY_MODES.md §1 — the cards are always a preview; how the result
  // gets applied is chosen last, from the mode block just above Discard/Apply:
  //   "one"    the whole brief as one paragraph into the current clip's shot field only
  //   "split"  parsed into common header / shots / sound-music tail (the old behaviour)
  //   "manual" only the result cards the user ticked
  const reviewOv = el("div", { class: "absolute inset-0 z-20 flex-col p-3 gap-2 box-border", style: { display: "none", background: "rgba(11,11,11,0.985)" } });
  let reviewText = "",
    reviewTarget = "one",
    reviewKind: "write" | "refine" = "write",
    reviewMode: "one" | "split" | "manual" = "split";
  // Set by openTransient() when a main-screen button (Refine or Prompt Write) opened `ov` purely to
  // host the review overlay — once the user is done, close `ov` back up too instead of leaving the
  // full Prompt Edit popup sitting open behind it.
  let transientMode = false;
  /** Run `action` (doRefine or doWrite) for one clip without navigating into the full Prompt Edit
   * popup. `reviewOv` is an absolute-inset child of `ov` and only paints while `ov` is displayed,
   * so this still shows `ov` underneath, but the review card (or the instruction dialog that
   * precedes it, for Refine) covers it — the user never sees the tabs/editor. */
  function openTransient(idx: number | null | undefined, action: () => Promise<void>) {
    const wasOpen = ov.style.display !== "none";
    transientMode = !wasOpen;
    ov.style.display = "flex";
    if (!state.prompts || !state.prompts.length) state.prompts = [{ text: "", firstFrame: "", enabled: true }];
    if (idx != null) selected = idx;
    if (selected >= state.prompts.length) selected = 0;
    if (!systemPrompt) loadSystemPrompt();
    loadSelected();
    runTransient(action);
  }
  // After `action` settles with no review card showing, a popup that only exists to host
  // it closes again — and stops being "transient", so a later normal use of the popup
  // is never closed by a stale flag.
  function runTransient(action: () => Promise<void>) {
    action().finally(() => {
      if (transientMode && reviewOv.style.display === "none") { ov.style.display = "none"; transientMode = false; }
    });
  }
  const reviewSel = new Set<string>();
  let reviewParsed: ReturnType<typeof parseBrief> = { header: "", shots: [], footer: "" };
  const rvHdr = el("div", { class: "flex items-center gap-2 shrink-0" });
  const rvHdrTitle = el("div", { text: "✨ Prompt Write result", class: "text-white text-[13px] font-bold" });
  rvHdr.appendChild(rvHdrTitle);
  const rvInfo = el("div", { class: "text-[10.5px] flex-1", style: { color: C.muted } });
  rvHdr.appendChild(rvInfo);
  const rvBody = el("div", { class: "flex-1 overflow-y-auto flex flex-col gap-1.5" });

  const rvModeRow = el("div", { class: "flex flex-col gap-1.5 shrink-0" });
  rvModeRow.appendChild(el("div", { text: "Choose how to apply this result", class: "text-[10.5px] text-center font-bold", style: { color: C.muted } }));
  const rvModeBtnRow = el("div", { class: "flex gap-1.5" });
  rvModeRow.appendChild(rvModeBtnRow);
  const rvModeBtns: Record<string, HTMLButtonElement> = {};
  ([
    ["one", "1. One Prompt", "Whole brief → this clip's shot field only"],
    ["split", "2. Auto Split", "Header / shots / sound-music into their own fields"],
    ["manual", "3. Use selected", "Only the cards you tick above"],
  ] as const).forEach(([k, lbl, tip]) => {
    const b = el("button", { type: "button", text: lbl, title: tip, style: { flex: "1", cursor: "pointer", fontFamily: "inherit", fontSize: "10px", fontWeight: "700", padding: "5px 0", borderRadius: "5px", border: `1px solid ${C.border}`, background: C.bg2, color: C.text } }) as HTMLButtonElement;
    b.addEventListener("click", () => { reviewMode = k; renderReviewCards(); });
    rvModeBtns[k] = b;
    rvModeBtnRow.appendChild(b);
  });

  const rvFoot = el("div", { class: "flex items-center gap-2 shrink-0" });
  const rvSummary = el("div", { class: "text-[10.5px] flex-1", style: { color: C.muted } });
  const rvCancel = el("button", { type: "button", text: "✕ Discard", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "6px 12px", borderRadius: "6px", background: C.bg2, color: C.muted, border: `1px solid ${C.border}` } });
  const rvAgain = el("button", { type: "button", text: "↻ Write again", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "6px 12px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` } });
  const rvApply = button("✓ Apply", () => applyReview(), "primary");
  rvFoot.append(rvSummary, rvCancel, rvAgain, rvApply);
  reviewOv.append(rvHdr, rvBody, rvModeRow, rvFoot);

  // One result card. `key` is "one" | "header" | `shot:${i}` | "footer". In manual mode a
  // click toggles it in/out of reviewSel; the other two modes render it read-only.
  function reviewCard(key: string, title: string, text: string) {
    const selectable = reviewMode === "manual";
    const on = reviewSel.has(key);
    const previewAccent = reviewMode === "one" ? C.border : key.startsWith("shot") ? BRAND : C.ok;
    const border = selectable ? (on ? `2px solid ${BRAND}` : "1px solid #3a3a3a") : `1px solid ${previewAccent}`;
    const b = el("div", {
      class: "rounded-md px-2.5 py-2 flex flex-col gap-1",
      style: {
        background: C.bg1, border,
        cursor: selectable ? "pointer" : "default",
        boxShadow: selectable && !on ? "inset 0 0 0 999px rgba(0,0,0,0.55)" : "none",
        opacity: reviewMode === "one" && key !== "one" ? "0.5" : "1",
        transition: "box-shadow .1s, border-color .1s",
      },
    });
    b.append(
      el("div", {
        text: title + (selectable ? (on ? "   ● selected" : "   ○ off") : ""),
        class: "text-[9.5px] font-bold tracking-wide",
        style: { color: selectable ? (on ? BRAND : C.muted) : previewAccent === C.border ? C.muted : previewAccent },
      }),
      el("div", { text, class: "text-[11px] leading-relaxed whitespace-pre-wrap", style: { color: C.text } })
    );
    if (selectable) b.addEventListener("click", () => {
      reviewSel.has(key) ? reviewSel.delete(key) : reviewSel.add(key);
      renderReviewCards();
    });
    return b;
  }

  function renderReviewCards() {
    for (const k in rvModeBtns) {
      const active = k === reviewMode;
      rvModeBtns[k].style.background = active ? BRAND : C.bg2;
      rvModeBtns[k].style.color = active ? "#fff" : C.text;
    }
    const p = reviewParsed;
    clear(rvBody);
    if (reviewMode === "one") {
      rvBody.appendChild(reviewCard("one", `→ CLIP ${selected + 1} (whole brief, one paragraph)`, reviewText));
    } else {
      const briefs = reviewMode === "split" && reviewTarget === "all" && reviewWriteKind !== "longshot" ? clipBriefs(reviewText) : null;
      const windows = reviewMode === "split" && reviewTarget === "all" && reviewWriteKind === "longshot" && p.shots.length ? longShotClips() : null;
      if (windows) {
        // a long shot: the shots are cut into clips by the time window each one starts in; every clip starts over at [Shot 1]
        if (p.header) rvBody.appendChild(reviewCard("header", "COMMON — HEADER", p.header));
        windows.forEach((c, i) => rvBody.appendChild(reviewCard(`shot:${i}`, `CLIP ${i + 1} — ${fmtClockShort(c.from)}~${fmtClockShort(c.to)} of the long shot`, c.text)));
        if (p.footer) rvBody.appendChild(reviewCard("footer", "COMMON — SOUND / MUSIC", p.footer));
      } else if (briefs) {
        briefs.forEach((b, i) => {
          if (b.header) rvBody.appendChild(reviewCard("header", `CLIP ${i + 1} — THIS CLIP — HEADER`, b.header));
          rvBody.appendChild(reviewCard(`shot:${i}`, `CLIP ${i + 1}`, rebaseShots(b.shots.join("\n\n"))));
          if (b.footer) rvBody.appendChild(reviewCard("footer", `CLIP ${i + 1} — THIS CLIP — SOUND / MUSIC`, b.footer));
        });
      } else {
        const own = reviewTarget !== "all" && ownFraming();
        if (p.header) rvBody.appendChild(reviewCard("header", own ? "THIS CLIP — HEADER" : "COMMON — HEADER", p.header));
        const shots = p.shots.length ? p.shots : [reviewText];
        shots.forEach((s, i) => rvBody.appendChild(reviewCard(`shot:${i}`, `CLIP ${i + 1}`, s)));
        if (p.footer) rvBody.appendChild(reviewCard("footer", own ? "THIS CLIP — SOUND / MUSIC" : "COMMON — SOUND / MUSIC", p.footer));
      }
    }

    // Info line — for "all" enhance, call out when the model wrote a different shot count
    // than the target asked for (the small brief model often does).
    const lw = reviewMode === "split" && reviewTarget === "all" && reviewWriteKind === "longshot" && p.shots.length ? longShotClips() : null;
    const structured = reviewTarget === "all" && !lw ? clipBriefs(reviewText) : null;
    const got = structured ? structured.length : lw ? lw.length : (p.shots.length || 1);
    let info = `${reviewText.length} chars`;
    if (reviewTarget === "all") {
      const want = targetPlan().shots;
      info += structured ? ` · ${got} clips` : ` · ${got} shot${got > 1 ? "s" : ""}`;
      if (want && got !== want) info += `  ⚠ asked for ${want} — use ✂ Split into clips or ↻ Prompt Write again`;
    } else {
      info += ` → clip ${selected + 1}`;
    }
    if (oneTakeReview() && reviewMode !== "one") {
      const clips: string[] = structured ? structured.map((b) => [b.header, ...b.shots, b.footer].join("\n"))
        : reviewTarget === "all" ? (p.shots.length ? p.shots : [reviewText]).map((s, i) => (i === 0 ? [p.header, s] : [s]).join("\n"))
        : [[p.header, ...p.shots, p.footer].join("\n")];
      const issues = oneTakeIssues(clips);
      if (issues.length) info += `  ⚠ One-Take: ${issues.slice(0, 3).map((x) => `clip ${x.clip} ${x.msg}`).join("; ")}${issues.length > 3 ? ` (+${issues.length - 3} more)` : ""}`;
    }
    rvInfo.textContent = info;

    rvSummary.textContent =
      reviewMode === "one" ? `Whole brief → clip ${selected + 1}'s text. Header / tail untouched.`
      : reviewMode === "manual" ? (reviewSel.size ? `Applying ${reviewSel.size} selected part(s).` : "Tick the cards to apply.")
      : lw ? `Cuts the long shot into ${got} clip(s) by time - each starts over at [Shot 1] with its own shot numbers and times. Replaces all prompts${p.header ? " + common header" : ""}${p.footer ? " + tail" : ""}.`
      : structured ? `Replaces all prompts with ${got} clips, each with its own header and sound / music (override on).`
      : reviewTarget === "all" ? `Replaces all prompts with ${got}${p.header ? " + header" : ""}${p.footer ? " + tail" : ""}.`
      : `Replaces clip ${selected + 1}${p.header || p.footer ? (ownFraming() ? " and this clip's header / sound" : " and the common parts") : ""}.`;
  }

  // The clip windows of a long shot: one clip length after another, as many as the planned clip count.
  const fmtClockShort = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
  function longShotClips() {
    const lens = Array.from({ length: Math.max(1, targetPlan().shots) }, (_, k) => clipSecondsFor(state, k));
    return splitShotsByTime(reviewParsed.shots.join("\n\n"), lens);
  }

  // N clips written as N full briefs separated by --- (each with its own header sections, [Shot N]
  // blocks and sound / music). null when the text is one brief, or --- only separates plain shots.
  function clipBriefs(text: string) {
    const parts = String(text || "").split(/^\s*-{3,}\s*$/m).map((x) => x.trim()).filter(Boolean).map(parseBrief);
    return parts.length > 1 && parts.every((b) => b.shots.length) && parts.some((b) => b.header || b.footer) ? parts : null;
  }
  // The shot times written in a clip's text are kept in half-second steps (a tie goes the way the clip's real
  // render length rounds - see snapShotTimes), so they follow the clip's length whenever it is set or changed.
  function snapClipText(i: number) {
    const cl = (state.prompts || [])[i];
    if (cl && typeof cl === "object") {
      const sec = clipSecondsFor(state, i);
      cl.text = snapShotTimes(cl.text || "", sec);
      // the Korean view carries the same times ([Shot N] At MM:SS is never translated), so it follows them
      if (cl.textKo) cl.textKo = snapShotTimes(cl.textKo, sec);
    }
  }
  // A re-written list keeps the time override of the clip that was at the same position.
  function keepTimes(list: PromptEntry[], old: (PromptEntry | string)[]) {
    list.forEach((cl, i) => {
      const o = old[i];
      if (o && typeof o === "object" && o.timeOverride) { cl.timeOverride = true; cl.timeSec = o.timeSec; }
    });
    return list;
  }
  // A clip made from a split carries its own header / sound, so it needs the override on; the
  // references it had (common set) come along so nothing is lost by switching it on.
  function seedOverride(cl: PromptEntry) {
    cl.override = true;
    cl.refImages = (state.refImages || []).slice();
    cl.refImagesMp = (state.refImagesMp || []).slice();
    cl.refVideos = (state.refVideos || []).map((v) => ({ ...v }));
    cl.refAudios = (state.refAudios || []).map((a) => ({ ...a }));
    cl.refSource = state.refSource || "files";
    cl.assetRef = state.assetRef ? { ...state.assetRef, ids: [...(state.assetRef.ids || [])] } : null;
    return cl;
  }

  function openReview(text: string, target: string, kind: "write" | "refine" = "write") {
    reviewText = text;
    reviewTarget = target;
    reviewKind = kind;
    reviewWriteKind = kind === "refine" ? "single" : writeKind;
    rvHdrTitle.textContent = kind === "refine" ? "🔧 Prompt Refine result" : "✨ Prompt Write result";
    rvAgain.textContent = kind === "refine" ? "↻ Refine again" : "↻ Write again";
    reviewParsed = parseBrief(text);
    reviewMode = kind === "refine" ? "one" : "split";
    reviewSel.clear();
    // Seed manual mode all-ticked so "Use selected" == "Auto Split" until a card is removed.
    if (reviewParsed.header) reviewSel.add("header");
    if (reviewParsed.footer) reviewSel.add("footer");
    (reviewParsed.shots.length ? reviewParsed.shots : [text]).forEach((_, i) => reviewSel.add(`shot:${i}`));
    renderReviewCards();
    reviewOv.style.display = "flex";
  }

  // Write / Refine produce English. The Korean view of a field they wrote is cleared (it no longer matches) and
  // written again right after the apply, with the same translator the KO / EN button uses.
  const koTodo: [any, string][] = [];
  // Prompt history (video): the clip text the user typed is kept before Write / Refine replace it; applied results are marked
  const HV = "minimax_h3_video";
  const recordUserClip = () => recordPrompt(HV, editor.value, (state as any).generationMode || "");
  function loadHistoryText(text: string) {
    unmark(HV, text);
    state.prompts[selected] = normPrompt(state.prompts[selected]);
    fieldSetBoth(state.prompts[selected], "text", text, "");
    ctx.persist(); editorBil.refresh(); updateCount(); renderList();
  }
  const putEn = (obj: any, key: string, en: string) => {
    fieldSetBoth(obj, key, en, "");
    if (String(en || "").trim()) koTodo.push([obj, key]);
  };
  function refreshBil() {
    if (document.activeElement !== editor) editorBil.refresh();
    if (document.activeElement !== headerTA) headerBil.refresh();
    if (document.activeElement !== footerTA) footerBil.refresh();
  }
  async function fillKoLater() {
    const todo = koTodo.splice(0);
    if (!todo.length || !getUseKo("minimax_h3")) return;
    const llm = translateLlm(), protect = h3ProtectWords(state);
    for (let n = 0; n < todo.length; n++) {
      const [obj, key] = todo[n];
      if (!String(obj[key] || "").trim() || String(obj[koKey(key)] || "").trim()) continue;
      statusTag.textContent = `writing the Korean view ${n + 1}/${todo.length}…`;
      statusTag.style.color = BRAND;
      try { await fieldFill(obj, key, "ko", llm, { protect }); ctx.persist(); refreshBil(); }
      catch (e: any) {
        statusTag.textContent = `⚠ Korean view not written: ${String(e.message).slice(0, 80)}`;
        statusTag.style.color = C.err;
        return;
      }
    }
    statusTag.textContent = "applied"; statusTag.style.color = C.ok;
  }

  function applyReview() {
    const p = reviewParsed;
    if (reviewMode === "manual" && !reviewSel.size) {
      ctx.showPopup("Tick at least one card, or switch mode.", true);
      return;
    }
    const oldPrompts = (state.prompts || []).slice();
    if (reviewMode === "one") {
      state.prompts[selected] = normPrompt(state.prompts[selected]);
      putEn(state.prompts[selected], "text", reviewText);   // header/footer left alone
    } else if (reviewMode === "split") {
      const briefs = reviewTarget === "all" && reviewWriteKind !== "longshot" ? clipBriefs(reviewText) : null;
      const windows = reviewTarget === "all" && reviewWriteKind === "longshot" && p.shots.length ? longShotClips() : null;
      if (windows && windows.length) {
        // long shot: one clip per time window, each starting over at [Shot 1] (the times counted from its own start)
        if (p.header) putEn(state, "promptHeader", p.header);
        if (p.footer) putEn(state, "promptFooter", p.footer);
        state.prompts = keepTimes(windows.map((c) => ({ text: c.text, firstFrame: "", enabled: true })), oldPrompts);
        selected = 0;
        for (const c of state.prompts) if ((c as PromptEntry).text) koTodo.push([c, "text"]);
      } else if (briefs) {
        // Every clip gets its own header sections, [Shot] blocks and sound / music.
        state.prompts = keepTimes(briefs.map((b) => seedOverride({
          text: rebaseShots(b.shots.join("\n\n")), firstFrame: "", enabled: true,
          header: b.header || state.promptHeader || "", footer: b.footer || state.promptFooter || "",
        })), oldPrompts);
        selected = 0;
        for (const c of state.prompts) for (const k of ["text", "header", "footer"]) if ((c as any)[k]) koTodo.push([c, k]);
      } else if (reviewTarget === "all") {
        if (p.header) putEn(state, "promptHeader", p.header);
        if (p.footer) putEn(state, "promptFooter", p.footer);
        state.prompts = keepTimes(p.shots.length
          ? p.shots.map((s) => ({ text: rebaseShots(s), firstFrame: "", enabled: true }))
          : [{ text: reviewText, firstFrame: "", enabled: true }], oldPrompts);
        selected = 0;
        for (const c of state.prompts) if ((c as PromptEntry).text) koTodo.push([c, "text"]);
      } else {
        state.prompts[selected] = normPrompt(state.prompts[selected]);
        const clip = state.prompts[selected] as PromptEntry;
        // A clip with its own override keeps its header / sound in its own fields.
        if (ownFraming()) { if (p.header) putEn(clip, "header", p.header); if (p.footer) putEn(clip, "footer", p.footer); }
        else { if (p.header) putEn(state, "promptHeader", p.header); if (p.footer) putEn(state, "promptFooter", p.footer); }
        putEn(clip, "text", rebaseShots(p.shots.join("\n\n")) || reviewText);
      }
    } else {
      // manual — only the ticked cards
      const ownTarget = reviewTarget !== "all" && ownFraming();
      if (reviewSel.has("header") && p.header) { if (ownTarget) putEn(state.prompts[selected], "header", p.header); else putEn(state, "promptHeader", p.header); }
      if (reviewSel.has("footer") && p.footer) { if (ownTarget) putEn(state.prompts[selected], "footer", p.footer); else putEn(state, "promptFooter", p.footer); }
      const picked = (p.shots.length ? p.shots : [reviewText]).filter((_, i) => reviewSel.has(`shot:${i}`));
      if (picked.length) {
        if (reviewTarget === "all") {
          state.prompts = keepTimes(picked.map((s) => ({ text: rebaseShots(s), firstFrame: "", enabled: true })), oldPrompts);
          selected = 0;
          for (const c of state.prompts) if ((c as PromptEntry).text) koTodo.push([c, "text"]);
        } else {
          state.prompts[selected] = normPrompt(state.prompts[selected]);
          putEn(state.prompts[selected], "text", rebaseShots(picked.join("\n\n")));
        }
      }
    }
    if (reviewMode !== "one" && oneTakeReview()) {
      const fold = (i: number) => { const cl = state.prompts[i]; if (cl && typeof cl === "object") cl.text = oneTakeFixShots(cl.text, (cl as PromptEntry).header); };
      if (reviewTarget === "all") (state.prompts || []).forEach((_, i) => fold(i)); else fold(selected);
    }
    if (reviewMode !== "one") {
      if (reviewTarget === "all") (state.prompts || []).forEach((_, i) => snapClipText(i));
      else snapClipText(selected);
    }
    {
      const oldTexts = new Set(oldPrompts.map((c: any) => String(c?.text || "")));
      markMachine(HV, reviewText, ...(state.prompts || []).map((c: any) => c?.text).filter((x: any) => x && !oldTexts.has(String(x))));
    }
    ctx.persist();
    reviewOv.style.display = "none";
    if (transientMode) { ov.style.display = "none"; transientMode = false; }
    renderAll();
    onApply?.();
    statusTag.textContent = "applied";
    statusTag.style.color = C.ok;
    void fillKoLater();
  }
  rvAgain.addEventListener("click", () => {
    reviewOv.style.display = "none";
    runTransient(reviewKind === "refine" ? doRefine : () => doWrite({ kind: reviewWriteKind }));   // "Write again" keeps the kind
  });
  rvCancel.addEventListener("click", () => {
    reviewOv.style.display = "none";
    if (transientMode) { ov.style.display = "none"; transientMode = false; }
    statusTag.textContent = "discarded";
    statusTag.style.color = C.muted;
  });

  // ── split dialog ────────────────────────────────────────────────────────
  const splitOv = el("div", { class: "absolute inset-0 z-10 flex-col p-3 gap-2 box-border", style: { display: "none", background: "rgba(11,11,11,0.985)" } });
  let splitShots: string[] = [],
    splitHeader = "",
    splitFooter = "",
    splitBreaks = new Set<number>();

  const splitHdr = el("div", { class: "flex items-center gap-2 shrink-0" });
  splitHdr.appendChild(el("div", { text: "✂ Split into clips", class: "text-white text-[13px] font-bold" }));
  const splitInfo = el("div", { class: "text-[10.5px] flex-1", style: { color: C.muted } });
  splitHdr.appendChild(splitInfo);
  function splitCtlBtn(text: string, title?: string) {
    return el("button", { type: "button", text, title, style: { cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 11px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` } });
  }
  const evenBtn = splitCtlBtn("↔ Even", "Spread the shots evenly over the planned clip count");
  const onePerBtn = splitCtlBtn("1 shot / clip");
  const noneBtn = splitCtlBtn("All in one");
  splitHdr.append(evenBtn, onePerBtn, noneBtn, button("Close", () => (splitOv.style.display = "none"), "danger"));

  const splitBody = el("div", { class: "flex-1 overflow-y-auto flex flex-col gap-0" });
  const splitFoot = el("div", { class: "flex items-center gap-2 shrink-0" });
  const splitSummary = el("div", { class: "text-[11px] flex-1", style: { color: C.text } });
  const applySplitBtn = button("✓ Apply split", () => applySplit(), "primary");
  splitFoot.append(splitSummary, applySplitBtn);
  splitOv.append(splitHdr, splitBody, splitFoot);

  function renderSplit() {
    clear(splitBody);
    const plan = ctx.currentPlan();
    splitInfo.textContent = `${splitShots.length} shot(s) · plan is ${plan.count} clip(s) of ${plan.clipSec.toFixed(2)}s`;
    let clipNo = 1;
    splitShots.forEach((shot, i) => {
      if (i > 0 && splitBreaks.has(i)) clipNo++;
      const card = el("div", { class: "flex gap-1.5 items-start rounded-md px-2 py-1.5", style: { background: C.bg1, border: `1px solid ${C.border}` } });
      card.append(
        el("div", { text: `C${clipNo}`, class: "shrink-0 text-[10px] font-bold rounded px-1.5 py-0.5", style: { color: BRAND, background: C.bg3 } }),
        el("div", { text: shot.replace(/\s+/g, " ").slice(0, 150) + (shot.length > 150 ? "…" : ""), class: "flex-1 text-[10.5px] leading-relaxed" })
      );
      splitBody.appendChild(card);
      if (i < splitShots.length - 1) {
        const on = splitBreaks.has(i + 1);
        const cut = el("button", { type: "button", text: on ? "✂ ── clip break ──" : "· · · join · · ·", style: { alignSelf: "center", cursor: "pointer", fontFamily: "inherit", fontSize: "9.5px", padding: "2px 12px", margin: "3px 0", borderRadius: "10px", background: on ? BRAND : "transparent", color: on ? "#fff" : C.muted, border: `1px ${on ? "solid" : "dashed"} ${on ? BRAND : C.border}` } });
        cut.addEventListener("click", () => {
          if (splitBreaks.has(i + 1)) splitBreaks.delete(i + 1);
          else splitBreaks.add(i + 1);
          renderSplit();
        });
        splitBody.appendChild(cut);
      }
    });
    const groups = splitBreaks.size + 1;
    splitSummary.innerHTML = `→ <b style="color:${BRAND}">${groups} clip prompt(s)</b>`;
  }

  async function openSplit() {
    // the split reads the English text (a Korean-only edit is translated first); the Korean view is written again after
    try {
      state.prompts[selected] = normPrompt(state.prompts[selected]);
      if (getUseKo("minimax_h3") && await ensureEnglish(state.prompts[selected], "text", translateLlm(), { protect: h3ProtectWords(state) })) { ctx.persist(); editorBil.refresh(); }
    } catch (e: any) { ctx.showPopup(e.message, true); return; }
    const parsed = parseBrief(promptText(normPrompt(state.prompts[selected])));
    if (parsed.shots.length <= 1) {
      ctx.showPopup("Only one shot found — nothing to split ([Shot N] markers or --- separate them).", true);
      return;
    }
    splitShots = parsed.shots;
    splitHeader = parsed.header;
    splitFooter = parsed.footer;
    const plan = ctx.currentPlan();
    splitBreaks = new Set(evenBreaks(splitShots.length, plan.count));
    renderSplit();
    splitOv.style.display = "flex";
  }
  function applySplit() {
    const groups = groupShotsWithBreaks(splitShots, splitBreaks.size + 1, [...splitBreaks]);
    if (splitHeader) putEn(state, "promptHeader", splitHeader);
    if (splitFooter) putEn(state, "promptFooter", splitFooter);
    state.prompts = keepTimes(groups.map((g) => ({ text: g, firstFrame: "", enabled: true })), state.prompts || []);
    state.prompts.forEach((_, i) => snapClipText(i));
    selected = 0;
    for (const c of state.prompts) if ((c as PromptEntry).text) koTodo.push([c, "text"]);
    ctx.persist();
    splitOv.style.display = "none";
    renderAll();
    onApply?.();
    ctx.showPopup(`Split into ${groups.length} clip prompt(s); common parts kept.`, false);
    void fillKoLater();
  }
  evenBtn.addEventListener("click", () => {
    const plan = ctx.currentPlan();
    splitBreaks = new Set(evenBreaks(splitShots.length, plan.count));
    renderSplit();
  });
  onePerBtn.addEventListener("click", () => {
    splitBreaks = new Set(splitShots.map((_, i) => i).filter((i) => i > 0));
    renderSplit();
  });
  noneBtn.addEventListener("click", () => {
    splitBreaks = new Set();
    renderSplit();
  });

  // ── merge dialog ─────────────────────────────────────────────────────────
  // The clips are listed in order with a "clip break" tick after each one. A ticked break keeps two clips apart; clear it and
  // the clip joins the one after it, so the ticks left in place give the groups (7 clips with breaks after 2 and 4 make 1-2,
  // 3-4 and 5-6-7). Dragging a card changes the order first. A group's text is its clips' texts one after the other, the
  // shots renumbered and moved later by the length of the clips before them. A group over 15 s is only flagged (red): it
  // keeps its real total as its time, and turns normal again as soon as the time is set to 15 s or less.
  const MERGE_COLORS = ["#7612DA", "#2e9d6a", "#d98a1c", "#3a86d6", "#c4437e", "#7a8a2e"];
  const mergeOv = el("div", { style: {
    display: "none", position: "absolute", inset: "0", zIndex: "10", background: "rgba(11,11,11,0.985)",
    borderRadius: "inherit", flexDirection: "column", padding: "12px", gap: "8px", boxSizing: "border-box",
  } });
  let mergeCards: { i: number; brk: boolean }[] = [];   // i: index in state.prompts, brk: a break after this card
  let mergeDragK = -1;
  const mergeBtnStyle = { cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 11px",
    borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` };
  const mergeHdr = el("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexShrink: "0" } });
  mergeHdr.appendChild(el("div", { text: "🔗 Merge clips", style: { color: "#fff", fontSize: "13px", fontWeight: "700" } }));
  const mergeInfo = el("div", { style: { fontSize: "10.5px", color: C.muted, flex: "1" } });
  const mergeAllSepBtn = el("button", { type: "button", text: "All separate", style: mergeBtnStyle });
  const mergeAllOneBtn = el("button", { type: "button", text: "Merge all", style: mergeBtnStyle });
  mergeHdr.append(mergeInfo, mergeAllSepBtn, mergeAllOneBtn, button("Close", () => closeMerge(), "danger"));
  const mergeBody = el("div", { style: { flex: "1", overflowY: "auto", display: "flex", flexDirection: "column", gap: "0" } });
  const mergeFoot = el("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexShrink: "0" } });
  const mergeSummary = el("div", { style: { fontSize: "11px", color: C.text, flex: "1", lineHeight: "1.5" } });
  mergeFoot.append(mergeSummary, button("✓ Apply merge", () => { void applyMerge(); }, "primary"));
  mergeOv.append(mergeHdr, mergeBody, mergeFoot);

  const mergeClipSec = (i: number) => clipSecondsFor(state, i);
  function closeMerge() {
    mergeOv.style.display = "none";
    if (transientMode) { ov.style.display = "none"; transientMode = false; }
  }
  function mergeGroups() {
    const groups: { i: number; brk: boolean }[][] = []; let cur: { i: number; brk: boolean }[] = [];
    mergeCards.forEach((c, k) => { cur.push(c); if (c.brk || k === mergeCards.length - 1) { groups.push(cur); cur = []; } });
    return groups;
  }
  function renderMerge() {
    clear(mergeBody);
    const groups = mergeGroups();
    const groupOf = new Map<any, number>();
    groups.forEach((g, gi) => g.forEach((c) => groupOf.set(c, gi)));
    mergeInfo.textContent = `${mergeCards.length} clip(s) → ${groups.length} clip(s) · drag a card to change the order, clear a break to join a clip to the next one`;
    mergeCards.forEach((c, k) => {
      const gi = groupOf.get(c) as number, g = groups[gi];
      const total = g.reduce((sum, m) => sum + mergeClipSec(m.i), 0);
      const over = g.length > 1 && total > MAX_CLIP_SEC;
      const color = MERGE_COLORS[gi % MERGE_COLORS.length];
      const text = promptText(normPrompt(state.prompts[c.i]));
      const card = el("div", { style: {
        display: "flex", gap: "7px", alignItems: "flex-start", cursor: "grab",
        background: C.bg1, border: `1px solid ${over ? C.err : C.border}`, borderLeft: `4px solid ${over ? C.err : color}`,
        borderRadius: "6px", padding: "7px 8px",
      } }) as HTMLDivElement;
      card.draggable = true;
      card.append(
        el("div", { text: "⋮⋮", title: "Drag to change the order", style: { color: C.muted, fontSize: "12px", flexShrink: "0", marginTop: "1px" } }),
        el("div", { text: `Clip ${c.i + 1}`, style: { flexShrink: "0", fontSize: "10px", fontWeight: "700", color: "#fff",
          background: color, borderRadius: "4px", padding: "2px 6px", marginTop: "1px" } }),
        el("div", { text: text.replace(/\s+/g, " ").slice(0, 150) + (text.length > 150 ? "…" : ""),
          style: { flex: "1", fontSize: "10.5px", color: C.text, lineHeight: "1.55" } }),
        el("div", { text: `${fmtSec(mergeClipSec(c.i))} s`, style: { flexShrink: "0", fontSize: "10px", color: C.muted, marginTop: "1px" } }),
      );
      card.addEventListener("dragstart", (e: DragEvent) => {
        mergeDragK = k; if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(k)); }
        card.style.opacity = "0.45";
      });
      card.addEventListener("dragend", () => { mergeDragK = -1; renderMerge(); });
      card.addEventListener("dragover", (e: DragEvent) => { if (mergeDragK >= 0) { e.preventDefault(); card.style.outline = `1px dashed ${BRAND}`; } });
      card.addEventListener("dragleave", () => { card.style.outline = "none"; });
      card.addEventListener("drop", (e: DragEvent) => {
        e.preventDefault();
        if (mergeDragK < 0 || mergeDragK === k) return;
        const [moved] = mergeCards.splice(mergeDragK, 1);
        mergeCards.splice(k, 0, moved);
        mergeDragK = -1; renderMerge();
      });
      mergeBody.appendChild(card);

      if (k < mergeCards.length - 1) {
        const brkRow = el("label", { title: "Ticked: this clip stays apart from the next one. Cleared: they become one clip.", style: {
          alignSelf: "center", display: "flex", alignItems: "center", gap: "6px", cursor: "pointer", margin: "3px 0",
          fontSize: "9.5px", color: c.brk ? BRAND : C.muted } });
        const cb = el("input", { type: "checkbox" }) as HTMLInputElement;
        cb.checked = c.brk; cb.style.cursor = "pointer";
        cb.addEventListener("change", () => { c.brk = cb.checked; renderMerge(); });
        brkRow.append(cb, el("span", { text: c.brk ? "✂ clip break" : "🔗 joined with the next clip" }));
        mergeBody.appendChild(brkRow);
      }
    });
    const overGroups = groups.map((g, gi) => ({ g, gi, total: g.reduce((sum, m) => sum + mergeClipSec(m.i), 0) }))
      .filter((x) => x.g.length > 1 && x.total > MAX_CLIP_SEC);
    mergeSummary.innerHTML = `→ <b style="color:${BRAND}">${groups.length} clip(s)</b>`
      + (overGroups.length
        ? ` · <span style="color:${C.err}">${overGroups.map((x) => `clip ${x.gi + 1} is ${snapHalf(x.total)} s`).join(", ")} - the model renders at most ${MAX_CLIP_SEC} s; it is kept red in the clip list until its time is ${MAX_CLIP_SEC} s or less</span>`
        : "");
  }
  async function openMergeDialog() {
    // the merge reads the English text: a Korean-only edit is translated first
    try {
      const llm = translateLlm(), protect = h3ProtectWords(state);
      for (let i = 0; i < state.prompts.length; i++) {
        state.prompts[i] = normPrompt(state.prompts[i]);
        if (getUseKo("minimax_h3") && await ensureEnglish(state.prompts[i], "text", llm, { protect })) ctx.persist();
      }
      editorBil.refresh();
    } catch (e: any) { ctx.showPopup(e.message, true); closeMerge(); return; }
    if ((state.prompts || []).length < 2) { ctx.showPopup("Need at least two clips to merge.", true); closeMerge(); return; }
    mergeCards = state.prompts.map((_, i) => ({ i, brk: true }));
    renderMerge();
    mergeOv.style.display = "flex";
  }
  async function applyMerge() {
    const groups = mergeGroups();
    const inOrder = mergeCards.every((c, k) => c.i === k);
    if (groups.length === mergeCards.length && inOrder) { ctx.showPopup("Nothing to merge: every clip is still apart and in its place.", true); return; }
    const old = state.prompts.map(normPrompt);
    const merged: PromptEntry[] = [];
    const next = groups.map((g) => {
      const first: PromptEntry = { ...old[g[0].i] };
      if (g.length === 1) return first;
      let offset = 0, no = 1;
      const texts: string[] = [];
      for (const m of g) {
        const t = promptText(old[m.i]);
        texts.push(shiftShots(t, offset, no));
        no += shotCount(t);
        offset += mergeClipSec(m.i);
      }
      // new English text: the Korean view of it is cleared and written again after the apply
      delete first.textKo; delete first.textNewest; delete first.textView;
      first.text = texts.join("\n");
      // the real total is kept even above 15 s (flagged red in the list); the render itself stops at 15 s
      first.timeOverride = true;
      first.timeSec = snapHalf(offset);
      first.enabled = g.some((m) => promptEnabled(old[m.i]));
      merged.push(first);
      return first;
    });
    state.prompts = next;
    selected = 0;
    for (const c of merged) if (c.text) koTodo.push([c, "text"]);
    ctx.persist();
    closeMerge();
    renderAll(); refreshFraming(); onApply?.();
    const overN = next.filter((p) => p.timeOverride && (p.timeSec as number) > MAX_CLIP_SEC).length;
    ctx.showPopup(`Merged ${mergeCards.length} clip(s) into ${next.length}.${overN ? ` ${overN} clip(s) are over ${MAX_CLIP_SEC} s (red in the list) - set their time to ${MAX_CLIP_SEC} s or less.` : ""}`, !!overN);
    void fillKoLater();
  }
  mergeAllSepBtn.addEventListener("click", () => { mergeCards.forEach((c) => { c.brk = true; }); renderMerge(); });
  mergeAllOneBtn.addEventListener("click", () => { mergeCards.forEach((c, k) => { c.brk = k === mergeCards.length - 1; }); renderMerge(); });

  // ── footer ──────────────────────────────────────────────────────────────
  const footer = el("div", { class: "flex items-center gap-2 shrink-0 flex-wrap" });
  const splitBtn = el("button", { type: "button", text: "✂ Split into clips…", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "6px 12px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` } });
  splitBtn.addEventListener("click", () => { void openSplit(); });
  const mergeBtn = el("button", { type: "button", text: "🔗 Merge clips…", title: "Join clips into longer ones (several groups at once)", style: {
    cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "6px 12px",
    borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
  } });
  mergeBtn.addEventListener("click", () => { void openMergeDialog(); });
  const planTag = el("div", { class: "text-[10.5px] flex-1", style: { color: C.muted } });
  // Prompt Write / Refine stay in view whether LOCAL ENHANCE is folded or not.
  const histBtn = historyButton(refineBtn, HV, (text: string) => loadHistoryText(text));
  footer.append(splitBtn, mergeBtn, planTag, histBtn, enhBtn, refineBtn, enhStopBtn, button("✓ Done", () => hide(), "primary"));

  ov.append(hdr, setsWrap, commonWrap, body, enhWrap, footer, splitOv, mergeOv, writeMenuOv, reviewOv);

  function refreshPlanTag() {
    const p = ctx.currentPlan();
    const n = (state.prompts || []).length;
    planTag.innerHTML = `${n} prompt(s) for <b>${p.count}</b> clip · ${p.actualSeconds.toFixed(2)}s total`;
  }
  function refreshPreviewTag() {
    charCount.textContent = `${(editor.value || "").length} chars`;
  }
  function renderAll() {
    headerBil.refresh();
    footerBil.refresh();
    headerUC.paint();
    footerUC.paint();
    renderList();
    loadSelected();
    refreshPlanTag();
    renderLenTag();
  }

  function hide() {
    ov.style.display = "none";
    transientMode = false;
    onApply?.();
  }

  return {
    el: ov,
    show() {
      transientMode = false;
      ov.style.display = "flex";
      if (!state.prompts || !state.prompts.length) state.prompts = [{ text: "", firstFrame: "", enabled: true }];
      if (selected >= state.prompts.length) selected = 0;
      deriveModes();
      renderImageRow();
      renderAll();
      if (!systemPrompt) loadSystemPrompt();
      refreshEnhanceModels();
      refreshSetsList();
      setTimeout(() => editor.focus(), 60);
    },
    hide,
    syncCommon() {
      headerBil.refresh();
      footerBil.refresh();
      headerUC.paint();
      footerUC.paint();
      refreshPreviewTag();
    },
    openRefine(clipIndex) {
      openTransient(clipIndex, doRefine);
    },
    openWrite(clipIndex) {
      openTransient(clipIndex, onWriteClick);
    },
    openMerge() {
      const wasOpen = ov.style.display !== "none";
      transientMode = !wasOpen;
      ov.style.display = "flex";
      if (!state.prompts || !state.prompts.length) state.prompts = [{ text: "", firstFrame: "", enabled: true }];
      if (selected >= state.prompts.length) selected = 0;
      loadSelected();
      return openMergeDialog();
    },
    /**
     * An H3 first/last-frame brief for a finished video (Postprocess → Latent Upscale (Use H3)).
     * `frames` are input-folder images sampled in order across the clip (about one per second);
     * `base` is the clip's saved prompt when it has one — an LTX prompt or a reference-mode brief is
     * rewritten as a standalone brief, otherwise the brief is written from the frames alone.
     */
    async writeFromVideo({ base = "", frames, seconds, onStage = () => {} }: { base?: string; frames: string[]; seconds: number; onStage?: (s: string) => void }): Promise<string> {
      const get = (b: string) => (state as any)[b] || (state as any).h3LlmBackend;
      const briefOR = get("h3BriefBackend") === "openrouter", briefLlama = get("h3BriefBackend") === "llamagguf", briefCustom = get("h3BriefBackend") === "custom";
      const visionOR = get("h3VisionBackend") === "openrouter", visionLlama = get("h3VisionBackend") === "llamagguf", visionCustom = get("h3VisionBackend") === "custom";
      if (!briefOR && !briefLlama && !briefCustom && !state.nativeBriefClip) throw new Error("No brief CLIP set - pick one in Settings, or switch the Brief backend to OpenRouter/Llama GGUF.");
      if (!visionOR && !visionLlama && !visionCustom && !state.nativeVisionClip) throw new Error("No vision CLIP set - pick one in Settings, or switch the Vision backend to OpenRouter/Llama GGUF.");
      if (briefOR && !String(state.h3OrModelBrief || (state as any).h3OrModel || "").trim()) throw new Error(OR_MODEL_MISSING);
      if (visionOR && !String(state.h3OrModelVision || state.h3OrModelBrief || "").trim()) throw new Error(OR_MODEL_MISSING);
      if (briefLlama && !state.h3LlamaBriefModel) throw new Error("No Llama GGUF brief model set - pick one in Settings.");
      if (visionLlama && !state.h3LlamaVisionModel) throw new Error("No Llama GGUF vision model set - pick one in Settings.");
      if (briefCustom && !(state.h3CustomBriefBase && state.h3CustomBriefModel)) throw new Error("Connect Custom (Brief) needs an API base URL and a model ID - set them in Settings.");
      if (visionCustom && !(state.h3CustomVisionBase && state.h3CustomVisionModel)) throw new Error("Connect Custom (Vision) needs an API base URL and a model ID - set them in Settings.");
      const summary = await describeImages(frames, onStage);
      onStage("Writing brief...");
      const user = [
        "Mode: First/Last frame",
        `Target duration: ${seconds.toFixed(2)} seconds total, split into 1 shot(s) of ~${seconds.toFixed(2)}s each.`,
        "", "Reference manifest:", "None", "",
        "The following frames were sampled in order from an existing video, about one per second: image 1 is the STARTING frame, "
          + "the last one is the ENDING frame, the ones between show what happens in the middle. Write the brief as a first/last-frame shot "
          + "that describes this video from the starting description to the ending one.",
        "", summary, "",
        "Creative brief:",
        base
          ? `${base}\n\n(This is the clip's existing prompt, written for another mode or model (reference tags like <Picture N> / @name, or an LTX-style prompt). Revise it into a First/Last-frame brief: keep its story, actions, camera, dialogue, sound and style, and replace every reference tag with what the starting and ending frames actually show.)`
          : "(no text supplied — base the brief on the frame analysis above)",
        "", "Final grounding check: stay grounded in what the frames actually show. Do not invent unrelated actions, props, on-screen text, dialogue, or locations. "
          + "Return only the complete brief text, no commentary outside it. The brief has no reference images: never write <Picture N>, <Video N>, \"Image N\" or a line that maps a picture to a time.",
      ].join("\n");
      const sys = H3_SYSTEM_PROMPT_BASE;
      const text = (briefCustom
        ? await writeBriefCustom(sys, user, { baseUrl: state.h3CustomBriefBase, model: state.h3CustomBriefModel, context: state.h3CustomBriefCtx })
        : briefLlama
        ? await writeBriefLlama(user, state.h3LlamaBriefModel, state.h3LlamaNCtx, state.h3LlamaMaxTokens)
        : briefOR
        ? await writeBriefOpenRouter(sys, user, state.h3OrModelBrief || (state as any).h3OrModel, 3700)
        : await writeBriefNative(state.nativeBriefClip, sys, user)).trim();
      if (!text) throw new Error("empty response");
      // The model sometimes still labels the frames: drop a line that only maps a picture tag to a time,
      // and turn any tag left inside a sentence into plain words.
      return text.split("\n").filter((l: string) => !/<Picture \d+>.*\b(mark|second|frame)\b|\b(aligns? with|fully referenced|into the target video)\b/i.test(l) || l.length > 220)
        .join("\n").replace(/<Picture \d+>/g, "the frame").replace(/\n{3,}/g, "\n\n").trim();
    },
    async autoWrite() {
      if (!state.prompts || !state.prompts.length) return;
      for (const { i } of activePrompts(state)) {
        selected = i; loadSelected();
        await doWrite({ auto: true });
      }
      ctx.persist(); renderAll(); onApply?.();
    },
  };
}
