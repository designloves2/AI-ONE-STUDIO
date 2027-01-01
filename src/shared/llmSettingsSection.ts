// llmSettingsSection.ts — the image tools' "LLM — Prompt Write / Prompt Enhance" settings section:
// the Prompt Enhance block (role text) and the Image → Prompt Write block (role vision), each with
// Backend [Local GGUF, ComfyUI Native, OpenRouter, Connect Custom] + its fields, then the advanced row
// (GPU layers, n_ctx, max tokens, temperature, seed). Reads/writes the shared settings object, which
// lives on the SERVER (/tj_shared/llm_settings — see llmSettingsStore.ts), so the values equal the ones
// every image tool's popup uses. Port of the node's web/shared/llm_panel.js mountLLMSettingsSection.
import { mountNativeLLMOptions, loadNativeLLMOpts } from "./nativeLlmOpts";
import { thinkingRow } from "./thinkingSetting";
import { basaltRow } from "./basaltSetting";
import { C } from "../identity";
import { createLlmBackendGroup } from "./llmBackendPanel";
import { loadLLMSettings, saveLLMSettings, trackLLM, llmSynced, whenLLMSynced } from "./llmSettingsStore";
import { fillModelSelect, ggufModels, llmModels, watchLLMModels, type LlmModelLists } from "./llmModels";

function selectEl(options: string[], value: string, onChange: (v: string) => void) {
  const s = document.createElement("select");
  Object.assign(s.style, { background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "4px", padding: "4px 6px", fontSize: "11px", width: "100%" });
  options.forEach((o) => { const op = document.createElement("option"); op.value = o; op.textContent = o; if (o === value) op.selected = true; s.appendChild(op); });
  s.addEventListener("change", () => onChange(s.value));
  return s;
}
function labelRow(text: string, control: HTMLElement) {
  const w = document.createElement("div");
  Object.assign(w.style, { display: "flex", flexDirection: "column", gap: "2px" });
  const l = document.createElement("div");
  l.textContent = text;
  Object.assign(l.style, { color: C.muted, fontSize: "10px", textTransform: "uppercase", letterSpacing: "0.04em" });
  w.append(l, control);
  return w;
}
function numberInput(value: number, min: number, max: number, step: number, onChange: (v: number) => void) {
  const i = document.createElement("input");
  i.type = "number"; i.min = String(min); i.max = String(max); i.step = String(step); i.value = String(value);
  Object.assign(i.style, { background: C.bg2, color: C.text, border: `1px solid ${C.border}`, borderRadius: "4px", padding: "4px 6px", fontSize: "11px", width: "100%", boxSizing: "border-box" });
  i.addEventListener("input", () => { const v = parseFloat(i.value); if (!isNaN(v)) onChange(v); });
  return i;
}
function populate(sel: HTMLSelectElement, opts: string[], current: string) {
  sel.innerHTML = "";
  opts.forEach((m) => { const o = document.createElement("option"); o.value = m; o.textContent = m; if (m === current) o.selected = true; sel.appendChild(o); });
}

// Every tool builds its own settings window once, but the LLM settings are one set for all of them. So a panel that
// comes back into view after the settings changed elsewhere is built again, instead of showing the old values.
const settingsSig = () => JSON.stringify([loadLLMSettings(), loadNativeLLMOpts()]);
export function mountLLMSettingsSection(host: HTMLElement, opts: { visionSame?: boolean } = {}): void {
  let el = buildLLMSettingsSection(opts), built = settingsSig(), shown = false;
  host.appendChild(el);
  const seen = new IntersectionObserver((entries) => {
    const now = entries[entries.length - 1].isIntersecting;
    if (now && !shown && settingsSig() !== built) {
      const next = buildLLMSettingsSection(opts);
      el.replaceWith(next);
      seen.unobserve(el); seen.observe(next);
      el = next; built = settingsSig(); shown = false;
      return;
    }
    shown = now;
  });
  seen.observe(el);
  // built before the server's settings arrived: build it again with the real ones
  if (!llmSynced()) whenLLMSynced.then(() => {
    if (settingsSig() === built) return;
    const next = buildLLMSettingsSection(opts);
    el.replaceWith(next);
    seen.unobserve(el); seen.observe(next);
    el = next; built = settingsSig(); shown = false;
  });
}

