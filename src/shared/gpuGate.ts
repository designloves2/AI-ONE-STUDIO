// gpuGate.ts — one GPU job at a time (web only, user request): a local LLM request is refused while ComfyUI is generating
// or another LLM is running, and a generation is refused while an LLM is running. It wraps window.fetch, so every tool is
// covered. Only OpenRouter and the Vertex proxy (Connect Custom pointed at it; it runs here, the model does not) are not
// limited; every other backend, any other Connect Custom address included, counts as using this GPU. Translation is a background step of other actions, so it waits for its turn instead of being refused.
import { llmRunning } from "./llmLive";
import { isCloud } from "./cloudMode";

const LLM_ROUTE = /\/(tj_studio_one\/llm\/(enhance|image_to_prompt|h3_image_write)|minimax_h3_one\/llm\/(analyze|write_brief|custom_analyze|custom_write_brief)|ltx25_one\/llm\/(analyze|write_brief|custom_analyze|custom_write_brief)|music_one\/llm\/run)$/;
export const BUSY_LLM = "The GPU is busy: an LLM job is still running. Wait for it to finish, then try again.";
export const BUSY_RENDER = "The GPU is busy: ComfyUI is still generating. Wait for it to finish (or press Stop), then try again.";

let llm = 0;          // LLM requests of this page now on the GPU
let translating = 0;  // translations of this page now on the GPU
let queuing = 0;      // generation requests being handed to ComfyUI
let vertex = 0;       // Vertex proxy requests in flight (their live line looks like any Connect Custom call)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let rawFetch: typeof fetch = (...a) => window.fetch(...a);

const sameHost = (u: string) => u.trim().toLowerCase().replace("//localhost", "//127.0.0.1").replace(/\/+$/, "");
/** Is this Connect Custom address the Vertex proxy (config_vertex.json proxyUrl)? Unknown = no, so the limit stays. */
export async function isVertexProxy(base: string, address: unknown): Promise<boolean> {
  const a = sameHost(String(address || ""));
  if (!a) return false;
  try {
    const proxy = sameHost(String((await (await rawFetch(`${base}/tj_vertex/config`, { credentials: "include", cache: "no-store" })).json()).proxyUrl || ""));
    return !!proxy && (a === proxy || a.startsWith(proxy + "/"));
  } catch { return false; }
}
const otherLlm = () => llmRunning(vertex > 0);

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
    if (!otherLlm()) return false;
    await sleep(500);
  }
  return true;
}

/** Run a translation when the GPU is free (it waits, it is never refused). */
export async function translateInTurn<T>(base: string, run: () => Promise<T>): Promise<T> {
  while (llm || translating || queuing || otherLlm() || (await comfyBusy(base))) await sleep(1000);
  translating++;
  try { return await run(); } finally { translating--; }
}

const refuse = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const parse = (body: unknown): any => { try { return JSON.parse(String(body)); } catch { return {}; } };

export function installGpuGate() {
  const real = window.fetch.bind(window);
  rawFetch = real;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (isCloud() || String(init?.method || "GET").toUpperCase() !== "POST") return real(input, init); // RunningHub: no local GPU in use
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    const base = url.href.slice(0, url.href.length - url.pathname.length - url.search.length);

    if (LLM_ROUTE.test(url.pathname)) {
      const body = parse(init?.body);
      const backend = String(body.backend || "");
      if (/open_?router|^or$/i.test(backend)) return real(input, init);
      // the custom_* routes carry base_url; the others carry custom_base when the backend is Connect Custom
      const address = /\/llm\/custom_/.test(url.pathname) ? body.base_url : backend === "custom" ? body.custom_base : "";
      if (await isVertexProxy(base, address)) {
        vertex++;
        try {
          const r = await real(input, init);
          await r.clone().arrayBuffer();
          return r;
        } finally { vertex--; }
      }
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
      if (llm || (!textOnly && (await stillRunning()))) return refuse({ error: { message: BUSY_LLM } }, 400); // no node_errors: the tools append its keys as "(...)"
      queuing++;
      try { return await real(input, init); } finally { queuing--; }
    }
    return real(input, init);
  };
}
