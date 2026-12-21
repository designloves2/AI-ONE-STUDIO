// videoStill.ts — a still picture for a video card, without keeping a <video> per card.
// Port of the node's web/shared/video_still.js (v1.98.7). Output clips use the server's first-frame JPEG;
// anything it cannot make (input folder clips) is grabbed in the browser: on-screen cards only, a few at a time.
import { getComfyBase } from "./comfyBase";

const queue: { img: HTMLImageElement; url: string }[] = [];
let running = 0;

function pump() {
  while (running < 3 && queue.length) {
    const { img, url } = queue.shift()!;
    if (!img.isConnected) continue;
    running++;
    const v = document.createElement("video");
    v.muted = true; v.preload = "auto"; v.crossOrigin = "use-credentials";
    let done = false;
    const finish = () => {
      if (done) return;
      done = true; clearTimeout(timer); running--;
      v.removeAttribute("src"); v.load(); pump();
    };
    const timer = setTimeout(finish, 8000);
    v.addEventListener("loadeddata", () => {
      try {
        const c = document.createElement("canvas");
        c.width = 320; c.height = Math.max(1, Math.round((320 * v.videoHeight) / v.videoWidth));
        c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
        img.src = c.toDataURL("image/jpeg", 0.8);
      } catch { /* leave the card black; hovering still plays it */ }
      finish();
    });
    v.addEventListener("error", finish);
    v.src = url;
  }
}

const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    seen.unobserve(e.target);
    queue.push({ img: e.target as HTMLImageElement, url: (e.target as HTMLElement).dataset.aosVideo! });
  }
  pump();
});

/** Fill `img` with a still of the clip. `url` plays it. */
export function setVideoStill(img: HTMLImageElement, row: { filename: string; subfolder?: string }, url: string) {
  const grab = () => {
    img.style.opacity = "0";
    img.addEventListener("load", () => { img.style.opacity = "1"; });
    img.dataset.aosVideo = url;
    img.removeAttribute("src");
    seen.observe(img);
  };
  if (/[?&]type=input(&|$)/.test(url)) { grab(); return; }
  img.addEventListener("error", grab, { once: true });
  img.loading = "lazy";
  img.src = `${getComfyBase()}/minimax_h3_one/thumb?filename=${encodeURIComponent(row.filename)}&subfolder=${encodeURIComponent(row.subfolder || "")}`;
}

const FILL = "position:absolute;left:0;top:0;width:100%;height:100%;object-fit:contain;display:block;";

/** A still in `box`; the <video> exists only while the pointer is over `cell`, so "Load All" does not open hundreds of decoders. */
export function mountVideoTile(cell: HTMLElement, box: HTMLElement, row: { filename: string; subfolder?: string }, url: string, canPlay: () => boolean = () => true): HTMLImageElement {
  const still = document.createElement("img");
  still.style.cssText = FILL;
  box.appendChild(still);
  setVideoStill(still, row, url);
  let vid: HTMLVideoElement | null = null;
  cell.addEventListener("mouseenter", () => {
    if (vid || !canPlay()) return;
    vid = document.createElement("video");
    vid.src = url; vid.muted = true; vid.playsInline = true; vid.loop = true;
    vid.style.cssText = FILL;
    box.appendChild(vid);
    vid.play().catch(() => {});
  });
  cell.addEventListener("mouseleave", () => {
    if (!vid) return;
    vid.pause(); vid.removeAttribute("src"); vid.load(); vid.remove(); vid = null;
  });
  return still;
}
