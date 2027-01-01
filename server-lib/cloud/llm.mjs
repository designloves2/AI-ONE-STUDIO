// The LLM routes of the node pack (nodes.py), answered by this server while ComfyUI is not used.
// Only OpenAI-style backends exist here: OpenRouter and Connect Custom. Request and answer shapes, system prompts and
// retry rules follow nodes.py (_studio_enhance*, _openrouter_*, _h3_custom_*).
import fs from 'node:fs';
import dns from 'node:dns/promises';
import path from 'node:path';
import { load, save, dir } from './store.mjs';
import { viaPack } from './local.mjs';
import { longFetch } from './longfetch.mjs';

const data = (name) => JSON.parse(fs.readFileSync(new URL(`./data/${name}.json`, import.meta.url), 'utf8'));
const modelFormats = data('model_formats');
const localFormats = data('h3_image_formats');   // name -> full system prompt
const instructionOf = Object.fromEntries(modelFormats.map((f) => [f.name, f.instruction ?? '']));
const NEEDS_LOCAL = 'Local GGUF and ComfyUI Native need the local server. Choose Open Router or Connect Custom in Settings > LLM.';

const OPENROUTER = process.env.AOS_OPENROUTER_URL || 'https://openrouter.ai/api/v1';   // override for tests
const openrouterKey = () => String(load('keys').openrouter ?? '').trim();
const mask = (k) => (k ? `${k.slice(0, 5)}…${k.slice(-4)}` : '');
const orModels = () => {
  const d = load('llm');
  return [d.or_model_text || d.or_model || '', d.or_model_vision || d.or_model || ''];
};
const customKeys = {};   // role -> key, memory only (as in the node)
const ROLES = ['brief', 'vision', 'ltx', 'img_enhance', 'img_i2p', 'music', 'translate'];

