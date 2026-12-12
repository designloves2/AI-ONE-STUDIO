// menu.ts — landing screen: a hero and one card per tool (square logo, bold title, short description), grouped by the
// same four categories as the top menu. Web only (the node pack has no landing page).
import { GROUP_ORDER, GROUP_LABELS, TOOLS, toolsByGroup, type ToolId, type ToolGroup } from "../shared/tools";
import { goTo } from "../router";
import { mountGalleryReel } from "./galleryReel";
import { UPDATES } from "./updates";
import anima from "./logos/anima.png";
import klein from "./logos/klein.jpg";
import krea2 from "./logos/krea2.jpg";
import ltx from "./logos/ltx.png";
import minimax from "./logos/minimax.jpg";
import moss from "./logos/moss.png";
import qwen from "./logos/qwen.jpg";
import sdxl from "./logos/sdxl.jpg";
import zimage from "./logos/zimage.jpg";

const GROUP_DESC: Record<ToolGroup, string> = {
  video: "Video, music and editing from text, images and audio.",
  image: "Create new images from text or reference pictures.",
  image_edit: "Change an existing picture with a written instruction.",
  beta: "Experimental tools.",
  upscale: "Every image upscale method in one place.",
};

const TOOL_DESC: Record<ToolId, string> = {
  minimax_h3: "Video with sound: text, first/last frame and reference modes, upscaling and an image generator.",
  ltx25: "LTX 2.5 video with a director timeline, prompt writing and upscaling.",
  music: "Write lyrics and a style, then turn them into a finished song.",
  itda: "Timeline-based multi-track editor to cut and join your clips.",
  krea2: "Text to image, image to image, and identity edit.",
  zimage: "Fast images with inpaint, background removal, ControlNet and face redraw.",
  moss: "Text, reference and image to image, plus edit and inpaint.",
  ideogram46: "Ideogram 4.6: text to image with a box layout, and instruction editing.",
  qwen21: "Instruction-based editing with Qwen Image 2.1, including folder batches.",
  klein: "Edit, inpaint, outpaint and face swap with Flux2 Klein.",
  qwen2511: "Multi-image editing with the Qwen Image Edit 2511 model.",
  sdxl: "Classic SDXL generation with the usual controls.",
  anima: "Anime-style illustration with line and pose control.",
  upscale: "Upscale with Kandinsky, VOSR or SeedVR2, with its own gallery.",
};

// Tools without a logo file get a drawn tile in the same square.
const drawn = (from: string, to: string, shape: string) =>
  "data:image/svg+xml," + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>` +
    `<rect width="100" height="100" fill="url(#g)"/>${shape}</svg>`);

// bg = the colour behind a logo that does not fill its square
const LOGO: Record<ToolId, { src: string; bg?: string; pixel?: boolean; pad?: boolean }> = {
  minimax_h3: { src: minimax },
  ltx25: { src: ltx, bg: "#000" },
  music: { src: drawn("#7612DA", "#E0409A", `<g fill="#fff"><path d="M40 28l30-7v8l-30 7z"/><path d="M40 28h5v42h-5zM65 23h5v40h-5z"/><ellipse cx="36" cy="70" rx="9" ry="7"/><ellipse cx="61" cy="64" rx="9" ry="7"/></g>`) },
  itda: { src: drawn("#0F766E", "#2563EB", `<g fill="#fff"><rect x="20" y="31" width="34" height="10" rx="3"/><rect x="58" y="31" width="22" height="10" rx="3" opacity=".6"/><rect x="20" y="46" width="18" height="10" rx="3" opacity=".6"/><rect x="42" y="46" width="38" height="10" rx="3"/><rect x="20" y="61" width="48" height="10" rx="3" opacity=".8"/><rect x="49" y="24" width="2.5" height="54"/></g>`) },
  krea2: { src: krea2, bg: "#fff" },
  zimage: { src: zimage, bg: "#05061a" },
  moss: { src: moss, bg: "linear-gradient(145deg,#f4f9ff,#d7e8ff)", pad: true },
  ideogram46: { src: drawn("#7612DA", "#111111", `<g fill="none" stroke="#fff" stroke-width="5"><rect x="22" y="22" width="56" height="56" rx="6"/><rect x="33" y="33" width="34" height="12"/><rect x="33" y="54" width="18" height="14"/></g>`) },
  qwen21: { src: qwen, bg: "#ecf2ff" },
  klein: { src: klein, bg: "#fff" },
  qwen2511: { src: qwen, bg: "#ecf2ff" },
  sdxl: { src: sdxl, bg: "#1e1e1e" },
  anima: { src: anima, pixel: true },
  upscale: { src: drawn("#1D4ED8", "#7612DA", `<g fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M28 72l44-44M46 28h26v26"/><path d="M28 52v20h20" opacity=".6"/></g>`) },
};

