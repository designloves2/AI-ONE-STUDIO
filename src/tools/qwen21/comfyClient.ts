import { getComfyBase, getComfyWsBase } from "../../shared/comfyBase";
import { uuid } from "../../shared/uuid";
import { createRunner } from "../../shared/comfyRun";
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

export const { queuePrompt, interrupt } = createRunner("qwen21", comfyApi);
