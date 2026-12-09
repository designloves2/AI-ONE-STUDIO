// RunningHub model search for a computer with no ComfyUI (node SPEC_RELAY_RH_MODEL_SEARCH.md): UNet and LoRA are searched
// on RunningHub (a modal, only on the button / Enter: about 20 searches a minute); text encoder and VAE cannot be searched there,
// so they get a filter over the names this app knows plus free typing. Picking adds the name to the RunningHub file names.
import { isCloud, modeKnown } from "./cloudMode";
import { rhOn } from "./rhScreen";
import { viewListener } from "./viewScope";
import { searchableSelect, type SearchableSelectHandle } from "./ui";

export type RhModelKind = "UNET" | "LORA" | "TEXT" | "VAE" | "CKPT";
const LIST: Record<RhModelKind, string> = { UNET: "diffusion_models", LORA: "loras", TEXT: "text_encoders", VAE: "vaes", CKPT: "checkpoints" };

const css = (e: HTMLElement, s: string) => { e.style.cssText = s; return e; };
const div = (s: string, text = "") => { const d = document.createElement("div"); d.textContent = text; return css(d, s); };
const field = "background:#111;color:#ddd;border:1px solid #444;border-radius:6px;padding:6px 8px;font-size:12px;box-sizing:border-box";
const btn = (text: string, onClick: () => void): HTMLButtonElement => {
  const b = Object.assign(document.createElement("button"), { textContent: text, type: "button", onclick: onClick });
  css(b, "background:#2a2a2a;color:#ddd;border:1px solid #444;border-radius:6px;padding:6px 12px;cursor:pointer;font-size:12px;flex-shrink:0");
  return b;
};

/** the name becomes choosable for RunningHub runs (the server only sends names it knows). `verify`: ask RunningHub (free)
 *  whether a typed name exists; returns "" when it does, else why not. */
