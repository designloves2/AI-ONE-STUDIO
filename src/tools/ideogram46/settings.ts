// settings.ts — Ideogram 4.6 Settings overlay (node web/ideogram46/ui_app_settings_ideogram46.js).
import { autoRefreshModels } from "../../shared/modelRefresh";
import { saveAllButton } from "../../shared/configSync";
import { tabSettings } from "../../shared/settingsTabs";
import { BRAND, C, el, SUBFOLDER } from "./core";
import { panel, label, button, col } from "../../shared/ui";
import { rhSelect, rhActive } from "../../shared/rhModelSearch";
import { getModels, getConfig, saveConfig } from "./api";

// [state key, list, config key, label, official file name (preselected when present), RunningHub kind]
const FIELDS: [string, string, string, string, RegExp | null, any][] = [
  ["model", "diffusion_models", "selected_model", "Diffusion Model (ideogram_4.6_*)", /ideogram_4\.6_int8_convrot\.safetensors$/i, "UNET"],
  ["textEncoder", "text_encoders", "selected_text_encoder", "Text Encoder (qwen3vl_8b_*, CLIP type ideogram4)", /qwen3vl_8b_int8_convrot\.safetensors$/i, "TEXT"],
  ["vae", "vaes", "selected_vae", "VAE (flux2-vae.safetensors)", /flux2-vae\.safetensors$/i, "VAE"],
  ["magicLora", "loras", "selected_magic_lora", "Magic Prompt LoRA (text encoder only)", /ideogram_4\.6_magic_prompt_lora[^\\/]*\.safetensors$/i, "LORA"],
  ["turboLora", "loras", "selected_turbo_lora", "Turbo LoRA — EDIT", /ideogram_4_turbotime[^\\/]*\.safetensors$/i, "LORA"],
  ["turboLoraT2I", "loras", "selected_turbo_lora_t2i", "Turbo LoRA — T2I / LAYOUT (none published yet)", null, "LORA"],
];

