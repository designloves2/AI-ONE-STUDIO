// settings.ts — QWEN IMAGE 2.1 Settings 오버레이.
// 원본 근거: web/one_node_qwen21.js의 createSettingsOverlay. 2511과 달리 Lightning/Angle LoRA
// 섹션이 없고 대신 Cache(QwenImage21Cache)/Sage Attention 토글이 있다. Diffusion/Text Encoder/VAE
// 드롭다운은 파일명 필터링을 하지 않는다(원본 주석: "qwen3vl"/"qwen" 필터링은 실제 버그였다 —
// 이름을 바꾼 파일을 못 고르는 문제). Model Override / Language 셀렉터는 이 웹앱이 LiteGraph
// 노드가 아니라서 2511 포팅 때와 동일하게 옮기지 않는다(그 파일에 이미 그 전례가 있다).
import { autoRefreshModels } from "../../shared/modelRefresh";
import { saveAllButton } from "../../shared/configSync";
import { loraSelect } from "../../shared/loraList";
import { tabSettings } from "../../shared/settingsTabs";
import { mountTurboSettings } from "../../shared/turboLora";
import { BRAND as TAB_BRAND } from "../../identity";
import type { Q21State } from "./core";
import { C, el, SUBFOLDER, POSE_SAM3D_MODEL_DEFAULT, POSE_SYSTEM_PROMPT_DEFAULT } from "./core";
import { panel, label, button, row, col, searchableSelect, numberField } from "../../shared/ui";
import { rhSelect, rhActive, applyRhMemory } from "../../shared/rhModelSearch";
import { getModels, getConfig, saveConfig } from "./api";

export interface SettingsCtx {
  persist: () => void;
  availableLoras: string[];
  onModelsRefreshed?: () => void;
  onCacheOrSageChange?: () => void;
}

