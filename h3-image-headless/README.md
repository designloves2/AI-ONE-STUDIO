# h3-image-headless — MiniMax H3 Image Generator (Hermes)

Runs the studio's **Image Generator** (official MiniMax H3 Image nodes) from the command line:
**Text to Image** and **Reference to Image**. Node 20+, no `npm install`.

```
node index.mjs --config comfy.json --job job.json [--dry-run] [--out ./result]
```

Install on the Hermes machine: copy this folder, e.g. `~/.hermes/skills/h3-image-generate`.

## comfy.json

```json
{
  "baseUrl": "https://comfy.example.com",
  "headers": { "CF-Access-Client-Id": "<id>.access", "CF-Access-Client-Secret": "<secret>" },
  "timeoutMs": 1800000
}
```

Omit `headers` when the server needs no Cloudflare Access.

## job.json

Text to Image:

```json
{ "mode": "t2i", "prompt": "a red bicycle against a white wall, soft morning light", "aspect": "2:3 Portrait", "megapixels": 1.0 }
```

Reference to Image (`<Picture N>` in the prompt = the N-th file of `refImages`):

```json
{ "mode": "r2i", "prompt": "the woman in <Picture 1> wearing the jacket from <Picture 2>", "refImages": ["/abs/person.png", "/abs/jacket.png"], "aspect": "3:4 Portrait" }
```

| field | default | note |
|---|---|---|
| `aspect` | `2:3 Portrait` | 9:16, 2:3, 3:4, 4:5 Portrait · 1:1 Square · 5:4, 4:3, 3:2, 16:9 Landscape · 21:9 Cinema |
| `megapixels` | `1.0` | or give both `width` and `height` (snapped to 32) |
| `steps` / `cfg` | `6` / `1` | |
| `sampler` / `scheduler` | `euler` / `simple` | |
| `shiftOn` / `shift` | `false` / `3` | |
| `promptWeight` | `true` | T2I only (H3 prompt weight) |
| `seed` | random | |
| `refImagesMp` | `1.0` each | `0` = send as uploaded |
| `loras` | none | `[{ "name", "strength" }]`, max 4; put trigger words in the prompt yourself |
| `model` / `clip` / `vae` | studio settings | normally omit |
| `saveSubfolder` | studio settings | |

## Output

stdout is one JSON object. `ok:true` has `outputs[]` (and `localFiles[]` with `--out`), `seed`,
`resolution`, `metaSaved`. `ok:false` has `error` and `stage`. Exit code 0 / 1 / 2 (bad arguments).

## Not included

The prompt is used as given (no Auto Enhance / Refine / translation, no Asset Library `@` tokens,
one image per call). Character Sheet and image upscale are in `h3-headless/`; its `imagegen_*`
modes use the older video pipeline, not these official nodes.

`--dry-run` reads the server's settings and prints the graph; it uploads and renders nothing.