export function createSettingsOverlay(state: any, ctx: any) {
  const ov = el("div", { style: { position: "absolute", inset: "0", zIndex: "10002", background: "rgba(11,11,11,0.97)", borderRadius: "inherit", display: "none", flexDirection: "column", padding: "12px", gap: "8px", boxSizing: "border-box", overflowY: "auto" } });
  const topRow = el("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexShrink: "0" } });
  topRow.appendChild(el("div", { text: "Settings — Ideogram 4.6 ONE STUDIO (TJ)", style: { color: "#ffffff", fontSize: "14px", fontWeight: "700", flex: "1" } }));
  const saveAllBtn = button("Save All", () => saveAll(), "primary");
  topRow.append(saveAllBtn, button("Close", () => (ov.style.display = "none"), "danger"));
  ov.appendChild(topRow);

  const wraps = FIELDS.map(() => el("div"));
  // the step count that goes with each Turbo LoRA: [LoRA state key, steps state key, config key, default]
  const STEPS: [string, string, string, number][] = [["turboLora", "turboSteps", "turbo_steps", 2], ["turboLoraT2I", "turboStepsT2I", "turbo_steps_t2i", 4]];
  const stepInputs: Record<string, HTMLInputElement> = Object.fromEntries(STEPS.map(([lora, key, , def]) => {
    const inp = el("input", { type: "number", min: "1", max: "100", step: "1", style: { width: "90px", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px", fontSize: "12px", fontFamily: "inherit" } }) as HTMLInputElement;
    inp.addEventListener("change", () => { state[key] = Math.max(1, Math.min(100, Math.round(+inp.value) || def)); inp.value = state[key]; ctx.persist(); ctx.onSteps?.(); });
    return [lora, inp];
  }));
  const paintSteps = () => { for (const [lora, key, , def] of STEPS) stepInputs[lora].value = String(state[key] || def); };
  let config: any = {};
  function rebuildModels(data: any) {
    ctx.availableLoras = data.loras || [];
    FIELDS.forEach(([key, listKey, cfgKey, title, official, kind], i) => {
      const list: string[] = data[listKey] || [];
      // (a RunningHub name is not in the local list: with RunningHub on, nothing is reset)
      if (!rhActive() && list.length && !list.includes(state[key])) {
        state[key] = [config[cfgKey], official && list.find((n) => official.test(n))].find((n) => n && list.includes(n)) || "";
      }
      const sel = rhSelect(kind, "ideogram46_" + key, ["none", ...list], state[key] || "none", (v) => { state[key] = v === "none" ? "" : v; ctx.persist(); ctx.onModels?.(); });
      wraps[i].replaceChildren(col([label(title), sel.el, ...(stepInputs[key] ? [label("Steps with this LoRA"), stepInputs[key]] : [])]));
    });
    ctx.persist();
    ctx.onModels?.();
  }
  rebuildModels({});

  const refreshBtn = button("↻ Refresh Models", async () => {
    refreshBtn.textContent = "Loading…";
    try { rebuildModels(await getModels()); ctx.onModelsRefreshed?.(); } finally { refreshBtn.textContent = "↻ Refresh Models"; }
  });
  autoRefreshModels(getModels, () => refreshBtn.click());
  ov.appendChild(panel([el("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } }, [...wraps, refreshBtn])]));

  const pathIn = el("input", { type: "text", placeholder: SUBFOLDER, style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "7px", fontSize: "12px", fontFamily: "inherit" } }) as HTMLInputElement;
  pathIn.value = state.saveSubfolder || "";
  pathIn.addEventListener("input", () => { state.saveSubfolder = pathIn.value.trim(); ctx.persist(); });
  const visChk = el("input", { type: "checkbox" }) as HTMLInputElement;
  visChk.checked = ctx.appConfig.output_mode_visible !== false;
  visChk.addEventListener("change", () => { ctx.appConfig.output_mode_visible = visChk.checked; ctx.renderToggle?.(); });
  const visLbl = el("label", { style: { display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", color: C.text } }, [visChk, el("span", { text: "Show Save / Preview toggle in main view" })]);
  ov.appendChild(panel([label("Save Folder (inside ComfyUI output/)"), pathIn, visLbl]));

  const sendAll = () => {
    ctx.persist();
    return saveConfig({
      save_subfolder: state.saveSubfolder || "",
      output_mode_visible: visChk.checked,
      ...Object.fromEntries(STEPS.map(([, key, cfgKey, def]) => [cfgKey, state[key] || def])),
      // with RunningHub on, the picks are RunningHub names: the server keeps the local ones
      ...(rhActive() ? {} : Object.fromEntries(FIELDS.map(([key, , cfgKey]) => [cfgKey, state[key] || ""]))),
    }, state);
  };

  const saveAll = saveAllButton(saveAllBtn, () => getConfig(state).then((cfg) => {
    config = cfg;
    if (cfg.save_subfolder && !state.saveSubfolder) { state.saveSubfolder = cfg.save_subfolder; pathIn.value = cfg.save_subfolder; }
    for (const [, key, cfgKey, def] of STEPS) if (!state[key]) state[key] = cfg[cfgKey] || def;
    paintSteps(); ctx.onSteps?.();
    visChk.checked = cfg.output_mode_visible !== false;
    ctx.appConfig.output_mode_visible = visChk.checked;
    ctx.renderToggle?.();
    return getModels().then((d) => { rebuildModels(d); ctx.onModelsRefreshed?.(); });
  }), sendAll);

  const tabs = tabSettings(ov, { brand: BRAND, bg: C.bg2, border: C.border, nodeKey: "ideogram46" });
  return {
    el: ov,
    show() { paintSteps(); ov.style.display = "flex"; },
    showTab(name: string) { paintSteps(); tabs.show(name); ov.style.display = "flex"; },
    hide() { ov.style.display = "none"; },
  };
}
