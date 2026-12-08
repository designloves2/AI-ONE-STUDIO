import { getComfyBase, getComfyWsBase } from "../../shared/comfyBase";
import { uuid } from "../../shared/uuid";
import { rhMaybe, rhDone } from "../../shared/rhScreen";
// comfyClient.ts — ComfyUI 웹소켓 기반 큐잉/이벤트 클라이언트 (Krea2).
// MiniMax H3의 comfyClient.ts와 동일 패턴 — clientId는 탭/페이지 로드마다 새로 발급한다
// (localStorage에 영구 저장하면 유령 소켓이 progress/executed 이벤트를 가로채는 문제가 있었음).
const BASE = getComfyBase();
const WS_BASE = getComfyWsBase();

const CLIENT_ID = uuid();

type Listener = (detail: any) => void;
const listeners = new Map<string, Set<Listener>>();
let wsReady: Promise<void> | null = null;

function dispatch(type: string, detail: any) {
  listeners.get(type)?.forEach((fn) => {
    try {
      fn(detail);
    } catch (e) {
      console.error(`[krea2/comfyClient] listener for "${type}" threw`, e);
    }
  });
}

function connect(): Promise<void> {
  if (wsReady) return wsReady;
  wsReady = new Promise((resolve) => {
    const socket = new WebSocket(`${WS_BASE}/ws?clientId=${CLIENT_ID}`);
    socket.addEventListener("open", () => resolve());
    socket.addEventListener("message", (ev) => {
      if (typeof ev.data !== "string") return;
      try {
        const msg = JSON.parse(ev.data);
        if (msg && msg.type) dispatch(msg.type, msg.data);
      } catch {}
    });
    socket.addEventListener("close", () => {
      wsReady = null;
      setTimeout(() => connect(), 2000);
    });
    socket.addEventListener("error", () => {});
  });
  return wsReady;
}

export const comfyApi = {
  clientId: CLIENT_ID,
  base: BASE,
  ensureConnected: connect,
  addEventListener(type: string, fn: Listener) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(fn);
    connect();
  },
  removeEventListener(type: string, fn: Listener) {
    listeners.get(type)?.delete(fn);
  },
  async fetchApi(path: string, opts?: RequestInit) {
    // credentials: "include" — external access is behind Cloudflare Access; the
    // CF_Authorization cookie (SameSite=None) only rides cross-origin fetches with
    // credentials included. Local 127.0.0.1 access is same-origin, so this is a no-op there.
    return fetch(`${BASE}${path}`, { ...opts, credentials: "include" });
  },
};

export interface QueueResult {
  byNode: Record<string, any>;
}

/** Submit one graph and resolve once ComfyUI finishes executing it (or reject on error). */
export function queuePrompt(promptGraph: Record<string, any>, opts?: { onProgress?: (v: number, m: number) => void; local?: boolean; rh?: boolean }): Promise<QueueResult> {
  const here = () => new Promise<QueueResult>(async (resolve, reject) => {
    await connect();
    let promptId: string | null = null;
    const outputs: Record<string, any> = {};

    const onProgress = (d: any) => {
      if (!opts?.onProgress) return;
      const { value, max } = d || {};
      if (max) opts.onProgress(value, max);
    };
    const onExecuted = (d: any) => {
      if (d?.prompt_id && promptId && d.prompt_id !== promptId) return;
      if (d?.node != null && d?.output) outputs[d.node] = d.output;
    };
    const onSuccess = (d: any) => {
      if (d?.prompt_id && promptId && d.prompt_id !== promptId) return;
      cleanup();
      resolve({ byNode: outputs });
    };
    const onError = (d: any) => {
      if (d?.prompt_id && promptId && d.prompt_id !== promptId) return;
      cleanup();
      reject(new Error(d?.exception_message || "generation failed"));
    };
    const onCancelled = (d: any) => {
      if (d?.prompt_id && promptId && d.prompt_id !== promptId) return;
      cleanup();
      reject(new Error("cancelled"));
    };
    function cleanup() {
      comfyApi.removeEventListener("progress", onProgress);
      comfyApi.removeEventListener("executed", onExecuted);
      comfyApi.removeEventListener("execution_success", onSuccess);
      comfyApi.removeEventListener("execution_error", onError);
      comfyApi.removeEventListener("execution_cancelled", onCancelled);
      comfyApi.removeEventListener("execution_interrupted", onCancelled);
    }
    comfyApi.addEventListener("progress", onProgress);
    comfyApi.addEventListener("executed", onExecuted);
    comfyApi.addEventListener("execution_success", onSuccess);
    comfyApi.addEventListener("execution_error", onError);
    comfyApi.addEventListener("execution_cancelled", onCancelled);
    comfyApi.addEventListener("execution_interrupted", onCancelled);

    try {
      const resp = await comfyApi.fetchApi("/prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: promptGraph, client_id: CLIENT_ID }),
      });
      const data = await resp.json();
      if (data.error) {
        cleanup();
        const detail = data.node_errors ? ` (${Object.keys(data.node_errors).join(", ")})` : "";
        reject(new Error((data.error.message || "queue failed") + detail));
        return;
      }
      promptId = data.prompt_id;
    } catch (e) {
      cleanup();
      reject(e);
    }
  });
  // the switch above Generate: RunningHub, or this computer when only it can run the graph
  return opts?.local ? here() : rhMaybe(promptGraph, "krea2", opts?.rh).then((r) => r ?? here().finally(() => rhDone("krea2")));
}
