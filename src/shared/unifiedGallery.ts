// unifiedGallery.ts — one gallery for every image model + "Send to" any model.
// Port of node web/one_node_image_studio.js (GROUPS, SEND_TARGETS, showAll, showGal, sendTo, sendControls).
// Each image screen registers its own gallery and its "put this picture into mode X" function; the tab strip
// moves between screens with the hash router.
import { BRAND, C } from "../tools/krea2/core";
import { toolFromHash } from "./tools";
import { navigateToTool } from "./galleryNav";
import { ensureGalleryPhoneCss } from "./galleryPhone";
import { applyThumb } from "./thumbCache";
import { attachSensitiveToggle, wireRevealButton } from "./sensitiveMedia";

import * as krea2Core from "../tools/krea2/core";
import * as krea2Api from "../tools/krea2/api";
import * as mossCore from "../tools/moss/core";
import * as mossApi from "../tools/moss/api";
import * as zimageCore from "../tools/zimage/core";
import * as zimageApi from "../tools/zimage/api";
import * as animaCore from "../tools/anima/core";
import * as animaApi from "../tools/anima/api";
import * as sdxlCore from "../tools/sdxl/core";
import * as sdxlApi from "../tools/sdxl/api";
import * as q21Core from "../tools/qwen21/core";
import * as q21Api from "../tools/qwen21/api";
import * as igCore from "../tools/ideogram46/core";
import * as igApi from "../tools/ideogram46/api";
import * as qeCore from "../tools/qwen2511/core";
import * as qeApi from "../tools/qwen2511/api";
import * as kleinCore from "../tools/klein/core";
import * as kleinApi from "../tools/klein/api";
import * as upCore from "../tools/upscale/core";
import * as upApi from "../tools/upscale/api";

export type ImageKey = "krea2" | "moss" | "zimage" | "anima" | "sdxl" | "qwen21" | "ideogram46" | "qwen2511" | "klein" | "upscale";
export interface SendTarget { mode: string; label: string; field: string; sub?: string }

export const GROUPS: { title: string; models: { key: ImageKey; label: string }[] }[] = [
  { title: "Image Generation", models: [
    { key: "krea2", label: "Krea 2" },
    { key: "moss", label: "Moss" },
    { key: "zimage", label: "Z-Image" },
    { key: "anima", label: "Anima" },
    { key: "sdxl", label: "SDXL" },
  ] },
  { title: "Image Editing", models: [
    { key: "qwen21", label: "Qwen 2.1" },
    { key: "ideogram46", label: "Ideogram 4.6" },
    { key: "qwen2511", label: "Qwen 2511" },
    { key: "klein", label: "Flux 2 Klein" },
  ] },
];
export const MODELS = GROUPS.flatMap((g) => g.models);
// the UPSCALE tab: not a model, but a tab, a gallery and a Send to target
export const UP = { key: "upscale" as ImageKey, label: "Upscale" };
const TABS = [...MODELS, UP];

// Send to: the picture modes of each model that take an input image (mode, state field; sub = Inpaint/Outpaint switch)
const T = (mode: string, label: string, field: string, sub?: string): SendTarget => ({ mode, label, field, sub });
const SEND_TARGETS: Record<ImageKey, SendTarget[]> = {
  krea2:    [T("i2i", "I2I", "i2iImage"), T("edit", "Edit", "editImage"), T("identity", "Identity", "identityImage")],
  moss:     [T("i2i", "I2I", "i2iImage"), T("edit", "Edit", "editImage"), T("inpaint", "Inpaint", "inpaintImage")],
  zimage:   [T("i2i", "I2I", "i2iImage"), T("inpaint", "Inpaint", "inpaintImage"), T("rebg", "RE-BG", "rebgImage"), T("controlnet", "ControlNet", "controlnetImage"), T("face_redraw", "Face Redraw", "faceImage")],
  anima:    [T("inpaint", "Inpainting", "inpaintImage"), T("anycontrol", "Any Control", "anyControlImage"), T("depthcontrol", "Depth Control", "depthControlImage")],
  sdxl:     [T("i2i", "I2I", "i2iImage"), T("inpaint", "Inpaint", "inpaintImage"), T("outpaint", "Outpaint", "outpaintImage"), T("upscale", "ESRGAN / Refiner", "upscaleImage")],
  qwen21:   [T("i2i", "I2I", "i2iImage"), T("edit", "Edit", "editImage1"), T("inpaint", "Inpaint", "inpaintImage", "inpaint"), T("inpaint", "Outpaint", "inpaintImage", "outpaint"), T("pose", "Pose", "poseCharacterImage"), T("angle", "Angle", "angleCameraImage")],
  ideogram46: [T("edit", "Edit", "editImage")],
  qwen2511: [T("i2i", "I2I", "i2iImage"), T("edit", "Edit", "editImage1"), T("inpaint", "Inpaint", "inpaintImage", "inpaint"), T("inpaint", "Outpaint", "inpaintImage", "outpaint"), T("faceswap", "Face", "faceswapTarget"), T("angle", "Angle", "angleCameraImage")],
  klein:    [T("i2i", "I2I", "i2iImage"), T("edit", "Edit", "editImage1"), T("inpaint", "Inpaint", "inpaintImage", "inpaint"), T("inpaint", "Outpaint", "outpaintImage", "outpaint"), T("faceswap", "Faceswap", "faceswapTarget")],
  upscale:  [T("upscale", "Upscale", "upscaleImage")],
};

