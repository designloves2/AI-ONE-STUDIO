// RunningHub money notices (node web/minimax/runninghub.js): low or empty balance -> recharge page,
// no membership -> subscribe page.
export const LOW_POINTS = 1000;
export const RECHARGE_URL = "https://www.runninghub.ai/ko/vip-rights/9";
export const SUBSCRIBE_URL = "https://www.runninghub.ai/ko/vip-rights/2?defaultPlan=year_top&trackSource=nav_pricing";
const NEED_SUB = /\b(801|436)\b|APIKEY_UNSUPPORTED_FREE_USER|TASK_USER_EXCLAPI_REQUIRED/;
const NO_MONEY = /\b416\b|NOT_ENOUGH_WALLET/;
const SUB_TEXT = "API 사용은 유료 구독 계정에서만 됩니다.\n구독한 뒤 다시 생성하세요.";

const PAGES = {
  low: ["RunningHub 포인트가 부족합니다", "포인트 충전하기", RECHARGE_URL, "recharge"],
  sub: ["RunningHub 구독이 필요합니다", "구독 페이지 열기", SUBSCRIBE_URL, "subscribe"],
} as const;

/** the system browser; the desktop app has no new window of its own, so its server on this computer opens the page */
export function openPage(url: string, page: "recharge" | "subscribe") {
  if (!(window as any).__aosApp) { window.open(url, "_blank", "noopener"); return; }
  fetch("/aos/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ page }) })
    .then((r) => r.json()).then((d) => { if (!d.ok) throw new Error(); })
    .catch(() => toast(`이 주소를 브라우저에서 여세요:
${url}`));
}

let notice: HTMLElement | null = null;
function payNotice(kind: keyof typeof PAGES, text: string) {
  notice?.remove();
  const [title, label, url, page] = PAGES[kind];
  const el = (css: string, textContent = "") => { const d = document.createElement("div"); d.style.cssText = css; d.textContent = textContent; return d; };
  const button = (textContent: string, css: string, run: () => void) => {
    const b = document.createElement("button");
    b.textContent = textContent; b.onclick = run;
    b.style.cssText = "cursor:pointer;border-radius:6px;padding:7px 14px;font-size:12px;" + css;
    return b;
  };
  const back = el("position:fixed;inset:0;z-index:100100;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px");
  const box = el("background:#1a1a1a;border:1px solid #555;border-radius:10px;padding:18px;max-width:360px;display:flex;flex-direction:column;gap:12px;color:#ddd;font-size:12px;white-space:pre-line");
  const row = el("display:flex;gap:8px;justify-content:flex-end");
  row.append(button(label, "background:#7612DA;color:#fff;border:none", () => openPage(url, page)),
    button("닫기", "background:transparent;color:#ddd;border:1px solid #555", () => back.remove()));
  box.append(el("font-weight:700;font-size:14px", title), el("line-height:1.6", text), row);
  back.append(box);
  document.body.append(back);
  notice = back;
}

/** a failed job: show the matching page and say it in words; other errors pass through */
export function payError(error: string): string {
  if (NEED_SUB.test(error)) { payNotice("sub", SUB_TEXT); return "RunningHub 구독이 필요합니다"; }
  if (NO_MONEY.test(error)) { payNotice("low", "잔액이 모자라 작업이 접수되지 않았습니다.\n충전한 뒤 다시 생성하세요."); return "RunningHub 포인트가 부족합니다"; }
  return error;
}

const warned = new Set<string>();
/** the account answer: each warning once per page */
export function checkAccount(r: { ok?: boolean; coins?: number | string | null; type?: string; error?: string }) {
  if (r.ok) accountType = r.type || "";
  if (!r.ok) {
    if (NEED_SUB.test(r.error || "") && !warned.has("sub")) { warned.add("sub"); payNotice("sub", SUB_TEXT); }
  } else if (r.coins != null && Number(r.coins) < LOW_POINTS && !warned.has("low")) {
    warned.add("low");
    payNotice("low", `남은 포인트가 ${r.coins}P입니다 (${LOW_POINTS}P 미만).`);
  }
}

// the account's key type as RunningHub reports it (not the subscription state)
let accountType = "";
export const pointsLabel = (coins: number | string) => `☁ 백엔드: RunningHub · ${accountType ? `계정 ${accountType} · ` : ""}남은 ${coins}P${Number(coins) < LOW_POINTS ? " ⚠ 충전 필요" : ""}  ⇄`;

/** a message on the page itself (a browser alert box can be hidden or blocked, e.g. in the desktop app) */
let toastEl: HTMLElement | null = null;
export function toast(text: string) {
  toastEl?.remove();
  const d = document.createElement("div");
  d.textContent = text;
  d.style.cssText = "position:fixed;left:50%;bottom:64px;transform:translateX(-50%);z-index:100300;max-width:min(520px,92vw);background:#1a1a1a;border:1px solid #ffb347;border-radius:8px;padding:8px 14px;color:#ddd;font-size:12px;line-height:1.5;white-space:pre-line;box-shadow:0 6px 20px rgba(0,0,0,.6);cursor:pointer";
  d.onclick = () => d.remove();
  document.body.append(d);
  toastEl = d;
  window.setTimeout(() => d.remove(), 9000);
}
