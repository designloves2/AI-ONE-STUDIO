// modelRefresh.ts — model lists that follow the model folders (no reload, no "Refresh Models" click needed).
// ComfyUI has a refresh command; the web / app had only each Settings' manual "↻ Refresh Models" button, so a model or LoRA
// copied into a folder while the page was open stayed invisible. A tool's Settings registers its own refresh here; it runs
// when the window gets focus back (e.g. after copying files in Explorer), when the page becomes visible again, and when
// the pointer reaches any model picker (searchableSelect calls pulseModels). The refresh is applied only when the
// server's list really changed, so open dropdowns are not rebuilt for nothing.
import { viewCleanup, viewListener } from "./viewScope";

const THROTTLE_MS = 3000;
type Entry = { fetch: () => Promise<any>; apply: () => void | Promise<void>; last: string | null; busy: boolean };
const entries = new Set<Entry>();
let lastPulse = 0;

async function check(e: Entry) {
  if (e.busy) return;
  e.busy = true;
  try {
    const d = await e.fetch();
    if (!d || (typeof d === "object" && !Object.keys(d).length)) return;   // server unreachable: keep what is shown
    const snap = JSON.stringify(d);
    if (e.last !== null && snap !== e.last) await e.apply();
    e.last = snap;
  } catch { /* keep the last lists */ } finally { e.busy = false; }
}

/** Asks every registered tool to re-read its model lists (throttled unless forced). */
export function pulseModels(force = false) {
  const now = Date.now();
  if (!force && now - lastPulse < THROTTLE_MS) return;
  lastPulse = now;
  entries.forEach((e) => { void check(e); });
}

/**
 * Keeps one tool's model lists current while its screen is shown.
 * `fetch` returns the server's lists (e.g. the tool's getModels); `apply` re-reads and redraws them
 * (e.g. the Settings' Refresh Models handler). Removed when the screen is replaced.
 */
export function autoRefreshModels(fetch: () => Promise<any>, apply: () => void | Promise<void>) {
  const e: Entry = { fetch, apply, last: null, busy: false };
  entries.add(e);
  void check(e);   // baseline
  viewListener(window, "focus", () => pulseModels(true));
  viewListener(document, "visibilitychange", () => { if (document.visibilityState === "visible") pulseModels(true); });
  viewCleanup(() => entries.delete(e));
}