const CSS = `
.aos-home{width:100%;box-sizing:border-box;max-width:1240px;margin:0 auto;padding:28px 18px 56px;display:flex;flex-direction:column;gap:44px;
  font-family:Pretendard,"Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic","Segoe UI",system-ui,sans-serif}
.aos-hero{position:relative;overflow:hidden;border-radius:24px;padding:56px 40px;border:1px solid rgba(255,255,255,.09);
  background:radial-gradient(120% 140% at 0% 0%,rgba(118,18,218,.55),transparent 55%),
    radial-gradient(90% 120% at 100% 100%,rgba(224,64,154,.38),transparent 60%),
    radial-gradient(70% 90% at 80% 0%,rgba(37,99,235,.35),transparent 60%),#0d0b14}
.aos-eyebrow{font-size:12px;font-weight:800;letter-spacing:.32em;color:#d3b4ff}
.aos-title{margin:14px 0 12px;font-size:clamp(28px,4.6vw,52px);line-height:1.12;font-weight:900;letter-spacing:-.02em;color:#fff}
.aos-title b{background:linear-gradient(90deg,#c79bff,#ff8cc8 55%,#7cc4ff);-webkit-background-clip:text;background-clip:text;color:transparent}
.aos-lead{max-width:640px;font-size:15px;line-height:1.7;color:rgba(255,255,255,.74);margin:0}
.aos-lead a{color:#d3b4ff;text-decoration:underline;text-underline-offset:3px}
.aos-sec-h{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px 14px;margin-bottom:16px}
.aos-sec-h h2{margin:0;font-size:21px;font-weight:900;letter-spacing:-.01em;color:#fff}
.aos-sec-h h2::before{content:"";display:inline-block;width:5px;height:18px;border-radius:3px;margin-right:10px;vertical-align:-2px;
  background:linear-gradient(#a855f7,#ec4899)}
.aos-sec-h span{font-size:13px;color:#8d8a99}
.aos-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:18px}
.aos-card{display:flex;flex-direction:column;align-items:stretch;text-align:left;padding:10px 10px 18px;border-radius:20px;cursor:pointer;
  font-family:inherit;border:1px solid rgba(255,255,255,.08);background:linear-gradient(180deg,#191621,#100e16);
  transition:transform .18s ease,box-shadow .18s ease,border-color .18s ease}
.aos-card:hover,.aos-card:focus-visible{transform:translateY(-5px);border-color:rgba(168,85,247,.75);outline:none;
  box-shadow:0 18px 40px -16px rgba(118,18,218,.65)}
.aos-logo{aspect-ratio:1/1;width:100%;border-radius:14px;overflow:hidden;display:flex;align-items:center;justify-content:center}
.aos-logo img{width:100%;height:100%;object-fit:contain;display:block;transition:transform .25s ease}
.aos-card:hover .aos-logo img{transform:scale(1.05)}
.aos-name{margin:15px 6px 6px;font-size:18px;font-weight:900;letter-spacing:-.01em;color:#fff;line-height:1.25}
.aos-desc{margin:0 6px;font-size:13px;font-weight:400;line-height:1.6;color:#a29eae}
.aos-reel{overflow:hidden;border-radius:18px}
.aos-reel-track{display:flex;column-gap:14px;will-change:transform}
.aos-reel-tile{flex:0 0 190px;aspect-ratio:3/4;padding:0;border:1px solid rgba(255,255,255,.08);border-radius:16px;overflow:hidden;background:#15121d;cursor:pointer}
.aos-reel-tile img{width:100%;height:100%;object-fit:cover;display:block}
.aos-news{list-style:none;margin:0;padding:0;border:1px solid rgba(255,255,255,.08);border-radius:18px;overflow:hidden;background:#12101a}
.aos-news li{display:flex;align-items:center;gap:14px;padding:14px 18px;border-top:1px solid rgba(255,255,255,.06)}
.aos-news li:first-child{border-top:none}
.aos-news .v{flex:0 0 62px;text-align:center;font-size:11px;font-weight:800;color:#d3b4ff;border:1px solid rgba(168,85,247,.45);border-radius:20px;padding:3px 0}
.aos-news .t{flex:1;min-width:0;font-size:14px;font-weight:700;color:#e9e6f2;line-height:1.5}
.aos-news .d{font-size:12px;color:#7f7b8c;white-space:nowrap}
.aos-foot{border-top:1px solid rgba(255,255,255,.08);padding-top:24px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px 28px;font-size:12px;line-height:1.7;color:#7f7b8c}
.aos-foot b{color:#e9e6f2;font-weight:800;letter-spacing:.08em}
.aos-foot a{color:#a29eae;margin-right:16px;text-decoration:none}
.aos-foot a:hover{color:#d3b4ff}
@media (max-width:767px){
  .aos-news li{flex-wrap:wrap;gap:6px 10px;padding:12px}
  .aos-news .t{flex-basis:100%;order:3;font-size:13px}
  .aos-reel-tile{flex-basis:128px;border-radius:12px}
  .aos-reel-track{column-gap:8px}
  .aos-home{padding:14px 12px 40px;gap:30px}
  .aos-hero{padding:30px 20px;border-radius:18px}
  .aos-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  .aos-card{padding:7px 7px 12px;border-radius:15px}
  .aos-name{font-size:14px;margin:10px 4px 4px}
  .aos-desc{font-size:11.5px;margin:0 4px;line-height:1.5}
}
`;

