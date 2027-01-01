import { activeScreen } from "../router";
// studioMenu.ts — desktop only: the Image Studio ONE menu row under the top bar.
// Port of node web/one_node_image_studio.js (tab bar, Asset screen, settings strip, Unsaved changes popup).
// Asset · Media Generator [video tools, web only] · Image Generation [..] · Image Editing [..] · UPSCALE · Gallery · Settings.
// The phone layout keeps its own menu.
import { BRAND, C } from "../tools/krea2/core";
import { toolFromHash, toolsByGroup, GROUP_LABELS } from "./tools";
import { goTo } from "../router";
import { mountAssetBrowser } from "./reflibBrowser";
import { assetScreen } from "./studioScreens";
import { rhSettingsRow } from "./rhScreen";
import { createFreeButton } from "./freeMemory";
import type { SaveButton } from "./configSync";
import { GROUPS, MODELS, UP, SOURCES, openGallery, closeGallery, goScreen, type ImageKey } from "./unifiedGallery";

const TAB_KEY = "tj_image_studio_tab";
const desktop = window.matchMedia("(min-width: 768px)");

const mk = (tag: string, css: string, text?: string) => {
  const e = document.createElement(tag) as any;
  if (css) e.style.cssText = css;
  if (text != null) e.textContent = text;
  return e;
};
const btnCss = (on: boolean, bold = false) =>
  `padding:5px 9px;border-radius:7px;cursor:pointer;font-size:12px;white-space:nowrap;flex-shrink:0;font-weight:${on || bold ? 700 : 500};` +
  `border:1px solid ${on ? BRAND : C.border};background:${on ? BRAND : C.bg2};color:${on ? "#fff" : C.text};`;
