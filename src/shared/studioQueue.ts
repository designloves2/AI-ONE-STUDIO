// studioQueue.ts — Next Gen: one queue for every model, video and image (node web/shared/studio_queue.js + gen_queue.js).
// An entry is a snapshot of one screen's panel; when its turn comes that screen takes it on and runs its own Generate, so the
// preview, result and metadata stay with that model. The queue is kept on disk and carries on by itself after an interruption.
import { BRAND, C } from "../tools/krea2/core";
import { ensureScreen, pinScreen } from "../router";
import { TOOLS, type ToolId } from "./tools";
import { viewInterval } from "./viewScope";

export interface QueueScreen {
  /** The panel as it is now. */
  snapshot: () => any;
  /** Put a snapshot on the panel. */
  apply: (state: any) => void;
  /** Run this screen's own Generate; resolves when the run is over with the error text, or "". */
  run: () => Promise<string>;
  /** This screen is generating right now. */
  busy: () => boolean;
  genBtn: HTMLElement;
  stopBtn: HTMLElement;
  previewBox: HTMLElement;
}
interface Item { model: ToolId; state: any; _qTries?: number }

const FILE = "tj_queue_web.json";
const MAX_TRIES = 3; // an entry cut off this many times is dropped (it may be what crashes the server)
const screens = new Map<ToolId, QueueScreen>();
const controls = new Map<ToolId, { next: HTMLButtonElement; line: HTMLElement }>();
let items: Item[] = [], current: Item | null = null;
let lost = false; // the server dropped the prompt of the entry in flight (comfyRun.ts says so just before that run ends)
let ready = false, started = false, paused = false, pumping = false, leaving = false, failed = ""; // failed: one line per entry that failed
let ov: HTMLElement | null = null, list: HTMLElement | null = null, goBtn: HTMLButtonElement | null = null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mk = (tag: string, css: string, text?: string) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; };
const BTN = `flex-shrink:0;padding:6px 10px;border-radius:7px;cursor:pointer;font-size:12px;border:1px solid ${C.border};color:${C.text};`;
const anyBusy = () => [...screens.values()].some((s) => s.busy());
const label = (id: ToolId) => TOOLS.find((t) => t.id === id)?.label.replace(" ONE STUDIO", "") || id;

export function hoverLift(b: HTMLElement) {
  b.style.transition = "filter 0.1s";
  b.addEventListener("mouseenter", () => { b.style.filter = "brightness(1.15)"; });
  b.addEventListener("mouseleave", () => { b.style.filter = "none"; });
  return b;
}

// ── disk (ComfyUI user data; this browser when there is no ComfyUI) ─────────
let chain: Promise<unknown> = Promise.resolve();
function save() {
  if (!ready) return;
  const body = JSON.stringify({ current, items, paused, ts: Date.now() });
  localStorage.setItem(FILE, body);
  chain = chain.then(() => fetch(`/userdata/${FILE}?overwrite=true`, { method: "POST", body })).catch(() => {});
}
// Whichever copy is newer: a reload can cut off the write to disk, never the one in this browser.
async function read(): Promise<any> {
  const parse = (t: string | null) => { try { return JSON.parse(t || "null"); } catch { return null; } };
  const here = parse(localStorage.getItem(FILE));
  let disk: any = null;
  try { const r = await fetch(`/userdata/${FILE}`, { cache: "no-store" }); if (r.ok) disk = await r.json(); } catch { /* no ComfyUI */ }
  return (here?.ts || 0) > (disk?.ts || 0) ? here : disk || here;
}
async function serverAlive(): Promise<boolean> {
  try { return (await fetch("/queue", { cache: "no-store" })).ok; } catch { return false; }
}
async function waitIdle(): Promise<void> {
  for (;;) {
    try {
      const d = await (await fetch("/queue", { cache: "no-store" })).json();
      if (!d.queue_running.length && !d.queue_pending.length) return;
    } catch { /* server down: ask again */ }
    await sleep(3000);
  }
}

// ── screen ──────────────────────────────────────────────────────────────────
function summary(it: Item): string {
  const s = it.state || {};
  const clips = Array.isArray(s.prompts) ? s.prompts.find((p: any) => p && p.enabled !== false && String(p.text || "").trim())?.text : s.prompts?.[s.mode];
  const text = clips ?? Object.entries(s).find(([k, v]) => /prompt/i.test(k) && !/negative|system|Ko$|View$|Newest$/i.test(k) && typeof v === "string" && v.trim())?.[1] ?? "";
  return `${label(it.model)} · ${s.mode || s.generationMode || ""} · ${String(text).slice(0, 60)}`;
}