const h = (tag: string, cls: string, html = "") => {
  const e = document.createElement(tag);
  e.className = cls;
  e.innerHTML = html;
  return e;
};

export function renderLanding(container: HTMLElement) {
  const wrap = h("div", "aos-home");
  const style = document.createElement("style");
  style.textContent = CSS;
  wrap.appendChild(style);

  wrap.appendChild(h("div", "aos-hero", `
    <div class="aos-eyebrow">AI ONE STUDIO</div>
    <h1 class="aos-title">Video, images and music.<br><b>One studio.</b></h1>
    <p class="aos-lead">${TOOLS.length} creation tools from the
      <a href="https://github.com/designloves2/ComfyUI-TJ_NODE_STUDIO_ONE" target="_blank" rel="noopener noreferrer">ComfyUI-TJ_NODE_STUDIO_ONE</a>
      node pack, running on your own ComfyUI server. No node wiring: pick a tool and start creating.</p>
  `));

  for (const group of GROUP_ORDER) {
    const tools = toolsByGroup(group);
    if (!tools.length) continue;
    const section = h("section", "");
    section.appendChild(h("div", "aos-sec-h", `<h2>${GROUP_LABELS[group]}</h2><span>${GROUP_DESC[group]}</span>`));
    const grid = h("div", "aos-grid");
    for (const tool of tools) {
      const logo = LOGO[tool.id];
      const card = h("button", "aos-card", `
        <div class="aos-logo" style="background:${logo.bg || "#15121d"}">
          <img src="${logo.src}" alt="" style="${logo.pixel ? "image-rendering:pixelated;" : ""}${logo.pad ? "padding:8%;box-sizing:border-box;" : ""}">
        </div>
        <div class="aos-name">${tool.label}</div>
        <p class="aos-desc">${TOOL_DESC[tool.id]}</p>
      `) as HTMLButtonElement;
      card.type = "button";
      card.addEventListener("click", () => goTo(tool.id));
      grid.appendChild(card);
    }
    section.appendChild(grid);
    wrap.appendChild(section);
  }

  container.appendChild(wrap);
  mountGalleryReel(wrap);

  const news = h("section", "", `<div class="aos-sec-h"><h2>Latest updates</h2><span>What changed recently.</span></div>
    <ul class="aos-news">${UPDATES.slice(0, 5).map((u) => `<li><span class="v">v${u.version}</span><span class="t">${u.title}</span><span class="d">${u.date}</span></li>`).join("")}</ul>`);
  const repo = "https://github.com/designloves2/AI-ONE-STUDIO";
  const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  const foot = h("footer", "aos-foot", `
    <div><b>AI ONE STUDIO</b><br>Copyright © 2026 TJ.CHOI (designloves2). All rights reserved.<br>
      Source-available, not open source: use as-is is permitted; copying, modifying and redistributing need permission.<br>
      Model names and logos belong to their respective owners.</div>
    <div>${link(repo, "GitHub")}${link(repo + "/releases", "Releases")}${link(repo + "/blob/master/LICENSE", "License")}${link(repo + "/blob/master/NOTICE.md", "Notice")}</div>
  `);
  wrap.append(news, foot);
}
