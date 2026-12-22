// galleryLayout.ts — Grid / Masonry switch for the image galleries and the image gallery picker.
// Port of ComfyUI-TJ_NODE_STUDIO_ONE/web/shared/gallery_layout.js (node 53286f5).
//
// Grid keeps the gallery's own CSS grid untouched. Masonry turns the same element into a 1px-row grid: every
// tile is measured at its real height (so original aspect ratios and any caption are kept) and given a row span
// of that height, which makes the grid's auto-placement drop each tile into the shortest column. The column count
// follows the width (auto-fill, minmax(colMin, 1fr)). Tiles added, removed or finished loading, and width
// changes, re-measure on the next frame. One shared preference (localStorage) drives every mounted gallery.
import { phoneMedia, wirePhoneHeader } from "./galleryPhone";

const KEY = "tj_gallery_layout";
const EVENT = "tj-gallery-layout";
const SIZE_KEY = "tj_gallery_thumb";   // one thumbnail size (px, tile width) shared by every gallery, grid and masonry
const PHONE_SIZE_KEY = "tj_gallery_thumb_phone";   // phones remember their own size: a desktop size gives tiny pictures there
const sizeKey = () => (phoneMedia.matches ? PHONE_SIZE_KEY : SIZE_KEY);
export const THUMB_MIN = 80, THUMB_MAX = 480;

/** The thumbnail width the user chose (null = never chose: each gallery keeps its own default). */
export function getThumbSize(): number | null {
  try {
    const v = parseInt(localStorage.getItem(sizeKey()) || "", 10);
    return Number.isFinite(v) ? Math.min(THUMB_MAX, Math.max(THUMB_MIN, v)) : null;
  } catch { return null; }
}
function setThumbSize(v: number) {
  try { localStorage.setItem(sizeKey(), String(v)); } catch { /* not remembered in a private window */ }
  window.dispatchEvent(new Event(EVENT));
}

export type GalleryLayout = "grid" | "masonry";

export function getGalleryLayout(key = KEY, fallback: GalleryLayout = "grid"): GalleryLayout {
  try { const v = localStorage.getItem(key); return v === "masonry" || v === "grid" ? v : fallback; } catch { return fallback; }
}

function setGalleryLayout(mode: GalleryLayout, key = KEY) {
  try { localStorage.setItem(key, mode); } catch { /* private window: the choice just isn't remembered */ }
  window.dispatchEvent(new Event(EVENT));
}

/**
 * A tile's media box (sized by padding-top) that takes the media's own ratio in Masonry and keeps
 * `gridRatio` in Grid. Call with the <img> that loads into it. (node v1.98.7)
 */
export function ratioBox(box: HTMLElement, img: HTMLImageElement, gridRatio = "150%") {
  if (!document.getElementById("aos-ratio-box-css")) {
    const st = document.createElement("style"); st.id = "aos-ratio-box-css";
    st.textContent = '[data-aos-layout="masonry"] [data-aos-ratio]{padding-top:var(--aos-r)!important}';
    document.head.appendChild(st);
  }
  box.style.paddingTop = gridRatio;
  box.style.setProperty("--aos-r", gridRatio);
  box.dataset.aosRatio = "1";
  img.addEventListener("load", () => { if (img.naturalWidth) box.style.setProperty("--aos-r", `${(img.naturalHeight / img.naturalWidth) * 100}%`); });
}

