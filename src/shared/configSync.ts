// configSync.ts — port of ComfyUI-TJ_NODE_STUDIO_ONE/web/shared/config_sync.js.
// Saves only what changed on THIS screen, so a tab that was opened earlier does not put its old
// values back over settings changed somewhere else since (another tab, the node, another PC).
//
// `owner` is the screen's state object. What the server is known to hold is remembered per owner:
// filled by `getConfig`, updated by every `saveConfig`.
type Values = Record<string, any>;
const known = new WeakMap<object, Values>();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The server's values were read for this screen. */
export const configRead = (owner: object) => known.has(owner);

export function makeConfigSync<T extends object = Values>(url: string, fetchApi: (path: string, opts?: RequestInit) => Promise<Response>) {
  async function getConfig(owner?: object): Promise<T> {
    const r = await fetchApi(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const cfg = await r.json();
    if (owner) known.set(owner, { ...cfg });
    return cfg;
  }

  /** With `owner`, only the values that differ from what the server is known to hold are sent.
   *  `all: true` sends the whole patch (one value the user just picked). */
  async function saveConfig(patch: T, owner?: object, { all = false }: { all?: boolean } = {}): Promise<{ ok: boolean }> {
    const base = owner && known.get(owner);
    const send: Values = base && !all ? Object.fromEntries(Object.entries(patch).filter(([k, v]) => !same(base[k], v))) : patch;
    if (!Object.keys(send).length) return { ok: true };
    if (base) Object.assign(base, send); // right away: a second save may follow before this one is answered
    const forget = () => { if (base) for (const k of Object.keys(send)) if (same(base[k], send[k])) delete base[k]; };
    try {
      const r = await fetchApi(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(send) });
      if (!r.ok) forget(); // not stored: the next save sends it again
      return r;
    } catch (e) { forget(); throw e; }
  }
  return { getConfig, saveConfig };
}

/** The Save All button of a settings window. `load` reads the server's values into the window (run once right away),
 *  `save` sends the window's values. Nothing is saved over values that could not be read: they are read first, and the
 *  user looks before saving. `btn._tjSaved` resolves to whether the last click stored everything. */
export function saveAllButton(button: HTMLButtonElement, load: () => Promise<unknown>, save: () => Promise<{ ok: boolean }>) {
  const btn = button as SaveButton;
  const label = btn.textContent;
  let read = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const readIn = () => load().then(() => { read = true; }).catch((e) => console.warn("[TJ] settings not read:", e));
  const note = (text: string, ms = 0) => {
    clearTimeout(timer);
    btn.textContent = text;
    if (ms) timer = setTimeout(() => { btn.textContent = label; }, ms);
  };
  const FAILED = "⚠ Not saved — ComfyUI is not answering";
  let reading = btn._tjRead = readIn(); // done when the window shows the stored values
  async function run() {
    if (!read) { note("⏳ Reading settings…"); await reading; }
    if (!read) {
      await (reading = readIn());
      note(read ? "↻ Settings read — check, then save again" : FAILED, 4000);
      return false;
    }
    const ok = !!(await save().catch(() => null))?.ok;
    note(ok ? "✓ Saved!" : FAILED, ok ? 1500 : 4000);
    return ok;
  }
  return () => (btn._tjSaved = run());
}
/** `_tjRead`: the window shows the stored values. `_tjSaved`: whether the last click stored everything. */
export type SaveButton = HTMLButtonElement & { _tjRead?: Promise<void>; _tjSaved?: Promise<boolean> };
