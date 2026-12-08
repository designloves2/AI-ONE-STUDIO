// Saved sets (music lyrics / style presets, H3 prompt sets): one JSON file per name, as in the node pack's nodes.py.
import fs from 'node:fs';
import path from 'node:path';
import { dir } from './store.mjs';

const H3_FIELDS = {
  clipFrames: null, promptHeader: '', promptFooter: '', promptHeaderKo: '', promptFooterKo: '', prompts: [],
  generationMode: '', refTypes: {}, refImages: [], refImagesMp: [], firstFrameImage: '', lastFrameImage: '', refVideos: [], refAudios: [],
};

/** answers <kind>, <kind>/get, <kind>/save, <kind>/delete; `action` is '', 'get', 'save' or 'delete' */
export async function setRoute(req, q, folder, action, h) {
  const base = path.join(dir(), folder);
  const read = (f) => h.readJson(f, null);
  const fileOf = (name) => {
    const safe = String(name ?? '').trim();
    if (!safe || safe.length > 120 || /[/\\:\0]|\.\./.test(safe)) throw new h.Reply({ ok: false, error: 'invalid name' }, 400);
    return path.join(base, `${safe}.json`);
  };
  if (!action && req.method === 'GET') {
    const names = fs.existsSync(base) ? fs.readdirSync(base).filter((f) => f.endsWith('.json')) : [];
    const sets = names.map((f) => ({ f, d: read(path.join(base, f)) })).filter((x) => x.d).map(({ f, d }) => ({
      name: d.name || f.slice(0, -5), saved: d.saved, ...(folder === 'h3_prompt_sets' ? { count: (d.prompts ?? []).length, clipFrames: d.clipFrames } : {}),
    }));
    return { sets: sets.sort((a, b) => (b.saved || 0) - (a.saved || 0)) };
  }
  if (action === 'get') {
    const d = read(fileOf(q.get('name')));
    if (!d) throw new h.Reply({ error: 'not found' }, 404);
    return d;
  }
  if (req.method !== 'POST' || !['save', 'delete'].includes(action)) return null;
  const data = await h.jsonBody(req);
  const file = fileOf(data.name);
  if (action === 'delete') { fs.rmSync(file, { force: true }); return { ok: true }; }
  const body = folder === 'h3_prompt_sets'
    ? { v: 2, ...Object.fromEntries(Object.entries(H3_FIELDS).map(([k, v]) => [k, data[k] || v])) }
    : data;
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ ...body, name: String(data.name).trim(), saved: Date.now() }, null, 2));
  return { ok: true };
}
