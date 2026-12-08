// @ts-nocheck — port of the node's web/shared/asset_tab.js (SPEC_RELAY_V1_78_0.md): the "Asset" tab of the image tools,
// the shared asset browser limited to image assets, shown in place of the tool's main row (state.mode is not changed).
import { modeBar } from "./ui";
import { mountAssetBrowser } from "./reflibBrowser";

export function createAssetTab(getBody, rerender) {
  let on = false, browser = null, holder = null, shownFor = null, bodyDisplay = "";
  function set(next) {
    if (next === on) return;
    const body = getBody();
    on = next;
    if (on && !browser) {
      browser = mountAssetBrowser({ height: "100%", imageOnly: true });
      holder = document.createElement("div");
      holder.style.cssText = "flex:1;min-height:0";
      holder.appendChild(browser.el);
      body.after(holder);
    }
    if (on) { bodyDisplay = body.style.display; body.style.display = "none"; } else body.style.display = bodyDisplay;
    holder.style.display = on ? "block" : "none";
    if (on) browser.reload(); else browser.stop();
  }
  return {
    bar(modes: { key: string; label: string }[], active: string, onSelect: (key: string) => void) {
      if (on && active !== shownFor) set(false); // something else switched the mode (Send to, gallery)
      shownFor = active;
      const wrap = modeBar([{ key: "assets", label: "Asset" }, ...modes], on ? "assets" : active, (key) => {
        if (key === "assets") { set(true); rerender(); return; }
        set(false);
        onSelect(key);
      });
      wrap.firstElementChild.title = "Reference asset library (images)";
      return wrap;
    },
  };
}