export function createSettingsOverlay(state: Q21State, ctx: SettingsCtx) {
  const ov = el("div", {
    style: {
      position: "absolute", inset: "0", zIndex: "10002",
      background: "rgba(11,11,11,0.97)", borderRadius: "inherit",
      display: "none", flexDirection: "column", padding: "12px", gap: "8px",
      boxSizing: "border-box", overflowY: "auto",
    },
  });

  // Every control below saves the moment it changes: the browser copy (persist) AND the server config, so a value
  // set here is never lost to a reload, a restart or another browser. Text boxes are batched for 400 ms.
  let pendingCfg: Record<string, any> = {};
  let cfgTimer: ReturnType<typeof setTimeout> | undefined;
  function changed(patch: Record<string, any>) {
    ctx.persist();
    Object.assign(pendingCfg, patch);
    if (cfgTimer) clearTimeout(cfgTimer);
    cfgTimer = setTimeout(() => { const p = pendingCfg; pendingCfg = {}; saveConfig(p, state, { all: true }).catch(() => {}); }, 400);
  }

  const topRow = el("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexShrink: "0" } });
  topRow.appendChild(el("div", { text: "⚙ Settings — QWEN IMAGE 2.1 ONE STUDIO (TJ)", style: { color: "#ffffff", fontSize: "14px", fontWeight: "700", flex: "1" } }));
  const saveAllBtn = button("💾 Save All", () => saveAll(), "primary");
  const closeBtn = button("Close", () => (ov.style.display = "none"), "danger");
  topRow.append(saveAllBtn, closeBtn);
  ov.appendChild(topRow);

  const modelWrap = el("div"), teWrap = el("div"), vaeWrap = el("div"), poseLoraWrap = el("div"), angleLoraWrap = el("div");
  let modelSel: ReturnType<typeof searchableSelect>, teSel: ReturnType<typeof searchableSelect>, vaeSel: ReturnType<typeof searchableSelect>, poseLoraSel: ReturnType<typeof searchableSelect>, angleLoraSel: ReturnType<typeof searchableSelect>;

  function rebuildModels(data: { diffusion_models?: string[]; gguf?: string[]; text_encoders?: string[]; vaes?: string[]; loras?: string[] }) {
    [modelWrap, teWrap, vaeWrap, poseLoraWrap, angleLoraWrap].forEach((w) => (w.innerHTML = ""));
    const diff = ["none", ...(data.diffusion_models || []), ...(data.gguf || [])];
    const te = ["none", ...(data.text_encoders || [])];
    const vaes = ["none", ...(data.vaes || [])];
    const loras = ["none", ...(data.loras || [])];
    // A saved name that is not (yet) in the loaded list stays selectable instead of silently showing "none".
    if (state.poseLoraModel && state.poseLoraModel !== "none" && !loras.includes(state.poseLoraModel)) loras.splice(1, 0, state.poseLoraModel);
    if (state.angleLoraModel && state.angleLoraModel !== "none" && !loras.includes(state.angleLoraModel)) loras.splice(1, 0, state.angleLoraModel);
    // (a RunningHub name is not in the local list: with RunningHub on, nothing is reset)
    if (!rhActive()) {
      if ((data.diffusion_models?.length || data.gguf?.length) && !diff.includes(state.model)) state.model = "none";
      if (data.text_encoders?.length && !te.includes(state.textEncoder)) state.textEncoder = "none";
      if (data.vaes?.length && !vaes.includes(state.vae)) state.vae = "none";
    }
    modelSel = rhSelect("UNET", "qwen21_model", diff, state.model, (v) => { state.model = v; changed(rhActive() ? {} : { selected_model: v }); });
    teSel = rhSelect("TEXT", "qwen21_textEncoder", te, state.textEncoder, (v) => { state.textEncoder = v; changed(rhActive() ? {} : { selected_text_encoder: v }); });
    vaeSel = rhSelect("VAE", "qwen21_vae", vaes, state.vae, (v) => { state.vae = v; changed(rhActive() ? {} : { selected_vae: v }); });
    poseLoraSel = loraSelect(loras, state.poseLoraModel || "none", (v) => { state.poseLoraModel = v; changed({ pose_lora_model: v }); });
    angleLoraSel = loraSelect(loras, state.angleLoraModel || "none", (v) => { state.angleLoraModel = v; changed({ angle_lora_model: v }); });
    modelWrap.appendChild(col([label("Diffusion Model (UNETLoader)"), modelSel.el]));
    teWrap.appendChild(col([label("Text Encoder (Qwen3-VL)"), teSel.el]));
    vaeWrap.appendChild(col([label("VAE"), vaeSel.el]));
    poseLoraWrap.appendChild(col([label("POSE — VNCCS PoseStudio LoRA"), poseLoraSel.el]));
    angleLoraWrap.appendChild(col([label("ANGLE — Camera Angle LoRA (Qwen Image 2.1)"), angleLoraSel.el]));
  }
  rebuildModels({});

  const refreshBtn = button("↻ Refresh Models", async () => {
    refreshBtn.textContent = "Loading…";
    try {
      const d = await getModels();
      rebuildModels(d);
      ctx.availableLoras = d.loras || [];
      ctx.onModelsRefreshed?.();
    } finally {
      refreshBtn.textContent = "↻ Refresh Models";
    }
  });
  // re-read the model folders automatically (window focus, reaching a picker) — no click needed
  autoRefreshModels(getModels, () => refreshBtn.click());
  const modelNote = el("div", { style: { fontSize: "10px", color: C.muted, marginTop: "-4px" } });
  modelNote.innerHTML = "Model → <code>models/diffusion_models/</code> · Text Encoder → <code>models/text_encoders/</code> · VAE → <code>models/vae/</code>";
  ov.appendChild(panel([el("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } }, [row([modelWrap, teWrap, vaeWrap]), modelNote, refreshBtn])]));

  // ── POSE — VNCCS PoseStudio LoRA + SAM3D model + editable/resettable system prompt ──
  const poseStrengthIn = numberField(state.poseLoraStrength ?? 1, (v) => { state.poseLoraStrength = v; changed({ pose_lora_strength: v }); }, 0.05);
  poseStrengthIn.style.width = "90px";
  const poseSamIn = el("input", { type: "text", placeholder: POSE_SAM3D_MODEL_DEFAULT, style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px", fontSize: "12px", fontFamily: "inherit" } }) as HTMLInputElement;
  poseSamIn.value = state.poseSamModel || "";
  poseSamIn.addEventListener("input", () => { state.poseSamModel = poseSamIn.value || POSE_SAM3D_MODEL_DEFAULT; changed({ pose_sam_model: state.poseSamModel }); });
  const poseSysTA = el("textarea", { style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "7px", fontSize: "12px", fontFamily: "inherit", minHeight: "55px" } }) as HTMLTextAreaElement;
  poseSysTA.value = state.poseSystemPrompt || POSE_SYSTEM_PROMPT_DEFAULT;
  poseSysTA.addEventListener("input", () => { state.poseSystemPrompt = poseSysTA.value; changed({ pose_system_prompt: state.poseSystemPrompt }); });
  const poseSysResetBtn = button("↺ Reset to default", () => {
    state.poseSystemPrompt = POSE_SYSTEM_PROMPT_DEFAULT;
    poseSysTA.value = POSE_SYSTEM_PROMPT_DEFAULT;
    changed({ pose_system_prompt: state.poseSystemPrompt });
  });
  ov.appendChild(panel([
    el("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } }, [
      label("POSE — Pose Copy Settings"),
      row([poseLoraWrap, col([label("Strength"), poseStrengthIn])]),
      col([label("SAM3D Body model file"), poseSamIn]),
      col([label("System Prompt (prepended to the PROMPT field, POSE mode only)"), poseSysTA, poseSysResetBtn]),
    ]),
  ]));

  // ── ANGLE mode — camera-angle LoRA ──
  const angleStrengthIn = numberField(state.angleLoraStrength ?? 1, (v) => { state.angleLoraStrength = v; changed({ angle_lora_strength: v }); }, 0.05);
  angleStrengthIn.style.width = "90px";
  ov.appendChild(panel([
    el("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } }, [
      label("ANGLE — Camera Angle Settings"),
      row([angleLoraWrap, col([label("Strength"), angleStrengthIn])]),
    ]),
  ]));

  // ── Cache / Sage Attention 토글 ────────────────────────────────────────────
  const cacheBtn = button(state.useCache !== false ? "Cache: ON" : "Cache: OFF", () => {
    state.useCache = state.useCache === false;
    changed({ use_cache: state.useCache !== false });
    cacheBtn.textContent = state.useCache !== false ? "Cache: ON" : "Cache: OFF";
    ctx.onCacheOrSageChange?.();
  });
  const sageBtn = button(state.useSageAttention ? "Sage Attention: ON" : "Sage Attention: OFF", () => {
    state.useSageAttention = !state.useSageAttention;
    changed({ use_sage_attention: !!state.useSageAttention });
    sageBtn.textContent = state.useSageAttention ? "Sage Attention: ON" : "Sage Attention: OFF";
    ctx.onCacheOrSageChange?.();
  });
  ov.appendChild(panel([row([cacheBtn]), row([sageBtn])]));

  const negTA = el("textarea", { placeholder: "Negative prompt…", style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "7px", fontSize: "12px", fontFamily: "inherit", resize: "vertical", outline: "none", minHeight: "60px" } }) as HTMLTextAreaElement;
  negTA.value = state.negativePrompt || "";
  negTA.addEventListener("input", () => { state.negativePrompt = negTA.value; changed({ negative_prompt: state.negativePrompt }); });
  ov.appendChild(panel([label("Negative Prompt"), negTA]));

  const pathIn = el("input", { type: "text", placeholder: SUBFOLDER, style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "7px", fontSize: "12px", fontFamily: "inherit" } }) as HTMLInputElement;
  pathIn.value = state.saveSubfolder || "";
  pathIn.addEventListener("input", () => { state.saveSubfolder = pathIn.value.trim(); changed({ save_subfolder: state.saveSubfolder }); });
  ov.appendChild(panel([label("Save Subfolder (optional)"), pathIn]));

  const suffixIn = el("input", { type: "text", placeholder: "e.g. high quality, sharp focus", style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "7px", fontSize: "12px", fontFamily: "inherit" } }) as HTMLInputElement;
  suffixIn.value = state.promptSuffix || "";
  suffixIn.addEventListener("input", () => { state.promptSuffix = suffixIn.value; changed({ prompt_suffix: state.promptSuffix }); });
  ov.appendChild(panel([label("Prompt Suffix (auto-appended for quality boost)"), suffixIn]));

  // Ref to Image / Edit 참조 이미지 자동 다운스케일 — 4K급 참조 이미지가 인코딩을 느리게
  // 만들고 VRAM을 많이 먹는다는 지적으로 추가. 0 = 끔(업로드한 그대로 전송).
  const refMpIn = el("input", { type: "number", step: "0.1", min: "0", placeholder: "0 = off", style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "7px", fontSize: "12px", fontFamily: "inherit" } }) as HTMLInputElement;
  refMpIn.value = state.refMaxMegapixels ? String(state.refMaxMegapixels) : "";
  const refMpHint = el("div", { style: { fontSize: "10px", color: C.muted, marginTop: "-4px" } });
  function updateRefMpHint() {
    const mp = parseFloat(refMpIn.value) || 0;
    refMpHint.textContent = mp > 0 ? `≈ ${Math.round(Math.sqrt(mp * 1e6))}×${Math.round(Math.sqrt(mp * 1e6))}px (1:1 기준, 비율 유지)` : "";
  }
  refMpIn.addEventListener("input", () => { state.refMaxMegapixels = parseFloat(refMpIn.value) || 0; updateRefMpHint(); changed({ ref_max_megapixels: state.refMaxMegapixels }); });
  updateRefMpHint();
  ov.appendChild(panel([label("Reference Image Max Megapixels (Ref to Image / Edit, 0 = off)"), refMpIn, refMpHint]));

  const sendAll = () => {
    ctx.persist();
    return saveConfig({
      save_subfolder: state.saveSubfolder || "",
      selected_model: state.model || "",
      selected_text_encoder: state.textEncoder || "",
      selected_vae: state.vae || "",
      negative_prompt: state.negativePrompt || "",
      prompt_suffix: state.promptSuffix || "",
      ref_max_megapixels: state.refMaxMegapixels || 0,
      pose_lora_model: state.poseLoraModel || "none",
      pose_lora_strength: state.poseLoraStrength ?? 1,
      angle_lora_model: state.angleLoraModel || "none",
      angle_lora_strength: state.angleLoraStrength ?? 1,
      pose_sam_model: state.poseSamModel || POSE_SAM3D_MODEL_DEFAULT,
      pose_system_prompt: state.poseSystemPrompt || POSE_SYSTEM_PROMPT_DEFAULT,
      use_cache: state.useCache !== false,
      use_sage_attention: !!state.useSageAttention,
    }, state);
  };

  // 초기 로드 — 서버(ComfyUI 백엔드)의 마지막 저장값이 기준. 여러 기기/브라우저에서 같은 값을
  // 보도록 로컬(localStorage) 값보다 서버 값을 우선 적용한다 (2511과 동일 패턴).
  const saveAll = saveAllButton(saveAllBtn, () => getConfig(state)
    .then((cfg) => {
      if (cfg.selected_model) state.model = cfg.selected_model;
      if (cfg.selected_text_encoder) state.textEncoder = cfg.selected_text_encoder;
      if (cfg.selected_vae) state.vae = cfg.selected_vae;
      // the server config holds the local choice: with RunningHub on, this screen's own RunningHub pick goes back on top
      applyRhMemory(state, { model: "qwen21_model", textEncoder: "qwen21_textEncoder", vae: "qwen21_vae" }, () => {
        ctx.persist();
        for (const [h, v] of [[modelSel, state.model], [teSel, state.textEncoder], [vaeSel, state.vae]] as const) if (h && v) { h.addOption(v); h.setValue(v); }
      });
      if (cfg.negative_prompt && !state.negativePrompt) { state.negativePrompt = cfg.negative_prompt; negTA.value = cfg.negative_prompt; }
      if (cfg.prompt_suffix && !state.promptSuffix) { state.promptSuffix = cfg.prompt_suffix; suffixIn.value = cfg.prompt_suffix; }
      if (cfg.save_subfolder && !state.saveSubfolder) { state.saveSubfolder = cfg.save_subfolder; pathIn.value = cfg.save_subfolder; }
      if (cfg.ref_max_megapixels && !state.refMaxMegapixels) { state.refMaxMegapixels = cfg.ref_max_megapixels; refMpIn.value = String(cfg.ref_max_megapixels); updateRefMpHint(); }
      if (cfg.pose_lora_model && (!state.poseLoraModel || state.poseLoraModel === "none")) state.poseLoraModel = cfg.pose_lora_model;
      if (cfg.pose_lora_strength !== undefined && state.poseLoraStrength === 1) { state.poseLoraStrength = cfg.pose_lora_strength; poseStrengthIn.value = String(cfg.pose_lora_strength); }
      if (cfg.angle_lora_model && (!state.angleLoraModel || state.angleLoraModel === "none")) state.angleLoraModel = cfg.angle_lora_model;
      if (cfg.angle_lora_strength !== undefined && state.angleLoraStrength === 1) { state.angleLoraStrength = cfg.angle_lora_strength; angleStrengthIn.value = String(cfg.angle_lora_strength); }
      if (cfg.pose_sam_model && (!state.poseSamModel || state.poseSamModel === POSE_SAM3D_MODEL_DEFAULT)) { state.poseSamModel = cfg.pose_sam_model; poseSamIn.value = cfg.pose_sam_model; }
      if (cfg.pose_system_prompt && state.poseSystemPrompt === POSE_SYSTEM_PROMPT_DEFAULT) { state.poseSystemPrompt = cfg.pose_system_prompt; poseSysTA.value = cfg.pose_system_prompt; }
      if (typeof cfg.use_cache === "boolean") { state.useCache = cfg.use_cache; cacheBtn.textContent = state.useCache !== false ? "Cache: ON" : "Cache: OFF"; }
      if (typeof cfg.use_sage_attention === "boolean") { state.useSageAttention = cfg.use_sage_attention; sageBtn.textContent = state.useSageAttention ? "Sage Attention: ON" : "Sage Attention: OFF"; }
      ctx.persist();
      return getModels().then((d) => {
        rebuildModels(d);
        ctx.availableLoras = d.loras || [];
        ctx.onModelsRefreshed?.();
      });
    }), sendAll);

  mountTurboSettings(ov, state as any, ctx as any);
  const tabs = tabSettings(ov, { brand: TAB_BRAND, bg: C.bg2, border: C.border, nodeKey: "qwen21" });
  return {
    el: ov,
    show() { ov.style.display = "flex"; },
    showTab(name: string) { tabs.show(name); ov.style.display = "flex"; },
    hide() { ov.style.display = "none"; },
  };
}
