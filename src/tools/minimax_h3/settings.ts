// settings.ts — MiniMax H3 Settings 오버레이 (원본: web/minimax/ui_app_settings_minimax.js)
// 탭: Models · Sampling · Preview · Output. 여기서 정한 값은 매 실행에 재사용되고,
// 실행마다 바뀌는 값(steps, accel 등)은 좌측 패널에 남아있다 — 원본과 동일한 구분.
import { configRead, type SaveButton } from "../../shared/configSync";
import { autoRefreshModels } from "../../shared/modelRefresh";
import { loraSelect } from "../../shared/loraList";
import type { MinimaxState } from "./core";
import { mountNativeLLMOptions } from "../../shared/nativeLlmOpts";
import { thinkingRow } from "../../shared/thinkingSetting";
import { basaltRow } from "../../shared/basaltSetting";
import { SUBFOLDER, LTX_UPSCALE_LLM_PROMPT, LTX_CONVERT_LLM_PROMPT } from "./core";
import { addRhSearch } from "../../shared/rhModelSearch";
import { button, checkboxRow, clear, col, el, label, numberField, panel, row, searchableSelect } from "../../shared/ui";
import { fetchOrModels, pushLlmConfig, fetchLlmKeyHint } from "../../shared/llmBackendPanel";
import { customLLMControls } from "../../shared/customLlmControls";
import { historySettingsRow } from "../../shared/promptHistory";
import { chosen, ggufModels, llmModels, nativeModels, noModelText, watchLLMModels } from "../../shared/llmModels";
import { getTranslateConfig, loadTranslateConfig, onTranslateConfig, setTranslateConfig, translateModels } from "../../shared/translateConfig";
import { useKoCheckbox } from "../../shared/koSetting";
import { mountLLMSettingsSection } from "../../shared/llmSettingsSection";
import { C, BRAND } from "../../identity";
import { buildDepFix } from "./depBanner";
import { COMFY_OFFLINE } from "../../shared/comfyOffline";
import { rhSettingsRow } from "../../shared/rhScreen";
import { isCloud } from "../../shared/cloudMode";
import {
  getConfig,
  getModels,
  getNodeAvailability,
  getPreviewTinyVaeOptions,
  getTempSize,
  clearTempFiles,
  listVideos,
  saveConfig,
  type ModelLists,
  type NodeAvailability,
} from "./api";

export interface SettingsCtx {
  /** FlashVSR seed box of the left panel, while it is shown */
  fvsrSeedInput?: HTMLInputElement;
  persist: () => void;
  showPopup: (msg: string, isError?: boolean) => void;
  refreshPlan?: () => void;
  refreshModes?: () => void;
  availability?: Record<string, boolean>;
  availabilityInfo?: NodeAvailability;
  availableModels?: ModelLists;
  _rerenderImages?: () => void;
  audioFiles?: string[];
  missingAssets?: Set<string>;
}

export interface SettingsHandle {
  el: HTMLElement;
  show(): void;
  hide(): void;
  /** Popup with the Brief / Vision pickers (Prompt Edit's Brief / Vision line opens it). */
  openLlmQuick(onChange?: () => void): void;
  /** Opens the overlay on the Image LLM section. */
  openImageLlmSettings(): void;
}

