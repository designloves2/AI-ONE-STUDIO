#!/usr/bin/env node
// index.mjs — headless MiniMax H3 Image Generator (official nodes): Text to Image / Reference to Image.
//
//   node index.mjs --config comfy.json --job job.json [--dry-run] [--out ./result]
//
// or:  import { generate } from "./index.mjs";
//
// Node 20+, zero dependencies. See README.md.

import { readFile } from "node:fs/promises";
import { resolve, isAbsolute, basename } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

import { makeClient, extractOutputs } from "./comfy.mjs";
import { ASPECTS, SUBFOLDER, snap32, resolveResolution, buildOfficialImageGraph } from "./graph.mjs";

const HELP = `h3-image-headless — MiniMax H3 Image Generator (Text to Image / Reference to Image)

USAGE
  node index.mjs --config <comfy.json> --job <job.json> [--dry-run] [--out <dir>]

job.json
  {
    "mode": "t2i" | "r2i",
    "prompt": "finished prompt text",
    "refImages": ["/abs/a.png"],          // r2i: 1-9, in <Picture 1>, <Picture 2>, ... order
    "refImagesMp": [1.0],                 // per reference: megapixels to scale to, 0 = as uploaded
    "aspect": "2:3 Portrait",             // ${Object.keys(ASPECTS).join(" | ")}
    "megapixels": 1.0,
    "width": null, "height": null,        // both set -> used instead of aspect/megapixels
    "steps": 6, "cfg": 1, "sampler": "euler", "scheduler": "simple",
    "shiftOn": false, "shift": 3,
    "promptWeight": true,                 // t2i only
    "seed": null,                         // null -> random
    "loras": [ { "name": "x.safetensors", "strength": 1.0 } ],   // max 4
    "model": "...", "clip": "...", "vae": "...",   // optional; else the studio's saved settings
    "saveSubfolder": null
  }

OUTPUT (stdout JSON)
  ok:true  -> { promptId, outputs:[{type,filename,subfolder,url}], localFiles:[...], seed, resolution, graphSubmitted }
  ok:false -> { error, stage }   stage: config|auth|upload|submit|generate|interrupted|timeout|download|network
`;

const tag = (err, stage) => Object.assign(err, { stage });
const abspath = (p, from = process.cwd()) => {
  if (p === "~" || p.startsWith("~/") || p.startsWith("~\\")) return resolve(homedir(), p.slice(2));
  return isAbsolute(p) ? p : resolve(from, p);
};
const set = (v) => (v && v !== "none" ? v : "");

