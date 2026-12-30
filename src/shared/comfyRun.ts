// comfyRun.ts — sending a graph to ComfyUI, stopping it and noticing that it is gone (node web/shared/comfy_run.js).
// The ComfyUI server is shared with other apps, so Stop only ever touches our own prompt: a bare /interrupt ends
// whatever is running, whoever queued it.
import { getComfyBase } from "./comfyBase";
import { rhMaybe, rhDone, rhStop } from "./rhScreen";
import { translationsFirst } from "./bilingual";
import { tjPath, tjHeaders } from "./tjMark";

export const LOST_MESSAGE = "ComfyUI restarted or dropped this job, so it will not finish. Press Generate again.";
const call = (path: string, init?: RequestInit) => fetch(`${getComfyBase()}${path}`, { ...init, credentials: "include" });
const post = (path: string, body: unknown) => call(tjPath(path), { method: "POST", headers: tjHeaders(), body: JSON.stringify(body) });
const historyOf = async (id: string): Promise<any> => (await (await call(`/history/${id}`)).json())[id] || null;
async function isQueued(id: string): Promise<boolean> {
  const r = await call("/queue");
  if (!r.ok) throw new Error("no answer");
  const q = await r.json();
  return [...q.queue_running, ...q.queue_pending].some((it: any) => it[1] === id);
}

/** Stop one prompt: taken out of the queue while it waits, interrupted while it runs. */
export async function stopPrompt(id: string | null | undefined): Promise<void> {
  if (!id) return;
  try { await post("/queue", { delete: [id] }); await post("/interrupt", { prompt_id: id }); } catch { /* no server */ }
}

/** True when the server answers and knows nothing about this prompt: not waiting, not running, not finished. */
export async function promptGone(id: string): Promise<boolean> {
  try { return !(await isQueued(id)) && !(await historyOf(id)); } catch { return false; }   // no answer yet: keep waiting
}

/** The error of a failed history entry: "cancelled" after a Stop, else ComfyUI's own message. */
export function historyError(entry: any): Error {
  const m: any[] = entry?.status?.messages || [];
  if (m.some((x) => x?.[0] === "execution_interrupted")) return new Error("cancelled");
  return new Error(m.find((x) => x?.[0] === "execution_error")?.[1]?.exception_message || "generation failed");
}

/** The error for a prompt that is gone; the Next Gen queue hears about it first and runs the entry again. */
export function lostError(): Error {
  window.dispatchEvent(new CustomEvent("tj-run-lost"));
  return new Error(LOST_MESSAGE);
}

/** a run the user ended; every screen shows it as a cancel, not as an error */
export const isCancel = (e: any): boolean => /^(cancelled|Stopped\.)$/.test(e?.message || "");

/** Waits for a prompt this page has queued → its history entry. Throws "cancelled", ComfyUI's error, or that it is gone. */
export async function waitPrompt(id: string, { cancelled, pollMs = 2000 }: { cancelled?: () => boolean; pollMs?: number } = {}): Promise<any> {
  for (let n = 1; ; n++) {
    await new Promise((r) => setTimeout(r, pollMs));
    if (cancelled?.()) throw new Error("cancelled");
    let e: any = null;
    try { e = await historyOf(id); } catch { continue; }      // no answer: ask again
    if (e?.status?.status_str === "error") throw historyError(e);
    if (e?.status?.completed || e?.status?.status_str === "success") return e;
    if (!e && n % 5 === 0 && await promptGone(id)) throw cancelled?.() ? new Error("cancelled") : lostError();
  }
}

export interface TrackedRun {
  id: string | null;
  stopped: boolean;
  /** the stopped prompt was only waiting: it leaves no event behind */
  onStopped?: () => void;
  stop(): Promise<void>;
  /** ComfyUI has answered with the prompt id */
  queued(id: string): Promise<void>;
  end(): void;
}

/** The prompts one module has in flight, so that its Stop reaches exactly those (and the screen's RunningHub task). */
export function createTracker() {
  const runs = new Set<TrackedRun>();
  return {
    start(): TrackedRun {
      const run: TrackedRun = {
        id: null, stopped: false,
        async stop() {
          run.stopped = true;
          if (!run.id) return;                      // still being sent: queued() finishes the job
          await stopPrompt(run.id);
          try { if (!(await isQueued(run.id)) && !(await historyOf(run.id))) run.onStopped?.(); } catch { /* the poll settles it */ }
        },
        async queued(id) { run.id = id; if (run.stopped) await run.stop(); },
        end() { runs.delete(run); },
      };
      runs.add(run);
      return run;
    },
    async interrupt(): Promise<void> { rhStop(); await Promise.all([...runs].map((r) => r.stop())); },
  };
}

