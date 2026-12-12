// genLock.ts — one picture at a time across the image models (node v1.89.8, one_node_image_studio.js busyModel / syncGen).
// While one model generates, every Generate button reads "⏳ <model> generating…" and ignores clicks. The node keeps all
// model panes alive and reads their buttons; the web redraws a screen on every visit, so the running job is held here.
import { viewInterval } from "./viewScope";

const LABELS = {
  krea2: "Krea 2", moss: "Moss", zimage: "Z-Image", anima: "Anima", sdxl: "SDXL",
  qwen21: "Qwen 2.1", ideogram46: "Ideogram 4.6", qwen2511: "Qwen 2511", klein: "Flux 2 Klein",
};
export type GenKey = keyof typeof LABELS;

let busy: { key: GenKey } | null = null;

/** Takes the lock; returns its release, or null while another job holds it. */
export function holdGen(key: GenKey): (() => void) | null {
  if (busy) return null;
  const mine = (busy = { key });
  return () => { if (busy === mine) busy = null; };
}

/** The Generate click: ignored while any model is generating. */
export async function runGen(key: GenKey, run: () => Promise<unknown>): Promise<void> {
  const release = holdGen(key);
  if (!release) return;
  try { await run(); } finally { release(); }
}

/** Stop gave up waiting for the job to answer: free the lock. */
export function dropGen(key: GenKey): void {
  if (busy?.key === key) busy = null;
}

/** Keeps this screen's Generate button in step with the lock. The disabled attribute is left alone. */
export function mountGenLock(btn: HTMLButtonElement): void {
  const sync = () => {
    if (busy) {
      const text = `⏳ ${LABELS[busy.key]} generating…`;
      if (btn.textContent !== text) btn.textContent = text;
      btn.dataset.tjLocked = "1"; btn.style.opacity = "0.5"; btn.style.cursor = "not-allowed";
    } else if (btn.dataset.tjLocked) {
      delete btn.dataset.tjLocked; btn.textContent = "▶ Generate"; btn.style.opacity = ""; btn.style.cursor = "pointer";
    }
  };
  sync();
  viewInterval(sync, 250);
}
