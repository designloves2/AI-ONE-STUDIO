declare const __APP_VERSION__: string;
// window title (the desktop app shows the page title) and browser tab: "AI ONE STUDIO v0.x.y"
document.title = `AI ONE STUDIO v${__APP_VERSION__}`;
import "./style.css";
import { createTopbar } from "./shared/topbar";
import { releaseRemovedMedia } from "./shared/mediaRelease";
import { startLlmLive } from "./shared/llmLive";
import { installGpuGate } from "./shared/gpuGate";
import { renderLanding } from "./landing/menu";
import { registerTool, startRouter } from "./router";
import { renderMinimaxH3 } from "./tools/minimax_h3/view";
import { renderKrea2 } from "./tools/krea2/view";
import { renderZImage } from "./tools/zimage/view";
import { renderKlein } from "./tools/klein/view";
import { renderQwen2511 } from "./tools/qwen2511/view";
import { renderQwen21 } from "./tools/qwen21/view";
import { renderIdeogram46 } from "./tools/ideogram46/view";
import { renderSDXL } from "./tools/sdxl/view";
import { renderAnima } from "./tools/anima/view";
import { renderMoss } from "./tools/moss/view";
import { renderMusic } from "./tools/music/view";
import { renderLtx25 } from "./tools/ltx25/view";
import { renderItda } from "./tools/itda/view";
import { renderUpscale } from "./tools/upscale/view";
import { mountStudioMenu } from "./shared/studioMenu";
import { startStudioQueue } from "./shared/studioQueue";

registerTool("minimax_h3", renderMinimaxH3);
registerTool("music", renderMusic);
registerTool("ltx25", renderLtx25);
registerTool("itda", renderItda);
registerTool("krea2", renderKrea2);
registerTool("zimage", renderZImage);
registerTool("klein", renderKlein);
registerTool("qwen2511", renderQwen2511);
registerTool("qwen21", renderQwen21);
registerTool("ideogram46", renderIdeogram46);
registerTool("sdxl", renderSDXL);
registerTool("anima", renderAnima);
registerTool("moss", renderMoss);
registerTool("upscale", renderUpscale);

// 페이지 전체 높이를 모니터 해상도(뷰포트)에 정확히 맞춘다 — h-screen으로 고정하고,
// 넘치는 콘텐츠는 페이지 자체가 늘어나는 대신 content 영역 안에서만 스크롤되게 한다.
const app = document.querySelector<HTMLDivElement>("#app")!;
app.className = "flex flex-col h-screen overflow-hidden";

app.appendChild(createTopbar());
releaseRemovedMedia(document.body); // players taken off the page stop downloading
installGpuGate(); // one GPU job at a time: LLM or generation
startLlmLive();   // the LLM live line at the bottom-left (node web/shared/llm_live.js)

const content = document.createElement("main");
content.className = "flex-1 min-h-0 flex flex-col overflow-y-auto";
app.appendChild(content);

startRouter(content, renderLanding);
mountStudioMenu(app, content); // desktop: the Image Studio ONE menu row
void startStudioQueue();       // Next Gen queue: carries on by itself after a reload

// 모바일 가로모드 차단 — 터치 기기이면서 실제 화면이 휴대폰 크기(짧은 변 <=767px)일 때만
// 세로모드로 돌리라는 전체 화면 안내를 띄운다. 데스크톱 창을 옆으로 늘리는 것과는 무관.
function isMobileLandscapeBlocked(): boolean {
  const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;
  const isLandscape = window.innerWidth > window.innerHeight;
  const shortSide = Math.min(window.innerWidth, window.innerHeight);
  return isCoarsePointer && isLandscape && shortSide <= 767;
}
const orientationGuard = document.createElement("div");
orientationGuard.className = "aos-orientation-guard";
orientationGuard.innerHTML =
  `<div class="icon">📱</div>` +
  `<div style="font-size:16px;font-weight:700;">세로 모드로 회전해주세요</div>` +
  `<div style="font-size:12px;max-width:320px;line-height:1.6;">이 앱은 모바일 가로 모드를 지원하지 않습니다. 기기를 세로로 돌려주세요.</div>`;
document.body.appendChild(orientationGuard);
function updateOrientationGuard() {
  orientationGuard.classList.toggle("show", isMobileLandscapeBlocked());
}
window.addEventListener("resize", updateOrientationGuard);
window.addEventListener("orientationchange", updateOrientationGuard);
updateOrientationGuard();