export interface QueueResult { byNode: Record<string, any> }
export interface QueueOptions {
  onProgress?: (v: number, m: number) => void;
  /** always on this computer, whatever the backend switch says */
  local?: boolean;
  /** the switch as it was when this run started */
  rh?: boolean;
}
interface ComfyApi {
  clientId: string;
  ensureConnected: () => Promise<void>;
  addEventListener: (type: string, fn: (d: any) => void) => void;
  removeEventListener: (type: string, fn: (d: any) => void) => void;
}

/** { queuePrompt, interrupt } for an image screen. */
export function createRunner(screen: string, api: ComfyApi) {
  const tracker = createTracker();

  const here = (graph: Record<string, any>, run: TrackedRun, opts: QueueOptions) => new Promise<QueueResult>(async (resolve, reject) => {
    const outputs: Record<string, Record<string, any>> = {};   // per prompt: the first events can arrive before the answer to /prompt
    let settled = false, timer: ReturnType<typeof setInterval> | undefined, ticks = 0;
    const finish = (settle: () => void) => {
      if (settled) return;
      settled = true; clearInterval(timer);
      for (const [name, fn] of events) api.removeEventListener(name, fn);
      settle();
    };
    const fail = (e: unknown) => finish(() => reject(e));
    const mine = (d: any) => !!run.id && d?.prompt_id === run.id;
    const cancel = (d: any) => { if (mine(d)) fail(new Error("cancelled")); };
    const events: [string, (d: any) => void][] = [
      ["progress", (d) => { if (mine(d) && d.max) opts.onProgress?.(d.value, d.max); }],
      ["executed", (d) => { if (d?.prompt_id && d.node != null && d.output) (outputs[d.prompt_id] ??= {})[d.node] = d.output; }],
      ["execution_success", (d) => { if (mine(d) && outputs[run.id!]) finish(() => resolve({ byNode: outputs[run.id!] })); }],
      ["execution_error", (d) => { if (mine(d)) fail(new Error(d.exception_message || "generation failed")); }],
      ["execution_cancelled", cancel],
      ["execution_interrupted", cancel],
    ];
    run.onStopped = () => fail(new Error("cancelled"));
    try {
      await api.ensureConnected();
      for (const [name, fn] of events) api.addEventListener(name, fn);
      await translationsFirst(() => run.stopped);
      if (run.stopped) throw new Error("cancelled");
      const data = await (await post("/prompt", { prompt: graph, client_id: api.clientId })).json();
      if (data.error) {
        const nodes = Object.keys(data.node_errors || {});
        throw new Error((data.error.message || "queue failed") + (nodes.length ? ` (${nodes.join(", ")})` : ""));
      }
      await run.queued(data.prompt_id);
    } catch (e) { fail(e); return; }
    if (settled) return;
    // The websocket events can be missed (reload, reconnect, restart); the history and the queue say the same thing.
    timer = setInterval(async () => {
      const id = run.id!;
      try {
        const e = await historyOf(id);
        if (settled) return;
        if (e?.status?.status_str === "error") fail(historyError(e));
        else if (e) finish(() => resolve({ byNode: { ...e.outputs, ...outputs[id] } }));
        else if (++ticks % 4 === 0 && await promptGone(id) && !settled) fail(run.stopped ? new Error("cancelled") : lostError());
      } catch { /* no answer: try again on the next tick */ }
    }, 2500);
  });

  /** Submit one graph and resolve once it is finished: on RunningHub, or on this computer when the switch is off / only it can run the graph. */
  async function queuePrompt(graph: Record<string, any>, opts: QueueOptions = {}): Promise<QueueResult> {
    const run = tracker.start();
    try {
      if (opts.local) return await here(graph, run, opts);
      const done = await rhMaybe(graph, screen, opts.rh, () => run.stopped);
      if (done) return done;
      try { return await here(graph, run, opts); } finally { rhDone(screen); }
    } finally { run.end(); }
  }
  return { queuePrompt, interrupt: tracker.interrupt };
}

/** The Stop of one screen. It also covers the time before anything is sent, while the prompt is still being written or translated. */
export function createStop(btn: HTMLElement, status: HTMLElement, interrupt: () => Promise<void>) {
  const idle = btn.textContent;
  let requested = false;
  return {
    /** a new run begins */
    reset() { requested = false; btn.textContent = idle; },
    press() { requested = true; btn.textContent = status.textContent = "Stopping…"; void interrupt(); },
    /** call right before sending */
    check() { if (requested) throw new Error("cancelled"); },
    /** a step before sending failed: shows it and returns the error for the Next Gen queue ("" after a Stop: a cancel is not a failure) */
    failed(text: string): string { status.textContent = requested ? "Cancelled." : text; return requested ? "" : text; },
  };
}
