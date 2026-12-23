// view.ts — ITDA Studio toolbar + timeline + media bin + properties panel + render modal.
// Visual reference: standalone ITDA (web/index.html/style.css) for Media Bin card-grid +
// transport bar detail; TJ_NODE_STUDIO_ONE port (itda_style.css/dom_build.js) for the purple
// header/toolbar chrome and sectioned Properties panel. Built with this repo's own
// el()/panel()/row()/col() convention (src/shared/ui.ts), not literal DOM-string reuse.
import { releaseMedia } from "../../shared/mediaRelease";
import { el, panel, row, label, clear } from "../../shared/ui";
import { C, BRAND } from "../../identity";
import * as api from "./api";
import { ItdaState, type ItdaClip, type DragState } from "./core";
import { createItdaGalleryOverlay } from "./galleryOverlay";
import { openVideoGalleryPicker } from "./videoGalleryPicker";
import { openAudioGalleryPicker } from "../../shared/audioGalleryPicker";
import { createItdaSettingsOverlay } from "./settings";

// itda_style.css's real value (`.ruler{height:48px}`) — was 30, a guessed number.
const RULER_HEIGHT = 48;

// View-level prefs (zoom/track-height/snap/thumb-size/media-view-mode/hidden+locked
// tracks) — client-side only, not part of the saved project JSON, same split
// core_itda_studio.js's own defaultState() makes (pxPerFrame/laneHeight/snap/
// mediaThumb/lockedLanes/hiddenLanes persisted via LS_KEY). None of this was wired
// up at all before — every reload silently reset the zoom slider, track height,
// thumbnail size, etc. back to their hardcoded defaults.
const ITDA_VIEW_LS_KEY = "aos_itda_view_v1";
interface ItdaViewPrefs {
  zoomPxPerFrame?: number;
  trackHeight?: number;
  snap?: boolean;
  thumbSize?: number;
  mediaViewMode?: "grid" | "list";
  hiddenTracks?: number[];
  lockedTracks?: number[];
  // last project opened — was hardcoded to always boot into "itda-project-1"
  // regardless of what the user actually worked on last session.
  lastProject?: string;
}
function loadViewPrefs(): ItdaViewPrefs {
  try { return JSON.parse(localStorage.getItem(ITDA_VIEW_LS_KEY) || "{}"); } catch { return {}; }
}
function saveViewPrefs(p: ItdaViewPrefs) {
  try { localStorage.setItem(ITDA_VIEW_LS_KEY, JSON.stringify(p)); } catch {}
}

