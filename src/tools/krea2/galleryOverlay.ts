// galleryOverlay.ts — Krea2 이미지 갤러리 오버레이.
// 원본 근거: web/krea2/ui_gallery_krea2.js + MiniMax H3 갤러리에서 익힌 patterns
// (멀티선택 삭제, Reuse/Copy) 를 이미지 버전으로 반영.
import { downloadImage, attachImageContextMenu } from "../../shared/imageDownload";
import { viewerSendRow } from "../../shared/unifiedGallery";
import { C, el, clear, BRAND, SUBFOLDER } from "./core";
import { confirmDialog } from "../../shared/ui";
import { createGallerySidebar, DRAG_TYPE } from "../../shared/gallerySidebar";
import { fullWindowGallery } from "../../shared/galleryFull";
import { createCacheButton, applyThumb } from "../../shared/thumbCache";
import { wireGalleryTools } from "../../shared/galleryTools";
import { sendImagesToMinimax } from "../../shared/minimaxSend";
import { attachSensitiveToggle, mediaKey, isBlurred, isSensitive, setSensitive, wireRevealButton } from "../../shared/sensitiveMedia";
import type { GalleryImage } from "./api";
import * as krea2Api from "./api";
import { openGrainDialog } from "../../shared/filmGrain";
import { mountGalleryLayout, scrollKeeper } from "../../shared/galleryLayout";
import { attachPanZoom } from "../../shared/panZoom";

function btn(text: string, onClick: () => void, variant?: "primary" | "danger") {
  const b = el("button", {
    type: "button",
    text,
    style: {
      cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "5px 10px", borderRadius: "6px", border: "none",
      background: variant === "primary" ? BRAND : variant === "danger" ? "#c0392b" : "#2a2a3a",
      color: "#fff", fontWeight: variant === "primary" ? "700" : "400",
    },
    onclick: onClick,
  });
  return b;
}

// opts: the same gallery for another folder / server prefix (the UPSCALE gallery)
export interface GalleryOpts { id: string; label: string; folder: string; api: Pick<typeof krea2Api, "getGallery" | "updateImageMeta" | "deleteImage" | "openImageFolder" | "loadMeta" | "copyOutputToInput" | "outputViewUrl">; info?: (meta: any) => string }

