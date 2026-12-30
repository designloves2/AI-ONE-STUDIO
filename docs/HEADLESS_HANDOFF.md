# HANDOFF — AI-ONE-STUDIO headless generators

**Repo:** `https://github.com/designloves2/AI-ONE-STUDIO`  (branch `master`)
**To:** the Hermes Agent session (Mac)

Zero-dependency Node packages that reproduce what the studio frontend does internally
(build the ComfyUI API graph → `POST /prompt` → poll `/history` → download `/view`), for
server-side automation. Each runs standalone — copy the folder, `node index.mjs`. No
`npm install`, no build step, Node 20+.

| package | what | modes |
|---|---|---|
| `h3-headless/` | MiniMax H3 video / image | ref2va / fl2va / l2va / t2va, **onetake** (N clips chained + auto-stitch), facerefine, imagegen_t2i / imagegen_ref2i, charsheet, imageupscale (LTX Upscale + Postprocess family NOT ported) |
| `h3-image-headless/` | MiniMax H3 Image Generator, official image nodes (same as the studio today) | t2i, r2i |
| `krea2-headless/` | Krea2 image | t2i, i2i, identity-edit (+ optional ControlNet) |
| `zimage-headless/` | Z-Image Turbo image | t2i, i2i |
| `klein-headless/` | Flux2 Klein image | t2i, i2i, edit, inpaint, outpaint, faceswap |
| `qwen21-headless/` | Qwen Image 2.1 | t2i, i2i, ref to image, edit, pose |
| `upscale-headless/` | SeedVR2 image upscale (shared Krea2/Z-Image graph) | — |
| `video-rtx-headless/` | RTX video upscale / deblur (RTXVideoSuperResolution + TJ_RTXDeblur) | upscale / deblur / both |
| `music-headless/` | MusicMaker song / instrumental | engine: acestep \| minimax \| yue2 |

Each folder has its own `README.md` with the full `job.json` schema. This doc is the overview.

---

## Install (Mac)

```
git clone https://github.com/designloves2/AI-ONE-STUDIO
cp -r AI-ONE-STUDIO/krea2-headless   ~/.hermes/skills/krea2-generate
cp -r AI-ONE-STUDIO/zimage-headless  ~/.hermes/skills/zimage-generate
cp -r AI-ONE-STUDIO/klein-headless   ~/.hermes/skills/klein-generate
cp -r AI-ONE-STUDIO/upscale-headless ~/.hermes/skills/upscale
cp -r AI-ONE-STUDIO/music-headless   ~/.hermes/skills/music-generate
cp -r AI-ONE-STUDIO/qwen21-headless  ~/.hermes/skills/qwen21-generate
# h3-headless was delivered earlier — RE-COPY IT: it gained onetake/facerefine/imagegen/charsheet/imageupscale
# (and the flashvsr clip-upscale branch). Re-copy music-headless too (YuE2, tagging, melody ABC).
# (2026-12-22: facerefine changed again and needs ComfyUI-H3-FaceRefine-Plus on the ComfyUI PC)
```

## Call

```
node <pkg>/index.mjs --config comfy.json --job job.json [--dry-run] [--out ./result]
```

- **stdout** = one JSON object. `ok:true` → `outputs[]` (+ `localFiles[]` when `--out`).
  `ok:false` → `error` + `stage`.
- exit `0` ok, `1` failure, `2` bad invocation.
- Or `import { generate } from ".../index.mjs"`.

## `comfy.json` (one file, shared by every package)

```json
{
  "baseUrl": "https://comfy.tjnode.cloud",
  "headers": {
    "CF-Access-Client-Id": "<service-token-id>.access",
    "CF-Access-Client-Secret": "<service-token-secret>"
  },
  "timeoutMs": 1800000
}
```

`headers` = the Cloudflare Access **service token** for the comfy tunnel (Zero Trust → Access →
Service Auth → Service Tokens, then add it to the "comfy" application policy). Sent on every
request. `401`/`403` anywhere → `{ ok:false, stage:"auth" }`. Omit `headers` if the server is
reachable without Access (e.g. `http://127.0.0.1:8188` on the same box).

## `job.json` — quick reference

**krea2 / zimage (t2i / i2i)**

```json
{
  "mode": "t2i",
  "prompt": "a red bicycle on a white wall, morning light",
  "negativePrompt": "blurry, text",
  "width": 1024, "height": 1536,
  "steps": 8, "cfg": 1, "sampler": "euler", "scheduler": "simple",
  "seed": null,
  "i2iImage": "/abs/src.png", "i2iDenoise": 0.75
}
```

- `prompt` — a string, or `{ "positive": "...", "negative": "..." }`.
- `model` / `textEncoder` / `vae` — **omit normally**. Taken from the studio's ComfyUI config
  (`GET /krea2_one/config` / `/z_image_turbo/config`), so whatever the owner picked in the
  studio Settings panel is what runs. Pass them only for a one-off override.
- zimage also takes `shift` (ModelSamplingAuraFlow, default 3).
- krea2 also takes `control: { enabled, type:"depth"|"canny", image:"/abs", strength }` — the
  control-LoRA files come from the config.