function paint() {
  save();
  const busy = anyBusy();
  for (const c of controls.values()) {
    c.next.style.display = busy || current ? "" : "none";
    c.next.textContent = `⏭ Next Gen\n(${items.length})`;
    c.next.style.background = items.length ? BRAND : C.bg2;
    c.line.textContent = `📋 대기열: 진행 ${current || busy ? 1 : 0} · 대기 ${items.length}${paused && items.length ? " · ⏸ 멈춤" : ""}${failed ? " · ⚠ 오류" : ""}`;
    c.line.style.color = current || items.length ? "#ffffff" : "#9aa0a6";
    if (paused && items.length) {
      const chip = mk("span", `display:inline-block;margin-left:8px;padding:1px 8px;border-radius:5px;background:${BRAND};color:#fff;font-weight:700;cursor:pointer;`, "▶ 이어서 진행");
      chip.addEventListener("click", (e) => { e.stopPropagation(); resume(); });
      c.line.append(hoverLift(chip));
    }
  }
  if (ov?.isConnected) renderList();
}

function renderList() {
  if (!list || !goBtn) return;
  list.replaceChildren();
  goBtn.style.display = paused && items.length ? "" : "none";
  if (failed) list.append(mk("div", "color:#ff8a8a;font-size:12px;white-space:pre-line;", failed));
  if (current) list.append(mk("div", "font-size:12px;color:#fff;", `▶ ${summary(current)}`));
  items.forEach((it, i) => {
    const row = mk("div", `display:flex;align-items:center;gap:8px;background:${C.bg1};border:1px solid ${C.border};border-radius:8px;padding:6px 10px;`);
    const x = mk("button", BTN + "background:#c0392b;color:#fff;", "✕") as HTMLButtonElement;
    x.type = "button"; x.onclick = () => { items.splice(i, 1); paint(); };
    row.append(mk("b", `color:${BRAND};font-size:12px;`, "#" + (i + 1)), mk("div", "flex:1;font-size:12px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;", summary(it)), x);
    list!.append(row);
  });
  if (!current && !items.length) list.append(mk("div", `font-size:12px;color:${C.muted};`, "Nothing queued."));
}

// The list covers that screen's preview area.
function openList(box: HTMLElement) {
  if (ov?.parentElement === box) { ov.remove(); return; }
  ov?.remove();
  ov = mk("div", `position:absolute;inset:0;z-index:60;box-sizing:border-box;display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:8px;background:${C.bg0};color:${C.text};cursor:default;`);
  for (const t of ["click", "dblclick", "pointerdown", "mousedown", "wheel"]) ov.addEventListener(t, (e) => e.stopPropagation());
  const head = mk("div", "display:flex;gap:8px;align-items:center;");
  const clearBtn = mk("button", BTN + `background:${C.bg2};`, "Clear all") as HTMLButtonElement;
  const close = mk("button", BTN + `background:${C.bg2};`, "Close") as HTMLButtonElement;
  clearBtn.type = close.type = "button";
  clearBtn.onclick = () => { items = []; failed = ""; paused = false; paint(); };
  close.onclick = () => ov?.remove();
  hoverLift(clearBtn); hoverLift(close);
  head.append(mk("b", "flex:1;font-size:13px;color:#fff;", "Next Gen queue"), clearBtn, close);
  list = mk("div", "display:flex;flex-direction:column;gap:6px;overflow-y:auto;flex:1;min-height:0;");
  goBtn = mk("button", BTN + `background:${BRAND};color:#fff;flex-shrink:0;`, "▶ 이어서 진행") as HTMLButtonElement;
  goBtn.type = "button"; goBtn.onclick = resume; hoverLift(goBtn);
  ov.append(head, list, goBtn); box.append(ov); // the button stays at the bottom; only the list scrolls
  renderList();
}

/** Puts 📋 + ⏭ Next Gen beside a screen's Generate button and lets the queue drive that screen. */
export function registerQueueScreen(id: ToolId, scr: QueueScreen): void {
  screens.set(id, scr);
  const { genBtn, stopBtn } = scr;
  const next = mk("button", BTN + "white-space:pre;line-height:1.25;", "⏭ Next Gen") as HTMLButtonElement;
  next.type = "button";
  next.title = "Add this panel, as it is now, to the queue.";
  next.onclick = async () => {
    // a mask painted but not saved yet goes with the entry, as Generate would send it
    for (const el of genBtn.closest("[data-screen]")?.querySelectorAll<HTMLElement>("[data-tj-mask]") ?? []) {
      if (el.offsetParent) await (el as any)._tjFlush?.().catch(() => false);
    }
    items.push({ model: id, state: scr.snapshot() });
    paused = false;
    paint(); void pump();
  };
  const line = mk("div", "cursor:pointer;font-size:11px;text-align:center;padding:5px 8px;user-select:none;border-radius:6px;border:1px solid #4a4a52;background:#26262b;flex-shrink:0;");
  line.title = "대기열 목록 열기";
  line.onclick = () => openList(scr.previewBox);
  line.onmouseenter = () => { line.style.borderColor = BRAND; };
  line.onmouseleave = () => { line.style.borderColor = "#4a4a52"; };
  // Generate, Stop and Next Gen share one row; the queue line sits between the backend switch and that row
  const row = mk("div", "display:flex;gap:6px;align-items:stretch;");
  row.dataset.genRow = "1";
  // a column of its own: some screens hand us buttons that sit in a wrapping row
  const stack = mk("div", "display:flex;flex-direction:column;gap:6px;width:100%;min-width:0;");
  genBtn.parentElement!.insertBefore(stack, genBtn);
  genBtn.style.flex = stopBtn.style.flex = "1";
  row.append(genBtn, stopBtn, next);
  stack.append(line, row);
  controls.set(id, { next, line });
  // once a screen generates it is kept, so its result is still there on the way back
  genBtn.addEventListener("click", () => { pinScreen(id); window.setTimeout(paint, 100); });
  // the user's own Stop pauses the queue (the stopped entry is dropped, the rest wait for ▶ 이어서 진행)
  stopBtn.addEventListener("click", (e) => { if (e.isTrusted) { paused = true; current = null; paint(); } });
  let was = false;
  viewInterval(() => { const now = anyBusy(); if (now !== was) { was = now; paint(); } }, 500);
  paint();
}