export function createGalleryOverlay(state: { saveSubfolder: string }, onReuse: (meta: any) => void, opts?: GalleryOpts) {
  const __saveMeta = (...a: [string, string, any]) => ((opts?.api as any)?.saveMeta || krea2Api.saveMeta)(...a);
  const { getGallery, updateImageMeta, deleteImage, openImageFolder, loadMeta, copyOutputToInput, outputViewUrl } = opts?.api || krea2Api;
  const TOOL_ID = opts?.id || "krea2", TOOL_LABEL = opts?.label || "Krea 2", FOLDER = opts?.folder || SUBFOLDER;
  const ov = el("div", { style: { position: "absolute", inset: "0", zIndex: "55", background: "rgba(11,11,11,0.97)", borderRadius: "inherit", display: "none", flexDirection: "column", padding: "12px", gap: "8px", boxSizing: "border-box" } });
  fullWindowGallery(ov);

  const topRow = el("div", { class: "aos-gallery-hdr", style: { display: "flex", alignItems: "center", gap: "8px", flexShrink: "0" } });
  topRow.appendChild(el("div", { text: `🖼 Gallery — ${TOOL_LABEL}`, style: { color: "#fff", fontSize: "14px", fontWeight: "700", flex: "1" } }));
  // Header order per node's gallery multi-select port (Krea2-era fa76f7e, other 5 in 8938d00):
  // red "Delete N Image(s)" (only once ≥1 checked) / Select ("N Select" while active) /
  // ☆ Favs / ↻ Reload / ✕ Close. Send-to-MiniMax extras (not in node) stay, tucked between
  // Favs and Reload so the Select/Delete/Favs/Reload/Close cluster still reads left-to-right
  // as the spec describes.
  const favBtn = btn("☆ Favs", () => { favOnly = !favOnly; favBtn.textContent = favOnly ? "★ Favs (ON)" : "☆ Favs"; reset(); });
  const selectModeBtn = btn("Select", () => toggleSelectMode());
  const moveBtn = btn("📂 Move to…", async () => {
    if (!selected.size) return;
    const dest = await sb.pickDestination(galleryTool);
    if (dest == null) return;
    const files = Array.from(selected).map((k) => { const i = k.lastIndexOf("/"); return { subfolder: k.slice(0, i), filename: k.slice(i + 1) }; });
    await sb.moveFiles(galleryTool, files, dest);
    selectMode = true; toggleSelectMode();
  });
  moveBtn.style.display = "none";
  const deleteSelBtn = btn("Delete 0 Image(s)", () => deleteSelected(), "danger");
  deleteSelBtn.style.display = "none";
  const sendFLBtn = btn("→ FL2VA", () => sendSelectedToMinimax("firstlast"));
  sendFLBtn.style.display = "none";
  const sendRefBtn = btn("→ REF2VA", () => sendSelectedToMinimax("reference"));
  sendRefBtn.style.display = "none";
  const cacheBtn = createCacheButton(() => ({ root: "output", subfolder: state.saveSubfolder || FOLDER, recursive: true }), () => reset());
  const toolsBtn = btn("🧹 Tools", () => {});
  wireGalleryTools(toolsBtn, () => ({ nodeKey: TOOL_ID, folder: state.saveSubfolder || FOLDER, onChanged: () => reload() }));
  const revealBtn = btn("👁 Show", () => {});
  wireRevealButton(revealBtn);
  const refreshBtn = btn("↻ Reload", () => reset());
  const closeBtn = btn("✕ Close", () => (ov.style.display = "none"), "danger");
  topRow.append(deleteSelBtn, moveBtn, selectModeBtn, favBtn, sendFLBtn, sendRefBtn, cacheBtn, toolsBtn, revealBtn, refreshBtn, closeBtn);
  ov.appendChild(topRow);

  // folder tree (node SPEC_RELAY_GALLERY_FOLDERS): activeSub = the folder shown ("" = this tool's own output folder)
  let activeSub = "";
  const rootSub = () => state.saveSubfolder || FOLDER;
  const galleryTool = { id: TOOL_ID, label: TOOL_LABEL, nodeKey: TOOL_ID };
  let favOnly = false, offset = 0, total = 0, loading = false;
  let loadedImages: GalleryImage[] = [];
  let selectMode = false;
  const selected = new Set<string>();
  const LIMIT = 60;

  function keyOf(img: GalleryImage) { return `${img.subfolder || ""}/${img.filename}`; }

  function toggleSelectMode() {
    selectMode = !selectMode;
    sendFLBtn.style.display = selectMode ? "inline-block" : "none";
    sendRefBtn.style.display = selectMode ? "inline-block" : "none";
    selected.clear();
    updateDeleteBtn();
    reload();
  }
  // Select button reads "Select" when off, "N Select" while active with N picked — the red
  // "Delete N Image(s)" button (left of Select) only appears once at least one is checked.
  function updateDeleteBtn() {
    try { syncGrain(); } catch {}
    selectModeBtn.textContent = selectMode ? `${selected.size} Select` : "Select";
    deleteSelBtn.textContent = `Delete ${selected.size} Image(s)`;
    deleteSelBtn.style.display = selectMode && selected.size > 0 && !grainOn ? "inline-block" : "none";
    moveBtn.style.display = selectMode && selected.size > 0 && !grainOn ? "inline-block" : "none";
  }

  async function deleteSelected() {
    if (!selected.size) return;
    if (!(await confirmDialog(`Delete ${selected.size} selected images?`))) return;
    for (const k of Array.from(selected)) {
      const [subfolder, filename] = [k.slice(0, k.lastIndexOf("/")), k.slice(k.lastIndexOf("/") + 1)];
      await deleteImage(filename, subfolder).catch(() => {});
    }
    selected.clear();
    updateDeleteBtn();
    reload();
  }

  async function sendSelectedToMinimax(target: "firstlast" | "reference") {
    if (!selected.size) return;
    const imgs = Array.from(selected).map((k) => {
      const idx = k.lastIndexOf("/");
      return { subfolder: k.slice(0, idx), filename: k.slice(idx + 1) };
    });
    const btnEl = target === "firstlast" ? sendFLBtn : sendRefBtn;
    (btnEl as HTMLButtonElement).disabled = true;
    const orig = btnEl.textContent;
    btnEl.textContent = "Sending…";
    try {
      await sendImagesToMinimax(imgs, copyOutputToInput, target);
    } finally {
      (btnEl as HTMLButtonElement).disabled = false;
      btnEl.textContent = orig;
    }
  }

  const grid = el("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gridAutoRows: "min-content", gap: "6px", overflowY: "auto", flex: "1", minHeight: "0", alignContent: "start" } });
  mountGalleryLayout(grid, topRow, { colMin: 110, before: refreshBtn, like: refreshBtn });
  const statusEl = el("div", { style: { color: C.muted, fontSize: "11px", flexShrink: "0" } });
  const moreBtn = btn("Load more", () => loadMore());
  // Load All: every remaining picture, page by page. Stops if the folder or filter changes, or the gallery closes. (node v1.98.7)
  const allBtn = btn("Load All", () => loadAll());
  allBtn.style.display = "none";
  async function loadAll() {
    const view = () => `${activeSub}|${favOnly}`, start = view();
    allBtn.disabled = true; allBtn.textContent = "Loading…";
    try {
      do { const before = loadedImages.length; await loadMore(); if (loadedImages.length <= before) break; }
      while (view() === start && ov.style.display !== "none" && loadedImages.length < total);
    } finally { allBtn.disabled = false; allBtn.textContent = "Load All"; }
  }
  moreBtn.style.display = "none";

  // ── Full-size viewer ────────────────────────────────────────────────────
  let viewerEl: HTMLElement | null = null, keyHandler: ((e: KeyboardEvent) => void) | null = null;
  function closeViewer() {
    if (keyHandler) { document.removeEventListener("keydown", keyHandler); keyHandler = null; }
    if (viewerEl) { document.body.removeChild(viewerEl); viewerEl = null; }
  }
  function openViewer(img: GalleryImage, imgIdx: number) {
    closeViewer();
    const url = outputViewUrl(img.filename, img.subfolder || "", img.mtime);
    const ov2 = el("div", { style: { position: "fixed", inset: "0", background: "rgba(0,0,0,0.92)", zIndex: "10000", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "10px" } });
    ov2.addEventListener("click", (e) => { if (e.target === ov2) closeViewer(); });

    function nav(d: number) { closeViewer(); const ni = Math.max(0, Math.min(loadedImages.length - 1, imgIdx + d)); openViewer(loadedImages[ni], ni); }
    const prevBtn = el("button", { text: "‹", type: "button", style: { position: "fixed", left: "24px", top: "50%", transform: "translateY(-50%)", background: "rgba(40,40,40,0.9)", color: "#fff", border: "none", borderRadius: "50%", width: "48px", height: "48px", fontSize: "24px", cursor: "pointer", display: imgIdx > 0 ? "block" : "none" } });
    const nextBtn = el("button", { text: "›", type: "button", style: { position: "fixed", right: "24px", top: "50%", transform: "translateY(-50%)", background: "rgba(40,40,40,0.9)", color: "#fff", border: "none", borderRadius: "50%", width: "48px", height: "48px", fontSize: "24px", cursor: "pointer", display: imgIdx < loadedImages.length - 1 ? "block" : "none" } });
    prevBtn.onclick = (e) => { e.stopPropagation(); nav(-1); };
    nextBtn.onclick = (e) => { e.stopPropagation(); nav(1); };

    // 눈가리기 — thumbnails blur via CSS filter but still load the real src; fullscreen must
    // not, since ←/→ navigation just calls openViewer() again for the next image (9a5817e).
    const sensKey = mediaKey(img.filename, img.subfolder || "");
    const bigBox = el("div", { style: {
      position: "relative", maxWidth: "90vw", maxHeight: "64vh",
      display: "flex", alignItems: "center", justifyContent: "center",
    } });
    function renderBig() {
      clear(bigBox);
      if (isBlurred(sensKey)) {
        const shade = el("div", { text: "🔒 Hidden — click to reveal", onclick: () => { setSensitive(sensKey, false); renderBig(); }, style: {
          width: "360px", height: "360px", maxWidth: "80vw", maxHeight: "60vh", borderRadius: "8px",
          background: "rgba(20,20,24,0.92)", display: "flex", alignItems: "center", justifyContent: "center",
          color: "#cfcfcf", fontSize: "13px", fontFamily: "inherit", cursor: "pointer", textAlign: "center", padding: "20px",
        } });
        bigBox.appendChild(shade);
      } else {
        bigBox.appendChild(el("img", { src: url, style: { maxWidth: "90vw", maxHeight: "64vh", borderRadius: "8px", objectFit: "contain" } }));
      }
    }
    renderBig();
    const eyeBtn = el("button", { type: "button", text: isSensitive(sensKey) ? "◯" : "◍", title: "Hide / reveal this image", style: {
      position: "absolute", top: "-2px", right: "-2px", zIndex: "3", width: "32px", height: "32px",
      borderRadius: "8px", background: "rgba(0,0,0,0.6)", color: "#fff", border: "none", fontSize: "15px", cursor: "pointer",
    } });
    eyeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setSensitive(sensKey, !isSensitive(sensKey));
      eyeBtn.textContent = isSensitive(sensKey) ? "◯" : "◍";
      renderBig();
    });
    bigBox.appendChild(eyeBtn);
    bigBox.style.overflow = "hidden";   // zoomed picture stays inside the box
    attachPanZoom(bigBox, () => bigBox.querySelectorAll("img"));
    attachImageContextMenu(bigBox, () => ({ url, name: img.filename }));   // right-click: Image Download
    const counter = el("div", { text: `${imgIdx + 1} / ${loadedImages.length}`, style: { color: C.muted, fontSize: "11px" } });
    const promptTxt = el("div", { text: img.prompt ? img.prompt.slice(0, 240) : "", style: { color: C.muted, fontSize: "11px", maxWidth: "70vw", textAlign: "center", whiteSpace: "pre-wrap" } });

    const closeB = btn("Close", () => closeViewer());
    const folderB = btn("📂 Open Folder", () => openImageFolder(img.filename, img.subfolder || ""));
    const deleteB = btn("🗑 Delete", async () => { if (!(await confirmDialog("Delete this image?"))) return; await deleteImage(img.filename, img.subfolder || ""); closeViewer(); reload(); }, "danger");
    const copyB = btn("📋 Copy Prompt", () => { if (img.prompt) navigator.clipboard?.writeText(img.prompt).catch(() => {}); });
    const reuseB = btn("♻ Reuse", async () => {
      reuseB.textContent = "Loading…"; (reuseB as HTMLButtonElement).disabled = true;
      const meta = await loadMeta(img.filename, img.subfolder || "");
      if (!meta || !meta.mode) { reuseB.textContent = "No meta"; (reuseB as HTMLButtonElement).disabled = false; return; }
      closeViewer(); ov.style.display = "none"; onReuse(meta);
    }, "primary");

    const actionRow = el("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap", justifyContent: "center" } });
    const downloadB = btn("⬇ Image Download", async () => { if (!(await downloadImage(url, img.filename))) { downloadB.textContent = "Download failed"; setTimeout(() => (downloadB.textContent = "⬇ Image Download"), 2000); } });
    [closeB, reuseB, copyB, downloadB, folderB, deleteB].forEach((b) => actionRow.appendChild(b));

    const sendRow = viewerSendRow(TOOL_ID as any, () => ({ filename: img.filename, subfolder: img.subfolder || "" }), () => closeViewer());

    ov2.append(prevBtn, nextBtn, bigBox, counter, promptTxt, actionRow, sendRow);
    if (opts?.info) {
      const line = el("div", { style: { color: "#dedede", fontSize: "12px", textAlign: "center", maxWidth: "90vw" } });
      ov2.insertBefore(line, actionRow);
      loadMeta(img.filename, img.subfolder || "").then((m) => { line.textContent = opts.info!(m) || ""; });
    }
    document.body.appendChild(ov2);
    viewerEl = ov2;
    keyHandler = (e) => { if (e.key === "ArrowLeft") nav(-1); if (e.key === "ArrowRight") nav(1); if (e.key === "Escape") closeViewer(); };
    document.addEventListener("keydown", keyHandler);
  }

  function thumb(img: GalleryImage, idx: number) {
    const url = outputViewUrl(img.filename, img.subfolder || "", img.mtime);
    const k = keyOf(img);
    const cell = el("div", { style: { position: "relative", borderRadius: "4px", overflow: "hidden", border: `1px solid ${C.border}`, background: C.bg2, cursor: "pointer" } });
    cell.dataset.galKey = k;
    cell.draggable = true;   // drag onto a folder in the left tree
    cell.addEventListener("dragstart", (e) => {
      const keys = selectMode && selected.has(k) ? Array.from(selected) : [k];
      const files = keys.map((kk) => { const i = kk.lastIndexOf("/"); return { subfolder: kk.slice(0, i), filename: kk.slice(i + 1) }; });
      e.dataTransfer?.setData(DRAG_TYPE, JSON.stringify(files));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    });
    const im = el("img", { style: { width: "100%", height: "auto", display: "block" } });
    applyThumb(im as HTMLImageElement, url);
    im.addEventListener("click", () => { if (selectMode) { toggleSel(k, cell); } else { openViewer(img, idx); } });

    if (selectMode) {
      const chk = el("div", {
        text: selected.has(k) ? "✓" : "",
        style: { position: "absolute", top: "3px", left: "3px", width: "18px", height: "18px", borderRadius: "4px", background: selected.has(k) ? BRAND : "rgba(0,0,0,0.6)", border: `1px solid ${C.border}`, color: "#fff", fontSize: "12px", textAlign: "center", lineHeight: "17px" },
      });
      cell.appendChild(chk);
    } else {
      const star = el("button", { text: img.favorite ? "★" : "☆", type: "button", style: { position: "absolute", zIndex: "3", top: "2px", right: "2px", background: "transparent", color: img.favorite ? BRAND : "#fff", border: "none", textShadow: "0 0 3px rgba(0,0,0,0.95)", width: "18px", height: "18px", fontSize: "13px", transform: "translateY(-2px)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", lineHeight: "1", padding: "0" } });
      star.addEventListener("click", async (e) => {
        e.stopPropagation();
        const nv = !img.favorite; img.favorite = nv;
        star.textContent = nv ? "★" : "☆"; star.style.color = nv ? BRAND : "#fff";
        await updateImageMeta(img.filename, img.subfolder || "", { favorite: nv });
      });
      const del = el("button", { text: "✕", type: "button", style: { position: "absolute", zIndex: "3", top: "2px", left: "2px", background: "transparent", color: "#fff", border: "none", textShadow: "0 0 3px rgba(0,0,0,0.95)", width: "18px", height: "18px", fontSize: "13px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", lineHeight: "1", padding: "0" } });
      del.addEventListener("click", async (e) => { e.stopPropagation(); if (!(await confirmDialog("Delete?"))) return; await deleteImage(img.filename, img.subfolder || ""); reload(); });
      cell.append(star, del);
    }
    cell.appendChild(im);
    attachSensitiveToggle(cell, im, k, "bl");
    return cell;
  }

  function toggleSel(k: string, cell: HTMLElement) {
    if (selected.has(k)) selected.delete(k); else selected.add(k);
    updateDeleteBtn();
    const chk = cell.querySelector("div") as HTMLElement | null;
    if (chk) {
      chk.textContent = selected.has(k) ? "✓" : "";
      chk.style.background = selected.has(k) ? BRAND : "rgba(0,0,0,0.6)";
    }
  }

  async function loadMore() {
    if (loading) return;
    loading = true; moreBtn.textContent = "Loading…";
    try {
      const data = await getGallery({ offset, limit: LIMIT, subfolder: activeSub || rootSub(), favonly: favOnly });
      const imgs = data.images || []; total = data.total || 0;
      imgs.forEach((img, i) => grid.appendChild(thumb(img, offset + i)));
      loadedImages = loadedImages.concat(imgs); offset += imgs.length;
      statusEl.textContent = `${loadedImages.length} / ${total}`;
      moreBtn.style.display = allBtn.style.display = offset < total ? "block" : "none";
      if (!loadedImages.length) statusEl.textContent = "No images found.";
    } catch (e: any) { statusEl.textContent = `Error: ${e.message || e}`; }
    finally { loading = false; moreBtn.textContent = "Load more"; }
  }
  // After a delete or move: load back as many pictures as were shown, and stay at the same place.
  let reloadJob: Promise<void> = Promise.resolve();
  function reload() {
    reloadJob = reloadJob.then(async () => {
      while (loading) await new Promise((r) => setTimeout(r, 50));
      const want = loadedImages.length, restore = scrollKeeper(grid);
      clear(grid); offset = 0; loadedImages = [];
      do { const before = loadedImages.length; await loadMore(); if (loadedImages.length === before) break; }
      while (loadedImages.length < want && loadedImages.length < total);
      restore();
    });
    return reloadJob;
  }
  function reset() { clear(grid); offset = 0; loadedImages = []; loadMore(); }

  const sb = createGallerySidebar({
    tools: [galleryTool], getSub: rootSub,
    onSelect: (_t: any, p: string) => { activeSub = p && p !== rootSub() ? p : ""; reset(); },
    onChanged: () => reload(),
    onToast: (m: string) => { statusEl.textContent = m; },
  });
  const mainCol = el("div", { style: { flex: "1", minWidth: "0", display: "flex", flexDirection: "column", gap: "8px" } });
  // ✨ Grain: switches the gallery to select mode; Apply (to its right) opens the settings window for the picked pictures.
  var grainOn = false;
  const grainBtn = btn("✨ Grain", () => { grainOn = !grainOn; if (selectMode !== grainOn) toggleSelectMode(); syncGrain(); });
  grainBtn.title = "Select pictures, then Apply to add film grain";
  const grainApply = btn("Apply", () => {
    const sel = loadedImages.filter((i) => selected.has(keyOf(i)));
    if (!sel.length) return;
    openGrainDialog(sel, () => { grainOn = false; if (selectMode) toggleSelectMode(); syncGrain(); try { reload(); } catch {} }, { load: (i: any) => loadMeta(i.filename, i.subfolder || ""), save: (o: any, m: any) => __saveMeta(o.filename, o.subfolder || "", m) });
  });
  function syncGrain() {
    grainBtn.style.outline = grainOn ? "2px solid #7612DA" : "";
    grainApply.style.display = grainOn ? "" : "none";
    grainApply.textContent = selected.size ? `Apply (${selected.size})` : "Apply";
    grainApply.style.opacity = selected.size ? "1" : "0.5";
  }
  const grainRow = el("div", { style: { display: "flex", gap: "8px", alignItems: "center", justifyContent: "flex-start", flex: "1", minWidth: "0", boxSizing: "border-box" } }, [grainBtn, grainApply]);
  // sits in the top bar, its left edge lined up with the first picture of the grid
  (topRow.children[0] as HTMLElement).style.flex = "0 0 auto";
  topRow.insertBefore(grainRow, topRow.children[1] || null);
  const alignGrain = () => {
    if (!(grid as HTMLElement).offsetParent) return;
    grainRow.style.paddingLeft = "0px";
    const pad = Math.round(grid.getBoundingClientRect().left - grainRow.getBoundingClientRect().left);
    grainRow.style.paddingLeft = Math.max(0, Math.min(pad, 600)) + "px";
  };
  try { new ResizeObserver(alignGrain).observe(grid); } catch {}
  window.addEventListener("resize", alignGrain); setTimeout(alignGrain, 300);
  syncGrain();
  mainCol.appendChild(grid);
  mainCol.appendChild(el("div", { style: { display: "flex", gap: "8px", alignItems: "center", flexShrink: "0" } }, [statusEl, moreBtn, allBtn]));
  ov.appendChild(el("div", { style: { flex: "1", minHeight: "0", display: "flex", gap: "10px" } }, [sb.el, mainCol]));

  return {
    el: ov,
    show() { ov.style.display = "flex"; activeSub = ""; sb.state.tool = galleryTool; sb.state.path = rootSub(); sb.state.open.add(galleryTool.id + ":" + rootSub()); sb.refresh(); if (loadedImages.length) reload(); else reset(); },
    hide() { ov.style.display = "none"; },
  };
}