export function renderItda(container: HTMLElement) {
  const state = new ItdaState();
  const viewPrefs = loadViewPrefs();
  if (viewPrefs.zoomPxPerFrame) state.zoomPxPerFrame = viewPrefs.zoomPxPerFrame;
  if (viewPrefs.trackHeight) state.trackHeight = viewPrefs.trackHeight;
  if (viewPrefs.snap != null) state.snap = viewPrefs.snap;
  if (viewPrefs.lastProject) state.project = viewPrefs.lastProject;
  let dragState: DragState | null = null;
  let dragEl: HTMLElement | null = null;
  const trackHidden = new Set<number>(viewPrefs.hiddenTracks || []);
  const trackLocked = new Set<number>(viewPrefs.lockedTracks || []);
  function persistViewPrefs() {
    saveViewPrefs({
      zoomPxPerFrame: state.zoomPxPerFrame,
      trackHeight: state.trackHeight,
      snap: state.snap,
      thumbSize,
      mediaViewMode,
      hiddenTracks: [...trackHidden],
      lockedTracks: [...trackLocked],
      lastProject: state.project,
    });
  }

  const root = el("div", { class: "itda-root", style: { position: "relative", display: "flex", flexDirection: "column", height: "100%", background: C.bg0, boxSizing: "border-box", overflow: "hidden", fontFamily: "inherit" } });
  container.appendChild(root);

  // ── App Settings (system-wide — Gallery Path + LLM backend/model) ────────
  const settingsOverlay = createItdaSettingsOverlay();
  settingsOverlay.el.dataset.aosSettings = "1";
  root.appendChild(settingsOverlay.el);

  // ── header — purple gradient title strip with status dot, matching the node pack's
  // "ITDA ONE STUDIO (TJ)" header (itda_style.css .app-header) ─────────────────────────
  const statusDot = el("span", {
    style: { width: "7px", height: "7px", borderRadius: "50%", background: "#33e08a", boxShadow: "0 0 6px #33e08a", flexShrink: "0" },
  });
  const statusEl = el("span", { style: { color: "rgba(255,255,255,0.82)", fontSize: "11px" } });
  // editable project name — dom_build.js's `projectName` <input>, not a static label.
  // Committing a rename calls api.renameProject then re-boots under the new name.
  const projectNameInput = el("input", {
    type: "text",
    value: state.project,
    spellcheck: "false",
    style: {
      background: "transparent", color: "#fff", fontSize: "12px", fontWeight: "600",
      border: "1px solid transparent", borderRadius: "4px", padding: "3px 6px", width: "140px",
    },
    onfocus: (e: Event) => { (e.target as HTMLInputElement).style.borderColor = "rgba(255,255,255,0.22)"; (e.target as HTMLInputElement).style.background = "#0d0e12"; },
    onblur: async (e: Event) => {
      const input = e.target as HTMLInputElement;
      input.style.borderColor = "transparent";
      input.style.background = "transparent";
      const next = input.value.trim();
      if (!next || next === state.project) { input.value = state.project; return; }
      try {
        await api.renameProject(state.project, next);
        await bootProject(next);
      } catch { input.value = state.project; }
    },
  }) as HTMLInputElement;

  // measured: target header bg is flat near-black (#111219), NOT a purple gradient —
  // probe.py on the reference (region 0,0,1217,40) reports BACKGROUND=#111219 at every
  // x sample (left/mid/right); purple is reserved for accent chips (Render pill, active tab).
  const header = el("div", {
    style: {
      flexShrink: "0",
      background: "#111219",
      padding: "8px 14px",
      display: "flex",
      alignItems: "center",
      gap: "10px",
      borderBottom: `1px solid ${C.border}`,
    },
  });
  // Render mode — matches dom_build.js's header-level `renderMode` <select> (Video +
  // Audio / Video Only / Audio Only), placed left of the Render button. Decision (per
  // ITDA_GAPS item 4, read against itda_app_ported.js's render flow): the select IS
  // the mode picker now — the old 3-button modal is simplified to a length + Confirm
  // dialog that renders using whatever this header select is currently set to, so
  // there's exactly one place the mode lives, matching the node.
  const renderModeSelect = el("select", {
    title: "Render mode",
    style: { background: "#0d0e12", color: "#fff", border: "1px solid rgba(255,255,255,0.22)", borderRadius: "999px", padding: "4px 8px", fontSize: "11px", cursor: "pointer" },
  }, [
    el("option", { value: "video_audio", text: "Video + Audio" }),
    el("option", { value: "video_only", text: "Video Only" }),
    el("option", { value: "audio_only", text: "Audio Only" }),
  ]) as HTMLSelectElement;

  // ── ☰ Menu dropdown — dom_build.js's `itdaMenuDropdown`: Project Settings / App
  // Settings / Project… / Save, all folded under one menu button instead of 4 loose
  // top-level buttons (App Settings/Gallery/Save were previously separate always-visible
  // buttons — Gallery stays a top-level button per the reference's topbar, but the other
  // 3 move into the menu). ──────────────────────────────────────────────────────────
  const menuDropdown = el("div", {
    style: {
      display: "none", position: "absolute", top: "calc(100% + 4px)", left: "0",
      background: "#16171d", border: `1px solid ${C.border}`, borderRadius: "8px",
      minWidth: "170px", zIndex: "50", boxShadow: "0 8px 24px rgba(0,0,0,0.5)", overflow: "hidden",
    },
  });
  function menuItem(text: string, onclick: () => void) {
    return el("button", {
      type: "button", text, onclick: () => { menuDropdown.style.display = "none"; onclick(); },
      style: {
        display: "block", width: "100%", textAlign: "left", background: "transparent", color: C.text,
        border: "none", padding: "8px 12px", fontSize: "12px", cursor: "pointer",
      },
      onmouseenter: (e: Event) => { (e.target as HTMLElement).style.background = C.bg2; },
      onmouseleave: (e: Event) => { (e.target as HTMLElement).style.background = "transparent"; },
    });
  }
  function menuSep() {
    return el("div", { style: { height: "1px", margin: "3px 2px", background: C.border } });
  }
  // Exact order/grouping per the user's spec: Project Library first, then a
  // separator, then New/Load/Save as one group, another separator, then the two
  // Settings items. Matches dom_build.js's itdaMenuDropdown + .itda-menu-sep.
  menuDropdown.append(
    menuItem("📁 Project Library…", () => projectListOv.show()),
    menuSep(),
    menuItem("＋ New Project", async () => {
      const name = window.prompt("New project name:", "");
      if (!name || !name.trim()) return;
      try { await api.newProject(name.trim()); await bootProject(name.trim()); } catch {}
    }),
    menuItem("📂 Load Project", () => loadProjectOv.show()),
    menuItem("💾 Save Project", async () => { await state.save(); refreshStatus(); }),
    menuSep(),
    menuItem("⚙ Project Settings", () => projectSettingsOv.show()),
    ((b: HTMLElement) => { b.classList.add("aos-top-owned"); b.dataset.aos = "settings"; return b; })(menuItem("🖥 App Settings", () => settingsOverlay.show()))
  );
  const menuWrap = el("div", { style: { position: "relative" } });
  const menuBtn = ghostBtn("☰ Menu", () => {
    menuDropdown.style.display = menuDropdown.style.display === "none" ? "block" : "none";
  });
  menuWrap.append(menuBtn, menuDropdown);
  document.addEventListener("click", (e) => {
    if (!menuWrap.contains(e.target as Node)) menuDropdown.style.display = "none";
  });

  const fullscreenBtn = ghostBtn("⛶", () => {
    if (!document.fullscreenElement) root.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.();
  }, "Fullscreen");

  const renderTopBtn = pillBtn("⏺ Render", () => openRenderModal()) as HTMLButtonElement;

  header.append(
    statusDot,
    el("span", { text: "ITDA ONE STUDIO", style: { color: "#fff", fontWeight: "800", fontSize: "15px", letterSpacing: "0.02em", marginRight: "4px" } }),
    menuWrap,
    projectNameInput,
    el("div", { style: { flex: "1" } }),
    statusEl,
    ((b: HTMLElement) => { b.classList.add("aos-top-owned"); b.dataset.aos = "gallery"; return b; })(ghostBtn("🖼 Gallery", () => galleryOv.show())),
    renderModeSelect,
    renderTopBtn,
    fullscreenBtn
  );
  root.appendChild(header);

  // ── ⚙ Project Settings — per-project FPS/Total Frames (dom_build.js's
  // "⚙ Project Settings" menu item; distinct from the system-wide App Settings). ──────
  const fpsInput = el("input", { type: "number", min: "1", step: "0.001", style: inputStyle() }) as HTMLInputElement;
  const totalFramesInput = el("input", { type: "number", min: "1", step: "1", style: inputStyle() }) as HTMLInputElement;
  // 3rd field, was missing entirely — matches the node's select exactly (UI-only
  // there too, no separate processing logic behind the value, so this is a
  // store-only field here as well).
  const framePolicySelect = el("select", { style: inputStyle() }, [
    el("option", { value: "normalize", text: "Normalize to Project FPS" }),
    el("option", { value: "drop", text: "Frame Drop" }),
    el("option", { value: "interpolate", text: "Interpolation" }),
  ]) as HTMLSelectElement;
  const projectSettingsOv = smallModal("⚙ Project Settings", [
    fieldRow("FPS", fpsInput),
    fieldRow("Total Frames", totalFramesInput),
    fieldRow("Frame Policy", framePolicySelect),
  ], async () => {
    const fps = Number(fpsInput.value) || state.fps;
    const total = Math.max(1, Math.round(Number(totalFramesInput.value) || state.totalFrames));
    // FPS change rescales every clip proportionally (matches itda_app_ported.js's
    // showSettingsPopup Apply handler): ratio = newFps/oldFps applied to each clip's
    // start/length/source_in/source_out so the same WALL-CLOCK timing is preserved
    // across the fps change, not the same frame numbers. Below 16fps is clamped to
    // 16 with a warning (too low to be a usable frame rate here); 60fps+ only warns,
    // no clamp.
    if (fps !== state.fps) {
      let targetFps = fps;
      if (targetFps < 16) {
        statusEl.textContent = "FPS below 16 clamped to 16";
        targetFps = 16;
      } else if (targetFps >= 60) {
        statusEl.textContent = `FPS ${targetFps} is very high — proceeding anyway`;
      }
      const ratio = targetFps / state.fps;
      for (const t of state.tracks) {
        for (const c of t.clips) {
          c.start = Math.round(c.start * ratio);
          c.duration = Math.max(1, Math.round(c.duration * ratio));
          c.source_in = Math.round((c.source_in || 0) * ratio);
          c.source_out = Math.round((c.source_out || c.duration) * ratio);
        }
      }
      state.totalFrames = Math.round(state.totalFrames * ratio);
      state.fps = targetFps;
    } else {
      state.totalFrames = total;
    }
    state.framePolicy = framePolicySelect.value as any;
    state.dirty = true;
    await state.save();
    renderRuler(); renderTracks(); refreshStatus();
  }, () => {
    fpsInput.value = String(state.fps);
    totalFramesInput.value = String(state.totalFrames);
    framePolicySelect.value = state.framePolicy;
  });

  // ── 📁 Project Library — EXACT structural port of itda_app_ported.js's
  // showProjectPopup() (~1576-1606): clicking a row only SELECTS/highlights it (does
  // NOT switch project immediately — that was this file's own earlier invention, not
  // a real mirror of the source); footer holds the actual actions: +New Project /
  // Open / Duplicate / Rename / Delete / Close, exactly matching the node's own
  // 5-button + Close footer, each wired to the same routes ($('projectNew')/
  // ('projectOpen')/('projectDuplicate')/('projectRename')/('projectDelete')).
  let projectLibrarySelected = state.project;
  const projectListBody = el("div", { style: { display: "flex", flexDirection: "column", gap: "4px", maxHeight: "220px", overflowY: "auto" } });
  function projectFooterBtn(text: string, onclick: () => void) {
    return el("button", {
      type: "button", text, onclick,
      style: { background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px 10px", fontSize: "11px", cursor: "pointer" },
    });
  }
  function renderProjectLibraryList() {
    projectListBody.innerHTML = "";
    projectListBody.appendChild(el("div", { text: "Projects are stored in ComfyUI/input/ITDA/projects.", style: { color: C.muted, fontSize: "10px", marginBottom: "4px" } }));
  }
  const projectListOv = smallModal("📁 Project Library", [projectListBody], null, async () => {
    projectLibrarySelected = state.project;
    await refreshProjectLibraryList();
  });
  async function refreshProjectLibraryList() {
    renderProjectLibraryList();
    try {
      const res = await api.listProjects();
      const items = res.items || [];
      if (!items.length) {
        projectListBody.appendChild(el("div", { text: "No projects yet.", style: { color: C.muted, fontSize: "11px" } }));
        return;
      }
      for (const item of items) {
        projectListBody.appendChild(el("button", {
          type: "button", text: item.name,
          style: { display: "block", width: "100%", textAlign: "left", background: item.name === projectLibrarySelected ? "#2a1f45" : "transparent", color: C.text, border: `1px solid ${item.name === projectLibrarySelected ? BRAND : C.border}`, borderRadius: "6px", padding: "6px 8px", fontSize: "12px", cursor: "pointer", marginBottom: "2px" },
          onclick: () => { projectLibrarySelected = item.name; refreshProjectLibraryList(); },
        }));
      }
    } catch {}
  }
  // rebuild the footer (smallModal's own Apply-button branch is unused — onApply
  // is null above — this modal has its own custom action row).
  (() => {
    const modalCard = (projectListOv.el.firstChild as HTMLElement);
    const footer = el("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap", padding: "10px 16px 16px" } }, [
      projectFooterBtn("+ New Project", async () => {
        const name = window.prompt("New Project Name", "itda-project-1");
        if (!name) return;
        try { await api.newProject(name); projectListOv.hide(); await bootProject(name); } catch {}
      }),
      projectFooterBtn("Open", async () => {
        if (!projectLibrarySelected) return;
        projectListOv.hide();
        await bootProject(projectLibrarySelected);
      }),
      projectFooterBtn("Duplicate", async () => {
        if (!projectLibrarySelected) return;
        const target = window.prompt("Duplicate Project Name", `${projectLibrarySelected}-copy`);
        if (!target) return;
        try {
          await api.duplicateProject(projectLibrarySelected, target);
          projectLibrarySelected = target;
          await refreshProjectLibraryList();
        } catch {}
      }),
      projectFooterBtn("Rename", async () => {
        if (!projectLibrarySelected) return;
        const target = window.prompt("Rename Project", projectLibrarySelected);
        if (!target || target === projectLibrarySelected) return;
        try {
          await api.renameProject(projectLibrarySelected, target);
          if (state.project === projectLibrarySelected) {
            projectListOv.hide();
            await bootProject(target);
          } else {
            projectLibrarySelected = target;
            await refreshProjectLibraryList();
          }
        } catch {}
      }),
      projectFooterBtn("Delete", async () => {
        if (!projectLibrarySelected) return;
        const target = projectLibrarySelected;
        if (!window.confirm(`Delete project "${target}"? Project file, media folder, and cache folder will be deleted.`)) return;
        try {
          await api.deleteProject(target);
          if (state.project === target) {
            projectListOv.hide();
            await bootProject("itda-project-1");
          } else {
            projectLibrarySelected = state.project;
            await refreshProjectLibraryList();
          }
        } catch {}
      }),
      projectFooterBtn("Close", () => projectListOv.hide()),
    ]);
    modalCard?.appendChild(footer);
  })();

  // ── 📂 Load Project — one-click top-level shortcut: just a name list, click a row
  // to switch (initProject via bootProject), no management (Duplicate/Rename/Delete
  // stays exclusively in "📁 Project…", untouched by this addition).
  const loadProjectBody = el("div", { style: { display: "flex", flexDirection: "column", gap: "4px", maxHeight: "260px", overflowY: "auto" } });
  const loadProjectOv = smallModal("📂 Load Project", [loadProjectBody], null, async () => {
    loadProjectBody.innerHTML = "";
    try {
      const res = await api.listProjects();
      for (const item of res.items || []) {
        loadProjectBody.appendChild(el("button", {
          type: "button", text: item.name === state.project ? `● ${item.name}` : item.name,
          style: { display: "block", width: "100%", textAlign: "left", background: item.name === state.project ? "#2a1f45" : "transparent", color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px 8px", fontSize: "12px", cursor: "pointer", marginBottom: "2px" },
          onclick: async () => { await bootProject(item.name); loadProjectOv.hide(); },
        }));
      }
    } catch {}
  });

  // ── action toolbar — icon buttons, compact, matching the node's action-row density ──
  // Order below mirrors dom_build.js's `actionRow` build EXACTLY — no button here that
  // isn't in that file. "Add Video Track"/"Add Audio Track" were removed: dom_build.js
  // has no such buttons at all (grepped, zero matches) — the reference uses a fixed
  // LANE_COUNT=3, kind-agnostic lane model with no user-facing "add a track" action.
  // That was a fabricated feature from an earlier pass, not a real mirror of the source.
  const actionToolbar = row(
    [
      mkIconBtn("⏮", () => { state.markIn(); refreshStatus(); statusEl.textContent = `Mark In · F${state.playhead}`; }, "Mark In (I)"),
      mkIconBtn("⏭", () => { state.markOut(); refreshStatus(); statusEl.textContent = `Mark Out · F${state.playhead}`; }, "Mark Out (O)"),
      mkIconBtn("⊘", () => { state.clearRange(); refreshStatus(); statusEl.textContent = "Range cleared"; }, "Clear Range"),
      sep(),
      snapPill(),
      peakMatchPill(),
      sep(),
      mkIconBtn("✂", () => {
        if (state.splitSelectedAtPlayhead()) { renderTracks(); renderProps(); refreshStatus(); statusEl.textContent = "Split"; }
      }, "Split — cut the selected clip at the playhead"),
      mkIconBtn("🧵", () => {
        const c = state.stitchSelected();
        renderTracks(); renderProps(); refreshStatus();
        statusEl.textContent = c ? "Stitched as layer container" : "Select 2+ clips (ctrl/shift-click) to Stitch";
      }, "Stitch — combine 2+ selected clips into one layer container"),
      mkIconBtn("🪢", () => {
        const ok = state.unstitchSelected();
        renderTracks(); renderProps(); refreshStatus();
        statusEl.textContent = ok ? "UnStitched" : "Select a Stitched clip to UnStitch";
      }, "UnStitch — restore a stitched clip's originals"),
      // ── disabled on the node itself (itda_app_ported.js's autoStitchClip /
      // addTransition / aiDetect buttons ship `disabled=""` in dom_build.js) — kept
      // visually present here, non-interactive, to match that dormant state.
      mkIconBtn("🪄", () => {}, "Auto Stitch — select 2 video clips (in time order) to analyze the best overlap cut point"),
      mkIconBtn("🎞", () => {}, "Transition — select 2 adjacent video clips to insert a transition at the join"),
      mkIconBtn("✨", () => {}, "AI Detect — Scene / Beat detection for the selected clip"),
      sep(),
      mkIconBtn("🔗", () => {
        const ok = state.groupSelected();
        renderProps(); refreshStatus();
        statusEl.textContent = ok ? "Grouped" : "Select 2+ clips (ctrl/shift-click) to Group";
      }, "Group"),
      mkIconBtn("⛓️‍💥", () => {
        const ok = state.ungroupSelected();
        renderProps(); refreshStatus();
        statusEl.textContent = ok ? "Ungrouped" : "Select a grouped clip to Ungroup";
      }, "Ungroup"),
      mkIconBtn("🔈⊘", () => {
        const c = state.detachAudio();
        renderTracks(); renderProps(); refreshStatus();
        statusEl.textContent = c ? "Audio detached" : "Select a video clip to Detach Audio";
      }, "Detach Audio"),
      mkIconBtn("🔈+", () => {
        const ok = state.mergeAudioBack();
        renderTracks(); renderProps(); refreshStatus();
        statusEl.textContent = ok ? "Audio merged back" : "Select a clip with detached audio to Merge Audio";
      }, "Merge Audio"),
      mkIconBtn("⏩", async () => {
        const start = state.range.start ?? 0;
        const end = state.range.end ?? state.contentEnd();
        statusEl.textContent = "Pre-rendering…";
        try {
          const res = await api.prerenderRange(state.project, start, end);
          statusEl.textContent = (res as any)?.ok ? "Pre-render complete" : `Pre-render failed: ${(res as any)?.error || "unknown"}`;
        } catch (err: any) {
          statusEl.textContent = `Pre-render failed: ${err?.message || err}`;
        }
      }, "Pre-render"),
      mkIconBtn("🗑", () => {
        if (!state.selectedClipId) return;
        state.removeClip(state.selectedClipId);
        state.selectedClipId = null;
        renderTracks(); renderProps();
      }, "Clip Delete"),
      sep(),
      mkIconBtn("⇤", () => seekPlayhead(0), "Go to First Frame"),
      mkIconBtn("⇥", () => seekPlayhead(state.contentEnd()), "Go to End Frame"),
      el("div", { style: { flex: "1" } }),
      el("span", { text: "↔", title: "Horizontal Zoom", style: { color: C.muted, fontSize: "11px" } }),
      hZoomSlider(),
      el("span", { text: "↕", title: "Vertical Track Zoom", style: { color: C.muted, fontSize: "11px" } }),
      vZoomSlider(),
    ],
    "5px"
  );
  actionToolbar.style.cssText += `align-items:center;flex-wrap:wrap;flex-shrink:0;padding:6px 12px;background:${C.bg1};border-bottom:1px solid ${C.border};`;
  // NOTE: appended to timelinePanel below, not root — dom_build.js's actionRow lives
  // in the `lowerPane` directly above the timeline, not under the header (fixed per
  // user report: it was incorrectly sitting above Media Bin/Preview/Properties).

  const mainBody = el("div", { style: { flex: "1", minHeight: "0", display: "flex", flexDirection: "column", padding: "8px", gap: "0", boxSizing: "border-box" } });
  root.appendChild(mainBody);

  // ── upper pane: media bin | preview | properties — 26%/49%/25% ──────────────────────
  const UPPER_H_KEY = "aos_itda_upperH_v1";
  const upperPane = el("div", {
    style: { display: "grid", gridTemplateColumns: "27% 48% 25%", gap: "8px", minHeight: "250px", flexShrink: "0", marginBottom: "8px" },
  });
  mainBody.appendChild(upperPane);

  const mediaBin = el("div", { style: { minWidth: "0", overflow: "hidden", display: "flex", flexDirection: "column", background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "8px" } });
  upperPane.appendChild(mediaBin);

  // ── preview panel ─────────────────────────────────────────────────────────────────
  const previewPanel = el("div", {
    style: { display: "flex", flexDirection: "column", minWidth: "0", background: C.bg0, border: `1px solid ${C.border}`, borderRadius: "8px", overflow: "hidden" },
  });
  upperPane.appendChild(previewPanel);

  // Drag the border between the media bin and the preview to resize the media bin (same handle and the same shared
  // width as the other tools). Below 768 px the grid is left alone.
  {
    const KEY = "aos_left_w"; // the one width shared by every tool (see shared/leftResize.ts)
    const bar = el("div", { style: { width: "3px", height: "34px", borderRadius: "2px", background: C.border, pointerEvents: "none" } });
    const handle = el("div", { title: "Drag to resize the media bin ", style: { position: "absolute", top: "0", bottom: "0", width: "10px", marginLeft: "-5px", cursor: "col-resize", display: "flex", alignItems: "center", justifyContent: "center", zIndex: "5", touchAction: "none" } }, [bar]);
    upperPane.style.position = "relative";
    upperPane.appendChild(handle);
    handle.addEventListener("mouseenter", () => (bar.style.background = BRAND));
    handle.addEventListener("mouseleave", () => (bar.style.background = C.border));
    const place = () => { handle.style.left = `${mediaBin.offsetLeft + mediaBin.offsetWidth + 4}px`; handle.style.display = window.innerWidth >= 768 ? "flex" : "none"; };
    const setCols = (w: number | null) => { upperPane.style.gridTemplateColumns = w ? `minmax(0, min(${w}px, 55%)) minmax(0, 1fr) 25%` : "27% 48% 25%"; };
    const clamp = (w: number) => Math.max(300, Math.min(900, w));
    const saved = Number(localStorage.getItem(KEY)) || 0;
    if (saved && window.innerWidth >= 768) setCols(clamp(saved));
    new ResizeObserver(place).observe(upperPane);
    place();
    handle.addEventListener("pointerdown", (e: PointerEvent) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const x0 = e.clientX, w0 = mediaBin.offsetWidth;
      let w = w0;
      const move = (ev: PointerEvent) => { w = Math.round(clamp(w0 + ev.clientX - x0)); setCols(w); place(); try { localStorage.setItem(KEY, String(w)); } catch { /* ignore */ } };
      const up = (ev: PointerEvent) => {
        try { handle.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
        handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up); handle.removeEventListener("pointercancel", up);
        try { localStorage.setItem(KEY, String(w)); } catch { /* ignore */ }
      };
      handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", up); handle.addEventListener("pointercancel", up);
    });
  }

  let activeMode = "Single";
  const modeTabs: Record<string, HTMLButtonElement> = {};
  function mkModeTab(name: string, enabled: boolean) {
    const btn = el("button", {
      text: name,
      disabled: enabled ? undefined : "true",
      style: {
        background: name === activeMode ? BRAND : "transparent",
        color: name === activeMode ? "#fff" : enabled ? C.text : C.muted,
        border: `1px solid ${name === activeMode ? BRAND : C.border}`,
        borderRadius: "999px",
        padding: "3px 11px",
        fontSize: "10px",
        fontWeight: "700",
        cursor: enabled ? "pointer" : "default",
        opacity: enabled ? "1" : "0.45",
      },
      onclick: enabled ? () => { activeMode = name; refreshModeTabs(); } : undefined,
    }) as HTMLButtonElement;
    modeTabs[name] = btn;
    return btn;
  }
  function refreshModeTabs() {
    for (const k of Object.keys(modeTabs)) {
      const b = modeTabs[k];
      b.style.background = k === activeMode ? BRAND : "transparent";
      b.style.color = k === activeMode ? "#fff" : b.disabled ? C.muted : C.text;
      b.style.borderColor = k === activeMode ? BRAND : C.border;
    }
  }
  // Snapshot lives HERE (preview panel's own toolbar, next to fullscreen) per
  // dom_build.js's `snapshotTop` — NOT in the timeline action row.
  async function takeSnapshot() {
    const c = state.snapshotCandidate();
    if (!c) { statusEl.textContent = "No clip under the playhead to snapshot"; return; }
    statusEl.textContent = "Snapshotting…";
    try {
      const sourceFrame = Math.max(0, Math.round((c.source_in || 0) + (state.playhead - c.start)));
      const res = await api.snapshotFrame(state.project, c.media_path, c.kind === "image" ? "image" : "video", sourceFrame, c.fps);
      statusEl.textContent = res?.ok ? `Snapshot saved · F${sourceFrame}` : `Snapshot failed: ${(res as any)?.error || "unknown"}`;
    } catch (err: any) {
      statusEl.textContent = `Snapshot failed: ${err?.message || err}`;
    }
  }
  const previewToolbar = row(
    [
      mkModeTab("Single", true),
      mkModeTab("Compare", false),
      mkModeTab("Overlay", false),
      mkModeTab("Wipe", false),
      el("div", { style: { flex: "1" } }),
      mkIconBtn("▣", () => takeSnapshot(), "Snapshot"),
      mkIconBtn("⛶", () => { previewStage.requestFullscreen?.(); }, "Full Screen"),
    ],
    "6px"
  );
  previewToolbar.style.cssText += `height:36px;align-items:center;padding:0 10px;background:${C.bg1};border-bottom:1px solid ${C.border};box-sizing:border-box;flex-shrink:0;`;
  previewPanel.appendChild(previewToolbar);

  const previewStage = el("div", {
    style: { position: "relative", flex: "1", minHeight: "0", background: "#000", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  });
  previewPanel.appendChild(previewStage);

  const previewPlaceholder = el("div", {
    text: "Preview",
    style: { color: "#464c56", fontWeight: "850", fontSize: "24px", letterSpacing: "0.06em", pointerEvents: "none" },
  });
  previewStage.appendChild(previewPlaceholder);

  const previewVideo = el("video", {
    style: { position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "contain", background: "#000", display: "none" },
  }) as HTMLVideoElement;
  previewVideo.muted = true;
  previewVideo.playsInline = true;
  previewStage.appendChild(previewVideo);

  const previewImage = el("img", {
    style: { position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "contain", background: "#000", display: "none" },
    alt: "",
  }) as HTMLImageElement;
  previewStage.appendChild(previewImage);

  // ── transport — 7-icon row + Loop/Mute/Scrub pills + Vol slider + readout row ───────
  let loopOn = false, muteOn = true, scrubOn = true, vol = 100;
  const playheadInfo = el("span", { style: { color: C.text, fontSize: "11px", fontWeight: "700", fontVariantNumeric: "tabular-nums" } });
  const transport = el("div", {
    style: { flexShrink: "0", background: C.bg1, borderTop: `1px solid ${C.border}`, padding: "6px 10px 8px", display: "flex", flexDirection: "column", gap: "5px", userSelect: "none" },
  });

  const volSlider = el("input", { type: "range", min: "0", max: "100", value: "100", style: { width: "64px", accentColor: BRAND } }) as HTMLInputElement;
  const volLabel = el("span", { text: "100%", style: { color: C.muted, fontSize: "10px", width: "30px" } });
  volSlider.addEventListener("input", () => { vol = Number(volSlider.value); volLabel.textContent = `${vol}%`; previewVideo.volume = vol / 100; });

  const loopPill = togglePill("Loop", loopOn, (v) => { loopOn = v; });
  const mutePill = togglePill("Mute", muteOn, (v) => { muteOn = v; previewVideo.muted = v; });
  const scrubPill = togglePill("Scrub", scrubOn, (v) => { scrubOn = v; });

  // ── transport semantics — matches itda_app_ported.js's real handlers, not the
  // earlier (wrong) timeline-relative/second-based guesses:
  // ◀| / |▶ = SELECTED CLIP's own start/end (gotoSelectedStart/End), not the
  // timeline's — the timeline-level ⇤/⇥ jump lives in the action row instead.
  // ◀◀/▶▶ step ±5 frames (data-step="-5"/"5" in dom_build.js), not ±1s.
  // ▶ (main-play) toggles Play/Pause; the lone ▶ after it steps +1 frame.
  function selectedClipRange(): { start: number; end: number } | null {
    if (!state.selectedClipId) return null;
    const found = state.findClip(state.selectedClipId);
    if (!found) return null;
    return { start: found.clip.start, end: found.clip.start + found.clip.duration };
  }
  function gotoSelectedStart() {
    const r = selectedClipRange();
    seekPlayhead(r ? r.start : 0);
  }
  function gotoSelectedEnd() {
    const r = selectedClipRange();
    seekPlayhead(r ? r.end : state.contentEnd());
  }
  let playing = false;
  let playRAF = 0;
  let playStartFrame = 0;
  let playStartedAt = 0;
  const mainPlayBtn = mkIconBtn("▶", () => togglePlay(), "Play / Pause");
  function stopPlay() {
    playing = false;
    mainPlayBtn.textContent = "▶";
    if (playRAF) cancelAnimationFrame(playRAF);
    previewVideo.pause();
  }
  function loopPlayStep() {
    if (!playing) return;
    const elapsed = (performance.now() - playStartedAt) / 1000;
    let f = Math.round(playStartFrame + elapsed * state.fps);
    const end = state.contentEnd();
    if (f >= end) {
      if (loopOn) {
        playStartFrame = 0;
        playStartedAt = performance.now();
        f = 0;
      } else {
        seekPlayhead(end);
        stopPlay();
        return;
      }
    }
    seekPlayhead(f);
    playRAF = requestAnimationFrame(loopPlayStep);
  }
  function startPlay() {
    playing = true;
    playStartFrame = state.playhead;
    playStartedAt = performance.now();
    mainPlayBtn.textContent = "❚❚";
    previewVideo.play?.().catch(() => {});
    loopPlayStep();
  }
  function togglePlay() {
    if (playing) stopPlay();
    else startPlay();
  }
  const transportButtons = row(
    [
      mkIconBtn("◀|", () => gotoSelectedStart(), "Selected Clip Start"),
      mkIconBtn("◀◀", () => seekPlayhead(state.playhead - 5), "Step Back 5 Frames"),
      mkIconBtn("◀", () => seekPlayhead(state.playhead - 1), "Step Back 1 Frame"),
      mainPlayBtn,
      mkIconBtn("▶", () => seekPlayhead(state.playhead + 1), "Step Forward 1 Frame"),
      mkIconBtn("▶▶", () => seekPlayhead(state.playhead + 5), "Step Forward 5 Frames"),
      mkIconBtn("|▶", () => gotoSelectedEnd(), "Selected Clip End"),
      sep(),
      loopPill, mutePill, scrubPill,
      sep(),
      el("span", { text: "Vol", style: { color: C.muted, fontSize: "10px" } }),
      volSlider,
      volLabel,
    ],
    "4px"
  );
  transportButtons.style.justifyContent = "center";
  transportButtons.style.flexWrap = "wrap";
  const transportReadout = el("div", { style: { display: "flex", justifyContent: "center" } }, [playheadInfo]);
  transport.append(transportButtons, transportReadout);
  previewPanel.appendChild(transport);

  // ── properties panel ─────────────────────────────────────────────────────────────
  const propsPanel = el("div", {
    style: { minWidth: "0", overflowY: "auto", background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "8px" },
  });
  upperPane.appendChild(propsPanel);

  const galleryOv = createItdaGalleryOverlay(root, {
    getProject: () => state.project,
    onImported: async () => { await state.refreshMedia(); renderMediaBin(); },
    showStatus: (msg: string) => { statusEl.textContent = msg; },
  });

  // ── resize handle between upper pane and the timeline — matches dom_build.js's
  // "resizeHandle"/.resize-handle (5px bar, row-resize cursor) + itda_app_ported.js's
  // drag logic: a DELTA from the drag's own start Y/height, not an absolute
  // page-position formula — the node's own comment explains why that distinction
  // matters ("조절하려고 하면 그자리에서 조절되는게 아니고 다시 시작점으로 돌아가서
  // 조절됨" — an absolute formula snaps the pane back to a start-position-derived
  // height instead of continuing smoothly from wherever it already is). ──────────────
  const resizeHandle = el("div", {
    style: { height: "5px", flexShrink: "0", background: "#0b0c0e", borderTop: `1px solid ${C.border}`, borderBottom: `1px solid ${C.border}`, cursor: "row-resize" },
  });
  mainBody.appendChild(resizeHandle);

  // ── lower pane: timeline ─────────────────────────────────────────────────────────
  const timelinePanel = el("div", { style: { flex: "1", minHeight: "0", display: "flex", flexDirection: "column", background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "8px", overflow: "hidden" } });
  mainBody.appendChild(timelinePanel);
  timelinePanel.appendChild(actionToolbar);

  {
    let resizing = false;
    let dragStartY = 0;
    let dragStartUpperH = 0;
    const applyUpperH = (h: number) => {
      const clamped = Math.max(250, Math.min(mainBody.clientHeight - 210, h));
      upperPane.style.height = `${clamped}px`;
    };
    resizeHandle.addEventListener("mousedown", (e) => {
      resizing = true;
      dragStartY = e.clientY;
      dragStartUpperH = upperPane.offsetHeight;
    });
    window.addEventListener("mousemove", (e) => {
      if (!resizing) return;
      applyUpperH(dragStartUpperH + (e.clientY - dragStartY));
    });
    window.addEventListener("mouseup", () => {
      if (!resizing) return;
      resizing = false;
      try { localStorage.setItem(UPPER_H_KEY, String(parseInt(upperPane.style.height, 10) || "")); } catch {}
    });
    try {
      const saved = Number(localStorage.getItem(UPPER_H_KEY));
      if (saved) applyUpperH(saved);
      else upperPane.style.height = "56%";
    } catch { upperPane.style.height = "56%"; }
  }

  const timelineScroll = el("div", { class: "itda-timeline", style: { flex: "1", minHeight: "0", overflow: "auto", background: C.bg0, position: "relative", userSelect: "none" } });
  timelinePanel.appendChild(timelineScroll);

  const timelineInner = el("div", { style: { position: "relative" } });
  timelineScroll.appendChild(timelineInner);

  // marginLeft:34px matches the per-track T1/T2/T3 label gutter (renderTracks' trackEl)
  // — without it the "0s" tick sat over the label column instead of above the actual
  // frame-0 clip position, misaligning every tick with the tracks below it.
  const ruler = el("div", { style: { height: `${RULER_HEIGHT}px`, position: "relative", borderBottom: `1px solid ${C.border}`, background: C.bg1, marginLeft: "34px" } });
  timelineInner.appendChild(ruler);

  const tracksHost = el("div", { style: { position: "relative" } });
  timelineInner.appendChild(tracksHost);

  const playheadLine = el("div", {
    style: { position: "absolute", top: "0", bottom: "0", width: "1px", background: BRAND, zIndex: "5", pointerEvents: "none", boxShadow: `0 0 4px ${BRAND}` },
  });
  timelineInner.appendChild(playheadLine);

  // ── status bar — bottom strip matching image 3's "Project FPS · Snap · Total" bar ──
  const statusBar = el("div", {
    style: { flexShrink: "0", height: "24px", display: "flex", alignItems: "center", gap: "14px", padding: "0 12px", background: "#0d0e12", borderTop: `1px solid ${C.border}`, fontSize: "10px", color: C.muted, fontVariantNumeric: "tabular-nums" },
  });
  timelinePanel.appendChild(statusBar);

  function frameToPx(f: number) {
    return f * state.zoomPxPerFrame;
  }
  function pxToFrame(px: number) {
    return Math.max(0, Math.round(px / state.zoomPxPerFrame));
  }

  function fmtTime(frame: number) {
    const secs = frame / state.fps;
    const mm = String(Math.floor(secs / 60)).padStart(2, "0");
    const ss = (secs % 60).toFixed(3).padStart(6, "0");
    return `${mm}:${ss}`;
  }

  function refreshStatus() {
    if (document.activeElement !== projectNameInput) projectNameInput.value = state.project;
    statusDot.style.background = state.dirty ? "#ffb347" : "#33e08a";
    statusDot.style.boxShadow = state.dirty ? "0 0 6px #ffb347" : "0 0 6px #33e08a";
    if (statusEl.dataset.override !== "1") statusEl.textContent = state.dirty ? "unsaved changes" : "saved";
    playheadInfo.textContent = `Frame ${state.playhead}  ·  ${fmtTime(state.playhead)}  ·  FPS ${state.fps.toFixed(3)}  ·  Total ${state.totalFrames}f`;
    statusBar.textContent = "";
    statusBar.append(
      el("span", { text: `Project FPS: ${state.fps.toFixed(3)}` }),
      el("span", { text: "·" }),
      el("span", { text: `Snap: ${state.snap ? "ON" : "OFF"}`, style: { color: state.snap ? "#33e08a" : C.muted } }),
      el("span", { text: "·" }),
      // Total FRAMES (project length, same field the END marker/Project Settings
      // modal edit) — was reading contentEnd() (last clip's end) instead, so dragging
      // the END marker never visibly changed anything in the status bar.
      el("span", { text: `Total: ${state.totalFrames}f / ${fmtTime(state.totalFrames)}` }),
      el("span", { text: "·" }),
      el("span", { text: `Loaded ${state.project}` }),
      el("div", { style: { flex: "1" } }),
      el("span", { text: state.dirty ? "● unsaved" : "✓ saved", style: { color: state.dirty ? "#ffb347" : "#33e08a" } })
    );
  }
  function seekPlayhead(f: number) {
    state.playhead = Math.max(0, Math.min(state.totalFrames, f));
    playheadLine.style.left = `${frameToPx(state.playhead) + 34}px`;
    refreshStatus();
    updatePreview();
  }

  function seekElementToFrame(video: HTMLVideoElement, clip: ItdaClip, frame: number) {
    if (!video.src) return;
    const fps = clip.fps || state.fps;
    const local = Math.max(0, (frame - clip.start + (clip.source_in || 0)) / fps);
    if (!Number.isFinite(local)) return;
    const drift = Math.abs((video.currentTime || 0) - local);
    if (drift <= 0.08) return;
    const v = video as any;
    if (v._itdaSeeking) {
      v._itdaPendingFrame = frame;
      return;
    }
    v._itdaSeeking = true;
    let settled = false;
    let safety: number;
    const settle = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(safety);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onSeeked);
      v._itdaSeeking = false;
      const pending = v._itdaPendingFrame;
      v._itdaPendingFrame = null;
      if (pending != null && pending !== frame) seekElementToFrame(video, clip, pending);
    };
    const onSeeked = () => settle();
    safety = window.setTimeout(settle, 600);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("error", onSeeked);
    try {
      video.currentTime = local;
    } catch {
      settle();
    }
  }

  function updatePreview() {
    const clip = state.clipAtFrame(state.playhead);
    if (!clip || clip.kind === "audio" || clip.kind === "stitched") {
      previewVideo.style.display = "none";
      releaseMedia(previewVideo);
      previewVideo.dataset.src = "";
      previewImage.style.display = "none";
      previewImage.removeAttribute("src");
      previewPlaceholder.style.display = "block";
      return;
    }
    previewPlaceholder.style.display = "none";
    if (clip.kind === "image") {
      previewVideo.style.display = "none";
      releaseMedia(previewVideo);
      previewVideo.dataset.src = "";
      const src = api.mediaFileUrl(clip.media_path, state.project);
      if (previewImage.dataset.src !== src) {
        previewImage.src = src;
        previewImage.dataset.src = src;
      }
      previewImage.style.display = "block";
      return;
    }
    previewImage.style.display = "none";
    previewImage.removeAttribute("src");
    const src = api.mediaFileUrl(clip.media_path, state.project);
    if (previewVideo.dataset.src !== src) {
      previewVideo.pause();
      previewVideo.removeAttribute("src");
      previewVideo.load();
      previewVideo.src = src;
      previewVideo.dataset.src = src;
      previewVideo.muted = true; // always muted at source-load time; Mute pill only affects intent
    }
    previewVideo.style.display = "block";
    seekElementToFrame(previewVideo, clip, state.playhead);
  }

  function renderRuler() {
    clear(ruler);
    const width = frameToPx(state.totalFrames);
    ruler.style.width = `${width}px`;
    const stepFrames = Math.max(1, Math.round(state.fps)); // 1s ticks
    for (let f = 0; f <= state.totalFrames; f += stepFrames) {
      const major = (f / stepFrames) % 5 === 0;
      const tick = el("div", {
        style: { position: "absolute", left: `${frameToPx(f)}px`, top: major ? "14px" : "20px", bottom: "0", width: "1px", background: major ? C.borderH : C.border },
      });
      ruler.appendChild(tick);
      if (major) {
        ruler.appendChild(
          el("div", {
            text: `${Math.round(f / state.fps)}s`,
            style: { position: "absolute", left: `${frameToPx(f) + 3}px`, top: "1px", fontSize: "9px", fontWeight: "700", color: C.text },
          })
        );
        ruler.appendChild(
          el("div", {
            text: `${f}f`,
            style: { position: "absolute", left: `${frameToPx(f) + 3}px`, top: "13px", fontSize: "8px", color: C.muted },
          })
        );
      }
    }
    // Total Frames END marker — itda_app_ported.js's renderRuler() (~424-448):
    // a vertical line + "END" label at the current totalFrames position, draggable to
    // resize the project length directly from the ruler. Reads/writes the exact same
    // state.totalFrames the "⚙ Project Settings" modal's Total Frames field does, so
    // the two stay in sync automatically with no separate mechanism.
    const endMarker = el("div", {
      style: { position: "absolute", left: `${frameToPx(state.totalFrames)}px`, top: "0", bottom: "0", width: "2px", background: "#ffd25a", boxShadow: "0 0 0 1px rgba(0,0,0,0.35)", cursor: "ew-resize", zIndex: "4" },
      title: "Drag to resize Total Frames",
    }, [
      el("span", { text: "END", style: { position: "absolute", top: "4px", left: "6px", color: "#ffd25a", fontSize: "10px", fontWeight: "900", letterSpacing: "0.03em", whiteSpace: "nowrap" } }),
    ]);
    endMarker.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      totalFramesDragging = true;
    });
    ruler.appendChild(endMarker);
  }

  function renderTracks() {
    clear(tracksHost);
    const width = frameToPx(state.totalFrames);
    // tracksHost itself carries no marginLeft (only each trackEl does, for its own
    // T1/T2/T3 label gutter) — so tracksHost's own width must be width+34 to match
    // the ruler's rendered extent (ruler: marginLeft 34 + its own width). Otherwise
    // each auto-width trackEl fills to "just width" (its containing block minus its
    // own 34px margin), ending 34px short of where the ruler/timelineInner actually
    // end — exactly the "eye icon column pulled the track background out of sync
    // with the ruler by the same 34px" bug just reported.
    tracksHost.style.width = `${width + 34}px`;
    state.tracks.forEach((track, ti) => {
      const hidden = trackHidden.has(ti);
      const locked = trackLocked.has(ti);
      const trackEl = el("div", {
        style: {
          position: "relative",
          height: `${state.trackHeight}px`,
          borderBottom: `1px solid ${C.border}`,
          background: track.kind === "audio" ? "rgba(100,180,255,0.05)" : "rgba(255,255,255,0.015)",
          opacity: hidden ? "0.45" : "1",
          marginLeft: "34px",
        },
      });
      trackEl.dataset.trackIndex = String(ti);
      if (!locked) {
        trackEl.addEventListener("dragover", (e) => e.preventDefault());
        trackEl.addEventListener("drop", (e) => {
          e.preventDefault();
          const mediaPath = e.dataTransfer?.getData("text/itda-media");
          if (!mediaPath) return;
          const media = state.media.find((m) => m.path === mediaPath);
          if (!media) return;
          const rect = trackEl.getBoundingClientRect();
          const localX = (e as DragEvent).clientX - rect.left + timelineScroll.scrollLeft;
          const startFrame = state.snapFrame(pxToFrame(localX), "__new__");
          const clip = state.addClip(ti, media, startFrame);
          if (clip) renderTracks();
          refreshStatus();
        });
      }

      track.clips.forEach((clip) => trackEl.appendChild(renderClipEl(clip, locked)));

      // per-track 👁/🔒 icon pair, pinned to the left edge (absolutely positioned so
      // it doesn't scroll with the horizontally-scrolling clip content)
      const headBtn = (icon: string, active: boolean, title: string, onclick: () => void) =>
        el("button", {
          text: icon,
          title,
          onclick,
          style: {
            width: "15px", height: "15px", lineHeight: "13px", padding: "0", fontSize: "9px",
            background: active ? "#2a1f45" : "transparent", color: active ? BRAND : C.muted,
            border: "none", borderRadius: "3px", cursor: "pointer",
          },
        });
      const head = el("div", {
        style: {
          position: "absolute", left: "-34px", top: "0", width: "30px", height: `${state.trackHeight}px`,
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "3px",
          background: C.bg1, borderRight: `1px solid ${C.border}`, borderBottom: `1px solid ${C.border}`,
        },
      });
      head.append(
        el("span", { text: `T${ti + 1}`, style: { color: C.text, fontSize: "10px", fontWeight: "700", marginBottom: "2px" } }),
        headBtn("👁", !hidden, hidden ? "Hidden — click to show" : "Visible — click to hide", () => {
          if (trackHidden.has(ti)) trackHidden.delete(ti); else trackHidden.add(ti);
          renderTracks();
          persistViewPrefs();
        }),
        headBtn("🔒", locked, locked ? "Locked — click to unlock" : "Unlocked — click to lock", () => {
          if (trackLocked.has(ti)) trackLocked.delete(ti); else trackLocked.add(ti);
          renderTracks();
          persistViewPrefs();
        })
      );
      trackEl.appendChild(head);
      tracksHost.appendChild(trackEl);
    });
    tracksHost.style.height = `${state.tracks.length * state.trackHeight}px`;
    // NOTE: no marginLeft here — each trackEl already carries its own 34px marginLeft
    // (for its T1/T2/T3 label gutter, at left:-34px relative to itself); adding it
    // AGAIN at the tracksHost level double-applied the offset, pushing the whole
    // track area (and its labels) an extra 34px right and leaving a blank strip
    // between the timeline's scroll edge and the T1 label — exactly what was reported.
    timelineInner.style.width = `${width + 34}px`;
    playheadLine.style.left = `${frameToPx(state.playhead) + 34}px`;
  }

  function renderClipEl(clip: ItdaClip, trackLockedFlag: boolean) {
    const w = Math.max(4, frameToPx(clip.duration));
    const isSel = state.selectedClipIds.has(clip.id) || state.selectedClipId === clip.id;
    const isStitched = clip.kind === "stitched";
    const clipEl = el(
      "div",
      {
        style: {
          position: "absolute",
          left: `${frameToPx(clip.start)}px`,
          top: "3px",
          bottom: "3px",
          width: `${w}px`,
          background: isSel ? BRAND : isStitched ? "#7a4f1e" : clip.kind === "audio" ? "#245a3d" : "#2c3f63",
          border: `1px solid ${isSel ? "#fff" : isStitched ? "#c8842e" : C.border}`,
          borderRadius: "4px",
          overflow: "hidden",
          cursor: trackLockedFlag ? "not-allowed" : "grab",
          fontSize: "10px",
          color: "#fff",
          boxSizing: "border-box",
          userSelect: "none",
          boxShadow: isSel ? `0 0 0 1px ${BRAND}` : "none",
        },
      },
      []
    );
    clipEl.dataset.clipId = clip.id;

    // ── clip-title — ONE row (itda_app_ported.js renderLanes ~466-486), not two
    // stacked lines: a left group (thumb/icon + name) and a right group (sound
    // on/off + trim/length), each its own flex container, with justify-content:
    // space-between applied ONLY to the outer clip-title row — grouping left/right
    // separately (rather than 4 flat children space-between'd) is deliberate,
    // per the node's own prior bug: flattening them made the name drift away from
    // the thumbnail as horizontal zoom increased.
    const clipTitle = el("div", {
      style: { display: "flex", alignItems: "center", justifyContent: "space-between", height: "24px", padding: "0 5px", background: "rgba(0,0,0,0.28)", gap: "4px", overflow: "hidden" },
    });
    const titleLeft = el("div", { style: { display: "flex", alignItems: "center", gap: "4px", minWidth: "0", flex: "1" } });
    const media = state.media.find((m) => m.path === clip.media_path);
    const clipIconGlyph = isStitched ? "◆" : clip.kind === "audio" ? "♫" : clip.kind === "image" ? "▧" : "▣";
    if (!isStitched && media?.thumb_url) {
      titleLeft.appendChild(el("img", {
        src: api.resolveUrl(media.thumb_url),
        style: { width: "20px", height: "20px", minWidth: "20px", objectFit: "cover", borderRadius: "3px", border: "1px solid rgba(255,255,255,.25)", flexShrink: "0" },
        alt: "",
        onerror: (ev: Event) => { (ev.target as HTMLElement).style.display = "none"; },
      }));
    } else {
      titleLeft.appendChild(el("span", { text: clipIconGlyph, style: { flexShrink: "0", fontSize: "10px" } }));
    }
    const rawName = clip.label || clip.media_path.split(/[\\/]/).pop() || "";
    titleLeft.appendChild(el("span", {
      text: rawName.length > 24 ? rawName.slice(0, 24) + "…" : rawName,
      style: { fontWeight: "400", whiteSpace: "nowrap", textOverflow: "ellipsis", overflow: "hidden" },
    }));
    clipTitle.appendChild(titleLeft);

    if (!isStitched) {
      const titleRight = el("div", { style: { display: "flex", alignItems: "center", gap: "5px", flexShrink: "0" } });
      if (clip.kind === "audio" || clip.kind === "video") {
        const audioOn = !clip.muted;
        titleRight.appendChild(el("span", { text: audioOn ? "🔊" : "🔇", style: { fontSize: "9px", opacity: audioOn ? "1" : "0.6" } }));
      }
      titleRight.appendChild(el("span", {
        text: `${clip.source_in || 0}f to ${clip.source_out || clip.duration}f / ${fmtTime(clip.duration)}`,
        style: { fontSize: "8px", fontWeight: "400", color: "rgba(255,255,255,0.65)", whiteSpace: "nowrap" },
      }));
      clipTitle.appendChild(titleRight);
    }
    clipEl.appendChild(clipTitle);

    if (!isStitched && (clip.kind === "audio" || clip.kind === "video")) {
      const barsBox = el("div", {
        style: {
          position: "absolute",
          left: "0",
          right: "0",
          bottom: "0",
          height: "clamp(30px, 58%, 58px)",
          background: "rgba(0,0,0,.32)",
          borderRadius: "0 0 3px 3px",
          overflow: "hidden",
          pointerEvents: "none",
        },
      });
      const canvas = el("canvas", { style: { position: "absolute", left: "0", top: "0", display: "block" } }) as HTMLCanvasElement;
      barsBox.appendChild(canvas);
      clipEl.appendChild(barsBox);
      requestAnimationFrame(() => loadWaveform(clip, canvas, barsBox));
    }

    const leftHandle = el("div", { style: { position: "absolute", left: "0", top: "0", bottom: "0", width: "6px", cursor: "ew-resize" } });
    const rightHandle = el("div", { style: { position: "absolute", right: "0", top: "0", bottom: "0", width: "6px", cursor: "ew-resize" } });
    clipEl.appendChild(leftHandle);
    clipEl.appendChild(rightHandle);

    clipEl.addEventListener("mousedown", (e) => {
      e.stopPropagation();
      e.preventDefault(); // same text-selection guard as the ruler scrub handler
      const additive = e.ctrlKey || e.metaKey || e.shiftKey;
      if (additive) {
        if (state.selectedClipIds.has(clip.id)) state.selectedClipIds.delete(clip.id);
        else state.selectedClipIds.add(clip.id);
      } else if (!state.selectedClipIds.has(clip.id)) {
        state.selectedClipIds = new Set([clip.id]);
      }
      state.selectedClipId = clip.id;
      renderTracks();
      renderProps();
      if (trackLockedFlag) return;
      const target = e.target as HTMLElement;
      const mode: DragState["mode"] = target === leftHandle ? "trim-left" : target === rightHandle ? "trim-right" : "move";
      // renderTracks() above just replaced every clip <div> with a fresh one (same
      // pattern that broke the thumbnail slider) — re-find THIS clip's new element so
      // the drag can move it directly frame-by-frame without a full rebuild.
      dragEl = tracksHost.querySelector<HTMLElement>(`[data-clip-id="${CSS.escape(clip.id)}"]`);
      dragState = {
        clipId: clip.id,
        mode,
        startX: e.clientX,
        origStart: clip.start,
        origSourceIn: clip.source_in,
        origSourceOut: clip.source_out,
        origDuration: clip.duration,
        startScrollLeft: timelineScroll.scrollLeft,
        origTrackIndex: clip.track,
      };
    });

    return clipEl;
  }

  const waveformCache = new Map<string, number[]>();
  async function loadWaveform(clip: ItdaClip, canvas: HTMLCanvasElement, barsBox: HTMLElement) {
    const key = clip.media_path;
    let finalPeaks: number[] | undefined = waveformCache.get(key);
    if (!finalPeaks) {
      const res = await api.getWaveform(state.project, clip.media_path, 240).catch(() => null);
      finalPeaks = (res?.peaks as number[] | undefined) || [];
      waveformCache.set(key, finalPeaks);
    }
    if (!finalPeaks.length) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rect = barsBox.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width));
    const cssH = Math.max(1, Math.round(rect.height));
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const peaks = finalPeaks;
    const sourceTotal = Math.max(1, peaks.length);
    const srcIn = Math.max(0, Math.min(sourceTotal - 1, Math.round(clip.source_in || 0)));
    const length = Math.max(1, Math.min(Math.round(clip.duration || 1), sourceTotal - srcIn));

    ctx.fillStyle = clip.kind === "audio" ? "rgba(205,255,235,.92)" : "rgba(238,222,255,.92)";
    const mid = cssH / 2;

    let maxPeak = 0;
    {
      const a0 = Math.max(0, Math.floor((srcIn / sourceTotal) * peaks.length));
      const b0 = Math.min(peaks.length, Math.ceil(((srcIn + length) / sourceTotal) * peaks.length));
      for (let j = a0; j < b0; j++) {
        const v = Math.abs(Number(peaks[j]) || 0);
        if (v > maxPeak) maxPeak = v;
      }
    }
    const norm = maxPeak > 0.005 ? 1 / maxPeak : 1;

    const nBars = Math.max(1, Math.min(Math.round(cssW / 2), peaks.length));
    const barW = 1;
    for (let i = 0; i < nBars; i++) {
      const frameA = srcIn + (i / nBars) * length;
      const frameB = srcIn + ((i + 1) / nBars) * length;
      const a = Math.max(0, Math.min(peaks.length - 1, Math.floor((frameA / sourceTotal) * peaks.length)));
      const b = Math.max(a + 1, Math.min(peaks.length, Math.ceil((frameB / sourceTotal) * peaks.length)));
      let peak = 0;
      for (let j = a; j < b; j++) {
        const v = Math.abs(Number(peaks[j]) || 0);
        if (v > peak) peak = v;
      }
      peak = Math.min(1, peak * norm);
      const h = Math.max(2, peak * mid * 2);
      const x = Math.round((i / nBars) * cssW);
      ctx.fillRect(x, mid - h / 2, barW, h);
    }
  }

  window.addEventListener("mousemove", (e) => {
    if (!dragState) return;
    const found = state.findClip(dragState.clipId);
    if (!found) return;
    const { clip } = found;

    {
      const rect = timelineScroll.getBoundingClientRect();
      const edge = 36;
      const step = 22;
      if (e.clientX > rect.right - edge) timelineScroll.scrollLeft += step;
      else if (e.clientX < rect.left + edge) timelineScroll.scrollLeft = Math.max(0, timelineScroll.scrollLeft - step);
    }
    const scrollDelta = timelineScroll.scrollLeft - dragState.startScrollLeft;
    const rawDeltaFrames = Math.round((e.clientX - dragState.startX + scrollDelta) / state.zoomPxPerFrame);

    if (dragState.mode === "move") {
      const proposedStart = Math.max(0, dragState.origStart + rawDeltaFrames);
      clip.start = state.snapMoveStart(clip, proposedStart);
      state.clampToTotalFrames(clip);
      // Cross-track move — port of itda_app_ported.js's laneFromClientY: which track
      // the pointer is over right now, purely from its Y position over tracksHost.
      const hostRect = tracksHost.getBoundingClientRect();
      const relY = e.clientY - hostRect.top;
      const targetTrackIndex = Math.max(0, Math.min(state.tracks.length - 1, Math.floor(relY / state.trackHeight)));
      const before = state.findClip(clip.id)?.track;
      if (before && before.index !== targetTrackIndex && state.moveClipToTrack(clip.id, targetTrackIndex)) {
        // Track membership changed — the dragged element needs to be re-parented
        // under the new track's DOM node, which direct style mutation alone can't
        // do; a full renderTracks() only on an actual track-crossing (not every
        // pixel) is cheap enough and keeps the rest of the drag on the fast path.
        renderTracks();
        dragEl = tracksHost.querySelector<HTMLElement>(`[data-clip-id="${CSS.escape(clip.id)}"]`);
      }
    } else if (dragState.mode === "trim-left") {
      const proposedFrame = dragState.origStart + rawDeltaFrames;
      const snapped = state.snapEdge(clip, "left", proposedFrame);
      const maxIn = dragState.origStart + dragState.origDuration - 1;
      const newStart = Math.max(0, Math.min(snapped, maxIn));
      const shift = newStart - dragState.origStart;
      clip.start = newStart;
      clip.duration = Math.max(1, dragState.origDuration - shift);
      clip.source_in = dragState.origSourceIn + shift;
    } else if (dragState.mode === "trim-right") {
      const proposedEnd = dragState.origStart + dragState.origDuration + rawDeltaFrames;
      const snapped = state.snapEdge(clip, "right", proposedEnd);
      const newDuration = Math.max(1, snapped - clip.start);
      clip.duration = newDuration;
      clip.source_out = clip.source_in + newDuration;
      state.clampToTotalFrames(clip);
    }
    state.dirty = true;
    // Move the dragged element directly instead of calling renderTracks() on every
    // single mousemove tick — a full rebuild (new DOM nodes, re-attached listeners,
    // re-queued waveform loads) on every pixel of movement is what made dragging feel
    // broken/unresponsive (same root cause as the thumbnail-slider bug fixed earlier).
    // The full renderTracks() still runs once on mouseup to settle everything
    // (waveform repaint, track-height/lock state, etc.) consistently.
    if (dragEl) {
      dragEl.style.left = `${frameToPx(clip.start)}px`;
      dragEl.style.width = `${Math.max(4, frameToPx(clip.duration))}px`;
    }
    refreshStatus();
  });
  window.addEventListener("mouseup", () => {
    if (dragState) {
      dragState = null;
      dragEl = null;
      renderTracks();
      renderProps();
    }
  });

  timelineScroll.addEventListener("click", (e) => {
    if (e.target === timelineInner || e.target === ruler || e.target === tracksHost) {
      const rect = timelineInner.getBoundingClientRect();
      const x = e.clientX - rect.left - 34;
      seekPlayhead(pxToFrame(x));
      if (state.selectedClipIds.size || state.selectedClipId) {
        state.selectedClipIds = new Set();
        state.selectedClipId = null;
        renderTracks();
        renderProps();
      }
    }
  });

  let scrubbing = false;
  ruler.addEventListener("mousedown", (e) => {
    e.preventDefault(); // matches itda_style.css's user-select:none set — without this,
    // a scrub-drag starts a native browser text-selection instead (every panel's text
    // highlights blue), since mousedown+move over normal elements defaults to that.
    scrubbing = true;
    const rect = ruler.getBoundingClientRect();
    seekPlayhead(pxToFrame(e.clientX - rect.left));
  });
  window.addEventListener("mousemove", (e) => {
    if (!scrubbing) return;
    const rect = ruler.getBoundingClientRect();
    seekPlayhead(pxToFrame(e.clientX - rect.left));
  });
  window.addEventListener("mouseup", () => {
    scrubbing = false;
  });

  // Total Frames END marker drag — see renderRuler()'s endMarker for the element
  // itself. Clamp: lower bound is max(1, the actual last clip's end) so the project
  // can't be shrunk shorter than what it already contains; upper bound is 1 hour
  // (fps*3600), matching itda_app_ported.js's own clamp exactly.
  let totalFramesDragging = false;
  window.addEventListener("mousemove", (e) => {
    if (!totalFramesDragging) return;
    const rect = ruler.getBoundingClientRect();
    const proposed = pxToFrame(e.clientX - rect.left);
    const min = Math.max(1, state.contentEnd());
    const max = Math.round(state.fps * 3600);
    state.totalFrames = Math.max(min, Math.min(max, proposed));
    state.dirty = true;
    renderRuler();
    renderTracks();
    refreshStatus();
  });
  window.addEventListener("mouseup", () => {
    totalFramesDragging = false;
  });

  // ── Media Bin — 2-up thumbnail card grid ────────────────────────────────────────
  let mediaViewMode: "grid" | "list" = viewPrefs.mediaViewMode || "grid";
  let thumbSize = viewPrefs.thumbSize || 96;
  let mediaGridEl: HTMLElement | null = null;

  function mediaKindIcon(kind?: string) {
    return kind === "audio" ? "🎵" : kind === "image" ? "🖼" : "🎬";
  }

  function renderMediaBin() {
    clear(mediaBin);

    const binHeader = el("div", {
      style: { padding: "8px 10px 6px", borderBottom: `1px solid ${C.border}`, display: "flex", flexDirection: "column", gap: "6px", flexShrink: "0" },
    });
    binHeader.append(
      row([
        el("span", { text: "Media Bin", style: { fontWeight: "850", fontSize: "12px", color: C.text } }),
        el("div", { style: { flex: "1" } }),
        el("button", {
          text: mediaViewMode === "grid" ? "▦" : "▦",
          title: "Grid view",
          onclick: () => { mediaViewMode = "grid"; renderMediaBin(); persistViewPrefs(); },
          style: { background: mediaViewMode === "grid" ? BRAND : "transparent", color: mediaViewMode === "grid" ? "#fff" : C.muted, border: "none", borderRadius: "4px", padding: "2px 5px", fontSize: "11px", cursor: "pointer" },
        }),
        el("button", {
          text: "☰",
          title: "List view",
          onclick: () => { mediaViewMode = "list"; renderMediaBin(); persistViewPrefs(); },
          style: { background: mediaViewMode === "list" ? BRAND : "transparent", color: mediaViewMode === "list" ? "#fff" : C.muted, border: "none", borderRadius: "4px", padding: "2px 5px", fontSize: "11px", cursor: "pointer" },
        }),
      ], "2px"),
      row(
        [
          el("input", {
            type: "file",
            multiple: "true",
            accept: "video/*,audio/*,image/*",
            style: { display: "none" },
            onchange: async (e: Event) => {
              const files = Array.from((e.target as HTMLInputElement).files || []);
              if (!files.length) return;
              await api.uploadMedia(state.project, files);
              await state.refreshMedia();
              renderMediaBin();
            },
          }),
        ],
        "0"
      )
    );
    // wire the hidden file input to two grid buttons instead of a single raw <input>
    const fileInput = binHeader.querySelector("input[type=file]") as HTMLInputElement;
    const uploadGrid = el("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "5px" } }, [
      binBtn("+Video", () => fileInput.click()),
      binBtn("+Audio", () => fileInput.click()),
      binBtn("🎞 Video (Gallery)", () => {
        openVideoGalleryPicker(state.project, async () => {
          await state.refreshMedia();
          renderMediaBin();
          statusEl.textContent = "Video added from gallery";
        });
      }),
      binBtn("🎵 Audio (Gallery)", () => {
        openAudioGalleryPicker(async (inputFilename: string) => {
          try {
            await api.importMediaFromGallery(state.project, inputFilename, "", "input");
          } catch (e: any) {
            statusEl.textContent = `Audio import failed: ${e?.message || e}`;
            return;
          }
          await state.refreshMedia();
          renderMediaBin();
          statusEl.textContent = "Audio added from gallery";
        }, "/minimax_h3_one");
      }),
    ]);
    binHeader.appendChild(uploadGrid);
    binHeader.appendChild(row([
      el("span", { text: `${state.media.length} item${state.media.length === 1 ? "" : "s"}`, style: { color: C.muted, fontSize: "10px" } }),
      el("div", { style: { flex: "1" } }),
      el("button", {
        text: "Clear",
        title: "Clear media bin (does not delete files)",
        style: { background: "transparent", color: C.muted, border: `1px solid ${C.border}`, borderRadius: "4px", padding: "2px 8px", fontSize: "10px", cursor: "pointer" },
        onclick: () => { state.media = []; renderMediaBin(); },
      }),
    ], "6px"));
    mediaBin.appendChild(binHeader);

    const listArea = el("div", { style: { flex: "1", minHeight: "0", overflowY: "auto", padding: "8px" } });
    if (mediaViewMode === "grid") {
      // measured: target Media Bin cards are 3-up, narrow (83px in a ~300px-wide bin,
      // ~11px gutter) with a near-square dark thumbnail, not 2-up wide gradient tiles.
      // itda_style.css's real rule is a FIXED 3-column grid (`.media-list{grid-
      // template-columns:repeat(3,minmax(0,1fr))}`) — the size slider instead scales
      // each `.thumb`'s own explicit width/height (`--thumb` CSS var), not the column
      // count. The earlier auto-fill approach changed the number of columns as the
      // slider moved, which only visually updates at each column-count threshold —
      // reading exactly like "moves in hardcoded steps" even though the slider itself
      // was continuous underneath.
      // Column count itself switches at the same 116px threshold the node uses
      // (renderMedia(): `(state.mediaThumb||104) >= 116 ? '2' : '3'`) — below 116px
      // shows 3 columns, at/above it shows 2 (larger thumbs need more horizontal
      // room per card). The old fixed-3 grid only let the individual thumb grow
      // inside an unchanging 3-up layout, which is why it "only grew vertically."
      const grid = el("div", { style: { display: "grid", gridTemplateColumns: `repeat(${thumbSize >= 116 ? 2 : 3}, minmax(0,1fr))`, gap: "6px" } });
      mediaGridEl = grid;
      state.media.forEach((m) => grid.appendChild(renderMediaCard(m)));
      listArea.appendChild(grid);
    } else {
      mediaGridEl = null;
      const list = el("div", { style: { display: "flex", flexDirection: "column", gap: "4px" } });
      state.media.forEach((m) => {
        const item = el(
          "div",
          {
            draggable: "true",
            style: { background: C.bg0, border: `1px solid ${C.border}`, borderRadius: "5px", padding: "5px 8px", fontSize: "11px", color: C.text, cursor: "grab", display: "flex", alignItems: "center", gap: "6px" },
          },
          [
            el("span", { text: mediaKindIcon(m.kind) }),
            el("span", { text: m.name || m.path.split(/[\\/]/).pop(), style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: "1" } }),
          ]
        );
        item.addEventListener("dragstart", (e) => e.dataTransfer?.setData("text/itda-media", m.path));
        list.appendChild(item);
      });
      listArea.appendChild(list);
    }
    mediaBin.appendChild(listArea);

    const footer = el("div", {
      style: { flexShrink: "0", padding: "5px 10px", borderTop: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: "6px" },
    });
    // range matches the reference exactly (72..160) so the 116px column-count
    // threshold below sits at a sensible point along the real slider track.
    const sizeSlider = el("input", { type: "range", min: "72", max: "160", value: String(thumbSize), style: { flex: "1", accentColor: BRAND } }) as HTMLInputElement;
    // Update the grid's own column width directly on every 'input' tick instead of
    // calling renderMediaBin() — a full rebuild replaces this very <input> mid-drag,
    // which kills the browser's native slider-drag gesture (felt like "doesn't move
    // smoothly" / doesn't visibly resize, since the old slider node was destroyed
    // while still being dragged). No rebuild needed at all: the grid reflows on its
    // own from the CSS change.
    sizeSlider.addEventListener("input", () => {
      thumbSize = Number(sizeSlider.value);
      if (mediaGridEl) {
        // 116px threshold, same as the node's renderMedia(): 3 columns below it, 2
        // at/above — this is the piece that was missing; the grid was stuck at a
        // fixed 3 columns and only ever grew each thumbnail vertically inside it.
        mediaGridEl.style.gridTemplateColumns = `repeat(${thumbSize >= 116 ? 2 : 3}, minmax(0,1fr))`;
        for (const t of mediaGridEl.querySelectorAll<HTMLElement>("[data-thumb]")) {
          t.style.width = `${thumbSize}px`;
          t.style.height = `${thumbSize}px`;
        }
      }
      persistViewPrefs();
    });
    footer.append(el("span", { text: "Thumb", style: { color: C.muted, fontSize: "9px" } }), sizeSlider);
    mediaBin.appendChild(footer);
  }

  function renderMediaCard(m: { path: string; name?: string; kind?: string; fps?: number; duration?: number; thumb?: string; thumb_url?: string }) {
    const kind = m.kind || "video";
    const card = el("div", {
      draggable: "true",
      style: {
        position: "relative",
        background: C.bg0,
        border: `1px solid ${C.border}`,
        borderRadius: "9px",
        overflow: "hidden",
        cursor: "grab",
      },
    });
    card.addEventListener("dragstart", (e) => e.dataTransfer?.setData("text/itda-media", m.path));

    // measured: target thumbnail is near-square (card w=83 vs thumb h~130 of a 164 total
    // card height — i.e. the thumb dominates, info strip is a thin footer), flat near-black
    // fill (#000/#0e0f13), not a diagonal gradient tile.
    const thumb = el("div", {
      style: {
        position: "relative",
        width: `${thumbSize}px`,
        height: `${thumbSize}px`,
        maxWidth: "100%",
        background: "#000",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: "22px",
        color: "#4a5062",
        overflow: "hidden",
        margin: "0 auto",
      },
    });
    thumb.dataset.thumb = "1";
    // real <span> child, not raw div.textContent — a plain `text:` prop set directly
    // on `thumb` sat as a bare text node alongside the <img> once one was appended
    // (both centered by the same flex row, side-by-side), which is the "icon next to
    // the thumbnail" bug; `thumb.querySelector("span")` also could never find/remove
    // it since it wasn't wrapped in an element at all.
    const iconSpan = el("span", { text: mediaKindIcon(kind) });
    thumb.appendChild(iconSpan);
    // media.py's make_video_thumbnail() generates a real frame-0 thumbnail server-side
    // for video (and image) media and returns it as `thumb_url` (already a full
    // "/itda_studio_one/api/file?path=..." route, just missing the BASE origin
    // prefix — api.resolveUrl() adds it). Previously only kind==="image" ever got an
    // <img> at all, so video/audio cards (the overwhelming majority of real media)
    // never showed anything but the bare icon placeholder — thumb_url existed on the
    // API response and was simply never read.
    const thumbSrc = m.thumb_url ? api.resolveUrl(m.thumb_url) : kind === "image" ? api.mediaFileUrl(m.path, state.project) : null;
    if (thumbSrc) {
      // object-fit:contain, not cover — matches the real reference (itda_style.css
      // ".thumb img,.thumb video{object-fit:contain}") exactly; cover was silently
      // cropping/stretching every thumbnail to fill the square instead of showing the
      // whole frame letterboxed.
      const img = el("img", {
        src: thumbSrc,
        style: { position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "contain", display: "none" },
        alt: "",
        onerror: (ev: Event) => { (ev.target as HTMLElement).style.display = "none"; },
        onload: (ev: Event) => { (ev.target as HTMLElement).style.display = "block"; iconSpan.remove(); },
      }) as HTMLImageElement;
      thumb.appendChild(img);
    }
    card.appendChild(thumb);

    const delBadge = el("div", {
      text: "✕",
      title: "Remove from bin",
      style: {
        position: "absolute", top: "4px", left: "4px", width: "16px", height: "16px",
        borderRadius: "50%", background: "#c93a3a", color: "#fff", fontSize: "9px", fontWeight: "900",
        display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", boxShadow: "0 1px 3px rgba(0,0,0,0.5)",
      },
      onclick: (e: MouseEvent) => {
        e.stopPropagation();
        state.media = state.media.filter((x) => x.path !== m.path);
        renderMediaBin();
      },
    });
    card.appendChild(delBadge);

    const info = el("div", { style: { padding: "5px 6px" } });
    info.append(
      el("div", { text: m.name || m.path.split(/[\\/]/).pop() || "", style: { fontSize: "10px", fontWeight: "400", color: C.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }),
      el("div", { text: `${kind} · ${(m.fps || state.fps).toFixed(2)}fps · ${Math.round((m.duration || 0) * 10) / 10}s`, style: { fontSize: "9px", color: C.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } })
    );
    card.appendChild(info);
    return card;
  }

  function binBtn(text: string, onclick: () => void) {
    return el("button", {
      text,
      onclick,
      style: { background: C.bg0, color: C.text, border: `1px solid ${C.border}`, borderRadius: "5px", padding: "5px 6px", fontSize: "10px", cursor: "pointer" },
    });
  }

  // ── Properties panel ────────────────────────────────────────────────────────────
  function propRow(labelText: string, field: HTMLElement) {
    return [
      el("div", { text: labelText, style: { color: C.muted, fontSize: "10px", display: "flex", alignItems: "center" } }),
      field,
    ];
  }
  function propSection(title: string) {
    return el("div", {
      text: title,
      style: { gridColumn: "1 / -1", fontWeight: "900", color: BRAND, borderTop: `1px solid ${C.border}`, paddingTop: "10px", marginTop: "4px", fontSize: "10px", textTransform: "uppercase", letterSpacing: "0.06em" },
    });
  }
  function propInput(value: string | number, onCommit: (v: string) => void, type = "text") {
    const i = el("input", {
      type,
      value: String(value),
      style: { width: "100%", boxSizing: "border-box", background: "#0d0e12", color: C.text, border: `1px solid ${C.border}`, borderRadius: "5px", padding: "5px 7px", fontSize: "11px", fontFamily: "inherit", outline: "none" },
    }) as HTMLInputElement;
    i.addEventListener("change", () => onCommit(i.value));
    i.addEventListener("focus", () => { i.style.borderColor = BRAND; });
    i.addEventListener("blur", () => { i.style.borderColor = C.border; });
    return i;
  }
  function propSelectStatic(value: string) {
    return el("div", {
      text: value,
      style: { fontSize: "11px", color: C.text, background: "#0d0e12", border: `1px solid ${C.border}`, borderRadius: "5px", padding: "5px 7px" },
    });
  }
  // Small on/off switch for the Properties panel's Audio/Solo fields — same visual
  // language as togglePill (the toolbar's Snap/Peak Match pills) but compact enough
  // for a 1fr-wide grid cell.
  function propToggle(initial: boolean, onchange: (v: boolean) => void) {
    let on = initial;
    const b = el("button", {
      type: "button",
      text: on ? "ON" : "OFF",
      style: {
        width: "48px", padding: "4px 0", fontSize: "10px", fontWeight: "700", borderRadius: "5px", cursor: "pointer",
        background: on ? BRAND : "transparent", color: on ? "#fff" : C.muted, border: `1px solid ${on ? BRAND : C.border}`,
      },
    }) as HTMLButtonElement;
    b.addEventListener("click", () => {
      on = !on;
      b.textContent = on ? "ON" : "OFF";
      b.style.background = on ? BRAND : "transparent";
      b.style.color = on ? "#fff" : C.muted;
      b.style.borderColor = on ? BRAND : C.border;
      onchange(on);
    });
    return b;
  }
  // Gain % — slider + number field together, matching the reference's "Gain %"
  // row (a range input paired with its own numeric readout/entry field).
  function propGainField(value: number, onCommit: (v: number) => void) {
    const wrap = el("div", { style: { display: "flex", alignItems: "center", gap: "6px" } });
    const slider = el("input", { type: "range", min: "0", max: "200", step: "1", value: String(value), class: "itda-range", style: { flex: "1", accentColor: BRAND } }) as HTMLInputElement;
    const num = el("input", {
      type: "number", min: "0", max: "200", value: String(value),
      style: { width: "48px", boxSizing: "border-box", background: "#0d0e12", color: C.text, border: `1px solid ${C.border}`, borderRadius: "5px", padding: "4px 5px", fontSize: "11px" },
    }) as HTMLInputElement;
    slider.addEventListener("input", () => { num.value = slider.value; onCommit(Number(slider.value)); });
    num.addEventListener("change", () => { slider.value = num.value; onCommit(Number(num.value)); });
    wrap.append(slider, num);
    return wrap;
  }

  function renderProps() {
    clear(propsPanel);
    const found = state.selectedClipId ? state.findClip(state.selectedClipId) : null;
    propsPanel.appendChild(el("div", {
      text: "Clip Properties",
      style: { height: "36px", display: "flex", alignItems: "center", padding: "0 12px", borderBottom: `1px solid ${C.border}`, fontSize: "12px", fontWeight: "850", boxSizing: "border-box" },
    }));
    if (!found) {
      propsPanel.appendChild(el("div", { text: "No clip selected.", style: { padding: "16px 12px", color: C.muted, fontSize: "11px" } }));
      return;
    }
    const { clip } = found;
    const grid = el("div", {
      style: { display: "grid", gridTemplateColumns: "68px minmax(0,1fr)", gap: "7px", alignItems: "center", padding: "10px 12px" },
    });
    grid.append(
      propSection("Clip"),
      ...propRow("Name", propInput(clip.label || clip.media_path.split(/[\\/]/).pop() || "", (v) => { clip.label = v; state.dirty = true; renderTracks(); refreshStatus(); })),
      ...propRow("Type", propSelectStatic(clip.kind)),
      ...propRow("Track", propInput(clip.track + 1, (v) => {
        const idx = Math.max(1, Math.round(Number(v) || 1)) - 1;
        if (state.tracks[idx]) {
          const src = state.findClip(clip.id);
          if (src) {
            src.track.clips = src.track.clips.filter((c) => c.id !== clip.id);
            clip.track = idx;
            state.tracks[idx].clips.push(clip);
            state.dirty = true;
            renderTracks();
            refreshStatus();
          }
        } else {
          renderProps();
        }
      }, "number")),

      propSection("Timing"),
      ...propRow("Start", propInput(clip.start, (v) => { clip.start = Math.max(0, Math.round(Number(v) || 0)); state.clampToTotalFrames(clip); state.dirty = true; renderTracks(); refreshStatus(); }, "number")),
      ...propRow("Length", propInput(clip.duration, (v) => { clip.duration = Math.max(1, Math.round(Number(v) || 1)); clip.source_out = clip.source_in + clip.duration; state.clampToTotalFrames(clip); state.dirty = true; renderTracks(); refreshStatus(); }, "number")),
      ...propRow("Trim In", propInput(clip.source_in || 0, (v) => { clip.source_in = Math.max(0, Math.round(Number(v) || 0)); state.dirty = true; refreshStatus(); }, "number")),
      ...propRow("Trim Out", propInput(clip.source_out || clip.duration, (v) => { clip.source_out = Math.max(1, Math.round(Number(v) || 1)); state.dirty = true; refreshStatus(); }, "number"))
    );
    // "Audio" section — 4.webp reference: Audio (mute) toggle / Solo toggle / Gain %
    // slider+field. Was missing entirely; only meaningful for clips that carry sound.
    if (clip.kind === "video" || clip.kind === "audio") {
      grid.append(
        propSection("Audio"),
        ...propRow("Audio", propToggle(!clip.muted, (on) => { clip.muted = !on; state.dirty = true; refreshStatus(); })),
        ...propRow("Solo", propToggle(!!clip.solo, (on) => { clip.solo = on; state.dirty = true; refreshStatus(); })),
        ...propRow("Gain %", propGainField(clip.gain ?? 100, (v) => { clip.gain = Math.max(0, Math.min(200, Math.round(v))); state.dirty = true; refreshStatus(); }))
      );
    }
    propsPanel.appendChild(grid);

    // First/End Frame moved OUT of Properties — dom_build.js's reference puts those
    // as timeline-level jump buttons (⇤/⇥, "gotoTimelineStart"/"gotoTimelineEnd" in
    // the action row, already wired there), not per-clip Properties actions.
    const actions = el("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap", padding: "0 12px 14px" } }, [
      el("button", {
        text: "Delete Clip",
        onclick: () => { state.removeClip(clip.id); state.selectedClipId = null; renderTracks(); renderProps(); },
        style: { background: "#3a1414", color: "#ff8a8a", border: "1px solid #5a1e1e", borderRadius: "5px", padding: "4px 10px", fontSize: "11px", cursor: "pointer" },
      }),
    ]);
    propsPanel.appendChild(actions);
  }

  // Render — matches one_node_itda_studio.js's IDS.renderTop click handler EXACTLY: no
  // confirm step (the node fires the whole timeline render on a single click, mode read
  // straight from the header's renderMode <select>), a disabled button + overlapping
  // "렌더링 중입니다..." progress modal with a live elapsed-time readout while it runs,
  // then a "렌더링이 완료되었습니다..." completion modal with 🖼 Gallery / Close buttons
  // (Gallery opens the render gallery overlay, same as the node's renderOpenGallery).
  // An earlier version of this file inserted an extra Length/Mode "Confirm/Cancel" modal
  // before rendering — that step does not exist in the node source; removed.
  function openRenderModal() {
    doRender(renderModeSelect.value as "video_audio" | "video_only" | "audio_only");
  }

  async function doRender(mode: "video_audio" | "video_only" | "audio_only") {
    const renderBtn = renderTopBtn;
    const label0 = renderBtn.textContent || "⏺ Render";
    renderBtn.disabled = true;
    renderBtn.textContent = "⏺ Rendering…";

    const overlay = el("div", {
      style: {
        position: "fixed", inset: "0", background: "rgba(0,0,0,0.6)", zIndex: "50",
        display: "flex", alignItems: "center", justifyContent: "center",
      },
    });
    const timerEl = el("div", { text: "0.0s", style: { fontSize: "11px", color: C.muted } });
    const bodyEl = el("div", { style: { display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" } }, [
      el("div", { text: "렌더링 중입니다. 잠시만 기다려주세요.", style: { fontSize: "12px", color: C.text } }),
      timerEl,
    ]);
    const box = panel([label("Render"), bodyEl], { width: "320px" });
    overlay.appendChild(box);
    document.body.appendChild(overlay);

    const started = Date.now();
    const timer = window.setInterval(() => {
      timerEl.textContent = `${((Date.now() - started) / 1000).toFixed(1)}s`;
    }, 100);

    try {
      const res: any = await state.render(mode);
      window.clearInterval(timer);
      overlay.remove();
      if (!res?.ok) throw new Error(res?.error || "render failed");
      const filename = res.item?.filename || "";
      statusEl.textContent = "Rendered to Gallery: " + filename;
      const elapsed = ((Date.now() - started) / 1000).toFixed(1);
      const doneOverlay = el("div", {
        style: {
          position: "fixed", inset: "0", background: "rgba(0,0,0,0.6)", zIndex: "50",
          display: "flex", alignItems: "center", justifyContent: "center",
        },
        onclick: (e: MouseEvent) => { if (e.target === doneOverlay) doneOverlay.remove(); },
      });
      const doneBox = panel(
        [
          label("Render"),
          el("div", { text: "렌더링이 완료되었습니다. 갤러리에서 확인하세요.", style: { fontSize: "12px", color: C.text, marginBottom: "4px" } }),
          el("div", { text: `${filename} — ${elapsed}s`, style: { fontSize: "10px", color: C.muted, marginBottom: "10px" } }),
          row([
            pillBtn("🖼 Gallery", () => { doneOverlay.remove(); galleryOv.show(); }),
            ghostBtn("Close", () => doneOverlay.remove()),
          ]),
        ],
        { width: "340px" }
      );
      doneOverlay.appendChild(doneBox);
      document.body.appendChild(doneOverlay);
    } catch (err: any) {
      window.clearInterval(timer);
      overlay.remove();
      const msg = err?.message || String(err);
      statusEl.textContent = `Render failed: ${msg}`;
      const errOverlay = el("div", {
        style: {
          position: "fixed", inset: "0", background: "rgba(0,0,0,0.6)", zIndex: "50",
          display: "flex", alignItems: "center", justifyContent: "center",
        },
        onclick: (e: MouseEvent) => { if (e.target === errOverlay) errOverlay.remove(); },
      });
      const errBox = panel(
        [label("Render"), el("div", { text: `렌더링 실패: ${msg}`, style: { fontSize: "12px", color: "#ff8a8a" } })],
        { width: "340px" }
      );
      errOverlay.appendChild(errBox);
      document.body.appendChild(errOverlay);
    } finally {
      renderBtn.disabled = false;
      renderBtn.textContent = label0;
    }
  }

  // ── shared button styles ──────────────────────────────────────────────────────
  function pillBtn(text: string, onclick: () => void, title?: string) {
    return el("button", {
      text,
      onclick,
      ...(title ? { title } : {}),
      style: {
        background: "#fff",
        color: BRAND,
        border: "none",
        borderRadius: "999px",
        padding: "5px 13px",
        fontSize: "11px",
        fontWeight: "800",
        cursor: "pointer",
      },
    });
  }
  function ghostBtn(text: string, onclick: () => void, title?: string) {
    const b = el("button", {
      text,
      onclick,
      ...(title ? { title } : {}),
      style: {
        background: "rgba(255,255,255,0.08)",
        color: "#fff",
        border: "1px solid rgba(255,255,255,0.22)",
        borderRadius: "999px",
        padding: "4px 11px",
        fontSize: "11px",
        fontWeight: "600",
        cursor: "pointer",
      },
    }) as HTMLButtonElement;
    b.addEventListener("mouseenter", () => { b.style.background = "rgba(255,255,255,0.18)"; });
    b.addEventListener("mouseleave", () => { b.style.background = "rgba(255,255,255,0.08)"; });
    return b;
  }
  function inputStyle() {
    return { background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px 8px", fontSize: "12px", width: "100%", boxSizing: "border-box" as const };
  }
  function pillStyle() {
    return { background: BRAND, color: "#111", border: "none", borderRadius: "999px", padding: "6px 12px", fontSize: "12px", fontWeight: "700" as const, cursor: "pointer" as const, flexShrink: "0" as const };
  }
  function fieldRow(labelText: string, input: HTMLElement) {
    return el("div", { style: { display: "flex", flexDirection: "column", gap: "4px" } }, [
      el("span", { text: labelText, style: { color: C.muted, fontSize: "11px", fontWeight: "700" } }),
      input,
    ]);
  }
  // small centered modal, shared by Project Settings / Project… — matches the
  // App Settings overlay's chrome (createItdaSettingsOverlay in settings.ts) but
  // scoped to a single-card popup rather than a full-screen panel.
  function smallModal(title: string, body: HTMLElement[], onApply: (() => void | Promise<void>) | null, onShow?: () => void | Promise<void>) {
    const card = el("div", { style: { background: "#16171d", border: `1px solid ${C.border}`, borderRadius: "10px", padding: "16px", width: "320px", display: "flex", flexDirection: "column", gap: "10px" } });
    const closeBtn = el("button", { type: "button", text: "Close", style: { background: "transparent", color: C.muted, border: "none", cursor: "pointer", fontSize: "13px" } });
    const head = el("div", { style: { display: "flex", alignItems: "center" } }, [
      el("span", { text: title, style: { color: C.text, fontWeight: "700", fontSize: "13px", flex: "1" } }),
      closeBtn,
    ]);
    card.append(head, ...body);
    if (onApply) {
      const applyBtn = el("button", { type: "button", text: "Apply", style: { ...pillStyle(), width: "100%" }, onclick: async () => { await onApply(); ov.style.display = "none"; } });
      card.appendChild(applyBtn);
    }
    const ov = el("div", { style: { display: "none", position: "fixed", inset: "0", zIndex: "9999", background: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" } }, [card]);
    closeBtn.onclick = () => { ov.style.display = "none"; };
    root.appendChild(ov);
    return {
      el: ov,
      async show() { ov.style.display = "flex"; if (onShow) await onShow(); },
      hide() { ov.style.display = "none"; },
    };
  }
  function mkIconBtn(icon: string, onclick: () => void, title?: string) {
    const b = el("button", {
      text: icon,
      onclick,
      ...(title ? { title } : {}),
      style: {
        background: C.bg0,
        color: C.text,
        border: `1px solid ${C.border}`,
        borderRadius: "6px",
        minWidth: "28px",
        height: "26px",
        fontSize: "12px",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "0 4px",
        whiteSpace: "nowrap",
        flexShrink: "0",
      },
    }) as HTMLButtonElement;
    b.addEventListener("mouseenter", () => { b.style.borderColor = BRAND; });
    b.addEventListener("mouseleave", () => { b.style.borderColor = C.border; });
    return b;
  }
  function sep() {
    return el("div", { style: { width: "1px", alignSelf: "stretch", background: C.border, margin: "0 2px" } });
  }
  function togglePill(text: string, initial: boolean, onchange: (v: boolean) => void) {
    let on = initial;
    const b = el("button", {
      text,
      style: {
        background: on ? BRAND : "transparent",
        color: on ? "#fff" : C.muted,
        border: `1px solid ${on ? BRAND : C.border}`,
        borderRadius: "999px",
        padding: "3px 9px",
        fontSize: "10px",
        fontWeight: "700",
        cursor: "pointer",
      },
    }) as HTMLButtonElement;
    b.addEventListener("click", () => {
      on = !on;
      b.style.background = on ? BRAND : "transparent";
      b.style.color = on ? "#fff" : C.muted;
      b.style.borderColor = on ? BRAND : C.border;
      onchange(on);
    });
    return b;
  }
  function snapPill() {
    const b = togglePill(`Snap: ${state.snap ? "ON" : "OFF"}`, state.snap, (v) => {
      state.snap = v;
      b.textContent = `Snap: ${v ? "ON" : "OFF"}`;
      refreshStatus();
      persistViewPrefs();
    });
    return b;
  }
  // ↔ Horizontal Zoom — exact 3-point spec: max zoom (slider 100%) shows 5s, 50% shows
  // 15s, min zoom (slider 0%) shows 150s, in a ~1000px-wide viewport at 24fps. These
  // 3 points are NOT linearly related (5→15 is ×3, 15→150 is ×10), so a plain linear
  // slider can't hit all three — mapped as two exponential (geometric) segments
  // instead, each exact at its own endpoints and continuous through the 50% midpoint.
  // Inlined 1000 (assumed viewport px) rather than a module `const` — a `const` here
  // sat in the temporal dead zone relative to hZoomSlider()'s call site earlier in
  // the toolbar's construction (this function is hoisted, so hZoomSlider itself is
  // callable early; the const it referenced was not yet initialized at that point).
  function pxPerFrameForSeconds(sec: number) {
    return 1000 / (sec * state.fps);
  }
  function zoomFromPercent(pct: number): number {
    const pxMin = pxPerFrameForSeconds(150); // slider 0%
    const pxMid = pxPerFrameForSeconds(15); // slider 50%
    const pxMax = pxPerFrameForSeconds(5); // slider 100%
    if (pct <= 50) {
      const t = pct / 50;
      return pxMin * Math.pow(pxMid / pxMin, t);
    }
    const t = (pct - 50) / 50;
    return pxMid * Math.pow(pxMax / pxMid, t);
  }
  function percentFromZoom(z: number): number {
    const pxMin = pxPerFrameForSeconds(150);
    const pxMid = pxPerFrameForSeconds(15);
    const pxMax = pxPerFrameForSeconds(5);
    if (z <= pxMid) return 50 * (Math.log(Math.max(z, pxMin) / pxMin) / Math.log(pxMid / pxMin));
    return 50 + 50 * (Math.log(Math.min(z, pxMax) / pxMid) / Math.log(pxMax / pxMid));
  }
  function hZoomSlider() {
    const s = el("input", { type: "range", min: "0", max: "100", step: "0.5", value: String(percentFromZoom(state.zoomPxPerFrame)), style: { width: "70px", accentColor: BRAND } }) as HTMLInputElement;
    s.addEventListener("input", () => {
      state.zoomPxPerFrame = zoomFromPercent(Number(s.value));
      renderRuler();
      renderTracks();
      persistViewPrefs();
    });
    return s;
  }
  // ↕ Vertical Track Zoom — dom_build.js's real vZoom range (min 44/max 140), reverted
  // after an earlier unrequested recentering. Only the DEFAULT track height changed
  // (see core.ts trackHeight=100) — the slider's own range matches the node exactly.
  function vZoomSlider() {
    const s = el("input", { type: "range", min: "44", max: "140", step: "1", value: String(state.trackHeight), style: { width: "70px", accentColor: BRAND } }) as HTMLInputElement;
    s.addEventListener("input", () => {
      state.trackHeight = Number(s.value);
      renderTracks();
      persistViewPrefs();
    });
    return s;
  }
  function peakMatchPill() {
    return togglePill("Peak Match", state.peakSnap, (v) => {
      state.peakSnap = v;
      statusEl.textContent = `Peak Match ${v ? "ON" : "OFF"}`;
    });
  }

  // ── boot / project-switch — factored out so the ☰ Menu's "📁 Project…" list and
  // "+ New" flow can re-run the exact same sequence for a different project name,
  // not just at initial mount. ────────────────────────────────────────────────────
  async function bootProject(name: string) {
    state.project = name;
    await api.initProject(state.project);
    await state.loadProject(state.project);
    await state.refreshMedia();
    state.selectedClipId = null;
    state.selectedClipIds = new Set();
    projectNameInput.value = state.project;
    renderRuler();
    renderTracks();
    renderMediaBin();
    renderProps();
    refreshStatus();
    updatePreview();
    // remember this as the project to reopen next time, instead of always defaulting
    // back to the hardcoded "itda-project-1" regardless of what was last used.
    persistViewPrefs();
  }

  (async () => { await bootProject(state.project); })();
}
