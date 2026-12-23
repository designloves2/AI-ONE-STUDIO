// imageGalleryOverlay.ts — dedicated H3 still-image gallery (원본: web/minimax/ui_gallery_minimax_images.js)
//
// A separate module from galleryOverlay.ts (the video/clip gallery), mirroring that file's
// shape (header/filter/grid/post-process-bar, and the full-screen lightbox's pan/zoom/nav
// pattern) but trimmed for stills — per node's own explicit design note, the video gallery
// itself is never touched or modified to "also handle images"; this is its own file for
// Image Generator's own PNG outputs (T2I / Reference to Image / Character Sheet), read from
// its own backend route (/minimax_h3_one/images, separate from /videos).
//
// Kept from the video gallery: filter dropdown, refresh/open-folder/close, delete with
// confirm, multi-select + bulk delete, a single-pick post-process bar (Deblur + RTX VSR
// only — Interpolate/Resize/Stitch are video-only concepts and dropped entirely).
import { downloadImage, attachImageContextMenu } from "../../shared/imageDownload";
import type { MinimaxState } from "./core";
import { SUBFOLDER } from "./core";
import { button, el, clear } from "../../shared/ui";
import { createCacheButton, applyThumb } from "../../shared/thumbCache";
import { wireGalleryTools } from "../../shared/galleryTools";
import { C, BRAND } from "../../identity";
import { listImages, revealOutputFolder, deleteImage, copyOutputToInput, discardInputCopy, saveMeta, type GalleryImage } from "./api";
import { galleryPageSize, fetchFirst, mergeUnique, loadMoreButton } from "../../shared/galleryMore";
import { queuePrompt } from "./comfyClient";
import { buildImageUpscaleGraph } from "./graphBuilder";
import { makeSensitiveControl, mediaKey, isBlurred, attachSensitiveToggle, wireRevealButton } from "../../shared/sensitiveMedia";
import { openGrainDialog } from "../../shared/filmGrain";
import { mountGalleryLayout, keepScroll, scrollKeeper } from "../../shared/galleryLayout";
import { createGallerySidebar, DRAG_TYPE } from "../../shared/gallerySidebar";
import { fullWindowGallery } from "../../shared/galleryFull";
import { attachPanZoom } from "../../shared/panZoom";

// Named aspect ratios a real render is actually likely to land on — same table the video
// gallery's own card badge uses.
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
  for (const [lbl, val] of NAMED_RATIOS) {
    const err = Math.abs(r - val) / val;
    if (err < bestErr) { bestErr = err; best = lbl; }
  }
  if (best && bestErr <= 0.08) return best;
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const g = gcd(w, h) || 1;
  return `${w / g}:${h / g}`;
}

function imageURL(v: GalleryImage) {
  return `/view?filename=${encodeURIComponent(v.filename)}`
    + `&subfolder=${encodeURIComponent(v.subfolder || "")}&type=output&t=${v.mtime || ""}`;
}
// Read-only look at everything Reuse Setting would restore.
function buildInfoLines(v: GalleryImage) {
  const m = v.meta || {};
  const lines: string[] = [];
  if (m.subMode) lines.push(`mode: ${m.subMode}`);
  if (m.imgAspect) lines.push(`aspect: ${m.imgAspect}`);
  if (m.imgFinalMp != null) lines.push(`final MP: ${m.imgFinalMp}`);
  if (m.seed != null) lines.push(`seed: ${m.seed}`);
  const loraOn = (m.imgLoras || []).filter((l: any) => l && l.enabled !== false && l.name && l.name !== "none");
  if (loraOn.length) lines.push(`LoRA: ${loraOn.map((l: any) => `${String(l.name).split(/[\\/]/).pop()} (${l.strength ?? 1.0})`).join(", ")}`);
  if (m.refImages?.length) lines.push(`reference images: ${m.refImages.length}`);
  return lines;
}
function fmtSize(bytes?: number) {
  if (!bytes) return "";
  const mb = bytes / 1048576;
  return mb >= 1 ? `${mb.toFixed(1)}MB` : `${Math.round(bytes / 1024)}KB`;
}
function fmtWhen(mtime?: number) {
  try { return new Date((mtime || 0) * 1000).toLocaleString(); } catch { return ""; }
}

// Image Generator writes to its own path (⚙ Settings → Output → "Image Generator Save
// Folder"), separate from the video path — falls back to the shared video path, then the
// hardcoded default.
function imgFolder(state: MinimaxState) { return state.imgSaveSubfolder || state.saveSubfolder || SUBFOLDER; }

export interface ImageGalleryCtx {
  showPopup: (msg: string, isError?: boolean) => void;
  reuseImageSettings?: (meta: any) => boolean;
  availability?: Record<string, boolean>;
}

export interface ImageGalleryHandle {
  el: HTMLElement;
  show(): void;
  hide(): void;
  showPicker(onPick: (filename: string, item: GalleryImage) => void): void;
  refresh(): Promise<void>;
  isOpen(): boolean;
}

