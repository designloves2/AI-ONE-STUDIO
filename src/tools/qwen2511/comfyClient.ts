import { getComfyBase, getComfyWsBase } from "../../shared/comfyBase";
import { uuid } from "../../shared/uuid";
import { createRunner } from "../../shared/comfyRun";
// comfyClient.ts — ComfyUI 웹소켓 큐잉/이벤트 클라이언트 (Qwen Image 2511).
// Krea2/H3와 동일 패턴 — clientId는 탭/페이지 로드마다 새로 발급 (localStorage에 영구 저장하면
// 유령 소켓이 progress/executed 이벤트를 가로채는 문제가 있었음, 이 세션에서 실제로 겪은 버그).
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
      console.error(`[klein/comfyClient] listener for "${type}" threw`, e);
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

export const { queuePrompt, interrupt } = createRunner("qwen2511", comfyApi);
