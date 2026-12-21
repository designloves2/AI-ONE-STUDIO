// videoPicker.ts — pick a rendered clip as a reference video (SPEC_MINIMAX_H3_PER_CLIP_
// OVERRIDE.md §12; ported from ui_video_picker_minimax.js).
//
// A reference video is almost always something this tool made a moment ago, so browsing the
// output folder beats hunting for the file on disk and re-uploading a copy of it. The chosen
// clip is copied into ComfyUI's input folder, because that's the only place the loader nodes
// can read from.
import { mountVideoTile } from "../../shared/videoStill";
import { mountGalleryLayout, ratioBox } from "../../shared/galleryLayout";
import { el } from "../../shared/ui";
import { C, BRAND } from "../../identity";
import { copyOutputToInput, getClipLastFrame, listVideos } from "./api";
import { loadState } from "./core";
import { galleryPageSize, fetchFirst, mergeUnique, loadMoreButton } from "../../shared/galleryMore";
import { attachSensitiveToggle, mediaKey, isBlurred } from "../../shared/sensitiveMedia";

export interface PickerClip {
  filename: string;
  subfolder?: string;
}

/**
 * Open the picker. `onPick(inputFilename, clip)` receives the name of the copy in input/ and
 * the gallery item it came from.
 *
 * opts.mode: "video" (default) copies the whole clip as a reference video;
 *            "frame" copies only the clip's last frame (getClipLastFrame), to seed a
 *            continuation — SPEC_MINIMAX_H3_CONTINUE_AND_EXTEND.md §2.
 *
 * Hover plays the clip muted — with a wall of near-identical takes, a still first frame isn't
 * enough to tell them apart.
 */
export function openVideoGalleryPicker(
  onPick: (inputFilename: string, clip?: PickerClip) => void,
  opts: { mode?: "video" | "frame" } = {}
) {
  const frameMode = opts.mode === "frame";
  const box = el("div", {
    class: "flex flex-col overflow-hidden",
    style: { background: "#0e0e0e", border: `1px solid ${C.border}`, borderRadius: "10px", width: "860px", maxWidth: "94%", height: "80vh", boxShadow: "0 16px 50px rgba(0,0,0,0.65)" },
  });
  const head = el("div", { class: "flex items-center gap-2 shrink-0", style: { padding: "10px 12px", borderBottom: `1px solid ${C.border}` } }, [
    el("div", { text: frameMode ? "🖼 Pick a clip to continue from" : "🎞 Pick a reference video", class: "flex-1", style: { color: "#fff", fontSize: "13px", fontWeight: "700" } }),
  ]);
  // A fixed cell height, not aspect-ratio: a <video> whose metadata hasn't loaded yet has no
  // intrinsic size, so the ratio resolves to nothing and every cell collapses to a ~21px
  // sliver — which also means every clip fits one screen and the grid never scrolls.
  const grid = el("div", { class: "grid overflow-y-auto", style: { padding: "12px", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: "10px", flex: "1 1 auto", minHeight: "0" } });
  const status = el("div", { text: "loading…", class: "shrink-0", style: { padding: "8px 12px", fontSize: "11px", color: C.muted, borderTop: `1px solid ${C.border}` } });
  box.append(head, grid, status);

  const ov = el("div", { class: "fixed inset-0 z-[100050] flex items-center justify-center", style: { background: "rgba(0,0,0,0.72)" } }, [box]);
  const close = () => ov.remove();
  ov.addEventListener("mousedown", (e) => { if (e.target === ov) close(); });
  const closeBtn = el("button", { type: "button", text: "✕ Close", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "4px 10px", borderRadius: "6px", background: "transparent", color: C.err, border: `1px solid ${C.border}` } });
  closeBtn.addEventListener("click", close);
  head.appendChild(closeBtn);
  document.body.appendChild(ov);
  mountGalleryLayout(grid, head, { colMin: 170, before: closeBtn, key: "tj_gallery_layout_video_picker", fallback: "masonry" });

  type Clip = { filename: string; subfolder?: string };
  let items: Clip[] = [], total = 0;
  const fetchPage = (offset: number, limit: number) => listVideos(undefined, { offset, limit });
  const pageSize = galleryPageSize(loadState());
  const setStatus = () => {
    status.textContent = `${items.length} clips${items.length < total ? ` · ${items.length} / ${total} loaded` : ""} · hover to preview`;
  };

  const addCell = (it: { filename: string; subfolder?: string }) => {
      const url = `/view?filename=${encodeURIComponent(it.filename)}&subfolder=${encodeURIComponent(it.subfolder || "")}&type=output`;
      const cell = el("div", { class: "flex flex-col overflow-hidden cursor-pointer", style: { border: `1px solid ${C.border}`, borderRadius: "8px", background: "#000" } });
      // Portrait box that shows the whole frame; a still picture per card, the <video> only on hover. (node v1.98.7)
      const k = mediaKey(it.filename, it.subfolder || "");
      const media = el("div", { style: { position: "relative", width: "100%", height: "0" } });
      // A hidden clip never gets a video src: this is a one-click picker, so a CSS blur alone isn't enough.
      ratioBox(media, mountVideoTile(cell, media, it, url, () => !isBlurred(k)));
      attachSensitiveToggle(cell, media, k, "tl");
      cell.addEventListener("mouseenter", () => { if (!isBlurred(k)) cell.style.borderColor = BRAND; });
      cell.addEventListener("mouseleave", () => { cell.style.borderColor = C.border; });
      cell.append(media, el("div", { text: it.filename, title: it.filename, class: "overflow-hidden text-ellipsis whitespace-nowrap", style: { fontSize: "9.5px", color: C.muted, padding: "4px 5px" } }));

      cell.addEventListener("click", async () => {
        if (isBlurred(k)) return;
        status.textContent = frameMode ? "reading last frame…" : "copying to input…";
        try {
          const name = frameMode
            ? await getClipLastFrame(it.filename, it.subfolder || "")
            : await copyOutputToInput(it.filename, it.subfolder || "", "output");
          close();
          onPick(name, { filename: it.filename, subfolder: it.subfolder || "" });
        } catch (e: any) {
          status.textContent = `Could not use that clip: ${e?.message || e}`;
        }
      });
      grid.appendChild(cell);
  };

  // The button sits after the last cell; it is removed and re-added after every page.
  let moreBtn: HTMLElement | null = null;
  const updateMore = () => {
    moreBtn?.remove(); moreBtn = null;
    if (items.length >= total) return;
    const take = async (size: number) => {
      const d = await fetchPage(items.length, size);
      const fresh = mergeUnique(items, d.videos || []).slice(items.length);
      items = items.concat(fresh);
      total = (d.videos || []).length ? Number(d.total) || items.length : items.length;
      fresh.forEach(addCell);
      setStatus();
      return fresh.length;
    };
    moreBtn = loadMoreButton(
      async () => { await take(pageSize); updateMore(); },
      async () => { while (items.length < total && grid.isConnected) if (!await take(300)) break; updateMore(); });
    grid.appendChild(moreBtn);
  };

  (async () => {
    try {
      ({ rows: items, total } = await fetchFirst<Clip>(fetchPage, "videos", pageSize));
    } catch (e: any) {
      status.textContent = `Could not read the gallery: ${e?.message || e}`;
      return;
    }
    if (!items.length) { status.textContent = "No rendered clips yet."; return; }
    setStatus();
    items.forEach(addCell);
    updateMore();
  })();
}