export const rhActive = () => isCloud() || rhOn();
/** with a local ComfyUI the node pack answers (its own key); without one this app's server does */
const SEARCH = () => (isCloud() ? "/aos/cloud/models/search" : "/tj_studio_one/runninghub/search");
async function remember(kind: RhModelKind, name: string, verify = false): Promise<string> {
  if (!isCloud()) {
    if (!verify) return "";
    const r = await (await fetch(`/tj_studio_one/runninghub/exists?name=${encodeURIComponent(name)}`)).json().catch(() => ({}));
    return r.ok === false ? `확인하지 못했습니다: ${r.error || ""}` : r.exists === false ? "RunningHub에 없는 이름입니다." : "";
  }
  const d = await (await fetch("/aos/cloud/files")).json();
  const names: Record<string, string[]> = { ...(d.names || {}) };
  const key = LIST[kind];
  if (!(names[key] || []).includes(name)) names[key] = [...(names[key] || []), name];
  const r = await (await fetch("/aos/cloud/files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ names, ...(verify ? { check: true } : {}) }) })).json();
  if (!verify) return "";
  const t = (r.check?.typed || []).find((x: any) => x.name === name);
  if (!r.check?.ok) return `확인하지 못했습니다: ${r.check?.error || r.error || ""}`;
  return t?.found === false ? "RunningHub에 없는 이름입니다." : "";
}

function modal(title: string, sub: string) {
  const back = css(document.createElement("div"), "position:fixed;inset:0;z-index:100200;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;padding:12px");
  const box = css(document.createElement("div"), "width:min(640px,100%);max-height:88vh;overflow:auto;background:#1a1a1a;border:1px solid #555;border-radius:10px;padding:14px;color:#ddd;font-size:12px;display:flex;flex-direction:column;gap:8px");
  const close = () => { back.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  back.onpointerdown = (e) => { if (e.target === back) close(); };
  const head = div("display:flex;justify-content:space-between;align-items:center");
  head.append(div("font-weight:700;font-size:14px", title), btn("✕", close));
  box.append(head, div("opacity:.7", sub));
  back.append(box);
  document.body.append(back);
  return { box, close };
}

/** one modal for every picker (node spec): type select, search on button / Enter / type change, name list for VAE / text encoder */
type Type = "UNET" | "LORA" | "CHECKPOINT" | "GGUF" | "LIST";
const TYPE_LABEL: [Type, string][] = [["UNET", "UNet"], ["LORA", "LoRA"], ["CHECKPOINT", "Checkpoint"], ["GGUF", "GGUF"], ["LIST", "VAE / 텍스트 인코더"]];
async function pickerModal(first: Type, known: string[], remember: (type: Type, name: string, verify?: boolean) => Promise<string>, pick: (name: string) => void) {
  const { box, close } = modal("RunningHub 모델 고르기", "RunningHub에 공개된 항목을 찾습니다. 직접 올린 비공개 파일은 나오지 않을 수 있습니다. VAE / 텍스트 인코더는 검색이 안 돼서 앱이 아는 이름에서 찾고, 다른 이름은 직접 입력합니다.");
  const type = document.createElement("select");
  css(type, field);
  for (const [v, l] of TYPE_LABEL) type.append(new Option(l, v));
  type.value = first;
  const input = Object.assign(document.createElement("input"), { type: "text", placeholder: "이름 (예: qwen, turbo)" });
  css(input, field + ";flex:1");
  const go = btn("🔍 검색", () => run(1));
  const bar = div("display:flex;gap:6px");
  bar.append(type, input, go);
  const total = div("opacity:.6;font-size:11px");
  const list = div("display:flex;flex-direction:column;gap:6px");
  const more = btn("더 보기", () => run(page + 1));
  more.style.display = "none";
  box.append(bar, total, list, more);
  const missing = new Set<string>(((await (await fetch("/aos/cloud/files")).json().catch(() => ({}))).missing) || []);
  let page = 1, ticket = 0;   // a newer search wins; an older answer arriving late is dropped (never the other way round)
  const choose = async (n: string, t: Type, typed = false) => {
    if (typed) {
      total.style.color = "#ffb347"; total.textContent = "RunningHub에 있는지 확인한 뒤 사용합니다…";
      const why = await remember(t, n, true).catch((e) => String(e));
      if (why) { total.textContent = why; return; }
    } else await remember(t, n).catch(() => "");
    pick(n); close();
  };
  const run = async (n: number) => {
    page = n;
    if (type.value === "LIST") {
      const q = input.value.trim().toLowerCase();
      const names = [...new Set(known.filter((x) => x && x !== "none"))].sort((a, b) => a.localeCompare(b)).filter((x) => !q || x.toLowerCase().includes(q));
      list.replaceChildren(); more.style.display = "none"; total.textContent = `${names.length}개`;
      if (!names.length) list.append(div("padding:8px", "찾은 파일이 없습니다."));
      for (const x of names) { const b = btn(missing.has(x) ? `${x} — RunningHub에 없음` : x, () => choose(x, "LIST")); b.disabled = missing.has(x); b.style.textAlign = "left"; list.append(b); }
      if (q && !names.some((x) => x.toLowerCase() === q)) { const b = btn(`직접 입력: ${input.value.trim()}`, () => choose(input.value.trim(), "LIST", true)); b.style.textAlign = "left"; list.append(b); }
      return;
    }
    const mine = ++ticket;
    go.textContent = "찾는 중…";
    try {
      const r = await (await fetch(`${SEARCH()}?type=${type.value}&q=${encodeURIComponent(input.value)}&page=${n}`)).json();
      if (mine !== ticket) return;
      if (!r.ok) { total.textContent = r.error; total.style.color = "#ffb347"; return; }
      total.style.color = ""; total.textContent = `${r.total}개`;
      if (n === 1) list.replaceChildren();
      if (!r.items.length && n === 1) list.append(div("padding:8px", "찾은 항목이 없습니다."));
      for (const m of r.items) {
        const row = document.createElement("button");
        css(row, "display:flex;gap:10px;text-align:left;background:#222;color:#ddd;border:1px solid #444;border-radius:8px;padding:8px;cursor:pointer");
        row.disabled = !m.file;
        const img = Object.assign(document.createElement("img"), { loading: "lazy", referrerPolicy: "no-referrer", src: m.thumb || "" });
        css(img, "width:56px;height:56px;border-radius:8px;object-fit:cover;background:#333;flex-shrink:0");
        const text = div("min-width:0;overflow-wrap:anywhere");
        text.append(div("font-weight:700", m.name), div("", m.file), div("opacity:.6;font-size:11px", [m.base, m.words ? `· 트리거: ${m.words}` : ""].filter(Boolean).join(" ")));
        row.append(img, text);
        row.onclick = () => choose(m.file, type.value as Type);
        list.append(row);
      }
      more.style.display = r.hasNext ? "" : "none";
    } catch (e) { total.textContent = String(e); }
    finally { if (mine === ticket) go.textContent = "🔍 검색"; }
  };
  type.onchange = () => { list.replaceChildren(); more.style.display = "none"; run(1); };
  input.onkeydown = (e) => { if (e.key === "Enter") { if (type.value === "LIST" && input.value.trim()) choose(input.value.trim(), "LIST", true); else run(1); } };
  input.oninput = () => { if (type.value === "LIST") run(1); };
  input.focus();
  run(1);
}

// Same method as the node (web/shared/rh_models.js): every model file box keeps {local, rh} under "<tool>:<index of the box>"
// and the value is swapped the moment the backend changes. Nothing is applied at load (the setting already holds its value).
const FILE = /\.(safetensors|pth|pt|ckpt|gguf)$/i;
const MEM = "tj_rh_model_mem";
const memGet = (): Record<string, { local?: string; rh?: string }> => { try { return JSON.parse(localStorage.getItem(MEM) || "{}"); } catch { return {}; } };
const memSet = (m: Record<string, unknown>) => { try { localStorage.setItem(MEM, JSON.stringify(m)); } catch { /* full */ } };
const memKey = (select: HTMLSelectElement) => {
  const root = select.closest("[data-tj-node]") as HTMLElement | null;
  const scope: ParentNode = root ?? document;
  const all = [...scope.querySelectorAll("select")].filter((x) => [...x.options].some((o) => FILE.test(o.value)));
  return (root?.dataset.tjNode || location.hash.replace(/^#/, "") || "app") + ":" + all.indexOf(select);
};
const memRemember = (select: HTMLSelectElement, mode: string, value: string) => { const m = memGet(), k = memKey(select); (m[k] = m[k] || {})[mode as "local"] = value; memSet(m); };

/** applyRhMemory is kept for the screens that call it; the swap now happens in addRhSearch like the node */
export function applyRhMemory(_state: Record<string, any>, _ids: Record<string, string>, _save?: () => void): Promise<boolean> { return Promise.resolve(false); }

/** node swapMode for one box: remembers {local, rh} per box and swaps them when the backend changes. Returns `put`. */
function trackMode(h: SearchableSelectHandle, onPick: (name: string) => void) {
  const sel = () => h.el.querySelector("select") as HTMLSelectElement | null;
  const put = (n: string, restoring: boolean) => {
    const s = sel();
    if (s && !restoring) { const m = memGet()[memKey(s)] || {}; if (!m.local) memRemember(s, "local", s.value); }
    h.addOption(n); h.setValue(n); onPick(n);
  };
  // node swapMode: the first call only starts listening; later calls remember the old mode's value and restore the new mode's
  let prev = "";
  const swapMode = () => {
    const s = sel();
    if (!s || !s.isConnected) return;
    const cur = rhActive() ? "rh" : "local";
    if (!prev) {
      prev = cur;
      s.addEventListener("change", () => memRemember(s, prev, s.value));
      // after a reload the server's saved config can hold the other backend's value: restore this backend's remembered one
      const want0 = (memGet()[memKey(s)] || {})[cur as "local"];
      if (want0 && want0 !== s.value) put(want0, true);
      return;
    }
    if (prev === cur) return;
    const old = prev; prev = cur;
    const m = memGet()[memKey(s)] || {};
    const stale = m[old as "local"] !== undefined && m[old as "local"] !== s.value;   // the key no longer points at this setting (rows moved)
    memRemember(s, old, s.value);
    const want = (memGet()[memKey(s)] || {})[cur as "local"];
    if ((!stale || cur === "local") && want && want !== s.value) put(want, true);
  };
  // the box is attached a moment after it is built (the key counts the boxes on the screen): first call once it is
  let tries = 0;
  // (the other boxes of the screen are built a little later, so wait until their count stops changing)
  let count = -1;
  const start = () => {
    const s = sel();
    if (s?.isConnected) {
      const n = [...((s.closest("[data-tj-node]") as ParentNode | null) ?? document).querySelectorAll("select")].filter((x) => [...x.options].some((o) => FILE.test(o.value))).length;
      if (n === count) return swapMode();
      count = n;
    }
    if (tries++ < 60) setTimeout(start, 300);
  };
  void modeKnown.then(start);
  viewListener(window, "tj-rh-changed", () => setTimeout(swapMode, 0));
  return put;
}

/** adds the 🔎 RunningHub button to a model picker; it shows while RunningHub is on (server mode or this screen's switch).
 *  `onPick` gets the chosen file name. */
export function addRhSearch(h: SearchableSelectHandle, kind: RhModelKind, onPickIn?: (name: string) => void, _id = "", _initial?: string) {
  // no callback given: the picker's own change handler (the setting's onChange) runs, as if the name was chosen in the list
  const onPick = onPickIn ?? (() => (h.el.querySelector("select") as HTMLSelectElement | null)?.dispatchEvent(new Event("change", { bubbles: true })));
  const put = trackMode(h, onPick);
  const pickAndFill = (n: string) => put(n, false);
  const first: Type = kind === "UNET" ? "UNET" : kind === "LORA" ? "LORA" : kind === "CKPT" ? "CHECKPOINT" : "LIST";
  const b = btn("🔎 RunningHub", () => pickerModal(first, [...h.options, "ae.safetensors", "qwen3vl_4b_bf16.safetensors", "qwen3.5_9b_bf16.safetensors"], (t, n, v) => remember(t === "LORA" ? "LORA" : t === "CHECKPOINT" ? "CKPT" : t === "LIST" ? kind : "UNET", n, v), pickAndFill));
  b.title = "RunningHub 모델 고르기";
  css(b, "background:#2a2a2a;color:#ffb347;border:1px solid #ffb347;border-radius:6px;padding:3px 8px;cursor:pointer;font-size:11px;flex-shrink:0;white-space:nowrap");
  const row = div("display:flex;gap:6px;align-items:flex-start;width:100%");
  h.el.style.flex = "1";
  h.el.style.minWidth = "0";
  row.append(h.el, b);
  const show = () => { b.style.display = rhActive() ? "" : "none"; };
  show();
  modeKnown.then(show);
  viewListener(window, "tj-rh-changed", show);
  (h as { el: HTMLElement }).el = row;
  return h;
}

/** searchableSelect + the RunningHub button: `id` = the setting's key for the {local, rh} memory */
export function rhSelect(kind: RhModelKind, id: string, options: string[], value: string, onChange: (v: string) => void): SearchableSelectHandle {
  return addRhSearch(searchableSelect(options, value, onChange), kind, undefined, id);
}

/** SeedVR2 DiT / VAE boxes: RunningHub's loaders take a fixed list (not the library search); only names RunningHub accepts
 *  are offered. Without RunningHub the boxes are left as the local folder filled them. */
export function fillSeedvr2(dit: SearchableSelectHandle, vae: SearchableSelectHandle, ids?: { dit: string; vae: string }) {
  const url = () => (isCloud() ? "/aos/cloud/seedvr2" : "/tj_studio_one/runninghub/seedvr2");
  const put = (h: SearchableSelectHandle, names: string[]) => {
    const cur = h.value, list = ["none", ...names];
    if (cur && cur !== "none" && !list.includes(cur)) list.push(cur);   // a saved name stays visible (the submit check refuses it)
    (h.el.querySelector("select") as HTMLSelectElement | null)?.replaceChildren(...list.map((o) => Object.assign(document.createElement("option"), { value: o, textContent: o })));
    h.setValue(cur);
  };
  const noop = () => (dit.el.querySelector("select") as HTMLSelectElement | null)?.dispatchEvent(new Event("change", { bubbles: true }));
  trackMode(dit, noop);
  trackMode(vae, () => (vae.el.querySelector("select") as HTMLSelectElement | null)?.dispatchEvent(new Event("change", { bubbles: true })));
  const run = async () => {
    await modeKnown;
    if (!rhActive()) return;
    const r = await fetch(url()).then((x) => x.json()).catch(() => null);
    if (!r?.ok || !h_ok(r)) return;
    put(dit, r.dit); put(vae, r.vae);
  };
  const h_ok = (r: any) => Array.isArray(r.dit) && Array.isArray(r.vae);
  void ids;
  void run();
  viewListener(window, "tj-rh-changed", () => { void run(); });
}