// ── text clean-up ───────────────────────────────────────────────────────────
function afterClosingThink(text) {
  const low = text.toLowerCase();
  const cut = Math.max(low.lastIndexOf('</think>'), low.lastIndexOf('</thinking>'));
  if (cut < 0) return text;
  return text.slice(text.indexOf('>', cut) + 1).trim() || text;
}
function stripThinking(text) {
  const s = afterClosingThink(String(text ?? ''))
    .replace(/<think(ing)?>[\s\S]*?<\/think(ing)?>/gi, '')
    .replace(/^\s*<think(ing)?>[\s\S]*?(?=\n\S|$)/i, '')
    .trim();
  if (/^(let me |okay,? (let|i'?ll|so)|first,? i|i'?ll (analyze|start|think)|i need to|let'?s (break|think)|looking at the (input|brief)|analysis:)/i.test(s.slice(0, 60))) {
    const quoted = [...s.matchAll(/["“]([^"“”]{60,})["”]/g)];
    if (quoted.length) return quoted.at(-1)[1].trim();
  }
  return s;
}
function expandedCaption(text) {
  const s = String(text ?? '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try { const v = JSON.parse(s.slice(a, b + 1))?.expanded_caption; if (typeof v === 'string' && v.trim()) return v.trim(); } catch { /* not JSON */ }
  }
  return s;
}

// ── backends ────────────────────────────────────────────────────────────────
async function chat(url, key, payload, timeoutMs, label) {
  let r;
  try {
    r = await longFetch(url, {
      method: payload ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', 'user-agent': 'AI-ONE-STUDIO', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: payload ? JSON.stringify(payload) : undefined,
    }, timeoutMs);
  } catch (e) {
    if (e.name === 'TimeoutError') throw new Error(`${label} timed out after ${timeoutMs / 1000}s. Try a non-reasoning model.`);
    throw new Error(`cannot reach ${label}: ${e.cause?.code ?? e.message}`);
  }
  let d = null;
  try { d = await r.json(); } catch { /* not JSON */ }
  const err = d?.error;
  if (!r.ok || err) {
    const detail = (typeof err === 'string' ? err : err?.message) || '';
    throw Object.assign(new Error(`${label}${r.ok ? '' : ` ${r.status}`}: ${detail || r.statusText}`), { status: r.ok ? 0 : r.status, detail });
  }
  if (!d) throw new Error(`${label} did not return JSON`);
  return d;
}
function answerOf(d) {
  const choice = d.choices?.[0] ?? {};
  const msg = choice.message ?? {};
  let content = msg.content;
  if (Array.isArray(content)) content = content.map((p) => p?.text ?? '').join('');
  return { content: String(content ?? '').trim(), reasoning: String(msg.reasoning ?? msg.reasoning_content ?? '').trim(), finish: choice.finish_reason ?? '' };
}

/** The one "Thinking" switch of the LLM settings, for every LLM call (off unless the user turned it on); nodes.py _thinking_on. */
const thinkingOn = () => translateConfig().llama_thinking;

// How much a model thinks ("effort"), as nodes.py _effort_*. Every model has its own levels (qwen4: low / high / xhigh), so they are
// read from the server that runs it; `thinking_effort` of the shared setting is the user's pick, "" = the model's own default.
const EFFORT_ORDER = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const EFFORT_COMMON = ['low', 'medium', 'high'];                       // offered when a server says nothing about levels
const effortRoom = (level) => ({ minimal: 2000, low: 6000 })[level] ?? 16000;   // output tokens added for the thinking itself
const effortCache = new Map();                                         // "backend base" -> { until, entries: Map(model id -> entry) | null }

/** model id -> entry of GET /models; null when the server does not answer */
async function effortCatalog(backend, role, base) {
  const at = `${backend} ${base}`;
  const hit = effortCache.get(at);
  if (hit && hit.until > Date.now()) return hit.entries;
  let entries = null, keep = 15;
  try {
    const d = backend === 'openrouter' ? await chat(`${OPENROUTER}/models`, '', null, 10_000, 'OpenRouter')
      : await chat(`${base}/models`, customKeys[role], null, 5_000, base);
    entries = new Map((d.data ?? d.models ?? []).filter((m) => m?.id).map((m) => [m.id, m]));
    keep = backend === 'openrouter' ? 3600 : 60;
  } catch (e) { console.warn(`[llm] thinking levels: ${backend} does not list its models (${e.message})`); }
  effortCache.set(at, { until: Date.now() + keep * 1000, entries });
  return entries;
}
/** { levels, default, known, can_off } of one model. levels: weakest first, without "none"; empty = nothing to choose. */
async function effortLevels(backend, role, base, model) {
  const entry = (await effortCatalog(backend, role, base))?.get(String(model ?? '').trim());
  if (backend === 'openrouter' && entry && !entry.reasoning) return { levels: [], default: '', known: true, can_off: true };   // does not think
  const info = entry?.reasoning && typeof entry.reasoning === 'object' ? entry.reasoning : {};
  const told = info.supported_efforts;
  if (!Array.isArray(told) || !told.length) return { levels: [...EFFORT_COMMON], default: '', known: false, can_off: !info.mandatory };
  return { levels: EFFORT_ORDER.filter((e) => told.includes(e)), default: typeof info.default_effort === 'string' ? info.default_effort : '',
    known: true, can_off: !info.mandatory };
}
/** the level to ask for: the user's pick, or "" (the model's default) when this model does not have it */
async function effortFor(backend, role, base, model) {
  const wanted = translateConfig().thinking_effort;
  if (!EFFORT_ORDER.includes(wanted)) return '';
  return (await effortLevels(backend, role, base, model)).levels.includes(wanted) ? wanted : '';
}

/** nodes.py _openrouter_post: with the switch off the model is asked not to think; a model that cannot turn it off answers 400,
 *  and is then asked for the least thinking, then sent the request as it was. With it on the chosen level goes along, with more
 *  output tokens and more time for the thinking. */
async function openrouterPost(payload, key, timeoutMs) {
  const base = payload.reasoning ?? {};
  const limit = Number(payload.max_tokens) || 0;
  let tries;
  if (thinkingOn()) {
    const level = await effortFor('openrouter', '', '', payload.model ?? payload.models[0]);
    const asked = level ? { ...base, effort: level } : base;
    tries = [[asked, limit && limit + effortRoom(level)], [asked, limit], [base, limit]];
    timeoutMs = Math.max(timeoutMs, 300_000);
  } else {
    const { effort: _effort, ...rest } = base;
    tries = [[{ ...rest, enabled: false }, limit], [{ ...rest, effort: 'low' }, limit], [rest, limit]];
  }
  for (let i = 0; ; i++) {
    const [reasoning, tokens] = tries[i];
    try {
      return await chat(`${OPENROUTER}/chat/completions`, key, { ...payload, reasoning, ...(tokens ? { max_tokens: tokens } : {}) }, timeoutMs, 'OpenRouter');
    } catch (e) {
      const about = tokens > limit ? /reasoning|effort|token|context/i : /reasoning|effort/i;
      if ((e.status !== 400 && e.status !== 402) || i + 1 >= tries.length || !about.test(e.detail)) throw e;
    }
  }
}

/** `user` is a string or a list of content parts */
async function openrouter(system, user, model, temperature, maxTokens) {
  const key = openrouterKey();
  if (!key) throw new Error('No OpenRouter API key - enter it in Settings > LLM.');
  if (!model) throw new Error('No OpenRouter model is set - choose one in Settings.');
  // only what the user wrote ("a|b|c" is their own fallback list); a ":free" model never falls through to the paid one
  const models = model.split('|').map((m) => m.trim()).filter(Boolean);
  const call = async (tokens, exclude, timeout) => answerOf(await openrouterPost({
    ...(models.length > 1 ? { models } : { model: models[0] }),
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    temperature, max_tokens: tokens, reasoning: exclude ? { exclude: true } : {},
  }, key, timeout));
  if (Array.isArray(user)) {   // pictures
    const a = await call(Math.max(maxTokens, 1600), true, 150_000);
    const text = a.content || a.reasoning;
    if (!text) throw new Error(`OpenRouter model ${model} returned no text (finish_reason: ${a.finish}). The model may not support images, or it ran out of tokens.`);
    return stripThinking(text);
  }
  const tokens = Math.max(maxTokens, 3000);
  const wait = Math.min(90, Math.max(45, Math.floor(tokens / 80))) * 1000;
  const first = await call(tokens, true, wait);
  if (first.content || first.reasoning) return afterClosingThink(first.content || first.reasoning);
  if (first.finish === 'length') {
    const second = await call(Math.max(tokens * 3, 10000), false, wait);
    const text = second.finish !== 'length' ? stripThinking(second.content || second.reasoning) : '';
    if (text) return text;
  }
  throw new Error(`OpenRouter returned no text (finish_reason=${first.finish || 'unknown'}). Pick a non-reasoning model.`);
}

const isPrivate = (ip) => /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip.replace(/^::ffff:/, '')) || ip === '::1' || /^(fe80|f[cd])/i.test(ip);
async function customBase(role, baseUrl) {
  if (!ROLES.includes(role)) throw new Error(`unknown custom LLM role: ${role}`);
  const url = String(baseUrl ?? '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$|\/chat$/, '');
  let u;
  try { u = new URL(url); } catch { u = null; }
  if (!u || !/^https?:$/.test(u.protocol)) throw new Error('API base URL must start with http:// or https:// (e.g. http://localhost:3000/v1)');
  if (u.protocol === 'http:') {
    const addrs = await dns.lookup(u.hostname.replace(/^\[|\]$/g, ''), { all: true }).catch((e) => { throw new Error(`cannot resolve ${u.hostname}: ${e.code}`); });
    if (!addrs.every((a) => isPrivate(a.address))) throw new Error('Public endpoints require HTTPS; loopback and private LAN addresses may use HTTP.');
  }
  return url;
}
async function custom(role, baseUrl, model, system, user, context, maxTokens, temperature) {
  const base = await customBase(role, baseUrl);
  if (!String(model ?? '').trim()) throw new Error('No model ID set - press Connect & test and pick one.');
  const ctx = Number(context) || 0;
  const pack = await viaPack(base, '/tj_shared/custom_llm/chat', {
    role, base_url: base, model: String(model).trim(), context: ctx, system, user, max_tokens: maxTokens, temperature, thinking: thinkingOn(),
    effort: translateConfig().thinking_effort,   // the pack checks the level and adds the tokens
  }, thinkingOn() ? 650_000 : undefined);
  if (pack) return pack.text;
  const payload = {
    model: String(model).trim(), messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    temperature, max_tokens: ctx > 0 ? Math.max(256, Math.min(maxTokens, Math.floor(ctx / 2))) : maxTokens,
  };
  // Thinking off: servers know it under different names (Ollama / OpenAI: reasoning_effort, llama.cpp / vLLM: chat_template_kwargs).
  // One that rejects a name it does not know (400 / 422) gets the request again without it (nodes.py _h3_custom_chat).
  const off = { reasoning_effort: 'none' };
  let tries = [{ ...off, chat_template_kwargs: { enable_thinking: false } }, off, {}], wait = 180_000;
  if (thinkingOn()) {
    const level = await effortFor('custom', role, base, model);
    const ask = level ? { reasoning_effort: level } : {};
    let more = payload.max_tokens + effortRoom(level);
    if (ctx > 0) more = Math.max(payload.max_tokens, Math.min(more, Math.floor(ctx / 2)));
    tries = [{ ...ask, max_tokens: more }, ask, {}];
    wait = 600_000;
  }
  let d;
  for (let i = 0; !d; i++) {
    try { d = await chat(`${base}/chat/completions`, customKeys[role], { ...payload, ...tries[i] }, wait, base); }
    catch (e) { if ((e.status !== 400 && e.status !== 422) || i + 1 >= tries.length) throw e; }
  }
  const { content, finish } = answerOf(d);
  if (!content && finish === 'length') throw new Error('The model used up all its output tokens before it answered. Choose a lower Thinking level, or turn Thinking off.');
  if (!content) throw new Error('The custom endpoint returned no text.');
  return stripThinking(content);
}

// ── prompts ─────────────────────────────────────────────────────────────────
function styleLines(b) {
  const fmt = b.model_format ?? 'Universal Natural Language';
  const aes = b.aesthetic ?? 'None (no aesthetic injection)';
  const extra = String(b.extra_instructions ?? '').trim();
  return (instructionOf[fmt] ? `- Target phrasing style (${fmt}) — follow this exactly:\n${instructionOf[fmt]}\n` : `- Target phrasing style: ${fmt}.\n`)
    + (aes && !aes.includes('None') ? `- Aesthetic direction: ${aes}.\n` : '')
    + (extra ? `- Extra instructions: ${extra}\n` : '');
}
function enhanceTexts(b) {
  if (b.system_override) return [String(b.system_override), String(b.prompt ?? '')];
  if (b.refine_instruction) {
    return ['You revise an existing text-to-image prompt according to a revision instruction.\n'
      + '- Output ONLY the complete revised prompt — no preamble, no quotes, no markdown, no explanation.\n'
      + '- Change only what the instruction asks for; keep every other detail, the structure and the wording.\n'
      + '- Always write the prompt in English, even if the instruction is in another language.\n' + styleLines(b),
    'Rewrite the current prompt according to the revision instruction. Return only the complete revised prompt. Do not discuss the changes.\n\n'
      + `Current prompt:\n${b.prompt ?? ''}\n\nRevision instruction:\n${b.refine_instruction}`];
  }
  return [`You rewrite a short text-to-${String(b.purpose ?? 'Image').includes('Video') ? 'video' : 'image'} prompt into a richer, more vivid one.\n`
    + '- Output ONLY the rewritten prompt — no preamble, no quotes, no markdown, no explanation.\n'
    + "- Keep the user's subject and intent; add concrete detail: composition, lighting, materials, mood, lens and style cues.\n"
    + '- Do not invent a different scene; deepen the one given.\n'
    + "- Always write the rewritten prompt in English, even if the user's input is in another language.\n" + styleLines(b),
  String(b.prompt ?? '')];
}
const dataUrl = (b64) => (String(b64).startsWith('data:') ? String(b64) : `data:image/jpeg;base64,${b64}`);
const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d);
const backendOf = (b) => String(b.backend ?? '').toLowerCase();

/** run an OpenRouter / Connect Custom call for one of the studio routes */
async function run(b, role, system, user, orModel, maxTokens) {
  const temperature = num(b.temperature, 0.7);
  if (backendOf(b) === 'openrouter') return openrouter(system, user, String(b.or_model ?? '').trim() || orModel, temperature, maxTokens);
  if (backendOf(b) === 'custom') return custom(role, b.custom_base, b.custom_model, system, user, b.custom_ctx, maxTokens, temperature);
  throw new Error(NEEDS_LOCAL);
}

// ── MiniMax H3 and MusicMaker ───────────────────────────────────────────────
const h3Models = () => {
  const d = load('config_minimax_h3');
  const [text, vision] = orModels();
  return [d.h3_or_model_brief || d.h3_or_model || text, d.h3_or_model_vision || d.h3_or_model || vision];
};
const SEE = 'You describe reference images for a video prompt writer.';
/** pictures of the cloud input folder as chat content */
function inputPictures(prompt, names) {
  const root = path.join(dir(), 'files', 'input');
  const pictures = (names ?? []).slice(0, 12).flatMap((n) => {
    const file = path.join(root, path.basename(String(n)));
    if (path.basename(String(n)) !== n || !fs.existsSync(file)) return [];
    const ext = path.extname(file).slice(1).toLowerCase();
    return [{ type: 'image_url', image_url: { url: `data:image/${ext === 'jpg' ? 'jpeg' : ext || 'jpeg'};base64,${fs.readFileSync(file).toString('base64')}` } }];
  });
  if (!pictures.length) throw new Error('no readable images in the input folder');
  return [{ type: 'text', text: String(prompt || 'Describe these images.') }, ...pictures];
}
const MUSIC_KEYS = {
  engine: 'acestep', dit: '', clip: '', dav: '', ace_unet: '', ace_clip1: '', ace_clip2: '', ace_vae: '', ace_sampler_name: 'euler',
  ace_scheduler: 'sgm_uniform', ace_shift: 3, yue2_ckpt: '', save_subfolder: 'one_music', steps: 30, cfg: 1.7, cfg_scale: 1.7, top_k: 50,
  sampler: 'euler', scheduler: 'simple', format: 'flac', llm_backend: 'openrouter', llm_model: '', llm_or_model: '', llm_clip: '',
  llm_clip_type: 'qwen_image', llm_custom_base: '', llm_custom_model: '', llm_custom_ctx: 0,
};
const musicConfig = () => ({ ...MUSIC_KEYS, ...load('config_music') });
const musicPrompts = () => {
  const folder = new URL('./data/music_llm/', import.meta.url);
  return Object.fromEntries(fs.readdirSync(folder).filter((f) => f.endsWith('.md')).map((f) => [f.slice(0, -3), fs.readFileSync(new URL(f, folder), 'utf8')]));
};

// ── routes ──────────────────────────────────────────────────────────────────
const configAnswer = () => {
  const [text, vision] = orModels();
  const key = openrouterKey();
  return { ok: true, openrouter_key_set: !!key, openrouter_key_hint: mask(key), or_model: text, or_model_text: text, or_model_vision: vision };
};
const TRANSLATE_DEFAULTS = {
  backend: 'openrouter', native_clip: '', or_model: '', llama_model: '', llama_n_ctx: 16000, llama_max_tokens: 4096, llama_thinking: false, thinking_effort: '',
  custom_base: '', custom_model: '', custom_ctx: 0,
};
const translateConfig = () => {
  const saved = load('translate');
  return Object.fromEntries(Object.entries(TRANSLATE_DEFAULTS).map(([k, v]) => [k, typeof saved[k] === typeof v ? saved[k] : v]));
};

const GET = {
  '/minimax_h3_one/llm/system_prompt': (_b, q) => {
    const wanted = String(q.get('name') || 'minimax').toLowerCase();
    const f = modelFormats.find((x) => String(x.name).toLowerCase().includes(wanted)) ?? modelFormats.find((x) => x.name === 'Minimax H3 (Video)');
    return { ok: !!f, source: 'TJ_NODE', name: f?.name, instruction: f?.instruction ?? '' };
  },
  '/music_one/config': () => ({ ...musicConfig(), openrouter_key_set: !!openrouterKey(), openrouter_key_hint: mask(openrouterKey()) }),
  '/music_one/llm/prompts': () => ({ ok: true, prompts: musicPrompts() }),
  '/tj_studio_one/llm/models': () => ({
    ...configAnswer(),
    gguf: [], mmproj: [], text_encoders: [], clip_loader_types: ['Auto'],
    vision_tasks: data('vision_tasks').map((t) => t.name),
    model_formats: [...new Set([...modelFormats.map((f) => f.name), ...Object.keys(localFormats)])],
    aesthetics: data('aesthetics').map((t) => t.name),
    purposes: data('purposes').map((t) => t.name),
    local_available: false, gguf_available: false, text_encoder_available: false,
  }),
  '/tj_shared/llm_settings': () => ({ ok: true, settings: load('llm_settings') }),
  '/tj_shared/translate_config': translateConfig,
  '/music_one/openrouter_models': async () => {
    try { return { models: (await chat(`${OPENROUTER}/models`, '', null, 20_000, 'OpenRouter')).data.map((m) => m.id).filter(Boolean).sort() }; }
    catch (e) { return { models: [], error: e.message }; }
  },
};

const POST = {
  '/minimax_h3_one/llm/analyze': async (b) => ({ ok: true, text: await openrouter(SEE, inputPictures(b.prompt, b.images), String(b.or_model ?? '').trim() || h3Models()[1], 0.5, 1600) }),
  '/minimax_h3_one/llm/write_brief': async (b) => ({ ok: true, text: await openrouter(String(b.system ?? ''), String(b.user ?? ''), String(b.or_model ?? '').trim() || h3Models()[0], 0.7, num(b.max_tokens, 2000)) }),
  '/minimax_h3_one/llm/custom_analyze': async (b) => ({ ok: true, text: await custom(b.role || 'vision', b.base_url, b.model, SEE, inputPictures(b.prompt, b.images), b.context, 1600, 0.5) }),
  '/minimax_h3_one/llm/custom_write_brief': async (b) => ({ ok: true, text: await custom(b.role || 'brief', b.base_url, b.model, String(b.system ?? ''), String(b.user ?? ''), b.context, num(b.max_tokens, 4096), 0.7) }),
  '/music_one/config': (b) => {
    const { openrouter_key: key, ...patch } = b;
    if (key != null) save('keys', { openrouter: String(key).trim() });
    save('config_music', patch);
    return { ok: true };
  },
  '/music_one/llm/run': async (b) => {
    const cfg = musicConfig();
    const backend = b.backend || cfg.llm_backend;
    const system = musicPrompts()[b.role];
    if (!system) throw new Error(`unknown role: ${b.role}`);
    const lines = Object.entries(b.context ?? {}).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
    const user = (lines.length ? `${lines.join('\n')}\n\n` : '') + String(b.input ?? '');
    const temperature = num(b.temperature, 0.7), tokens = num(b.max_tokens, 1600);
    let text;
    if (backend === 'openrouter') text = stripThinking(await openrouter(system, user, b.model || cfg.llm_or_model || orModels()[0], temperature, tokens));
    else if (backend === 'custom') text = await custom('music', b.custom_base || cfg.llm_custom_base, b.model || cfg.llm_custom_model, system, user, b.custom_ctx ?? cfg.llm_custom_ctx, tokens, temperature);
    else throw new Error(NEEDS_LOCAL);
    return { ok: true, text, role: b.role, backend };
  },
  '/tj_studio_one/llm/config': (b) => {
    if (b.openrouter_key != null) save('keys', { openrouter: String(b.openrouter_key).trim() });
    const patch = {};
    if (b.or_model_text) patch.or_model_text = b.or_model_text;
    if (b.or_model_vision) patch.or_model_vision = b.or_model_vision;
    if (b.or_model && !patch.or_model_text) patch.or_model_text = b.or_model;
    if (Object.keys(patch).length) save('llm', patch);
    return configAnswer();
  },
  '/tj_shared/llm_settings': (b) => {
    if (!b.settings || typeof b.settings !== 'object') throw new Error('settings must be an object');
    save('llm_settings', Object.fromEntries(Object.entries(b.settings).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))));
    return { ok: true };
  },
  '/tj_shared/translate_config': (b) => {
    const cfg = translateConfig();
    for (const [k, v] of Object.entries(b)) if (k in TRANSLATE_DEFAULTS && typeof v === typeof TRANSLATE_DEFAULTS[k]) cfg[k] = v;
    save('translate', cfg);
    return { ok: true, config: cfg };
  },
  '/tj_shared/translate_llm': async (b) => {
    const system = String(b.system ?? ''), user = String(b.user ?? '');
    if (!user.trim()) throw new Error('nothing to translate');
    const cfg = translateConfig();
    if (cfg.backend === 'openrouter') return { ok: true, text: await openrouter(system, user, cfg.or_model.trim() || orModels()[0], 0.2, 4096) };
    if (cfg.backend === 'custom') return { ok: true, text: await custom('translate', cfg.custom_base, cfg.custom_model, system, user, cfg.custom_ctx, 4096, 0.2) };
    throw new Error(NEEDS_LOCAL);
  },
  '/tj_studio_one/llm/enhance': async (b) => {
    const full = !b.system_override && !b.refine_instruction ? localFormats[b.model_format] : null;
    const [system, user] = enhanceTexts(full ? { ...b, system_override: full } : b);
    const text = await run(b, 'img_enhance', system, user, orModels()[0], num(b.max_tokens, 1000));
    return { ok: true, result: full ? expandedCaption(text) : text, call_id: b.call_id };
  },
  '/tj_studio_one/llm/image_to_prompt': async (b) => {
    if (!b.image_b64) throw new Error('No image data');
    const extra = String(b.custom_instruction ?? '').trim();
    const system = 'You look at an image and produce a text-to-image prompt describing it.\n'
      + '- Output ONLY the description — no preamble, no quotes, no markdown.\n'
      + `- Style of description: ${b.vision_task ?? 'Caption (plain description)'}.\n` + (extra ? `- ${extra}\n` : '');
    const parts = [{ type: 'text', text: 'Describe this image.' }, { type: 'image_url', image_url: { url: dataUrl(b.image_b64) } }];
    return { ok: true, result: await run(b, 'img_i2p', system, parts, orModels()[1], num(b.max_tokens, 1000)), call_id: b.call_id };
  },
  '/tj_studio_one/llm/h3_image_write': async (b) => {
    const fmt = b.model_format || 'MiniMax H3 Image (R2I)';
    const system = localFormats[fmt];
    if (!system) throw new Error(`Model Format '${fmt}' not found in h3_image_formats.json`);
    const images = (b.images ?? []).filter((i) => String(i?.b64 ?? '').trim()).slice(0, 9);
    if (!images.length) throw new Error('No reference images');
    const parts = images.flatMap((im, n) => [
      { type: 'text', text: `Reference Media: ${im.label || `<Picture ${n + 1}>`}, aspect_ratio ${String(im.aspect ?? '').trim() || 'unavailable'}` },
      { type: 'image_url', image_url: { url: dataUrl(im.b64) } },
    ]);
    const notes = String(b.notes ?? '').trim();
    parts.push({ type: 'text', text: [...(notes ? [`Additional user notes: ${notes}`] : []),
      `User Editing Instruction: ${JSON.stringify(String(b.instruction ?? ''))}`,
      `User Aspect Ratio Selection: ${String(b.aspect ?? '').trim() || 'adaptive'}`].join('\n') });
    return { ok: true, result: expandedCaption(await run(b, 'img_i2p', system, parts, orModels()[1], Math.max(num(b.max_tokens, 2000), 2000))) };
  },
  '/tj_shared/thinking_levels': async (b) => {
    const none = { levels: [], default: '', known: false, can_off: true };
    try {
      let model = String(b.model ?? '').trim();
      if (!['openrouter', 'custom'].includes(b.backend) || !model) return { ok: true, ...none };
      if (b.backend === 'openrouter') {
        model = model.split('|').map((m) => m.trim()).filter(Boolean)[0] ?? '';
        return { ok: true, ...await effortLevels('openrouter', '', '', model) };
      }
      const base = await customBase(b.role, b.base_url);
      const pack = await viaPack(base, '/tj_shared/thinking_levels', { backend: 'custom', role: b.role, base_url: base, model });
      return pack ?? { ok: true, ...await effortLevels('custom', b.role, base, model) };
    } catch (e) { return { ok: false, error: e.message, ...none }; }
  },
  '/tj_shared/custom_llm/connect': async (b) => {
    const base = await customBase(b.role, b.base_url);
    const key = String(b.api_key ?? '').trim();
    if (key) customKeys[b.role] = key;
    const model = String(b.model ?? '').trim();
    const pack = await viaPack(base, '/tj_shared/custom_llm/connect', { role: b.role, base_url: base, api_key: key, model });
    if (pack) return pack;
    const t0 = Date.now();
    const done = (extra) => ({ ok: true, ms: Date.now() - t0, keyStored: !!customKeys[b.role], ...extra });
    try {
      const d = await chat(`${base}/models`, customKeys[b.role], null, 15_000, base);
      const ids = (d.data ?? d.models ?? []).map((m) => m?.id).filter(Boolean);
      return done({ models: ids.slice(0, 200), modelFound: model && ids.length ? ids.includes(model) : null });
    } catch (e) {
      if (!model) throw e;
      const d = await chat(`${base}/chat/completions`, customKeys[b.role], { model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 8 }, 30_000, base);
      if (!d.choices) throw new Error('unexpected reply');
      return done({ models: [], modelFound: true, note: 'no /models list; the test chat worked' });
    }
  },
};

POST['/minimax_h3_one/custom_llm/connect'] = POST['/tj_shared/custom_llm/connect'];

/** the answer for a route this module serves, or null when it is not one of them */
export function llmRoute(method, pathname) {
  const table = method === 'POST' ? POST : method === 'GET' ? GET : null;
  return table && Object.hasOwn(table, pathname) ? table[pathname] : null;
}
