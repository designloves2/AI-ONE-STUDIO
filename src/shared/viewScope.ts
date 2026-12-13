// viewScope.ts — timers and global listeners that belong to the tool screen currently shown.
// router.ts re-renders the whole screen on every hash change, so a view that starts a setInterval or adds a document / window
// listener itself must give it back when the screen is replaced; otherwise every visit adds another copy that keeps running
// (e.g. one more ComfyUI /queue poll every 4 s, also on the landing page). Register through these helpers and the router calls
// disposeView() before it draws the next screen.
// A screen that has generated (or that the Next Gen queue drives) is kept alive and only hidden (node: model panes stay mounted),
// so every screen owns its own scope.
export interface ViewScope { host: HTMLElement | null; cleanups: Array<() => void> }
export const createScope = (host: HTMLElement | null): ViewScope => ({ host, cleanups: [] });
let current: ViewScope = createScope(null);

/** Runs `fn` with `scope` as the owner of everything it registers. */
export function inScope<T>(scope: ViewScope, fn: () => T): T {
  const prev = current;
  current = scope;
  try { return fn(); } finally { current = prev; }
}
/** The screen the user is looking at owns what gets registered later (from its own clicks). */
export function setCurrentScope(scope: ViewScope): void { current = scope; }

/** setInterval that stops when its screen is thrown away. */
export function viewInterval(fn: () => void, ms: number): number {
  const id = window.setInterval(fn, ms);
  current.cleanups.push(() => window.clearInterval(id));
  return id;
}

/** addEventListener on a global target (document / window). Removed with its screen; silent while the screen is hidden. */
export function viewListener<K extends keyof DocumentEventMap>(target: Document, type: K, fn: (e: DocumentEventMap[K]) => void, opts?: boolean | AddEventListenerOptions): void;
export function viewListener<K extends keyof WindowEventMap>(target: Window, type: K, fn: (e: WindowEventMap[K]) => void, opts?: boolean | AddEventListenerOptions): void;
export function viewListener(target: Document | Window, type: string, fn: (e: any) => void, opts?: boolean | AddEventListenerOptions): void {
  const scope = current;
  const guarded = (e: any) => { if (scope.host?.style.display !== "none") fn(e); };
  target.addEventListener(type, guarded, opts);
  scope.cleanups.push(() => target.removeEventListener(type, guarded, opts));
}

/** Runs `fn` when its screen is thrown away. */
export function viewCleanup(fn: () => void): void {
  current.cleanups.push(fn);
}

export function disposeScope(scope: ViewScope): void {
  while (scope.cleanups.length) {
    try { scope.cleanups.pop()!(); } catch { /* a cleanup must never block the next screen */ }
  }
}