const button = (css: string, text: string, onclick: () => void) => {
  const b = mk("button", css, text) as HTMLButtonElement;
  b.type = "button"; b.onclick = onclick;
  return b;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isModel = (k: string): k is ImageKey => MODELS.some((m) => m.key === k);
const VIDEO = toolsByGroup("video").map((t) => ({ key: t.id as string, label: t.label.replace(/ ONE STUDIO$/, "") }));
const isVideo = (k: string) => VIDEO.some((v) => v.key === k);
const labelOf = (k: string) => [...VIDEO, ...MODELS].find((m) => m.key === k)?.label || k;

/** Puts the menu row and the settings strip above `content`, and the Asset screen beside it. */
// the screen on top: hidden (kept) screens must not be found
let contentRoot: HTMLElement;
const scope = (): HTMLElement => activeScreen() || contentRoot;

export function mountStudioMenu(app: HTMLElement, content: HTMLElement) {
  contentRoot = content;
  const bar = mk("div", `display:flex;align-items:center;gap:6px;padding:4px 16px;flex-shrink:0;background:${C.bg1};border-bottom:1px solid ${C.border};flex-wrap:wrap;row-gap:4px;`) as HTMLElement;
  bar.className = "aos-studio-menu";
  const strip = mk("div", `display:none;align-items:center;gap:6px;padding:4px 16px;flex-shrink:0;background:${C.bg1};border-bottom:1px solid ${C.border};flex-wrap:wrap;`) as HTMLElement;
  const assetOv = mk("div", `display:none;flex:1;min-height:0;overflow:auto;background:${C.bg0};padding:10px;box-sizing:border-box;`) as HTMLElement;
  app.insertBefore(bar, content);
  app.insertBefore(strip, content);
  app.insertBefore(assetOv, content);

  const current = () => toolFromHash(location.hash)?.id as string | undefined;
  const lastModel = (): ImageKey => {
    const now = current();
    if (now && isModel(now)) return now;
    let saved = "";
    try { saved = localStorage.getItem(TAB_KEY) || ""; } catch {}
    return isModel(saved) ? saved : "krea2";
  };

  // ── Asset ──
  // MiniMax H3 / LTX 2.5 have their own Asset view (RefMod "Use in" works there). Elsewhere it is a screen of its own:
  // images only on the image tools (node behaviour), every kind on the others. Going back leaves mode and settings as they were.
  let assetOn = false;
  const browsers: { image?: any; all?: any } = {};
  let browser: any = null;
  const assetShown = () => assetOn || !!assetScreen(current() || "")?.isOpen();
  function hideAsset() {
    const own = assetScreen(current() || "");
    if (own?.isOpen()) own.set(false);
    if (!assetOn) return;
    assetOn = false; assetOv.style.display = "none"; content.style.display = "";
    browser?.stop(); paint();
  }
  function showAsset() {
    askIfDirty(() => {
      closeSettings();
      const now = current() || "";
      const own = assetScreen(now);
      if (own && isVideo(now)) { own.set(true); paint(); return; }
      const kind = isModel(now) || now === UP.key ? "image" : "all";
      if (!browsers[kind]) browsers[kind] = mountAssetBrowser({ height: "100%", imageOnly: kind === "image" });
      browser = browsers[kind];
      assetOv.replaceChildren(browser.el);
      assetOn = true; content.style.display = "none"; assetOv.style.display = "block";
      browser.reload(); paint();
    });
  }
  window.addEventListener("aos-asset-view", () => paint());

  // ── menu row ──
  const sep = () => mk("div", `width:1px;height:20px;background:${C.border};margin:0 3px;flex-shrink:0;`);
  const tabs: Record<string, HTMLButtonElement> = {};
  const pick = (k: ImageKey) => askIfDirty(() => { closeSettings(); hideAsset(); void goScreen(k); });
  const assetBtn = button("", "Asset", showAsset);
  const groupTitle = (t: string) => mk("span", `color:${C.muted};font-size:11px;margin-right:2px;white-space:nowrap;`, t);
  // a narrow window breaks the row in one place: everything from Image Editing on moves to the second line
  const half = () => mk("div", "display:flex;align-items:center;gap:6px;row-gap:4px;flex-wrap:wrap;min-width:0;") as HTMLElement;
  const head = half(), tail = half();
  tail.style.flex = "1 0 auto";
  tail.style.maxWidth = "100%";
  bar.append(head, tail);
  head.append(assetBtn, sep(), groupTitle(GROUP_LABELS.video));
  for (const t of toolsByGroup("video")) {
    tabs[t.id] = button("", t.label.replace(/ ONE STUDIO$/, ""), () => askIfDirty(() => { closeSettings(); hideAsset(); goTo(t.id); }));
    head.append(tabs[t.id]);
  }
  GROUPS.forEach((g, gi) => {
    const box = gi ? tail : head;
    box.append(sep(), groupTitle(g.title)); // the | travels with its group to the second line
    for (const m of g.models) { tabs[m.key] = button("", m.label, () => pick(m.key)); box.append(tabs[m.key]); }
  });
  tabs[UP.key] = button("", "UPSCALE", () => pick(UP.key));
  tail.append(sep(), tabs[UP.key]);
  const galBtn = button(btnCss(false) + "margin-left:auto;", "🖼 Gallery", () => askIfDirty(() => {
    closeSettings(); hideAsset();
    const now = current() || "";
    if (isVideo(now)) { scope().querySelector<HTMLElement>('[data-aos="gallery"]')?.click(); return; }
    openGallery(now === UP.key ? UP.key : lastModel());
  }));
  const gearBtn = button(btnCss(false), "⚙ Settings", () => {
    if (sTab) askIfDirty(() => { innerClose(); closeSettings(); });
    else { hideAsset(); const now = current() || ""; void sPick(isVideo(now) ? now : lastModel()); }
  });
  const freeBtn = createFreeButton();
  freeBtn.style.cssText = btnCss(false);
  tail.append(galBtn, freeBtn, gearBtn);

  function paint() {
    const now = current();
    const asset = assetShown();
    assetBtn.style.cssText = btnCss(asset);
    for (const [k, b] of Object.entries(tabs)) b.style.cssText = btnCss(!assetOn && now === k, k === UP.key);
    // MusicMaker's gallery is the playlist on its own screen
    const noGallery = now === "music";
    galBtn.disabled = noGallery; galBtn.style.opacity = noGallery ? "0.45" : "1";
    galBtn.title = noGallery ? "MusicMaker: the playlist on this screen is the gallery" : "";
  }

  // ── ⚙ Settings: one window, tabs [models] LLM · Translation · Common · OUTPUT ──
  // The model / LLM / Translation tabs drive that model's own settings window.
  let sTab = "";
  let timer = 0;
  let working = false; // the strip itself is moving between screens
  let seen = false;    // the video tool's window has been open
  const sbtn: Record<string, HTMLButtonElement> = {};
  const dirty: Record<string, boolean> = {};
  let dirtyOut = false;
  const outValues: Record<string, string> = {};
  const panelCss = `position:absolute;inset:0;z-index:10003;display:flex;flex-direction:column;gap:10px;padding:14px;box-sizing:border-box;background:rgba(11,11,11,0.98);overflow-y:auto;`;
  let panelEl: HTMLElement | null = null;
  const dropPanel = () => { panelEl?.remove(); panelEl = null; };

  const saveAllBtn = () => Array.from(scope().querySelectorAll<SaveButton>("button"))
    .find((b) => (b.dataset.tjSave || /Save All/.test(b.textContent || "")) && b.offsetParent !== null) || null;
  // true: everything was stored (configSync.ts saveAllButton)
  const pressSave = async (b: SaveButton | null) => {
    if (!b) return false;
    b.dataset.tjSave = "1"; // its text changes now: this is how saveAllBtn still finds it
    b.click();
    return !!(await b._tjSaved);
  };
  const settingsWindow = () => saveAllBtn()?.parentElement?.parentElement || null;
  // Music / ITDA mark their settings window with data-aos-settings; the others are found by their Save All button
  const markedWindow = () => Array.from(scope().querySelectorAll<HTMLElement>("[data-aos-settings]")).find((e) => e.style.display !== "none") || null;
  const innerShown = () => !!(markedWindow() || saveAllBtn());
  const openInner = () => {
    if (!innerShown()) scope().querySelector<HTMLElement>('[data-aos="settings"], button[title="Settings"]')?.click();
  };
  const innerClose = () => {
    const marked = markedWindow();
    if (marked) { Array.from(marked.querySelectorAll("button")).find((b) => /^(Close|✕)$/.test(b.textContent || ""))?.click(); return; }
    const sa = saveAllBtn();
    const x = sa && Array.from(sa.parentElement!.querySelectorAll("button")).find((b) => /^(Close|✕)$/.test(b.textContent || ""));
    x?.click();
  };
  function innerTab(name: string) {
    openInner();
    // (the window's own tab bar is hidden, so no visibility test here)
    const all = Array.from((settingsWindow() || scope()).querySelectorAll<HTMLButtonElement>("button"));
    const tb = all.find((x) => x.textContent === name && Array.from(x.parentElement!.children).some((c) => c.textContent === "LLM"));
    tb?.click();
  }

  // while the strip is open: Save All reads "Save Current Setting", the window's own ✕ and tabs are hidden, edits are tracked,
  // and the window opens again if the model closed it
  function watchInner() {
    if (!sTab || working || panelEl) return;
    const key = current();
    if (!key) return;
    if (isVideo(key)) {
      if (innerShown()) seen = true;
      else if (seen) { closeSettings(); return; } // closed from inside its own window
      else openInner();
      if (markedWindow()) return;
    } else if (!isModel(key)) return;
    const sa = saveAllBtn();
    if (!sa) { if (!isVideo(key)) innerTab(sTab === "LLM" ? "LLM" : sTab === "Translation" ? "Translation" : "Model"); return; }
    sa.dataset.tjSave = "1";
    if (/Save All/.test(sa.textContent || "")) sa.textContent = "💾 Save Current Setting";
    for (const b of Array.from(sa.parentElement!.querySelectorAll("button"))) if (/^(Close|✕)$/.test(b.textContent || "")) b.style.display = "none";
    if (!sa.dataset.tjKeep) { sa.dataset.tjKeep = "1"; sa.addEventListener("click", async () => { if (await sa._tjSaved) dirty[key] = false; }); }
    const win = settingsWindow()!;
    if (isModel(key)) for (const b of Array.from(win.querySelectorAll<HTMLButtonElement>("button"))) {
      if (b.textContent === "LLM" && b.parentElement) b.parentElement.style.display = "none";
    }
    // RunningHub lives in Common
    if (isModel(key)) for (const d of Array.from(win.querySelectorAll<HTMLElement>("div"))) {
      if (d.childElementCount === 0 && /^RunningHub 설정/.test(d.textContent || "")) d.parentElement!.style.display = "none";
    }
    if (!win.dataset.tjDirty) {
      win.dataset.tjDirty = "1";
      const mark = (e: Event) => { if (e.isTrusted && sTab && !(e.target as Element).closest?.("[data-tj-basalt],[data-tj-thinking]")) dirty[key] = true; }; // those two rows save by themselves
      win.addEventListener("input", mark, true);
      win.addEventListener("change", mark, true);
    }
  }

  function paintS() { for (const [k, b] of Object.entries(sbtn)) b.style.cssText = btnCss(k === sTab); }

  async function sPick(k: string) {
    if (sTab === "OUTPUT" && dirtyOut && k !== "OUTPUT") { askIfDirty(() => void sPick(k)); return; }
    const now = current();
    if ((isModel(k) || isVideo(k)) && now && now !== k && dirty[now]) { askIfDirty(() => void sPick(k)); return; }
    working = true;
    const model = isModel(k) || isVideo(k) ? k : lastModel();
    seen = false;
    strip.style.display = "flex";
    clearInterval(timer);
    sTab = k; paintS(); dropPanel();
    if (current() !== model) {
      innerClose();
      if (isModel(model)) await goScreen(model);
      else await new Promise((r) => { window.addEventListener("hashchange", r, { once: true }); goTo(model as any); });
    }
    await sleep(80);
    if (k === "Common" || k === "OUTPUT") {
      innerClose();
      panelEl = mk("div", panelCss) as HTMLElement;
      if (k === "Common") panelEl.appendChild(rhSettingsRow({ bg: C.bg2, border: C.border }));
      else buildOutput(panelEl);
      content.style.position = "relative";
      content.appendChild(panelEl);
    } else if (isVideo(k)) {
      openInner();
    } else {
      innerTab(k === "LLM" || k === "Translation" ? k : "Model");
    }
    working = false;
    timer = window.setInterval(watchInner, 300);
    watchInner(); paint();
  }

  // OUTPUT: the save folder of every model in one place; saving presses that model's own Save for each one changed
  const savedFolder = (k: ImageKey) => {
    const { core } = SOURCES[k];
    return String(core.defaultState(core.loadState()).saveSubfolder || "");
  };
  function buildOutput(box: HTMLElement) {
    const rows = mk("div", "display:grid;grid-template-columns:140px minmax(0,420px);gap:6px 10px;align-items:center;");
    for (const g of GROUPS) {
      rows.append(mk("div", `grid-column:1/3;font-size:11px;color:${C.muted};margin-top:4px;`, g.title));
      for (const m of g.models) {
        rows.append(mk("div", `font-size:12px;color:${C.text};`, m.label));
        const inp = mk("input", `width:100%;box-sizing:border-box;background:${C.bg2};color:${C.text};border:1px solid ${C.border};border-radius:6px;padding:6px 8px;font-size:12px;font-family:inherit;`) as HTMLInputElement;
        inp.type = "text";
        inp.value = m.key in outValues ? outValues[m.key] : savedFolder(m.key);
        inp.placeholder = SOURCES[m.key].core.SUBFOLDER || "";
        inp.oninput = () => { outValues[m.key] = inp.value; dirtyOut = true; save.textContent = "💾 Save OUTPUT folders"; };
        // a model not opened yet has no folder of its own here: show the stored one
        if (!inp.value && !(m.key in outValues)) void SOURCES[m.key].api.getConfig()
          .then((cfg: any) => { if (!inp.value && !(m.key in outValues)) inp.value = cfg.save_subfolder || ""; }).catch(() => {});
        rows.append(inp);
      }
    }
    const save = button(`align-self:flex-start;padding:7px 16px;border-radius:8px;cursor:pointer;font-size:12px;font-weight:700;border:1px solid ${BRAND};background:${BRAND};color:#fff;`, "💾 Save OUTPUT folders", () => void saveOutput().then(outSaved));
    save.dataset.tjSaveOut = "1";
    box.append(mk("div", `font-size:12px;color:${C.muted};`, "Save folder inside ComfyUI/output/ for each model"), rows, save);
  }
  /** Back on the OUTPUT tab, with the answer on its save button. */
  async function outSaved(ok: boolean) {
    await sPick("OUTPUT");
    const btn = panelEl?.querySelector<HTMLElement>("[data-tj-save-out]");
    if (!btn) return;
    btn.textContent = ok ? "✓ Saved" : "⚠ Not saved — try again";
    setTimeout(() => { if (btn.isConnected) btn.textContent = "💾 Save OUTPUT folders"; }, ok ? 1500 : 4000);
  }
  /** true: every changed folder was stored; the others stay on the list. */
  async function saveOutput() {
    const changed = Object.entries(outValues) as [ImageKey, string][];
    working = true; dropPanel();
    for (const [k, value] of changed) {
      await goScreen(k);
      openInner();
      for (let i = 0; i < 20 && !saveAllBtn(); i++) await sleep(100);
      const sa = saveAllBtn();
      await sa?._tjRead; // the window reads the model's server config first; saving before that would write older values
      const lab = Array.from(scope().querySelectorAll<HTMLElement>("div,span,label"))
        .find((e) => e.childElementCount === 0 && /^(Save Folder|SAVE SUBFOLDER)/i.test((e.textContent || "").trim()));
      const inp = lab?.parentElement?.querySelector<HTMLInputElement>('input[type="text"]');
      if (!inp) continue;
      inp.value = value.trim(); inp.dispatchEvent(new Event("input", { bubbles: true }));
      if (await pressSave(sa)) delete outValues[k];
    }
    const ok = !Object.keys(outValues).length;
    dirtyOut = !ok; working = false;
    return ok;
  }

  for (const [k, t] of [...VIDEO.map((v) => [v.key, v.label]), ...MODELS.map((m) => [m.key, m.label]), ["LLM", "LLM"], ["Translation", "Translation"], ["Common", "Common"], ["OUTPUT", "OUTPUT"]]) {
    sbtn[k] = button("", t, () => void sPick(k));
    strip.append(sbtn[k]);
  }
  const x = button(btnCss(false) + "margin-left:auto;", "Close", () => askIfDirty(() => { innerClose(); closeSettings(); }));
  x.title = "Close settings";
  strip.append(x);

  function closeSettings() {
    if (!sTab) return;
    clearInterval(timer);
    innerClose(); dropPanel();
    sTab = ""; dirtyOut = false;
    for (const k of Object.keys(outValues)) delete outValues[k];
    strip.style.display = "none";
  }

  // unsaved changes: any real edit inside a model's settings window marks that model until its Save is pressed
  function askIfDirty(cb: () => void) {
    const key = current() || "";
    const out = sTab === "OUTPUT" && dirtyOut;
    if (!out && !(sTab && dirty[key] && saveAllBtn())) { cb(); return; }
    if (document.querySelector("[data-tj-ask]")) return;
    const name = out ? "OUTPUT" : labelOf(key);
    const clear = () => {
      if (out) { dirtyOut = false; for (const k of Object.keys(outValues)) delete outValues[k]; }
      else dirty[key] = false;
    };
    const ovl = mk("div", "position:fixed;inset:0;z-index:100010;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.62);") as HTMLElement;
    ovl.dataset.tjAsk = "1";
    const box = mk("div", `min-width:340px;max-width:460px;padding:18px 20px;border-radius:12px;background:${C.bg1};border:1px solid ${BRAND};color:${C.text};display:flex;flex-direction:column;gap:12px;font-size:13px;`);
    const btn = (txt: string, primary: boolean, fn: () => void) =>
      button(`padding:7px 14px;border-radius:8px;cursor:pointer;font-size:12px;font-weight:${primary ? 700 : 500};border:1px solid ${primary ? BRAND : C.border};background:${primary ? BRAND : C.bg2};color:${primary ? "#fff" : C.text};`, txt, fn);
    const rowEl = mk("div", "display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;");
    rowEl.append(
      btn("Cancel", false, () => ovl.remove()),
      btn("Continue without saving", false, () => { ovl.remove(); clear(); cb(); }),
      btn("Save & continue", true, async () => {
        rowEl.style.pointerEvents = "none";
        const ok = out ? await saveOutput() : await pressSave(saveAllBtn());
        ovl.remove();
        if (ok) { clear(); cb(); }
        else if (out) void outSaved(false); // not stored: stay, the save button says why
      }),
    );
    box.append(mk("div", "font-weight:700;font-size:14px;", "Unsaved changes"),
      mk("div", `color:${C.muted};line-height:1.5;`, `${name} ${out ? "folders" : "settings"} were changed but not saved. Save them before leaving?`), rowEl);
    ovl.append(box);
    document.body.append(ovl);
  }

  // ── follow the router and the window width ──
  function sync() {
    const now = current();
    const image = !!now && (isModel(now) || now === UP.key);
    // the screen's own Asset tab, ⚙ and 🖼 buttons are hidden on desktop (style.css): they are in this row
    if (image) document.body.dataset.aosImage = "1"; else delete document.body.dataset.aosImage;
    if (now && isModel(now)) { try { localStorage.setItem(TAB_KEY, now); } catch {} }
    if (!working) { hideAsset(); if (sTab) closeSettings(); }
    paint();
  }
  window.addEventListener("hashchange", sync);
  desktop.addEventListener("change", () => { if (!desktop.matches) { hideAsset(); closeSettings(); closeGallery(); } });
  sync();
}
