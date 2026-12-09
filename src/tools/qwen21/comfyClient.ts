import { getComfyBase, getComfyWsBase } from "../../shared/comfyBase";
import { uuid } from "../../shared/uuid";
import { rhMaybe, rhDone } from "../../shared/rhScreen";
// comfyClient.ts — ComfyUI 웹소켓 큐잉/이벤트 클라이언트 (QWEN IMAGE 2.1). qwen2511/comfyClient.ts와
// 100% 동일한 범용 구현 — 도구별 상태가 없으므로 그대로 복제.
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
      console.error(`[qwen21/comfyClient] listener for "${type}" threw`, e);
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
    return fetch(`${BASE}${path}`, { ...opts, credentials: "include" });
  },
};

export interface QueueResult {
  byNode: Record<string, any>;
}

export function queuePrompt(promptGraph: Record<string, any>, opts?: { onProgress?: (v: number, m: number) => void; local?: boolean; rh?: boolean }): Promise<QueueResult> {
  const here = () => new Promise<QueueResult>(async (resolve, reject) => {
    await connect();
    let promptId: string | null = null;
    let poll: ReturnType<typeof setInterval> | undefined;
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
      clearInterval(poll);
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
      // The websocket events can be missed (reload, reconnect); the history says the same thing (node 99bb7e7).
      poll = setInterval(async () => {
        try {
          const e = (await (await comfyApi.fetchApi(`/history/${promptId}`)).json())[promptId as string];
          if (!e) return;
          if (e.status?.status_str === "error") {
            // Stop (interrupt) also lands in the history as an "error": that one is a cancel, not a failure
            const stopped = ((e.status as any).messages || []).some((m: any) => m?.[0] === "execution_interrupted");
            cleanup(); reject(new Error(stopped ? "cancelled" : "generation failed")); return;
          }
          if (e.status?.completed && e.outputs && Object.keys(e.outputs).length) { cleanup(); resolve({ byNode: { ...e.outputs, ...outputs } }); }
        } catch { /* try again on the next tick */ }
      }, 2500);
    } catch (e) {
      cleanup();
      reject(e);
    }
  });
  // the switch above Generate: RunningHub, or this computer when only it can run the graph
  return opts?.local ? here() : rhMaybe(promptGraph, "qwen21", opts?.rh).then((r) => r ?? here().finally(() => rhDone("qwen21")));
}