export function createImageGalleryOverlay(state: MinimaxState, ctx: ImageGalleryCtx): ImageGalleryHandle {
  const ov = el("div", { style: {
    position: "absolute", inset: "0", zIndex: "9998",
    background: "rgba(11,11,11,0.985)", borderRadius: "inherit",
    display: "none", flexDirection: "column", padding: "12px", gap: "8px", boxSizing: "border-box",
  } });

  fullWindowGallery(ov, "9998");
  let images: GalleryImage[] = [];
  let imageTotal = 0;      // what the folder holds; `images` is only the part loaded so far
  let galleryFilter = "all";
  const GALLERY_FILTERS = [
    { value: "all", label: "All" },
    { value: "original", label: "Original" },
    { value: "deblur", label: "RTX Deblur" },
    { value: "rtxvsr", label: "RTX VSR" },
  ];
  function matchesFilter(v: GalleryImage) {
    const m = v.meta || {};
    switch (galleryFilter) {
      case "original": return !(m.deblur && m.deblur !== "none") && !m.upscale;
      case "deblur": return !!(m.deblur && m.deblur !== "none");
      case "rtxvsr": return !!(m.upscale && m.upscale.method === "rtx");
      default: return true;
    }
  }

  // ── delete confirm ──────────────────────────────────────────────────────────────
  const deleteConfirmOv = el("div", { style: {
    display: "none", position: "fixed", inset: "0", zIndex: "99999",
    background: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center",
  } });
  const deleteConfirmBox = el("div", { style: {
    background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "10px",
    padding: "18px 20px", width: "320px", boxSizing: "border-box",
    display: "flex", flexDirection: "column", gap: "10px", boxShadow: "0 8px 30px rgba(0,0,0,0.5)",
  } });
  const deleteConfirmTitle = el("div", { text: "Delete this image?", style: { color: "#fff", fontSize: "13px", fontWeight: "700" } });
  const deleteConfirmName = el("div", { style: { color: C.muted, fontSize: "11px", lineHeight: "1.5", wordBreak: "break-all" } });
  const deleteConfirmWarn = el("div", { text: "This can't be undone.", style: { color: C.muted, fontSize: "11.5px", lineHeight: "1.5" } });
  deleteConfirmBox.append(deleteConfirmTitle, deleteConfirmName, deleteConfirmWarn);
  const deleteBtnRow = el("div", { style: { display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "4px" } });
  const deleteCancelBtn = el("button", { type: "button", text: "Cancel", style: {
    cursor: "pointer", fontFamily: "inherit", fontSize: "11.5px", padding: "6px 14px",
    borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
  } });
  const deleteConfirmBtn = button("Delete", () => runDelete(), "danger");
  function cancelDelete() { deleteConfirmOv.style.display = "none"; pendingDelete = null; }
  deleteCancelBtn.addEventListener("click", cancelDelete);
  deleteBtnRow.append(deleteCancelBtn, deleteConfirmBtn);
  deleteConfirmBox.appendChild(deleteBtnRow);
  deleteConfirmOv.appendChild(deleteConfirmBox);
  deleteConfirmOv.addEventListener("click", (e) => { if (e.target === deleteConfirmOv) cancelDelete(); });
  document.body.appendChild(deleteConfirmOv);

  let pendingDelete: { filename: string; subfolder: string } | null = null;
  function askDelete(v: GalleryImage) {
    pendingDelete = { filename: v.filename, subfolder: v.subfolder || "" };
    deleteConfirmName.textContent = v.filename;
    deleteConfirmOv.style.display = "flex";
  }
  async function runDelete() {
    if (!pendingDelete) return;
    const { filename, subfolder } = pendingDelete;
    deleteConfirmBtn.disabled = true;
    try {
      const d = await deleteImage(filename, subfolder);
      if (!d.ok) throw new Error(d.error || "delete failed");
      deleteConfirmOv.style.display = "none";
      pendingDelete = null;
      await reload();
    } catch (e: any) {
      ctx.showPopup?.(`Delete failed: ${e.message || e}`, true);
    } finally {
      deleteConfirmBtn.disabled = false;
    }
  }

  // ── header ───────────────────────────────────────────────────────────────────────
  const hdr = el("div", { class: "aos-gallery-hdr", style: { display: "flex", alignItems: "center", gap: "8px", flexShrink: "0" } });
  hdr.appendChild(el("div", { text: "🖼 Image Gallery", style: { color: "#fff", fontSize: "14px", fontWeight: "700" } }));
  const countTag = el("div", { style: { fontSize: "10.5px", color: C.muted, flex: "0 0 auto" } });
  hdr.appendChild(countTag);

  // ── multi-select ─────────────────────────────────────────────────────────────────
  let selectMode = false;
  const selected = new Set<string>();
  let cellRefs: { key: string; checkbox: HTMLInputElement; info: HTMLElement; card?: HTMLElement }[] = [];
  const bulkDeleteBtn = el("button", { type: "button", text: "Delete", style: {
    display: "none", cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 11px",
    borderRadius: "6px", background: "#c0392b", color: "#fff", border: "none", fontWeight: "700",
  } });
  const selectBtn = el("button", { type: "button", text: "Select", style: {
    cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 11px",
    borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
  } });
  function updateSelectionUI() {
    try { syncGrain(); } catch {}
    selectBtn.textContent = selected.size ? `${selected.size} Select` : "Select";
    bulkDeleteBtn.textContent = `Delete ${selected.size} Image${selected.size === 1 ? "" : "s"}`;
    bulkDeleteBtn.style.display = selected.size && !grainOn ? "" : "none";
    moveBtn.style.display = selected.size && !grainOn ? "" : "none";
  }
  function setSelectMode(on: boolean) {
    selectMode = on; if (!on) selected.clear();
    selectBtn.style.background = on ? BRAND : C.bg2;
    selectBtn.style.borderColor = on ? BRAND : C.border;
    cellRefs.forEach((ref) => { ref.checkbox.style.display = on ? "" : "none"; ref.info.style.display = on ? "none" : ""; if (!on) { ref.checkbox.checked = false; if (ref.card) ref.card.style.borderColor = C.border; } });
    updateSelectionUI();
  }
  selectBtn.addEventListener("click", () => setSelectMode(!selectMode));
  bulkDeleteBtn.addEventListener("click", async () => {
    if (!selected.size) return;
    if (!window.confirm(`Delete ${selected.size} image(s)? This can't be undone.`)) return;
    const targets = filtered.filter((v) => selected.has(mediaKey(v.filename, v.subfolder || "")));
    for (const v of targets) await deleteImage(v.filename, v.subfolder || "").catch(() => {});
    setSelectMode(false);
    await reload();
  });

  const filterSel = el("select", { style: {
    cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 8px",
    borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
  } }, GALLERY_FILTERS.map((f) => el("option", { value: f.value, text: f.label }))) as HTMLSelectElement;
  filterSel.addEventListener("change", () => { galleryFilter = filterSel.value; renderGrid(); });

  const refreshBtn = el("button", { type: "button", text: "↻", title: "Refresh", style: {
    cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "5px 11px",
    borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
  } });
  refreshBtn.addEventListener("click", () => refresh());
  const revealBtn = button("👁 Show", () => {});
  wireRevealButton(revealBtn);
  // Move the picked pictures into a sub-folder (the left tree manages the folders themselves)
  let activeSub = "";   // sub-folder picked in the tree ("" = the gallery's own folder)
  const galleryTool = { id: "minimaxh3", label: "H3 Image", nodeKey: "minimax_h3", hide: ["frames", "_latent_checkpoints", "_manifests"], countKind: "image" };
  const moveBtn = button("📂 Move to…", async () => {
    const files = filtered.filter((v) => selected.has(mediaKey(v.filename, v.subfolder || ""))).map((v) => ({ filename: v.filename, subfolder: v.subfolder || "" }));
    if (!files.length) return;
    const dest = await sb.pickDestination(galleryTool);
    if (!dest) return;
    await sb.moveFiles(galleryTool, files, dest);
    setSelectMode(false);
  });
  moveBtn.style.display = "none";
  const cacheBtn = createCacheButton(() => ({ root: "output", subfolder: imgFolder(state), recursive: true }), () => refresh());
  const toolsBtn = button("🧹 Tools", () => {});
  wireGalleryTools(toolsBtn, () => ({ nodeKey: "minimax_h3", folder: imgFolder(state), onChanged: () => reload() }));
  const folderBtn = el("button", { type: "button", text: "📂 Open folder", style: {
    cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 11px",
    borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
  } });
  folderBtn.addEventListener("click", async () => {
    const r = await revealOutputFolder(imgFolder(state));
    if (!r.ok) ctx.showPopup?.(`Could not open the folder: ${r.error || "unknown"}`, true);
  });

  // ── pick mode ────────────────────────────────────────────────────────────────────
  let pickCallback: ((filename: string, item: GalleryImage) => void) | null = null;
  async function pickImage(v: GalleryImage) {
    if (!pickCallback) return;
    const key = mediaKey(v.filename, v.subfolder || "");
    if (isBlurred(key)) { ctx.showPopup?.("Hidden — click 👁 on the card to reveal it first.", true); return; }
    const cb = pickCallback;
    let name: string;
    try {
      name = await copyOutputToInput(v.filename, v.subfolder || "", "output");
    } catch (e: any) { ctx.showPopup?.(e.message || "Could not use that image.", true); return; }
    cb(name, v);
    pickCallback = null;
    hide();
  }

  // ── post-process bar (Deblur + RTX VSR only) ──────────────────────────────────────
  let postMode = false;
  let postPick: string | null = null;
  const postBtn = el("button", { type: "button", text: "✦ Deblur / RTX VSR", title: "Pick one image, then deblur/upscale it", style: {
    cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 11px",
    borderRadius: "6px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`,
  } });
  function setPostMode(on: boolean) {
    postMode = on; postPick = null;
    postBtn.style.background = on ? BRAND : C.bg2;
    postBtn.style.borderColor = on ? BRAND : C.border;
    postBar.style.display = on ? "flex" : "none";
    renderGrid();
  }
  postBtn.addEventListener("click", () => setPostMode(!postMode));

  hdr.append(bulkDeleteBtn, moveBtn, selectBtn, filterSel, postBtn, cacheBtn, toolsBtn, revealBtn, refreshBtn, folderBtn, button("✕ Close", () => hide(), "danger"));

  const barStyle: Record<string, string> = {
    display: "none", flexShrink: "0", alignItems: "center", gap: "8px", flexWrap: "wrap",
    background: C.bg1, border: `1px solid ${BRAND}`, borderRadius: "8px", padding: "7px 10px",
  };
  const smallInput = (w: string) => ({
    width: w, boxSizing: "border-box", background: C.bg2, color: C.text,
    border: `1px solid ${C.border}`, borderRadius: "5px", padding: "3px 4px",
    fontSize: "10.5px", fontFamily: "inherit", outline: "none",
  });
  const smallSelect = (w: string) => Object.assign(smallInput(w), { cursor: "pointer" });

  const postBar = el("div", { style: Object.assign({}, barStyle) });
  const postProgText = el("div", { style: { flex: "1", minWidth: "150px", fontSize: "10.5px", color: C.text } });
  const deblurSel = el("select", { style: smallSelect("96px") },
    [{ v: "none", t: "off" }, { v: "LOW", t: "Low" }, { v: "MEDIUM", t: "Medium" },
      { v: "HIGH", t: "High" }, { v: "ULTRA", t: "Ultra" }].map((o) => el("option", { value: o.v, text: o.t }))) as HTMLSelectElement;
  deblurSel.value = "none";
  const deblurWrap = el("label", { style: { display: "flex", alignItems: "center", gap: "4px", fontSize: "10.5px", color: C.text } },
    [el("span", { text: "deblur" }), deblurSel]);
  const rtxCb = el("input", { type: "checkbox" }) as HTMLInputElement; rtxCb.style.cursor = "pointer";
  const rtxLabel = el("label", { style: { display: "flex", alignItems: "center", gap: "4px", fontSize: "10.5px", color: C.text, cursor: "pointer" } },
    [rtxCb, el("span", { text: "RTX VSR" })]);
  const rtxScaleIn = el("input", { type: "number", min: "1", max: "4", step: "0.25", style: smallInput("52px") }) as HTMLInputElement;
  rtxScaleIn.value = "2.0";
  const rtxQualSel = el("select", { style: smallSelect("88px") },
    ["LOW", "MEDIUM", "HIGH", "ULTRA"].map((q) => el("option", { value: q, text: q }))) as HTMLSelectElement;
  rtxQualSel.value = "ULTRA";
  function refreshPostBar() {
    const deblurOn = deblurSel.value !== "none";
    const ready = !!postPick && !postRunning && (deblurOn || rtxCb.checked);
    postGoBtn.disabled = !ready;
    postGoBtn.style.opacity = ready ? "1" : "0.5";
    if (postRunning) return;
    if (!postPick) postProgText.textContent = "Pick one image.";
    else postProgText.textContent = pickedImage()?.filename || "";
  }
  deblurSel.addEventListener("change", refreshPostBar);
  rtxCb.addEventListener("change", refreshPostBar);
  const postGoBtn = button("▶ Run", () => runImagePost(), "primary");
  postBar.append(postProgText, deblurWrap, rtxLabel, rtxScaleIn, rtxQualSel, postGoBtn);

  const vKey = (v: GalleryImage) => `${v.subfolder || ""}|${v.filename}`;
  function pickedImage() { return postPick ? images.find((v) => vKey(v) === postPick) : null; }

  let postRunning = false;
  async function runImagePost() {
    const v = pickedImage();
    if (!v || postRunning) return;
    postRunning = true; refreshPostBar();
    postProgText.textContent = "Running…";
    let copied: string | null = null;
    try {
      const inputFile = await copyOutputToInput(v.filename, v.subfolder || "", "output");
      copied = inputFile;
      const stem = v.filename.replace(/\.[^.]+$/, "");
      const built = buildImageUpscaleGraph({
        inputFile, stem, folder: imgFolder(state),
        deblur: deblurSel.value,
        rtx: rtxCb.checked ? {
          rtxScale: parseFloat(rtxScaleIn.value) || 2.0, rtxQuality: rtxQualSel.value,
          srcW: v.meta?.w, srcH: v.meta?.h,
        } : null,
      }, ctx.availability || {});
      const res = await queuePrompt(built.graph, { side: true });
      const o = res.byNode[built.saveNode]?.images?.[0];
      if (!o) throw new Error("no output produced");
      const patched: any = { ...(v.meta || {}), created: Date.now() };
      if (deblurSel.value !== "none") patched.deblur = deblurSel.value;
      if (rtxCb.checked) patched.upscale = { method: "rtx", scale: parseFloat(rtxScaleIn.value) || 2.0, quality: rtxQualSel.value };
      await saveMeta(o.filename, o.subfolder || imgFolder(state), patched).catch(() => {});
      postProgText.textContent = "✓ Done.";
      ctx.showPopup?.("Finished — the new file is at the top of the gallery.", false);
      postPick = null;
      await reload();
    } catch (e: any) {
      postProgText.textContent = `✕ ${e?.message || e}`;
      ctx.showPopup?.(`Failed: ${e?.message || e}`, true);
    } finally {
      if (copied) await discardInputCopy(copied);
      postRunning = false;
      refreshPostBar();
    }
  }

  // ── grid ─────────────────────────────────────────────────────────────────────────
  // No `overflow` other than visible on `card` (the grid item) — a grid item's automatic
  // minimum size collapses to 0 instead of its content's natural height whenever its own
  // overflow isn't "visible". Clipping happens on `thumbWrap` instead, and the thumbnail
  // image stays in normal flow sized by aspect-ratio (not absolutely positioned).
  const grid = el("div", { style: {
    flex: "1", overflowY: "auto", display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(168px, 1fr))", gridAutoRows: "min-content", gap: "10px", alignContent: "start",
    paddingRight: "4px",
  } });
  mountGalleryLayout(grid, hdr, { colMin: 168, before: refreshBtn, like: refreshBtn });
  const hint = el("div", { text: "No images yet.", style: { color: C.muted, fontSize: "12px", textAlign: "center", padding: "30px 0", display: "none" } });
  let filtered: GalleryImage[] = [];

  function thumb(v: GalleryImage, idx: number) {
    const key = mediaKey(v.filename, v.subfolder || "");
    const picked = postMode && postPick === vKey(v);
    const isSel = selected.has(key);
    const card = el("div", { style: {
      position: "relative", background: C.bg1,
      border: `1px solid ${picked || isSel ? BRAND : C.border}`,
      borderRadius: "8px", cursor: "pointer", display: "flex", flexDirection: "column",
    } });

    const thumbWrap = el("div", { style: { position: "relative", width: "100%", overflow: "hidden", borderRadius: "7px 7px 0 0" } });
    const img = el("img", {
      style: { width: "100%", aspectRatio: "1 / 1", objectFit: "contain", background: "#000", display: "block" } });
    applyThumb(img as HTMLImageElement, imageURL(v));
    thumbWrap.appendChild(img);
    attachSensitiveToggle(thumbWrap, img, key);

    const infoBtn = el("button", { type: "button", text: "ⓘ", style: {
      position: "absolute", top: "4px", left: "4px", zIndex: "2", width: "18px", height: "18px",
      lineHeight: "16px", padding: "0", cursor: "default", fontSize: "11px", fontFamily: "inherit",
      background: "rgba(0,0,0,0.6)", color: "#fff", border: "none", borderRadius: "4px",
    } });
    infoBtn.addEventListener("click", (e) => e.stopPropagation());
    let infoPopup: HTMLElement | null = null;
    infoBtn.addEventListener("mouseenter", () => {
      const lines = buildInfoLines(v);
      infoPopup = el("div", { style: {
        position: "fixed", zIndex: "10001", background: "rgba(10,10,10,0.97)",
        border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px 8px",
        fontSize: "10px", color: C.text, lineHeight: "1.6", whiteSpace: "pre-wrap", wordBreak: "break-all",
        pointerEvents: "none", maxWidth: "220px", boxShadow: "0 4px 16px rgba(0,0,0,0.5)",
      } });
      infoPopup.textContent = lines.length ? lines.join("\n") : "No settings saved for this image.";
      document.body.appendChild(infoPopup);
      const r = infoBtn.getBoundingClientRect();
      infoPopup.style.left = `${r.right + 6}px`; infoPopup.style.top = `${r.top}px`;
    });
    infoBtn.addEventListener("mouseleave", () => { infoPopup?.remove(); infoPopup = null; });
    thumbWrap.appendChild(infoBtn);

    const checkbox = el("input", { type: "checkbox" }) as HTMLInputElement;
    checkbox.checked = isSel;
    checkbox.style.cssText = "position:absolute;top:4px;left:4px;z-index:2;width:16px;height:16px;cursor:pointer;display:none;";
    checkbox.addEventListener("click", (e) => e.stopPropagation());
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selected.add(key); else selected.delete(key);
      card.style.borderColor = checkbox.checked ? BRAND : C.border;
      updateSelectionUI();
    });
    thumbWrap.appendChild(checkbox);
    cellRefs.push({ key, checkbox, info: infoBtn, card });
    if (selectMode) { infoBtn.style.display = "none"; checkbox.style.display = ""; }

    const del = el("button", { type: "button", text: "✕", title: "Delete", style: {
      position: "absolute", top: "4px", right: "4px", zIndex: "2", width: "20px", height: "20px",
      border: "none", borderRadius: "5px", background: "rgba(0,0,0,0.7)", color: "#fff",
      cursor: "pointer", fontSize: "11px", lineHeight: "20px", padding: "0",
    } });
    del.addEventListener("click", (e) => { e.stopPropagation(); askDelete(v); });
    thumbWrap.appendChild(del);

    // ⇪✧ marks — bottom-left, same glyphs/meaning as the video gallery's own post-process
    // marks (⇪ = upscaled, ✧ = deblurred).
    {
      const m = v.meta || {};
      const marks: [string, string][] = [];
      if (m.upscale) marks.push(["⇪", m.upscale.method === "rtx"
        ? `Upscaled — RTX VSR ×${m.upscale.scale ?? "?"} (${m.upscale.quality})`
        : `Upscaled — ${String(m.upscale.model || "model").split(/[\\/]/).pop()}`]);
      if (m.deblur && m.deblur !== "none") marks.push(["✧", `Deblurred — strength ${m.deblur}`]);
      if (marks.length) {
        const bar = el("div", { style: { position: "absolute", bottom: "4px", left: "4px", zIndex: "2", display: "flex", gap: "3px" } });
        marks.forEach(([glyph, tip]) => bar.appendChild(el("div", { text: glyph, title: tip, style: {
          width: "18px", height: "18px", lineHeight: "18px", textAlign: "center",
          fontSize: "11px", borderRadius: "4px", color: "#fff", background: "rgba(0,0,0,0.6)",
        } })));
        thumbWrap.appendChild(bar);
      }
    }

    thumbWrap.addEventListener("click", () => {
      if (selectMode) { checkbox.checked = !checkbox.checked; checkbox.dispatchEvent(new Event("change")); return; }
      if (pickCallback) { pickImage(v); return; }
      if (postMode) { postPick = vKey(v); refreshPostBar(); renderGrid(); return; }
      openPromptViewPopup(idx);
    });

    const meta = el("div", { style: { padding: "5px 7px", display: "flex", flexDirection: "column", gap: "1px" } });
    if (v.meta?.w && v.meta?.h) {
      const mp = ((v.meta.w * v.meta.h) / 1_000_000).toFixed(1);
      const ratio = aspectRatioLabel(v.meta.w, v.meta.h, v.meta.imgAspect);
      meta.appendChild(el("div", { text: `[${v.meta.w}x${v.meta.h}px / ${mp}MP${ratio ? `    ${ratio}` : ""}]`,
        style: { fontSize: "9px", color: "#fff", fontWeight: "600" } }));
    }
    meta.append(
      el("div", { text: v.filename, title: v.filename, style: {
        fontSize: "10px", color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }),
      el("div", { text: `${fmtSize(v.size)} · ${fmtWhen(v.mtime)}`, style: { fontSize: "9px", color: C.muted } }),
    );

    const promptTextVal = String(v.prompt || v.meta?.prompt || "").trim();
    if (promptTextVal) {
      const p = el("div", { text: promptTextVal, style: {
        fontSize: "9px", color: C.muted, lineHeight: "1.35", marginTop: "2px",
        display: "-webkit-box", WebkitLineClamp: "3", WebkitBoxOrient: "vertical",
        overflow: "hidden", cursor: "text",
      } });
      p.title = promptTextVal;
      meta.appendChild(p);
    }

    const mini = (txt: string, tip: string, fn: () => void, full?: boolean) => {
      const b = el("button", { text: txt, style: {
        flex: full ? "1 1 100%" : "1", fontSize: "9px", padding: "3px 0", cursor: "pointer",
        background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "4px",
      } });
      b.title = tip;
      b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    const row1 = el("div", { style: { display: "flex", gap: "4px", marginTop: "4px" } },
      [mini("↩ Reuse Setting", "Restore this image's prompt and settings into the Image Generator panel", () => doReuse(v), true)]);
    const row2 = el("div", { style: { display: "flex", gap: "4px", marginTop: "4px" } }, [
      mini("📄 Prompt View", "View the full prompt, image and info in one popup", () => openPromptViewPopup(idx)),
      mini("⧉ Prompt Copy", "Copy the prompt to the clipboard", () => doCopyPrompt(promptTextVal || "")),
    ]);
    meta.append(row1, row2);

    card.draggable = true;
    card.addEventListener("dragstart", (e) => {
      const files = selected.has(key) ? filtered.filter((x) => selected.has(mediaKey(x.filename, x.subfolder || ""))) : [v];
      e.dataTransfer?.setData(DRAG_TYPE, JSON.stringify(files.map((i) => ({ filename: i.filename, subfolder: i.subfolder || "" }))));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    });
    card.append(thumbWrap, meta);
    return card;
  }

  function renderGrid() {
    clear(grid);
    cellRefs = [];
    filtered = images.filter(matchesFilter);
    countTag.textContent = `${filtered.length} image${filtered.length === 1 ? "" : "s"}${images.length < imageTotal ? ` · ${images.length} / ${imageTotal} loaded` : ""}`;
    hint.style.display = filtered.length ? "none" : "block";
    filtered.forEach((v, idx) => grid.appendChild(thumb(v, idx)));
    if (images.length < imageTotal) grid.appendChild(loadMoreButton(loadMore, loadAll));
    refreshPostBar();
  }

  function doReuse(v: GalleryImage) {
    const m = v.meta || { prompt: v.prompt || "" };
    const ok = ctx.reuseImageSettings?.(m) ?? false;
    ctx.showPopup?.(ok ? "Image settings loaded into the panel." : "No prompt stored for this image.", !ok);
    if (ok) hide();
  }
  function doCopyPrompt(promptTextVal: string) {
    if (!promptTextVal) { ctx.showPopup?.("No prompt saved for this image.", true); return; }
    navigator.clipboard?.writeText(promptTextVal)
      .then(() => ctx.showPopup?.("Prompt copied.", false))
      .catch(() => ctx.showPopup?.("Copy failed.", true));
  }

  // ── Prompt View — full-viewport lightbox: image area (pan/zoom/fit) → prev/next nav →
  // shortcut hints → saved-settings info → Reuse/Prompt-View footer. Mirrors the video
  // gallery's own fullscreen player structure (node commit 142203a).
  function openPromptViewPopup(idx: number) {
    let i = idx;
    const pop = el("div", { style: {
      display: "flex", position: "fixed", inset: "0", zIndex: "100060",
      background: "rgba(0,0,0,0.97)", flexDirection: "column",
    } });
    const topBar = el("div", { style: {
      flexShrink: "0", display: "flex", alignItems: "center", gap: "10px", padding: "10px 14px", color: "#fff",
    } });
    const titleEl = el("div", { style: { fontSize: "13px", fontWeight: "600", flex: "1", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } });
    const posEl = el("div", { style: { fontSize: "11px", color: "#9a9a9a" } });
    const closeBtn = el("button", { type: "button", text: "Close", title: "Close (Esc)", style: {
      cursor: "pointer", background: "rgba(255,255,255,0.1)", color: "#fff", border: "none",
      borderRadius: "6px", padding: "5px 12px", fontSize: "14px",
    } });
    topBar.append(titleEl, posEl, closeBtn);

    const imgWrap = el("div", { style: {
      position: "relative", flex: "1", minHeight: "0", overflow: "hidden",
      display: "flex", alignItems: "center", justifyContent: "center", background: "#000",
    } });
    const im = el("img", { style: {
      maxWidth: "100%", maxHeight: "100%", objectFit: "contain", display: "block",
      transformOrigin: "center center", cursor: "default", userSelect: "none",
      pointerEvents: "none",
    } }) as HTMLImageElement;
    // draggable=false + pointer-events:none on the image + blocking dragstart — otherwise a
    // pan-drag in the popup triggers the browser's native image drag-ghost (node 197205f).
    im.draggable = false;
    im.addEventListener("dragstart", (e) => e.preventDefault());
    imgWrap.appendChild(im);

    // wheel = zoom · left-drag = pan · double-click = fit (shared/panZoom.ts)
    attachPanZoom(imgWrap, [im]);

    const prevBtn = el("button", { type: "button", text: "‹ Previous Image", title: "Previous image (←)", style: {
      cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "6px 14px",
      borderRadius: "6px", background: "rgba(255,255,255,0.08)", color: "#fff", border: "none",
    } });
    const nextBtn = el("button", { type: "button", text: "Next Image ›", title: "Next image (→)", style: {
      cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "6px 14px",
      borderRadius: "6px", background: "rgba(255,255,255,0.08)", color: "#fff", border: "none",
    } });
    prevBtn.addEventListener("click", () => step(-1));
    nextBtn.addEventListener("click", () => step(1));
    // Image Download sits between Previous / Next; the right-click menu on the picture does the same (app has no browser menu)
    const dlBtn = el("button", { type: "button", text: "⬇ Image Download", title: "Save this image to your computer", style: {
      cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "6px 14px",
      borderRadius: "6px", background: "rgba(255,255,255,0.08)", color: "#fff", border: "none",
    } });
    dlBtn.addEventListener("click", async () => {
      const v = filtered[i]; if (!v) return;
      if (!(await downloadImage(imageURL(v), v.filename))) { dlBtn.textContent = "Download failed"; setTimeout(() => (dlBtn.textContent = "⬇ Image Download"), 2000); }
    });
    attachImageContextMenu(imgWrap, () => { const v = filtered[i]; return v ? { url: imageURL(v), name: v.filename } : null; });
    const navRow = el("div", { style: { flexShrink: "0", display: "flex", justifyContent: "center", gap: "20px", padding: "10px 14px 4px" } },
      [prevBtn, dlBtn, nextBtn]);
    const hintRow = el("div", { style: { flexShrink: "0", textAlign: "center", padding: "0 14px 10px", color: "#7a7a7a", fontSize: "11px" } });
    hintRow.innerHTML = "<b>Pan</b>: click drag &nbsp;/&nbsp; <b>Zoom</b>: Mouse wheel &nbsp;/&nbsp; <b>Fit-screen</b>: Double Click";

    const infoBox = el("div", { style: {
      flexShrink: "0", fontSize: "10px", color: C.text, lineHeight: "1.6", whiteSpace: "pre-wrap", wordBreak: "break-all",
      background: C.bg2, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px 8px", margin: "0 14px",
    } });
    const footBtn = (txt: string, tip: string, fn: () => void, primary?: boolean) => {
      const b = el("button", { type: "button", text: txt, style: {
        flex: "1", cursor: "pointer", fontFamily: "inherit", fontSize: "13px", fontWeight: primary ? "700" : "400",
        padding: "10px 0", borderRadius: "6px", border: `1px solid ${primary ? "transparent" : C.border}`,
        background: primary ? BRAND : C.bg2, color: primary ? "#fff" : C.text,
      } });
      b.title = tip; b.addEventListener("click", fn);
      return b;
    };
    const currentPromptText = () => String(filtered[i]?.prompt || filtered[i]?.meta?.prompt || "").trim();
    const footRow = el("div", { style: { flexShrink: "0", display: "flex", gap: "8px", padding: "10px 14px 14px" } }, [
      footBtn("↩ Reuse Setting", "Restore this image's prompt and settings into the panel",
        () => { closePop(); doReuse(filtered[i]); }, true),
      // A separate centered modal for the full prompt text (not an inline block in the
      // full-screen view) — matches node commit 7be53c4.
      footBtn("📄 Prompt View", "Show the full prompt in its own window", () => openPromptTextPopup(currentPromptText())),
    ]);

    pop.append(topBar, imgWrap, navRow, hintRow, infoBox, footRow);

    function openPromptTextPopup(text: string) {
      const overlay = el("div", { style: {
        position: "fixed", inset: "0", zIndex: "100070", display: "flex",
        alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.6)",
      } });
      const box = el("div", { style: {
        width: "560px", maxWidth: "90%", maxHeight: "70vh", display: "flex", flexDirection: "column",
        gap: "10px", background: "#141414", border: `1px solid ${C.border}`, borderRadius: "10px",
        padding: "16px", boxShadow: "0 16px 50px rgba(0,0,0,0.65)",
      } });
      const title = el("div", { text: "Prompt", style: { color: "#fff", fontSize: "13px", fontWeight: "700" } });
      const textBox = el("div", { text: text || "(no prompt saved)", style: {
        flex: "1", minHeight: "0", overflowY: "auto", background: C.bg2, border: `1px solid ${C.border}`,
        borderRadius: "6px", padding: "10px", fontSize: "12px", color: C.text, lineHeight: "1.5",
        whiteSpace: "pre-wrap",
      } });
      const btnRow = el("div", { style: { display: "flex", gap: "8px" } }, [
        footBtn("⧉ Prompt Copy", "Copy the prompt to the clipboard", () => doCopyPrompt(text)),
        footBtn("✕ Close", "Close", () => { document.removeEventListener("keydown", onOvKey, true); overlay.remove(); }),
      ]);
      box.append(title, textBox, btnRow);
      overlay.appendChild(box);
      const onOvKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); document.removeEventListener("keydown", onOvKey, true); overlay.remove(); } };
      overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) { document.removeEventListener("keydown", onOvKey, true); overlay.remove(); } });
      document.addEventListener("keydown", onOvKey, true);
      document.body.appendChild(overlay);
    }

    function render() {
      const v = filtered[i];
      if (!v) return;
      const key = mediaKey(v.filename, v.subfolder || "");
      titleEl.textContent = v.filename; titleEl.title = v.filename;
      posEl.textContent = `${i + 1} / ${filtered.length}`;
      const lines = buildInfoLines(v);
      infoBox.textContent = lines.length ? lines.join("\n") : "No settings saved for this image.";
      clear(imgWrap); imgWrap.appendChild(im);   // a new picture starts fitted (panZoom resets on this)
      const { eye, shade } = makeSensitiveControl(im, key, () => {
        if (isBlurred(key)) { im.removeAttribute("src"); }
        else if (!im.getAttribute("src")) { im.src = imageURL(v); }
      });
      if (!isBlurred(key)) im.src = imageURL(v); else im.removeAttribute("src");
      eye.style.cssText += ";position:absolute;bottom:6px;right:6px;z-index:3;"
        + "width:26px;height:26px;font-size:14px;background:rgba(0,0,0,0.7);border-radius:6px;";
      imgWrap.append(shade, eye);
      prevBtn.style.visibility = i > 0 ? "visible" : "hidden";
      nextBtn.style.visibility = i < filtered.length - 1 ? "visible" : "hidden";
    }
    function step(d: number) {
      const n = i + d;
      if (n < 0 || n >= filtered.length) return;
      i = n; render();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { closePop(); return; }
      if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
    };
    function closePop() {
      document.removeEventListener("keydown", onKey, true);
      pop.remove();
    }
    closeBtn.addEventListener("click", closePop);
    document.addEventListener("keydown", onKey, true);
    render();
    document.body.appendChild(pop);
  }

  // Picker-only tab: the clips' extracted last frames live in <folder>/frames and are NOT shown in the image gallery
  // (node ui_gallery_minimax_images.js galleryScope / mkTab / syncTabs). Reset whenever the gallery closes.
  let galleryScope = "";
  const tabButtons: Array<HTMLButtonElement & { _v?: string }> = [];
  const mkTab = (label: string, value: string) => {
    const b = el("button", { type: "button", text: label, style: {
      cursor: "pointer", fontFamily: "inherit", fontSize: "10.5px", padding: "5px 11px", borderRadius: "6px",
      border: `1px solid ${C.border}`, background: C.bg2, color: C.text,
    } }) as HTMLButtonElement & { _v?: string };
    b.addEventListener("click", () => { galleryScope = value; syncTabs(); refresh(); });
    b._v = value; tabButtons.push(b); return b;
  };
  const tabsBox = el("div", { style: { display: "none", gap: "6px" } }, [mkTab("Images", ""), mkTab("Video frames", "frames")]);
  function syncTabs() {
    tabsBox.style.display = pickCallback ? "flex" : "none";
    for (const b of tabButtons) {
      const on = b._v === galleryScope;
      b.style.background = on ? BRAND : C.bg2; b.style.borderColor = on ? BRAND : C.border;
    }
  }
  hdr.insertBefore(tabsBox, countTag);
  const fetchImagePage = (offset: number, limit: number) => listImages((!galleryScope && activeSub) || imgFolder(state), { offset, limit, scope: galleryScope });

  // A refresh (or a delete) re-fetches at least as many images as were showing, so the
  // grid does not snap back to the first page.
  // After a delete or move: refresh() keeps the number of items; this also keeps the scroll position.
  async function reload() {
    const restore = scrollKeeper(grid);
    await refresh();
    restore();
  }

  async function refresh() {
    try {
      const d = await fetchFirst<GalleryImage>(fetchImagePage, "images", Math.max(galleryPageSize(state), images.length));
      images = d.rows; imageTotal = d.total;
    } catch (e: any) {
      images = []; imageTotal = 0;
      ctx.showPopup?.(`Could not load images: ${e.message || e}`, true);
    }
    renderGrid();
  }

  async function loadAll() {
    const d = await fetchFirst<GalleryImage>(fetchImagePage, "images", imageTotal);
    images = mergeUnique(images, d.rows); imageTotal = d.rows.length ? d.total : images.length;
    keepScroll(grid, renderGrid);
  }

  async function loadMore() {
    const d = await fetchImagePage(images.length, galleryPageSize(state));
    images = mergeUnique(images, d.images || []);
    imageTotal = (d.images || []).length ? Number(d.total) || images.length : images.length;
    keepScroll(grid, renderGrid);
  }

  function show() {
    ov.style.display = "flex"; if (!pickCallback) galleryScope = ""; syncTabs();
    activeSub = ""; sb.state.tool = galleryTool; sb.state.path = imgFolder(state); sb.state.open.add("minimaxh3:" + imgFolder(state));
    sb.refresh(); refresh();
  }
  function hide() {
    ov.style.display = "none";
    pickCallback = null; galleryScope = ""; syncTabs();
    setPostMode(false);
    setSelectMode(false);
  }
  function showPicker(onPick: (filename: string, item: GalleryImage) => void) {
    pickCallback = onPick;
    show();
  }

  // Left: file-browser style folder tree (create / rename / delete sub-folders, move pictures into them)
  const sb = createGallerySidebar({
    tools: [galleryTool],
    getSub: () => imgFolder(state),
    onSelect: (_t: any, path: string) => { activeSub = path && path !== imgFolder(state) ? path : ""; galleryScope = ""; syncTabs(); refresh(); },
    onChanged: () => reload(),
    onToast: (m: string) => { countTag.textContent = m; },
  });
  // ✨ Grain: switches to select mode; Apply (to its right) opens the settings window for the picked pictures.
  var grainOn = false;
  const H3META = { load: async (i: any) => i.meta, save: (o: any, m: any) => saveMeta(o.filename, o.subfolder || imgFolder(state), m) };
  const grainBtn = button("✨ Grain", () => { grainOn = !grainOn; setSelectMode(grainOn); syncGrain(); });
  grainBtn.title = "Select pictures, then Apply to add film grain";
  const grainApply = button("Apply", () => {
    const sel = filtered.filter((x) => selected.has(mediaKey(x.filename, x.subfolder || "")));
    if (!sel.length) return;
    openGrainDialog(sel, () => { grainOn = false; setSelectMode(false); syncGrain(); reload(); }, H3META);
  });
  function syncGrain() {
    grainBtn.style.outline = grainOn ? `2px solid ${BRAND}` : "";
    grainApply.style.display = grainOn ? "" : "none";
    grainApply.textContent = selected.size ? `Apply (${selected.size})` : "Apply";
    grainApply.style.opacity = selected.size ? "1" : "0.5";
  }
  const grainRow = el("div", { style: { display: "flex", gap: "8px", alignItems: "center", justifyContent: "flex-start", flex: "1", minWidth: "0", boxSizing: "border-box" } }, [grainBtn, grainApply]);
  // sits in the top bar, its left edge lined up with the first picture of the grid
  (hdr.children[0] as HTMLElement).style.flex = "0 0 auto";
  hdr.insertBefore(grainRow, hdr.children[1] || null);
  const alignGrain = () => {
    if (!(grid as HTMLElement).offsetParent) return;
    grainRow.style.paddingLeft = "0px";
    const pad = Math.round(grid.getBoundingClientRect().left - grainRow.getBoundingClientRect().left);
    grainRow.style.paddingLeft = Math.max(0, Math.min(pad, 600)) + "px";
  };
  try { new ResizeObserver(alignGrain).observe(grid); } catch {}
  window.addEventListener("resize", alignGrain); setTimeout(alignGrain, 300);
  syncGrain();
  const mainCol = el("div", { style: { flex: "1", minWidth: "0", minHeight: "0", display: "flex", flexDirection: "column", gap: "8px" } });
  mainCol.append(postBar, grid, hint);
  const bodyRow = el("div", { style: { flex: "1", minHeight: "0", display: "flex", gap: "10px" } });
  bodyRow.append(sb.el, mainCol);
  ov.append(hdr, bodyRow);
  return { el: ov, show, hide, showPicker, refresh, isOpen: () => ov.style.display !== "none" };
}
