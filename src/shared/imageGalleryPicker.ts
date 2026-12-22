// imageGalleryPicker.ts — 이미지 도구 5종(Krea2/Z-Image/Klein/Qwen2511/SDXL)의 갤러리를 한
// 오버레이에서 넘나들며 볼 수 있는 공용 피커. MiniMax H3의 이미지 업로드 카드에서
// "갤러리 선택" 방식으로 쓰인다. 이미지를 고르면 해당 도구의 copy_to_input으로 ComfyUI
// 전역 input 폴더에 복사한 뒤(파일명이 유니크해짐) 그 파일명을 콜백으로 돌려준다.
import { C, BRAND } from "../identity";
import { el, clear } from "./ui";
import { createCacheButton, applyThumb } from "./thumbCache";
import { getComfyBase } from "./comfyBase";
import { attachSensitiveToggle, mediaKey, isBlurred, wireRevealButton } from "./sensitiveMedia";
import { mountGalleryLayout } from "./galleryLayout";
import { createGallerySidebar, DRAG_TYPE } from "./gallerySidebar";
import { reflib } from "./reflibApi";

const BASE = getComfyBase();

export interface GalleryToolDef {
  id: string;
  label: string;
  api: string;
  subfolder: string;
  /** the tool's own list route (default the generic "gallery") */
  route?: string;
  /** limits the list to a scope (H3 Frames) */
  scope?: string;
  /** gallery_tools node key: this gallery folders can be managed / pictures moved */
  nodeKey?: string;
  hide?: string[];
  countKind?: "image" | "video";
}

export const IMAGE_GALLERY_TOOLS: GalleryToolDef[] = [
  { id: "krea2", label: "Krea2", api: "/krea2_one", subfolder: "one_krea2", nodeKey: "krea2" },
  { id: "zimage", label: "Z-Image", api: "/z_image_turbo", subfolder: "one_z-image", nodeKey: "zimage" },
  { id: "klein", label: "Flux2 Klein", api: "/flux_klein", subfolder: "one_flux2-klein", nodeKey: "klein" },
  { id: "qwen2511", label: "Qwen Image 2511", api: "/qwen2511_one", subfolder: "one_qwen2511", nodeKey: "qwen2511" },
  { id: "qwen21", label: "Qwen Image 2.1", api: "/qwenimage21_one", subfolder: "one_qwen21", nodeKey: "qwen21" },
  { id: "ideogram46", label: "Ideogram 4.6", api: "/ideogram46_one", subfolder: "one_ideogram46", nodeKey: "ideogram46" },
  { id: "sdxl", label: "SDXL", api: "/sdxl_one", subfolder: "one_sdxl", nodeKey: "sdxl_one" },
  { id: "anima", label: "Anima", api: "/anima_one", subfolder: "one_anima", nodeKey: "anima" },
  { id: "moss", label: "Moss Image", api: "/moss_one", subfolder: "one_moss", nodeKey: "moss" },
  // MiniMax H3's Image Generator stills. Listed by H3's own /images route, which leaves out the clips' extracted last frames
  // (<folder>/frames) — those get their own tab right after it, so the image tab only shows what the Image Generator made and
  // the frames can still be picked as an attachment.
  { id: "upscale", label: "Upscale", api: "/upscale_one", subfolder: "one_upscale", nodeKey: "upscale" },
  { id: "minimaxh3", label: "H3 Image", api: "/minimax_h3_one", subfolder: "one_minimax_h3", route: "images", nodeKey: "minimax_h3", hide: ["frames", "_latent_checkpoints", "_manifests"], countKind: "image" },
  { id: "minimaxh3f", label: "H3 Frames", api: "/minimax_h3_one", subfolder: "one_minimax_h3", route: "images", scope: "frames" },
];

