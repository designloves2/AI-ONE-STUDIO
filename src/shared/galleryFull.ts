// galleryFull.ts — full-window galleries + the P key (node SPEC_RELAY_GALLERY_FOLDERS §4).
// A gallery overlay covers the whole window (100vw x 100vh, above the page's own menu) instead of the tool panel,
// and pressing P while the pointer is over a tool's Gallery button opens that gallery.
import { viewListener, viewCleanup } from "./viewScope";

let hotkeyOn = false;

/** Makes a gallery overlay fill the window. Call once on the overlay element; show/hide keep working via style.display. */
export function fullWindowGallery(ov: HTMLElement, z = "9997") {
  Object.assign(ov.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", zIndex: z, borderRadius: "0", boxSizing: "border-box" });
  ov.setAttribute("data-tj-gallery", "1");
  wireGalleryHotkey();
}

/** P opens the gallery of the tool whose Gallery button the pointer is over; Esc closing stays with each gallery. */
function wireGalleryHotkey() {
  if (hotkeyOn) return;
  hotkeyOn = true;
  viewCleanup(() => { hotkeyOn = false; });
  viewListener(document, "keydown", (e) => {
    if (e.key !== "p" && e.key !== "P") return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    if (document.querySelector("[data-tj-gallery]:not([style*='display: none'])")) return;   // one is open already
    const hov = Array.from(document.querySelectorAll("button:hover")).pop() as HTMLElement | undefined;
    if (hov && /^Gallery/i.test(hov.title || "")) { e.preventDefault(); hov.click(); }
  });
}