export const SOURCES: Record<ImageKey, { core: any; api: any }> = {
  krea2: { core: krea2Core, api: krea2Api }, moss: { core: mossCore, api: mossApi },
  zimage: { core: zimageCore, api: zimageApi }, anima: { core: animaCore, api: animaApi },
  sdxl: { core: sdxlCore, api: sdxlApi }, qwen21: { core: q21Core, api: q21Api },
  ideogram46: { core: igCore, api: igApi },
  qwen2511: { core: qeCore, api: qeApi }, klein: { core: kleinCore, api: kleinApi },
  upscale: { core: upCore, api: upApi },
};

// ── the screens ─────────────────────────────────────────────────────────────
interface Screen {
  gallery: { el: HTMLElement; show: () => void; hide: () => void };
  apply: (t: SendTarget, filename: string) => void;
}
const screens: Partial<Record<ImageKey, Screen>> = {};
/** Called by each image screen when it is drawn (the newest drawing wins). */
export function registerImageScreen(key: ImageKey, screen: Screen) { screens[key] = screen; }

const onGalleryPage = () => location.pathname.includes("gallery");

/** Shows the model's screen (hash router redraws it before this resolves). */
export function goScreen(key: ImageKey): Promise<void> {
  const hash = "#" + key;
  if (toolFromHash(location.hash)?.id === key) return Promise.resolve();
  return new Promise((resolve) => {
    window.addEventListener("hashchange", () => resolve(), { once: true });
    location.hash = hash;
  });
}

const mk = (tag: string, css: string, text?: string) => {
  const e = document.createElement(tag) as any;
  if (css) e.style.cssText = css;
  if (text != null) e.textContent = text;
  return e;
};
const btnCss = `padding:5px 11px;border-radius:7px;cursor:pointer;font-size:12px;border:1px solid ${C.border};background:${C.bg2};color:${C.text};white-space:nowrap;flex-shrink:0;`;

// ── Send to ─────────────────────────────────────────────────────────────────
type Picture = { filename: string; subfolder: string; type?: string } | null | undefined;

async function sendTo(key: ImageKey, t: SendTarget, btn: HTMLButtonElement, getIm: () => Picture, after?: () => void) {
  const im = getIm();
  if (!im) { btn.textContent = "No picture to send"; setTimeout(() => (btn.textContent = "Send"), 2000); return; }
  btn.textContent = "Copying…"; btn.disabled = true;
  try {
    const name = await krea2Api.copyOutputToInput(im.filename, im.subfolder || "", im.type || "output");
    after?.();
    if (onGalleryPage()) {
      // the standalone gallery page has no screens: write the target's saved state, then open the app
      const { core } = SOURCES[key];
      const st = core.defaultState(core.loadState());
      st.mode = t.mode; st[t.field] = name; if (t.sub) st.paintSubMode = t.sub;
      if (key === "klein" && /^(in|out)paintImage$/.test(t.field)) st.inpaintImage = st.outpaintImage = name; // Klein keeps one source for both
      core.saveState(st);
      navigateToTool("#" + key);
      return;
    }
    await goScreen(key);
    screens[key]!.apply(t, name);
    btn.textContent = "Send"; btn.disabled = false;
  } catch (e) {
    console.warn("[gallery] send failed", e);
    btn.textContent = "Error"; setTimeout(() => { btn.textContent = "Send"; btn.disabled = false; }, 2000);
  }
}