// Each per-tool tab reads the folder set in that tool's ⚙ Settings (save_subfolder; H3 images: img_save_subfolder,
// then save_subfolder), and the default in the list only when nothing is set (node ui_image_gallery_picker.js
// resolveToolSubfolders). Vertex has no folder setting and keeps its fixed folder. Kept per tool id so the Asset
// Library import's own tab list uses the same folders.
const liveFolders: Record<string, string> = {};
const NO_CONFIG = new Set(["input", "output", "vertex", "upscale"]);
let foldersAt = 0;
let foldersPending: Promise<void> | null = null;
export function resolveToolSubfolders(): Promise<void> {
  if (Date.now() - foldersAt < 3000) return Promise.resolve();
  if (foldersPending) return foldersPending;
  const cfgCache: Record<string, Promise<any>> = {};
  const clean = (v: any) => String(v || "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  foldersPending = Promise.all(IMAGE_GALLERY_TOOLS.filter((t) => !NO_CONFIG.has(t.id)).map(async (t) => {
    try {
      cfgCache[t.api] ??= fetch(`${getComfyBase()}${t.api}/config`, { credentials: "include" }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
      const cfg = await cfgCache[t.api];
      const set = t.api === "/minimax_h3_one" ? (clean(cfg.img_save_subfolder) || clean(cfg.save_subfolder)) : clean(cfg.save_subfolder);
      if (set) liveFolders[t.id] = set; else delete liveFolders[t.id];
    } catch { delete liveFolders[t.id]; }
  })).then(() => { foldersAt = Date.now(); foldersPending = null; });
  return foldersPending;
}
function liveSub(tool: { id?: string; subfolder: string }): string {
  return (tool.id && liveFolders[tool.id]) || tool.subfolder;
}

// One page of a per-tool gallery (not INPUT / OUTPUT): the tool's own list route (default the generic /gallery),
// optionally limited to a scope (H3 Frames).
export function toolGalleryUrl(tool: { id?: string; api: string; subfolder: string; route?: string; scope?: string }, offset: number, limit: number, sub?: string): string {
  return `${tool.api}/${tool.route || "gallery"}?offset=${offset}&limit=${limit}&subfolder=${encodeURIComponent(sub || liveSub(tool))}${tool.scope ? `&scope=${tool.scope}` : ""}`;
}

// A pseudo tool for ComfyUI's own input/ directory — not one of the 5 galleries above. Backed
// by the shared /tj_shared/input_gallery + /tj_shared/gallery_folders?root=input routes (the
// same lightweight, non-recursive, per-folder routes the node side uses — confirmed live on
// this backend). Picking one of these needs no copy_to_input — it's already in input/.
export const INPUT_TOOL_ID = "__input__";
const INPUT_TOOL: GalleryToolDef = { id: INPUT_TOOL_ID, label: "INPUT", api: "", subfolder: "" };

// Same idea as INPUT, but for ComfyUI's global output/ root — a raw file sitting there isn't
// necessarily one this app's own 5 galleries know about (e.g. dropped in by hand, or made by a
// workflow outside this app). Backed by /tj_shared/output_gallery + gallery_folders?root=output.
// Picking one still needs a copy_to_input — unlike INPUT, it isn't already there.
export const OUTPUT_TOOL_ID = "__output__";
const OUTPUT_TOOL: GalleryToolDef = { id: OUTPUT_TOOL_ID, label: "OUTPUT", api: "", subfolder: "" };

// copy_to_input is a generic file-copy handler duplicated per tool (same body shape, same
// behavior — it just moves bytes given filename/subfolder/type) — OUTPUT has no tool of its
// own to own a route, so it borrows the first real tool's, exactly like the raw-output picker
// in galleryOverlay.ts already assumes this handler is format/tool-agnostic.
const GENERIC_COPY_API = IMAGE_GALLERY_TOOLS[0].api;

interface PickerImage {
  filename: string;
  subfolder: string;
  mtime?: number;
}

