// galleryReel.ts — the strip at the bottom of the landing page: random pictures from every image gallery, pushed along one
// tile every 2 s. Web only. Pictures marked as hidden (👁) are never shown, whatever the gallery's Privacy / Show switches say.
// Fails closed: if the hidden list cannot be read from the server, nothing is shown.
import { IMAGE_GALLERY_TOOLS, resolveToolSubfolders, toolGalleryUrl } from "../shared/imageGalleryPicker";
import { isSensitive, mediaKey } from "../shared/sensitiveMedia";
import { applyThumb } from "../shared/thumbCache";
import { getComfyBase } from "../shared/comfyBase";
import { viewInterval } from "../shared/viewScope";
import { goTo } from "../router";
import type { ToolId } from "../shared/tools";

const STEP_MS = 2000;
const SLOTS = 12;          // more than fit on the widest screen; the rest is clipped
const PAGE = 200;          // the server hands out at most this many names per request
const PER_GALLERY = 2000;  // newest file names read from each gallery
const REFRESH_STEPS = 30;  // re-read the hidden list every minute

interface Pic { filename: string; subfolder: string; mtime?: number; tool: string; label: string }

const get = (url: string) => fetch(`${getComfyBase()}${url}`, { credentials: "include" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

async function hiddenSet(): Promise<Set<string> | null> {
  const d = await get("/tj_shared/sensitive_media");
  return d && d.ok && Array.isArray(d.items) ? new Set<string>(d.items) : null;
}

async function allPictures(): Promise<Pic[]> {
  await resolveToolSubfolders();
  const lists = await Promise.all(IMAGE_GALLERY_TOOLS.filter((t) => !(t as any).scope).map(async (t) => {
    const rows: any[] = [];
    for (let offset = 0; offset < PER_GALLERY; offset += PAGE) {
      const d = await get(toolGalleryUrl(t, offset, PAGE));
      rows.push(...(d?.images || []));
      if (!d?.images?.length || rows.length >= (d.total || 0)) break;
    }
    return rows
      .filter((i) => /\.(png|jpe?g|webp)$/i.test(i.filename))
      .map((i) => ({ filename: i.filename, subfolder: i.subfolder || "", mtime: i.mtime, tool: t.id, label: t.label }));
  }));
  return lists.flat();
}

const viewUrl = (p: Pic) =>
  `${getComfyBase()}/view?filename=${encodeURIComponent(p.filename)}&subfolder=${encodeURIComponent(p.subfolder)}&type=output&t=${p.mtime || ""}`;

export function mountGalleryReel(host: HTMLElement) {
  const section = document.createElement("section");
  section.style.display = "none";
  section.innerHTML = `<div class="aos-sec-h"><h2>From your galleries</h2><span>A random look at what you have made.</span></div>`;
  const view = document.createElement("div");
  view.className = "aos-reel";
  const track = document.createElement("div");
  track.className = "aos-reel-track";
  view.appendChild(track);
  section.appendChild(view);
  host.appendChild(section);

  let pool: Pic[] = [];
  let hidden = new Set<string>();
  const allowed = (p: Pic) => { const k = mediaKey(p.filename, p.subfolder); return !hidden.has(k) && !isSensitive(k); };
  const shown = () => new Set([...track.children].map((c) => (c as HTMLElement).dataset.key));

  function pick(): Pic | null {
    const on = shown();
    const free = pool.filter((p) => allowed(p) && !on.has(mediaKey(p.filename, p.subfolder)));
    if (!free.length) return null;
    // a random gallery first, then a random picture in it, so a small gallery shows up as often as a big one
    const tools = [...new Set(free.map((p) => p.tool))];
    const tool = tools[Math.floor(Math.random() * tools.length)];
    const own = free.filter((p) => p.tool === tool);
    return own[Math.floor(Math.random() * own.length)];
  }

  function tile(p: Pic): HTMLElement {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "aos-reel-tile";
    b.dataset.key = mediaKey(p.filename, p.subfolder);
    b.title = p.label;
    const im = document.createElement("img");
    im.alt = "";
    applyThumb(im, viewUrl(p));
    b.appendChild(im);
    b.addEventListener("click", () => goTo((p.tool === "minimaxh3" ? "minimax_h3" : p.tool) as ToolId));
    return b;
  }

  async function reload(): Promise<boolean> {
    const h = await hiddenSet();
    if (!h) { track.replaceChildren(); section.style.display = "none"; return false; }
    hidden = h;
    // a picture hidden since it was put on the strip leaves at once
    [...track.children].forEach((c) => { if (hidden.has((c as HTMLElement).dataset.key || "")) c.remove(); });
    return true;
  }

  let sliding = false;
  let steps = 0;
  async function step() {
    if (sliding || document.hidden || !track.isConnected || !pool.length) return;
    if (++steps % REFRESH_STEPS === 0 && !(await reload())) return;
    const next = pick();
    if (!next || track.children.length < 2) return;
    sliding = true;
    track.appendChild(tile(next));
    const first = track.firstElementChild as HTMLElement;
    const width = first.offsetWidth + parseFloat(getComputedStyle(track).columnGap || "0");
    track.style.transition = "transform .6s ease";
    track.style.transform = `translateX(-${width}px)`;
    setTimeout(() => {
      track.style.transition = "none";
      track.style.transform = "none";
      first.remove();
      sliding = false;
    }, 620);
  }

  void (async () => {
    if (!(await reload())) return;
    pool = await allPictures();
    for (let i = 0; i < SLOTS; i++) { const p = pick(); if (p) track.appendChild(tile(p)); }
    if (!track.children.length) return;
    section.style.display = "";
    // the page may already have been left while the galleries were loading
    if (section.isConnected) viewInterval(() => void step(), STEP_MS);
  })();
}
