// imageDownload.ts — "Image Download" for the big-image viewers of the galleries: a button and, for the app (where the
// browser's own right-click "Save image as" is not there), a right-click menu on the picture.
// The file is fetched and saved through a normal download, under its own file name.

/** Saves `url` to the computer as `filename` (the browser / app download). Returns false when it failed. */
export async function downloadImage(url: string, filename: string): Promise<boolean> {
  try {
    const r = await fetch(url, { credentials: "include" });
    if (!r.ok) throw new Error(String(r.status));
    const blob = await r.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href; a.download = filename || "image.png"; a.style.display = "none";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
    return true;
  } catch {
    return false;
  }
}

/** Right-click on the picture inside `host` opens a small "Image Download" menu. `get` gives the current file. */
export function attachImageContextMenu(host: HTMLElement, get: () => { url: string; name: string } | null) {
  attachMediaContextMenu(host, get, "⬇ Image Download", "img", downloadImage);
}

/** Same menu for any picture / clip inside `host` (`selector` finds it, `save` does the download). */
export function attachMediaContextMenu(host: HTMLElement, get: () => { url: string; name: string } | null, label: string, selector: string, save: (url: string, name: string) => unknown) {
  host.addEventListener("contextmenu", (e) => {
    // the picture itself (some viewers make the <img> click-through, so the host is the target) — not the buttons on it
    if (!(e.target instanceof Element) || e.target.closest("button")) return;
    if (!host.querySelector(selector)) return;
    const cur = get();
    if (!cur) return;
    e.preventDefault();
    const menu = document.createElement("div");
    Object.assign(menu.style, {
      position: "fixed", left: `${Math.min(e.clientX, window.innerWidth - 180)}px`, top: `${Math.min(e.clientY, window.innerHeight - 50)}px`,
      zIndex: "2147483000", background: "#181818", border: "1px solid #2a2a2a", borderRadius: "8px", padding: "4px",
      boxShadow: "0 8px 24px rgba(0,0,0,0.6)", minWidth: "160px",
    });
    const item = document.createElement("button");
    item.type = "button"; item.textContent = label;
    Object.assign(item.style, { width: "100%", textAlign: "left", cursor: "pointer", background: "transparent", color: "#dedede", border: "none", borderRadius: "5px", padding: "7px 10px", fontSize: "12px", fontFamily: "inherit" });
    item.addEventListener("mouseenter", () => (item.style.background = "#2a2a2a"));
    item.addEventListener("mouseleave", () => (item.style.background = "transparent"));
    const close = () => { menu.remove(); document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", onKey, true); };
    const outside = (ev: Event) => { if (!menu.contains(ev.target as Node)) close(); };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); close(); } };
    item.addEventListener("click", () => { close(); void save(cur.url, cur.name); });
    menu.appendChild(item);
    document.body.appendChild(menu);
    setTimeout(() => { document.addEventListener("pointerdown", outside, true); document.addEventListener("keydown", onKey, true); });
  });
}

/** Saves a clip. Same-origin files go straight to the browser's own download (no copy in memory, shows its own progress). */
export async function downloadVideo(url: string, filename: string): Promise<boolean> {
  try {
    const abs = new URL(url, location.href);
    if (abs.origin === location.origin) {
      const a = document.createElement("a");
      a.href = abs.href; a.download = filename || "video.mp4"; a.style.display = "none";
      document.body.appendChild(a); a.click(); a.remove();
      return true;
    }
  } catch { /* fall through to the fetch route */ }
  return downloadImage(url, filename);   // fetch + save works for any file
}