function buildLLMSettingsSection(opts: { visionSame?: boolean }): HTMLElement {
  const cfg = loadLLMSettings();
  const llm: any = trackLLM({
    backend_text: cfg.backend_text || cfg.backend || "custom",
    backend_vision: cfg.backend_vision || cfg.backend || "custom",
    or_model: cfg.or_model_text || cfg.or_model || "",
    or_model_vision: cfg.or_model_vision || cfg.or_model || "",
    custom_base_text: cfg.custom_base_text || "", custom_model_text: cfg.custom_model_text || "", custom_ctx_text: cfg.custom_ctx_text ?? 0,
    custom_base_vision: cfg.custom_base_vision || "", custom_model_vision: cfg.custom_model_vision || "", custom_ctx_vision: cfg.custom_ctx_vision ?? 0,
    gguf_model: cfg.gguf_model || "",
    mmproj_file: cfg.mmproj_file || "none",
    text_encoder_name: cfg.text_encoder_name || "",
    clip_loader_type: cfg.clip_loader_type || "Auto",
    vision_task: cfg.vision_task || "Caption + Format (apply model_format below)",
    model_format: cfg.model_format || "Universal Natural Language",
    aesthetic: cfg.aesthetic || "None (no aesthetic injection)",
    extra_instructions: cfg.extra_instructions || "",
    n_gpu_layers: cfg.n_gpu_layers ?? -1,
    n_ctx: cfg.n_ctx ?? 16000,
    max_tokens: cfg.max_tokens ?? 1000,
    temperature: cfg.temperature ?? 0.7,
    seed: cfg.seed ?? 0,
  });
  const saveLLM = () => saveLLMSettings(llm);

  const wrap = document.createElement("div");
  Object.assign(wrap.style, { display: "flex", flexDirection: "column", gap: "10px" });
  const title = document.createElement("div");
  title.textContent = "LLM — Prompt Write / Prompt Enhance";
  Object.assign(title.style, { color: "#fff", fontSize: "13px", fontWeight: "700" });
  wrap.appendChild(title);
  const body = document.createElement("div");
  Object.assign(body.style, { display: "flex", flexDirection: "column", gap: "10px" });
  wrap.appendChild(body);

  let updateAdvVisibility = () => {};
  let syncVisionSame = () => {};
  const group = createLlmBackendGroup(llm, saveLLM, () => { updateAdvVisibility(); syncVisionSame(); });
  const enhBlock = group.makeBlock("text");
  const i2pBlock = group.makeBlock("vision");
  // Local GGUF rows (the shared block leaves `localOnly` for the caller): text role needs the GGUF model,
  // vision role also needs mmproj.
  const ggufText = selectEl([llm.gguf_model || "Loading…"], llm.gguf_model || "", (v) => { llm.gguf_model = v; saveLLM(); ggufVision.value = v; });
  const rowGgufText = labelRow("GGUF Model", ggufText);
  enhBlock.localOnly.push(rowGgufText);
  enhBlock.el.insertBefore(rowGgufText, enhBlock.el.firstChild!.nextSibling);
  const ggufVision = selectEl([llm.gguf_model || "Loading…"], llm.gguf_model || "", (v) => { llm.gguf_model = v; saveLLM(); ggufText.value = v; });
  const mmprojSel = selectEl([llm.mmproj_file || "none"], llm.mmproj_file || "none", (v) => { llm.mmproj_file = v; saveLLM(); });
  const rowGgufVision = labelRow("GGUF Model", ggufVision);
  const rowMmproj = labelRow("mmproj", mmprojSel);
  i2pBlock.localOnly.push(rowGgufVision, rowMmproj);
  i2pBlock.el.insertBefore(rowMmproj, i2pBlock.el.firstChild!.nextSibling);
  i2pBlock.el.insertBefore(rowGgufVision, i2pBlock.el.firstChild!.nextSibling);
  enhBlock.syncFromState();
  i2pBlock.syncFromState();
  body.append(enhBlock.el);
  // visionSame (only MiniMax H3 passes it): one model for both, or a separate vision model that reads the picture first
  if (opts.visionSame) {
    const row = document.createElement("label");
    Object.assign(row.style, { display: "flex", alignItems: "center", gap: "6px", color: "#ddd", fontSize: "11px", cursor: "pointer" });
    const chk = document.createElement("input");
    chk.type = "checkbox"; chk.checked = cfg.vision_same_as_prompt === true;
    const note = document.createElement("div");
    Object.assign(note.style, { color: "#9a9a9a", fontSize: "11px", lineHeight: "1.5" });
    row.append(chk, document.createTextNode("비전도 프롬프트와 같은 모델 사용 (MiniMax H3 이미지)"));
    syncVisionSame = () => {
      note.textContent = chk.checked ? "이미지가 있으면 위의 Prompt Enhance 모델이 이미지와 글을 함께 처리합니다. 이미지를 읽을 수 있는 모델이어야 합니다."
        : "아래 비전 모델이 이미지를 먼저 분석하고, 그 글로 위의 Prompt Enhance 모델이 프롬프트를 씁니다.";
      // a local backend still needs the vision block: the mmproj file is chosen there
      const api = llm.backend_text === "openrouter" || llm.backend_text === "custom";
      i2pBlock.el.style.display = chk.checked && api ? "none" : "flex";
    };
    chk.addEventListener("change", () => { llm.vision_same_as_prompt = chk.checked; saveLLM(); syncVisionSame(); });
    body.append(row, note);
  }
  body.appendChild(i2pBlock.el);
  syncVisionSame();

  body.appendChild(thinkingRow(() => (["text", "vision"] as const).map((r) => (llm[`backend_${r}`] === "openrouter"
    ? { backend: "openrouter", model: r === "vision" ? llm.or_model_vision : llm.or_model }
    : { backend: llm[`backend_${r}`], role: r === "vision" ? "img_i2p" : "img_enhance", base_url: llm[`custom_base_${r}`], model: llm[`custom_model_${r}`] }))));
  body.appendChild(basaltRow());

  const advRow = document.createElement("div");
  Object.assign(advRow.style, { display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr", gap: "6px" });
  advRow.append(
    labelRow("GPU Layers", numberInput(llm.n_gpu_layers, -1, 999, 1, (v) => { llm.n_gpu_layers = v; saveLLM(); })),
    labelRow("Context (n_ctx)", numberInput(llm.n_ctx, 512, 32768, 512, (v) => { llm.n_ctx = v; saveLLM(); })),
    labelRow("Max Tokens", numberInput(llm.max_tokens, 50, 4096, 50, (v) => { llm.max_tokens = v; saveLLM(); })),
    labelRow("Temperature", numberInput(llm.temperature, 0, 2, 0.05, (v) => { llm.temperature = v; saveLLM(); })),
    labelRow("Seed", numberInput(llm.seed, 0, 999999999, 1, (v) => { llm.seed = v; saveLLM(); })),
  );
  body.appendChild(advRow);
  const nativeBox = mountNativeLLMOptions(null);   // ComfyUI native Generate Text details
  body.appendChild(nativeBox);
  // GGUF row only when a role uses Local GGUF; the native block only when a role uses ComfyUI Native
  updateAdvVisibility = () => {
    const bs = [llm.backend_text || llm.backend || "custom", llm.backend_vision || llm.backend || "custom"];
    advRow.style.display = bs.some((b: string) => b !== "comfy" && b !== "openrouter" && b !== "custom") ? "grid" : "none";
    nativeBox.style.display = bs.includes("comfy") ? "flex" : "none";
  };
  updateAdvVisibility();

  const fillLocalModels = (d: LlmModelLists) => {
    group.fillTextEncodersAll(d.text_encoders || [], d.clip_loader_types || []);
    [ggufText, ggufVision].forEach((sel) => fillModelSelect(sel, ggufModels(d.gguf), llm.gguf_model));
    if (d.mmproj?.length) populate(mmprojSel, ["none", ...d.mmproj.filter((m: string) => m !== "none")], llm.mmproj_file || "none");
  };
  watchLLMModels(wrap, (d) => { if (d.ok) { group.setLocalMissing(false); fillLocalModels(d); } });

  llmModels().then((d) => {
    if (!d.ok && !d.error) return;   // no answer yet (server busy): watchLLMModels fills the lists when they arrive
    if (llmSynced()) {
      if (d.or_model_text && !llm.or_model) { llm.or_model = d.or_model_text; saveLLM(); }
      if (d.or_model_vision && !llm.or_model_vision) { llm.or_model_vision = d.or_model_vision; saveLLM(); }
    }
    const orModels: string[] = Array.isArray(d.or_models) ? d.or_models : [];
    group.setLocalMissing(!d.ok);   // the chosen backend stays as it is; the note says what is missing
    group.fillAll(orModels, d.openrouter_key_hint || "");
    syncVisionSame();
    fillLocalModels(d);
  }).catch(() => {});

  return wrap;
}
