// router.ts — 해시 기반 수동 화면 전환 (SPA 라우터 불필요, 도구 6개뿐)
import { TOOLS, toolFromHash, type ToolId } from "./shared/tools";
import { createScope, disposeScope, inScope, setCurrentScope, type ViewScope } from "./shared/viewScope";

export type RenderFn = (container: HTMLElement) => void;

const registry = new Map<ToolId, RenderFn>();

export function registerTool(id: ToolId, render: RenderFn) {
  registry.set(id, render);
}

// ITDA는 모바일 미지원 — 767px 이하 폭에서는 실제 도구를 마운트하지 않고 안내만 보여준다.
function isMobileWidth(): boolean {
  return window.innerWidth <= 767;
}
function renderItdaMobileBlock(container: HTMLElement) {
  const div = document.createElement("div");
  div.className = "aos-itda-mobile-block";
  div.innerHTML =
    `<div style="font-size:40px;">💻</div>` +
    `<div style="font-size:15px;font-weight:700;color:var(--color-text);">모바일에서는 지원되지 않습니다.</div>` +
    `<div style="font-size:13px;">데스크탑에서 사용해 주세요</div>`;
  container.appendChild(div);
}

// Screens: one host per drawn tool. A pinned one (it generated, or the queue runs it) is hidden instead of redrawn.
interface Screen { host: HTMLElement; scope: ViewScope; pinned: boolean }
const screens = new Map<ToolId, Screen>();
let root: HTMLElement | null = null;
let shown: ToolId | null = null;

/** The tool screen that is on top (queries for "the button on this screen" must stay inside it). */
export const activeScreen = (): HTMLElement | null => (shown ? screens.get(shown)?.host ?? null : null);

export function pinScreen(id: ToolId): void {
  const s = screens.get(id);
  if (s) s.pinned = true;
}

function draw(id: ToolId, hidden: boolean): Screen {
  const host = document.createElement("div");
  host.dataset.screen = id;
  host.className = "flex-1 min-h-0 flex flex-col overflow-y-auto";   // stands in for the content area
  if (hidden) host.style.display = "none";
  root!.appendChild(host);
  const scope = createScope(host);
  const s: Screen = { host, scope, pinned: false };
  screens.set(id, s);
  inScope(scope, () => registry.get(id)?.(host));
  if (hidden) host.style.display = "none";   // a view sets its own classes / styles on the host
  return s;
}

/** Draws a tool without showing it, for the queue (node: mount()). */
export function ensureScreen(id: ToolId): void {
  if (!screens.has(id) && root) { draw(id, true).pinned = true; }
  pinScreen(id);
}

export function startRouter(container: HTMLElement, renderLanding: RenderFn) {
  root = container;
  let other: HTMLElement | null = null;   // landing page / notices
  let otherScope: ViewScope | null = null;

  function leave() {
    if (otherScope) disposeScope(otherScope);
    other?.remove(); other = null; otherScope = null;
    const s = shown ? screens.get(shown) : null;
    if (s) {
      if (s.pinned) s.host.style.display = "none";
      else { disposeScope(s.scope); s.host.remove(); screens.delete(shown!); }
    }
    shown = null;
  }

  function page(fn: RenderFn) {
    other = document.createElement("div");
    other.className = "flex-1 min-h-0 flex flex-col";
    other.style.overflowY = "auto";
    container.appendChild(other);
    otherScope = createScope(other);
    setCurrentScope(otherScope);
    fn(other);
  }

  function render() {
    const tool = toolFromHash(location.hash || "");
    if (tool && tool.id === shown && !(tool.id === "itda" && isMobileWidth())) return;
    leave();
    if (!tool) { page(renderLanding); return; }
    if (tool.id === "itda" && isMobileWidth()) { page(renderItdaMobileBlock); return; }
    if (!registry.get(tool.id)) {
      page((c) => {
        const div = document.createElement("div");
        div.className = "p-8 text-muted";
        div.textContent = `${tool.label} — not ported yet`;
        c.appendChild(div);
      });
      return;
    }
    shown = tool.id;
    let s = screens.get(tool.id);
    if (s) {
      s.host.style.display = "";
      window.setTimeout(() => window.dispatchEvent(new Event("resize")), 0);
    } else s = draw(tool.id, false);
    setCurrentScope(s.scope);
  }

  window.addEventListener("hashchange", render);
  // 창 크기가 바뀌어(모바일 브라우저 회전, 창 리사이즈 등) 767px 경계를 넘나들 때도
  // ITDA 화면이면 다시 그려서 안내/실제 도구 전환이 즉시 반영되게 한다.
  let resizeTimer: number | undefined;
  window.addEventListener("resize", () => {
    if (toolFromHash(location.hash)?.id !== "itda") return;
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => { const mobile = isMobileWidth(); if (mobile !== !!other) { leave(); render(); } }, 150);
  });
  render();
}

export function goTo(id: ToolId | null) {
  if (!id) {
    location.hash = "";
    return;
  }
  const tool = TOOLS.find((t) => t.id === id);
  if (tool) location.hash = tool.hash;
}