export function createSettingsOverlay(state: MinimaxState, ctx: SettingsCtx): SettingsHandle {
  const ov = el("div", {
    class: "absolute inset-0 z-[9998] flex-col p-3 gap-2 box-border",
    style: { display: "none", background: "rgba(11,11,11,0.97)" },
  });

  const topRow = el("div", { class: "relative flex items-center gap-2 shrink-0" });
  topRow.appendChild(el("div", { text: "⚙ Settings — MiniMax H3 ONE STUDIO (TJ)", class: "text-white text-sm font-bold flex-1" }));
  // Third-party pack status — 타이틀 바 정중앙에 절대 위치로 배치.
  const packStatusText = el("div", {
    class: "absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[11px] whitespace-nowrap",
    style: { color: C.muted },
  });
  topRow.appendChild(packStatusText);
  // Every other ONE STUDIO tool's Settings has a manual "↻ Refresh Models" button — this one
  // never did, even though its 3 model tabs (H3/UpScale/FaceRefine Model) all read from the
  // same modelData the node's own equivalent buttons refresh. Node peer added it to all 3
  // tabs; one shared button here re-fetches + re-renders everything at once (refreshModels()
  // already does both), same net effect without duplicating the button 3 times.
  const refreshModelsBtn = button("↻ Refresh Models", async () => {
    refreshModelsBtn.textContent = "Loading…";
    try { await refreshModels(); } finally { refreshModelsBtn.textContent = "↻ Refresh Models"; }
  });
  topRow.appendChild(refreshModelsBtn);
  const saveAllBtn = button("💾 Save All", () => { (saveAllBtn as SaveButton)._tjSaved = saveAll(); }, "primary");
  topRow.appendChild(saveAllBtn);
  topRow.appendChild(button("Close", () => (ov.style.display = "none"), "danger"));
  ov.appendChild(topRow);

  function refreshPackStatusText() {
    const missing = availability.missing_optional || [];
    const missCore = availability.missing_core || [];
    if (availability.offline) {
      packStatusText.textContent = `⚠ ${COMFY_OFFLINE}`;
      packStatusText.style.color = C.err;
    } else if (missCore.length) {
      packStatusText.textContent = `⛔ Required nodes missing (${missCore.length}) — see Third-party pack status`;
      packStatusText.style.color = C.err;
    } else if (missing.length) {
      packStatusText.textContent = `⚠ Not installed: ${missing.join(", ")}`;
      packStatusText.style.color = C.warn;
    } else {
      packStatusText.textContent = "✓ All optional acceleration / preview / upscale packs are installed.";
      packStatusText.style.color = C.ok;
    }
  }

  // "Third-party pack status" — mirrors the node pack's Settings panel. Lists
  // missing core / optional nodes and names the setup script to run. No in-app
  // installer (see depBanner.ts).
  function packStatusTab() {
    const wrap = el("div", { class: "flex flex-col gap-2" });
    if (availability.offline) {
      wrap.appendChild(panel([el("div", { text: `⚠ ${COMFY_OFFLINE}`, style: { fontSize: "11px", color: C.err } })]));
      return wrap;
    }
    const missing = availability.missing_optional || [];
    const missCore = availability.missing_core || [];
    const note = el("div", { style: { fontSize: "10px", lineHeight: "1.6", color: (missing.length || missCore.length) ? C.warn : C.ok } });
    note.innerHTML = (missing.length || missCore.length)
      ? (missCore.length ? `⛔ Required nodes missing — MiniMax H3 cannot render: <code>${missCore.join("</code>, <code>")}</code><br>` : "")
        + (missing.length ? `⚠ Not installed — the matching feature stays off: <code>${missing.join("</code>, <code>")}</code>` : "")
      : "✓ All optional acceleration / preview / upscale packs are installed.";
    const kids: (Node | null)[] = [note];
    const fix = buildDepFix(availability);
    if (fix) kids.push(fix);
    wrap.appendChild(panel(kids));
    return wrap;
  }

  // Tab bar — same tabs and order as the node's settings (ui_app_settings_minimax.js). One tab is shown at a time.
  const TABS = ["H3 Model", "UpScale Model", "FaceRefine Model", "LLM Setting", "Image LLM", "Translation LLM", "Preview", "Output"];
  let activeTab = "H3 Model";
  const tabBar = el("div", { style: { display: "flex", flexWrap: "wrap", gap: "6px", flexShrink: "0" } });
  const bodyWrap = el("div", { class: "aos-mmh3-settings-body flex-1 overflow-y-auto flex flex-col gap-2 pr-1 min-h-0" });
  ov.append(tabBar, bodyWrap);
  function renderTabs() {
    clear(tabBar);
    TABS.forEach((t) => {
      const active = t === activeTab;
      const b = el("button", { type: "button", text: t, style: {
        cursor: "pointer", fontFamily: "inherit", fontSize: "12px", padding: "6px 14px", borderRadius: "6px",
        fontWeight: active ? "700" : "400", background: active ? BRAND : C.bg2, color: "#fff",
        border: `1px solid ${active ? BRAND : C.border}`,
      } });
      b.addEventListener("click", () => { activeTab = t; renderTabs(); renderBody(); });
      tabBar.appendChild(b);
    });
  }

  function sectionHeading(text: string) {
    return el("div", { text, class: "text-xs font-bold tracking-wide uppercase", style: { color: BRAND, marginTop: "2px" } });
  }

  let modelData: ModelLists = { diffusion_models: [], text_encoders: [], vaes: [], loras: [], upscale_models: [] };
  let availability: NodeAvailability = { ok: false, available: {}, core_ok: false, missing_core: [], missing_optional: [] };

  // Video VAE 2, the decoder that turns the finished latent into frames. Encoding always uses Video VAE 1.
  const crispFiles = () => (modelData.vaes || []).filter((x) => /crispvae/i.test(x));
  const crispPack = () => !!availability.available?.MiniMaxH3CrispVAELoader;
  /** the picker's values in order + the text of the ones that are not a file name */
  function decoderOptions(): { values: string[]; labels: Record<string, string> } {
    const files = crispFiles(), cur = state.videoDecoder || "";
    const gone = cur && cur !== "official" && !files.includes(cur);
    return {
      values: ["", ...files, "official", ...(gone ? [cur] : [])],
      labels: {
        // the server's RunningHub mode lists RunningHub's models, so it cannot tell what is installed here
        "": isCloud() || (crispPack() && files.length) ? "Automatic — CrispVAE" : "Automatic — CrispVAE not installed, Video VAE 1 decodes",
        official: "Off — Video VAE 1 decodes",
        ...(gone ? { [cur]: `${cur} (not found)` } : {}),
      },
    };
  }
  function crispStatus() {
    const pack = crispPack(), file = crispFiles().length;
    const use = "CrispVAE decodes 2.3–2.5x faster with nearly the same picture. Clips too big for your VRAM and RunningHub use Video VAE 1.";
    if (isCloud() || (pack && file)) return use;
    return `${use} Not installed: ${[!pack && "the ComfyUI-H3-CrispVAE pack (run install_comfyui_dependencies.bat)", !file && "minimax_h3_crispvae_int8_convrot.safetensors in models/vae"].filter(Boolean).join(" and ")}.`;
  }

  // ══ H3 Model tab — base render's own unet/clip/vae only ═══════════════════
  function h3ModelTab() {
    const wrap = el("div", { class: "flex flex-col gap-2" });
    const diff = ["none", ...(modelData.diffusion_models || []).filter((x) => x !== "none")];
    // Text Encoder dropdown is GGUF-inclusive — text_encoders_all falls back to text_encoders
    // for backends that don't yet send the wider list (same fallback pattern the LTX section
    // below already uses).
    const te = ["none", ...(modelData.text_encoders_all || modelData.text_encoders || []).filter((x) => x !== "none")];
    const vae = ["none", ...(modelData.vaes || []).filter((x) => x !== "none")];
    const lor = ["none", ...(modelData.loras || []).filter((x) => x !== "none")];
    // Core-native PDD (ComfyUI v0.35.0+) loads the Acc file as a plain model-only LoRA, so it
    // comes from the normal loras list — not the pdd_acc folder the retired pack registered.
    const pdd = ["none", ...(modelData.loras || []).filter((x) => x !== "none")];

    const setFL = (v: string) => { state.unetFirstLast = v; ctx.persist(); ctx.refreshModes?.(); };
    const setRF = (v: string) => { state.unetReference = v; ctx.persist(); ctx.refreshModes?.(); };
    const setHR = (v: string) => { state.hiresLastModel = v; ctx.persist(); };
    // RunningHub mode (no ComfyUI): a 🔍 next to each picker
    const uFL = addRhSearch(searchableSelect(diff, state.unetFirstLast || "none", setFL), "UNET", setFL, "h3_unetFirstLast");
    const uRF = addRhSearch(searchableSelect(diff, state.unetReference || "none", setRF), "UNET", setRF, "h3_unetReference");
    const uHR = addRhSearch(searchableSelect(diff, state.hiresLastModel || "none", setHR), "UNET", setHR, "h3_hiresLastModel");
    wrap.appendChild(
      panel([
        label("Diffusion Models — the reference workflow keeps these separate on purpose"),
        row([col([label("UNET · First/Last (FL2VA)"), uFL.el]), col([label("UNET · Reference (REF2VA)"), uRF.el])]),
        col([label("UNET · Split Sigma last step (used when Turbo → Split Sigma → Last step model is Fixed)"), uHR.el]),
        el("div", { html: "Text-only and First/Last modes use the FL2VA model; Reference mode uses the REF2VA one. → <code>models/diffusion_models/</code>", style: { fontSize: "10px", color: C.muted } }),
      ])
    );

    const setCL = (v: string) => { state.clipName = v; ctx.persist(); };
    const setVV = (v: string) => { state.vaeVideo = v; ctx.persist(); };
    const setVA = (v: string) => { state.vaeAudio = v; ctx.persist(); };
    const cl = addRhSearch(searchableSelect(te, state.clipName || "none", setCL), "TEXT", setCL, "h3_clipName");
    const vv = addRhSearch(searchableSelect(vae.filter((x) => !/crispvae/i.test(x) || x === state.vaeVideo), state.vaeVideo || "none", setVV), "VAE", setVV, "h3_vaeVideo");
    const dec = decoderOptions();
    const vd = searchableSelect(dec.values, state.videoDecoder || "", (v) => { state.videoDecoder = v; ctx.persist(); }, undefined, dec.labels);
    const va = addRhSearch(searchableSelect(vae, state.vaeAudio || "none", setVA), "VAE", setVA, "h3_vaeAudio");
    wrap.appendChild(
      panel([
        label("Text Encoder & VAEs"),
        col([label("Text Encoder (CLIPLoader type=minimax — .gguf listed too, unverified for H3's own truncated Qwen3-VL)"), cl.el]),
        row([col([label("Video VAE 1 · Official — encode, and decode without CrispVAE"), vv.el]), col([label("Video VAE 2 · CrispVAE — fast decode"), vd.el])]),
        el("div", { text: crispStatus(), style: { fontSize: "10px", color: C.muted } }),
        col([label("Audio VAE"), va.el]),
        el("div", { html: "→ <code>models/text_encoders/</code> · <code>models/vae/</code>", style: { fontSize: "10px", color: C.muted } }),
      ])
    );

    // Image Generator (Text to Image / Reference to Image) — the official MiniMax H3 Image nodes; only an empty CLIP falls back to the video one
    const diffImg = diff;
    const teAllImg = ["none", ...(modelData.text_encoders_all || modelData.text_encoders || []).filter((x) => x !== "none")];
    const iT = searchableSelect(diffImg, state.imgUnetT2i || "none", (v) => { state.imgUnetT2i = v; ctx.persist(); ctx.refreshModes?.(); });
    const iR = searchableSelect(diffImg, state.imgUnetRef2i || "none", (v) => { state.imgUnetRef2i = v; ctx.persist(); ctx.refreshModes?.(); });
    const iC = searchableSelect(teAllImg, state.imgClip || "none", (v) => { state.imgClip = v; ctx.persist(); ctx.refreshModes?.(); });
    const iV = searchableSelect(vae, state.imgVae || "none", (v) => { state.imgVae = v; ctx.persist(); ctx.refreshModes?.(); });
    wrap.appendChild(
      panel([
        label("Image Generator models — Text to Image / Reference to Image only"),
        row([col([label("MODEL · Text to Image"), iT.el]), col([label("MODEL · Reference to Image"), iR.el])]),
        row([col([label("CLIP (type=minimax)"), iC.el]), col([label("VAE"), iV.el])]),
        el("div", { html: "Used only by the Image Generator's Text to Image and Reference to Image (the official MiniMax H3 Image nodes). MODEL and VAE must be picked here; CLIP left at <b>none</b> uses the video CLIP above. Character Sheet always uses the video models.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
      ])
    );

    const tl = loraSelect(lor, state.turboLora || "none", (v) => { state.turboLora = v; ctx.persist(); ctx.refreshPlan?.(); });
    const pf = searchableSelect(pdd, state.pddFile || "none", (v) => { state.pddFile = v; ctx.persist(); ctx.refreshPlan?.(); });
    const pfRef = searchableSelect(pdd, state.pddFileReference || "none", (v) => { state.pddFileReference = v; ctx.persist(); ctx.refreshPlan?.(); });
    wrap.appendChild(
      panel([
        label("Model Files"),
        col([label("Turbo LoRA (larryvrh) file"), tl.el]),
        row([col([label("Turbo LoRA (First-Last / Text)"), pf.el]), col([label("Turbo LoRA (Reference)"), pfRef.el])]),
        el("div", { html: "Core-native since ComfyUI v0.35.0 — pick the ComfyUI-converted file (<code>…_pruned_comfy.safetensors</code>) from <code>models/loras/</code>; the raw alibaba-pai one applies 0 patches. Pairing a file with the wrong UNET is a silent quality failure — keep FL2VA/Ref2VA matched to the generation mode.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
        el("div", {
          text: "Turbo mode, Attention backend/forward, Block Cache, Spectrum, and Model Patches (Fused Modulation/Torch/fp16) moved to the left panel's Pipeline accordion — they're per-run settings now, not fixed config.",
          style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" },
        }),
      ])
    );

    return wrap;
  }

  // ══ UpScale Model tab — plain Upscale model + LTX 2.5 Upscale's own model set ══
  function upscaleModelTab() {
    const wrap = el("div", { class: "flex flex-col gap-2" });
    const diff = ["none", ...(modelData.diffusion_models || []).filter((x) => x !== "none")];
    const vae = ["none", ...(modelData.vaes || []).filter((x) => x !== "none")];
    const ups = ["none", ...(modelData.upscale_models || []).filter((x) => x !== "none")];

    const um = searchableSelect(ups, state.upscaleModel || "none", (v) => { state.upscaleModel = v; ctx.persist(); });
    wrap.appendChild(
      panel([
        label("Upscale"),
        col([label("Upscale Model (used when Upscale = Upscale Model)"), um.el]),
      ])
    );

    // ── Video super-resolution — RelayVSR (ComfyUI core) and ReCaVSR (ComfyUI-ReCaVSR): the model files for the H3 Upscale
    //    section and Postprocess → C. Upscale. Their options live in those panels.
    const keepPicked = (list: string[], cur: string) => (cur && !list.includes(cur)) ? [...list, cur] : list;
    const rlUnetList = keepPicked(["none", ...(modelData.diffusion_models || []).filter((x) => /relayvsr/i.test(x))], state.relayvsrUnet);
    const rlVaeList = keepPicked(["none", ...(modelData.vaes || []).filter((x) => /relayvsr/i.test(x))], state.relayvsrVae);
    const rcList = keepPicked(["none", ...(modelData.recavsr_models || []).filter((x) => /transformer/i.test(x))], state.recavsrTransformer);
    const rlU = searchableSelect(rlUnetList, state.relayvsrUnet || "none", (v) => { state.relayvsrUnet = v === "none" ? "" : v; ctx.persist(); });
    const rlV = searchableSelect(rlVaeList, state.relayvsrVae || "none", (v) => { state.relayvsrVae = v === "none" ? "" : v; ctx.persist(); });
    const rcT = searchableSelect(rcList, state.recavsrTransformer || "none", (v) => { state.recavsrTransformer = v === "none" ? "" : v; ctx.persist(); });
    const rcV = searchableSelect(vae, state.recavsrVae || "none", (v) => { state.recavsrVae = v === "none" ? "" : v; ctx.persist(); });
    const dim = { fontSize: "10px", color: C.muted, lineHeight: "1.6" };
    wrap.appendChild(
      panel([
        label("Video upscalers — RelayVSR"),
        row([col([label("RelayVSR UNET"), rlU.el]), col([label("RelayVSR VAE"), rlV.el])]),
        el("div", { text: "Used when Upscale (or Postprocess → C. Upscale) is RelayVSR. Pick the matching pair: x2 UNET with x2 VAE. On a 16GB VRAM card only the x2 model is practical — the x4 model is hard to run there.", style: dim }),
        el("div", { html: "Download — <a href=\"https://huggingface.co/Comfy-Org/RelayVSR\" target=\"_blank\" rel=\"noopener\" style=\"color:" + BRAND + "\">Comfy-Org/RelayVSR</a>: "
          + "<code>diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors</code> → <code>models/diffusion_models/</code> (a sub-folder such as <code>Upscale</code> is fine) · "
          + "<code>vae/relayvsr_flash_vae_x2_fp32.safetensors</code> → <code>models/vae/</code>. "
          + "The x4 pair (<code>relayvsr_x4_int8_convrot.safetensors</code> + <code>relayvsr_flash_vae_x4_fp32.safetensors</code>) goes in the same folders. "
          + "The RelayVSR nodes are ComfyUI core — no extra pack.", style: dim }),
      ])
    );
    wrap.appendChild(
      panel([
        label("Video upscalers — ReCaVSR"),
        row([col([label("ReCaVSR transformer"), rcT.el]), col([label("Wan 2.2 VAE (only for Decoder = vae)"), rcV.el])]),
        el("div", { text: "Used when Upscale (or Postprocess → C. Upscale) is ReCaVSR. Its options — scale, color fix, decoder, kernels, KV offload, encoder, seed — are in that panel.", style: dim }),
        el("div", { html: "Download — put everything in <code>models/recavsr/</code> (or the <code>recavsr:</code> line of <code>extra_model_paths.yaml</code>): "
          + "the transformer, either <code>transformer_int8_convrot.safetensors</code> (6.27 GB, from <a href=\"https://huggingface.co/PedroMarinhoDev/ReCaVSR-ComfyUI\" target=\"_blank\" rel=\"noopener\" style=\"color:" + BRAND + "\">PedroMarinhoDev/ReCaVSR-ComfyUI</a>, in its <code>recavsr/</code> folder) "
          + "or the bf16 <code>transformer.safetensors</code> (10.6 GB, from <a href=\"https://huggingface.co/kopper/ReCaVSR\" target=\"_blank\" rel=\"noopener\" style=\"color:" + BRAND + "\">kopper/ReCaVSR</a>); "
          + "plus <code>prompt.safetensors</code> and <code>flashdecoder.safetensors</code> from kopper/ReCaVSR. "
          + "The <code>vae</code> decoder uses ComfyUI's own <code>wan2.2_vae.safetensors</code> in <code>models/vae/</code> "
          + "(<a href=\"https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged\" target=\"_blank\" rel=\"noopener\" style=\"color:" + BRAND + "\">Comfy-Org/Wan_2.2_ComfyUI_Repackaged</a>). "
          + "Needs the <code>ComfyUI-ReCaVSR</code> pack (<code>install_requirements</code> installs it).", style: dim }),
      ])
    );

    // ── TaoMate-RefVSR — its own H3 Ref2VA model (the small LoRA is made for one checkpoint), LoRA and latent upsampler
    const tmU = searchableSelect(diff, state.taoUnet || "none", (v) => { state.taoUnet = v === "none" ? "" : v; ctx.persist(); });
    const tmL = searchableSelect(keepPicked(["none", ...(modelData.loras || []).filter((x) => /refvsr/i.test(x))], state.taoLora), state.taoLora || "none",
      (v) => { state.taoLora = v === "none" ? "" : v; ctx.persist(); });
    const tmS = searchableSelect(keepPicked(["none", ...(modelData.latent_upscale_models || []).filter((x) => /taomate/i.test(x))], state.taoUpsampler), state.taoUpsampler || "none",
      (v) => { state.taoUpsampler = v === "none" ? "" : v; ctx.persist(); });
    const link = (repo: string, text: string) => `<a href="${repo}" target="_blank" rel="noopener" style="color:${BRAND}">${text}</a>`;
    wrap.appendChild(panel([
      label("Video upscalers — TaoMate-RefVSR"),
      col([label("H3 Ref2VA model"), tmU.el]),
      row([col([label("RefVSR LoRA"), tmL.el]), col([label("Latent upsampler"), tmS.el])]),
      el("div", { text: "Used when Upscale (or Postprocess → C. Upscale) is TaoMate-RefVSR. The text encoder and VAEs are the H3 ones. The PCA r16 LoRA is made for minimax_h3_ref2va_pruned_int8_convrot, so pick that model with it.", style: dim }),
      el("div", { html: `Download — ${link("https://huggingface.co/Denoche/ComfyUI-TaoMate-RefVSR", "Denoche/ComfyUI-TaoMate-RefVSR")}: `
        + "<code>TaoMate-RefVSR-1550-raw-PCA-r16.safetensors</code> → <code>models/loras/</code> · <code>TaoMate-RefVSR-upsampler.safetensors</code> → <code>models/latent_upscale_models/</code>. "
        + `Needs the ${link("https://github.com/1Kynx/ComfyUI-TaoMate-RefVSR", "ComfyUI-TaoMate-RefVSR")} pack.`, style: dim }),
    ]));

    // ── LTX 2.5 Upscale mode — its own model set (generationMode "ltxupscale") ──
    const lup = ["none", ...(modelData.latent_upscale_models || []).filter((x) => x !== "none")];
    const lte = ["none", ...(modelData.text_encoders_all || modelData.text_encoders || []).filter((x) => x !== "none")];
    const lxU = searchableSelect(diff, state.ltxUnet || "none", (v) => { state.ltxUnet = v === "none" ? "" : v; ctx.persist(); ctx.refreshModes?.(); });
    const lxLU = searchableSelect(lup, state.ltxLatentUpscaler || "none", (v) => { state.ltxLatentUpscaler = v === "none" ? "" : v; ctx.persist(); ctx.refreshModes?.(); });
    const lxC = searchableSelect(lte, state.ltxClip || "none", (v) => { state.ltxClip = v === "none" ? "" : v; ctx.persist(); ctx.refreshModes?.(); });
    const lxVV = searchableSelect(vae, state.ltxVaeVideo || "none", (v) => { state.ltxVaeVideo = v === "none" ? "" : v; ctx.persist(); ctx.refreshModes?.(); });
    const lxVA = searchableSelect(vae, state.ltxVaeAudio || "none", (v) => { state.ltxVaeAudio = v === "none" ? "" : v; ctx.persist(); ctx.refreshModes?.(); });
    wrap.appendChild(
      panel([
        label("LTX 2.5 Upscale — models for the LTX Upscale generation mode"),
        row([col([label("LTX unet (.gguf or .safetensors)"), lxU.el]), col([label("Latent spatial upscaler (x2)"), lxLU.el])]),
        col([label("Text encoder (.gguf → TJ_LTX25ClipLoaderGGUF; else CLIPLoader type ltxv)"), lxC.el]),
        row([col([label("LTX video VAE"), lxVV.el]), col([label("LTX audio VAE"), lxVA.el])]),
        el("div", { html: "Files: LTX unet → <code>models/diffusion_models/</code> · latent upscaler → <code>models/latent_upscale_models/</code> · "
          + "text encoder → <code>models/text_encoders/</code> · VAEs → <code>models/vae/</code>. The gemma4 GGUF text encoder needs the "
          + "<code>ComfyUI-TJ_NODE</code> pack (<code>TJ_LTX25ClipLoaderGGUF</code>); the int8 safetensors works with core <code>CLIPLoader</code>. "
          + "LTX LoRA(s), the ✨ vision model, and Live Preview are set elsewhere (left panel LoRA list · LLM Setting tab · Preview tab).",
          style: { fontSize: "10px", color: C.muted, lineHeight: "1.6" } }),
      ])
    );

    return wrap;
  }

  // ══ FaceRefine Model tab — face detectors + optional separate unet/clip (§15) ══
  function faceRefineModelTab() {
    const wrap = el("div", { class: "flex flex-col gap-2" });
    const diff = ["none", ...(modelData.diffusion_models || []).filter((x) => x !== "none")];
    const teAll = ["none", ...(modelData.text_encoders_all || modelData.text_encoders || []).filter((x) => x !== "none")];
    const fdList = ["none", ...(modelData.face_detectors || []).filter((x) => x !== "none")];
    const ffList = ["none", ...(modelData.face_fallback_detectors || []).filter((x) => x !== "none")];
    const samList = ["none", ...(modelData.sam_models || []).filter((x) => x !== "none")];
    const cvList = ["none", ...(modelData.clip_vision || []).filter((x) => x !== "none")];

    const kids: (Node | null)[] = [
      label("H3 Face Refine — post-process pass on a finished clip (re-renders a small/distant face)"),
      checkboxRow("Use a separate model for Face Refine (unchecked = share H3's Reference unet/clip above)", !!state.frUseCustomModel, (v) => {
        state.frUseCustomModel = v;
        ctx.persist();
        ctx.refreshModes?.();
        renderBody();
      }),
    ];
    if (state.frUseCustomModel) {
      const fuSel = searchableSelect(diff, state.frUnet || "none", (v) => { state.frUnet = v === "none" ? "" : v; ctx.persist(); ctx.refreshModes?.(); });
      const fcSel = searchableSelect(teAll, state.frClip || "none", (v) => { state.frClip = v === "none" ? "" : v; ctx.persist(); ctx.refreshModes?.(); });
      kids.push(
        row([col([label("Face Refine UNET (.gguf or .safetensors)"), fuSel.el]), col([label("Face Refine text encoder (.gguf or .safetensors)"), fcSel.el])]),
        el("div", {
          text: "Runs on its OWN model instead of H3's Reference unet/clip — e.g. a lighter/faster GGUF quant just for the refine pass. Video/audio VAE are always shared with H3 (above).",
          style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" },
        }),
      );
    } else {
      kids.push(el("div", { text: "Runs H3's own unet/text-encoder/VAE from the H3 Model tab (Reference mode's UNET).", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }));
    }

    const fdSel = searchableSelect(fdList, state.faceDetector || "none", (v) => { state.faceDetector = v === "none" ? "" : v; ctx.persist(); ctx.refreshModes?.(); });
    const ffSel = searchableSelect(ffList, state.faceFallbackDetector || "none", (v) => { state.faceFallbackDetector = v; ctx.persist(); });
    const samSel = searchableSelect(samList, state.faceSamModel || "none", (v) => { state.faceSamModel = v; ctx.persist(); });
    const cvSel = searchableSelect(cvList, state.faceIdentityClipVision || "none", (v) => { state.faceIdentityClipVision = v; ctx.persist(); });
    kids.push(
      row([col([label("Face detector (required)"), fdSel.el]), col([label("Fallback detector (optional — body/person model)"), ffSel.el])]),
      row([col([label("SAM model (optional — face-shaped mask)"), samSel.el]), col([label("Identity CLIP Vision (optional — identity_model=clip_vision)"), cvSel.el])]),
      el("div", {
        html: "Files: face detector → <code>models/ultralytics/bbox/</code> (e.g. face_yolov8m.pt from "
          + "Bingsu/adetailer) · fallback → <code>models/ultralytics/segm/</code> · SAM → "
          + "<code>models/sams/</code> · CLIP Vision → <code>models/clip_vision/</code>. Manual Select "
          + "(Pick Faces) and Impact Pack are not required for the basic ranking-rule modes.",
        style: { fontSize: "10px", color: C.muted, lineHeight: "1.6" },
      }),
    );
    wrap.appendChild(panel(kids));
    return wrap;
  }


  function numInputStyle() {
    return { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px", fontSize: "12px", fontFamily: "inherit", outline: "none" } as Record<string, string>;
  }

  // ══ Sampling tab ════════════════════════════════════════════════════════
  // Generate Text details are for the Native (ComfyUI CLIP) backend only — hide them when every role uses another backend
  let nativeOptsBox: HTMLElement | null = null;
  function refreshNativeOpts() {
    if (!nativeOptsBox) return;
    const isNative = (k: string) => { const v = (state as any)[k] || (state as any).h3LlmBackend || "native"; return v !== "openrouter" && v !== "llamagguf" && v !== "custom"; };
    nativeOptsBox.style.display = ["h3BriefBackend", "h3VisionBackend", "ltxVisionBackend"].some(isNative) ? "" : "none";
  }
  // Only the model lists are read again: the node check in refreshModels can take many seconds.
  async function redrawPickers(target: HTMLElement | null = renderModelPickersInto, h3Only = false) {
    try { modelData = await getModels(); ctx.availableModels = modelData; } catch { /* keep whatever we had */ }
    renderModelPickers(target, h3Only);
  }
  let renderModelPickersInto: HTMLElement | null = null;
  let quickChanged: (() => void) | null = null;   // set while the Prompt Edit LLM popup is open

  function samplingTab() {
    const wrap = el("div", { class: "flex flex-col gap-2" });
    wrap.appendChild(
      panel([
        label("Image → Brief — LOCAL ENHANCE (native CLIP)"),
        el("div", { text: "Runs through ComfyUI's own model loading — no external server. Ollama support was removed (SPEC_MINIMAX_H3_PER_CLIP_OVERRIDE.md §6): one LLM backend keeps the per-clip override work from getting needlessly complicated.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
        (() => {
          const pickWrap = el("div", { class: "flex flex-col gap-1.5 mt-1.5" });
          renderModelPickersInto = pickWrap;
          watchLLMModels(pickWrap, () => { redrawPickers(); });   // new files appear by themselves
          return pickWrap;
        })(),
      ])
    );
    renderModelPickers();
    nativeOptsBox = panel([mountNativeLLMOptions(null)]);   // Generate Text details, shared by every tool
    wrap.appendChild(nativeOptsBox);
    refreshNativeOpts();
    return wrap;
  }

  // "Connect Custom" fields for one role: any OpenAI-style Chat Completions server.
  // URL / model id / context are kept in state (and the config); the API key is not — it is
  // sent once on Connect & test, held in the server's memory, and the field is cleared.
  function customEndpointControls(role: "brief" | "vision" | "ltx", changed: () => void) {
    const K = role === "vision"
      ? { base: "h3CustomVisionBase", model: "h3CustomVisionModel", ctx: "h3CustomVisionCtx" } as const
      : role === "ltx"
      ? { base: "ltxCustomBase", model: "ltxCustomModel", ctx: "ltxCustomCtx" } as const
      : { base: "h3CustomBriefBase", model: "h3CustomBriefModel", ctx: "h3CustomBriefCtx" } as const;
    return customLLMControls({
      role,
      values: { base: state[K.base], model: state[K.model], ctx: state[K.ctx] },
      onChange: (p) => {
        if ("base" in p) state[K.base] = p.base!;
        if ("model" in p) state[K.model] = p.model!;
        if ("ctx" in p) state[K.ctx] = p.ctx!;
        changed();
      },
      theme: { bg: C.bg2, text: C.text, border: C.border, muted: C.muted, ok: C.ok, warn: C.warn, err: C.err, brand: BRAND },
      noteKeyWhere: "the local H3 backend",
    });
  }

  // h3Only renders just the Brief and Vision rows (what the Prompt Edit popup needs).
  function renderModelPickers(target: HTMLElement | null = renderModelPickersInto, h3Only = false) {
    refreshNativeOpts();
    const wrap2 = target;
    if (!wrap2) return;
    clear(wrap2);
    // Every pick persists the state; in the popup it also saves to the config and lets the
    // Prompt Edit panel behind it refresh its Brief / Vision line.
    const changed = () => { ctx.persist(); if (h3Only) quickChanged?.(); };

    // Brief (writes the prompt — text only) and Vision (reads the reference images — multimodal)
    // each pick their own backend AND model, fully free combination (brief native / vision
    // OpenRouter, or the reverse). Cost + capability differ. OpenRouter key is shared with the
    // image + music nodes (server .env). 원본 근거: ui_app_settings_minimax.js (node b995d8d).
    const selStyle = { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px", fontSize: "12px", fontFamily: "inherit" } as Record<string, string>;

    const missing: string[] = [];
    if (!availability.available?.TJ_MultiImageLoader) missing.push("TJ_MultiImageLoader (TJ_NODE)");
    if (!availability.available?.TextGenerate) missing.push("TextGenerate (ComfyUI core — update ComfyUI)");
    if (!availability.available?.TJStudioOneTextOutput) missing.push("TJStudioOneTextOutput (this package)");
    const clipList = ["none", ...nativeModels(modelData.text_encoders)];

    // Same local llama.cpp backend the image tools' shared Enhance/Image→Prompt panel already
    // uses — /tj_studio_one/llm/* is served by this pack's own backend (loads TJ_NODE's
    // prompt_enhancer.py/image_to_prompt.py dynamically), not a separate route namespace.
    async function llamaModels() {
      const d = await llmModels();
      return { gguf: ggufModels(d.gguf), mmproj: d.mmproj || [], available: !!d.local_available };
    }

    // full OpenRouter model list with a filter box — no vision-capability filter, the user
    // owns the choice (node 6a6ffb0 / d33aab3). Soft pre-select of gemini-2.5-flash only.
    const orModelSel = (get: () => string, set: (v: string) => void) => {
      const ss = searchableSelect([get() || "loading models…"], get(), (v) => { set(v); changed(); });
      fetchOrModels().then((ms) => {
        if (!ms.length) return;
        ss.setOptions(get() ? ms : ["", ...ms]);   // nothing is picked for the user: an empty first option
        ss.setValue(get());
      });
      return ss.el;
    };

    // one row: backend select + (native → CLIP picker | openrouter → OR model select |
    // llamagguf → GGUF model [+ mmproj] picker + shared n_ctx/max_tokens fields)
    const roleRow = (
      roleLabel: string,
      backendGet: () => string, backendSet: (v: string) => void,
      clipGet: () => string, clipSet: (v: string) => void,
      orGet: () => string, orSet: (v: string) => void,
      // Llama GGUF role fields — null when this role has no vision (mmproj) slot (Brief).
      llamaGet?: () => string, llamaSet?: (v: string) => void,
      llamaMmprojGet?: (() => string) | null, llamaMmprojSet?: ((v: string) => void) | null,
      extraRows?: HTMLElement[],
      // server-side key slot for Connect Custom: "brief" / "vision" for H3's two rows, "ltx" for LTX Upscale.
      customRole?: "brief" | "vision" | "ltx",
    ) => {
      const beSel = el("select", { style: selStyle }) as HTMLSelectElement;
      [["native", "Native (ComfyUI CLIP)"], ["openrouter", "OpenRouter (cloud)"], ["llamagguf", "Llama GGUF (local llama.cpp)"],
        ...(customRole ? [["custom", "Connect Custom"]] : [])].forEach(([v, t]) => {
        const o = el("option", { value: v, text: t }) as HTMLOptionElement;
        if ((backendGet() || "native") === v) o.selected = true;
        beSel.appendChild(o);
      });
      beSel.addEventListener("change", () => { backendSet(beSel.value); changed(); renderModelPickers(wrap2, h3Only); });
      const isOR = (backendGet() || "native") === "openrouter";
      const isLlama = (backendGet() || "native") === "llamagguf";
      const isCustom = !!customRole && (backendGet() || "native") === "custom";
      let modelCtl: HTMLElement;
      if (isCustom) {
        modelCtl = customEndpointControls(customRole!, changed);
      } else if (isLlama && llamaGet && llamaSet) {
        const holder = el("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } });
        holder.appendChild(el("div", { text: "loading gguf models…", style: { fontSize: "11px", color: C.muted } }));
        llamaModels().then((d) => {
          clear(holder);
          if (!d.available) {
            holder.appendChild(el("div", { html: "⚠ Local GGUF LLM not available — TJ_NODE not installed, or its llm files failed to load.", style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" } }));
            return;
          }
          const isMmprojName = (n: string) => /mmproj/i.test(String(n || ""));
          const ggufList = d.gguf.filter((n) => !isMmprojName(n));
          // nothing chosen, or a chosen file that is gone, shows "— choose a model —": no model is picked for the user
          const ggufNow = chosen(ggufList, llamaGet());
          const ggufPick = searchableSelect(ggufNow ? ggufList : ["", ...ggufList], ggufNow, (v) => { llamaSet(v); changed(); }, noModelText(ggufList));
          holder.appendChild(col([label("GGUF model"), ggufPick.el]));
          if (llamaMmprojGet && llamaMmprojSet) {
            const mmList = ["none", ...d.mmproj.filter((n) => n !== "none" && isMmprojName(n))];
            const mmPick = searchableSelect(mmList, llamaMmprojGet() || "none", (v) => { llamaMmprojSet(v); changed(); });
            holder.appendChild(col([label("mmproj model"), mmPick.el]));
          }
          // Shared by every Llama role — one context window size for whichever GGUF loads.
          // Defaults to 16384, not llama.cpp's own 4096: H3's system prompt (guide + few-shot
          // examples) plus a real request measured 5436 tokens on its own in testing, already
          // over 4096 before generation even starts (silent empty result, no error).
          const nCtxField = numberField(state.h3LlamaNCtx ?? 16000, (v) => { state.h3LlamaNCtx = Math.max(512, Math.round(v)); changed(); }, 512);
          holder.appendChild(col([label("Context length (n_ctx)"), nCtxField]));
          // Several reference images: one request per image (works with every vision model) or all in one request
          // (only for models that accept several pictures; the pictures keep their own sizes, no padding is needed).
          {
            const modes = ["One image at a time", "All images at once"];
            const modePick = searchableSelect(modes, state.h3LlamaImageMode === "batch" ? modes[1] : modes[0],
              (v) => { state.h3LlamaImageMode = v === modes[1] ? "batch" : "each"; changed(); });
            holder.appendChild(col([label("Analyze images"), modePick.el]));
          }
          // A truncated brief is exactly as unusable as an empty one — this needs real
          // headroom (a full multi-shot brief measured well over 2000 tokens).
          const maxTokField = numberField(state.h3LlamaMaxTokens ?? 4096, (v) => { state.h3LlamaMaxTokens = Math.max(256, Math.round(v)); changed(); }, 256);
          holder.appendChild(col([label("Max output tokens"), maxTokField]));
        });
        modelCtl = holder;
      } else if (isOR) {
        modelCtl = orModelSel(orGet, orSet) as HTMLElement;
      } else {
        modelCtl = missing.length
          ? el("div", { text: `⚠ Native needs: ${missing.join(", ")}`, style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" } })
          : searchableSelect(clipList, clipGet() || "none", (v) => { clipSet(v === "none" ? "" : v); changed(); }).el;
      }
      return col([label(roleLabel), beSel, modelCtl, ...(extraRows || [])]);
    };

    wrap2.append(
      roleRow("Brief — writes the prompt (text only)",
        () => state.h3BriefBackend, (v) => { state.h3BriefBackend = v; pushLlmConfig({ h3_brief_backend: v }); },
        () => state.nativeBriefClip, (v) => (state.nativeBriefClip = v),
        () => state.h3OrModelBrief, (v) => { state.h3OrModelBrief = v; pushLlmConfig({ or_model_text: v }); },
        () => state.h3LlamaBriefModel, (v) => { state.h3LlamaBriefModel = v; }, null, null, undefined, "brief"),
      roleRow("Vision — reads the reference images (multimodal)",
        () => state.h3VisionBackend, (v) => { state.h3VisionBackend = v; pushLlmConfig({ h3_vision_backend: v }); },
        () => state.nativeVisionClip, (v) => (state.nativeVisionClip = v),
        () => state.h3OrModelVision, (v) => { state.h3OrModelVision = v; pushLlmConfig({ or_model_vision: v }); },
        () => state.h3LlamaVisionModel, (v) => { state.h3LlamaVisionModel = v; },
        () => state.h3LlamaVisionMmproj, (v) => { state.h3LlamaVisionMmproj = v; }, undefined, "vision"),
    );

    // ── LTX Upscale ✨ — its own vision model (reads the source clip's first frame), never
    // inherits an H3 Brief/Vision value. Node 6fe621e.
    if (!h3Only) {
    wrap2.appendChild(el("div", { style: { borderTop: `1px solid ${C.border}`, margin: "4px 0 2px" } }));
    const mkTA = (val: string, on: (v: string) => void) => {
      const t = el("textarea", { style: { width: "100%", minHeight: "90px", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "7px", fontSize: "11px", fontFamily: "inherit", outline: "none", resize: "vertical" } }) as HTMLTextAreaElement;
      t.value = val || ""; // a textarea has no value attribute: given to el() it stayed empty on screen
      t.addEventListener("input", () => { on(t.value); ctx.persist(); });
      return t;
    };
    const ltxInstr = mkTA(state.ltxLlmPrompt, (v) => { state.ltxLlmPrompt = v; });
    const ltxConv = mkTA(state.ltxConvertPrompt, (v) => { state.ltxConvertPrompt = v; });
    wrap2.appendChild(
      roleRow("LTX Upscale — used by the ✨ and H3→LTX buttons",
        () => state.ltxVisionBackend, (v) => { state.ltxVisionBackend = v; pushLlmConfig({ ltx_vision_backend: v }); },
        () => state.ltxVisionClip, (v) => (state.ltxVisionClip = v),
        () => state.ltxVisionOrModel, (v) => { state.ltxVisionOrModel = v; pushLlmConfig({ ltx_vision_or_model: v }); },
        () => state.ltxLlamaModel, (v) => { state.ltxLlamaModel = v; },
        () => state.ltxLlamaMmproj, (v) => { state.ltxLlamaMmproj = v; },
        [
          col([label("✨ vision instruction — writes a prompt from the source clip's first frame"), ltxInstr]),
          col([label("H3 → LTX 2.5 instruction — converts a loaded H3 brief into an LTX prompt"), ltxConv]),
          el("div", { text: "Both instructions ship ready to use — you don't have to write them. The ✨ path needs a vision-capable model; H3→LTX is text-only. Saved with Save All.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.55" } }),
        ], "ltx")
    );
    }

    wrap2.append(thinkingRow(() => [["brief", "h3BriefBackend", "h3OrModelBrief", "h3CustomBrief"], ["vision", "h3VisionBackend", "h3OrModelVision", "h3CustomVision"],
      ...(h3Only ? [] : [["ltx", "ltxVisionBackend", "ltxVisionOrModel", "ltxCustom"]])]
      .map(([role, be, or, custom]) => { const s = state as any, backend = s[be] || s.h3LlmBackend; return backend === "openrouter" ? { backend, model: s[or] }
        : { backend, role, base_url: s[custom + "Base"], model: s[custom + "Model"] }; })), basaltRow());

    if (state.h3BriefBackend === "openrouter" || state.h3VisionBackend === "openrouter" || (!h3Only && state.ltxVisionBackend === "openrouter")) {
      const keyIn = el("input", { type: "password", placeholder: "sk-or-… (stored in .env, shared)", style: { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "5px 7px", fontSize: "11px", fontFamily: "inherit" } }) as HTMLInputElement;
      keyIn.addEventListener("blur", () => {
        const v = keyIn.value.trim();
        if (!v || v.includes("*")) return;
        pushLlmConfig({ openrouter_key: v });
        keyIn.value = ""; keyIn.placeholder = "✓ key saved to .env";
      });
      fetchLlmKeyHint().then((h) => { if (h) keyIn.placeholder = h + " — click to replace"; });
      wrap2.appendChild(col([label("OpenRouter API key (shared)"), keyIn]));
    }
    wrap2.appendChild(el("div", { text: "Native runs through TextGenerate on ComfyUI's own model loading (a Qwen3-VL checkpoint works for either role). OpenRouter is cloud — no CLIP load, no queue turn. The two roles are independent.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }));
  }

  // ══ Preview tab ═════════════════════════════════════════════════════════
  function previewTab() {
    const wrap = el("div", { class: "flex flex-col gap-2" });
    const kjOk = !!availability.available?.ModelPreviewOverrideKJ;
    const note = el("div", { style: { fontSize: "10px", lineHeight: "1.6", color: kjOk ? C.muted : C.warn } });
    note.innerHTML = kjOk
      ? "Live sampling frames are decoded and streamed into this node's preview box while the clip renders. More frames = an animated clip preview (mp4) instead of a still, at some extra cost per step."
      : "⚠ <code>ModelPreviewOverrideKJ</code> (comfyui-kjnodes) is not installed — generation still works, but the preview box only shows progress.";

    // "none"(기본)이면 노드가 진짜 VAE 없이 Latent2RGB로 근사 프리뷰를 낸다. models/vae_approx의
    // Tiny VAE를 고르면 실제 디코드된(더 정확한) 프리뷰가 나온다 — 목록은 getModels()의
    // vae_approx 필드에서 가져오고(원본 노드와 동일 소스), 아직 그 필드가 없는 백엔드에서는
    // ComfyUI 코어의 /object_info로 자동 폴백한다.
    // previewTinyVae만 예외적으로 서버 config(preview_tiny_vae 키)에도 저장한다 — 원본 노드가
    // 이후 Save All에 추가해서 맞춤(SPEC_MINIMAX_H3_PREVIEW_VAE.md 최초 버전은 로컬 전용이라고
    // 했었지만, 원본이 나중에 바꿈). previewEnabled/Frames/Fps/MaxRes/Quality는 여전히 로컬 전용.
    const tinyVaeSel = searchableSelect(["none", state.previewTinyVae].filter((v, i, a) => v && a.indexOf(v) === i), state.previewTinyVae || "none", (v) => {
      state.previewTinyVae = v;
      ctx.persist();
    });
    getPreviewTinyVaeOptions(modelData).then((opts) => {
      tinyVaeSel.setOptions(opts);
      tinyVaeSel.setValue(opts.includes(state.previewTinyVae) ? state.previewTinyVae : "none");
    });

    wrap.appendChild(
      panel([
        label("Live Preview (ModelPreviewOverrideKJ)"),
        checkboxRow("Show live frames while sampling", !!state.previewEnabled, (v) => { state.previewEnabled = v; ctx.persist(); ctx.refreshModes?.(); }),
        row([
          col([label("Preview frames"), el("input", { type: "number", step: "1", value: String(state.previewFrames ?? 8), style: numInputStyle(), oninput: (e: any) => { state.previewFrames = Math.max(1, Math.round(parseFloat(e.target.value) || 1)); ctx.persist(); } })]),
          col([label("Preview fps"), el("input", { type: "number", step: "1", value: String(state.previewFps ?? 12), style: numInputStyle(), oninput: (e: any) => { state.previewFps = Math.max(1, Math.round(parseFloat(e.target.value) || 1)); ctx.persist(); } })]),
        ]),
        row([
          col([label("Max resolution"), el("input", { type: "number", step: "64", value: String(state.previewMaxRes ?? 512), style: numInputStyle(), oninput: (e: any) => { state.previewMaxRes = Math.round(parseFloat(e.target.value) || 0); ctx.persist(); } })]),
          col([label("JPEG quality"), el("input", { type: "number", step: "1", value: String(state.previewQuality ?? 85), style: numInputStyle(), oninput: (e: any) => { state.previewQuality = Math.round(parseFloat(e.target.value) || 0); ctx.persist(); } })]),
        ]),
        col([label("Preview VAE (tiny/approx, optional — models/vae_approx/)"), tinyVaeSel.el]),
        note,
      ])
    );

    // LTX 2.5 Upscale runs its own model at its own resolution, so it gets its own switch +
    // values here rather than inheriting H3's — the two are rarely a good fit for each other.
    // The graph-side bug where this never actually reached the preview box (a colon in the
    // KJ node's id truncated in ComfyUI's hidden.unique_id) is fixed in graphBuilder.ts; this
    // panel is what turns it on and tunes it.
    const ltxTinyVaeSel = searchableSelect(["none", state.ltxTinyVae].filter((v, i, a) => v && a.indexOf(v) === i), state.ltxTinyVae || "none", (v) => {
      state.ltxTinyVae = v;
      ctx.persist();
    });
    getPreviewTinyVaeOptions(modelData).then((opts) => {
      ltxTinyVaeSel.setOptions(opts);
      ltxTinyVaeSel.setValue(opts.includes(state.ltxTinyVae) ? state.ltxTinyVae : "none");
    });
    wrap.appendChild(
      panel([
        label("LTX 2.5 Upscale — Live Preview"),
        checkboxRow("Show live frames while sampling", state.ltxPreviewEnabled ?? true, (v) => { state.ltxPreviewEnabled = v; ctx.persist(); }),
        row([
          col([label("Preview frames"), el("input", { type: "number", step: "1", value: String(state.ltxPreviewFrames ?? 8), style: numInputStyle(), oninput: (e: any) => { state.ltxPreviewFrames = Math.max(1, Math.round(parseFloat(e.target.value) || 1)); ctx.persist(); } })]),
          col([label("Preview fps"), el("input", { type: "number", step: "1", value: String(state.ltxPreviewFps ?? 12), style: numInputStyle(), oninput: (e: any) => { state.ltxPreviewFps = Math.max(1, Math.round(parseFloat(e.target.value) || 1)); ctx.persist(); } })]),
        ]),
        row([
          col([label("Max resolution"), el("input", { type: "number", step: "64", value: String(state.ltxPreviewMaxRes ?? 512), style: numInputStyle(), oninput: (e: any) => { state.ltxPreviewMaxRes = Math.round(parseFloat(e.target.value) || 0); ctx.persist(); } })]),
          col([label("JPEG quality"), el("input", { type: "number", step: "1", value: String(state.ltxPreviewQuality ?? 85), style: numInputStyle(), oninput: (e: any) => { state.ltxPreviewQuality = Math.round(parseFloat(e.target.value) || 0); ctx.persist(); } })]),
        ]),
        col([label("Preview TAE (taeltx2*, optional — models/vae_approx/)"), ltxTinyVaeSel.el]),
        el("div", { text: "Separate from the H3 preview above — LTX Upscale runs its own model at its own resolution.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
      ])
    );
    return wrap;
  }

  // 현재 패널 설정(해상도/프레임수/가속모드/LoRA 사용여부)과 정확히 일치하는 과거 클립들의
  // 실측 elapsedSec 평균을 내서 "Avg minutes per clip"에 자동 반영한다 — 일치하는 게 없으면
  // 수동 입력값을 그대로 두고 그 사실만 안내한다. Settings가 열릴 때마다 다시 조회.
  async function refreshMeasuredAvg(avgInput: HTMLInputElement, note: HTMLElement) {
    try {
      const { videos } = await listVideos(state.saveSubfolder || SUBFOLDER, { limit: 300 });
      const loraOn = (state.loras || []).some((l) => l.enabled !== false && l.name && l.name !== "none");
      const matches = (videos || []).filter((v: any) => {
        const m = v.meta;
        if (!m || m.elapsedSec == null) return false;
        if (m.aspect !== state.aspect) return false;
        if (Math.abs((m.megapixels ?? 0) - (state.megapixels ?? 0)) > 0.01) return false;
        if (m.frames !== state.clipFrames) return false;
        // New clips carry the real axis fields; older ones (saved before the pipeline-axis
        // port) only have `accel` — match on whichever the clip actually has, rather than a
        // string built from the *current* axes, so pre-split clips can still ever match.
        if (m.turboMode != null || m.attnBackend != null) {
          if ((m.turboMode || "none") !== (state.turboMode || "none")) return false;
          if ((m.attnBackend || "none") !== (state.attnBackend || "none")) return false;
        } else if (m.accel !== (state.attnBackend || "none")) {
          return false;
        }
        const mLoraOn = Array.isArray(m.loras) && m.loras.some((l: any) => l.enabled !== false && l.name && l.name !== "none");
        if (!!mLoraOn !== loraOn) return false;
        return true;
      });
      if (matches.length) {
        const avgMin = matches.reduce((sum: number, v: any) => sum + v.meta.elapsedSec, 0) / matches.length / 60;
        state.avgMinutesPerClip = +avgMin.toFixed(2);
        avgInput.value = String(state.avgMinutesPerClip);
        note.textContent = `Measured from ${matches.length} matching clip${matches.length > 1 ? "s" : ""}.`;
        ctx.persist();
        ctx.refreshPlan?.();
      } else {
        note.textContent = "No past clips at the current settings yet — using the manual value above.";
      }
    } catch {
      // 조회 실패해도 수동 입력값은 그대로 쓸 수 있으니 조용히 무시.
    }
  }

  // ══ Output tab ══════════════════════════════════════════════════════════
  function outputTab() {
    const wrap = el("div", { class: "flex flex-col gap-2" });
    const hOpt = { text: C.text, muted: C.muted, bg: C.bg2, border: C.border };
    wrap.append(historySettingsRow("minimax_h3", hOpt), historySettingsRow("minimax_h3_video", hOpt), rhSettingsRow(hOpt));   // image / video prompt history
    const pathIn = el("input", { type: "text", placeholder: "one_minimax_h3", style: numInputStyle() }) as HTMLInputElement;
    pathIn.value = state.saveSubfolder || "";
    pathIn.addEventListener("input", () => { state.saveSubfolder = pathIn.value.trim(); ctx.persist(); });

    const prefixIn = el("input", { type: "text", placeholder: "MMH3", style: numInputStyle() }) as HTMLInputElement;
    prefixIn.value = state.filenamePrefix || "MMH3";
    prefixIn.addEventListener("input", () => { state.filenamePrefix = prefixIn.value.trim(); ctx.persist(); });

    const pageSizeIn = el("input", { type: "number", step: "10", min: "10", max: "300", style: numInputStyle() }) as HTMLInputElement;
    const pageSizeInitial = state.galleryPageSize ?? 50; // like the node's numField: an emptied box falls back to the value it opened with
    pageSizeIn.value = String(pageSizeInitial);
    pageSizeIn.addEventListener("input", () => {
      const v = parseFloat(pageSizeIn.value);
      state.galleryPageSize = Math.min(300, Math.max(10, Math.round(isNaN(v) ? pageSizeInitial : v)));
      ctx.persist();
    });

    wrap.appendChild(
      panel([
        label("Gallery — items per load"),
        pageSizeIn,
        el("div", { text: "How many clips/images the H3 galleries and the reference-video picker load first, and again with each \"Load more\" click. 10–300; smaller opens faster.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
        label("Save Folder (inside ComfyUI output/)"), pathIn,
        label("Filename Prefix"), prefixIn,
        el("div", { text: "Every clip is always written to disk as its own video; the stitched file is written alongside them.", style: { fontSize: "10px", color: C.muted } }),
      ])
    );

    const avgInput = el("input", { type: "number", step: "0.5", value: String(state.avgMinutesPerClip ?? 13), style: numInputStyle(), oninput: (e: any) => { state.avgMinutesPerClip = parseFloat(e.target.value) || 0; ctx.persist(); ctx.refreshPlan?.(); } }) as HTMLInputElement;
    const measuredNote = el("div", { text: "", style: { fontSize: "9px", color: C.muted } });

    wrap.appendChild(
      panel([
        label("Relay"),
        checkboxRow("Stitch all clips into one video when the run finishes", !!state.stitchAtEnd, (v) => { state.stitchAtEnd = v; ctx.persist(); }),
        checkboxRow("Trim the stitched video to the requested total length", !!state.trimLastClip, (v) => { state.trimLastClip = v; ctx.persist(); }),
        checkboxRow("Free VRAM between clips (slower reload, safer on 16GB)", !!state.unloadBetweenClips, (v) => { state.unloadBetweenClips = v; ctx.persist(); }),
        col([label("Avg minutes per clip (used for the time estimate)"), avgInput, measuredNote]),
      ])
    );
    refreshMeasuredAvg(avgInput, measuredNote);

    const suffixIn = el("input", { type: "text", placeholder: "e.g. cinematic lighting, film grain", style: numInputStyle() }) as HTMLInputElement;
    suffixIn.value = state.promptSuffix || "";
    suffixIn.addEventListener("input", () => { state.promptSuffix = suffixIn.value; ctx.persist(); });
    wrap.appendChild(panel([label("Prompt Suffix (appended to every clip prompt)"), suffixIn]));

    // Temp Preview Files — every mode's Preview run (currently just Postprocess's) that opts
    // out of the real output/ gallery lands in one shared scratch subfolder under ComfyUI's
    // own temp/ (core.ts TEMP_PREVIEW_SUBFOLDER). This reports its size and can clear it,
    // scoped to just that one subfolder — nothing else under temp/ is touched.
    const tempStatus = el("div", { text: "—", style: { fontSize: "11px", color: C.muted } });
    const tempClearBtn = button("Clear temp preview files", async () => {
      tempClearBtn.setAttribute("disabled", "true");
      try {
        const r = await clearTempFiles();
        tempStatus.textContent = r.ok ? `Cleared${r.removed != null ? ` (${r.removed} file${r.removed === 1 ? "" : "s"})` : ""}.` : "Failed to clear.";
      } catch { tempStatus.textContent = "Failed to clear."; }
      finally { tempClearBtn.removeAttribute("disabled"); refreshTempStatus(); }
    });
    function fmtBytes(n: number) {
      if (!n) return "0 B";
      const units = ["B", "KB", "MB", "GB"];
      let i = 0, v = n;
      while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
      return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
    }
    async function refreshTempStatus() {
      try {
        const r = await getTempSize();
        tempStatus.textContent = r.ok ? `${fmtBytes(r.bytes || 0)} · ${r.count ?? 0} file${(r.count ?? 0) === 1 ? "" : "s"}` : "—";
      } catch { tempStatus.textContent = "—"; }
    }
    wrap.appendChild(panel([label("Temp Preview Files"), tempStatus, tempClearBtn]));
    refreshTempStatus();
    return wrap;
  }

  // 각 섹션을 자기 wrapper로 감싸서 모바일에서 CSS order로 MODELS→SAMPLING→PREVIEW→OUTPUT
  // 한 줄 순서로 재배치할 수 있게 한다(데스크톱 2컬럼 배치는 그대로 유지 — style.css 참고).
  function section(cls: string, heading: string, body: HTMLElement) {
    return el("div", { class: `aos-mmh3-sec-${cls} flex flex-col gap-2` }, [sectionHeading(heading), body]);
  }

  // The pack status panel sits under all three model tabs (as in the node).
  function withPacks(tab: () => HTMLElement) {
    return () => {
      const box = el("div", { class: "flex flex-col gap-2" });
      box.append(tab(), section("packs", "Third-party pack status", packStatusTab()));
      return box;
    };
  }

  function renderBody() {
    clear(bodyWrap);
    const fn: Record<string, () => HTMLElement> = {
      "H3 Model": withPacks(h3ModelTab), "UpScale Model": withPacks(upscaleModelTab), "FaceRefine Model": withPacks(faceRefineModelTab),
      "LLM Setting": samplingTab, "Image LLM": imageLlmTab, "Translation LLM": translationTab, Preview: previewTab, Output: outputTab,
    };
    bodyWrap.appendChild(fn[activeTab]());
    refreshPackStatusText();
  }

  // "Image LLM" — the image tools' shared Prompt Enhance / Image → Prompt Write settings (the SAME section every
  // image tool uses, stored on the server). Separate from "LLM Setting" above: the Image Generator's Prompt Edit
  // popup reads its backend/model config from these cross-tool image-tool settings, a different system from H3's
  // own video Brief / Vision backends.
  function imageLlmTab() {
    const wrap2 = el("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } });
    const p = panel([]);
    wrap2.appendChild(p);
    mountLLMSettingsSection(p, { visionSame: true });
    return wrap2;
  }

  // Settings -> Translation LLM: the Korean <-> English model. One setting for every tool: it is stored on the
  // server and pushed to all open pages, so this section follows any change made in another tool
  // (node v1.49.0 ui_app_settings_minimax.js translationTab).
  function translationTab() {
    const clipList = ["none", ...nativeModels(modelData.text_encoders)];
    const nativeMissing: string[] = [];
    if (!availability.available?.TextGenerate) nativeMissing.push("TextGenerate");
    if (!availability.available?.TJStudioOneTextOutput) nativeMissing.push("TJStudioOneTextOutput");
    const selStyle = { width: "100%", boxSizing: "border-box", background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "6px", padding: "6px", fontSize: "12px", fontFamily: "inherit" } as Record<string, string>;
    const holder = el("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } });
    const save = (patch: Parameters<typeof setTranslateConfig>[0]) => setTranslateConfig(patch);
    async function llamaModels() {
      const d = await llmModels();
      return { gguf: ggufModels(d.gguf), available: !!d.local_available };
    }
    let custom: ReturnType<typeof customLLMControls> | null = null;
    function render() {
      custom = null;
      clear(holder);
      const t = getTranslateConfig();
      const beSel = el("select", { style: selStyle }) as HTMLSelectElement;
      [["native", "Native (ComfyUI CLIP)"], ["openrouter", "OpenRouter (cloud)"], ["llamagguf", "Llama GGUF (local llama.cpp)"], ["custom", "Connect Custom"]].forEach(([v, text]) => {
        const o = el("option", { value: v, text }) as HTMLOptionElement;
        if (t.backend === v) o.selected = true;
        beSel.appendChild(o);
      });
      beSel.addEventListener("change", () => save({ backend: beSel.value as any }));
      let control: HTMLElement;
      if (t.backend === "llamagguf") {
        control = el("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } });
        control.appendChild(el("div", { text: "loading gguf models…", style: { fontSize: "11px", color: C.muted } }));
        const box = control;
        llamaModels().then((d) => {
          clear(box);
          if (!d.available) {
            box.appendChild(el("div", { html: "⚠ Local GGUF LLM not available — TJ_NODE not installed, or its llm files failed to load.", style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" } }));
            return;
          }
          const list = d.gguf.filter((n) => !/mmproj/i.test(n));
          const now = chosen(list, t.llama_model);
          box.appendChild(col([label("GGUF model"), searchableSelect(now ? list : ["", ...list], now, (v) => save({ llama_model: v }), noModelText(list)).el]));
          box.appendChild(col([label("Context length (n_ctx)"),
            numberField(t.llama_n_ctx ?? 16000, (v) => save({ llama_n_ctx: Math.max(512, Math.round(v)) }), 512)]));
          box.appendChild(col([label("Max output tokens"),
            numberField(t.llama_max_tokens ?? 4096, (v) => save({ llama_max_tokens: Math.max(256, Math.round(v)) }), 256)]));
        });
      } else if (t.backend === "custom") {
        control = custom = customLLMControls({
          role: "translate",
          values: { base: t.custom_base, model: t.custom_model, ctx: t.custom_ctx },
          onChange: (p) => save({
            ...("base" in p ? { custom_base: p.base } : {}),
            ...("model" in p ? { custom_model: p.model } : {}),
            ...("ctx" in p ? { custom_ctx: p.ctx } : {}),
          }),
          theme: { bg: C.bg2, text: C.text, border: C.border, muted: C.muted, ok: C.ok, warn: C.warn, err: C.err, brand: BRAND },
          noteKeyWhere: "the translate backend",
        });
      } else if (t.backend === "openrouter") {
        const box = el("div", {});
        box.appendChild(el("div", { text: t.or_model || "loading models…", style: { fontSize: "12px", color: C.muted } }));
        fetchOrModels().then((ms) => {
          if (!ms.length) return;
          clear(box);
          box.appendChild(searchableSelect(["", ...ms], t.or_model || "", (v) => save({ or_model: v })).el);
        });
        control = col([label("OpenRouter model (translate)"), box]);
      } else if (nativeMissing.length) {
        control = el("div", { text: `⚠ Native needs: ${nativeMissing.join(", ")} (TJ_NODE / update ComfyUI)`, style: { fontSize: "10px", color: C.warn, lineHeight: "1.5" } });
      } else {
        control = col([label("CLIP checkpoint"), searchableSelect(clipList, t.native_clip || "none", (v) => save({ native_clip: v === "none" ? "" : v })).el]);
      }
      holder.append(
        useKoCheckbox("minimax_h3", { text: C.text, muted: C.muted }),
        el("div", { text: "Translate — Korean ↔ English (the same for every tool)", style: { fontSize: "11px", fontWeight: "700", color: BRAND } }),
        col([label("Backend"), beSel]),
        control,
        thinkingRow(translateModels),
        el("div", { text: "Used by the KO / EN button on every prompt field. Changing it here changes it in all nodes at once.", style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }),
      );
    }
    render();
    watchLLMModels(holder, () => { if (getTranslateConfig().backend === "llamagguf") render(); });   // the CLIP list follows refreshModels
    loadTranslateConfig();
    const off = onTranslateConfig(() => {
      if (!holder.isConnected) { off(); return; }
      const t = getTranslateConfig();
      if (custom && t.backend === "custom" && custom._shows({ base: t.custom_base, model: t.custom_model, ctx: t.custom_ctx })) return;   // keeps the test result
      render();
    });
    return el("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } }, [panel([holder])]);
  }

  // Without the server's values there is nothing to compare with, and saving would put this
  // browser's old ones over them: read them first, and let the user look before saving.
  async function readFirst() {
    if (configRead(state)) return false;
    try { await loadConfig(); renderBody(); saveNote("↻ Settings read — check, then save again"); }
    catch { saveNote("⚠ Not saved — ComfyUI is not answering"); }
    return true;
  }
  function saveNote(text: string, ms = 4000) {
    saveAllBtn.textContent = text;
    setTimeout(() => { saveAllBtn.textContent = "💾 Save All"; }, ms);
  }

  // the server stores fbc_max_consecutive_hits but does not return it: taken as the built-in 2 until it is changed here
  let hitsStored = 2;
  let hitsSend = false;
  // true: everything was stored (read by the Save & continue question)
  async function saveAll(): Promise<boolean> {
    if (await readFirst()) return false;
    ctx.persist();
    const hits = state.fbcMaxConsecutiveHits ?? 2;
    if (hits !== hitsStored) hitsSend = true;
    // 원본 노드가 처음엔 Models 탭 몇 개 필드만 서버 config에 저장하다가, Sampling/Sage/Cache/
    // Ollama/Output 탭 값들은 전부 로컬(워크플로우 상태)에만 남아 있던 걸 뒤늦게 알아채고
    // 한 번에 41개 필드 전부로 넓혔다 — 여기도 동일하게 맞춘다(키 이름 1:1 대응).
    const sent = saveConfig({
      unet_first_last: state.unetFirstLast || "",
      unet_reference: state.unetReference || "",
      hires_last_model: state.hiresLastModel || "",
      clip_name: state.clipName || "",
      vae_video: state.vaeVideo || "",
      video_decoder: state.videoDecoder || "",
      vae_audio: state.vaeAudio || "",
      img_unet_t2i: state.imgUnetT2i || "",
      img_unet_ref2i: state.imgUnetRef2i || "",
      img_clip: state.imgClip || "",
      img_vae: state.imgVae || "",
      turbo_lora: state.turboLora || "",
      turbo_lora_strength: state.turboLoraStrength ?? 1.0,
      pdd_file: state.pddFile || "",
      pdd_file_reference: state.pddFileReference || "",
      turbo_lora_reference: state.turboLoraReference || "",
      sla_turbo_lora: state.slaTurboLora || "",
      sla_turbo_strength: state.slaTurboStrength ?? 1.0,
      sla_turbo_steps: state.slaTurboSteps ?? 6,
      pdd_nfe: String(state.pddNfe ?? "8"),
      pdd_lora_strength: state.pddLoraStrength ?? 1.0,
      anyflow_file: state.anyflowFile || "",
      anyflow_file_reference: state.anyflowFileReference || "",
      anyflow_strength: state.anyflowStrength ?? 1.0,
      anyflow_steps: state.anyflowSteps ?? 4,
      turbo_mode: state.turboMode || "none",
      // LTX 2.5 Upscale mode
      ltx_unet: state.ltxUnet || "",
      ltx_latent_upscaler: state.ltxLatentUpscaler || "",
      ltx_clip: state.ltxClip || "",
      ltx_vae_video: state.ltxVaeVideo || "",
      ltx_vae_audio: state.ltxVaeAudio || "",
      upscale_model: state.upscaleModel || "",
      recavsr_transformer: state.recavsrTransformer || "",
      recavsr_vae: state.recavsrVae || "",
      relayvsr_unet: state.relayvsrUnet || "",
      relayvsr_vae: state.relayvsrVae || "",
      tao_unet: state.taoUnet || "",
      codec_lora: state.codecLora || "",
      tao_lora: state.taoLora || "",
      tao_upsampler: state.taoUpsampler || "",
      // H3 Face Refine mode
      face_detector: state.faceDetector || "",
      face_fallback_detector: state.faceFallbackDetector || "none",
      face_sam_model: state.faceSamModel || "none",
      face_identity_clip_vision: state.faceIdentityClipVision || "none",
      face_use_custom_model: state.frUseCustomModel ?? false,
      face_unet: state.frUnet || "",
      face_clip: state.frClip || "",
      save_subfolder: state.saveSubfolder || "",
      prompt_suffix: state.promptSuffix || "",
      avg_minutes_per_clip: state.avgMinutesPerClip ?? 13,
      preview_tiny_vae: state.previewTinyVae || "",
      preview_enabled: state.previewEnabled !== false,
      preview_frames: state.previewFrames ?? 8,
      preview_fps: state.previewFps ?? 12,
      preview_max_res: state.previewMaxRes ?? 512,
      preview_quality: state.previewQuality ?? 85,
      ltx_tiny_vae: state.ltxTinyVae || "",
      ltx_llm_prompt: state.ltxLlmPrompt || "",
      ltx_convert_prompt: state.ltxConvertPrompt || "",
      ltx_vision_backend: state.ltxVisionBackend || "native",
      ltx_vision_clip: state.ltxVisionClip || "",
      ltx_vision_or_model: state.ltxVisionOrModel || "",
      ltx_preview_enabled: state.ltxPreviewEnabled ?? true,
      ltx_preview_frames: state.ltxPreviewFrames ?? 8,
      ltx_preview_fps: state.ltxPreviewFps ?? 12,
      ltx_preview_max_res: state.ltxPreviewMaxRes ?? 512,
      ltx_preview_quality: state.ltxPreviewQuality ?? 85,
      turbo_lora_low_vram: state.turboLoraLowVram ?? false,
      sampler: state.sampler || "res_multistep",
      scheduler: state.scheduler || "simple",
      denoise: state.denoise ?? 1.0,
      shift_video: state.shiftVideo ?? 12,
      shift_audio: state.shiftAudio ?? 3,
      use_sage_attn: state.useSageAttn ?? true,
      sage_attn_mode: state.sageAttnMode || "auto",
      use_mem_eff_sage: state.useMemEffSage ?? true,
      use_torch_patch: state.useTorchPatch ?? true,
      fp16_accum: state.fp16Accum ?? true,
      use_ck_attention: state.useCkAttention ?? false,
      ck_attention_backend: state.ckAttentionBackend || "comfy_kitchen",
      use_sla_attention: state.useSlaAttention ?? false,
      sla_sparsity: state.slaSparsity ?? 0.9,
      sla_block_size: state.slaBlockSize || "64",
      sla_min_seq_len: state.slaMinSeqLen ?? 8192,
      sla_dense_last_steps: state.slaDenseLastSteps ?? 0,
      sla_protect_audio: state.slaProtectAudio ?? true,
      fbc_mode: state.fbcMode || "H3 Fast — 0.10 / max 2",
      fbc_threshold: state.fbcThreshold ?? 0.1,
      fbc_start_percent: state.fbcStartPercent ?? 0.1,
      fbc_end_percent: state.fbcEndPercent ?? 0.95,
      ...(hitsSend ? { fbc_max_consecutive_hits: hits } : {}),
      fbc_temporal_guard: state.fbcTemporalGuard ?? false,
      vision_source: state.visionSource || "native",
      native_vision_clip: state.nativeVisionClip || "",
      native_brief_clip: state.nativeBriefClip || "",
      h3_custom_brief_base: state.h3CustomBriefBase || "",
      h3_custom_brief_model: state.h3CustomBriefModel || "",
      h3_custom_brief_ctx: state.h3CustomBriefCtx ?? 0,
      h3_custom_vision_base: state.h3CustomVisionBase || "",
      h3_custom_vision_model: state.h3CustomVisionModel || "",
      h3_custom_vision_ctx: state.h3CustomVisionCtx ?? 0,
      ltx_custom_base: state.ltxCustomBase || "",
      ltx_custom_model: state.ltxCustomModel || "",
      ltx_custom_ctx: state.ltxCustomCtx ?? 0,
      h3_brief_backend: state.h3BriefBackend || "native",
      h3_vision_backend: state.h3VisionBackend || "native",
      h3_or_model_brief: state.h3OrModelBrief || "",
      h3_or_model_vision: state.h3OrModelVision || "",
      h3_llama_vision_model: state.h3LlamaVisionModel || "",
      h3_llama_vision_mmproj: state.h3LlamaVisionMmproj || "",
      h3_llama_brief_model: state.h3LlamaBriefModel || "",
      h3_llama_n_ctx: state.h3LlamaNCtx ?? 16000,
      h3_llama_image_mode: state.h3LlamaImageMode === "batch" ? "batch" : "each",
      h3_llama_max_tokens: state.h3LlamaMaxTokens ?? 4096,
      ltx_llama_model: state.ltxLlamaModel || "",
      ltx_llama_mmproj: state.ltxLlamaMmproj || "",
      filename_prefix: state.filenamePrefix || "MMH3",
      stitch_at_end: state.stitchAtEnd ?? true,
      trim_last_clip: state.trimLastClip ?? false,
      unload_between_clips: state.unloadBetweenClips ?? true,
    }, state);
    const ok = !!(await sent.catch(() => null))?.ok;
    if (ok) saveNote("✓ Saved!", 1500);
    else saveNote("⚠ Not saved — ComfyUI is not answering");
    return ok;
  }

  // re-read the model folders automatically (window focus, reaching a picker) — no click needed
  autoRefreshModels(getModels, () => refreshModels());
  async function refreshModels() {
    try {
      modelData = await getModels();
      ctx.availableModels = modelData;
    } catch {}
    try {
      availability = await getNodeAvailability();
      ctx.availability = availability.available || {};
      ctx.availabilityInfo = availability;
    } catch {}
    renderBody();
  }

  const loadConfig = () => getConfig(state)
    .then((cfg) => {
      // 모델/LoRA 선택값은 서버(ComfyUI 백엔드)가 기준 — 여러 기기/브라우저에서 동일한 값을 보도록
      // 로컬(localStorage) 값보다 서버 값을 우선 적용한다.
      const take = (k: keyof MinimaxState, v: any) => {
        if (v && v !== "none") (state as any)[k] = v;
      };
      take("unetFirstLast", cfg.unet_first_last);
      take("unetReference", cfg.unet_reference);
      take("hiresLastModel", cfg.hires_last_model);
      take("clipName", cfg.clip_name);
      take("vaeVideo", cfg.vae_video);
      take("videoDecoder", cfg.video_decoder);
      take("vaeAudio", cfg.vae_audio);
      take("imgUnetT2i", cfg.img_unet_t2i);
      take("imgUnetRef2i", cfg.img_unet_ref2i);
      take("imgClip", cfg.img_clip);
      take("imgVae", cfg.img_vae);
      take("turboLora", cfg.turbo_lora);
      take("pddFile", cfg.pdd_file);
      take("pddFileReference", cfg.pdd_file_reference);
      // Postprocess keeps its own LoRAs: filled from the saved config once, then they never follow the main ones
      if ((!state.ppH3PddFile || state.ppH3PddFile === "none") && cfg.pdd_file && cfg.pdd_file !== "none") state.ppH3PddFile = cfg.pdd_file;
      if ((!state.ppH3PddFileReference || state.ppH3PddFileReference === "none") && cfg.pdd_file_reference && cfg.pdd_file_reference !== "none") state.ppH3PddFileReference = cfg.pdd_file_reference;
      take("turboLoraReference", cfg.turbo_lora_reference);
      take("slaTurboLora", cfg.sla_turbo_lora);
      if (cfg.sla_turbo_strength != null) state.slaTurboStrength = cfg.sla_turbo_strength;
      if (cfg.sla_turbo_steps != null) state.slaTurboSteps = cfg.sla_turbo_steps;
      if (cfg.pdd_nfe != null) state.pddNfe = String(cfg.pdd_nfe);
      if (cfg.pdd_lora_strength != null) state.pddLoraStrength = cfg.pdd_lora_strength;
      take("anyflowFile", cfg.anyflow_file);
      take("anyflowFileReference", cfg.anyflow_file_reference);
      if (cfg.anyflow_strength != null) state.anyflowStrength = cfg.anyflow_strength;
      if (cfg.anyflow_steps != null) state.anyflowSteps = cfg.anyflow_steps;
      if (cfg.turbo_mode) state.turboMode = cfg.turbo_mode;
      take("ltxUnet", cfg.ltx_unet);
      take("ltxLatentUpscaler", cfg.ltx_latent_upscaler);
      take("ltxClip", cfg.ltx_clip);
      take("ltxVaeVideo", cfg.ltx_vae_video);
      take("ltxVaeAudio", cfg.ltx_vae_audio);
      take("upscaleModel", cfg.upscale_model);
      take("recavsrTransformer", cfg.recavsr_transformer);
      take("recavsrVae", cfg.recavsr_vae);
      take("relayvsrUnet", cfg.relayvsr_unet);
      take("relayvsrVae", cfg.relayvsr_vae);
      take("taoUnet", cfg.tao_unet);
      take("codecLora", cfg.codec_lora);
      take("taoLora", cfg.tao_lora);
      take("taoUpsampler", cfg.tao_upsampler);
      take("faceDetector", cfg.face_detector);
      take("faceFallbackDetector", cfg.face_fallback_detector);
      take("faceSamModel", cfg.face_sam_model);
      take("faceIdentityClipVision", cfg.face_identity_clip_vision);
      if (cfg.face_use_custom_model != null) state.frUseCustomModel = cfg.face_use_custom_model;
      take("frUnet", cfg.face_unet);
      take("frClip", cfg.face_clip);
      take("previewTinyVae", cfg.preview_tiny_vae);
      // a new screen starts with the built-in texts: those are not the user's, so the saved ones win over them
      const builtIn = (v: any, text: string) => !String(v || "").trim() || v === text;
      if (cfg.ltx_llm_prompt && builtIn(state.ltxLlmPrompt, LTX_UPSCALE_LLM_PROMPT)) state.ltxLlmPrompt = cfg.ltx_llm_prompt;
      if (cfg.ltx_convert_prompt && builtIn(state.ltxConvertPrompt, LTX_CONVERT_LLM_PROMPT)) state.ltxConvertPrompt = cfg.ltx_convert_prompt;
      if (cfg.ltx_vision_backend) state.ltxVisionBackend = cfg.ltx_vision_backend;
      take("ltxVisionClip", cfg.ltx_vision_clip);
      if (cfg.ltx_vision_or_model && !String(state.ltxVisionOrModel || "").trim()) state.ltxVisionOrModel = cfg.ltx_vision_or_model;
      if (cfg.turbo_lora_strength != null) state.turboLoraStrength = cfg.turbo_lora_strength;
      if (cfg.prompt_suffix && !state.promptSuffix) state.promptSuffix = cfg.prompt_suffix;
      if (cfg.avg_minutes_per_clip != null) state.avgMinutesPerClip = cfg.avg_minutes_per_clip;
      // 이 아래는 전부 defaultState()에 이미 기본값이 있는(never-empty) 필드라 take()의
      // "로컬이 비어있을 때만" 조건이 절대 안 걸린다 — avg_minutes_per_clip과 같은 이유로
      // 여기서도 그냥 무조건 덮어쓴다(이 블록 자체가 세션당 한 번, 사용자가 뭘 만지기 전에만 실행됨).
      if (cfg.preview_enabled != null) state.previewEnabled = cfg.preview_enabled;
      if (cfg.preview_frames != null) state.previewFrames = cfg.preview_frames;
      if (cfg.preview_fps != null) state.previewFps = cfg.preview_fps;
      if (cfg.preview_max_res != null) state.previewMaxRes = cfg.preview_max_res;
      if (cfg.preview_quality != null) state.previewQuality = cfg.preview_quality;
      if (cfg.ltx_tiny_vae) state.ltxTinyVae = cfg.ltx_tiny_vae;
      if (cfg.ltx_preview_enabled != null) state.ltxPreviewEnabled = cfg.ltx_preview_enabled;
      if (cfg.ltx_preview_frames != null) state.ltxPreviewFrames = cfg.ltx_preview_frames;
      if (cfg.ltx_preview_fps != null) state.ltxPreviewFps = cfg.ltx_preview_fps;
      if (cfg.ltx_preview_max_res != null) state.ltxPreviewMaxRes = cfg.ltx_preview_max_res;
      if (cfg.ltx_preview_quality != null) state.ltxPreviewQuality = cfg.ltx_preview_quality;
      if (cfg.turbo_lora_low_vram != null) state.turboLoraLowVram = cfg.turbo_lora_low_vram;
      if (cfg.sampler) state.sampler = cfg.sampler;
      if (cfg.scheduler) state.scheduler = cfg.scheduler;
      if (cfg.denoise != null) state.denoise = cfg.denoise;
      if (cfg.shift_video != null) state.shiftVideo = cfg.shift_video;
      if (cfg.shift_audio != null) state.shiftAudio = cfg.shift_audio;
      if (cfg.use_sage_attn != null) state.useSageAttn = cfg.use_sage_attn;
      if (cfg.sage_attn_mode) state.sageAttnMode = cfg.sage_attn_mode;
      if (cfg.use_mem_eff_sage != null) state.useMemEffSage = cfg.use_mem_eff_sage;
      if (cfg.use_torch_patch != null) state.useTorchPatch = cfg.use_torch_patch;
      if (cfg.fp16_accum != null) state.fp16Accum = cfg.fp16_accum;
      if (cfg.use_ck_attention != null) state.useCkAttention = cfg.use_ck_attention;
      if (cfg.ck_attention_backend) state.ckAttentionBackend = cfg.ck_attention_backend;
      if (cfg.use_sla_attention != null) state.useSlaAttention = cfg.use_sla_attention;
      if (cfg.sla_sparsity != null) state.slaSparsity = cfg.sla_sparsity;
      if (cfg.sla_block_size) state.slaBlockSize = cfg.sla_block_size;
      if (cfg.sla_min_seq_len != null) state.slaMinSeqLen = cfg.sla_min_seq_len;
      if (cfg.sla_dense_last_steps != null) state.slaDenseLastSteps = cfg.sla_dense_last_steps;
      if (cfg.sla_protect_audio != null) state.slaProtectAudio = cfg.sla_protect_audio;
      if (cfg.fbc_mode) state.fbcMode = cfg.fbc_mode;
      if (cfg.fbc_threshold != null) state.fbcThreshold = cfg.fbc_threshold;
      if (cfg.fbc_start_percent != null) state.fbcStartPercent = cfg.fbc_start_percent;
      if (cfg.fbc_end_percent != null) state.fbcEndPercent = cfg.fbc_end_percent;
      if (cfg.fbc_max_consecutive_hits != null) state.fbcMaxConsecutiveHits = hitsStored = cfg.fbc_max_consecutive_hits;
      if (cfg.fbc_temporal_guard != null) state.fbcTemporalGuard = cfg.fbc_temporal_guard;
      // Image Generator Turbo (T2I/Ref2I) + Character Sheet Post finish — remembered
      // install-wide defaults, seeded here so a fresh node/browser instance inherits them
      // (node parity: ui_app_settings_minimax.js's seed-on-mount block, node commit 1ccf315).
      if (cfg.img_steps != null) state.imgSteps = cfg.img_steps;
      if (cfg.img_turbo_on != null) state.imgTurboOn = cfg.img_turbo_on;
      take("imgTurboLoraT2i", cfg.img_turbo_lora_t2i);
      take("imgTurboLoraRef2i", cfg.img_turbo_lora_ref2i);
      if (cfg.img_turbo_lora_strength != null) state.imgTurboLoraStrength = cfg.img_turbo_lora_strength;
      if (cfg.charsheet_deblur) state.charSheetDeblur = cfg.charsheet_deblur;
      if (cfg.charsheet_rtx_vsr != null) state.charSheetRtxVsr = cfg.charsheet_rtx_vsr;
      if (cfg.charsheet_rtx_supersample != null) state.charSheetRtxSupersample = cfg.charsheet_rtx_supersample;
      if (cfg.charsheet_use_latent_upscale != null) state.charSheetUseLatentUpscale = cfg.charsheet_use_latent_upscale;
      if (cfg.charsheet_first_pass_ratio != null) state.charSheetFirstPassRatio = cfg.charsheet_first_pass_ratio;
      if (cfg.charsheet_system_prompt && !state.charSheetSystemPrompt) state.charSheetSystemPrompt = cfg.charsheet_system_prompt;
      if (state.charSheetSecondPassSteps == null && cfg.charsheet_second_pass_steps != null) state.charSheetSecondPassSteps = cfg.charsheet_second_pass_steps;
      if (cfg.charsheet_save_each_frames != null) state.charSheetSaveEachFrames = cfg.charsheet_save_each_frames;
      if (cfg.charsheet_max_size != null) state.charSheetMaxSize = cfg.charsheet_max_size;
      // vision_source ignored on load — Ollama removed, always native regardless of what a
      // config saved before this change says.
      if (cfg.native_vision_clip) state.nativeVisionClip = cfg.native_vision_clip;
      if (cfg.native_brief_clip) state.nativeBriefClip = cfg.native_brief_clip;
      if (cfg.h3_custom_brief_base) state.h3CustomBriefBase = cfg.h3_custom_brief_base;
      if (cfg.h3_custom_brief_model) state.h3CustomBriefModel = cfg.h3_custom_brief_model;
      if (cfg.h3_custom_brief_ctx != null) state.h3CustomBriefCtx = cfg.h3_custom_brief_ctx;
      if (cfg.h3_custom_vision_base) state.h3CustomVisionBase = cfg.h3_custom_vision_base;
      if (cfg.h3_custom_vision_model) state.h3CustomVisionModel = cfg.h3_custom_vision_model;
      if (cfg.h3_custom_vision_ctx != null) state.h3CustomVisionCtx = cfg.h3_custom_vision_ctx;
      if (cfg.ltx_custom_base) state.ltxCustomBase = cfg.ltx_custom_base;
      if (cfg.ltx_custom_model) state.ltxCustomModel = cfg.ltx_custom_model;
      if (cfg.ltx_custom_ctx != null) state.ltxCustomCtx = cfg.ltx_custom_ctx;
      // per-role backend: new keys, fall back to the pre-split h3_llm_backend (node migrates too)
      if (cfg.h3_brief_backend || cfg.h3_llm_backend) state.h3BriefBackend = (cfg.h3_brief_backend || cfg.h3_llm_backend)!;
      if (cfg.h3_vision_backend || cfg.h3_llm_backend) state.h3VisionBackend = (cfg.h3_vision_backend || cfg.h3_llm_backend)!;
      // brief model: new key, fall back to the pre-split h3_or_model (node migrates it too)
      if (cfg.h3_or_model_brief || cfg.h3_or_model) state.h3OrModelBrief = (cfg.h3_or_model_brief || cfg.h3_or_model)!;
      if (cfg.h3_or_model_vision) state.h3OrModelVision = cfg.h3_or_model_vision;
      if (cfg.h3_llama_vision_model) state.h3LlamaVisionModel = cfg.h3_llama_vision_model;
      if (cfg.h3_llama_vision_mmproj) state.h3LlamaVisionMmproj = cfg.h3_llama_vision_mmproj;
      if (cfg.h3_llama_brief_model) state.h3LlamaBriefModel = cfg.h3_llama_brief_model;
      if (cfg.h3_llama_n_ctx != null) state.h3LlamaNCtx = cfg.h3_llama_n_ctx;
      if (cfg.h3_llama_image_mode) state.h3LlamaImageMode = cfg.h3_llama_image_mode === "batch" ? "batch" : "each";
      if (cfg.h3_llama_max_tokens != null) state.h3LlamaMaxTokens = cfg.h3_llama_max_tokens;
      if (cfg.ltx_llama_model) state.ltxLlamaModel = cfg.ltx_llama_model;
      if (cfg.ltx_llama_mmproj) state.ltxLlamaMmproj = cfg.ltx_llama_mmproj;
      // save_subfolder round-trips through the config route but had no load-side read at
      // all — the field only ever showed what pathIn.value already held client-side, so a
      // saved folder silently reset to the default on the next session/device.
      if (cfg.save_subfolder && !state.saveSubfolder) state.saveSubfolder = cfg.save_subfolder;
      if (cfg.filename_prefix) state.filenamePrefix = cfg.filename_prefix;
      if (cfg.stitch_at_end != null) state.stitchAtEnd = cfg.stitch_at_end;
      if (cfg.trim_last_clip != null) state.trimLastClip = cfg.trim_last_clip;
      if (cfg.unload_between_clips != null) state.unloadBetweenClips = cfg.unload_between_clips;
      ctx.persist();
      ctx.refreshPlan?.();
      ctx.refreshModes?.();
    });
  loadConfig().catch(() => { ctx.refreshPlan?.(); ctx.refreshModes?.(); }).finally(refreshModels);

  renderTabs();
  renderBody();

  // The Brief / Vision part of Save All, written on its own — the Prompt Edit popup saves
  // each pick right away instead of waiting for Save All.
  async function saveLlmConfig() {
    if (await readFirst()) return;
    saveConfig({
      native_vision_clip: state.nativeVisionClip || "",
      native_brief_clip: state.nativeBriefClip || "",
      h3_custom_brief_base: state.h3CustomBriefBase || "",
      h3_custom_brief_model: state.h3CustomBriefModel || "",
      h3_custom_brief_ctx: state.h3CustomBriefCtx ?? 0,
      h3_custom_vision_base: state.h3CustomVisionBase || "",
      h3_custom_vision_model: state.h3CustomVisionModel || "",
      h3_custom_vision_ctx: state.h3CustomVisionCtx ?? 0,
      ltx_custom_base: state.ltxCustomBase || "",
      ltx_custom_model: state.ltxCustomModel || "",
      ltx_custom_ctx: state.ltxCustomCtx ?? 0,
      h3_brief_backend: state.h3BriefBackend || "native",
      h3_vision_backend: state.h3VisionBackend || "native",
      h3_or_model_brief: state.h3OrModelBrief || "",
      h3_or_model_vision: state.h3OrModelVision || "",
      h3_llama_vision_model: state.h3LlamaVisionModel || "",
      h3_llama_vision_mmproj: state.h3LlamaVisionMmproj || "",
      h3_llama_brief_model: state.h3LlamaBriefModel || "",
      h3_llama_n_ctx: state.h3LlamaNCtx ?? 16000,
      h3_llama_image_mode: state.h3LlamaImageMode === "batch" ? "batch" : "each",
      h3_llama_max_tokens: state.h3LlamaMaxTokens ?? 4096,
    }, state).catch(() => {});
  }

  // Popup with the same Brief / Vision pickers as Settings -> LLM Setting. `onChange` runs
  // after every pick and on close, so the caller can refresh what it shows.
  function openLlmQuick(onChange?: () => void) {
    const dlg = el("div", { style: {
      position: "fixed", inset: "0", zIndex: "100000", background: "rgba(0,0,0,0.75)",
      display: "flex", alignItems: "center", justifyContent: "center",
    } });
    const box = el("div", { style: {
      background: C.bg1, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "14px",
      width: "min(640px, 94vw)", maxHeight: "88vh", overflowY: "auto", boxSizing: "border-box",
      display: "flex", flexDirection: "column", gap: "10px", boxShadow: "0 10px 40px rgba(0,0,0,0.6)",
    } });
    const close = () => { quickChanged = null; dlg.remove(); onChange?.(); };
    const head = el("div", { style: { display: "flex", alignItems: "center", gap: "8px" } });
    head.appendChild(el("div", { text: "LLM Setting — Brief / Vision", style: { color: "#fff", fontSize: "14px", fontWeight: "700", flex: "1" } }));
    head.appendChild(button("Close", close, "danger"));
    const body = el("div", { style: { display: "flex", flexDirection: "column", gap: "10px" } });
    box.append(head, body, el("div", {
      text: "Same settings as Settings → LLM Setting. Each change applies to Prompt Edit right away and is saved.",
      style: { fontSize: "10px", color: C.muted, lineHeight: "1.5" } }));
    dlg.appendChild(box);
    dlg.addEventListener("mousedown", (e) => { if (e.target === dlg) close(); });
    document.body.appendChild(dlg);
    quickChanged = () => { saveLlmConfig(); onChange?.(); };
    // The option lists are only loaded once Settings has been opened.
    refreshModels().finally(() => renderModelPickers(body, true));
    watchLLMModels(body, () => { redrawPickers(body, true); });   // new files appear by themselves
  }

  return {
    el: ov,
    openLlmQuick,
    show() {
      ov.style.display = "flex";
      renderTabs();
      refreshModels();
      renderBody();
    },
    /** Opens the overlay straight on the Image LLM section (the Image Generator's Prompt Edit popup's settings button). */
    openImageLlmSettings() {
      ov.style.display = "flex";
      activeTab = "Image LLM";
      renderTabs();
      refreshModels();
      renderBody();
    },
    hide() {
      ov.style.display = "none";
    },
  };
}