/** Model dropdown + Function dropdown + Send. */
function sendControls(current: ImageKey, getIm: () => Picture, after: (() => void) | undefined, inline: boolean): HTMLElement[] {
  const selCss = inline
    ? `width:130px;padding:3px 6px;border-radius:6px;font-size:11px;border:1px solid ${C.border};background:${C.bg2};color:${C.text};font-family:inherit;`
    : `width:170px;padding:6px 8px;border-radius:6px;font-size:12px;border:1px solid ${C.border};background:${C.bg2};color:${C.text};font-family:inherit;`;
  const modelSel = mk("select", selCss) as HTMLSelectElement, funcSel = mk("select", selCss) as HTMLSelectElement;
  for (const g of GROUPS) {
    const og = document.createElement("optgroup"); og.label = g.title;
    for (const m of g.models) og.append(new Option(m.label, m.key));
    modelSel.append(og);
  }
  const fill = () => { funcSel.replaceChildren(...SEND_TARGETS[modelSel.value as ImageKey].map((t, i) => new Option(t.label, String(i)))); };
  modelSel.append(new Option(UP.label, UP.key));
  modelSel.value = current === "krea2" ? "moss" : "krea2"; fill();
  modelSel.onchange = fill;
  const go = mk("button", `padding:7px 14px;border-radius:7px;cursor:pointer;font-size:12px;font-weight:700;border:1px solid ${BRAND};background:${BRAND};color:#fff;`, "Send") as HTMLButtonElement;
  go.type = "button";
  go.onclick = () => { const k = modelSel.value as ImageKey; void sendTo(k, SEND_TARGETS[k][+funcSel.value], go, getIm, after); };
  if (inline) { go.style.padding = "3px 10px"; go.style.fontSize = "11px"; }
  return [modelSel, funcSel, go];
}

/** The row under a screen's preview. */
export function previewSendRow(current: ImageKey, getIm: () => Picture): HTMLElement {
  const box = mk("div", "display:flex;align-items:center;gap:6px;flex-wrap:wrap;");
  box.append(mk("span", `font-size:11px;color:${C.muted};`, "Send to:"), ...sendControls(current, getIm, undefined, true));
  return box;
}

/** The row inside a gallery's picture viewer. `closeViewer` closes the viewer; the gallery is closed here. */
export function viewerSendRow(current: ImageKey, getIm: () => Picture, closeViewer: () => void): HTMLElement {
  const box = mk("div", "display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:6px;");
  const after = () => { closeViewer(); closeGallery(); screens[current]?.gallery.hide(); };
  box.append(mk("div", "font-size:12px;color:#fff;font-weight:700;", "➡ Send to:"), ...sendControls(current, getIm, after, false));
  return box;
}

// ── 🖼 Gallery: a strip of model tabs on top; the chosen model's own gallery fills the rest ──
let galBar: HTMLElement | null = null;
let allOv: HTMLElement | null = null;
let galEl: HTMLElement | null = null;   // the model gallery shown under the strip
let galTimer = 0;
let busy = false;                       // switching tabs: the old gallery closing is not the user's

function ensureCss() {
  if (document.getElementById("tj-studio-gal-css")) return;
  const st = document.createElement("style"); st.id = "tj-studio-gal-css";
  st.textContent = "[data-tj-studio-gal]{top:40px !important;height:calc(100vh - 40px) !important;}";
  document.head.append(st);
}

const closeAll = () => { allOv?.remove(); allOv = null; };
function dropModelGallery() {
  if (!galEl) return;
  galEl.style.display = "none";
  galEl.removeAttribute("data-tj-studio-gal");
  galEl = null;
}

export function closeGallery() {
  clearInterval(galTimer);
  galBar?.remove(); galBar = null;
  closeAll();
  dropModelGallery();
}