export async function generate(job, comfyConfig, opts = {}) {
  const { dryRun = false, outDir = null, onPoll } = opts;
  try {
    if (!job || typeof job !== "object") throw tag(new Error("job spec is required"), "config");
    const m = String(job.mode || "t2i").toLowerCase();
    const subMode = ["t2i", "imagegen_t2i"].includes(m) ? "t2i" : ["r2i", "ref2i", "imagegen_ref2i"].includes(m) ? "ref2i" : null;
    if (!subMode) throw tag(new Error(`unknown job.mode '${job.mode}' (t2i | r2i)`), "config");
    const prompt = String(job.prompt || "").trim();
    if (!prompt) throw tag(new Error("job.prompt is required"), "config");
    const refPaths = subMode === "ref2i" ? (job.refImages || []).filter(Boolean) : [];
    if (subMode === "ref2i" && !refPaths.length) throw tag(new Error("r2i needs job.refImages (at least one)"), "config");
    if (refPaths.length > 9) throw tag(new Error("r2i takes at most 9 reference images"), "config");
    if ((job.loras || []).length > 4) throw tag(new Error("at most 4 LoRAs"), "config");

    const aspect = job.aspect || "2:3 Portrait";
    if (!ASPECTS[aspect]) throw tag(new Error(`unknown aspect '${aspect}' (${Object.keys(ASPECTS).join(", ")})`), "config");
    const res = job.width && job.height
      ? { width: snap32(Number(job.width)), height: snap32(Number(job.height)) }
      : resolveResolution(aspect, Number(job.megapixels ?? 1.0));

    const client = makeClient(comfyConfig);
    const cfg = await client.cfg();
    const avail = await client.nodeAvailability();

    const unet = set(job.model) || (subMode === "ref2i" ? set(cfg.img_unet_ref2i) || set(cfg.unet_reference) : set(cfg.img_unet_t2i) || set(cfg.unet_first_last));
    const clip = set(job.clip) || set(cfg.img_clip) || set(cfg.clip_name);
    const vae = set(job.vae) || set(cfg.img_vae) || set(cfg.vae_video);
    for (const [k, v] of [["model", unet], ["clip", clip], ["vae", vae]])
      if (!v) throw tag(new Error(`no image ${k} set — choose it in the studio (Settings > H3 Model) or pass job.${k}`), "config");

    // dry run: nothing is written to the server, so references keep their local names
    const refImages = [];
    for (const p of refPaths) refImages.push(dryRun ? basename(p) : await client.uploadImage(abspath(p)));

    const seed = job.seed == null ? Math.floor(Math.random() * 1e15) : Number(job.seed);
    const folder = String(job.saveSubfolder || set(cfg.img_save_subfolder) || set(cfg.save_subfolder) || SUBFOLDER).replace(/\\/g, "/");
    const p = {
      subMode, prompt, seed, ...res, unet, clip, vae, refImages, refImageMps: job.refImagesMp,
      loras: job.loras || [], steps: job.steps ?? 6, cfg: job.cfg ?? 1,
      sampler: job.sampler || "euler", scheduler: job.scheduler || "simple",
      shiftOn: !!job.shiftOn, shift: job.shift ?? 3, hasH3Shift: !!avail.MiniMaxH3SigmaShift,
      promptWeight: job.promptWeight !== false, filenamePrefix: `${folder}/img_${Date.now()}`,
    };
    const { graph, saveNode } = buildOfficialImageGraph(p);
    const base = {
      mode: subMode === "ref2i" ? "r2i" : "t2i", prompt, seed, resolution: res, steps: p.steps,
      model: { unet, clip, vae }, graphSubmitted: graph,
    };
    if (dryRun) return { ok: true, dryRun: true, ...base };

    const { promptId, outputs } = await client.submitGraph(graph, { onPoll });
    const files = extractOutputs(outputs, saveNode);
    if (!files.length) throw tag(new Error("no output image produced"), "generate");

    // Same sidecar the studio writes, so its gallery shows the prompt and Reuse Setting works.
    let metaSaved = true;
    for (const f of files) {
      try {
        const r = await client.postJson("/minimax_h3_one/save_meta", { filename: f.filename, subfolder: f.subfolder, meta: {
          created: Date.now(), prompt, w: res.width, h: res.height, imgAspect: aspect, imgFinalMp: Number(job.megapixels ?? 1.0),
          imgLoras: p.loras, subMode, refImages, seed,
          imgSampler: p.sampler, imgScheduler: p.scheduler, imgCfg: p.cfg, imgShiftOn: p.shiftOn, imgShift: p.shift,
          imgPromptWeight: p.promptWeight, imgOfficialSteps: p.steps,
        } });
        if (r && r.ok === false) metaSaved = false;
      } catch { metaSaved = false; }
    }

    const outputsOut = files.map((f) => ({ ...f, url: client.viewUrl(f.filename, f.subfolder, f.fileType) }));
    const localFiles = [];
    if (outDir) for (const f of files) localFiles.push(await client.downloadOutput({ filename: f.filename, subfolder: f.subfolder, type: f.fileType }, abspath(outDir)));
    return { ok: true, promptId, outputs: outputsOut, localFiles, metaSaved, ...base };
  } catch (e) {
    return { ok: false, error: e.message || String(e), stage: e.stage || "unknown" };
  }
}

// ── CLI ──────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === "--help" || t === "-h") a.help = true;
    else if (t === "--dry-run") a.dryRun = true;
    else if (t === "--config") a.config = argv[++i];
    else if (t === "--job") a.job = argv[++i];
    else if (t === "--out") a.out = argv[++i];
    else throw new Error(`unknown argument: ${t}`);
  }
  return a;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  let a;
  try { a = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  if (a.help) { process.stdout.write(HELP); process.exit(0); }
  if (!a.config || !a.job) { process.stderr.write(HELP); process.exit(2); }
  let result;
  try {
    const [comfyConfig, job] = await Promise.all([a.config, a.job].map((f) => readFile(abspath(f), "utf8").then(JSON.parse)));
    result = await generate(job, comfyConfig, { dryRun: !!a.dryRun, outDir: a.out || null });
  } catch (e) {
    result = { ok: false, error: `failed to read input: ${e.message}`, stage: "config" };
  }
  await new Promise((r) => process.stdout.write(JSON.stringify(result, null, 2) + "\n", r));
  process.exitCode = result.ok ? 0 : 1;
}