- **krea2 identity edit** — `mode:"identity"`, `identityImage:"/abs/portrait.png"`, and
  `prompt` is the edit instruction. The identity-edit LoRA comes from the config
  (`identity_lora`); pass `identityLora` only to override. Needs `comfyui-krea2edit` on the
  server. Optional: `identityImageB`, `identityLoraStrength`, `identityFitMode`,
  `identityRefBoost`, `identityGroundingPx` (0 = native), `identityWidth`/`identityHeight`.
  `negativePrompt` is ignored (breaks identity grounding). Full schema: `krea2-headless/README.md`.

**klein (Flux2 Klein — t2i / i2i / edit / inpaint / outpaint / faceswap)**

```json
{ "mode": "t2i", "prompt": "a red bicycle on a white wall", "width": 1024, "height": 1536,
  "steps": 4, "cfg": 1, "seed": null }
{ "mode": "edit", "prompt": "put her in a red jacket", "editImage1": "/abs/a.png",
  "editImage2": "/abs/b.png" }
{ "mode": "inpaint", "prompt": "a vase of flowers", "inpaintImage": "/abs/src.png",
  "inpaintMaskImage": "/abs/mask.png", "inpaintDenoise": 0.85 }
{ "mode": "outpaint", "prompt": "the rest of the room", "outpaintImage": "/abs/src.png",
  "outpaintUp": 256, "outpaintLeft": 256 }
{ "mode": "faceswap", "faceswapTarget": "/abs/scene.png", "faceswapSource": "/abs/face.png",
  "bfsLora": { "name": "bfs.safetensors", "strength": 1.0, "enabled": true } }
```

- Klein fetches a **pre-made workflow JSON per mode** from the server (`/flux_klein/workflow_<mode>`)
  and patches it — so a reachable ComfyUI with the `flux_klein` pack is required even for
  `--dry-run`.
- `model`/`textEncoder`/`vae` from `GET /flux_klein/config` — omit normally. `kvCacheOverride`
  `"auto"` (on when the model name has `kv`) | `"on"` | `"off"`. `cfg` defaults to `5` for a
  `*base*` model, `1` otherwise.
- `i2i`: `i2iImage`, `i2iDenoise` (0.75), `i2iWidth`/`i2iHeight`. `edit`: `editImage1` (req),
  `editImage2`, `editSizeSource` (`"img1"` | `"manual"`). `inpaint`: `inpaintImage` +
  `inpaintMaskImage` (b/w). `outpaint`: `outpaintImage` + ≥1 of `outpaintUp/Down/Left/Right`
  (px), `outpaintPad{R,G,B}`. `faceswap`: `faceswapTarget` + `faceswapSource` + `bfsLora`.
- Full schema: `klein-headless/README.md`.

**upscale**

```json
{
  "image": "/abs/src.png",
  "ditModel": "seedvr2_ema_3b_fp16.safetensors",
  "vaeModel": "ema_vae_fp16.safetensors",
  "resolution": 2048
}
```

- `ditModel` / `vaeModel` are **required** (not in any config). Run
  `node upscale-headless/index.mjs --config comfy.json --list-models` to see what the server has.

**video-rtx (RTX video upscale / deblur — RTX only)**

```json
{ "op": "upscale", "video": "/abs/clip.mp4", "scale": 2.0, "quality": "HIGH" }
{ "op": "deblur",  "video": "/abs/clip.mp4", "quality": "HIGH" }
{ "op": "both",    "video": "/abs/clip.mp4", "scale": 2.0, "quality": "HIGH" }
```

- `op` = `upscale` | `deblur` | `both`. `quality` = `LOW|MEDIUM|HIGH|ULTRA` (default `HIGH`),
  used for both the deblur strength and the upscale quality. `scale` default `2.0`.
- `fps` default `24` — set it if the source clip isn't 24fps.
- "영상 업스케일 해줘. 2.0배율, HIGH옵션" → `{op:"upscale", scale:2.0, quality:"HIGH", video:"…"}`.
  "영상 디블러 해줘, HIGH옵션" → `{op:"deblur", quality:"HIGH", video:"…"}`.

**music (MusicMaker song / instrumental)**

```json
{ "engine": "acestep", "caption": "warm K-ballad, piano and strings, female vocal",
  "lyrics": "[Verse]\n...\n[Chorus]\n...", "duration": 210, "title": "Leaving at Dawn",
  "bpm": 72, "keyscale": "D minor", "vocalGender": "female" }
{ "engine": "minimax", "caption": "lofi hip-hop, rainy night", "instrumental": true, "duration": 120 }
```

- **`caption` and `lyrics` are finished text** — no LLM step here (prompt authoring stays with
  the Hermes prompt skill). `instrumental:true` forces no vocals. Album cover generation is not built in — Hermes can do it with krea2-headless then `POST /music_one/update_meta {patch:{coverImage}}`.