function paintTabs(key: string) {
  const pick = galBar?.querySelector<HTMLSelectElement>(".tj-gal-tab-select");
  if (pick) pick.value = key;
  for (const b of Array.from(galBar?.querySelectorAll<HTMLButtonElement>("button[data-k]") || [])) {
    const on = b.dataset.k === key;
    b.style.cssText = btnCss + `font-weight:${on ? 700 : 500};border-color:${on ? BRAND : C.border};background:${on ? BRAND : C.bg2};color:${on ? "#fff" : C.text};`;
  }
}

async function showGal(key: ImageKey) {
  busy = true;
  closeAll();
  dropModelGallery();
  paintTabs(key);
  await goScreen(key);
  const screen = screens[key];
  if (screen) {
    screen.gallery.show();
    galEl = screen.gallery.el;
    galEl.setAttribute("data-tj-studio-gal", "1");
  }
  busy = false;
}

/** The screen's 🖼 button. */
export function openGallery(key: ImageKey) {
  ensureCss();
  ensureGalleryPhoneCss();
  closeGallery();
  galBar = mk("div", `position:fixed;left:0;right:0;top:0;height:40px;z-index:9999;display:flex;align-items:center;gap:6px;padding:4px 10px;box-sizing:border-box;background:${C.bg1};border-bottom:1px solid ${C.border};overflow-x:auto;`) as HTMLElement;
  galBar.classList.add("tj-gal-tabs");
  galBar.append(mk("span", "color:#fff;font-size:12px;font-weight:700;margin-right:6px;white-space:nowrap;", "🖼 Gallery"));
  // phone: the tabs become one dropdown
  const pick = mk("select", `padding:5px 8px;border-radius:7px;font-size:13px;border:1px solid ${BRAND};background:${C.bg2};color:${C.text};font-family:inherit;`) as HTMLSelectElement;
  pick.className = "tj-gal-tab-select"; pick.title = "Choose a gallery";
  pick.append(new Option("All", "all"), ...TABS.map((m) => new Option(m.label, m.key)));
  pick.onchange = () => { pick.value === "all" ? void showAll() : void showGal(pick.value as ImageKey); };
  galBar.append(pick);
  const tab = (k: string, label: string, run: () => void) => {
    const b = mk("button", "", label) as HTMLButtonElement;
    b.type = "button"; b.dataset.k = k; b.onclick = run; galBar!.append(b);
  };
  tab("all", "All", () => void showAll());
  for (const m of TABS) tab(m.key, m.label, () => void showGal(m.key));
  const x = mk("button", btnCss + "margin-left:auto;position:sticky;right:0;background:#7a1f1f;color:#fff;", "✕") as HTMLButtonElement;
  x.type = "button"; x.onclick = closeGallery; galBar.append(x);
  document.body.append(galBar);
  // the gallery's own ✕ Close / Reuse (or leaving the screen) takes the strip away too
  galTimer = window.setInterval(() => {
    if (busy || allOv) return;
    if (!galEl || !galEl.isConnected || galEl.style.display === "none") closeGallery();
  }, 200);
  void showGal(key);
}

// What was loaded in the All tab is loaded again when it is opened again. (node v1.98.7)
let allShown = 0, allFull = false;

