// comfyOffline.ts — "ComfyUI does not answer" is not "node packs are missing" (web only, wording chosen by the user).
import { clear, el } from "./ui";
import { viewInterval } from "./viewScope";

export const COMFY_OFFLINE = "ComfyUI에 연결할 수 없습니다. Manager에서 확인하세요";

/** The answer came from the proxy or the tunnel, not from ComfyUI: nobody is listening behind it. */
export const isOfflineStatus = (status: number) => status >= 502;

/** The strip on top of a video tool. ✕ hides it until the next time the connection is lost. */
export function renderOfflineBanner(host: HTMLElement, onDismiss: () => void) {
  clear(host);
  Object.assign(host.style, {
    display: "flex", flexDirection: "row", alignItems: "center", gap: "6px", padding: "8px 12px", fontSize: "12px", lineHeight: "1.5",
    background: "rgba(255,90,90,0.12)", borderBottom: "1px solid #ff5a5a", color: "#ff8a8a",
  });
  const x = el("span", { text: "✕", title: "Dismiss", style: { cursor: "pointer", padding: "0 4px" } });
  x.addEventListener("click", () => { host.style.display = "none"; onDismiss(); });
  host.append(el("span", { text: `⚠ ${COMFY_OFFLINE}`, style: { flex: "1", fontWeight: "700" } }), x);
}

/** While `offline()` is true, runs `retry` every 5 seconds; nothing is asked while the connection is fine. */
export function retryWhileOffline(offline: () => boolean, retry: () => Promise<unknown>) {
  let busy = false;
  viewInterval(async () => {
    if (busy || !offline()) return;
    busy = true;
    try { await retry(); } catch { /* still down */ } finally { busy = false; }
  }, 5000);
}