/** The nearest ancestor (or the element itself) that actually scrolls vertically. */
function scrollerOf(node: HTMLElement): HTMLElement | null {
  for (let n: HTMLElement | null = node; n; n = n.parentElement) {
    const o = getComputedStyle(n).overflowY;
    if ((o === "auto" || o === "scroll") && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}

/**
 * Runs `fn` (which rebuilds the grid, e.g. after "Load more") and keeps the reader where they were: the scroll
 * position is put back as soon as the rebuilt content is tall enough again (thumbnails load over a moment).
 * Gives up as soon as the user scrolls, or after 3 seconds. (node v1.66.1)
 */
export function keepScroll(node: HTMLElement, fn: () => void) {
  const restore = scrollKeeper(node);
  fn();
  restore();
}

/** Remembers where the reader is now; the returned function puts them back (for rebuilds that are async). (node v1.98.5) */
export function scrollKeeper(node: HTMLElement) {
  const sc = scrollerOf(node);
  const top = sc ? sc.scrollTop : 0;
  return () => {
  if (!sc || !top) return;
  let done = false;
  const events = ["wheel", "pointerdown", "touchstart", "keydown"];
  const stop = () => { done = true; for (const e of events) sc.removeEventListener(e, stop); };
  for (const e of events) sc.addEventListener(e, stop, { passive: true });
  const until = performance.now() + 3000;
  const step = () => {
    if (done) return;
    sc.scrollTop = top;
    if (performance.now() >= until) { stop(); return; }
    setTimeout(step, Math.abs(sc.scrollTop - top) > 1 ? 50 : 200);
  };
  step();
  };
}

/**
 * grid: the gallery's tile container. topRow: where the toggle button goes (before `before`, else last).
 * colMin: minimum tile width in masonry. like: a sibling button whose look the toggle copies.
 */
export function mountGalleryLayout(
  grid: HTMLElement,
  topRow: HTMLElement,
  { colMin = 120, before = null, like = null, key = KEY, fallback = "grid" }: { colMin?: number; before?: HTMLElement | null; like?: HTMLElement | null; key?: string; fallback?: GalleryLayout } = {},
) {
  const original = {
    cols: grid.style.gridTemplateColumns, rows: grid.style.gridAutoRows,
    colGap: grid.style.columnGap, rowGap: grid.style.rowGap, gap: grid.style.gap,
  };
  const gap = parseFloat(grid.style.gap) || 6;
  let mode: GalleryLayout = getGalleryLayout(key, fallback);
  let frame = 0;

  const btn = document.createElement("button");
  btn.type = "button";
  if (like) btn.style.cssText = like.style.cssText;
  else btn.style.cssText = "cursor:pointer;font-family:inherit;font-size:12px;padding:5px 10px;border-radius:6px;border:none;background:#2a2a3a;color:#fff;";
  btn.addEventListener("click", () => setGalleryLayout(mode === "grid" ? "masonry" : "grid", key));
  if (before && before.parentNode === topRow) topRow.insertBefore(btn, before); else topRow.appendChild(btn);

  // Thumbnail size slider — the same value in every gallery, saved at once (node SPEC_RELAY_GALLERY_FOLDERS §5).
  const sizeWrap = document.createElement("label");
  sizeWrap.title = "Thumbnail size (same in every gallery, remembered)";
  sizeWrap.style.cssText = "display:flex;align-items:center;gap:4px;font-size:11px;color:#aaa;flex-shrink:0";
  const sizeIcon = document.createElement("span"); sizeIcon.textContent = "🔍";
  const size = document.createElement("input");
  size.type = "range"; size.min = String(THUMB_MIN); size.max = String(THUMB_MAX); size.step = "10";
  size.style.cssText = "width:110px;accent-color:#7612DA;cursor:pointer";
  size.addEventListener("input", () => setThumbSize(parseInt(size.value, 10)));
  sizeWrap.append(sizeIcon, size);
  topRow.insertBefore(sizeWrap, btn);
  wirePhoneHeader(topRow);

  function relayout() {
    frame = 0;
    if (mode !== "masonry" || !grid.clientWidth) return;
    // Measuring shrinks every tile for a moment, which would clamp the scroll position to the top: keep it.
    const sc = scrollerOf(grid), top = sc ? sc.scrollTop : 0;
    const tiles = [...grid.children] as HTMLElement[];
    tiles.forEach((t) => { t.style.alignSelf = "start"; t.style.gridRowEnd = "span 1"; });
    const heights = tiles.map((t) => t.offsetHeight);
    tiles.forEach((t, i) => { t.style.gridRowEnd = `span ${Math.max(1, Math.ceil(heights[i])) + gap}`; });
    if (sc && sc.scrollTop !== top) sc.scrollTop = top;
  }
  const schedule = () => { if (mode === "masonry" && !frame) frame = requestAnimationFrame(relayout); };

  function apply() {
    mode = getGalleryLayout(key, fallback);
    grid.dataset.aosLayout = mode;
    const px = getThumbSize();
    const phone = phoneMedia.matches;
    // phone: two columns until the user picks a size, and never wider than the screen
    const cols = (min: number) => (phone ? (px ? `repeat(auto-fill, minmax(min(100%, ${px}px), 1fr))` : "repeat(2, minmax(0, 1fr))") : `repeat(auto-fill, minmax(${min}px, 1fr))`);
    size.max = String(phone ? 360 : THUMB_MAX);
    if (document.activeElement !== size) size.value = String(px ?? (phone ? 160 : colMin));
    btn.textContent = mode === "masonry" ? "▦ Grid" : "▤ Masonry";
    btn.title = mode === "masonry" ? "Switch to the regular grid" : "Switch to masonry (original ratios, no gaps)";
    if (mode === "masonry") {
      grid.style.gridTemplateColumns = cols(px ?? colMin);
      grid.style.gridAutoRows = "1px";
      grid.style.columnGap = `${gap}px`;
      grid.style.rowGap = "0";
      schedule();
    } else {
      grid.style.gridTemplateColumns = px || phone ? cols(px ?? colMin) : original.cols;
      grid.style.gridAutoRows = original.rows;
      grid.style.columnGap = original.colGap;
      grid.style.rowGap = original.rowGap;
      grid.style.gap = original.gap;
      [...grid.children].forEach((t) => { (t as HTMLElement).style.alignSelf = ""; (t as HTMLElement).style.gridRowEnd = ""; });
    }
  }

  new ResizeObserver(schedule).observe(grid);
  new MutationObserver(schedule).observe(grid, { childList: true });
  grid.addEventListener("load", schedule, true);
  window.addEventListener(EVENT, apply);
  phoneMedia.addEventListener("change", apply);
  apply();
}