// "All" tab: every model's pictures in one list (newest first); a click opens that picture in its model's gallery
async function showAll() {
  dropModelGallery();
  closeAll();
  paintTabs("all");
  const ov = mk("div", `position:fixed;left:0;right:0;top:40px;bottom:0;z-index:9998;background:${C.bg0};color:${C.text};display:flex;flex-direction:column;font-family:'Segoe UI',sans-serif;`) as HTMLElement;
  allOv = ov;
  const head = mk("div", `display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:8px 12px;border-bottom:1px solid ${C.border};`);
  const filt = mk("select", `padding:5px 8px;border-radius:6px;font-size:12px;border:1px solid ${C.border};background:${C.bg2};color:${C.text};`) as HTMLSelectElement;
  filt.append(new Option("All models", "all"), ...TABS.map((m) => new Option(m.label, m.key)));
  const info = mk("span", `font-size:12px;color:${C.muted};flex:1;`, "Loading…");
  const reveal = mk("button", btnCss, "👁 Show") as HTMLButtonElement;
  reveal.type = "button";
  head.append(mk("span", "font-size:13px;font-weight:700;color:#fff;", "All pictures"), filt, info, reveal);
  wireRevealButton(reveal); // adds the Privacy switch next to it
  const grid = mk("div", "flex:1;overflow-y:auto;padding:10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;align-content:start;") as HTMLElement;
  ov.append(head, grid); document.body.append(ov);

  type Item = { filename: string; subfolder: string; mtime: number; k: ImageKey };
  let items: Item[] = [], shown = 0;
  const label = (k: ImageKey) => TABS.find((m) => m.key === k)!.label;
  const render = (more: boolean, count = 120) => {
    if (!more) { grid.replaceChildren(); shown = 0; }
    const list = items.filter((x) => filt.value === "all" || x.k === filt.value);
    for (const x of list.slice(shown, shown + count)) {
      const t = mk("div", `position:relative;width:100%;height:0;padding-top:150%;background:${C.bg1};border:1px solid ${C.border};border-radius:6px;overflow:hidden;cursor:pointer;box-sizing:border-box;`) as HTMLElement;
      const im = document.createElement("img"); im.loading = "lazy";
      applyThumb(im, SOURCES[x.k].api.outputViewUrl(x.filename, x.subfolder, x.mtime));
      im.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;display:block;";
      t.append(im, mk("div", `position:absolute;left:4px;top:4px;z-index:2;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:700;background:${BRAND};color:#fff;`, label(x.k)));
      attachSensitiveToggle(t, im, `${x.subfolder}/${x.filename}`, "br");
      t.onclick = () => void openInModel(x);
      grid.append(t);
    }
    shown = Math.min(list.length, shown + count);
    allShown = Math.max(allShown, shown);
    grid.querySelector("[data-aos-more]")?.remove();
    info.textContent = `${shown} / ${list.length}`;
    if (shown < list.length || !allFull) {
      const row = mk("div", "grid-column:1/-1;display:flex;gap:8px;justify-content:center;") as HTMLElement;
      row.dataset.aosMore = "1";
      const make = (text: string, run: () => unknown) => {
        const b = mk("button", `padding:8px 28px;border-radius:7px;cursor:pointer;font-size:12px;border:1px solid ${C.border};background:${C.bg2};color:${C.text};`, text) as HTMLButtonElement;
        b.type = "button"; b.onclick = async () => { b.disabled = true; b.textContent = "Loading…"; await run(); }; row.append(b);
      };
      if (shown < list.length) make("Load more", () => render(true));
      make("Load All", async () => { if (!allFull) await fetchAll(true); render(true, items.length); });
      grid.append(row);
    }
  };
  filt.onchange = () => { allShown = 0; render(false); };
  const openInModel = async (x: Item) => {
    await showGal(x.k);
    const want = `${x.subfolder}/${x.filename}`;
    const gal = galEl;
    // Load more until the picture's tile exists, then open its viewer
    for (let i = 0; i < 40 && gal && gal === galEl; i++) {
      await new Promise((r) => setTimeout(r, 300));
      const tile = Array.from(gal.querySelectorAll<HTMLElement>("[data-gal-key]")).find((e) => e.dataset.galKey === want);
      if (tile) { tile.querySelector("img")?.click(); return; }
      Array.from(gal.querySelectorAll("button")).find((b) => b.textContent === "Load more" && b.style.display !== "none")?.click();
    }
  };
  const pages = async (m: (typeof TABS)[number], everything: boolean) => {
    const { core, api } = SOURCES[m.key];
    const out: Item[] = [];
    try {
      const subfolder = core.defaultState(core.loadState()).saveSubfolder || core.SUBFOLDER;
      for (;;) {
        const d = await api.getGallery({ offset: out.length, limit: everything ? 300 : 120, subfolder, favonly: false });
        const page = d.images || [];
        out.push(...(page.map((i: any) => ({ ...i, subfolder: i.subfolder || "", k: m.key })) as Item[]));
        if (!everything || !page.length || out.length >= (d.total || 0)) break;
      }
    } catch { /* that model's pictures are left out */ }
    return out;
  };
  const fetchAll = async (everything: boolean) => {
    const lists = await Promise.all(TABS.map((m) => pages(m, everything)));
    items = lists.flat().sort((a, b) => b.mtime - a.mtime);
    allFull = everything;
  };
  await fetchAll(allFull);
  if (allOv === ov) render(false, Math.max(120, allShown));
}