// User: "INPUT/OUTPUT은 폴더도 네이비게이션 되면 좋겠는데... 드롭다운 방식... 최상위 + 하위
// 폴더 2단계까지." First attempt derived the folder tree by fetching (and, worse, paginating
// through) EVERY image under input//output/ just to read off their subfolder names — the user
// caught this directly: "드롭다운으로 폴더 목록만 가져오라고 했는데 왜 폴더에 있는 파일까지
// 전부 검색하는건데" (I only asked for the FOLDER list, why is it scanning every file too) —
// and on a real install with thousands of images this made the whole picker hang ("로딩으로
// 멈춰버려있잖아"). The shared /tj_shared/gallery_folders?root=input|output route (added
// alongside the node port of this same feature) returns ONLY folder names/paths, 2 levels
// deep, with zero image scanning — this is the actual lightweight source that should have been
// used from the start.
interface FolderNode { path: string; label: string; children: FolderNode[] }
const folderTreeCache: Partial<Record<"input" | "output", FolderNode[]>> = {};
async function fetchFolderTree(root: "input" | "output"): Promise<FolderNode[]> {
  if (folderTreeCache[root]) return folderTreeCache[root]!;
  try {
    const r = await fetch(`${BASE}/tj_shared/gallery_folders?root=${root}`, { credentials: "include" });
    if (!r.ok) throw new Error(String(r.status));
    const d = await r.json();
    const conv = (nodes: any[]): FolderNode[] =>
      (Array.isArray(nodes) ? nodes : []).map((n) => ({ path: n.path, label: n.name, children: conv(n.children || []) }));
    folderTreeCache[root] = conv(d.folders || []);
  } catch {
    folderTreeCache[root] = [];
  }
  return folderTreeCache[root]!;
}

// Actual card images for a picked (non-recursive, exact) folder — /tj_shared/input_gallery /
// output_gallery, the same per-folder paginated routes gallery_folders is the tree-only
// counterpart to. folder="" is that root's own loose files only, same convention as every
// other folder entry.
async function fetchRootGallery(root: "input" | "output", offset: number, limit: number, folder: string): Promise<{ images: PickerImage[]; total: number }> {
  try {
    const r = await fetch(`${BASE}/tj_shared/${root}_gallery?offset=${offset}&limit=${limit}&subfolder=${encodeURIComponent(folder)}`, { credentials: "include" });
    if (!r.ok) throw new Error(String(r.status));
    const d = await r.json();
    return { images: (d.images || []).map((x: any) => ({ filename: x.filename, subfolder: (x.subfolder || "").replace(/\\/g, "/"), mtime: x.mtime })), total: d.total ?? (d.images || []).length };
  } catch {
    return { images: [], total: 0 };
  }
}

async function fetchGallery(tool: GalleryToolDef, offset: number, limit: number, folder = ""): Promise<{ images: PickerImage[]; total: number }> {
  if (tool.id === INPUT_TOOL.id) return fetchRootGallery("input", offset, limit, folder);
  if (tool.id === OUTPUT_TOOL.id) return fetchRootGallery("output", offset, limit, folder);
  try {
    await resolveToolSubfolders();
    const r = await fetch(`${BASE}${toolGalleryUrl(tool, offset, limit, folder)}`, { credentials: "include" });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } catch {
    return { images: [], total: 0 };
  }
}

async function copyToInput(tool: GalleryToolDef, img: PickerImage): Promise<string> {
  if (tool.id === INPUT_TOOL.id) return img.subfolder ? `${img.subfolder}/${img.filename}` : img.filename;
  const api = tool.id === OUTPUT_TOOL.id ? GENERIC_COPY_API : tool.api;
  const r = await fetch(`${BASE}${api}/copy_to_input`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename: img.filename, subfolder: img.subfolder || "", type: "output" }),
    credentials: "include",
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.error || "copy failed");
  return d.filename as string;
}

function viewUrl(img: PickerImage, tool: GalleryToolDef) {
  const type = tool.id === INPUT_TOOL.id ? "input" : "output";
  return `${BASE}/view?filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder || "")}&type=${type}&t=${img.mtime || ""}`;
}

const ALL_PICKER_TOOLS: GalleryToolDef[] = [...IMAGE_GALLERY_TOOLS, INPUT_TOOL, OUTPUT_TOOL];

