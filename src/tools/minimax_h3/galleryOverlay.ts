// galleryOverlay.ts — MiniMax H3 클립 갤러리 + 풀스크린 플레이어 (원본: web/minimax/ui_gallery_minimax.js)
// 결과가 비디오라서 공용 shared/gallery.ts(정적 이미지 그리드)로는 부족한 기능들 —
// 썸네일 지연로딩, 호버 미리재생, 더블클릭 풀스크린, 프롬프트 표시/Reuse/Copy, 삭제,
// 스티치 — 을 전부 이 도구 전용 오버레이로 이식했다.
import { rhOn, type RhJob } from "../../shared/rhScreen";
import { isCloud } from "../../shared/cloudMode";
import { stopPrompt } from "../../shared/comfyRun";
import { downloadVideo, attachMediaContextMenu } from "../../shared/imageDownload";
import type { MinimaxState } from "./core";
import { SUBFOLDER, FPS, UPSCALE_MODES, FLASHVSR_MODELS, FLASHVSR_MODES, computeRtxTarget, framesToSeconds, composeStitchedPrompt, rollSeed } from "./core";
import { button, el, clear, confirmDialog, alertDialog, select, numberField } from "../../shared/ui";
import { wireGalleryTools } from "../../shared/galleryTools";
import { createGallerySidebar, DRAG_TYPE } from "../../shared/gallerySidebar";
import { mountGalleryLayout, keepScroll, scrollKeeper } from "../../shared/galleryLayout";
import { C, BRAND } from "../../identity";

// "This is a stitch result" (card border / ★ badge / ★-only filter / Stitch mode button) used
// to share BRAND purple with "this card is currently picked" (stitch-mode selection, post-
// process pick) — making the two indistinguishable on a stitched card while picking it. BRAND
// now means "picked" only; amber means "stitched" only. Mirrors node `8bd31ed`.
const STITCH_COLOR = "#e0a530";
const HIRES_COLOR = "#ffb3d1";   // clips made with the 7+1 hi-res finish
import {
  analyzeImagesNative,
  clipViewUrl,
  copyOutputToInput,
  deleteVideo,
  discardInputCopy,
  getClipLastFrame,
  getMediaFiles,
  getModels,
  getSystemPrompt,
  getVideoInfo,
  listVideos,
  revealOutputFolder,
  saveMeta,
  stitchClips,
  thumbUrl,
  viewUrl,
  writeBriefNative,
  type GalleryVideo,
} from "./api";
import { queuePrompt, type QueueResult } from "./comfyClient";
import { buildInterpolateGraph, buildUpscaleGraph, buildResizeGraph } from "./graphBuilder";
import { galleryPageSize, fetchFirst, mergeUnique, loadMoreButton } from "../../shared/galleryMore";
import { keepTabAlive } from "../../shared/tabKeepAlive";
import { addPrivacyFilter, makeSensitiveControl, mediaKey, isBlurred, isSensitive, setSensitive, wireRevealButton } from "../../shared/sensitiveMedia";

// A single-shot post-process (upscale/deblur/interpolate) queues its ComfyUI job, then does the
// meta write + cleanup client-side. If the tab is reloaded or iOS-discarded in between, the job
// still finishes server-side but the result lands bare. Stash the job on queue so the next
// gallery open can reattach (queuePrompt existingPromptId → /history), finish it, and clean up.
// Chunked jobs aren't covered — the loop can't resume, the warning line covers that case.
const POST_JOB_KEY = "aos_mmh3_post_job";
// SPEC_MINIMAX_H3_INLINE_POSTPROCESS_META.md §4 — the structured record of which stages a
// post-process pass ran. Same field shapes buildClipGraph writes for an inline pass, so the
// card badges / Reuse / info tooltip read one field set whichever path produced the file.
interface PostInfo {
  deblur?: string;
  upscale?: { method: "model"; model: string } | { method: "rtx"; scale: number; quality: string } | { method: "rtx"; width: number; height: number; quality: string }
    | { method: "flashvsr"; model: string; mode: string; scale: number; colorFix: boolean; tileSize: number; tileOverlap: number; seed: number } | null;
  interpolate?: { targetFps: number };
  resize?: { mode: string; w: number; h: number };
}
interface PostJob {
  promptId: string;
  saveNode: string;
  source: string;
  sourceMeta: any;
  label: string;
  outFolder: string;
  copied: string;
  savedAt: number;
  postInfo?: PostInfo;
}
// A human `postProcess` label that names every stage that ran, so a combined deblur→upscale
// pass no longer reads as just "upscale". Falls back to the bare label lower-cased.
function postLabel(fallback: string, info: PostInfo = {}): string {
  const parts: string[] = [];
  if (info.deblur && info.deblur !== "none") parts.push("deblur");
  if (info.upscale) parts.push(info.upscale.method === "rtx" ? "rtx upscale" : "upscale");
  if (info.interpolate) parts.push("interpolation");
  if (info.resize) parts.push(`resize (${info.resize.w}×${info.resize.h})`);
  return parts.length ? parts.join(" + ") : String(fallback).toLowerCase();
}
function savePostJob(j: PostJob) { try { localStorage.setItem(POST_JOB_KEY, JSON.stringify(j)); } catch {} }
function loadPostJob(): PostJob | null { try { const s = localStorage.getItem(POST_JOB_KEY); return s ? JSON.parse(s) : null; } catch { return null; } }
function clearPostJob() { try { localStorage.removeItem(POST_JOB_KEY); } catch {} }

const STITCH_MAX = 10;
const IS_TOUCH_DEVICE = typeof window !== "undefined" && ("ontouchstart" in window || (navigator.maxTouchPoints || 0) > 0);

function fmtSize(bytes?: number) {
  if (!bytes) return "";
  const mb = bytes / 1048576;
  return mb >= 1 ? `${mb.toFixed(1)}MB` : `${Math.round(bytes / 1024)}KB`;
}
function fmtWhen(mtime?: number) {
  try {
    return mtime ? new Date(mtime * 1000).toLocaleString() : "";
  } catch {
    return "";
  }
}
// Named aspect ratios a real render is actually likely to land on — an exact GCD reduction of
// e.g. 1344x768 gives an ugly "7:6", not the "16:9"-shaped label a person reads at a glance.
// Nearest match within 1.5% relative error wins; otherwise falls back to the GCD-reduced
// fraction so an unusual size still gets *something*. Mirrors node `8bd31ed`.
const NAMED_RATIOS: [string, number][] = [
  ["1:1", 1], ["16:9", 16 / 9], ["9:16", 9 / 16], ["4:3", 4 / 3], ["3:4", 3 / 4],
  ["21:9", 21 / 9], ["3:2", 3 / 2], ["2:3", 2 / 3], ["5:4", 5 / 4], ["4:5", 4 / 5],
];
// The sizes come from resolveResolution, which snaps width/height to multiples of 32 — so the pixel
// ratio is rarely exactly the aspect the user picked (1MP 16:9 = 1344x736 = 42:23). Show the aspect
// that was chosen when the file recorded it ("16:9 Landscape" -> "16:9", accepted when it is within
// 10% of the real w/h); for older files fall back to the nearest named ratio within 8% (small renders
// can be ~7% off, and the named ratios are >=6.7% apart so the nearest is right), then to the
// GCD-reduced fraction. Mirrors the node's aspectRatioLabel(w, h, chosen).
function aspectRatioLabel(w: number, h: number, chosen?: string): string {
  if (!w || !h) return "";
  const r = w / h;
  const m = /^(\d+):(\d+)/.exec(chosen || "");
  if (m) {
    const cv = Number(m[1]) / Number(m[2]);
    if (cv > 0 && Math.abs(r - cv) / cv <= 0.1) return `${m[1]}:${m[2]}`;
  }
  let best: string | null = null, bestErr = Infinity;
  for (const [label, val] of NAMED_RATIOS) {
    const err = Math.abs(r - val) / val;
    if (err < bestErr) { bestErr = err; best = label; }
  }
  if (best && bestErr <= 0.08) return best;
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const g = gcd(w, h) || 1;
  return `${w / g}:${h / g}`;
}
function fmtElapsed(sec?: number) {
  if (sec == null) return "";
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60), r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}
function metaInfoLines(meta: any): string[] {
  if (!meta) return ["No settings saved for this clip."];
  const lines: string[] = [];
  // Gallery post-process writes `postProcess`; an inline generation-time pass writes only the
  // structured deblur/upscale keys — synthesize a label from those.
  const ppLabel = meta.postProcess || [
    meta.deblur && meta.deblur !== "none" ? "deblur" : null,
    meta.upscale ? (meta.upscale.method === "rtx" ? "rtx upscale" : "upscale") : null,
    meta.interpolate ? "interpolation" : null,
    meta.resize ? `resize (${meta.resize.w}×${meta.resize.h})` : null,
  ].filter(Boolean).join(" + ");
  if (ppLabel) {
    const from = meta.sourceW && meta.sourceH ? ` (from ${meta.sourceW}×${meta.sourceH})` : "";
    lines.push(`⚙ ${ppLabel}${from}`);
  }
  if (meta.w && meta.h) lines.push(`${meta.w}×${meta.h}`);
  if (meta.frames != null) lines.push(`${meta.frames} frames${meta.fps ? ` @ ${Math.round(meta.fps)}fps` : ""}`);
  if (meta.steps != null) lines.push(`${meta.steps} steps`);
  if (meta.sampler) lines.push(String(meta.sampler));
  if (meta.accel) lines.push(`accel: ${meta.accel}`);
  if (meta.elapsedSec != null) lines.push(`⏱ ${fmtElapsed(meta.elapsedSec)}`);
  if (meta.seed != null) lines.push(`seed: ${meta.seed}`);
  if (meta.accel === "turbo" && meta.turboLora) {
    lines.push(`turbo LoRA: ${meta.turboLora} (${meta.turboLoraStrength ?? 1})${meta.turboLoraLowVram ? " · low VRAM" : ""}`);
  }
  const loras = Array.isArray(meta.loras) ? meta.loras.filter((l: any) => l && l.name && l.name !== "none") : [];
  if (loras.length) {
    lines.push("LoRA:");
    for (const l of loras) lines.push(`  ${l.enabled === false ? "○" : "●"} ${l.name} (${l.strength ?? 1})`);
  }
  return lines.length ? lines : ["No settings saved for this clip."];
}

export interface GalleryOverlayCtx {
  showPopup: (msg: string, isError?: boolean) => void;
  reusePrompt?: (meta: any) => boolean;
  availability?: Record<string, boolean>;
  // SPEC_MINIMAX_H3_CONTINUE_AND_EXTEND.md §3 — render one continuation clip from a finished
  // clip's last frame and auto-stitch [source, continuation]. Fire-and-forget (it's async).
  runExtend?: (opts: { sourceClip: any; seedFrame: string; prompt: string; sourcePrompt: string }) => void;
  // Mirrors a gallery post-process job's progress (Upscale/Deblur/Interpolate/Resize) onto a
  // small pill next to the main panel's own status strip, so closing the gallery — or a
  // progress popup inside it — never reads as "did the job stop?" `text` overrides the
  // percent readout with a short label (e.g. "chunk 2/5") when one applies.
  reportGalleryJob?: (label: string, pct: number | null, text?: string) => void;
  clearGalleryJob?: () => void;
}

export interface GalleryOverlayHandle {
  el: HTMLElement;
  playerEl: HTMLElement;
  show(): void;
  /** Open the gallery in pick mode — a click copies the clip to input/ and calls back with
   *  the new filename (+ the picked gallery item, for its saved meta/prompt). */
  showPicker(onPick: (filename: string, item: any) => void): void;
  hide(): void;
  isOpen(): boolean;
  isPlaying(): boolean;
  destroy(): void;
}