- `engine` = `acestep` (default, cleaner 48 kHz), `minimax`, or `yue2` (`yue2Mode` text2music | cover; cover needs `yue2CoverAudio` = local path; optional `yue2MelodyAbc`).
- **Tags/meta:** after generation the CLI POSTs `/music_one/save_meta`, so the server writes the meta sidecar + ID3/FLAC tags into the saved file before `--out` downloads it (`tagged` / `tagError` in the result). Always pass `title`. Model files come from
  `GET /music_one/config` — omit `dit`/`aceUnet`/etc. normally.
- Ace-Step reads `bpm`/`keyscale`/`timesignature` as structured inputs; MiniMax folds them
  into the caption text (it has no structured fields).
- `aceStages` = `[{steps,cfg,on?}]`; stage 1 always runs, 2 & 3 opt-in and sequential.
- Renders are long — bump `comfy.json` `timeoutMs` (a 3-min Ace-Step 3-stage can take 30+ min
  on a 16 GB card). Output type is `"audio"`; `format` `flac`|`mp3`|`opus`.
- Full `job.json` schema in `music-headless/README.md`.

## Output shape

```json
{
  "ok": true,
  "promptId": "1c3bc239-...",
  "outputs": [
    { "type": "image", "filename": "K2_00125_.png", "subfolder": "one_krea2",
      "url": "https://comfy.tjnode.cloud/view?filename=K2_00125_.png&subfolder=one_krea2&type=output" }
  ],
  "localFiles": ["/tmp/out/K2_00125_.png"],
  "seed": 12345, "steps": 8,
  "graphSubmitted": { }
}
```

`stage` on failure: `config | auth | upload | submit | generate | interrupted | timeout | download | network`.

Every `/prompt` carries the header `X-TJ-Node: 1`, so a Basalt LLM server on the ComfyUI PC leaves the GPU for the job
(node pack v1.102.3+). When the pack refuses a job because the GPU is in use, `stage` is `submit` and `error` is its reason; send the job again later.

## Verified against a live ComfyUI

- **krea2** — `--dry-run` t2i/i2i graph node-for-node identical to the studio's `buildGraph`
  output; real `t2i` submit → `K2_00125_.png` rendered → `--out` downloaded a valid 1.5 MB PNG.
  Identity edit (`mode:"identity"`) — `--dry-run` graph matches the studio's `buildIdentityGraph`
  (`Krea2EditModelPatch` / `Krea2EditGroundedEncode` + identity LoRA auto-pulled from
  `identity_lora`); real submit on a portrait → `K2_00167_.png` rendered → `--out` downloaded
  a valid 1.2 MB PNG.
- **zimage** — `--dry-run` t2i graph identical to the studio (`ModelSamplingAuraFlow`, clip
  type `lumina2`); real `t2i` submit → `ZIT_00092_.png` rendered → downloaded.
- **klein** — `--dry-run` t2i fetched `workflow_t2i` from the server and patched
  model/clip/vae/prompt/latent/sampler exactly as `src/tools/klein/graphBuilder.ts`; model
  files auto-pulled from `GET /flux_klein/config`. Real `t2i` submit → `FK_00049_.png`
  rendered → `--out` downloaded. i2i/edit/inpaint/outpaint/faceswap share the same patch
  helpers (port is line-for-line).
- **upscale** — `--dry-run` graph identical to the studio's `buildUpscaleGraph`;
  `--list-models` returns the server's 5 SeedVR2 files.
- **video-rtx** — `--dry-run` graph identical to the studio's `buildUpscaleGraph` RTX path;
  real `op:"upscale"` scale 2.0 / HIGH on a 544×352 clip → `srcclip_upscaled_00001_.mp4`
  rendered (822 KB, ~2.2× the source) → `--out` downloaded a valid `ftypisom` MP4.
- **music** — `--dry-run` acestep graph = 16 nodes (unet/shift/clip/vae/pos/neg/lat/sel +
  3× sched/SamplerCustom + dec/save), minimax graph = 9 nodes, both node-for-node identical
  to the studio's `buildMusicGraph`; model files auto-pulled from `GET /music_one/config`;
  vocal/BPM/key hints folded into the caption (minimax) or set as structured inputs (acestep);
  `SaveAudioAdvanced` dotted key `format.quality`. Real minimax 30 s instrumental mp3 submit
  → `MMM_00010.mp3` rendered → `--out` downloaded a valid 410 KB MP3.
- All `.mjs` pass `node --check`; `--help` runs with zero deps.

## Not in scope

Single output per call (except h3 `onetake` / `charsheet`, which run their own multi-submit sequence). No batching, no gallery, no post-processing chains.
Z-Image inpaint/rebg/controlnet/face-redraw are not ported (Krea2 t2i/i2i/identity and
ControlNet are). Klein's SeedVR2 upscale mode is not ported (use `upscale-headless/`);
its t2i/i2i/edit/inpaint/outpaint/faceswap are.
MusicMaker's LLM (caption/lyric authoring), built-in album cover generation, generation queue, and the Melody Editor UI
are not ported (file tagging IS done, via save_meta) — music-headless takes finished caption + lyrics and returns the raw
`SaveAudioAdvanced` file. Prompt authoring stays with the Hermes prompt skill — these
consume finished text.
