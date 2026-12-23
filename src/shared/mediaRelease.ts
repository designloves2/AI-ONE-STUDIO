// mediaRelease.ts — let go of <video>/<audio> elements that are no longer needed.
// Dropping an element, or only clearing its src, leaves the half-read request open; a couple of those
// on large files stop ComfyUI (Windows) from sending or receiving any other file. (Canvers 0492776)

/** Ends the download of an element that has been read or closed. */
export function releaseMedia(m: HTMLMediaElement): void {
  try { m.pause(); m.removeAttribute("src"); m.load(); } catch { /* already gone */ }
}

/**
 * A screen redrawn twice in a row drops players before they ever reach the page, which the observer below
 * cannot see. The shared el() helpers call this: a player still not on the page after a moment is let go.
 */
export function releaseIfUnused(n: Node): void {
  if (!(n instanceof HTMLMediaElement)) return;
  setTimeout(() => { if (!n.isConnected && n.hasAttribute("src")) releaseMedia(n); }, 1500);
}

/** Does the same for every player taken off the page (moved ones are left alone). Call once per page. */
export function releaseRemovedMedia(root: Node): void {
  new MutationObserver((list) => {
    const gone: HTMLMediaElement[] = [];
    for (const m of list) m.removedNodes.forEach((n) => {
      if (n instanceof HTMLMediaElement) gone.push(n);
      else if (n instanceof Element) gone.push(...n.querySelectorAll<HTMLMediaElement>("video,audio"));
    });
    if (gone.length) setTimeout(() => {
      for (const g of gone) if (!g.isConnected && g.hasAttribute("src")) releaseMedia(g);
    }, 0);
  }).observe(root, { childList: true, subtree: true });
}