function resume() { paused = false; paint(); void pump(); }

async function run(it: Item): Promise<string> {
  const fresh = !screens.has(it.model);
  ensureScreen(it.model);
  const scr = screens.get(it.model);
  if (!scr) throw new Error(`${label(it.model)} is not available`);
  if (fresh) await sleep(3000); // a screen drawn just now may first pick up a run of its own
  while (scr.busy()) await sleep(700);
  const before = scr.snapshot();
  let touched = false;
  const host = scr.genBtn.closest<HTMLElement>("[data-screen]");
  const mark = (e: Event) => { if (e.isTrusted) touched = true; };
  host?.addEventListener("input", mark, true); host?.addEventListener("change", mark, true);
  // a model reports failures with alert(), which would hold the queue until someone clicks
  const realAlert = window.alert;
  let error = "";
  window.alert = (m?: any) => { error = String(m); };
  try {
    scr.apply(it.state); // and generate at once: no gap for the panel to change in between
    error = (await scr.run()) || error;
  } finally {
    window.alert = realAlert;
    host?.removeEventListener("input", mark, true); host?.removeEventListener("change", mark, true);
  }
  // give the panel back what was on it, unless the user edited it meanwhile or the result would be hidden by the switch
  if (!touched && before.mode === it.state.mode) scr.apply(before);
  return error;
}

async function pump() {
  if (pumping || !started) return;
  pumping = true;
  try {
    while (!paused && !leaving && items.length) {
      while (anyBusy()) await sleep(700);
      if (paused || leaving || !items.length) break;
      if (!(await serverAlive())) { await waitIdle(); continue; }
      current = items.shift()!;
      current._qTries = (current._qTries || 0) + 1;
      lost = false;
      paint();
      let error = "";
      try { error = await run(current); } catch (e: any) { error = e.message || String(e); }
      if (leaving) break; // the page is going away: what is saved stays as it is
      if (!current) continue; // the user stopped the queue
      if (lost || !(await serverAlive())) { items.unshift(current); current = null; paint(); await waitIdle(); continue; }
      if (error) failed += `${failed ? "\n" : ""}${label(current.model)}: ${error}`;
      current = null; paint();
    }
  } finally { pumping = false; paint(); }
}

/** Takes the saved queue back at once, and carries on when the server is idle. Call once at start. */
export async function startStudioQueue(): Promise<void> {
  window.addEventListener("beforeunload", (e) => { if (current || items.length) { e.preventDefault(); e.returnValue = ""; } });
  window.addEventListener("tj-run-lost", () => { if (current) lost = true; });
  window.addEventListener("pagehide", () => { leaving = true; ready = false; });
  // A video run cut off by the reload is redone by that screen itself: don't run the entry that was in flight twice.
  const left: ToolId[] = [];
  if (localStorage.getItem("aos_mmh3_run_progress")) left.push("minimax_h3");
  if (/"_relay":\s*\{/.test(localStorage.getItem("ltx25_one_state_v1") || "")) left.push("ltx25");
  // Read before anything is added or saved, so an entry added while the server is still busy is kept on disk too.
  const d = await read();
  const cut: Item | null = d?.current && !left.includes(d.current.model) ? d.current : null;
  const saved: Item[] = [cut, ...(d?.items || [])].filter((x): x is Item => !!x && (x._qTries || 0) < MAX_TRIES);
  paused = !!d?.paused && !items.length;
  items = [...saved, ...items]; ready = true; paint();
  await waitIdle(); await sleep(5000);
  for (const id of left) ensureScreen(id); // drawn wherever the page came back to
  if (left.length) await sleep(5000);
  started = true;
  if (items.length) void pump();
}