// An image asset from the Asset Library, copied into input/ under a stable name (re-picking overwrites it).
async function assetToInput(id: number): Promise<string> {
  const r = await fetch(reflib.fileUrl({ id, updated: Date.now() / 1000 }), { credentials: "include" });
  if (!r.ok) throw new Error(`asset ${id}: ${r.status}`);
  const blob = await r.blob();
  const ext = ({ "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/bmp": "bmp" } as Record<string, string>)[blob.type] || "png";
  const form = new FormData();
  form.append("image", blob, `asset_${id}.${ext}`);
  form.append("overwrite", "true");
  const up = await fetch(`${BASE}/upload/image`, { method: "POST", body: form, credentials: "include" });
  if (!up.ok) throw new Error(`upload: ${up.status}`);
  return (await up.json()).name;
}

// the Asset Library as a place in the left column (SPEC_RELAY_V1_78_0.md)
const ASSET_TOOL: GalleryToolDef = { id: "__assets__", label: "Asset Library", api: "", subfolder: "" };

// assets: also offer the Asset Library's images (the image tools pass it).
export function openImageGalleryPicker(onPick: (filename: string) => void, initialToolId?: string, { assets = false } = {}) {
  delete folderTreeCache.input; // re-list the folder tree fresh each time the picker opens
  delete folderTreeCache.output;
  let activeTool = ALL_PICKER_TOOLS.find((t) => t.id === initialToolId) || ALL_PICKER_TOOLS[0];
  let offset = 0;
  let total = 0;
  let loading = false;
  let picking = false;
  let activeFolder = ""; // "" = the tab's own root (INPUT folder / OUTPUT folder) — loose files only, not a recursive dump; only meaningful for INPUT/OUTPUT, reset on every tool switch

  const ov = el("div", { style: { position: "fixed", inset: "0", background: "rgba(0,0,0,0.75)", zIndex: "100000", display: "flex", alignItems: "center", justifyContent: "center" } });
  ov.setAttribute("data-tj-gallery", "1");
  const box = el("div", { style: { background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "0", padding: "12px", width: "100vw", height: "100vh", boxSizing: "border-box", minHeight: "0", boxShadow: "0 10px 40px rgba(0,0,0,0.6)", display: "flex", flexDirection: "column", gap: "10px" } });

  const topRow = el("div", { class: "aos-gallery-hdr", style: { display: "flex", alignItems: "center", gap: "8px", flexShrink: "0" } });
  topRow.appendChild(el("div", { text: "🖼 Pick an image from the gallery", style: { color: "#fff", fontSize: "14px", fontWeight: "700", flex: "1" } }));
  const closeBtn = el("button", { type: "button", text: "Close", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "5px 10px", borderRadius: "6px", border: "none", background: "#c0392b", color: "#fff" } });
  closeBtn.addEventListener("click", () => close());
  const cacheBtn = createCacheButton(() => (
    activeTool.id === INPUT_TOOL.id ? { root: "input" as const, subfolder: activeFolder, recursive: false }
    : activeTool.id === OUTPUT_TOOL.id ? { root: "output" as const, subfolder: activeFolder, recursive: false }
    : { root: "output" as const, subfolder: activeFolder || liveSub(activeTool), recursive: true }
  ), () => reloadGrid());
  topRow.appendChild(cacheBtn);
  const revealBtn = el("button", { type: "button", text: "👁 Show", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "5px 10px", borderRadius: "6px", border: `1px solid ${C.border}`, background: "#2a2a3a", color: "#fff" } }) as HTMLButtonElement;
  wireRevealButton(revealBtn);
  topRow.appendChild(revealBtn);
  topRow.appendChild(closeBtn);

  // Left: file-browser style tree (one entry per gallery, real sub-folders under it). INPUT / OUTPUT are read-only trees.
  const toNodes = (nodes: FolderNode[]): any[] => nodes.map((n) => ({ name: n.label, path: n.path, children: toNodes(n.children) }));
  const treeOf = async (root: "input" | "output") => { delete folderTreeCache[root]; return toNodes(await fetchFolderTree(root)); };
  const sidebar = createGallerySidebar({
    tools: ALL_PICKER_TOOLS.map((t) => (t.id === INPUT_TOOL.id || t.id === OUTPUT_TOOL.id) ? Object.assign(t, { children: () => treeOf(t.id === INPUT_TOOL.id ? "input" : "output") }) : t),
    getSub: (t: GalleryToolDef) => liveSub(t),
    onSelect: (t: GalleryToolDef, path: string) => {
      if (assets) { search.style.display = "none"; cacheBtn.style.display = ""; }
      const next = ALL_PICKER_TOOLS.find((x) => x.id === t.id)!;
      activeTool = next;
      // per-tool entries: a path equal to the tool own folder = its whole gallery
      activeFolder = (next.id === INPUT_TOOL.id || next.id === OUTPUT_TOOL.id) ? (path || "") : (path && path !== liveSub(next) ? path : "");
      if (assets) renderAssetList();
      reset();
    },
    onChanged: () => reset(),
    onToast: (m: string) => { statusEl.textContent = m; },
  });
  sidebar.state.tool = activeTool;
  const folderPollTimer = window.setInterval(() => { sidebar.refresh(); }, 5000);

  const grid = el("div", { style: { display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gridAutoRows: "min-content", gap: "6px", overflowY: "auto", flex: "1", minHeight: "0", alignContent: "start" } });
  const selected = new Map<string, PickerImage>();   // key -> img (select mode)
  let selectMode = false;
  const selBar = el("div", { style: { display: "none", alignItems: "center", gap: "8px", flexShrink: "0", fontSize: "11px", color: C.text } });
  const selInfo = el("span", { style: { flex: "1" } });
  const moveBtn = el("button", { type: "button", text: "📂 Move to…", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "11px", padding: "5px 10px", borderRadius: "6px", border: `1px solid ${BRAND}`, background: BRAND, color: "#fff" } });
  selBar.append(selInfo, moveBtn);
  const selectBtn = el("button", { type: "button", text: "☑ Select", title: "Select pictures to move them into another folder", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "5px 10px", borderRadius: "6px", border: `1px solid ${C.border}`, background: C.bg2, color: C.text } });
  const selKey = (img: PickerImage) => (img.subfolder || "") + "/" + img.filename;
  function updateSel() {
    selInfo.textContent = `${selected.size} selected — click pictures, then Move to… (or drag them onto a folder on the left)`;
    selBar.style.display = selectMode && activeTool.nodeKey ? "flex" : "none";
    selectBtn.style.background = selectMode ? BRAND : C.bg2; selectBtn.style.color = selectMode ? "#fff" : C.text;
    selectBtn.style.display = activeTool.nodeKey ? "" : "none";
  }
  selectBtn.addEventListener("click", () => { selectMode = !selectMode; selected.clear(); reset(); });
  moveBtn.addEventListener("click", async () => {
    if (!selected.size) return;
    const dest = await sidebar.pickDestination(activeTool);
    if (!dest) return;
    await sidebar.moveFiles(activeTool, [...selected.values()].map((i) => ({ filename: i.filename, subfolder: i.subfolder || "" })), dest);
    selected.clear();
  });
  mountGalleryLayout(grid, topRow, { colMin: 120, before: closeBtn, like: closeBtn });
  topRow.insertBefore(selectBtn, cacheBtn);
  const statusEl = el("div", { style: { color: C.muted, fontSize: "11px", flexShrink: "0" } });
  const moreBtn = el("button", { type: "button", text: "Load more", style: { cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "6px 10px", borderRadius: "6px", border: `1px solid ${C.border}`, background: C.bg2, color: C.text, flexShrink: "0" } });
  moreBtn.style.display = "none";
  moreBtn.addEventListener("click", () => loadMore());

  const main = el("div", { style: { flex: "1", minWidth: "0", minHeight: "0", display: "flex", flexDirection: "column", gap: "8px" } });
  const search = el("input", { type: "text", placeholder: "Search name or tag…", style: { display: "none", flexShrink: "0", fontFamily: "inherit", fontSize: "12px", padding: "6px 8px", borderRadius: "6px", border: `1px solid ${C.border}`, background: C.bg2, color: C.text } }) as HTMLInputElement;
  search.addEventListener("input", () => reset());
  // Load All: every remaining page; stops if the tab or folder changes, or the window closes. (node v1.98.7)
  const allBtn = moreBtn.cloneNode(false) as HTMLButtonElement;
  allBtn.textContent = "Load All"; allBtn.style.display = "none";
  allBtn.addEventListener("click", async () => {
    const view = () => `${activeTool.id}|${activeFolder}`, start = view();
    allBtn.disabled = true; allBtn.textContent = "Loading…";
    try {
      while (offset < total && view() === start && moreBtn.isConnected) { const before = offset; await loadMore(); if (offset <= before) break; }
    } finally { allBtn.disabled = false; allBtn.textContent = "Load All"; }
  });
  const moreRow = document.createElement("div");
  moreRow.style.cssText = "display:flex;gap:8px;justify-content:center;flex-shrink:0";
  moreRow.append(moreBtn, allBtn);
  main.append(search, selBar, grid, statusEl, moreRow);
  const body = el("div", { style: { flex: "1", minHeight: "0", display: "flex", gap: "10px" } });
  body.append(sidebar.el, main);
  box.append(topRow, body);

  // Asset Library entries on top of the folder tree: "All" plus one row per category that holds images.
  let assetRows: any[] | null = null;
  const assetList = el("div", { style: { flexShrink: "0", maxHeight: "45%", overflowY: "auto", fontSize: "12px", borderBottom: `1px solid ${C.border}`, paddingBottom: "6px" } });
  function renderAssetList() {
    clear(assetList);
    const counts = new Map<string, number>();
    for (const a of assetRows || []) counts.set(a.category, (counts.get(a.category) || 0) + 1);
    const entry = (cat: string, label: string, count: number | undefined, depth: number) => {
      const on = activeTool === ASSET_TOOL && activeFolder === cat;
      const r = el("div", { style: { display: "flex", gap: "4px", padding: "4px 6px", paddingLeft: `${6 + depth * 14}px`, borderRadius: "5px", cursor: "pointer", background: on ? BRAND : "", color: on ? "#fff" : C.text, whiteSpace: "nowrap" } });
      r.append(el("span", { text: depth ? "📁" : "📦" }), el("span", { text: label, style: { flex: "1", overflow: "hidden", textOverflow: "ellipsis" } }), el("span", { text: count == null ? "" : String(count), style: { fontSize: "10px", opacity: ".7" } }));
      r.addEventListener("click", () => { sidebar.closeMenu(); showAssets(cat); });
      assetList.appendChild(r);
    };
    entry("", "Asset Library", assetRows?.length, 0);
    for (const c of [...counts.keys()].sort()) entry(c, c, counts.get(c), 1);
  }
  async function showAssets(category: string) {
    activeTool = ASSET_TOOL; activeFolder = category; selectMode = false; selected.clear();
    sidebar.state.tool = ASSET_TOOL; sidebar.refresh(); // clears the folder highlight, disables folder buttons
    search.style.display = ""; cacheBtn.style.display = "none";
    renderAssetList(); reset();
    if (!assetRows) {
      const r: any = await reflib.list("image" as any);
      assetRows = r.ok ? r.assets || [] : [];
      renderAssetList();
      if (activeTool === ASSET_TOOL) reset();
      if (!r.ok) statusEl.textContent = "Asset Library is not reachable (ComfyUI-TJ_NODE).";
    }
  }
  function loadAssets() {
    clear(grid);
    moreBtn.style.display = "none";
    if (!assetRows) { statusEl.textContent = "Loading…"; return; }
    const q = search.value.trim().toLowerCase();
    const rows = assetRows.filter((a) => (!activeFolder || a.category === activeFolder)
      && (!q || [a.name, ...(a.tags || [])].join(" ").toLowerCase().includes(q)));
    for (const a of rows) {
      const cell = el("div", { title: `${a.name} (#${a.id}, ${a.category})`, style: { position: "relative", borderRadius: "4px", overflow: "hidden", border: `1px solid ${C.border}`, background: C.bg2, cursor: "pointer" } });
      const im = el("img", { src: reflib.thumbUrl(a), loading: "lazy", style: { width: "100%", height: "auto", display: "block" } });
      cell.append(im, el("div", { text: a.name, style: { fontSize: "10px", color: C.text, padding: "2px 4px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }));
      cell.addEventListener("click", async () => {
        if (picking) return;
        picking = true; cell.style.opacity = "0.5";
        try { onPick(await assetToInput(a.id)); close(); }
        catch (e: any) { picking = false; cell.style.opacity = ""; statusEl.textContent = `Could not load the asset — ${e.message}`; }
      });
      grid.appendChild(cell);
    }
    statusEl.textContent = rows.length ? `${rows.length} assets` : "No image assets here.";
  }
  if (assets) { sidebar.el.prepend(assetList); renderAssetList(); }
  ov.appendChild(box);

  function close() {
    window.clearInterval(folderPollTimer);
    document.removeEventListener("keydown", onKey);
    document.body.removeChild(ov);
  }
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);

  function reset() {
    updateSel();
    reloadGrid();
  }

  function reloadGrid() {
    offset = 0;
    total = 0;
    clear(grid);
    statusEl.textContent = "Loading…";
    loadMore();
  }

  async function loadMore() {
    if (activeTool === ASSET_TOOL) { loadAssets(); return; }
    if (loading) return;
    loading = true;
    const tool = activeTool;
    const folder = activeFolder;
    const data = await fetchGallery(tool, offset, 60, folder);
    if (tool.id !== activeTool.id || folder !== activeFolder) { loading = false; return; }
    total = data.total || 0;
    const imgs = data.images || [];
    imgs.forEach((img) => {
      const cell = el("div", { style: { position: "relative", borderRadius: "4px", overflow: "hidden", border: `1px solid ${C.border}`, background: C.bg2, cursor: "pointer" } });
      const im = el("img", { style: { width: "100%", height: "auto", display: "block" } });
      applyThumb(im as HTMLImageElement, viewUrl(img, tool));
      cell.appendChild(im);
      // 눈가리기 — this picker had no blur handling at all (unlike every tool's own gallery
      // grid), so a hidden reference image was fully visible + pickable here. Blur the tile
      // like the grid does, and refuse the pick outright while it's still hidden — picking
      // is a one-click action with no "are you sure", so a blurred item must not reach onPick.
      const k = mediaKey(img.filename, img.subfolder || "");
      attachSensitiveToggle(cell, im, k, "tl");
      if (tool.nodeKey) {
        cell.draggable = true;
        cell.addEventListener("dragstart", (e) => {
          const files = selectMode && selected.has(selKey(img)) ? [...selected.values()] : [img];
          e.dataTransfer?.setData(DRAG_TYPE, JSON.stringify(files.map((i) => ({ filename: i.filename, subfolder: i.subfolder || "" }))));
          if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
        });
      }
      const mark = () => { const on = selected.has(selKey(img)); cell.style.outline = on ? `3px solid ${BRAND}` : ""; cell.style.opacity = on ? "0.8" : ""; };
      mark();
      cell.addEventListener("click", async () => {
        if (picking) return;
        if (selectMode && tool.nodeKey) {
          const kk = selKey(img);
          selected.has(kk) ? selected.delete(kk) : selected.set(kk, img);
          mark(); updateSel();
          return;
        }
        if (isBlurred(k)) return;
        picking = true;
        const prevOpacity = cell.style.opacity;
        cell.style.opacity = "0.5";
        try {
          const filename = await copyToInput(tool, img);
          onPick(filename);
          close();
        } catch {
          cell.style.opacity = prevOpacity;
          picking = false;
        }
      });
      grid.appendChild(cell);
    });
    offset += imgs.length;
    statusEl.textContent = imgs.length || total ? `${offset} / ${total}` : "No images saved in this tool's gallery yet.";
    moreBtn.style.display = allBtn.style.display = offset < total ? "block" : "none";
    loading = false;
  }

  resolveToolSubfolders().then(() => {
    const t = activeTool;
    if (t === ASSET_TOOL) return sidebar.refresh();
    sidebar.state.path = t.nodeKey ? liveSub(t) : "";
    sidebar.state.open.add(t.id + ":" + (t.nodeKey ? liveSub(t) : ""));
    return sidebar.refresh();
  });
  reset();
  document.body.appendChild(ov);
}
