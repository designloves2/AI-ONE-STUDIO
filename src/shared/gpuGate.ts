// gpuGate.ts — one GPU job at a time (web only, user request): a local LLM request is refused while ComfyUI is generating
// or another LLM is running, and a generation is refused while an LLM is running. It wraps window.fetch, so every tool is
// covered. OpenRouter does not use this GPU and always passes; Connect Custom is treated as using it (it may be a local
// server). Translation is a background step of other actions, so it waits for its turn instead of being refused.
import { llmRunning } from "./llmLive";

const LLM_ROUTE = /\/(tj_studio_one\/llm\/(enhance|image_to_prompt|h3_image_write)|minimax_h3_one\/llm\/(analyze|write_brief|custom_analyze|custom_write_brief)|ltx25_one\/llm\/(analyze|write_brief|custom_analyze|custom_write_brief)|music_one\/llm\/run)$/;
export const BUSY_LLM = "The GPU is busy: an LLM job is still running. Wait for it to finish, then try again.";
export const BUSY_RENDER = "The GPU is busy: ComfyUI is still generating. Wait for it to finish (or press Stop), then try again.";

let llm = 0;          // LLM requests of this page now on the GPU
let translating = 0;  // translations of this page now on the GPU
let queuing = 0;      // generation requests being handed to ComfyUI
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let rawFetch: typeof fetch = (...a) => window.fetch(...a);

async function comfyBusy(base: string): Promise<boolean> {
  try {
    const d = await (await rawFetch(`${base}/queue`, { credentials: "include", cache: "no-store" })).json();
    return !!((d.queue_running?.length || 0) + (d.queue_pending?.length || 0));
  } catch { return false; } // unreachable: the request itself will report it
}
// the queue still lists a job for a moment after it reported success
async function stillBusy(base: string) {
  for (let i = 0; i < 4; i++) {
    if (!(await comfyBusy(base))) return false;
    await sleep(500);
  }
  return true;
}

// same for the live line: its "done" event can arrive a moment after the answer itself
async function stillRunning() {
  for (let i = 0; i < 4; i++) {
    if (!llmRunning()) return false;
    await sleep(500);
  }
  return true;
}

/** Run a translation when the GPU is free (it waits, it is never refused). */
export async function translateInTurn<T>(base: string, run: () => Promise<T>): Promise<T> {
  while (llm || translating || queuing || llmRunning() || (await comfyBusy(base))) await sleep(1000);
  translating++;
  try { return await run(); } finally { translating--; }
}

const refuse = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const parse = (body: unknown): any => { try { return JSON.parse(String(body)); } catch { return {}; } };

export function installGpuGate() {
  const real = window.fetch.bind(window);
  rawFetch = real;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(init?.method || "GET").toUpperCase() !== "POST") return real(input, init);
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    const base = url.href.slice(0, url.href.length - url.pathname.length - url.search.length);

    if (LLM_ROUTE.test(url.pathname)) {
      if (/open_?router|^or$/i.test(String(parse(init?.body).backend || ""))) return real(input, init);
      while (translating) await sleep(300);
      if (llm) return refuse({ ok: false, error: BUSY_LLM }, 200);
      llm++; // claimed before the checks, so a second click cannot slip in
      try {
        if (await stillRunning()) return refuse({ ok: false, error: BUSY_LLM }, 200);
        if (queuing || (await stillBusy(base))) return refuse({ ok: false, error: BUSY_RENDER }, 200);
        const r = await real(input, init);
        await r.clone().arrayBuffer(); // the job is over when the whole answer is here
        return r;
      } finally { llm--; }
    }

    if (/\/prompt$/.test(url.pathname)) {
      const graph = parse(init?.body).prompt || {};
      // ComfyUI's own text generation is an LLM job that already waits in ComfyUI's queue
      const textOnly = Object.values<any>(graph).some((n) => /^TextGenerate/.test(n?.class_type || ""));
      while (translating || (textOnly && llm)) await sleep(300);
      if (llm || (!textOnly && (await stillRunning()))) return refuse({ error: { message: BUSY_LLM }, node_errors: {} }, 400);
      queuing++;
      try { return await real(input, init); } finally { queuing--; }
    }
    return real(input, init);
  };
}