export function createGalleryOverlay(state: MinimaxState, ctx: GalleryOverlayCtx): GalleryOverlayHandle {
  // 사용자 지시: 갤러리를 열어도 앱 전역 상단 메뉴(툴 탭/콘솔/모니터)는 항상 보여야 한다.
  // 예전엔 fixed inset-0(뷰포트 전체)라 그 위에 겹쳐 topbar를 완전히 가렸다 — top을
  // topbar의 실제 렌더 높이만큼 띄운다(고정 px 대신 실측 — 데스크톱/모바일 줄바꿈 등
  // topbar 높이가 달라져도 항상 정확히 그 아래에서 시작한다). 첫 시도로 topbar의
  // z-index만 올리는 방법도 해봤지만, 그러면 갤러리 자체의 헤더 줄(Close/Stitch/...)이
  // 같은 자리에서 topbar 밑에 깔려 보이지도, 눌리지도 않게 돼서 되돌리고 이 방식으로 확정.
  const ov = el("div", {
    class: "fixed left-0 right-0 bottom-0 z-[9998] flex-col p-3 gap-2 box-border",
    style: { display: "none", top: "0", background: "rgba(11,11,11,0.985)", overscrollBehavior: "contain" },
  });
  function fitBelowTopbar() {
    const tb = document.querySelector<HTMLElement>(".aos-topbar");
    ov.style.top = tb ? `${tb.getBoundingClientRect().height}px` : "0";
  }
  // Topbar height changes when it wraps to 2 rows (window resize / mobile) — keep the
  // gallery's top edge accurate while it's actually open.
  window.addEventListener("resize", () => { if (ov.style.display !== "none") fitBelowTopbar(); });

  let videos: GalleryVideo[] = [];
  let videoTotal = 0;      // what the folder holds; `videos` is only the part loaded so far
  // "all" | "stitched" | "ltxupscale" | "facerefine" | "deblur" | "rtxvsr" — replaces the old
  // binary "★ stitched only" toggle. Mirrors node `8bd31ed`.
  let galleryFilter = "all";
  const GALLERY_FILTERS = [
    { value: "all", label: "All" },
    { value: "original", label: "Original" },
    { value: "stitched", label: "Stitched" },
    { value: "ltxupscale", label: "LTX Upscale" },
    { value: "facerefine", label: "Face Refine" },
    { value: "deblur", label: "RTX Deblur" },
    { value: "rtxvsr", label: "RTX VSR" },
    { value: "flashvsr", label: "FlashVSR VSR" },
  ];
  function matchesGalleryFilter(v: GalleryVideo): boolean {
    const m = (v as any).meta || {};
    switch (galleryFilter) {
      // 사용자 지시: "아무것도 적용안되 원본 영상만" — is_full(stitched)도 아니고, 후처리
      // 모드(LTX Upscale/Face Refine)도 아니고, deblur/upscale/interpolate 중 하나도 안 걸린
      // 클립만. 3개 핵심 생성 모드(t2v/firstlast/reference) 그대로거나 mode가 아예 없는
      // (구버전) 클립이 여기 해당.
      case "original":
        return !(v as any).is_full && m.mode !== "ltxupscale" && m.mode !== "facerefine"
          && !(m.deblur && m.deblur !== "none") && !m.upscale && !m.interpolate;
      case "stitched": return !!(v as any).is_full;
      case "ltxupscale": return m.mode === "ltxupscale";
      case "facerefine": return m.mode === "facerefine";
      case "deblur": return !!(m.deblur && m.deblur !== "none");
      case "rtxvsr": return !!(m.upscale && m.upscale.method === "rtx");
      case "flashvsr": return !!(m.upscale && m.upscale.method === "flashvsr");
      default: return true;
    }
  }

  // ── delete confirm ──────────────────────────────────────────────────────
  const deleteConfirmOv = el("div", { class: "hidden fixed inset-0 z-[99999] items-center justify-center", style: { display: "none", background: "rgba(0,0,0,0.55)" } });
  const deleteConfirmBox = el("div", { class: "flex flex-col gap-2.5", style: { background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "18px 20px", width: "320px", boxSizing: "border-box", boxShadow: "0 8px 30px rgba(0,0,0,0.5)" } });
  deleteConfirmBox.append(
    el("div", { text: "Delete this clip?", class: "text-white text-[13px] font-bold" }),
    el("div", { id: "mmh3-del-name", class: "text-[11px] leading-relaxed break-all", style: { color: C.muted } }),
    el("div", { text: "This can't be undone.", class: "text-[11.5px] leading-relaxed", style: { color: C.muted } })
  );
  const deleteConfirmName = deleteConfirmBox.children[1] as HTMLElement;
  const deleteBtnRow = el("div", { class: "flex justify-end gap-2 mt-1" });
  const deleteCancelBtn = el("button", { type: "button", text: "Cancel", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11.5px", padding: "6px 14px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` } });
  const deleteConfirmBtn = button("Delete", () => runDelete(), "danger");
  function cancelDelete() {
    deleteConfirmOv.style.display = "none";
    pendingDelete = null;
  }
  deleteCancelBtn.addEventListener("click", cancelDelete);
  deleteBtnRow.append(deleteCancelBtn, deleteConfirmBtn);
  deleteConfirmBox.appendChild(deleteBtnRow);
  deleteConfirmOv.appendChild(deleteConfirmBox);
  deleteConfirmOv.addEventListener("click", (e) => { if (e.target === deleteConfirmOv) cancelDelete(); });
  document.body.appendChild(deleteConfirmOv);

  const onDeleteConfirmKey = (e: KeyboardEvent) => {
    if (deleteConfirmOv.style.display === "none") return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelDelete(); }
    else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); runDelete(); }
  };
  document.addEventListener("keydown", onDeleteConfirmKey, true);

  let pendingDelete: { filename: string; subfolder: string } | null = null;
  function askDelete(v: GalleryVideo) {
    pendingDelete = { filename: v.filename, subfolder: v.subfolder || "" };
    deleteConfirmName.textContent = v.filename;
    deleteConfirmOv.style.display = "flex";
  }
  async function runDelete() {
    if (!pendingDelete) return;
    const { filename, subfolder } = pendingDelete;
    deleteConfirmBtn.setAttribute("disabled", "true");
    try {
      const d = await deleteVideo(filename, subfolder);
      if (!d.ok) throw new Error(d.error || "delete failed");
      deleteConfirmOv.style.display = "none";
      pendingDelete = null;
      await reload();
    } catch (e: any) {
      ctx.showPopup(`Delete failed: ${e.message || e}`, true);
    } finally {
      deleteConfirmBtn.removeAttribute("disabled");
    }
  }

  // ── header ──────────────────────────────────────────────────────────────
  const hdr = el("div", { class: "aos-gallery-hdr flex items-center gap-2 shrink-0" });
  hdr.appendChild(el("div", { text: "🖼 Gallery", class: "text-white text-sm font-bold" }));
  const countTag = el("div", { class: "text-[10.5px] flex-1", style: { color: C.muted } });
  hdr.appendChild(countTag);

  function toolBtn(text: string, title?: string) {
    return el("button", { type: "button", text, title, style: { cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 11px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}` } });
  }
  // 카드마다 좌상단 체크박스로 여러 개 선택해서 한 번에 삭제.
  const selectedKeys = new Set<string>();
  const deleteSelBtn = el("button", {
    type: "button", text: "🗑 Delete Selection", title: "Delete the checked clips",
    style: { cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 11px", borderRadius: "6px", background: C.bg2, color: C.err, border: `1px solid ${C.border}`, opacity: "0.5" },
  }) as HTMLButtonElement;
  deleteSelBtn.disabled = true;
  function refreshDeleteSelBtn() {
    const n = selectedKeys.size;
    deleteSelBtn.textContent = n ? `🗑 Delete Selection (${n})` : "🗑 Delete Selection";
    deleteSelBtn.disabled = n === 0;
    deleteSelBtn.style.opacity = n === 0 ? "0.5" : "1";
    moveBtn.style.display = n ? "" : "none";
  }
  deleteSelBtn.addEventListener("click", async () => {
    const picked = [...selectedKeys].map((k) => videos.find((v) => vKey(v) === k)).filter(Boolean) as GalleryVideo[];
    if (!picked.length) return;
    if (!(await confirmDialog(`Delete ${picked.length} selected clip(s)? This can't be undone.`))) return;
    deleteSelBtn.disabled = true;
    let failed = 0;
    for (const v of picked) {
      try {
        const d = await deleteVideo(v.filename, v.subfolder || "");
        if (!d.ok) failed++;
      } catch {
        failed++;
      }
    }
    selectedKeys.clear();
    refreshDeleteSelBtn();
    await reload();
    if (failed) ctx.showPopup(`${failed} failed to delete`, true);
    else ctx.showPopup(`Deleted ${picked.length} clip(s).`, false);
  });

  // Move the ticked clips into a sub-folder (the left tree manages the folders themselves)
  let activeSub = "";   // sub-folder picked in the tree ("" = the gallery's own folder)
  const galleryTool = { id: "minimaxh3video", label: "H3 Video", nodeKey: "minimax_h3", hide: ["frames", "_latent_checkpoints", "_manifests"], countKind: "video" };
  const moveBtn = el("button", {
    type: "button", text: "📂 Move to…", title: "Move the checked clips into a folder",
    style: { cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 11px", borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, display: "none" },
  }) as HTMLButtonElement;
  moveBtn.addEventListener("click", async () => {
    const files = [...selectedKeys].map((k) => videos.find((v) => vKey(v) === k)).filter(Boolean).map((v: any) => ({ filename: v.filename, subfolder: v.subfolder || "" }));
    if (!files.length) return;
    const dest = await sb.pickDestination(galleryTool);
    if (!dest) return;
    await sb.moveFiles(galleryTool, files, dest);
    selectedKeys.clear(); refreshDeleteSelBtn(); renderGrid();
  });
  const filterSel = select(GALLERY_FILTERS.map((f) => ({ value: f.value, label: f.label })), galleryFilter, (v) => { galleryFilter = v; renderGrid(); });
  (filterSel as HTMLElement).style.cssText += "width:auto;font-size:10.5px;padding:5px 8px;";
  const refreshBtn = toolBtn("↻", "Refresh");
  refreshBtn.addEventListener("click", () => refresh());
  const folderBtn = toolBtn("📂 Open folder");
  folderBtn.addEventListener("click", async () => {
    const r = await revealOutputFolder(state.saveSubfolder || SUBFOLDER);
    if (!r.ok) ctx.showPopup(`Could not open the folder: ${r.error || "unknown"}`, true);
  });

  let mode: null | "stitch" | "upscale" | "rife" | "resize" = null;
  let stitchOrder: string[] = [];
  let postPick: string | null = null;
  let postRunning = false;
  const vKey = (v: GalleryVideo) => `${v.subfolder || ""}|${v.filename}`;
  // Gallery-as-picker (node 1b03213/c338831/a2ac1cd, 6c17e3d) — every "pick a clip"
  // surface (LTX Upscale "From gallery", H3 reference-video slots, "continue from last
  // frame") opens the real gallery instead of a separate badge-less/blur-less grid, so
  // picking gets the same 눈가리기 guard and info everything else has. Checked first in
  // the per-card click dispatch below, ahead of stitch/upscale/rife mode.
  let pickCallback: ((filename: string, item: GalleryVideo) => void) | null = null;

  const stitchBtn = toolBtn("🔗 Stitch", "Pick clips in order, then combine into one file");
  const upscaleBtn = toolBtn("⬆ Upscale", "Upscale a single clip");
  const interpBtn = toolBtn("🎞 Interpolate", "Smooth a single clip with frame interpolation");
  const resizeBtn = toolBtn("↔ Resize", "Resize a single clip — mainly for downscaling / adjusting video size");

  // The three modes take over what a click on a grid card means, so only one can be armed at
  // a time. render:false is used by hide() — the grid was just emptied to stop hover videos,
  // and re-rendering here would put them back.
  function setMode(m: typeof mode, doRender = true) {
    mode = m;
    stitchOrder = [];
    postPick = null;
    oneTakeUserSet = false;
    selectedKeys.clear();
    refreshDeleteSelBtn();
    stitchBtn.style.background = mode === "stitch" ? STITCH_COLOR : C.bg2;
    stitchBtn.style.borderColor = mode === "stitch" ? STITCH_COLOR : C.border;
    stitchBar.style.display = mode === "stitch" ? "flex" : "none";
    audioOverrideBar.style.display = mode === "stitch" ? "flex" : "none";
    upscaleBtn.style.background = mode === "upscale" ? BRAND : C.bg2;
    upscaleBtn.style.borderColor = mode === "upscale" ? BRAND : C.border;
    upscaleBar.style.display = mode === "upscale" ? "flex" : "none";
    interpBtn.style.background = mode === "rife" ? BRAND : C.bg2;
    interpBtn.style.borderColor = mode === "rife" ? BRAND : C.border;
    interpBar.style.display = mode === "rife" ? "flex" : "none";
    resizeBtn.style.background = mode === "resize" ? BRAND : C.bg2;
    resizeBtn.style.borderColor = mode === "resize" ? BRAND : C.border;
    resizeBar.style.display = mode === "resize" ? "flex" : "none";
    if (mode === "resize") refreshResizeBar();
    if (doRender) renderGrid();
  }
  stitchBtn.addEventListener("click", () => { if (!postRunning) setMode(mode === "stitch" ? null : "stitch"); });
  upscaleBtn.addEventListener("click", () => { if (!postRunning) { rebuildUpscaleModels(); setMode(mode === "upscale" ? null : "upscale"); } });
  interpBtn.addEventListener("click", () => { if (!postRunning) setMode(mode === "rife" ? null : "rife"); });
  resizeBtn.addEventListener("click", () => { if (!postRunning) setMode(mode === "resize" ? null : "resize"); });
  const revealBtn = button("👁 Show", () => {});
  wireRevealButton(revealBtn);
  const toolsBtn = button("🧹 Tools", () => {});
  wireGalleryTools(toolsBtn, () => ({ nodeKey: "minimax_h3", folder: state.saveSubfolder || SUBFOLDER, onChanged: () => reload() }));
  hdr.append(deleteSelBtn, moveBtn, filterSel, stitchBtn, upscaleBtn, interpBtn, resizeBtn, revealBtn, toolsBtn, refreshBtn, folderBtn, button("✕ Close", () => hide(), "danger"));

  const stitchBar = el("div", { class: "hidden items-center gap-2 shrink-0 rounded-lg", style: { background: C.bg1, border: `1px solid ${BRAND}`, padding: "7px 10px" } });
  const stitchInfo = el("div", { class: "flex-1 text-[10.5px]", style: { color: C.text } });
  const stitchClearBtn = el("button", { type: "button", text: "✕ Clear", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 10px", borderRadius: "6px", background: C.bg2, color: C.muted, border: `1px solid ${C.border}` } });
  stitchClearBtn.addEventListener("click", () => { stitchOrder = []; oneTakeUserSet = false; renderGrid(); });

  const oneTakeLabel = el("label", { class: "flex items-center gap-1.5 text-[10.5px] cursor-pointer", style: { color: C.text } });
  const oneTakeCb = el("input", { type: "checkbox" }) as HTMLInputElement;
  oneTakeCb.style.cursor = "pointer";
  let oneTakeUserSet = false;
  oneTakeCb.addEventListener("change", () => { oneTakeUserSet = true; refreshStitchBar(); });
  oneTakeLabel.append(oneTakeCb, el("span", { text: "One-Take (trim overlap)" }));

  // The auto-stitch at run-finish always trims exactly the 39-frame carried-latent overlap
  // (ONE_TAKE_OVERLAP_FRAMES) — kept as-is there so a bad automatic result can still be
  // re-stitched by hand. Manual gallery re-stitch gets its own editable frame count instead:
  // the One-Take seam has a real color-flicker artifact at the splice point (frames 39-42 of
  // every continued clip — see SPEC_H3_LATENT_CONTINUATION_SEAM.md in the TJ_NODE repo for the
  // root-cause writeup), so trimming a few frames past the raw overlap cuts the bad frames out
  // of the combined output. Default 43 = 39 overlap + 4 frames of guard. Not run through
  // alignFrameCount() — that's for generation-time latent/frame-count alignment, unrelated to
  // this post-hoc video trim.
  let stitchTrimFrames = 43;
  const trimFrameInput = numberField(stitchTrimFrames, (v) => { stitchTrimFrames = Math.max(0, Math.round(v)); refreshStitchBar(); }, 1);
  (trimFrameInput as HTMLElement).style.width = "56px";
  const trimFrameWrap = el("div", { class: "flex items-center gap-1.5 text-[10.5px]", style: { color: C.muted } }, [el("span", { text: "trim frames" }), trimFrameInput]);

  const stitchGoBtn = button("🔗 Combine", () => runStitch(), "primary");
  stitchBar.append(stitchInfo, oneTakeLabel, trimFrameWrap, stitchClearBtn, stitchGoBtn);

  // 스티치 결과의 오디오를 클립 각각에 구워진 생성 오디오 대신 별도 음원 파일로 통째로
  // 교체하는 옵션 — MiniMax H3 One-Take의 "Audio Lock 원본으로 교체" 옵션과 같은 기능을
  // 갤러리에서 임의로 고른 클립들 스티치에도 그대로 쓸 수 있게 한 것.
  let audioOverrideOn = false;
  let audioOverrideFile = "";
  let audioOverrideStart = 0;
  let audioFilesCache: string[] | undefined;

  const audioOverrideBar = el("div", { class: "hidden items-center gap-2 shrink-0 rounded-lg flex-wrap", style: { display: "none", background: C.bg1, border: `1px solid ${C.border}`, padding: "7px 10px" } });
  const audioOverrideLabel = el("label", { class: "flex items-center gap-1.5 text-[10.5px] cursor-pointer", style: { color: C.text } });
  const audioOverrideCb = el("input", { type: "checkbox" }) as HTMLInputElement;
  audioOverrideCb.style.cursor = "pointer";
  audioOverrideLabel.append(audioOverrideCb, el("span", { text: "🎵 Replace audio with:" }));
  const audioSelectWrap = el("div", { style: { minWidth: "180px" } });
  const startField = numberField(0, (v) => { audioOverrideStart = Math.max(0, v); }, 0.1);
  const startFieldWrap = el("div", { class: "flex items-center gap-1.5 text-[10.5px]", style: { color: C.muted } }, [el("span", { text: "start(s)" }), startField]);
  audioOverrideBar.append(audioOverrideLabel, audioSelectWrap, startFieldWrap);

  function renderAudioSelect() {
    clear(audioSelectWrap);
    const files = audioFilesCache || [];
    const opts = ["", ...files].map((f) => ({ value: f, label: f || (audioFilesCache ? "— pick a file —" : "loading…") }));
    const sel = select(opts, audioOverrideFile, (v) => { audioOverrideFile = v; });
    (sel as HTMLElement).style.fontSize = "10.5px";
    audioSelectWrap.appendChild(sel);
  }
  renderAudioSelect();

  audioOverrideCb.addEventListener("change", () => {
    audioOverrideOn = audioOverrideCb.checked;
    if (audioOverrideOn && audioFilesCache === undefined) {
      getMediaFiles()
        .then((d) => { audioFilesCache = d.audios || []; renderAudioSelect(); })
        .catch(() => { audioFilesCache = []; renderAudioSelect(); });
    }
  });

  function refreshStitchBar() {
    const picked = stitchOrder.map((k) => videos.find((v) => vKey(v) === k)).filter(Boolean) as GalleryVideo[];
    const known = picked.map((v) => ((v as any).meta?.frames ? framesToSeconds((v as any).meta.frames) : null));
    const total = known.every((s) => s != null) ? known.reduce((a, b) => a! + b!, 0) : null;
    const sizes = new Set(picked.map((v) => `${(v as any).meta?.w || "?"}x${(v as any).meta?.h || "?"}`));

    if (!oneTakeUserSet) oneTakeCb.checked = picked.length > 0 && picked.every((v) => (v as any).meta?.onetake === true);

    let text = `${picked.length} / ${STITCH_MAX} selected`;
    if (picked.length >= STITCH_MAX) text += " · longer edits need a real video editor";
    if (total != null) {
      const trimmed = oneTakeCb.checked && picked.length > 1 ? total! - (picked.length - 1) * framesToSeconds(stitchTrimFrames) : total!;
      text += ` · ≈${trimmed.toFixed(2)}s`;
    }
    if (sizes.size > 1) text += ` · ⚠ mixed resolution (${[...sizes].join(", ")}) — stitch may fail or look off`;
    stitchInfo.textContent = text;
    stitchGoBtn.disabled = picked.length < 2;
    stitchGoBtn.style.opacity = picked.length < 2 ? "0.5" : "1";
  }

  async function runStitch() {
    const picked = stitchOrder.map((k) => videos.find((v) => vKey(v) === k)).filter(Boolean) as GalleryVideo[];
    if (picked.length < 2) return;
    stitchGoBtn.disabled = true;
    keepTabAlive(true);
    const overlapSec = oneTakeCb.checked ? framesToSeconds(stitchTrimFrames) : null;
    stitchInfo.textContent = `Stitching ${picked.length} clips${overlapSec ? ` (One-Take, ${overlapSec.toFixed(3)}s overlap trimmed)` : ""}… 창을 닫거나 탭을 이동하지 마세요.`;
    try {
      const folder = (state.saveSubfolder || SUBFOLDER).replace(/\\/g, "/");
      const audioOverride = audioOverrideOn && audioOverrideFile ? { filename: audioOverrideFile, start: audioOverrideStart } : null;
      const out = await stitchClips(picked.map((v) => ({ filename: v.filename, subfolder: v.subfolder || "" })), `${folder}/${state.filenamePrefix || "MMH3"}_full`, null, overlapSec, audioOverride);
      const known = picked.map((v) => ((v as any).meta?.frames ? framesToSeconds((v as any).meta.frames) : null));
      const rawTotal = known.every((s) => s != null) ? known.reduce((a, b) => a! + b!, 0) : null;
      const durationSeconds = rawTotal != null && overlapSec ? rawTotal! - (picked.length - 1) * overlapSec : rawTotal;
      // SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §5 — copy the first clip's meta as the base (pipeline
      // settings are normally the same across one run's clips) so a manual gallery stitch is just
      // as self-describing as the auto-stitch-at-run-end path; only the prompt/clip-count fields
      // get rebuilt. [Clip N] markers via composeStitchedPrompt so the joined prompt says where
      // one shot ends and the next begins — a blank line alone doesn't survive a later Reuse or a
      // human re-reading the sidecar.
      const baseMeta = (picked[0] as any).meta || {};
      await saveMeta(out.filename, out.subfolder || "", {
        ...baseMeta,
        v: 1, prompt: composeStitchedPrompt(picked.map((v) => (v as any).prompt || "")),
        clips: picked.length, stitched: true, onetake: !!overlapSec, node: "minimax_h3", created: Date.now(), durationSeconds,
        prompts: picked.map((v) => (v as any).prompt || ""),
      });
      ctx.showPopup(`Stitched ${picked.length} clips → ${out.filename}`, false);
      stitchOrder = [];
      oneTakeUserSet = false;
      await reload();
    } catch (e: any) {
      ctx.showPopup(`Stitch failed: ${e.message || e}`, true);
      refreshStitchBar();
    } finally {
      keepTabAlive(false);
    }
  }

  // ── shared progress readout for Upscale/Interpolate bars ────────────────
  function makeProgressReadout() {
    const wrap = el("div", { class: "flex flex-col gap-1 flex-1", style: { display: "none" } });
    const bar = el("div", { class: "flex items-center gap-2" });
    const label = el("div", { class: "text-[10.5px]", style: { color: C.muted, minWidth: "90px" } });
    const track = el("div", { class: "flex-1 rounded-full overflow-hidden", style: { height: "6px", background: C.bg2 } });
    const fill = el("div", { class: "h-full rounded-full", style: { width: "0%", background: BRAND, transition: "width 0.15s" } });
    track.appendChild(fill);
    const stop = el("button", { type: "button", text: "■ RunningHub 정지", style: { display: "none", cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "3px 10px", borderRadius: "6px", border: "none", background: "#c0392b", color: "#fff" } }) as HTMLButtonElement;
    bar.append(label, track, stop);
    // Post-process runs client-side: the ComfyUI job survives a reload but the result's
    // metadata + cleanup do not, and a chunked job's remaining chunks are never queued.
    // iOS Safari reloads a backgrounded tab within ~30-60s, so this warning matters most there.
    const warn = el("div", {
      text: "진행 중입니다. 창을 닫거나 다른 앱/탭으로 전환하면 진행이 멈출 수 있으니 그대로 기다려 주세요. 모델 업스케일은 수 분 이상 걸릴 수 있습니다.",
      class: "text-[9.5px]", style: { color: C.warn, lineHeight: "1.45" },
    });
    wrap.append(bar, warn);
    return {
      wrap,
      stop,
      start(msg: string) { wrap.style.display = "flex"; label.textContent = msg; fill.style.width = "0%"; },
      progress(v: number, m: number) { label.textContent = m ? `${Math.round((v / m) * 100)}%` : "working…"; fill.style.width = m ? `${Math.min(100, (v / m) * 100)}%` : "0%"; },
      // Overall progress across a chunked job (§16): chunk index plus how far the current
      // chunk's own step got, so the bar advances smoothly instead of resetting to 0% at
      // every chunk boundary.
      chunkStep(idx: number, count: number, v: number, m: number) {
        wrap.style.display = "flex";
        const within = m ? v / m : 0;
        const pct = Math.max(0, Math.min(100, ((idx + within) / count) * 100));
        fill.style.width = `${pct.toFixed(1)}%`;
        label.textContent = count > 1 ? `chunk ${idx + 1}/${count} · ${Math.round(within * 100)}% (${Math.round(pct)}% overall)` : `${Math.round(pct)}% · ${v} / ${m}`;
      },
      // Label-only update — no change to the fill. Used for the "still working" heartbeat while
      // the WS is quiet on mobile and only the /history poll is reporting.
      note(msg: string) { wrap.style.display = "flex"; label.textContent = msg; },
      done() { wrap.style.display = "none"; },
      fail(msg: string) { label.textContent = `✕ ${msg}`; fill.style.width = "0%"; },
    };
  }

  function findPost(): GalleryVideo | null {
    if (!postPick) return null;
    return videos.find((v) => vKey(v) === postPick) || null;
  }

  // Run wrapper shared by Upscale/Interpolate: copy the source clip into ComfyUI's input/
  // (VHS_LoadVideo only lists input/), queue the graph, refresh the grid on success, and — in
  // finally, success and failure alike — delete the input copy so it doesn't accumulate (same
  // leak SPEC_MINIMAX_H3_TEMP_FILE_CLEANUP.md fixed for the main relay).
  // Every requested frame gets materialized as a float32 RGBA array by VHS_LoadVideo before
  // any node touches it, so asking for a whole long/high-res clip in one shot can exceed
  // available RAM — a "★ stitched" full run easily runs into the thousands of frames. The
  // budget is per-chunk RAM, not resolution, so it scales the chunk length down automatically
  // for a bigger frame: a 1088x736 clip and a 4K one both stay under roughly the same
  // footprint per chunk (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §16).
  const CHUNK_BUDGET_BYTES = 1.25 * 1024 ** 3;
  const CHUNK_MIN_FRAMES = 8;
  const CHUNK_MAX_FRAMES = 240;

  // Per-method chunk policy for Upscale/Deblur (user rule, 2026-09-01). Returns chunk length
  // in seconds; 0 = run the whole file in one shot. RTX VSR and the RTX-based deblur run
  // single-shot below 15s and slice into 15s chunks at/above it; the upscale-model path is
  // heavier, so it slices into 5s chunks once the clip is 10s or longer. Overrides the
  // byte-budget sizing below when supplied.
  function upscaleChunkSeconds(method: "rtx" | "model" | "none", durationSec: number): number {
    if (method === "model") return durationSec >= 10 ? 5 : 0;
    return durationSec >= 15 ? 15 : 0; // rtx, or deblur-only — both RTX-based
  }

  type ChunkOpts = { folder?: string; skipFirstFrames?: number; frameLoadCap?: number; saveSuffix?: string };

  /** Shared run wrapper: copy the source into input/, queue the graph (chunked if the source
   * is long or large enough to risk exhausting RAM), reload the grid.
   *
   * `buildFn(inputFile, stem, chunkOpts)` returns `{ graph, saveNode }`; chunkOpts is `{}` for
   * a plain single-shot job, or carries the chunk slice when chunking — both graph builders
   * default those fields to their old whole-file behavior, so a caller that ignores chunkOpts
   * still works unchanged. */
  async function runPost(
    v: GalleryVideo,
    buildFn: (inputFilename: string, stem: string, chunkOpts: ChunkOpts) => { graph: Record<string, any>; saveNode: string },
    readout: ReturnType<typeof makeProgressReadout>,
    runBtn: HTMLButtonElement,
    label: string,
    finalSuffix: string,
    /** Chunk length in seconds for this run; 0 = whole file. When given, overrides the
     *  byte-budget sizing (Upscale/Deblur pass a per-method rule — see upscaleChunkSeconds). */
    chunkPlan?: (durationSec: number) => number,
    /** Which stages this pass ran — recorded on the output's meta (SPEC §4). */
    postInfo: PostInfo = {},
  ) {
    postRunning = true;
    runBtn.disabled = true;
    keepTabAlive(true); // silent-audio loop — stops desktop browsers discarding the tab mid-job
    readout.start(`Preparing ${v.filename}…`);
    // Mirrors this readout onto the main panel's own status strip (ctx.reportGalleryJob/
    // clearGalleryJob) so closing the gallery or a progress popup never reads as "did it
    // stop?" — the job keeps reporting from wherever it's actually running.
    ctx.reportGalleryJob?.(label, null);
    let copied: string | null = null;
    const chunkFiles: { filename: string; subfolder: string }[] = [];
    try {
      // VHS_LoadVideo only lists ComfyUI's input folder, so the finished mp4 has to be copied
      // there first — copy_to_input is format-agnostic, it just moves bytes.
      copied = await copyOutputToInput(v.filename, v.subfolder || "", "output");
      const stem = v.filename.replace(/\.[^.]+$/, "");
      const outFolder = state.saveSubfolder || SUBFOLDER;

      // Chunk sizing. If video_info can't be read (ffprobe missing, odd container), fall back
      // to a single whole-file job rather than failing outright — that's exactly the old
      // behavior, so short clips are unaffected either way.
      const useRh = rhOn("minimax_h3");   // every chunk goes the same way
      // this run's own Stop: it never cancels the screen's main generation
      const rhJob: RhJob = { cancelled: false, onStart: () => { readout.stop.style.display = ""; } };
      let cloudId = "";
      const watch = (pid: string) => { cloudId = pid; if (isCloud()) readout.stop.style.display = ""; };
      readout.stop.onclick = () => {
        rhJob.cancelled = true;
        rhJob.send?.();
        if (isCloud() && cloudId) void stopPrompt(cloudId);
      };
      let chunkFrames = 0, totalFrames = 0;
      try {
        const info = await getVideoInfo(copied, "", "input");
        totalFrames = info.frames || 0;
        const fps = info.fps || FPS;
        if (chunkPlan) {
          const durationSec = info.duration || (totalFrames ? totalFrames / fps : 0);
          const secs = chunkPlan(durationSec);
          chunkFrames = secs > 0 ? Math.max(1, Math.round(secs * fps)) : (totalFrames || 1);
        } else {
          const perFrameBytes = Math.max(1, (info.width || 0) * (info.height || 0) * 16);
          chunkFrames = Math.max(CHUNK_MIN_FRAMES, Math.min(CHUNK_MAX_FRAMES, Math.floor(CHUNK_BUDGET_BYTES / perFrameBytes)));
        }
      } catch { /* chunkCount defaults to 1 below */ }
      const chunkCount = totalFrames > 0 && chunkFrames > 0 ? Math.max(1, Math.ceil(totalFrames / chunkFrames)) : 1;

      let outFile: { filename: string; subfolder: string } | null = null;
      if (chunkCount === 1) {
        const { graph, saveNode } = buildFn(copied, stem, {});
        readout.start(`${label}…`);
        const cap = copied;
        const res = await queuePrompt(graph, {
          rh: useRh,
          side: true,
          own: rhJob,
          onProgress: (val, max) => {
            readout.chunkStep(0, 1, val, max);
            ctx.reportGalleryJob?.(label, max ? (val / max) * 100 : null);
          },
          onPoll: () => readout.note(`${label} · still working (connection quiet)…`),
          onQueued: (pid) => watch(pid) ?? savePostJob({ promptId: pid, saveNode, source: v.filename, sourceMeta: (v as any).meta ?? null, label, outFolder, copied: cap, savedAt: Date.now(), postInfo }),
        });
        outFile = await finishPost(res, saveNode, v.filename, (v as any).meta, label, outFolder, postInfo);
      } else {
        // Same VHS_LoadVideo source, sliced by skip_first_frames/frame_load_cap — audio slices
        // the same way (VHS derives its start/duration from those two fields), so each chunk's
        // own soundtrack lines up with its frames. Chunks land in a scratch subfolder and get
        // stream-copy concatenated afterward, then deleted (success and failure alike).
        const chunkSub = `${outFolder}/._post_chunks`;
        for (let i = 0; i < chunkCount; i++) {
          const skip = i * chunkFrames;
          const cap = Math.min(chunkFrames, totalFrames - skip);
          const { graph, saveNode } = buildFn(copied, `${stem}_c${String(i).padStart(3, "0")}`, { folder: chunkSub, skipFirstFrames: skip, frameLoadCap: cap, saveSuffix: "" });
          if (rhJob.cancelled) throw new Error("cancelled");   // Stop also ends the remaining chunks
          readout.start(`${label} — preparing chunk ${i + 1}/${chunkCount}…`);
          const res = await queuePrompt(graph, {
            rh: useRh,
            side: true,
            own: rhJob,
            onQueued: watch,
            onProgress: (val, max) => {
              readout.chunkStep(i, chunkCount, val, max);
              const within = max ? val / max : 0;
              ctx.reportGalleryJob?.(label, Math.max(0, Math.min(100, ((i + within) / chunkCount) * 100)), `chunk ${i + 1}/${chunkCount}`);
            },
            onPoll: () => readout.note(`${label} · chunk ${i + 1}/${chunkCount} · still working (connection quiet)…`),
          });
          const out = res.byNode?.[saveNode];
          const o = (out?.images || out?.gifs || [])[0];
          if (!o) throw new Error(`chunk ${i + 1}/${chunkCount} produced no output`);
          chunkFiles.push({ filename: o.filename, subfolder: o.subfolder || chunkSub });
        }
        readout.start(`${label} — joining ${chunkCount} chunks…`);
        // Every chunk shares the same codec, resolution, and fps, so this is a plain stream-copy
        // concat (overlap/trim both 0) — no re-encode, no quality loss.
        // The suffix a non-chunked single-shot call would have used — otherwise a chunked
        // upscale/deblur's final file is indistinguishable by name from a fresh render.
        const joined = await stitchClips(chunkFiles, `${outFolder}/${stem}${finalSuffix}`, 0, 0, null);
        if (joined?.filename) outFile = { filename: joined.filename, subfolder: joined.subfolder || outFolder };
      }

      // Single-shot wrote its meta in finishPost(). The chunked path's output is the joined
      // file, so patch its meta here the same way.
      if (outFile && chunkCount !== 1) {
        await patchPostMeta(outFile, (v as any).meta, v.filename, label, postInfo).catch(() => {});
      }
      readout.done();
      await reload();
      ctx.showPopup(`${label} finished — the new file is at the top of the gallery.`, false);
    } catch (e: any) {
      readout.fail(e?.message || String(e));
      ctx.showPopup(`${label} failed: ${e?.message || e}`, true);
    } finally {
      // Clean up in both the success and failure paths: whatever chunks did get written, and
      // the source copy that only ever existed to feed VHS_LoadVideo.
      for (const f of chunkFiles) await deleteVideo(f.filename, f.subfolder).catch(() => {});
      if (copied) discardInputCopy(copied);
      readout.stop.style.display = "none";
      clearPostJob(); // this run is settled (ok or failed) — nothing to resume
      keepTabAlive(false);
      postRunning = false;
      runBtn.disabled = false;
      // Whether this popup/gallery is still open or was closed mid-run, the main panel's own
      // pill (ctx.reportGalleryJob) must stop showing "in progress" once the job settles.
      ctx.clearGalleryJob?.();
    }
  }

  // Patch a post-processed file's meta: keep the source's prompt/seed/pipeline for Reuse
  // (SPEC §5) but overwrite w/h/frames/fps with the real output (upscale changes size,
  // interpolation changes frame count/fps), drop the source's render time, record the source.
  async function patchPostMeta(outFile: { filename: string; subfolder: string }, sourceMeta: any, sourceName: string, label: string, postInfo: PostInfo = {}) {
    const base: any = { ...(sourceMeta || {}) };
    base.created = Date.now();
    base.postProcess = postLabel(label, postInfo);
    base.postSource = sourceName;
    delete base.elapsedSec;
    delete base.sourceW; delete base.sourceH; // recomputed below, only on a real size change
    if (postInfo.deblur && postInfo.deblur !== "none") base.deblur = postInfo.deblur;
    if (postInfo.upscale) base.upscale = postInfo.upscale;
    if (postInfo.interpolate) base.interpolate = postInfo.interpolate;
    if (postInfo.resize) base.resize = postInfo.resize;
    try {
      const oi = await getVideoInfo(outFile.filename, outFile.subfolder || "", "output");
      if (oi.width || oi.height) {
        if ((oi.width && oi.width !== sourceMeta?.w) || (oi.height && oi.height !== sourceMeta?.h)) {
          base.sourceW = sourceMeta?.w;
          base.sourceH = sourceMeta?.h;
        }
        if (oi.width) base.w = oi.width;
        if (oi.height) base.h = oi.height;
      }
      if (oi.frames) { base.frames = oi.frames; base.durationSeconds = oi.frames / (oi.fps || FPS); }
      if (oi.fps) base.fps = oi.fps;
    } catch { /* probe failed — leave whatever the source meta had */ }
    await saveMeta(outFile.filename, outFile.subfolder || "", base);
  }

  /** Pull the output file out of a queue result, then patch its meta. Returns the output. */
  async function finishPost(res: QueueResult, saveNode: string, sourceName: string, sourceMeta: any, label: string, outFolder: string, postInfo: PostInfo = {}) {
    const out = res.byNode?.[saveNode];
    const o = (out?.images || out?.gifs || [])[0];
    if (!o) return null;
    const outFile = { filename: o.filename, subfolder: o.subfolder || outFolder };
    await patchPostMeta(outFile, sourceMeta, sourceName, label, postInfo).catch(() => {});
    return outFile;
  }

  // Re-attach to a single-shot post-process that was in flight when the tab was reloaded /
  // iOS-discarded: /history says done → finish it (meta + cleanup + gallery refresh); still
  // running → wait it out. Called on every gallery open.
  async function resumePostJob() {
    if (postRunning) return;
    const job = loadPostJob();
    if (!job) return;
    if (Date.now() - job.savedAt > 45 * 60_000) { clearPostJob(); return; }
    postRunning = true;
    keepTabAlive(true);
    upscaleReadout.start(`Resuming ${job.label}…`);
    try {
      const res = await queuePrompt(null, {
        existingPromptId: job.promptId,
        side: true,
        onProgress: (v, m) => upscaleReadout.chunkStep(0, 1, v, m),
        onPoll: () => upscaleReadout.note(`${job.label} · still working (connection quiet)…`),
      });
      const outFile = await finishPost(res, job.saveNode, job.source, job.sourceMeta, job.label, job.outFolder, job.postInfo || {});
      upscaleReadout.done();
      if (job.copied) discardInputCopy(job.copied);
      await reload();
      ctx.showPopup(outFile
        ? `${job.label} finished while you were away — it's at the top of the gallery.`
        : `${job.label} finished but its output couldn't be located.`, !outFile);
    } catch (e: any) {
      upscaleReadout.fail(e?.message || String(e));
      if (job.copied) discardInputCopy(job.copied);
      ctx.showPopup(`Couldn't recover the previous ${job.label}: ${e?.message || e}`, true);
    } finally {
      clearPostJob();
      keepTabAlive(false);
      postRunning = false;
    }
  }

  // ── Upscale bar ───────────────────────────────────────────────────────────
  // "None" belongs in the method list — SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §15: with deblur
  // beside it, "no upscale" is a real choice, and it's what lets ⬆ Run do a deblur-only pass.
  const upscaleMethods = UPSCALE_MODES;
  let upscaleMethod: string = state.upscaleMode && state.upscaleMode !== "none" ? state.upscaleMode : "model";
  let upscaleModelVal = state.upscaleModel || "";
  let upscaleRtxScale = state.rtxScale ?? 2.0;
  let upscaleRtxQuality = state.rtxQuality || "ULTRA";
  let upscaleRtxSizeMode = state.rtxSizeMode || "scale";
  let upscaleRtxShort = state.rtxShort ?? 1080;
  let upscaleRtxLong = state.rtxLong ?? 1920;
  let upscaleRtxW = state.rtxW ?? 1920;
  let upscaleRtxH = state.rtxH ?? 1080;
  let upscaleRtxCropAnchor = state.rtxCropAnchor || "center";
  // FlashVSR VSR — same 8 fields as the H3 left panel's own Upscale accordion, seeded from
  // the same state.flashvsr* so the two surfaces start in sync.
  let upscaleFvsrModel = state.flashvsrModel || "FlashVSR-v1.1";
  let upscaleFvsrMode = state.flashvsrMode || "tiny";
  let upscaleFvsrScale = state.flashvsrScale ?? 2;
  let upscaleFvsrColorFix = state.flashvsrColorFix !== false;
  let upscaleFvsrTileSize = state.flashvsrTileSize ?? 384;
  let upscaleFvsrTileOverlap = state.flashvsrTileOverlap ?? 32;
  let upscaleFvsrSeed = state.flashvsrSeed ?? 42;
  let upscaleFvsrSeedMode: string = state.flashvsrSeedMode || "fixed";
  // Deblur sharpens at the clip's own resolution and is a separate job from upscaling: its own
  // button runs it alone, and the same select also feeds the Upscale button so one pass can
  // deblur then upscale without writing an intermediate file. Pressing one never triggers the
  // other's work.
  let deblurStrength = "none";

  const upscaleMethodWrap = el("div", { style: { minWidth: "140px" } });
  const upscaleModelWrap = el("div", { style: { minWidth: "180px" } });
  const upscaleRtxWrap = el("div", { class: "flex items-center gap-2" });
  const upscaleFvsrWrap = el("div", { class: "flex items-center gap-2 flex-wrap" });
  const deblurWrap = el("div", { style: { minWidth: "100px" } });
  const upscaleReadout = makeProgressReadout();
  const upscaleRunBtn = button("⬆ Run", () => {
    const v = findPost();
    if (!v) return;
    if (upscaleMethod === "flashvsr") {
      upscaleFvsrSeed = rollSeed(upscaleFvsrSeed, upscaleFvsrSeedMode);
      renderUpscaleFvsr();
    }
    const fvsrParams = {
      model: upscaleFvsrModel, mode: upscaleFvsrMode, scale: upscaleFvsrScale, colorFix: upscaleFvsrColorFix,
      tileSize: upscaleFvsrTileSize, tileOverlap: upscaleFvsrTileOverlap, seed: upscaleFvsrSeed,
    };
    const rtxTarget = computeRtxTarget(
      { rtxSizeMode: upscaleRtxSizeMode, rtxShort: upscaleRtxShort, rtxLong: upscaleRtxLong, rtxW: upscaleRtxW, rtxH: upscaleRtxH, rtxCropAnchor: upscaleRtxCropAnchor, rtxScale: upscaleRtxScale },
      (v as any).meta?.w || 1280, (v as any).meta?.h || 720
    );
    const upscale: PostInfo["upscale"] =
      upscaleMethod === "none" ? null
      : upscaleMethod === "rtx"
        ? (rtxTarget.resizeType === "scale by multiplier"
            ? { method: "rtx", scale: upscaleRtxScale, quality: upscaleRtxQuality }
            : { method: "rtx", width: rtxTarget.width, height: rtxTarget.height, quality: upscaleRtxQuality })
      : upscaleMethod === "flashvsr" ? { method: "flashvsr", ...fvsrParams }
      : { method: "model", model: upscaleModelVal };
    runPost(
      v,
      (f, stem, chunkOpts) => buildUpscaleGraph(f, chunkOpts.folder || (state.saveSubfolder || SUBFOLDER).replace(/\\/g, "/"), stem, {
        method: upscaleMethod as "model" | "rtx" | "flashvsr" | "none", upscaleModel: upscaleModelVal, rtxScale: upscaleRtxScale, rtxQuality: upscaleRtxQuality,
        rtxSizeMode: upscaleRtxSizeMode, rtxShort: upscaleRtxShort, rtxLong: upscaleRtxLong, rtxW: upscaleRtxW, rtxH: upscaleRtxH, rtxCropAnchor: upscaleRtxCropAnchor,
        srcW: (v as any).meta?.w, srcH: (v as any).meta?.h,
        flashvsr: fvsrParams, deblur: deblurStrength,
        skipFirstFrames: chunkOpts.skipFirstFrames, frameLoadCap: chunkOpts.frameLoadCap,
        saveSuffix: upscaleMethod === "none" && chunkOpts.saveSuffix === undefined ? "_deblur" : chunkOpts.saveSuffix,
      }, ctx.availability),
      upscaleReadout, upscaleRunBtn, "Upscale", upscaleMethod === "none" ? "_deblur" : "_upscaled",
      (durationSec) => upscaleChunkSeconds(upscaleMethod as "rtx" | "model" | "none", durationSec),
      { deblur: deblurStrength, upscale },
    );
  }, "primary") as HTMLButtonElement;
  /** Deblur with no upscale: method "none" makes the graph builder skip both upscalers. */
  const deblurRunBtn = button("✦ Deblur", () => {
    const v = findPost();
    if (v)
      runPost(
        v,
        (f, stem, chunkOpts) => buildUpscaleGraph(f, chunkOpts.folder || (state.saveSubfolder || SUBFOLDER).replace(/\\/g, "/"), stem, {
          method: "none", deblur: deblurStrength,
          skipFirstFrames: chunkOpts.skipFirstFrames, frameLoadCap: chunkOpts.frameLoadCap,
          saveSuffix: chunkOpts.saveSuffix === undefined ? "_deblur" : chunkOpts.saveSuffix,
        }, ctx.availability),
        upscaleReadout, deblurRunBtn, "Deblur", "_deblur",
        (durationSec) => upscaleChunkSeconds("none", durationSec), // deblur is RTX-based → 15s rule
        { deblur: deblurStrength, upscale: null },
      );
  }) as HTMLButtonElement;
  const upscaleBar = el("div", { class: "hidden items-center gap-2 shrink-0 rounded-lg flex-wrap", style: { display: "none", background: C.bg1, border: `1px solid ${BRAND}`, padding: "7px 10px" } });

  function renderUpscaleMethod() {
    clear(upscaleMethodWrap);
    const sel = select(upscaleMethods.map((m) => ({ value: m.key, label: m.label })), upscaleMethod, (v) => { upscaleMethod = v; renderUpscaleControls(); });
    (sel as HTMLElement).style.fontSize = "10.5px";
    upscaleMethodWrap.appendChild(sel);
  }
  function renderUpscaleModel(models: string[]) {
    clear(upscaleModelWrap);
    const opts = models.length ? models : [""];
    if (!upscaleModelVal && models.length) upscaleModelVal = models[0];
    const sel = select(opts.map((m) => ({ value: m, label: m || "— no models found —" })), upscaleModelVal, (v) => { upscaleModelVal = v; });
    (sel as HTMLElement).style.fontSize = "10.5px";
    upscaleModelWrap.appendChild(sel);
  }
  function renderUpscaleRtx() {
    clear(upscaleRtxWrap);
    const sizeModeSel = select(
      [{ value: "scale", label: "Scale" }, { value: "short", label: "Short side" }, { value: "long", label: "Long side" }, { value: "wh", label: "W×H" }],
      upscaleRtxSizeMode, (v) => { upscaleRtxSizeMode = v; renderUpscaleRtx(); }
    );
    (sizeModeSel as HTMLElement).style.fontSize = "10.5px";
    const qualitySel = select(["LOW", "MEDIUM", "HIGH", "ULTRA"], upscaleRtxQuality, (v) => { upscaleRtxQuality = v; });
    (qualitySel as HTMLElement).style.fontSize = "10.5px";
    upscaleRtxWrap.append(el("span", { text: "size", class: "text-[10.5px]", style: { color: C.muted } }), sizeModeSel);
    if (upscaleRtxSizeMode === "scale") {
      const scaleField = numberField(upscaleRtxScale, (v) => { upscaleRtxScale = Math.max(1, Math.min(4, v)); }, 1);
      (scaleField as HTMLElement).style.width = "50px";
      upscaleRtxWrap.append(scaleField);
    } else if (upscaleRtxSizeMode === "short" || upscaleRtxSizeMode === "long") {
      const isShort = upscaleRtxSizeMode === "short";
      const field = numberField(isShort ? upscaleRtxShort : upscaleRtxLong, (v) => { if (isShort) upscaleRtxShort = Math.max(8, Math.round(v)); else upscaleRtxLong = Math.max(8, Math.round(v)); }, 8);
      (field as HTMLElement).style.width = "60px";
      upscaleRtxWrap.append(field, el("span", { text: "px", class: "text-[10.5px]", style: { color: C.muted } }));
    } else if (upscaleRtxSizeMode === "wh") {
      const wField = numberField(upscaleRtxW, (v) => { upscaleRtxW = Math.max(8, Math.round(v)); }, 8);
      const hField = numberField(upscaleRtxH, (v) => { upscaleRtxH = Math.max(8, Math.round(v)); }, 8);
      (wField as HTMLElement).style.width = "60px"; (hField as HTMLElement).style.width = "60px";
      const anchorSel = select(
        [{ value: "center", label: "Center" }, { value: "left", label: "Left" }, { value: "right", label: "Right" }, { value: "top", label: "Top" }, { value: "bottom", label: "Bottom" }],
        upscaleRtxCropAnchor, (v) => { upscaleRtxCropAnchor = v; }
      );
      (anchorSel as HTMLElement).style.fontSize = "10.5px";
      upscaleRtxWrap.append(
        wField, el("span", { text: "×", class: "text-[10.5px]", style: { color: C.muted } }), hField,
        el("span", { text: "crop", class: "text-[10.5px]", style: { color: C.muted } }), anchorSel
      );
    }
    upscaleRtxWrap.append(el("span", { text: "quality", class: "text-[10.5px]", style: { color: C.muted } }), qualitySel);
  }
  function renderUpscaleFvsr() {
    clear(upscaleFvsrWrap);
    const modelSel = select(FLASHVSR_MODELS.map((m) => ({ value: m, label: m })), upscaleFvsrModel, (v) => { upscaleFvsrModel = v; });
    const modeSel = select(FLASHVSR_MODES.map((m) => ({ value: m, label: m })), upscaleFvsrMode, (v) => { upscaleFvsrMode = v; });
    const scaleField = numberField(upscaleFvsrScale, (v) => { upscaleFvsrScale = Math.min(4, Math.max(2, Math.round(v))); }, 1);
    const tileField = numberField(upscaleFvsrTileSize, (v) => { upscaleFvsrTileSize = Math.min(1024, Math.max(32, Math.round(v))); }, 32);
    const overlapField = numberField(upscaleFvsrTileOverlap, (v) => { upscaleFvsrTileOverlap = Math.min(512, Math.max(8, Math.round(v))); }, 8);
    const seedField = numberField(upscaleFvsrSeed, (v) => { upscaleFvsrSeed = v; }, 1);
    const seedModeSel = select([{ value: "randomize", label: "Random" }, { value: "fixed", label: "Fixed" }, { value: "increment", label: "+1" }, { value: "decrement", label: "-1" }],
      upscaleFvsrSeedMode, (v) => { upscaleFvsrSeedMode = v; });
    [modelSel, modeSel, seedModeSel].forEach((s) => ((s as HTMLElement).style.fontSize = "10.5px"));
    [scaleField, tileField, overlapField, seedField].forEach((f) => ((f as HTMLElement).style.width = "56px"));
    const colorFixLabel = el("label", { class: "flex items-center gap-1 text-[10.5px] cursor-pointer", style: { color: C.text } });
    const colorFixCb = el("input", { type: "checkbox" }) as HTMLInputElement;
    colorFixCb.checked = upscaleFvsrColorFix;
    colorFixCb.style.cursor = "pointer";
    colorFixCb.addEventListener("change", () => { upscaleFvsrColorFix = colorFixCb.checked; });
    colorFixLabel.append(colorFixCb, el("span", { text: "color fix" }));
    upscaleFvsrWrap.append(
      el("span", { text: "model", class: "text-[10.5px]", style: { color: C.muted } }), modelSel,
      el("span", { text: "mode", class: "text-[10.5px]", style: { color: C.muted } }), modeSel,
      el("span", { text: "scale", class: "text-[10.5px]", style: { color: C.muted } }), scaleField,
      el("span", { text: "tile", class: "text-[10.5px]", style: { color: C.muted } }), tileField,
      el("span", { text: "overlap", class: "text-[10.5px]", style: { color: C.muted } }), overlapField,
      el("span", { text: "seed", class: "text-[10.5px]", style: { color: C.muted } }), seedField, seedModeSel,
      colorFixLabel
    );
  }
  function renderDeblur() {
    clear(deblurWrap);
    const sel = select([{ value: "none", label: "off" }, { value: "LOW", label: "Low" }, { value: "MEDIUM", label: "Medium" }, { value: "HIGH", label: "High" }, { value: "ULTRA", label: "Ultra" }], deblurStrength, (v) => { deblurStrength = v; renderUpscaleControls(); });
    (sel as HTMLElement).style.fontSize = "10.5px";
    deblurWrap.append(el("span", { text: "deblur ", class: "text-[10.5px]", style: { color: C.muted } }), sel);
  }
  function refreshUpscaleAvailability() {
    const avail = ctx.availability;
    const deblurOn = deblurStrength !== "none";
    const deblurOk = !avail || !Object.keys(avail).length || !!avail.TJ_RTXDeblur;
    const isNone = upscaleMethod === "none";
    const nodeName = upscaleMethod === "rtx" ? "RTXVideoSuperResolution"
      : upscaleMethod === "flashvsr" ? "FlashVSRNodeAdv" : "ImageUpscaleWithModel";
    const upscalerOk = !avail || !Object.keys(avail).length || !!avail[nodeName];
    // With Upscale = None, Run needs deblur set rather than a model or the RTX node.
    const upMissing = isNone ? !(deblurOn && deblurOk) : !upscalerOk;
    upscaleRunBtn.disabled = !postPick || upMissing || postRunning;
    upscaleRunBtn.style.opacity = upscaleRunBtn.disabled ? "0.5" : "1";
    upscaleRunBtn.title = isNone ? (deblurOk ? "" : "Missing node: TJ_RTXDeblur") : upscalerOk ? "" : `Missing node: ${nodeName}`;

    const deblurMissing = !deblurOn || !deblurOk;
    deblurRunBtn.disabled = !postPick || deblurMissing || postRunning;
    deblurRunBtn.style.opacity = deblurRunBtn.disabled ? "0.5" : "1";
    deblurRunBtn.title = !deblurOk ? "Missing node: TJ_RTXDeblur" : !deblurOn ? "Pick a deblur strength first" : "";
  }
  function renderUpscaleControls() {
    renderUpscaleMethod();
    renderDeblur();
    upscaleRtxWrap.style.display = upscaleMethod === "rtx" ? "flex" : "none";
    upscaleFvsrWrap.style.display = upscaleMethod === "flashvsr" ? "flex" : "none";
    upscaleModelWrap.style.display = upscaleMethod === "model" ? "block" : "none";
    if (upscaleMethod === "rtx") renderUpscaleRtx();
    if (upscaleMethod === "flashvsr") renderUpscaleFvsr();
    refreshUpscaleAvailability();
  }
  function rebuildUpscaleModels() {
    getModels()
      .then((m) => renderUpscaleModel(m.upscale_models || []))
      .catch(() => renderUpscaleModel([]));
  }
  renderUpscaleControls();
  renderUpscaleModel(upscaleModelVal ? [upscaleModelVal] : []);
  upscaleBar.append(
    el("div", { text: "Upscale:", class: "text-[10.5px] font-bold", style: { color: C.text } }),
    deblurWrap, deblurRunBtn, upscaleMethodWrap, upscaleModelWrap, upscaleRtxWrap, upscaleFvsrWrap, upscaleReadout.wrap, upscaleRunBtn
  );

  // ── Interpolate bar ───────────────────────────────────────────────────────
  let interpTargetFps = 48;
  let interpScale = 1.0;
  let interpBatch = 8;
  let interpFp16 = true;

  const interpTargetField = numberField(interpTargetFps, (v) => { interpTargetFps = Math.max(FPS + 1, Math.round(v)); }, 1);
  (interpTargetField as HTMLElement).style.width = "60px";
  const interpScaleSel = select(["0.25", "0.5", "1.0", "2.0", "4.0"], String(interpScale), (v) => { interpScale = parseFloat(v); });
  (interpScaleSel as HTMLElement).style.fontSize = "10.5px";
  const interpBatchField = numberField(interpBatch, (v) => { interpBatch = Math.max(1, Math.min(32, Math.round(v))); }, 1);
  (interpBatchField as HTMLElement).style.width = "50px";
  const interpFp16Label = el("label", { class: "flex items-center gap-1.5 text-[10.5px] cursor-pointer", style: { color: C.text } });
  const interpFp16Cb = el("input", { type: "checkbox" }) as HTMLInputElement;
  interpFp16Cb.checked = interpFp16;
  interpFp16Cb.style.cursor = "pointer";
  interpFp16Cb.addEventListener("change", () => { interpFp16 = interpFp16Cb.checked; });
  interpFp16Label.append(interpFp16Cb, el("span", { text: "fp16" }));

  const interpReadout = makeProgressReadout();
  const interpRunBtn = button("🎞 Run", () => {
    const v = findPost();
    if (v)
      runPost(
        v,
        (f, stem, chunkOpts) => buildInterpolateGraph(f, chunkOpts.folder || (state.saveSubfolder || SUBFOLDER).replace(/\\/g, "/"), stem, {
          targetFps: interpTargetFps, scale: interpScale, batchSize: interpBatch, useFp16: interpFp16,
          skipFirstFrames: chunkOpts.skipFirstFrames, frameLoadCap: chunkOpts.frameLoadCap,
          saveSuffix: chunkOpts.saveSuffix,
        }, ctx.availability),
        interpReadout, interpRunBtn, "Interpolation", `_${interpTargetFps}fps`,
        undefined, // no chunkPlan → interpolate keeps the RAM byte-budget sizing
        { interpolate: { targetFps: interpTargetFps } },
      );
  }, "primary") as HTMLButtonElement;
  const interpBar = el("div", { class: "hidden items-center gap-2 shrink-0 rounded-lg flex-wrap", style: { display: "none", background: C.bg1, border: `1px solid ${BRAND}`, padding: "7px 10px" } });
  interpBar.append(
    el("div", { text: `Interpolate: ${FPS} →`, class: "text-[10.5px] font-bold", style: { color: C.text } }),
    interpTargetField,
    el("span", { text: "fps · scale", class: "text-[10.5px]", style: { color: C.muted } }), interpScaleSel,
    el("span", { text: "batch", class: "text-[10.5px]", style: { color: C.muted } }), interpBatchField,
    interpFp16Label, interpReadout.wrap, interpRunBtn
  );
  function refreshInterpAvailability() {
    const avail = ctx.availability;
    const missing = avail && Object.keys(avail).length && !avail.RIFEInterpolation;
    interpRunBtn.disabled = !postPick || !!missing || postRunning;
    interpRunBtn.style.opacity = interpRunBtn.disabled ? "0.5" : "1";
    interpRunBtn.title = missing ? "Missing node: RIFEInterpolation" : "";
  }

  // ── Resize bar ─────────────────────────────────────────────────────────────
  // Mainly for downscaling / adjusting a finished clip's frame size (user, 2026-09-12). All
  // five modes go through the one ImageScale-based buildResizeGraph — this bar's whole job is
  // computing the exact target width/height/crop from the picked clip's own resolution
  // (meta.w/meta.h, already saved on every clip) before handing off to runPost.
  type ResizeMode = "long" | "short" | "ratio" | "mp" | "wxh";
  let resizeMode: ResizeMode = "long";
  let resizeLongPx = 1280;
  let resizeShortPx = 720;
  let resizeMp = 1.0;
  let resizeW = 1280;
  let resizeH = 720;
  let resizeWxhMethod: "crop" | "stretch" = "crop";
  const LANDSCAPE_RATIOS = [
    { key: "16:9", w: 16, h: 9 }, { key: "4:3", w: 4, h: 3 }, { key: "3:2", w: 3, h: 2 }, { key: "1:1", w: 1, h: 1 },
  ];
  const PORTRAIT_RATIOS = [
    { key: "9:16", w: 9, h: 16 }, { key: "3:4", w: 3, h: 4 }, { key: "2:3", w: 2, h: 3 }, { key: "1:1", w: 1, h: 1 },
  ];
  let resizeRatio = "16:9";

  function evenize(n: number) { return Math.max(2, Math.round(n / 2) * 2); }

  // Long/Short: scale to a target px on whichever side the mode names, aspect preserved
  // exactly (crop:"disabled"). Ratio: crop (no scale) to the target aspect at the source's own
  // resolution — sized to touch one full source dimension, so ImageScale's cover-scale is
  // exactly 1.0 and no interpolation happens, just a centre crop. MegaPixel: uniform scale to
  // the target pixel-area, aspect preserved. WxH: exact target size, either "crop" (cover +
  // centre-crop, no distortion) or "stretch" (independent width/height, crop:"disabled").
  function computeResizeTarget(srcW: number, srcH: number): { width: number; height: number; crop: "disabled" | "center" } {
    const landscape = srcW >= srcH;
    if (resizeMode === "long") {
      const px = Math.max(2, Math.round(resizeLongPx));
      return landscape
        ? { width: evenize(px), height: evenize((px * srcH) / srcW), crop: "disabled" }
        : { width: evenize((px * srcW) / srcH), height: evenize(px), crop: "disabled" };
    }
    if (resizeMode === "short") {
      const px = Math.max(2, Math.round(resizeShortPx));
      return landscape
        ? { width: evenize((px * srcW) / srcH), height: evenize(px), crop: "disabled" }
        : { width: evenize(px), height: evenize((px * srcH) / srcW), crop: "disabled" };
    }
    if (resizeMode === "ratio") {
      const r = [...LANDSCAPE_RATIOS, ...PORTRAIT_RATIOS].find((x) => x.key === resizeRatio) || LANDSCAPE_RATIOS[0];
      let w = srcW, h = Math.round((srcW * r.h) / r.w);
      if (h > srcH) { h = srcH; w = Math.round((srcH * r.w) / r.h); }
      return { width: evenize(Math.min(w, srcW)), height: evenize(Math.min(h, srcH)), crop: "center" };
    }
    if (resizeMode === "mp") {
      const targetPx = Math.max(0.01, resizeMp) * 1e6;
      const scale = Math.sqrt(targetPx / Math.max(1, srcW * srcH));
      return { width: evenize(srcW * scale), height: evenize(srcH * scale), crop: "disabled" };
    }
    // wxh
    return {
      width: evenize(Math.max(2, Math.round(resizeW))), height: evenize(Math.max(2, Math.round(resizeH))),
      crop: resizeWxhMethod === "crop" ? "center" : "disabled",
    };
  }

  const resizeModeSel = select(
    [
      { value: "long", label: "Long side" }, { value: "short", label: "Short side" },
      { value: "ratio", label: "Ratio (centre crop)" }, { value: "mp", label: "Mega Pixel" },
      { value: "wxh", label: "W × H" },
    ],
    resizeMode, (v) => { resizeMode = v as ResizeMode; refreshResizeBar(); },
  );
  (resizeModeSel as HTMLElement).style.fontSize = "10.5px";
  const resizeLongField = numberField(resizeLongPx, (v) => { resizeLongPx = Math.max(2, Math.round(v)); }, 10);
  (resizeLongField as HTMLElement).style.width = "70px";
  const resizeShortField = numberField(resizeShortPx, (v) => { resizeShortPx = Math.max(2, Math.round(v)); }, 10);
  (resizeShortField as HTMLElement).style.width = "70px";
  const resizeMpField = numberField(resizeMp, (v) => { resizeMp = Math.max(0.01, v); }, 0.1);
  (resizeMpField as HTMLElement).style.width = "60px";
  const resizeWField = numberField(resizeW, (v) => { resizeW = Math.max(2, Math.round(v)); }, 10);
  (resizeWField as HTMLElement).style.width = "70px";
  const resizeHField = numberField(resizeH, (v) => { resizeH = Math.max(2, Math.round(v)); }, 10);
  (resizeHField as HTMLElement).style.width = "70px";
  const resizeWxhMethodSel = select(
    [{ value: "crop", label: "Crop (fill, no distortion)" }, { value: "stretch", label: "Stretch (exact size)" }],
    resizeWxhMethod, (v) => { resizeWxhMethod = v as "crop" | "stretch"; },
  );
  (resizeWxhMethodSel as HTMLElement).style.fontSize = "10.5px";
  const resizeRatioSel = select(LANDSCAPE_RATIOS.map((r) => ({ value: r.key, label: r.key })), resizeRatio, (v) => { resizeRatio = v; });
  (resizeRatioSel as HTMLElement).style.fontSize = "10.5px";

  const resizeFieldsWrap = el("div", { class: "flex items-center gap-2 flex-wrap" });
  const resizeReadout = makeProgressReadout();
  const resizeRunBtn = button("↔ Run", () => {
    const v = findPost();
    if (!v) return;
    const srcW = (v as any).meta?.w, srcH = (v as any).meta?.h;
    if (!srcW || !srcH) { ctx.showPopup("This clip has no saved width/height — can't compute a resize target.", true); return; }
    const target = computeResizeTarget(srcW, srcH);
    runPost(
      v,
      (f, stem, chunkOpts) => buildResizeGraph(f, chunkOpts.folder || (state.saveSubfolder || SUBFOLDER).replace(/\\/g, "/"), stem, {
        width: target.width, height: target.height, crop: target.crop,
        skipFirstFrames: chunkOpts.skipFirstFrames, frameLoadCap: chunkOpts.frameLoadCap,
        saveSuffix: chunkOpts.saveSuffix,
      }),
      resizeReadout, resizeRunBtn, "Resize", `_${target.width}x${target.height}`,
      undefined, // no chunkPlan → resize keeps the RAM byte-budget sizing
      { resize: { mode: resizeMode, w: target.width, h: target.height } },
    );
  }, "primary") as HTMLButtonElement;
  const resizeBar = el("div", { class: "hidden items-center gap-2 shrink-0 rounded-lg flex-wrap", style: { display: "none", background: C.bg1, border: `1px solid ${BRAND}`, padding: "7px 10px" } });
  resizeBar.append(
    el("div", { text: "Resize:", class: "text-[10.5px] font-bold", style: { color: C.text } }),
    resizeModeSel, resizeFieldsWrap, resizeReadout.wrap, resizeRunBtn,
  );

  // Repopulates the ratio dropdown to match the picked clip's own orientation ("가로는 가로
  // 비율만, 세로는 세로 비율만" — a landscape source only offers landscape ratios and vice
  // versa, so a pick can't accidentally crop away almost the whole frame) and rebuilds the
  // mode-specific field row. Called on mode change and whenever the picked clip changes.
  function refreshResizeBar() {
    clear(resizeFieldsWrap);
    if (resizeMode === "long") resizeFieldsWrap.append(resizeLongField, el("span", { text: "px", class: "text-[10.5px]", style: { color: C.muted } }));
    else if (resizeMode === "short") resizeFieldsWrap.append(resizeShortField, el("span", { text: "px", class: "text-[10.5px]", style: { color: C.muted } }));
    else if (resizeMode === "ratio") {
      const v = findPost();
      const srcW = (v as any)?.meta?.w, srcH = (v as any)?.meta?.h;
      const list = srcW && srcH && srcW < srcH ? PORTRAIT_RATIOS : LANDSCAPE_RATIOS;
      clear(resizeRatioSel as any);
      list.forEach((r) => (resizeRatioSel as HTMLSelectElement).appendChild(el("option", { value: r.key, text: r.key }) as HTMLOptionElement));
      if (!list.some((r) => r.key === resizeRatio)) resizeRatio = list[0].key;
      (resizeRatioSel as HTMLSelectElement).value = resizeRatio;
      resizeFieldsWrap.append(resizeRatioSel);
    } else if (resizeMode === "mp") {
      resizeFieldsWrap.append(resizeMpField, el("span", { text: "MP", class: "text-[10.5px]", style: { color: C.muted } }));
    } else {
      resizeFieldsWrap.append(
        resizeWField, el("span", { text: "×", class: "text-[10.5px]", style: { color: C.muted } }), resizeHField, resizeWxhMethodSel,
      );
    }
    refreshResizeAvailability();
  }
  function refreshResizeAvailability() {
    // ImageScale/ImageScaleToTotalPixels are ComfyUI core nodes — no pack dependency to gate on.
    resizeRunBtn.disabled = !postPick || postRunning;
    resizeRunBtn.style.opacity = resizeRunBtn.disabled ? "0.5" : "1";
  }
  refreshResizeBar();

  function refreshPostBar() {
    if (mode === "upscale") refreshUpscaleAvailability();
    else if (mode === "rife") refreshInterpAvailability();
    else if (mode === "resize") refreshResizeBar();
  }

  // overscrollBehavior:"contain" — once this grid hits its own top/bottom scroll limit, the
  // wheel/touch gesture must NOT chain through to whatever page is behind the (now shorter,
  // topbar-avoiding) overlay; without it a fast scroll at either end can leak into the H3 tool
  // page underneath instead of just stopping.
  const grid = el("div", { class: "flex-1 min-h-0 overflow-y-auto grid gap-2", style: { gridTemplateColumns: "repeat(auto-fill, minmax(252px, 1fr))", gridAutoRows: "min-content", alignContent: "start", paddingRight: "4px", overscrollBehavior: "contain" } });
  const hint = el("div", { class: "shrink-0 text-[10px] text-center", style: { color: C.muted } });
  hint.innerHTML = "double-click a clip to play it full screen · <b>space</b> play/pause · <b>← →</b> seek · <b>[ ]</b> previous / next · <b>Esc</b> close";

  mountGalleryLayout(grid, hdr, { colMin: 168, before: refreshBtn, like: refreshBtn });
  // Left: file-browser style folder tree (create / rename / delete sub-folders, move clips into them)
  const sb = createGallerySidebar({
    tools: [galleryTool],
    getSub: () => state.saveSubfolder || SUBFOLDER,
    onSelect: (_t: any, path: string) => { activeSub = path && path !== (state.saveSubfolder || SUBFOLDER) ? path : ""; refresh(); },
    onChanged: () => reload(),
    onToast: (m: string) => { countTag.textContent = m; },
  });
  function openTree() {
    activeSub = ""; sb.state.tool = galleryTool; sb.state.path = state.saveSubfolder || SUBFOLDER;
    sb.state.open.add(galleryTool.id + ":" + (state.saveSubfolder || SUBFOLDER)); sb.refresh();
  }
  const mainCol = el("div", { style: { flex: "1", minWidth: "0", minHeight: "0", display: "flex", flexDirection: "column", gap: "8px" } });
  mainCol.append(stitchBar, audioOverrideBar, upscaleBar, interpBar, resizeBar, grid, hint);
  const bodyRow = el("div", { style: { flex: "1", minHeight: "0", display: "flex", gap: "10px" } });
  bodyRow.append(sb.el, mainCol);
  ov.append(hdr, bodyRow);

  // ── fullscreen player ───────────────────────────────────────────────────
  const player = el("div", { class: "hidden fixed inset-0 z-[100000] flex-col", style: { display: "none", background: "rgba(0,0,0,0.97)" } });
  const pTop = el("div", { class: "shrink-0 flex items-center gap-2.5 text-white", style: { padding: "10px 14px" } });
  const pTitle = el("div", { class: "text-[13px] font-semibold flex-1 overflow-hidden text-ellipsis whitespace-nowrap" });
  const pPos = el("div", { class: "text-[11px]", style: { color: "#9a9a9a" } });
  const pClose = el("button", { type: "button", text: "Close", title: "Close (Esc)", style: { cursor: "pointer", background: "rgba(255,255,255,0.1)", color: "#fff", border: "none", borderRadius: "6px", padding: "5px 12px", fontSize: "14px" } });
  // Video Download (button + right-click menu on the clip; the app has no browser menu)
  const pDown = el("button", { type: "button", text: "⬇ Video Download", title: "Save this clip to your computer", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "0 12px", height: "30px", background: "rgba(255,255,255,0.1)", color: "#fff", border: "none", borderRadius: "6px" } });
  pDown.addEventListener("click", async () => {
    const v = shown()[playIndex]; if (!v) return;
    if (isBlurred(curSensKey!)) { pDown.textContent = "Reveal the clip first"; setTimeout(() => (pDown.textContent = "⬇ Video Download"), 2000); return; }
    if (!(await downloadVideo(clipViewUrl(v.filename, v.subfolder), v.filename))) { pDown.textContent = "Download failed"; setTimeout(() => (pDown.textContent = "⬇ Video Download"), 2000); }
  });
  pTop.append(pTitle, pPos, pDown, pClose);

  // Wrapped so the blur shade + reveal toggle sit over the video only, not the whole player
  // (title bar / footer stay clickable underneath).
  const pVideoWrap = el("div", { class: "relative flex-1 min-h-0 flex" });
  const pVideo = el("video", { controls: "", playsinline: "", class: "flex-1 min-h-0 w-full", style: { objectFit: "contain", background: "#000" } }) as HTMLVideoElement;
  // 눈가리기 sync — a blurred clip never gets a real `src` (not just a CSS blur a viewer
  // could strip), so opening it fullscreen or stepping [ / ] to it can't expose a frame;
  // the same 👁 toggle used on the grid tile is transplanted onto the player itself (1706a1d).
  const pShade = el("div", { text: "🔒 Hidden — click the 👁 to reveal", style: {
    position: "absolute", inset: "0", zIndex: "2", display: "none",
    background: "rgba(10,10,14,0.92)", flexDirection: "column", alignItems: "center",
    justifyContent: "center", gap: "10px", textAlign: "center", color: "#cfcfcf",
    fontSize: "13px", cursor: "pointer",
  } });
  const pEye = el("button", { type: "button", style: {
    position: "absolute", top: "10px", right: "10px", zIndex: "3",
    width: "34px", height: "34px", borderRadius: "8px", cursor: "pointer",
    background: "rgba(0,0,0,0.6)", color: "#fff", border: "none", fontSize: "16px",
  } });
  let curSensKey: string | null = null;
  function renderPlayerBlur() {
    if (!curSensKey) return;
    const marked = isSensitive(curSensKey);
    pShade.style.display = isBlurred(curSensKey) ? "flex" : "none";
    pEye.textContent = marked ? "◯" : "◍";
    pEye.title = marked ? "Reveal this clip" : "Hide this clip";
  }
  const revealAndPlay = () => {
    if (!curSensKey) return;
    setSensitive(curSensKey, false);
    loadPlayerVideo(shown()[playIndex]);
  };
  pShade.addEventListener("click", revealAndPlay);
  pEye.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!curSensKey) return;
    if (isSensitive(curSensKey)) revealAndPlay();
    else { setSensitive(curSensKey, true); loadPlayerVideo(shown()[playIndex]); }
  });
  pVideoWrap.append(pVideo, pShade, pEye);
  attachMediaContextMenu(pVideoWrap, () => { const v = shown()[playIndex]; return v && !isBlurred(curSensKey!) ? { url: clipViewUrl(v.filename, v.subfolder), name: v.filename } : null; }, "⬇ Video Download", "video", downloadVideo);
  const pFoot = el("div", { class: "shrink-0 text-[11px] text-center", style: { padding: "8px 14px 14px", color: "#7a7a7a" } });
  pFoot.innerHTML = "<b>space</b> play/pause · <b>← →</b> ±5s · <b>Shift+← →</b> ±1s · <b>[ ]</b> previous / next clip · <b>f</b> browser fullscreen · <b>Esc</b> close";
  player.append(pTop, pVideoWrap, pFoot);

  let playIndex = -1;
  function shown() {
    return videos.filter(matchesGalleryFilter);
  }

  // A blurred clip never gets a real `src` — no frame ever reaches the <video>, so
  // pausing/scrubbing/devtools can't recover it either. Revealing it (the shade or the 👁)
  // calls this again to actually load and play.
  function loadPlayerVideo(v: any) {
    if (!v) return;
    if (isBlurred(curSensKey!)) {
      try { pVideo.pause(); } catch {}
      pVideo.removeAttribute("src"); pVideo.load?.();
    } else {
      pVideo.src = clipViewUrl(v.filename, v.subfolder);
      pVideo.play?.().catch(() => {});
    }
    renderPlayerBlur();
  }

  function openPlayer(i: number) {
    const list = shown();
    if (!list.length) return;
    stopGridVideos();
    playIndex = Math.max(0, Math.min(i, list.length - 1));
    const v = list[playIndex];
    curSensKey = mediaKey(v.filename, v.subfolder || "");
    pTitle.textContent = v.filename;
    pTitle.title = v.filename;
    pPos.textContent = `${playIndex + 1} / ${list.length}`;
    player.classList.remove("hidden");
    player.style.display = "flex";
    loadPlayerVideo(v);
    setTimeout(() => pVideo.focus(), 30);
  }
  function closePlayer() {
    player.style.display = "none";
    player.classList.add("hidden");
    try { pVideo.pause(); } catch {}
    pVideo.removeAttribute("src");
    pVideo.load?.();
  }
  function step(delta: number) {
    const list = shown();
    if (!list.length) return;
    openPlayer((playIndex + delta + list.length) % list.length);
  }
  pClose.addEventListener("click", closePlayer);

  const onKey = (e: KeyboardEvent) => {
    if (player.style.display === "none") return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    const k = e.key;
    if (k === "Escape") { e.preventDefault(); e.stopPropagation(); closePlayer(); return; }
    if (k === " ") { e.preventDefault(); e.stopPropagation(); pVideo.paused ? pVideo.play() : pVideo.pause(); return; }
    if (k === "ArrowRight") { e.preventDefault(); e.stopPropagation(); pVideo.currentTime += e.shiftKey ? 1 : 5; return; }
    if (k === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); pVideo.currentTime -= e.shiftKey ? 1 : 5; return; }
    if (k === "]") { e.preventDefault(); e.stopPropagation(); step(1); return; }
    if (k === "[") { e.preventDefault(); e.stopPropagation(); step(-1); return; }
    if (k === "f" || k === "F") {
      e.preventDefault();
      e.stopPropagation();
      if (document.fullscreenElement) document.exitFullscreen?.();
      else player.requestFullscreen?.();
    }
  };
  document.addEventListener("keydown", onKey, true);

  // ── hover-preview (single shared <video> moved into the hovered card) ──
  const hoverVideo = el("video", { muted: "", playsinline: "", preload: "none", class: "absolute inset-0 w-full h-full pointer-events-none", style: { objectFit: "contain", background: "#000" } }) as HTMLVideoElement;

  hoverVideo.muted = true;
  function stopGridVideos() {
    try { hoverVideo.pause(); } catch {}
    hoverVideo.removeAttribute("src");
    hoverVideo.load();
    hoverVideo.style.filter = "";
    hoverVideo.parentElement?.removeChild(hoverVideo);
  }

  function renderGrid() {
    stopGridVideos();
    clear(grid);
    const list = shown();
    const filterLabel = GALLERY_FILTERS.find((f) => f.value === galleryFilter)?.label || "All";
    countTag.textContent = `${list.length} clip${list.length === 1 ? "" : "s"}${galleryFilter !== "all" ? ` (${filterLabel})` : ""}${videos.length < videoTotal ? ` · ${videos.length} / ${videoTotal} loaded` : ""} · ${state.saveSubfolder || SUBFOLDER}`;
    if (!list.length) {
      const more = videos.length < videoTotal;
      grid.appendChild(el("div", {
        text: galleryFilter !== "all"
          ? (more ? `No ${filterLabel} videos among the ${videos.length} loaded — Load more to look further.` : `No ${filterLabel} videos yet.`)
          : "No clips yet — generate something first.",
        class: "text-xs text-center", style: { color: C.muted, gridColumn: "1 / -1", padding: "30px 0" } }));
      if (more) grid.appendChild(loadMoreButton(loadMore, loadAll));
      return;
    }
    list.forEach((v, i) => {
      const pickIdx = mode === "stitch" ? stitchOrder.indexOf(vKey(v)) : -1;
      const postPicked = (mode === "upscale" || mode === "rife" || mode === "resize") && postPick === vKey(v);
      const picked = pickIdx !== -1 || postPicked;
      const isFull = !!(v as any).is_full;
      const card = el("div", {
        class: "relative flex flex-col rounded-lg cursor-pointer",
        style: { background: C.bg1, border: `${(v as any).meta?.hires && !picked && !isFull ? 2 : 1}px solid ${picked ? BRAND : isFull ? STITCH_COLOR : (v as any).meta?.hires ? HIRES_COLOR : C.border}`, opacity: mode === "stitch" && !picked && stitchOrder.length >= STITCH_MAX ? "0.4" : "1" },
      });

      const thumbWrap = el("div", { class: "relative w-full overflow-hidden" });
      const thumb = el("img", { loading: "lazy", src: thumbUrl(v.filename, v.subfolder), class: "w-full block", style: { aspectRatio: "1 / 1", objectFit: "contain", background: "#000", borderRadius: "7px 7px 0 0" } });
      thumbWrap.appendChild(thumb);

      const deleteBtn = el("button", {
        type: "button", text: "✕", title: "Delete this clip",
        class: "absolute top-1 right-1 z-[3]",
        style: { width: "18px", height: "18px", lineHeight: "16px", padding: "0", cursor: "pointer", fontSize: "11px", fontFamily: "inherit", background: "rgba(0,0,0,0.6)", color: "#fff", border: "none", borderRadius: "4px" },
      });
      deleteBtn.addEventListener("click", (e) => { e.stopPropagation(); askDelete(v); });
      thumbWrap.appendChild(deleteBtn);

      const infoBtn = el("button", {
        // 커스텀 JS 팝업(위치 계산/이벤트 순서/z-index 등)이 실기기에서 계속 안 뜬다는
        // 신고가 반복돼서, 브라우저가 직접 그려주는 네이티브 title 툴팁으로 바꾼다 —
        // 이건 위치·타이밍·스택 컨텍스트를 브라우저가 알아서 처리해서 우리 쪽 코드가
        // 틀릴 여지가 없다. title은 "\n"으로 실제 줄바꿈이 된다(모든 주요 브라우저 지원).
        type: "button", text: "i", title: metaInfoLines((v as any).meta).join("\n"),
        class: "absolute bottom-1 right-1 z-[3]",
        style: { width: "18px", height: "18px", lineHeight: "16px", padding: "0", cursor: "pointer", fontSize: "11px", fontStyle: "italic", fontWeight: "700", fontFamily: "Georgia, 'Times New Roman', serif", background: "rgba(0,0,0,0.6)", color: "#fff", border: "none", borderRadius: "50%" },
      });
      infoBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        // title 호버 툴팁은 터치에선 안 뜨고, "터치 기기인지" 자체를 기기가 속이는 경우도
        // 있다(아이패드의 데스크톱 사이트 요청 모드는 maxTouchPoints를 0으로 보고함) — 기기
        // 판별을 아예 하지 말고 클릭/탭이면 무조건 팝업 띄운다. 데스크톱은 호버 툴팁과
        // 겹치지만(클릭하면 둘 다 뜸) 안 뜨는 것보다 훨씬 낫다. 네이티브 alert()는
        // 프리뷰 브라우저에서 억제되므로 공용 alertDialog 사용 — §9.
        alertDialog(metaInfoLines((v as any).meta).join("\n"));
      });
      thumbWrap.appendChild(infoBtn);

      // SPEC_MINIMAX_H3_INLINE_POSTPROCESS_META.md §5/§7 — post-decode frame ops, bottom-left.
      // Set the same way whether the pass ran inline at generation time (buildClipGraph meta)
      // or afterward from this gallery (patchPostMeta). ⇪ = upscaled, ✧ = deblurred,
      // ⇄ = interpolated; any can show.
      {
        const m = (v as any).meta || {};
        const marks: [string, string][] = [];
        if (m.upscale) marks.push(m.upscale.method === "flashvsr"
          ? ["◮", `Upscaled — FlashVSR ${m.upscale.model} ×${m.upscale.scale} (${m.upscale.mode})`]
          : ["⇪", m.upscale.method === "rtx"
              ? (m.upscale.scale != null
                  ? `Upscaled — RTX VSR ×${m.upscale.scale} (${m.upscale.quality})`
                  : `Upscaled — RTX VSR ${m.upscale.width}×${m.upscale.height} (${m.upscale.quality})`)
              : `Upscaled — ${String(m.upscale.model || "model").split(/[\\/]/).pop()}`]);
        if (m.deblur && m.deblur !== "none") marks.push(["✧", `Deblurred — strength ${m.deblur}`]);
        if (m.interpolate) marks.push(["⇄", `Interpolated${m.interpolate.targetFps ? ` — ${Math.round(m.interpolate.targetFps)}fps` : ""}`]);
        if (m.resize) marks.push(["Ⓢ", `Resized — ${m.resize.w}×${m.resize.h} (${m.resize.mode})`]);
        // Mode badges — which generation mode produced this clip (SPEC_MINIMAX_H3_FACE_REFINE.md
        // web-mirror pass). Ⓛ = LTX Upscale, Ⓕ = Face Refine. Same bottom-left cluster/styling as
        // the post-process marks above so a card can show both (e.g. an LTX Upscale clip that was
        // later deblurred).
        if (m.mode === "ltxupscale") marks.push(["Ⓛ", "LTX 2.5 Upscale"]);
        if (m.mode === "facerefine") marks.push(["Ⓕ", "H3 Face Refine"]);
        // bottom-left cluster: the 👁 hide-toggle first, then the post-process marks.
        const bar = el("div", { class: "absolute z-[3] flex", style: { bottom: "4px", left: "4px", gap: "3px" } });
        const mk = mediaKey(v.filename, v.subfolder);
        const { eye, shade } = makeSensitiveControl(thumb, mk, () => {
          // if this tile's hover preview is playing right now, blur it on the same click —
          // otherwise the toggle only "takes" once the mouse leaves and the video is removed.
          if (hoverVideo.parentElement === thumbWrap) hoverVideo.style.filter = isBlurred(mk) ? "blur(14px)" : "";
        });
        addPrivacyFilter(card, mk);
        bar.appendChild(eye);
        marks.forEach(([glyph, tip]) => bar.appendChild(el("div", {
          text: glyph, title: tip,
          style: { width: "18px", height: "18px", lineHeight: "18px", textAlign: "center", fontSize: "11px", borderRadius: "4px", color: "#fff", background: "rgba(0,0,0,0.6)" },
        })));
        thumbWrap.appendChild(shade);
        thumbWrap.appendChild(bar);
      }

      // 다중 선택 체크박스(좌상단) — 어떤 모드든 그 자리를 순번/✓ 배지가 쓰므로 숨긴다.
      if (!mode) {
        const key = vKey(v);
        const checkWrap = el("label", {
          class: "absolute top-1 left-1 z-[3] flex items-center justify-center rounded",
          style: { width: "18px", height: "18px", background: "rgba(0,0,0,0.6)", cursor: "pointer" },
        });
        const checkbox = el("input", { type: "checkbox" }) as HTMLInputElement;
        checkbox.checked = selectedKeys.has(key);
        checkbox.style.cursor = "pointer";
        checkbox.addEventListener("click", (e) => e.stopPropagation());
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) selectedKeys.add(key);
          else selectedKeys.delete(key);
          refreshDeleteSelBtn();
        });
        checkWrap.appendChild(checkbox);
        thumbWrap.appendChild(checkWrap);
      }

      // 호버 미리재생은 터치에서 의미가 없고(호버 상태가 없음), 터치의 합성 mouseenter가
      // 불필요한 비디오 로드를 시작시켜 다른 탭 상호작용을 지연시킬 수 있으니 진짜 터치
      // 기기(ontouchstart/maxTouchPoints로 판별 — hover 미디어쿼리보다 신뢰도 높음)에서는
      // 아예 안 건다.
      if (!IS_TOUCH_DEVICE) {
        thumbWrap.addEventListener("mouseenter", () => {
          stopGridVideos();
          hoverVideo.src = clipViewUrl(v.filename, v.subfolder);
          // a hidden clip's hover preview must stay blurred too (the scrim only darkens it).
          hoverVideo.style.filter = isBlurred(mediaKey(v.filename, v.subfolder)) ? "blur(14px)" : "";
          thumbWrap.appendChild(hoverVideo);
          hoverVideo.currentTime = 0;
          hoverVideo.play?.().catch(() => {});
        });
        thumbWrap.addEventListener("mouseleave", stopGridVideos);
      }

      if (pickCallback) {
        card.addEventListener("click", async () => {
          const k = mediaKey(v.filename, v.subfolder);
          if (isBlurred(k)) return; // reveal via the 👁 on the tile first — never hand a hidden clip to the caller
          const cb = pickCallback;
          try {
            const name = await copyOutputToInput(v.filename, v.subfolder || "", "output");
            pickCallback = null;
            hide();
            cb?.(name, v);
          } catch (e: any) { ctx.showPopup(e?.message || String(e), true); }
        });
      } else if (mode === "stitch") {
        card.addEventListener("click", () => {
          if (postRunning) return;
          const key = vKey(v);
          const idx = stitchOrder.indexOf(key);
          if (idx !== -1) stitchOrder.splice(idx, 1);
          else if (stitchOrder.length < STITCH_MAX) stitchOrder.push(key);
          else { ctx.showPopup(`${STITCH_MAX} / ${STITCH_MAX} · longer edits need a real video editor`, true); return; }
          renderGrid();
        });
        if (picked) {
          card.appendChild(el("div", { text: String(pickIdx + 1), class: "absolute top-1 left-1 z-[2] rounded-full flex items-center justify-center font-bold text-[11px]", style: { width: "20px", height: "20px", background: BRAND, color: "#fff" } }));
        }
      } else if (mode === "upscale" || mode === "rife" || mode === "resize") {
        card.addEventListener("click", () => {
          if (postRunning) return;
          const key = vKey(v);
          postPick = postPick === key ? null : key;
          if (mode === "resize") refreshResizeBar();
          renderGrid();
        });
        if (postPicked) {
          card.appendChild(el("div", { text: "✓", class: "absolute top-1 left-1 z-[2] rounded-full flex items-center justify-center font-bold text-[11px]", style: { width: "20px", height: "20px", background: BRAND, color: "#fff" } }));
        }
      } else {
        card.addEventListener("dblclick", () => openPlayer(i));
      }

      const durationSec = (v as any).meta?.durationSeconds ?? ((v as any).meta?.frames ? framesToSeconds((v as any).meta.frames) : null);
      const durationText = durationSec != null ? `${durationSec.toFixed(2)}s · ` : "";
      const meta = el("div", { class: "flex flex-col gap-0.5", style: { padding: "5px 7px" } });
      // Resolution / megapixels / aspect ratio, above the filename, in white — the file's own
      // dimensions at a glance without opening the ⓘ info. Mirrors node `8bd31ed`.
      const mw = (v as any).meta?.w, mh = (v as any).meta?.h;
      if (mw && mh) {
        const mp = ((mw * mh) / 1_000_000).toFixed(1);
        const ratio = aspectRatioLabel(mw, mh, (v as any).meta?.aspect);
        meta.appendChild(el("div", { text: `[${mw}x${mh}px / ${mp}MP${ratio ? `    ${ratio}` : ""}]`, style: { fontSize: "9px", color: "#fff", fontWeight: "600" } }));
      }
      meta.append(
        el("div", { text: v.filename, title: v.filename, class: "text-[10px] overflow-hidden text-ellipsis whitespace-nowrap", style: { color: C.text } }),
        el("div", { text: `${durationText}${fmtSize((v as any).size)} · ${fmtWhen((v as any).mtime)}`, class: "text-[9px]", style: { color: C.muted } })
      );
      if (isFull) meta.appendChild(el("div", { text: "★ stitched", class: "text-[9px] font-bold", style: { color: STITCH_COLOR } }));

      const promptTextVal = String((v as any).prompt || (v as any).meta?.prompt || "").trim();
      if (promptTextVal) {
        const p = el("div", { text: promptTextVal, class: "text-[9px] leading-snug mt-0.5 cursor-text", style: { color: C.muted, display: "-webkit-box", WebkitLineClamp: "3", WebkitBoxOrient: "vertical", overflow: "hidden" } });
        p.title = promptTextVal;
        meta.appendChild(p);

        // 2x2 grid, not one row of 3 — Reuse Setting/Extend Clip on top, Prompt View/Prompt
        // Copy below. Prompt View opens the full-prompt popup. Mirrors node `8bd31ed`.
        const bar = el("div", { class: "grid gap-1 mt-1", style: { gridTemplateColumns: "1fr 1fr" } });
        const mini = (txt: string, tip: string, fn: () => void) => {
          const b = el("button", { text: txt, style: { fontSize: "9px", padding: "3px 0", cursor: "pointer", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "4px" } });
          b.title = tip;
          b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
          return b;
        };
        bar.append(
          mini("↩ Reuse Setting", "Restore the prompt and every generation setting used for this clip (resolution, steps, LoRAs, seed, ...)", () => doReuse(v, promptTextVal)),
          mini("⏭ Extend Clip", "Add a continuation from this clip's last frame — the result is one longer, stitched video", () => openExtendPopup(v, promptTextVal)),
          mini("📄 Prompt View", "View the full prompt, clip and info in one popup", () => openPromptViewPopup(v, promptTextVal)),
          mini("⧉ Prompt Copy", "Copy the prompt to the clipboard", () => doCopyPrompt(promptTextVal)),
        );
        meta.appendChild(bar);
      }
      card.draggable = true;
      card.addEventListener("dragstart", (e) => {
        const key = vKey(v);
        const files = selectedKeys.has(key) ? videos.filter((x) => selectedKeys.has(vKey(x))) : [v];
        e.dataTransfer?.setData(DRAG_TYPE, JSON.stringify(files.map((i: any) => ({ filename: i.filename, subfolder: i.subfolder || "" }))));
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      });
      card.append(thumbWrap, meta);
      grid.appendChild(card);
    });
    if (videos.length < videoTotal) grid.appendChild(loadMoreButton(loadMore, loadAll));
    if (mode === "stitch") refreshStitchBar();
    else if (mode === "upscale" || mode === "rife" || mode === "resize") refreshPostBar();
  }

  const fetchVideoPage = (offset: number, limit: number) => listVideos(activeSub || state.saveSubfolder || SUBFOLDER, { offset, limit });

  // A refresh (or a delete) re-fetches at least as many clips as were showing, so the
  // grid does not snap back to the first page.
  // After a delete or move: refresh() keeps the number of items; this also keeps the scroll position.
  async function reload() {
    const restore = scrollKeeper(grid);
    await refresh();
    restore();
  }

  async function refresh() {
    countTag.textContent = "loading…";
    try {
      const d = await fetchFirst<GalleryVideo>(fetchVideoPage, "videos", Math.max(galleryPageSize(state), videos.length));
      videos = d.rows; videoTotal = d.total;
    } catch { videos = []; videoTotal = 0; }
    renderGrid();
  }

  async function loadAll() {
    const d = await fetchFirst<GalleryVideo>(fetchVideoPage, "videos", videoTotal);
    videos = mergeUnique(videos, d.rows); videoTotal = d.rows.length ? d.total : videos.length;
    keepScroll(grid, renderGrid);
  }

  async function loadMore() {
    const d = await fetchVideoPage(videos.length, galleryPageSize(state));
    videos = mergeUnique(videos, d.videos || []);
    videoTotal = (d.videos || []).length ? Number(d.total) || videos.length : videos.length;
    keepScroll(grid, renderGrid);
  }

  // Shared by the card's own mini-buttons and Prompt View popup's footer buttons below.
  // Mirrors node `8bd31ed`.
  function doReuse(v: GalleryVideo, promptText: string) {
    const ok = ctx.reusePrompt?.((v as any).meta || { prompt: promptText }) ?? false;
    ctx.showPopup(ok ? "Prompt and settings loaded into the editor." : "No prompt stored for this clip.", !ok);
    if (ok) hide();
  }
  function doCopyPrompt(promptText: string) {
    navigator.clipboard?.writeText(promptText).then(() => ctx.showPopup("Prompt copied.", false)).catch(() => ctx.showPopup("Copy failed.", true));
  }

  // ── Prompt View — full prompt + clip + info in one popup, with its own Reuse Setting /
  // Extend Clip / Prompt Copy buttons. Video preview left (masked the same way the card
  // thumbnail is, with its own reveal toggle — a blurred clip never gets a real `src`, same
  // rule the fullscreen player follows) + the same info read-out the ⓘ tooltip shows, full
  // prompt on the right, action row spanning both underneath. Mirrors node `8bd31ed`.
  function openPromptViewPopup(v: GalleryVideo, promptText: string) {
    const sensKey = mediaKey(v.filename, v.subfolder || "");

    const videoWrap = el("div", { style: { position: "relative", width: "100%", aspectRatio: "16 / 9", background: "#000", borderRadius: "6px", overflow: "hidden", border: `1px solid ${C.border}`, flexShrink: "0" } });
    const vid = el("video", { controls: true, muted: true, preload: "metadata", style: { width: "100%", height: "100%", objectFit: "contain", background: "#000", display: "block" } }) as HTMLVideoElement;
    videoWrap.appendChild(vid);
    const { eye, shade } = makeSensitiveControl(vid, sensKey, () => {
      if (isBlurred(sensKey)) { try { vid.pause(); } catch {} vid.removeAttribute("src"); vid.load(); }
      else if (!vid.getAttribute("src")) { vid.src = clipViewUrl(v.filename, v.subfolder); vid.load(); }
    });
    if (!isBlurred(sensKey)) vid.src = clipViewUrl(v.filename, v.subfolder);
    eye.style.cssText += "position:absolute;bottom:6px;right:6px;z-index:3;width:26px;height:26px;font-size:14px;background:rgba(0,0,0,0.7);border-radius:6px;";
    videoWrap.append(shade, eye);

    const infoBox = el("div", { style: { fontSize: "10px", color: C.text, lineHeight: "1.6", whiteSpace: "pre-wrap", wordBreak: "break-all", background: C.bg2, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px 8px" } });
    const lines = metaInfoLines((v as any).meta);
    infoBox.textContent = lines.length ? lines.join("\n") : "No settings saved for this clip.";

    const leftCol = el("div", { class: "flex flex-col gap-2", style: { flex: "1", minWidth: "0" } }, [videoWrap, infoBox]);

    const promptBox = el("div", { style: { flex: "1", minWidth: "0", background: C.bg2, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "10px", fontSize: "12px", color: C.text, lineHeight: "1.5", whiteSpace: "pre-wrap", overflowY: "auto", maxHeight: "360px" } });
    promptBox.textContent = promptText || "(no prompt saved)";

    const topRow = el("div", { class: "flex gap-2.5", style: {} }, [leftCol, promptBox]);

    const footBtn = (txt: string, tip: string, fn: () => void, primary?: boolean) => {
      const b = el("button", { type: "button", text: txt, style: { flex: "1", cursor: "pointer", fontFamily: "inherit", fontSize: "12px", fontWeight: primary ? "700" : "400", padding: "8px 0", borderRadius: "6px", border: `1px solid ${primary ? "transparent" : C.border}`, background: primary ? BRAND : C.bg2, color: primary ? "#fff" : C.text } }) as HTMLButtonElement;
      b.title = tip;
      b.addEventListener("click", fn);
      return b;
    };
    const footRow = el("div", { class: "flex gap-2" }, [
      footBtn("↩ Reuse Setting", "Restore this clip's prompt AND its render settings into the panel", () => { closePop(); doReuse(v, promptText); }, true),
      footBtn("⏭ Extend Clip", "Add a continuation from this clip's last frame", () => { closePop(); openExtendPopup(v, promptText); }),
      footBtn("⧉ Prompt Copy", "Copy the prompt to the clipboard", () => doCopyPrompt(promptText)),
    ]);

    const closeBtn = el("button", { type: "button", text: "Close", style: { position: "absolute", top: "8px", right: "8px", padding: "5px 12px", border: "none", borderRadius: "6px", background: "rgba(255,255,255,0.08)", color: C.text, cursor: "pointer", fontSize: "13px" } });

    const box = el("div", { class: "flex flex-col gap-3", style: { position: "relative", background: "#141414", border: `1px solid ${C.border}`, borderRadius: "10px", width: "760px", maxWidth: "94%", padding: "16px", boxShadow: "0 16px 50px rgba(0,0,0,0.65)" } }, [
      el("div", { text: "Prompt", style: { color: "#fff", fontSize: "13px", fontWeight: "700" } }),
      topRow, footRow, closeBtn,
    ]);
    const pop = el("div", { class: "flex items-center justify-center", style: { position: "fixed", inset: "0", zIndex: "100060", background: "rgba(0,0,0,0.72)" } }, [box]);
    const closePop = () => { try { vid.pause(); } catch {} pop.remove(); };
    closeBtn.addEventListener("click", closePop);
    pop.addEventListener("mousedown", (e) => { if (e.target === pop) closePop(); });
    document.body.appendChild(pop);
  }

  // ── Extend — one continuation clip from this clip's last frame, auto-stitched (§3) ──
  async function extendBrief(seedFrame: string, rough: string): Promise<string> {
    let sys = "";
    try { sys = (await getSystemPrompt("minimax")).instruction || ""; } catch {}
    let vision = "";
    if (state.nativeVisionClip) {
      try {
        vision = (await analyzeImagesNative(state.nativeVisionClip, [seedFrame],
          "Describe this frame factually and concisely. It is the final frame of a video clip "
          + "and the starting point for what happens next.")).trim();
      } catch {}
    }
    const user = (vision ? `The clip so far ends on this frame:\n${vision}\n\n` : "")
      + `Continue the same shot. What happens next: ${rough}`;
    return (await writeBriefNative(state.nativeBriefClip, sys, user)).trim();
  }

  function openExtendPopup(clip: GalleryVideo, sourcePrompt: string) {
    if (!state.nativeBriefClip) { ctx.showPopup("Set a brief CLIP in ⚙ Settings → Models first.", true); return; }
    let seedFrame: string | null = null;
    let mode: "review" | "auto" = "review";
    let reviewed = false;
    let busy = false;

    const thumb = el("img", { style: { width: "100%", height: "150px", objectFit: "contain", background: "#000", borderRadius: "6px", border: `1px solid ${C.border}` } }) as HTMLImageElement;
    const ta = el("textarea", { placeholder: "What happens next — a rough line is enough.", style: { width: "100%", minHeight: "70px", resize: "vertical", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "8px", fontSize: "12px", fontFamily: "inherit", outline: "none" } }) as HTMLTextAreaElement;
    const modeRow = el("div", { style: { display: "flex", gap: "6px" } });
    const modeBtns: Record<string, HTMLButtonElement> = {};
    ([["review", "LLM: Review"], ["auto", "LLM: Auto"]] as const).forEach(([k, lbl]) => {
      const b = el("button", { type: "button", text: lbl, style: { flex: "1", cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 0", borderRadius: "5px", border: `1px solid ${C.border}`, background: C.bg2, color: C.text } }) as HTMLButtonElement;
      b.addEventListener("click", () => { mode = k; reviewed = false; paintModes(); });
      modeBtns[k] = b;
      modeRow.appendChild(b);
    });
    function paintModes() {
      for (const k in modeBtns) {
        const on = k === mode;
        modeBtns[k].style.background = on ? BRAND : C.bg2;
        modeBtns[k].style.color = on ? "#fff" : C.text;
        modeBtns[k].style.fontWeight = on ? "700" : "400";
      }
      goBtn.textContent = mode === "review" && !reviewed ? "Enhance →" : "Extend";
    }

    const cancelBtn = el("button", { type: "button", text: "Cancel", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "6px 12px", borderRadius: "6px", border: `1px solid ${C.border}`, background: C.bg2, color: C.text } });
    const goBtn = el("button", { type: "button", text: "Enhance →", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "12px", fontWeight: "700", padding: "6px 16px", borderRadius: "6px", border: "1px solid transparent", background: BRAND, color: "#fff" } });

    const box = el("div", { style: { background: "#141414", border: `1px solid ${C.border}`, borderRadius: "10px", width: "420px", maxWidth: "92%", padding: "16px", display: "flex", flexDirection: "column", gap: "9px", boxShadow: "0 16px 50px rgba(0,0,0,0.65)" } }, [
      el("div", { text: "Extend clip", style: { color: "#fff", fontSize: "13px", fontWeight: "700" } }),
      thumb, ta,
      el("div", { text: "LLM analyses the frame above + your line. Review shows the result first; Auto renders straight away.", style: { fontSize: "9.5px", color: C.muted, lineHeight: "1.5" } }),
      modeRow,
      el("div", { style: { display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "2px" } }, [cancelBtn, goBtn]),
    ]);
    const pop = el("div", { style: { position: "fixed", inset: "0", zIndex: "100060", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.72)" } }, [box]);
    const closePop = () => pop.remove();
    cancelBtn.addEventListener("click", closePop);
    pop.addEventListener("mousedown", (e) => { if (e.target === pop) closePop(); });
    document.body.appendChild(pop);
    paintModes();

    (async () => {
      try {
        seedFrame = await getClipLastFrame(clip.filename, clip.subfolder || "");
        thumb.src = viewUrl(seedFrame) + `&t=${Date.now()}`;
      } catch (e: any) {
        ctx.showPopup(`Could not read the last frame: ${e?.message || e}`, true);
        closePop();
      }
    })();

    goBtn.addEventListener("click", async () => {
      if (busy || !seedFrame) return;
      const rough = ta.value.trim();
      if (!rough) { ctx.showPopup("Write what happens next.", true); return; }
      if (mode === "review" && !reviewed) {
        busy = true; goBtn.disabled = true; goBtn.textContent = "Enhancing…";
        try {
          ta.value = await extendBrief(seedFrame, rough);
          reviewed = true;
        } catch (e: any) { ctx.showPopup(`Enhance failed: ${e?.message || e}`, true); }
        busy = false; goBtn.disabled = false; paintModes();
        return;
      }
      busy = true; goBtn.disabled = true; goBtn.textContent = "Working…";
      let finalText = rough;
      try {
        if (mode === "auto") finalText = await extendBrief(seedFrame, rough);
        else finalText = ta.value.trim() || rough;
      } catch (e: any) {
        ctx.showPopup(`Enhance failed: ${e?.message || e}`, true);
        busy = false; goBtn.disabled = false; paintModes();
        return;
      }
      closePop();
      hide();
      ctx.runExtend?.({ sourceClip: clip, seedFrame, prompt: finalText, sourcePrompt });
    });
  }

  function hide() {
    closePlayer();
    stopGridVideos();
    pickCallback = null;
    ov.style.display = "none";
    clear(grid);
    // render:false — the grid was just emptied above to stop the hover videos, and
    // re-rendering would put them back. Skipped entirely while postRunning, so a queued
    // Upscale/Interpolate job's bar survives a close/reopen.
    if (!postRunning) setMode(null, false);
    deleteConfirmOv.style.display = "none";
    pendingDelete = null;
  }

  return {
    el: ov,
    playerEl: player,
    show() {
      fitBelowTopbar();
      ov.style.display = "flex";
      openTree();
      refresh();
      resumePostJob();
    },
    // Open the gallery in "pick" mode — a click copies that clip to input/ and calls back
    // with the new filename, instead of opening the fullscreen player. Any tool wanting a
    // "choose a rendered clip" surface should use this rather than building its own grid.
    showPicker(onPick) {
      fitBelowTopbar();
      pickCallback = onPick;
      mode = null; stitchOrder = []; postPick = null;
      ov.style.display = "flex";
      openTree();
      refresh();
    },
    hide,
    isOpen: () => ov.style.display !== "none",
    isPlaying: () => player.style.display !== "none",
    destroy() {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("keydown", onDeleteConfirmKey, true);
    },
  };
}
