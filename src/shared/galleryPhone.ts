// galleryPhone.ts — web-only phone layout (<=767px) shared by every gallery and picker. Desktop is untouched.
//   • the header keeps its title, Select, Close, Privacy and Show/Hide; everything else drops down from a ☰ button
//   • the folder tree is a dropdown on top of the pictures instead of a column beside them (gallerySidebar.ts)
//   • the model tabs are one select (unifiedGallery.ts), and pictures start at two columns (galleryLayout.ts)
export const phoneMedia = window.matchMedia("(max-width: 767px)");

const CSS = `
.tj-gal-menu-btn, .tj-gal-tree-btn, .tj-gal-tab-select { display: none; }
@media (max-width: 767px) {
  .tj-gal-head { flex-wrap: wrap !important; gap: 6px !important; }
  .tj-gal-head > .tj-gal-title { flex: 1 1 0 !important; min-width: 0 !important; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; order: -5; }
  .tj-gal-head .tj-gal-group { display: contents !important; }
  .tj-gal-head .tj-gal-select { order: -4; }
  .tj-gal-head .tj-gal-menu-btn { display: block; order: -3; }
  .tj-gal-head .tj-gal-close { order: -2; }
  .tj-gal-head button { min-height: 34px; }
  /* Privacy and Show/Hide: always in sight, one row of their own under the title */
  .tj-gal-head .tj-gal-privacy { flex: 1 1 calc(50% - 3px) !important; white-space: nowrap; order: 0; }
  .tj-gal-head .tj-gal-item { order: 1; }
  .tj-gal-head:not(.tj-gal-open) .tj-gal-item { display: none !important; }
  .tj-gal-head::before { content: ""; flex: 0 0 100%; height: 0; order: -1; }
  .tj-gal-head label.tj-gal-item { flex: 1 1 100% !important; min-height: 34px; order: 2; }
  .tj-gal-head label.tj-gal-item input[type=range] { flex: 1; width: auto !important; }

  :has(> .tj-gal-tree) { flex-direction: column !important; gap: 8px !important; }
  /* stacked now: the picture column must shrink to the screen, or its grid cannot scroll */
  .tj-gal-tree ~ * { min-height: 0 !important; }
  .tj-gal-tree { width: 100% !important; flex: 0 0 auto !important; padding: 0 !important; border: none !important; background: transparent !important; }
  .tj-gal-tree-btn { display: flex; order: -1; }
  .tj-gal-tree:not(.tj-gal-open) > :not(.tj-gal-tree-btn) { display: none !important; }
  .tj-gal-tree > .tj-gal-tree-list { flex: none !important; max-height: 45vh; }
  .tj-gal-tree > .tj-gal-tree-list > div { padding-top: 9px !important; padding-bottom: 9px !important; font-size: 13px; }
  .tj-gal-tree > .tj-gal-grip { display: none !important; }

  .tj-gal-tabs > button[data-k] { display: none !important; }
  .tj-gal-tab-select { display: block; flex: 1; min-width: 0; }
}`;

export function ensureGalleryPhoneCss() {
  if (document.getElementById("tj-gal-phone-css")) return;
  const st = document.createElement("style"); st.id = "tj-gal-phone-css"; st.textContent = CSS;
  document.head.append(st);
}

/** The header row of a gallery: marks what stays and what goes into the ☰ dropdown. */
export function wirePhoneHeader(row: HTMLElement) {
  if (row.classList.contains("tj-gal-head")) return;
  ensureGalleryPhoneCss();
  row.classList.add("tj-gal-head");
  const menu = document.createElement("button");
  menu.type = "button"; menu.className = "tj-gal-menu-btn"; menu.textContent = "☰ Menu"; menu.title = "Gallery menu";
  menu.style.cssText = "cursor:pointer;font-family:inherit;font-size:12px;padding:5px 10px;border-radius:6px;border:none;background:#2a2a3a;color:#fff";
  const open = (on: boolean) => { row.classList.toggle("tj-gal-open", on); menu.style.background = on ? "#7612DA" : "#2a2a3a"; };
  menu.addEventListener("click", () => open(!row.classList.contains("tj-gal-open")));
  // the gallery adds its buttons to the row after this call: sort them once it is built
  setTimeout(() => {
    row.append(menu);
    const sort = (e: HTMLElement, first: boolean) => {
      if (e === menu) return;
      const text = (e.textContent || "").trim();
      if (first && e.tagName !== "BUTTON") { e.classList.add("tj-gal-title"); return; }
      if (e.tagName === "BUTTON" && /Close$|^[✕×]$/.test(text)) { e.classList.add("tj-gal-close"); return; }
      if (e.tagName === "BUTTON" && /Select$/.test(text)) { e.classList.add("tj-gal-select"); return; }
      if (e.tagName === "BUTTON" && /Privacy|👁|Show$|Hide$/.test(text)) { e.classList.add("tj-gal-privacy"); return; }
      if (e.tagName === "DIV" && e.querySelector("button")) { e.classList.add("tj-gal-group"); ([...e.children] as HTMLElement[]).forEach((c) => sort(c, false)); return; }
      // hidden now = only shown while pictures are picked (Delete, Move to…, Apply): stays in sight without the menu
      if (e.style.display !== "none") e.classList.add("tj-gal-item");
    };
    ([...row.children] as HTMLElement[]).forEach((c, i) => sort(c, i === 0));
  });
  // a pick closes the menu, like any dropdown
  row.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("button.tj-gal-item")) open(false); });
}
