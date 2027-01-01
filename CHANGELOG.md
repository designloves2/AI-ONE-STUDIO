# Changelog

이 프로젝트의 주요 변경 사항을 기록합니다. 형식은 [Keep a Changelog](https://keepachangelog.com/)를
느슨하게 따릅니다. 아직 버전 태그를 매기지 않고 있어 날짜 단위로 묶었습니다.

## [0.69.2] — 2027-01-02

### Removed
- **CrispVAE is gone, MiniMax H3 videos are decoded by the normal Video VAE again.** The fast decoder that v0.69.0 made the default leaves faint horizontal lines every 128 px. The node pack compared both decoders on 19 clips and the lines were stronger with CrispVAE in all of them, most of all with Split Sigma. Decoding takes as long as it did before v0.69.0. Settings > H3 Model has one "Video VAE" again, and the `h3-headless` CLI follows (PORT_LEDGER 215, node v1.103.1).

Nothing to do after the update, a CrispVAE choice saved earlier is ignored. You can delete the `ComfyUI-H3-CrispVAE` folder in `custom_nodes` and `minimax_h3_crispvae_int8_convrot.safetensors` in `models/vae`. Clips made with v0.69.0 or v0.69.1 keep their lines; generate them again if you can see them.

The installer fix of v0.69.0 stays: it reaches the last pack of its list. If you installed with v0.63.0 – v0.68.1, run `install_comfyui_dependencies.bat` again and restart ComfyUI to get ComfyUI-H3-FaceRefine-Plus.

## [0.69.1] — 2027-01-01

### Fixed
- MiniMax H3 settings in RunningHub mode: Video VAE 2 no longer says that CrispVAE is not installed. That mode lists RunningHub's models, so it cannot tell what is on this PC.

If you installed with v0.63.0 – v0.68.1, run `install_comfyui_dependencies.bat` again and restart ComfyUI: until v0.69.0 the installer skipped ComfyUI-H3-FaceRefine-Plus, which H3 Face Refine needs.

## [0.69.0] — 2027-01-01

Run `install_comfyui_dependencies.bat` again, then restart ComfyUI. Needs ComfyUI-TJ_NODE_STUDIO_ONE v1.103.0 or later; with an older pack the Video VAE decodes as before.

### Added
- **MiniMax H3 decodes 2.3–2.5x faster.** The step that turns the finished latent into frames uses CrispVAE ([ComfyUI-H3-CrispVAE](https://github.com/dheeai/ComfyUI-H3-CrispVAE)) by default: 10 seconds at 1088x1920 take 35 s instead of 81 s on an RTX 5060 Ti 16GB (measured in the node), with nearly the same picture. Put `minimax_h3_crispvae_int8_convrot.safetensors` (1.6 GB) from [indhic-ai/MiniMax-H3-CrispVAE](https://huggingface.co/indhic-ai/MiniMax-H3-CrispVAE) in `models/vae`. It applies to every H3 video: generation, Split Sigma, Face Refine, and the H3 and TaoMate upscales, also in the `h3-headless` CLI. The image modes stay as they are (PORT_LEDGER 214).
- **Two video VAEs in the settings.** Settings > H3 Model: "Video VAE 1 · Official" encodes, and decodes without CrispVAE; "Video VAE 2 · CrispVAE" is the fast decoder: Automatic (default), one CrispVAE file, or Off.
- The installer installs and updates ComfyUI-H3-CrispVAE. The model file is not downloaded.

### Changed
- **Without CrispVAE nothing changes.** If the pack or the file is missing, if a clip needs more VRAM than the card has, if CrispVAE fails, or on RunningHub, the normal Video VAE decodes.

### Fixed
- The installer never reached the last pack of its list, so ComfyUI-H3-FaceRefine-Plus (needed by H3 Face Refine since v0.63.0) was not installed. If you installed with v0.63.0 – v0.68.1, run it again and restart ComfyUI.

## [0.68.1] — 2027-01-01

### Fixed
- RunningHub mode: an OpenRouter answer that carries its thinking in the text (`<think>…</think>`) no longer leaves it in the prompt. Only the answer is used, as in the node.

## [0.68.0] — 2027-01-01

### Added
- **Choose how much the model thinks.** The Thinking setting (all LLM calls, every tool; still off by default) also lists the levels of the chosen model, for example low / high / xhigh. They are read from the model's own server (OpenRouter, Connect Custom), because every model has other ones; a model without the chosen level uses its own default. Local GGUF and ComfyUI Native models stay at off / on. It also works in RunningHub mode. Needs ComfyUI-TJ_NODE_STUDIO_ONE v1.102.7 or later and a ComfyUI restart; with an older pack the list stays at off / on (PORT_LEDGER 212).
- MiniMax H3 settings: the "H3 → LTX 2.5" instruction can be edited, next to the ✨ instruction of LTX Upscale.

### Changed
- With Thinking on, OpenRouter and Connect Custom calls get more output tokens and up to 10 minutes, and an answer that was used up by thinking says so.
- Basalt switch: the text tells the new behavior of node v1.102.7. Only the model is unloaded, so other programs can still use Basalt while this app works.

### Fixed
- The settings of the nine image tools save only what was changed on that page, like MiniMax H3 and LTX 2.5 below. Save All sent every value the page was holding, so a page opened earlier could put old settings back (PORT_LEDGER 211, node v1.102.7).
- Saved settings that a new browser did not show, and that Save All then replaced with the built-in value: the two LTX instructions (MiniMax H3, LTX 2.5), the distilled LoRA switch and strength and the Turbo LoRA strength (LTX 2.5), the negative prompt (Flux 2 Klein, SDXL, Moss) and the SAM3D model file (Qwen 2.1).
- "Save & continue" stays on the page when nothing was saved, and the OUTPUT tab shows every saved folder, also of tools that were not opened yet. A folder that could not be saved stays in its field and is sent again with the next try.
- MiniMax H3 settings: the instruction of LTX Upscale ✨ is visible. Its box looked empty, and typing into it replaced the text that was there.
- MiniMax H3 and LTX 2.5: a page left open no longer puts old settings back. Save Current Setting, and every pick in the LLM window of Prompt Edit, sent all the values that page was holding, so an LLM address or a model changed somewhere else since came back as the old one. Only what was changed on that page is saved now (PORT_LEDGER 210, node v1.102.6).
- MiniMax H3 and LTX 2.5: the save button says "⚠ Not saved — ComfyUI is not answering" instead of "✓ Saved!" when nothing was saved. If the settings could not be read when the page opened, the first click reads them and saving needs a second one.

## [0.67.0] — 2027-01-01

### Added
- A line at the bottom center of every page tells what the local LLM server on this PC (Basalt, LM Studio, Ollama) is doing while ComfyUI needs the VRAM: unloading, unloaded, seconds until it loads again, loading, loaded. It sits above the 🧠 LLM line and comes back after a reload. Needs ComfyUI-TJ_NODE_STUDIO_ONE v1.102.5 or later and a ComfyUI restart; with an older pack nothing changes (PORT_LEDGER 209).

## [0.66.0] — 2026-12-30

### Added
- **Basalt LLM server** switch, right under Thinking in every LLM settings window (off by default, one value shared with the nodes, shown only on a PC where a Basalt server runs). While it is on, Basalt leaves the VRAM before a generation or a local LLM of this app and comes back one minute after the last job. RunningHub, OpenRouter and servers on other PCs never unload it. In RunningHub mode, LLM calls to a server on this PC go through the node pack while the switch is on, so the same rule applies to them. Needs ComfyUI-TJ_NODE_STUDIO_ONE v1.102.3 or later and a ComfyUI restart; with a pack before v1.102.0 nothing changes (PORT_LEDGER 208).
- Headless CLIs: their jobs follow the same Basalt rule, and a job refused because the GPU is in use prints just the reason.
- When Basalt also writes the translations, a generation is sent after the running translations have finished. Stop ends the wait and nothing is sent.

### Changed
- ComfyUI Native model lists show safetensors files only, in every tool (LLM, H3 / LTX LLM Setting, Music, Translation). GGUF files belong to the Local GGUF backend. A GGUF saved earlier under ComfyUI Native shows as "— choose a model —"; the saved value itself is not changed (PORT_LEDGER 207, node v1.101.4).
- No model is picked for you any more. An empty choice, or a saved GGUF file that is gone, shows "— choose a model —", and Write / Enhance / Refine / translation stop with a message that says which setting is missing.

### Fixed
- Translation settings: the result of "Connect & test" stays on screen instead of disappearing at once.
- H3 and LTX: a refused job no longer shows an empty "()" after the message.
- Model files added or removed while a page is open show up in open settings by themselves (LLM, Translation, H3, LTX, Music, Prompt Edit).
- Saved LLM settings are no longer overwritten when the server answers late or TJ_NODE's local LLM is missing: nothing is saved until the server's settings have arrived, and the chosen backend stays as it is.
- Prompt Edit no longer writes its tool's default Model Format into the shared settings, and ✨ Prompt Enhance uses the tool's own format instead of the one another tool left there.

## [0.65.0] — 2026-12-23

### Added
- **Free memory** (🗑, left of Settings; in the top bar on phones): unloads every model from VRAM and RAM and clears ComfyUI's cache, then shows how much was freed. One button for every tool; it is disabled while ComfyUI is not connected (PORT_LEDGER 205).

### Fixed
- MiniMax H3 and ITDA: the settings window no longer covers the two menu rows, so "Close" at the top right can be clicked. Same method as the other tools (PORT_LEDGER 203).
- MiniMax H3: Postprocess no longer shows "waiting in the ComfyUI queue (0 pending)" while it is running. The waiting notice is now read from ComfyUI's own queue for every H3 run, so it also appears in runs that never showed it (Face Refine, LTX Upscale, clips).
- MiniMax H3 Face Refine: with a Random seed, the seed on screen is the one that is rendered.
- Stop ends only this screen's own job on every tool. It no longer sends the global interrupt, so jobs of other apps on the same ComfyUI keep running, and a job that is still waiting is taken out of the queue (PORT_LEDGER 204).
- Stop also works before anything is sent (prompt being written or translated) and no longer frees the screen after 6 seconds while the job runs on; H3 and LTX do not start the next clip after a Stop.
- A job that ComfyUI has dropped (restart, queue cleared) ends with a message instead of waiting forever; the Next Gen queue runs it again.
- Music: cancelling while the lyrics or the cover are being made no longer sends the song.
- Next Gen and Reuse show the seed and its mode that are really used, on every tool. H3 Image and Character Sheet follow +1 / -1. The FlashVSR "Seed control" setting works, also in the galleries.
- MiniMax H3: the LIVE preview switch is remembered after a reload.
- Krea2: the Turbo switch is redrawn when a queue entry is put on the panel.
- Image tools: a failed prompt translation is recorded as an error by the Next Gen queue instead of counting as done. A Stop is not shown as a failure.
- MiniMax H3 gallery: the FlashVSR "Seed control" box is now on the screen (it was missing from the Upscale options).
- Anima and Moss: the button that frees memory did nothing, because its request had no body. Replaced by the shared button below.
- Video and audio players that are closed, replaced by a redraw, or only read for their size or frames now let go of the file. Left open, a few of them on large files could stop ComfyUI from sending or receiving any other file (PORT_LEDGER 206).
- Music: when the automatic title could not be written (LLM error), a finished song was marked "Failed" and its settings were not saved. The song is now kept with a title made from its text (PORT_LEDGER 206).

### Removed
- Qwen 2.1 and 2511 EDIT: "Output Size Source", which had no effect.

## [0.64.2] — 2026-12-23

### Fixed
- MiniMax H3 and LTX 2.5: when ComfyUI does not answer, the page says so ("ComfyUI에 연결할 수 없습니다. Manager에서 확인하세요") instead of claiming that every node pack is missing. The same text appears in Settings and when Generate is pressed (PORT_LEDGER 202).
- The message goes away by itself within seconds after ComfyUI is back, and the model lists are read again; no reload is needed.

## [0.64.1] — 2026-12-23

### Changed
- Phones: galleries are readable again. The folder tree is a dropdown on top instead of a column beside the pictures, pictures start two in a row, and the phone keeps its own picture size (PORT_LEDGER 201).
- Phones: the gallery header shows Select, Menu, Close, Privacy and Show/Hide; the other buttons are inside Menu. The model tabs are one dropdown.

The desktop layout is unchanged.

## [0.64.0] — 2026-12-23

ComfyUI side: ComfyUI-TJ_NODE_STUDIO_ONE v1.101.0 or newer is required, then restart ComfyUI.

### Added
- One Thinking switch for every LLM call (prompt writing, picture analysis, translation, MusicMaker), off by default. It is in every LLM settings tab and in Translation, whatever the backend, and a change shows everywhere (node v1.101.0, PORT_LEDGER 200).
- RunningHub mode: the web server's own OpenRouter and Connect Custom calls follow the switch. A model that cannot turn thinking off is asked for less, then asked as before.

### Changed
- The `thinking` checkbox of the ComfyUI native Generate Text details is gone; the switch replaces it.

### Fixed
- `h3-headless` Face Refine matches the web app: ComfyUI-H3-FaceRefine-Plus paste-back, no broken last frames, denoise 0.30 (PORT_LEDGER 197).
- RunningHub mode: a Face Refine job that runs on the local ComfyUI (H3 First Block Cache, for example) copies its clip for every loader, not only one (PORT_LEDGER 198).
- RunningHub mode: pictures read by the built-in ComfyUI LLM on the local ComfyUI are copied there first (PORT_LEDGER 199).

## [0.63.0] — 2026-12-22

Run `install_comfyui_dependencies.bat` again (new pack: ComfyUI-H3-FaceRefine-Plus), then restart ComfyUI.

### Added
- Qwen Image 2.1: ANGLE mode after POSE, with the Qwen 2511 camera panel. Needs the LoRA `qwen-image-2.1-qma-camera-angles.safetensors`, picked in Settings. "→ Angle" is in every Send to list (node v1.100.0, PORT_LEDGER 196).

### Changed
- H3 Face Refine puts the face back with ComfyUI-H3-FaceRefine-Plus (fixed values). One Denoise strength (0.30) replaces the size multipliers; Feather and Colour match are gone. A saved 0.40 moves to 0.30 once. RunningHub still uses the old paste-back.
- The CodecOPSD icon shows only on H3 video screens. Switch settings open above the icon row, so the icons stay in place.
- Qwen 2511 ANGLE uses the node's panel: degree values, lists that follow the drag, gallery pick, and dragging by touch.

### Fixed
- H3 Face Refine: broken last frames when the length is not 17k+5; the CodecOPSD LoRA no longer loads there.
- Qwen 2511 ANGLE: high-angle and low-angle were swapped in the prompt.
- A picture keeps the settings it was made with, even when the panel changes during the render (image models and H3 Image).
- Postprocess TaoMate-RefVSR uses the references of every Reference clip, and reads the clip's size first when it is not known.

## [0.62.0] — 2026-12-22

### Added
- One icon row above SEED: Grain, Camera, Turbo, CodecOPSD, on every image tool, UPSCALE, H3 video and H3 Image Generator. What a screen cannot use is greyed out; options open below only while on (node v1.99.0, PORT_LEDGER 195).
- H3 Reference: CodecOPSD (local only, on by default; nothing is applied until its LoRA is picked). Non-commercial license, so it is not installed automatically; README explains how to install it.
- H3 Upscale and Postprocess C. Upscale: TaoMate-RefVSR (local only). Runs above "Max load" are refused before they start. The installer script adds its node pack.

### Changed
- Split Sigma keeps the node cache after a clean finish, so the LOW steps are not computed again when the seed and Start MP stay the same.
- README and NOTICE credit TaoMate-RefVSR and CodecOPSD.

## [0.61.0] — 2026-12-21

### Added
- "Load All" beside "Load more" in every image and video gallery, picker and import window (node v1.98.7, PORT_LEDGER 194).

### Changed
- Video pickers show the whole frame (Masonry by default, Grid/Masonry button and size slider). Video cards are still pictures; a `<video>` exists only while the pointer is over a card.

## [0.60.3] — 2026-12-21

### Fixed
- Gallery thumbnails are kept in the browser (memory + IndexedDB) instead of being downloaded again; image galleries keep the loaded count when reopened (node v1.98.6, PORT_LEDGER 193).

## [0.60.2] — 2026-12-21

### Fixed
- Galleries keep the loaded pictures and the scroll position after delete, move, Tools, Grain and (image galleries) turning Select on or off (node v1.98.5, PORT_LEDGER 192).

## [0.60.1] — 2026-12-21

### Changed
- Krea2 EDIT and Identity Edit panels match the node (v1.98.4): EDIT has its own source / reference cards, sliders replace number boxes, English notes (PORT_LEDGER 191).

## [0.60.0] — 2026-12-21

### Added
- Krea2 **EDIT** tab (node v1.98.2): an instruction edit that redraws only the changed region, local only. Send to / gallery "→ Edit". Needs `comfyui-krea2-efficient-edit` (added to the installer). Thanks to BenDLH and Conrad Locke (PORT_LEDGER 190).

## [0.59.1] — 2026-12-20

### Changed
- "Use Korean translation" is one switch for all image tools (H3 and LTX keep their own).
- Pad color: a color chip that opens a 240px square palette; removed from the Translation tab (node v1.97.5 / v1.97.6, PORT_LEDGER 189).

### Fixed
- LLM and Translation settings windows show the current values when they come back into view.

## [0.59.0] — 2026-12-20

### Added
- Translation settings (Llama GGUF): a Thinking choice, Off (answer at once) by default or On (model default) (node v1.97.3, PORT_LEDGER 188).

## [0.58.2] — 2026-12-20

### Fixed
- AnyFlow2 is local only: with RunningHub on it is disabled in the Turbo list, and Generate stops with a message instead of dropping it and sending a full-step paid render (node 6648407, PORT_LEDGER 187).

## [0.58.1] — 2026-12-20

### Added
- `install_comfyui_dependencies.bat` installs the AnyFlow2 node pack (NVlabs/AnyFlow, branch `anyflow2-comfyui`, folder `AnyFlow2`). The LoRA `.pt` files are still a manual download.

## [0.58.0] — 2026-12-20

### Added
- AnyFlow2 turbo (4 steps, `.pt` files, custom_nodes/AnyFlow2) with Split Sigma support (node 19bd314, PORT_LEDGER 185).
- Split Sigma latent upscaler choice 3D | 2D, and tile n/N progress with ETA for the Tiled upscaler.

### Changed
- Turbo choices are now None / Turbo LoRA (Basic) / AnyFlow2; presets that need a removed method are hidden.

### Removed
- The Larry v4 and SLA turbo methods (saved values open as None).

## [0.57.0] — 2026-12-17

### Added
- Optional Film Grain switch on the image tools, UPSCALE and H3 Image T2I/R2I (TJ_FilmGrain, local only), order Film Grain, Camera Prompt, Turbo Mode, SEED (node v1.96.13, PORT_LEDGER 184).
- Gallery ✨ Grain: select pictures, Apply, saves `<name>_grain_NNNNN.png` next to the original with its settings copied.

### Changed
- Camera Control is now called Camera Prompt.

### Fixed
- H3 image gallery: leaving select mode clears the card borders.

## [0.56.0] — 2026-12-17

### Added
- H3 Postprocess: G. Motion Smooth (TJ_MotionSmooth, local only); Resize is now H and still runs last (node v1.96.9 / v1.96.10, PORT_LEDGER 182).
- Add Grain uses Film Grain (TJ_FilmGrain) with an Animated option, GLSL path kept as fallback (node v1.96.11).
- Big clips are processed in pieces and joined with ffmpeg (node v1.96.12, PORT_LEDGER 183).

## [0.55.2] — 2026-12-16

### Added
- Local GGUF reference-image analysis: "Analyze images" setting, One image at a time (default) or All images at once, for H3 and LTX 2.5 Prompt Write (node v1.96.8, PORT_LEDGER 181).

## [0.55.1] — 2026-12-15

### Fixed
- LLM settings (e.g. the mmproj file) no longer revert to an old value: only the keys just changed are sent to the server, not this browser's whole cached copy (node v1.96.7, PORT_LEDGER 180).

## [0.55.0] — 2026-12-15

### Added
- Choose the pad color for H3 / LTX reference images: a color palette and a hex box in the ComfyUI native Generate Text details (node v1.96.6, PORT_LEDGER 179).

## [0.54.2] — 2026-12-15

### Fixed
- Reference pictures for the built-in (native) image analysis in H3 and LTX 2.5 are padded, not center-cropped (node v1.96.4, PORT_LEDGER 178).

## [0.54.1] — 2026-12-13

### Fixed
- LTX 2.5: a clip that finished while the page was closed is taken over after the reload instead of being rendered again (node v1.96.3, PORT_LEDGER 177).

## [0.54.0] — 2026-12-13

### Added
- Next Gen queue shared by video (MiniMax H3, LTX 2.5) and every image model and UPSCALE: add from any screen, runs one at a time, results stay on the screen they came from, survives a reload, Stop pauses (node v1.96.x, PORT_LEDGER 176).
- Backend lock (🔒) next to the local / RunningHub switch.

### Changed
- Next Gen saves a painted mask first, so Save Mask is not needed.
- Window close buttons read "Close" instead of ✕.
- UPSCALE: the run buttons sit at the bottom of the left column, like the other screens.

### Known limitations
- After a reload, an LTX 2.5 render that was started directly (not from the queue) may be generated once more.

## [0.53.2] — 2026-12-13

### Fixed
- Live sampling preview for custom-sampler graphs (Ideogram 4.6): guider nodes get the preview model too (node v1.95.3).
- Preview frames no longer go missing when ComfyUI reuses another graph's cached preview node (PORT_LEDGER 175).

## [0.53.1] — 2026-12-13

### Fixed
- Menu row: the divider before Image Editing moves to the second line with its group (PORT_LEDGER 174).

## [0.53.0] — 2026-12-13

### Changed
- Desktop (node Image Studio ONE layout, PORT_LEDGER 173): a second menu row — Asset · video tools · image models · UPSCALE · Gallery · Settings. The screens' own Asset / Settings / Gallery buttons move there; Settings is one window with tabs (tools, LLM, Translation, Common, OUTPUT) and an Unsaved changes popup. The phone layout is unchanged.

### Fixed
- Turbo Mode sets CFG to 1 while on and puts the earlier value back when off.
- Anima: the Turbo switch stayed "no Turbo LoRA" when the LoRA arrived late from the server settings.

## [0.52.0] — 2026-12-13

### Added
- Turbo step settings (node v1.95.0, PORT_LEDGER 172): "Steps with this LoRA" for every image tool; Turbo Mode shows and uses that count and puts the earlier one back.
- Ideogram 4.6 EDIT always shows the step field; each Turbo LoRA has its own step count.

## [0.51.0] — 2026-12-13

### Added
- UPSCALE tab: local / RunningHub switch for Kandinsky, VOSR and SeedVR2 (node v1.93.0, PORT_LEDGER 171).

### Changed
- Kandinsky uses the ComfyUI-KandinskySR pack (model file + FLUX VAE, x2 / x4). It is no longer treated as local-only.

### Fixed
- Kandinsky upscaling failed because the old node is not on the ComfyUI server any more.

## [0.50.0] — 2026-12-13

### Added
- Ideogram 4.6 (node v1.94.0, PORT_LEDGER 170): T2I with a box Layout editor, EDIT with turbo LoRA and Snapback, the model's own Magic Prompt (Prompt Enhance / Auto Prompt), Korean read view, its own gallery (`output/one_ideogram46`), Send to and picker tab. Model weights: Ideogram 4.6 Non-Commercial.

## [0.49.1] — 2026-12-13

### Fixed
- With the RunningHub backend, a Kandinsky upscale now runs on the local ComfyUI instead of being sent to RunningHub (PORT_LEDGER 169).

## [0.49.0] — 2026-12-12

### Added
- UPSCALE tab (node v1.92.0, PORT_LEDGER 168): Kandinsky, VOSR and SeedVR2 in one screen with its own output folder `output/one_upscale`, gallery, compare view (one zoom / bar position for all methods) and settings saved with each picture.
- "Upscale" in the All gallery, the image picker and Send to.
- Installer runs the node pack's Kandinsky setup (node, packages, model files).

### Changed
- The UPSCALE mode is gone from Krea2, Z-Image, Anima, Qwen 2.1, Qwen 2511 and Flux2 Klein. SDXL keeps ESRGAN and Refiner only.

## [0.48.0] — 2026-12-11

### Added
- Prompt History shows every model (node v1.91.0, PORT_LEDGER 167): tabs for this model, **All** (newest first, the same prompt once) and each other model with prompts, H3 Image and the image models both ways. Click a prompt to load it into the current model.

## [0.47.0] — 2026-12-11

### Changed
- H3 Image Prompt Edit: Write and Enhance are one button, "✨ Prompt Enhance Write". With "이미지 보고 쓰기" checked (default) and a picture present it writes from the picture and the box text; otherwise from the text alone (node v1.90.0, PORT_LEDGER 166).
- R2I works with any LLM backend, Local GGUF included: the vision model reads each reference picture first, then the prompt model writes.

### Added
- Settings → Image LLM (H3): "비전도 프롬프트와 같은 모델 사용 (MiniMax H3 이미지)".

## [0.46.1] — 2026-12-11

### Fixed
- Image models generate one picture at a time (node v1.89.8, PORT_LEDGER 165): while one model generates, every other image model's Generate button reads "⏳ <model> generating…", is dimmed and ignores clicks. The Qwen 2.1 Folder Sequence holds it until the whole folder is done.
- The Generate button of the image tools is labelled "▶ Generate", as in the node.

## [0.46.0] — 2026-12-11

### Changed
- MiniMax H3 Write now asks for natural, not AI-looking video: the node's realism rules are added to every Write request, before the creative brief (node v1.89.7, PORT_LEDGER 164). Refine and the system prompts are unchanged.

## [0.45.0] — 2026-12-11

### Added
- One gallery for every image model (node Image Studio ONE, PORT_LEDGER 163): 🖼 opens a tab strip with **All** and the 8 models. All shows every model's pictures newest first (model filter, Load more); a click opens the picture in its model's gallery.

### Changed
- **Send to** under the preview and in the gallery viewer now picks any model and function (39 targets), replacing each model's own buttons.

## [0.44.9] — 2026-12-10

### Fixed
- RunningHub without an API key or workflow ID now says so: a box to enter them opens, and the backend line (top bar and above Generate) reads "⚠ RunningHub ... 미입력" instead of the plain backend name (PORT_LEDGER 162).

## [0.44.8] — 2026-12-10

### Fixed
- Qwen 2.1: pressing Stop no longer shows "Generation error: generation failed". The history poll treats an interrupted run as a silent cancel (node v1.86.0, PORT_LEDGER 161). Klein already kept its Inpaint/Outpaint settings.

## [0.44.7] — 2026-12-09

### Added
- The version is shown next to the app name: browser tab and desktop window title read "AI ONE STUDIO v0.44.7". The tab title comes from `package.json` (Vite `__APP_VERSION__`); the desktop window title is set from the app's own version (`src-tauri/src/lib.rs`), which the release sync keeps equal to `package.json`.

### Removed
- LTX 2.5 no longer has the 🔎 RunningHub buttons (model boxes and LoRA rows) or RunningHub memory: the node does not connect LTX 2.5 to RunningHub.

## [0.44.6] — 2026-12-09

### Fixed
- SeedVR2 DiT / VAE boxes now keep their own local and RunningHub value like every other model box (the node does this for every box that holds model files); before, switching the backend left the other backend's name in them.

## [0.44.5] — 2026-12-09

### Removed
- The question that asked for a RunningHub file name when a run was refused (node v1.80.5 removed `askName`), and the remembered aliases it wrote. A refused run now stops with "RunningHub에 없는 모델입니다: <파일>. 모델 설정에서 🔎 RunningHub로 골라 주세요." (same words as the node, also in the server-only checks).

## [0.44.4] — 2026-12-09

### Changed
- Local / RunningHub model memory now works exactly like the node (rh_models.js): every model file box keeps {local, rh} under "<tool>:<box index>", and the value is swapped the moment the backend changes (stale-row check included). Replaces the web-only per-setting id memory and the LoRA value pairs.

## [0.44.3] — 2026-12-09

### Fixed
- RunningHub points and account type did not show on pages without the switch above Generate (home, gallery, and others): the top bar asked nobody. It now asks the account route itself (this server in RunningHub-only mode, the node pack otherwise) on load and every 20 s, and shows the "충전 필요" notice below 1000P.

## [0.44.2] — 2026-12-09

### Removed
- The top bar "☁ 파일" button and its window where model file names had to be typed by hand. Model names now come only from the 🔎 RunningHub picker (search, the known-name list for VAE / text encoder, and the picker's own free exists-check card).

### Changed
- The model existence check now runs by itself in the background (once, then once a day) instead of after the typing window.

## [0.44.1] — 2026-12-09

### Fixed
- SeedVR2 on RunningHub: the DiT / VAE boxes in the image tools' Upscale panels now offer only names RunningHub's loaders accept (asked with a free check, not the library search, which shows names the loader refuses). A SeedVR2 name outside that list stops before sending with "RunningHub에 없는 모델입니다 …" (node v1.80.4).

## [0.44.0] — 2026-12-09

### Added
- RunningHub model picker (`🔎 RunningHub`) in LTX 2.5 settings (model, text encoder, video / audio VAE) with separate local / RunningHub values.
- The picker also works when a local ComfyUI is running and RunningHub is only switched on for that screen (search goes through the node pack's key); flipping the screen switch brings back the matching model, text encoder, VAE and LoRA values.

### Fixed
- A RunningHub model name is no longer reset to "none" when an image tool's settings load (Anima, Klein, Krea2, Moss, Qwen 2511, Z-Image, Qwen 2.1).
- Qwen 2.1: RunningHub picks are not written to the shared server config; the screen's own pick is restored over the server value.

## [0.43.1] — 2026-12-09

### Fixed
- A model picked from RunningHub no longer turns into "none" when a box is rebuilt (reload, model refresh, adding or deleting a LoRA row): a saved name the list does not hold stays visible in every model box (`searchableSelect`). A search typed while an earlier one is loading now runs and the late old answer is dropped (node v1.80.3).

## [0.43.0] — 2026-12-09

### Added
- The RunningHub model picker (`🔎 RunningHub`) is now in the model settings of Anima, Klein, Krea2, Moss, Qwen 2.1, Qwen 2511, SDXL and Z-Image too (UNet / text encoder / VAE / checkpoint), not only H3 and LoRA.
- Local and RunningHub values are kept separately for those settings and for LoRA rows; switching the backend brings back the right one.
- A model that RunningHub does not have is stopped before sending: "RunningHub에 없는 모델입니다: … 모델 설정에서 RunningHub 목록으로 골라 주세요."; an empty model says "설정에서 H3 모델을 선택하세요".

### Changed
- Backend switch problems (no ComfyUI, missing key, links that cannot open) and the "turn this off first" messages now show on the page (`toast`) instead of a browser alert box; switching to RunningHub no longer asks for confirmation.

## [0.42.0] — 2026-12-09

### Added
- RunningHub model picker for a computer with no ComfyUI (node SPEC_RELAY_RH_MODEL_SEARCH.md, node v1.80.x): a `🔎 RunningHub` button beside the H3 model settings (UNet, text encoder, VAE) and every LoRA picker, only while RunningHub is the backend. One modal with a type select (UNet / LoRA / Checkpoint / GGUF / VAE-text encoder), search on button / Enter / type change, cards with thumbnail, base model and trigger words, "더 보기". The key stays on the server (`/aos/cloud/models/search`).
- Typed text encoder / VAE names are checked on RunningHub (free) before they are used; known names `ae`, `qwen3vl_4b`, `qwen3.5_9b` are listed.
- Each H3 model setting keeps its own local and RunningHub value: a RunningHub pick never overwrites the local one.

## [0.41.1] — 2026-12-09

### Fixed
- A computer that never had a ComfyUI (first install, RunningHub only) now always uses RunningHub: the saved "local" choice is ignored and switching to local is refused with a message (`server-lib/cloud/index.mjs`, `comfy_seen`).
- Switching back to RunningHub from local no longer says "enter API Key" when the settings simply could not be read (no ComfyUI); it switches the server to RunningHub instead.
- Face Refine and the other RunningHub-capable modes stay open on RunningHub: the orange "UNET not set" warning is replaced by a hint "설정에서 H3 모델을 선택하세요" and Generate does the blocking.

## [0.41.0] — 2026-12-09

### Added
- RunningHub notices for low points (under 1000P), empty balance and missing subscription, with the recharge / subscribe pages (also linked in the RunningHub settings).
- Face Refine: Start / Length range; the refined range is joined back into the whole clip (`_full.mp4`), both files stay in the gallery.
- The RunningHub backend line shows the remaining points, live while a task runs.
- Face Refine runs on RunningHub (one pass, and one charge, per picked person).
- Without the local ComfyUI, Manual face selection becomes "Click a face in the video".

### Changed
- RunningHub: when this computer's ComfyUI is not answering, the green-dot (Local Backend) items are greyed out and cannot be picked; they come back by themselves when it answers again.

## [0.40.0] — 2026-12-09

### Changed
- Image tools: the Asset Library is now inside the gallery picker (top of the left column, with categories and search); the separate button and popup are gone.

### Added
- Image tools: an **Asset** tab in front of the modes, showing image assets only.

## [0.39.1] — 2026-12-09

### Fixed
- To Asset: registering a picture the library already holds no longer renames or re-tags the existing asset. It says so and changes nothing.

## [0.39.0] — 2026-12-09

### Added
- Image tools (the 8 of them, and their Prompt Edit image box): the gallery picker has a **📦 Asset Library** button; the picked image asset is copied into ComfyUI's input folder and used like a gallery pick.
- **📦 To Asset** on the result line of the 8 image tools, and on a finished H3 Image Generator result: register it in the Asset Library (name, category, sub-category, tags, note). A name already in use is warned about, with a free name suggested, and is not registered.

## [0.38.3] — 2026-12-09

### Changed
- RunningHub, H3 video: Audio lock, RefMod, One-Take, the Tiled upscaler, ReCaVSR during generation, FirstBlockCache and H3 Memory Opt + Sparse are disabled and left out of the run (with a notice) instead of moving the whole job to this computer. Saved values stay.
- Post-processing that runs here as a whole keeps the green dot (Skin Retouch, Film Grain, ReCaVSR, Latent Upscale Use H3 / Tiled, Resize Ratio).
- The Acc 8Step LoRA is treated like any other LoRA (no greying, dot, local switch or refusal). Earlier tests saw it fail on RunningHub with points charged.

Node v1.76.4, ledger row 141. Not run on the real RunningHub.

## [0.38.2] — 2026-12-08

### Added
- RunningHub: "GPU 24GB / 48GB" list beside the H3 backend line (default 24GB). Every other screen always runs on 24GB; the Standard / Plus setting is gone.
- RunningHub: a task left running after a reload or a closed window is offered at the bottom right (receive / cancel).
- RunningHub: stop button in the gallery's post-processing (it does not cancel the main generation).

### Fixed
- RunningHub: Stop cancels the task at once; a refused cancel is shown with the task number; giving up after repeated errors cancels too; a task cancelled elsewhere ends instead of waiting for ever.
- RunningHub: moving to another screen no longer changes where the rest of a running job goes, and the "this run is local" note ends with the job.
- RunningHub: FirstBlockCache and H3 Sparse Attention are local-only; missing green dots added; Z-Image's VAE file name is translated when sent.
- Sampler lists are read in ComfyUI's new list format too (MusicMaker's ACE-Step sampler list).

Node v1.76.3, ledger row 140. Needs node pack v1.76.3 (and a ComfyUI restart). **Not checked on the real RunningHub**: this release was tested with fake RunningHub replies only.

## [0.38.1] — 2026-12-08

### Fixed
- A "backend: local GPU / RunningHub" switch above every Generate button (8 image tools, Music, H3), remembered per screen. With ComfyUI running the screen stays local (models, settings, gallery) and the switch only decides where Generate runs; results are saved in the local output folder. The top-bar button now appears only when there is no ComfyUI (or the server is in RunningHub mode). RunningHub settings block in every Settings. Node v1.76, ledger row 139.

## [0.38.0] — 2026-12-08

### Added
- RunningHub: Asset Library references (H3 video and H3 Image R2I) run in the cloud. Needs this computer's ComfyUI with the node pack (`/tj_studio_one/runninghub/expand`).
- RunningHub: what only this computer can run (Audio Lock, One-Take, RefMod, H3 Latent Upscale Tiled, ReCaVSR, ...) can be picked when it is installed here; that whole job runs on the local GPU (no points) and its result lands in the cloud gallery. A flat green dot ("Local Backend") marks them.

### Changed
- RunningHub: Deblur is no longer locked in the video modes. Node v1.76.0, ledger row 138.

## [0.37.1] — 2026-12-08

### Fixed
- RunningHub: RTX VSR upscale can be picked in the video modes and the gallery (RunningHub runs that node as it is). Ledger row 137.

## [0.37.0] — 2026-12-08

### Added
- RunningHub: video post-processing runs in the cloud (Postprocess mode and the gallery's Upscale / Interpolate / Resize): RTX Deblur / Denoise / VSR, FlashVSR, RelayVSR, RIFE, Resize. LTX and H3 latent upscale stay local. Node v1.75.0, ledger row 136.
- RunningHub: Split Sigma (7+1), Sage / MemEff Sage and the Torch patch can be used.

### Changed
- MiniMax H3 Image T2I / R2I default to 16 MP (own value, `imgOfficialMp`); Character Sheet keeps 1.0 MP.
- RunningHub refuses the Acc 8Step LoRA, Film Grain and Skin Retouch before anything is charged.

### Fixed
- Qwen Image 2.1 I2I starts from the encoded source; Inpaint always runs at denoise 1.0 (its slider is gone).
- RelayVSR picks the decoder with the same factor (x2 / x4) as the model.

## [0.36.0] — 2026-12-08

### Added
- RunningHub backend: switch it on in the top bar (`백엔드`) to generate in the cloud with your own RunningHub key (costs points). Covers the image tools, MiniMax H3 video and Image Generator, and MusicMaker; LLM through OpenRouter / Connect Custom. What cannot run there is greyed out. Node v1.73.0 / v1.74.0, ledger row 135.
- RunningHub model check (free): `☁ 파일` takes your models folders and typed names, adds the files RunningHub also has to the lists, and hides typed names it does not have.
- Local mode: choices whose node pack is not installed are greyed out with "설치 필요: <node>".

### Changed
- MiniMax H3 Image Generator: the image MODEL and VAE must be picked (no fallback to the video models); only CLIP is shared.
- Copyright name is now "TJ.CHOI (designloves2)" in the home screen footer, LICENSE and README.

## [0.35.0] — 2026-12-07

### Changed
- New home screen (web only): hero, one card per tool with a square logo, title and short description, grouped as before.
- The top bar "AI ONE STUDIO" turns white on hover and returns to the home screen.

### Added
- Gallery strip on the home screen: random pictures from all image galleries, one slot every 2 seconds; privacy-hidden pictures are left out (no strip if that list cannot be read).
- "Latest updates" (five headlines, `src/landing/updates.ts`) and a copyright footer (TJ.CHOI). Ledger row 134.

## [0.34.0] — 2026-12-07

### Added
- RefMod registration (node v1.72.0): "🖼 From gallery / playlist" and "📁 Upload from disk" next to the library list; picked files (any source) show in a strip with in / out seconds for video and audio. Gallery and disk files are not added to the asset library. The gallery picker has a pick-only mode ("Pick from a gallery" / "Use selected"). Ledger row 133.

## [0.33.0] — 2026-12-07

### Added
- Prompt history (node SPEC_RELAY_HISTORY_REFMOD, Part A): a "🕘 History" button next to ✨ Prompt Enhance in the 8 image tools' PROMPT header and in the H3 Image Generator, in the Prompt Edit popups (image tools, H3 image, H3 video, LTX 2.5) and on Music lyrics / style. It lists the prompts YOU typed (not LLM results; results are marked with `markMachine` so they never fill the list); click a row to load it, tick rows to delete, Clear all (2-step). Settings > Model (Output tab for H3 / LTX, Settings screen for Music) has "Prompt history - keep the last [n] prompts" (default 50, max 1000). Server file: `history/<node>.json` via `/tj_shared/prompt_history` (needs the node pack that ships it). `src/shared/promptHistory.ts`.
- H3 RefMod (Part B): left-menu "RefMod" accordion in Reference mode (Use RefMod, up to 8 slots with Strength / Copies, Retention, token estimate), the Asset screen's third "Mods" tab (list with type filter, previews, Use in RefMod, Delete, "⇪ Import mod file", "＋ Register mod"), and the graph step `MiniMaxH3RefModsLoader` -> `MiniMaxH3RefModApply` after the reference conditioning (also for 7+1 stage 2). Needs the OPTIONAL pack ComfyUI-MiniMaxH3Mod (added to `install_comfyui_dependencies.bat`); `/refmods` added to `comfy_paths.json`. Ledger row 132.

## [0.32.3] — 2026-12-05

### Fixed
- MiniMax H3 Image R2I (file references): the picture on the camera board kept flickering, reloaded every 0.6 s. Ledger row 131.

## [0.32.2] — 2026-12-05

### Changed
- GPU gate: Connect Custom pointed at the Vertex proxy is no longer limited (only it and OpenRouter pass). Every other backend stays limited. `/tj_vertex` added to `comfy_paths.json`. Ledger row 130.

## [0.32.1] — 2026-12-05

### Changed
- One GPU job at a time (web only): a local LLM request is refused while ComfyUI is generating or another LLM job runs, and Generate is refused while an LLM job runs. Translation waits for its turn. OpenRouter is not limited. Ledger row 129.

### Fixed
- MiniMax H3 Image: the main-screen Refine showed no progress; it now shows "Refining the prompt…" and locks the button.

## [0.32.0] — 2026-12-05

### Added
- MiniMax H3 Image Generator (T2I / R2I): Camera Control, "✨ Prompt Enhance" and "⌨️ Save Prompt" (node v1.69.0). Character Sheet and the video modes are unchanged. Ledger row 128.
- Camera Control: "Numbers in sentence" checkbox, off by default (needs ComfyUI-TJ_NODE v2.36.0+).

### Changed
- Camera Control shows turns as CW / CCW (H value and the Subject list).
- Web only: the H3 image prompt buttons wrap to a second line when the window is narrow.

## [0.31.0] — 2026-12-05

### Added
- README: Camera Control and the two prompt buttons.
- Image tools: "✨ Prompt Enhance" (enhances the main prompt box without opening Prompt Edit) and "⌨️ Save Prompt" (adds the English prompt to that tool's Prompt Preset) in the prompt header (node v1.68.0). `src/shared/promptHeader.ts`. Ledger row 127.

### Changed
- Camera Control (node v1.68.0): teal arc = angle, new orange bar = height, fixed-height scrolling sentence box, foldable panel, left / right view names matching ComfyUI-TJ_NODE v2.34.0 (STUDIO_ONE 3251333); changing the height keeps the chosen angle (9c96db9).
- Web only: the prompt header wraps; Prompt Preset reads its list again every time it opens (so a just-saved preset is there and is not overwritten); a failed preset save is reported; main Refine re-reads the LLM settings first.

## [0.30.0] — 2026-12-05

### Added
- Camera Control in the 8 image tools (node v1.67.0): a switch above SEED and a panel at the top of the left menu (3D board, H / V / Z, angle, side, frame, lens, focus, subject). The camera sentence comes from ComfyUI-TJ_NODE (v2.32.0+, `/tj/camera/preview`) and joins the prompt only while the graph is built, and goes with Write / Enhance / Refine; the prompt box is never changed. Off by default. `src/shared/cameraControl.ts`, `src/shared/cameraScene.ts`, `comfy_paths.json` (`/tj/camera`). Web only: finger dragging and larger selects on phones; texts are English unless `tj_lang` is `ko`. Ledger row 126.

## [0.29.1] — 2026-12-03

### Fixed
- Galleries keep the scroll position on "Load more" (node v1.66.1): it jumped back to the top. Masonry re-measuring restores the position (`src/shared/galleryLayout.ts`), and the H3 video / H3 image / LTX 2.5 galleries rebuild their grid through the new `keepScroll`. Ledger row 125.

## [0.29.0] — 2026-12-03

### Added
- Gallery Privacy switch (node v1.66.0): a "🔒 Privacy ON / 🔓 Privacy OFF" button in front of 👁 Show in every gallery header. ON leaves the pictures marked hidden (◍/◯ eye) out of the thumbnails completely; OFF lists everything (hidden ones blurred, as before); 👁 Show still reveals them while ON. One setting for all galleries, remembered (`tj_gallery_privacy`, default OFF). `src/shared/sensitiveMedia.ts` (`isPrivacyOn`, `setPrivacy`, `addPrivacyFilter`); Music covers are not filtered. Ledger row 124.

## [0.28.0] — 2026-12-03

### Added
- H3 Image Generator ⏭ Next Gen (node v1.65.0, `SPEC` relay from the studio session): while a final T2I / Reference to Image run renders, ⏭ Next Gen copies the whole panel into the same Next Gen queue the video mode uses (📋 list with ✕ Cancel); when the run finishes cleanly, entry #1 takes over the panel and starts. Stop empties the whole queue. Preview runs and Character Sheet are not queued. The queue list shows `T2I | R2I | Character Sheet · <first 40 characters of the prompt>`. Ledger row 123.

## [0.27.0] — 2026-12-03

### Added
- Gallery sub-folders (node d92ef6a, `SPEC_RELAY_GALLERY_FOLDERS.md`): left folder tree in the 8 image galleries, the H3 image and video galleries, LTX 2.5 and the Image-from-gallery picker (`src/shared/gallerySidebar.ts`): create / rename / delete folders (delete = merge into parent, or folder + files to Trash), 📂 Move to… (with "＋ New folder & move"), drag pictures onto a folder, width drag (remembered). Picker: tree replaces tabs / dropdown, fills the window, closes only with ✕ / Esc, ☑ Select + Move. Video galleries: Move to… for ticked clips. Galleries cover the whole window; `P` opens the gallery under the pointer (`src/shared/galleryFull.ts`). 🔍 thumbnail size slider shared by every gallery (80–480 px). New eye icons ◍ visible / ◯ hidden, scaled with the tile. Needs node pack with `/tj_shared/gallery_tools/*` (v1.56+). Ledger row 121.
- Asset Library category management (node v1.64.0, `SPEC_RELAY_REFLIB_CATEGORIES.md`): "⚙ Manage categories" dialog (add / rename / delete with move / reorder by drag or ▲▼, `etc` fixed), category lists follow the server (`src/shared/reflibCategories.ts`, `reflibApi.ts`). Needs ComfyUI-TJ_NODE a96bfd4 + ComfyUI restart. Ledger row 122.

## [0.26.2] — 2026-12-02

### Added
- Video Download in the video galleries' player (H3 and LTX 2.5, web only, user request): a "⬇ Video Download" button in the player's top bar and a right-click "Video Download" menu on the clip (the app has no browser menu). Same-origin clips go straight to the browser's own download (`downloadVideo` in `src/shared/imageDownload.ts`); a hidden (blurred) clip is not downloaded until revealed. Ledger row 120.

## [0.26.1] — 2026-12-02

### Added
- Image download in the gallery's big-image viewer (web only, user request): an "⬇ Image Download" button (H3 Image gallery: between Previous Image and Next Image; the 8 image tools: in the button row) and a right-click "Image Download" menu on the picture, which the app needs because it has no browser menu (`src/shared/imageDownload.ts`). Ledger row 119.

## [0.26.0] — 2026-12-02

### Added
- Qwen Image 2.1 EDIT: 📁 Folder Sequence — runs every image of a folder through Image 1 one at a time with the same prompt, at its own size (scaled down only over the long-edge Limit), saved under the image's file name; Start at, Stop, Skipped list. Preview background box (colours, checkerboard, colour picker) to check transparent results. Port of the node's folder_sequence.js / preview_bg.js (`src/shared/folderSequence.ts`, `src/shared/previewBg.ts`; ledger row 116).

### Changed
- Image from gallery and the Asset Library gallery import read each tool's Settings output folder (`save_subfolder`; H3 `img_save_subfolder` first), the default only when it is empty. Image from gallery gets an Anima tab (node v1.62.0, row 118). Default folders renamed to the `one_*` names (Qwen 2.1 `one_qwen21`, Anima `one_anima`, Moss `one_moss`). Ledger row 117.

## [0.25.1] — 2026-12-01

### Fixed
- Model and LoRA lists no longer stay as they were when the screen opened (web only, user request): a model or LoRA added to a folder while the page / app is open now shows up without a reload. Every LoRA picker re-reads the list from ComfyUI when the pointer reaches it or it gets focus (`src/shared/loraList.ts`, `loraSelect`); each tool's Settings registers its Refresh Models handler and it runs when the window gets focus back, the page becomes visible, or the pointer reaches a model picker, only when the server's list changed (`src/shared/modelRefresh.ts`, `autoRefreshModels`, `pulseModels` in `searchableSelect`; `viewCleanup` in `viewScope.ts`). Ledger row 115.

## [0.25.0] — 2026-12-01

### Added
- MiniMax H3 Image Generator (T2I / R2I), node v1.61.0 (76459d7, SPEC_RELAY_V1_61_0): its own "🔍 MiniMax H3 Image — Prompt Edit" (`src/tools/minimax_h3/imagePromptEdit.ts`, port of `ui_image_prompt_edit_minimax.js`) with a T2I / R2I switch and the Model Format fixed per sub-mode (the shared Model Format setting is not written); R2I references from Files / Gallery or the Asset Library (`imgRefSource`, `imgAssetRef`), in the popup and in the left menu (`Reference Images` Source switch, `collapsibleReport` Load result); `@` list on the prompt boxes, `@tokens` -> `<Picture N>` and asset files copied into input/ at Generate (`resolveLibraryRefs`); R2I Write sends the reference pictures to `/tj_studio_one/llm/h3_image_write` (Open Router / Connect Custom); R2I Enhance builds the official R2I input text; gallery Reuse restores the library source. Character Sheet unchanged (ledger row 114).

## [0.24.2] — 2026-12-01

### Fixed
- H3 and LTX 2.5 preview resize handle: a drag that passed over the progress banner above could stay "grabbed" and keep following the cursor after the button was released. The drag now also ends when the pointer capture is lost, when a move arrives with no button held, and on a window-level pointerup (ledger row 112).

### Changed
- Desktop app: the window never switches the pages to the phone layout. When the window is narrower than 1120 px the page is zoomed out to fit (`fit_zoom`, `src-tauri/src/lib.rs`); the browser is unchanged (ledger row 112).

## [0.24.1] — 2026-12-01

### Fixed
- Prompt Edit (H3 Image Generator and the 8 image tools) kept the LLM settings it read when the tool screen was first opened, so a backend / model changed later in Settings did not show in its "backend settings" and the old value was used. The popup now reads the stored settings again every time it opens (`reloadLLMSettings`, `shared/llmSettingsStore.ts`); unsaved changes of the popup itself are kept (ledger row 111).

## [0.24.0] — 2026-11-25

### Added
- Moss Image (node, SPEC_RELAY_MOSS_I2I_DEPTH_EDIT): mode bar is now T2I · R2I (bboxes) · I2I · EDIT · INPAINT. I2I has two tabs at the top of its left menu, Basic (as before) and Depth (MoGe 3 geometry of the source + MOSSImageControl through the color/depth control LoRA; control LoRA / MoGe model auto-picked, geometry mask or depth, Strength / Start / End). New EDIT mode: source image + up to 3 references, edit LoRA, edit format, image strength, size (MP), own Steps / CFG / Sampler / Scheduler, EDIT Enhance system prompt. Send to between all modes and the gallery "→ Edit" now go through one routine that also updates the I2I / Inpaint work size from the sent image and clears the Inpaint mask. Manual text rewritten (ledger row 108).
- Turbo LoRA for the 8 image tools (Z-Image, Klein, Qwen 2511, Qwen 2.1, Krea2, SDXL, Anima, Moss; node `turbo_lora.js`): a Turbo LoRA picker + strength in Settings (Model tab), a "Turbo Mode" capsule toggle above SEED (grey "no Turbo LoRA" until a LoRA is chosen). While it is on, the LoRA is put first in the LoRA list only while the graph is built; the saved LoRA slots are not changed. Anima keeps its own picker and Steps / CFG switch and uses the new strength. New `src/shared/turboLora.ts` (ledger row 109).
- Image picker and library import: new "H3 Image" (H3's own /images route, without the clips' last frames) and "H3 Frames" (scope=frames) tabs after Moss Image; `toolGalleryUrl()` builds the URL (ledger row 110).

## [0.23.1] — 2026-11-25

### Changed
- LLM backend default is now **Connect Custom** (text and vision) wherever no value is stored yet: the 7 image tools' LLM state defaults, the shared LLM settings section, the backend panel and Prompt Edit fallbacks. Stored choices and server config are untouched. H3 / LTX 2.5 / Music / Translation still send or default to their old backend.

## [0.23.0] — 2026-11-22

### Added
- Gallery tools (node v1.56.0, 6341603): a `🧹 Tools` button in every gallery header (Klein, Z-Image, Krea2, SDXL, Qwen 2511, Qwen 2.1, Anima, Moss, H3 image, H3 video, LTX video; Music: a 🧹 icon next to the playlist refresh) opens a popup with three tabs - Cleanup (orphan metadata/thumbnails, temp files, missing thumbnails, empty folders, dead favorites; removed files go to the trash), Merge folder (output folder tree picker, preview, merge with rewritten metadata paths) and Trash (restore / delete / empty). New `src/shared/galleryTools.ts`; the server routes `/tj_shared/gallery_tools/*` come from the node pack, which must be **v1.56.0 or newer** with ComfyUI restarted (ledger row 106).

### Fixed
- LTX 2.5 Settings (LLM tab) and H3's LTX Upscale quick LLM window: the OpenRouter model picker showed only the stored model. The list loader remembered a failed or empty answer for the whole page life. Both now use the shared `fetchOrModels` (non-empty lists only, requests shared), the settings picker shows a retry button when the list cannot be loaded, and a stored model that is not in the list stays selectable (ledger row 105).

## [0.22.4] — 2026-11-18

### Fixed
- Image tools' LLM settings (H3 Settings -> Image LLM and every image tool's LLM panel): the OpenRouter text model went back to the old one after saving. The panel saved the pick under the legacy key `or_model`, but the node, Prompt Edit and the panel's own loader read `or_model_text` first, so a stale `or_model_text` won on the next open. Picking a text model now writes both keys (`shared/llmBackendPanel.ts`, ledger row 104). A value already stored under `or_model_text` is not touched: pick the model once more.

## [0.22.3] — 2026-11-18

### Fixed
- Node v1.55.0 (c4d7d31): the H3 Image Generator's T2I / Reference-to-Image graph now applies all 4 LoRAs the panel allows (it used only the first 3, so a 4th was silently ignored). `buildImageLoraChain(g, state, model, max = 3)`, called with 4 only from `buildOfficialImageGraph`; the Character Sheet chain stays at 3 (ledger row 103).

### Changed
- The LLM live line ("writing · 32 tok · 4.7 tok/s · 7 s") moved from the bottom-left corner (where it covered the Generate button) to the bottom center (`shared/llmLive.ts`), as in the core's `llm_live.js`.

## [0.22.2] — 2026-11-18

### Fixed
- H3 Image Generator: adding a LoRA showed an empty picker. The Image Generator's LoRA panel never loaded the LoRA list itself (only the video modes' panels did), so the picker had only "none" unless another mode had been opened first. It now loads the list when it opens, and it is the node's panel: ⟳ rescan button, a card per LoRA (on/off, strength, picker, trigger word filled from the LoRA's metadata), "+ Add LoRA", 4 max (ledger row 102).

## [0.22.1] — 2026-11-18

### Added
- Desktop app: a way back to the local / remote choice screen. A small ⇄ button in the bottom-right corner of every page (remote or local), the Connection menu item with the shortcut Ctrl+Shift+K, and the menu now navigates the window itself (works from a remote page too) (ledger row 101).
- Node 5dcc490 port: H3 image gallery picker shows "Images / Video frames" tabs (picker mode only, reset on close; `listImages` takes `scope`, `&scope=frames` for the clips' last-frame folder). When a live preview frame arrives during an Image Generator run the queue banner is hidden.

### Notes
- Gallery delete needs no web change: the web only calls the server's `/minimax_h3_one/delete`, which already removes media, meta json and both thumbnails.

## [0.22.0] — 2026-11-18

### Added
- Desktop app (Tauri / Rust shell): an installer and a portable zip. The shell starts the bundled `serve.mjs` (Node, hidden, fixed port 8778) and opens it in a window; closing the app stops the server. Automatic update check against the GitHub release (`latest.json`, signed). Built after Canvers' `docs/DESKTOP_APP.md`; see `docs/DESKTOP_APP.md` here (ledger row 100).
- Production server `serve.mjs` (`npm start`, `start.bat`): serves `dist/`, forwards ComfyUI routes and `/ws` (https/wss and Cloudflare service-token headers supported), no timeout on long LLM/render calls. The route list lives in `comfy_paths.json`, shared with `vite.config.ts`.
- Local / remote connection setup (`server-lib/connection.mjs`, page `/aos/connect`, menu Connection): this PC, another AI ONE STUDIO server, or a ComfyUI behind a domain / tunnel / service token. Saved in `%APPDATA%\cloud.tjtj.aionestudio\connection.json`.

### Changed
- H3 Settings is now tabbed like the node: H3 Model, UpScale Model, FaceRefine Model, LLM Setting, Image LLM, Translation LLM, Preview, Output (Node Skin is not ported). The pack status panel sits under the three model tabs; the Image Generator's Prompt Edit settings button opens the Image LLM tab.

## [0.21.2] — 2026-11-17

### Fixed
- OpenRouter model pickers (H3 settings and every image tool's LLM panel) showed one entry: a failed or empty model list was cached for the whole page life. Only a non-empty list is cached now, a request in flight is shared, and the picker retries when the OpenRouter group is shown (ledger row 99).
- H3 Image Generator: the "waiting in the ComfyUI queue" banner stayed during a run and there was no live preview. The run now sets the sampling flag (banner clears on the first step), puts the shared live preview in front of the KSampler (needs KJNodes, follows the Preview setting) with a `Preview [n/total]` bar, and the status line shows the step.

## [0.21.1] — 2026-11-15

Docs only: this is the web port of node v1.54.0 (commit f72a6c4, tag v1.54.0), which is the node release of the changes already released in v0.21.0. README now describes Split Sigma (Turbo step = LOW + HIGH) and Postprocess Latent Upscale (Use H3) (ledger row 98).

## [0.21.0] — 2026-11-15

Ports node v1.54.0 (the changes after v1.53.1: commits 3665c80 and 5f63d93, `SPEC_RELAY_AFTER_V1_53_1.md`; ledger rows 96 - 97).

### Changed
- H3 video Sampling panel (T2VA / FL2VA / REF2VA): Sampler and Scheduler list everything ComfyUI offers, like the image panel.
- Split Sigma: Turbo step = LOW + HIGH (4 / 6 / 8 step LoRAs). The Turbo steps box is no longer locked, for both the H3 Latent Upscaler and the Tiled upscaler; new key `hiresHighSteps` (default 1, converted from the old `hiresSplitStep` as 8 - LOW), saved in the clip meta; the Tiled HIGH box has the "1 recommended" tooltip.
- Postprocess > Latent Upscale (Use H3): new `Turbo step` (`ppH3Steps`, 8) and `HIGH Sigma step` (`ppH3HighSteps`, 1) boxes; only the HIGH steps are sampled.
- Postprocess > Latent Upscale (Use H3) uses the clip meta first (`ppH3Plan`): an H3 prompt runs as recorded without the LLM (REF2VA with its saved reference images when all are still in input, T2VA without keyframes, FL2VA as before). Otherwise only the first and last frame are analysed and an existing prompt is revised into a First/Last brief.

## [0.20.2] — 2026-11-13

### Changed
- H3 Image Generator Sampling panel: Sampler and Scheduler now list everything ComfyUI offers (read from the KSampler definition via `shared/samplerLists.ts`), not the short built-in list; a saved value stays selectable (ledger row 95).

## [0.20.1] — 2026-11-13

### Fixed
- Text to Image failed with "EmptyImage is not available" when H3 prompt weight was on: EmptyImage (and ModelSamplingAuraFlow, the Shift fallback) are ComfyUI core nodes and are never in the availability list, so the `has()` check always refused them. The checks are removed; the node does not have them either (ledger row 94).

## [0.20.0] — 2026-11-13

Ports node v1.53.0 (commit c8cf45e, `SPEC_RELAY_H3_IMAGE_OPTIONS.md`): Image Generator Text to Image / Reference to Image extras (ledger row 93). Character Sheet is untouched.

### Added
- Result image mouse controls: wheel = zoom, left drag = pan, double-click = fit (images only); the fullscreen button now also shows for image results (opens the image viewer).
- Sampling panel: Sampler (euler), Scheduler (simple), Steps (6), CFG (1), Use Shift (off) + Shift (3, min 0.01). Shift on adds `MiniMaxH3SigmaShift` (`ModelSamplingAuraFlow` as fallback) between the LoRA chain and the KSampler. New state keys `imgSampler, imgScheduler, imgCfg, imgShiftOn, imgShift` (saved in the image meta and restored by Reuse).
- Text to Image: `H3 prompt weight` (`imgPromptWeight`, default on) adds an `EmptyImage` 1024x1024 black as `images.image_0`.
- Reference to Image: `Warn if no reference image` (`imgWarnNoRef`, default on) shows a notice popup instead of running with no reference; off runs without one.
- `Send to R2I` button on the final Text to Image result: copies the picture to input, adds it as a reference image (MP 1.0, 9 max) and switches to Reference to Image.

## [0.19.1] — 2026-11-13

Ports node v1.52.1 (RelayVSR seed, n_ctx 16000, Image Generator prompt bar) and everything done on the web side since v0.19.0 (verification run of ReCaVSR / RelayVSR / Reference to Image on the studio session's order, ledger rows 90 - 92).

### Fixed
- **Image Generator Auto Enhance used the wrong Model Format in Reference to Image.** `syncFormat()` of the Prompt Edit popup did nothing while the format list was not loaded, and the list is loaded only when the popup is opened for the first time; Auto Enhance runs without opening it, so a Reference to Image run enhanced with `MiniMax H3 Image (T2I)`. `syncFormat()` now sets `llm.model_format` at once (the list is filled from it later). Found by the real run on the studio session's order (ledger row 90).
- The Generate button said `Enhancing…` for the rest of the run; it goes back to `Rendering…` when the enhance is done.

### Changed
- **RelayVSR seed is fixed at 42 by default and editable** (node, next release). Before, every run used a random seed. New state key `relayvsrSeed` (42, in the `defaultState` list), a `Seed` box in the RelayVSR option panel (left Upscale section and Postprocess C. Upscale), `buildRelayVSR` uses `p.seed ?? 42`, Postprocess and the clip graph pass `state.relayvsrSeed ?? 42`, and `relayvsrUsed` records the seed in the clip meta. The same clip now gives the same result. ReCaVSR already had its Seed box with default 42.
- **`n_ctx` defaults are 16000 everywhere** (node, next release): the image tools' LLM panel and default LLM objects (4096 before), the H3 / LTX local LLM calls and settings (16384 before), the translation's llama context (16384 before). Saved user values are not touched.
- Image Generator prompt header order is now Auto Enhance, Refine, Prompt Edit, Templates (node, next release): Auto Enhance sits just left of Refine and no longer floats to the right.

## [0.19.0] — 2026-11-13

Ports the node's v1.52.0 work (ledger rows 86 - 88): ReCaVSR / RelayVSR upscale, the H3 Image Generator on the official image nodes, and the shared ComfyUI native Generate Text options.

### Added
- **H3 Upscale: ReCaVSR and RelayVSR** (node `SPEC_RELAY_VSR_UPSCALERS.md`, node not released yet). Two more video super-resolution methods in the left Upscale section and in Postprocess -> C. Upscale (method list: Latent Upscale (Use H3) / FlashVSR / ReCaVSR / RelayVSR / LTX 2.5 Upscale / RTX VSR(TJ) / Model). `buildReCaVSR` (`ReCaVSRLoader` -> `ReCaVSRUpscale` -> `GetVideoComponents`) and `buildRelayVSR` (`UNETLoader` -> `RelayVSRConditioning` -> 1-step `KSampler` -> `VSRDecode`), new state keys `recavsr*` / `relayvsr*`, option panels (`vsrOptionRows`), Settings -> UpScale Model panels for the model files (RelayVSR UNET / VAE, ReCaVSR transformer / Wan 2.2 VAE with download paths), four config keys, `recavsr_models`, and the five nodes in the availability list. Clip metadata records `{method: "recavsr" | "relayvsr", ...}`.
- **H3 Image Generator: Text to Image / Reference to Image use the official MiniMax H3 Image nodes** (node `SPEC_RELAY_H3_IMAGE_OFFICIAL.md`; Character Sheet is unchanged). `buildOfficialImageGraph` (`UNETLoader` -> LoRAs -> `KSampler`, `CLIPLoader` type minimax, `VAELoader`, `MiniMaxH3ImageConditioning`, `ConditioningZeroOut`, per-reference `ResizeImageMaskNode` chain, `VAEDecode` -> `SaveImage`), image-only MODEL / CLIP / VAE in Settings -> H3 Model (empty = the video models), one pass with a Steps box (default 6), one MP box with the computed size under it (Preview MP, Final MP, Save Preview, Latent, Turbo, 2nd Pass and the Preview button are gone), Auto Enhance checkbox and Refine button in the prompt header, and the system prompt is a Model Format (`MiniMax H3 Image (T2I)` / `(R2I)`) chosen by the mode: `createPromptEditPopup` takes a function `defaultModelFormat` and has `syncFormat()`. The image metadata keeps `imgOfficialSteps` for Reuse.

- **ComfyUI native "Generate Text" details** (node `SPEC_RELAY_H3_IMAGE_OFFICIAL.md` section 3). New `src/shared/nativeLlmOpts.ts` (saved in `localStorage` key `tj_native_llm_opts_v1`, shared by every tool): max_length, Sampling Mode on / off, temperature, top_k, top_p, min_p, repetition_penalty, presence_penalty, seed, thinking, use_default_template, mtp, Reset to defaults. `nativeGenNode()` builds `TextGenerateV2` when the server has it (images as `images.image1`, `presence_penalty`) and `TextGenerate` otherwise; used by the H3 and LTX 2.5 native Image -> Brief / Write calls, MusicMaker's ComfyUI backend and the native translation. The block is shown in Settings: H3 and LTX 2.5 LLM tab (only while Brief or Vision use the Native backend), MusicMaker (ComfyUI backend), Translation (native CLIP), and the image tools' LLM tab (Local GGUF: the GPU layers / n_ctx / max tokens / temperature / seed row; ComfyUI Native: this block; OpenRouter / Custom only: neither). With the native backend the studio LLM routes (Prompt Enhance, Image to Prompt, Refine) get `max_tokens`, `temperature` and `seed` from the block. The LLM live line also recognises `TextGenerateV2`. Limit (same as the node): the image tools' Enhance goes through TJ_NODE, so top_k, top_p, min_p, the penalties, thinking and mtp are not applied there.

### Changed
- `install_comfyui_dependencies.bat` clones the packs the web already uses but that were missing: FlashVSR (Ultra Fast), VOSR2, H3 Face Refine, the H3 3D latent upscaler and ComfyUI-ReCaVSR (`REPOS[27..31]`, `COUNT=32`, `ALT` for VOSR2 / Face Refine / ReCaVSR).

## [0.18.5] — 2026-11-08

### Fixed
- **LTX 2.5: the Resize settings and "Save unprocessed" were lost on every reload** (node commit a74267c). `defaultState()` in `src/tools/ltx25/core.ts` is an allow-list; the screen saved `resizeMode`, `resizeUpscaleMethod`, `resizeTargetPx`, `resizeRatioW`, `resizeRatioH`, `resizeMegapixels`, `resizeTargetWidth`, `resizeTargetHeight`, `resizeCropMode` and `saveUnprocessed`, but they were not in the list, so loading dropped them. Added with the node's defaults. The same check (keys the screen writes vs. keys in `defaultState`) found nothing missing in H3, Krea 2, Z-Image, Klein, Qwen 2.1, Qwen 2511, SDXL, Anima, Moss and MusicMaker.

## [0.18.4] — 2026-11-08

### Changed
- **Split Sigma: Final MP can no longer be lower than Start MP** (web-only change, asked by the user). The second stage is an upscale, but a Final MP below Start MP shrank the picture. `hiresMp()` now raises Final MP to Start MP (both upscalers), so the size line, the graph and the Tiled node all use the raised value, and the size line says `Final MP is below Start MP, so it is raised to Start MP`. The typed value is kept, so raising Start MP again brings it back. Postprocess -> Latent Upscale (Use H3) has no Start MP and is not affected (`ppH3State` passes the smallest Start MP, 0.1).
- **FlashVSR seed 0 now means a random seed** (LTX 2.5 and MiniMax H3). Before, the LTX gallery turned 0 into 42 and the other paths ran with seed 0. `buildFlashVSR` draws a random seed when it gets 0 and writes it into the params object, so the clip metadata records the seed that really ran. The saved value stays 0, so every run is a new random one; an empty / non-numeric value in the LTX gallery still means 42.

## [0.18.3] — 2026-11-08

### Fixed
- **The app did not start when opened over plain http from another machine** (e.g. `http://192.168.x.x:8774`; `vite.config.ts` opens the dev server to the LAN on purpose). Eleven client modules and the shared socket called `crypto.randomUUID()` while the module loaded; that function exists only in secure contexts (https or localhost), so the call threw before anything was drawn. New `src/shared/uuid.ts` (`uuid()`: `randomUUID` when present, else a v4 id from `getRandomValues`, else `Math.random`) replaces every call (`shared/comfySocket.ts` and the `comfyClient.ts` of anima, klein, krea2, ltx25, minimax_h3, moss, music, qwen21, qwen2511, sdxl, zimage). The existing clipboard calls already have fallbacks.

## [0.18.2] — 2026-11-08

Full audit of the web app (static review + checks in the browser). Three real bugs found and fixed:

### Fixed
- **Timers and global listeners piled up with every visit to a tool.** `router.ts` redraws the whole screen on each hash change, but the 8 image tools (Anima, Klein, Krea2, Moss, Qwen Image 2.1, Qwen Image Edit 2511, SDXL, Z-Image) and MiniMax H3 started a 4-second ComfyUI `/queue` poll (and the image tools an Esc key handler) that nothing stopped. Measured: 1 visit = 2 `/queue` requests per 8 s, 5 visits = 11 per 8 s, still running on the landing page. New `src/shared/viewScope.ts` (`viewInterval`, `viewListener`, `disposeView()`); the router calls `disposeView()` before drawing the next screen. After the fix: 6 visits = still 1 poller, 0 requests on the landing page.
- **A quoted line containing an `@tag` could not be translated.** In `bilingual.ts` the `@tag` is masked first and the quote around it afterwards, so the quote's marker held another marker; `unmaskProtected()` did not expand it and rejected the translation (`says "Hello @maya"` always failed with "lost or repeated a protected part"). Nested markers are now expanded (and counted as used); lost or doubled markers are still rejected. The same logic is in the node's `bilingual.js` (reported to the studio session).
- **LLM live line could stay on screen for ever** (`llmLive.ts`): a cached TextGenerate graph can finish before the queue answer reaches the page, so its end event came first and the line opened afterwards was never closed. Such prompt ids are now remembered for a minute, and any line that heard nothing for 30 minutes is dropped.

## [0.18.1] — 2026-11-03

### Fixed
- Image tools (Anima, Klein, Krea2, Moss, Qwen Image 2.1, Qwen Image Edit 2511, SDXL, Z-Image): the saved source / control image box checks with a `HEAD` request whether the file is gone (404). If you replaced the image while that check was still running, the old answer emptied the new image and forgot its saved file name, and Generate then said "No source image uploaded." Now the box compares its `src` with the one it started the check with and leaves a replaced image alone (node commit 8898422).

## [0.18.0] — 2026-11-03

### Added
- **LLM live line** (node `web/shared/llm_live.js`, `SPEC_RELAY_LLM_LIVE_LOG.md`, node commits up to 1d387e5): a small line at the bottom-left of every page for each running LLM call, e.g. `thinking · 210 tok · 17 tok/s · 12 s` (backend and model in front only when several calls run). Phases reading input / thinking / writing / done / error, `~` before estimated numbers, `cut off (max tokens)` when the answer was cut, `no change for 30 s` for a streaming call that went quiet, done stays 5 s and error 8 s, at most 3 lines, seconds tick every second. Fed by the `tj_llm_progress` websocket event of the studio LLM routes (local GGUF and ComfyUI TextGenerate stream real counts; OpenRouter / Custom send start and end only, so their counts are estimates). TextGenerate graphs the page queues itself (H3 native brief / image analysis, LTX 2.5, MusicMaker) show the same line from ComfyUI's `progress` events. New module `src/shared/llmLive.ts`; H3's native graphs are now queued under the page's shared websocket client so their progress events reach the line. Needs a ComfyUI restart for the server side.

## [0.17.1] — 2026-11-03

### Added
- `install_comfyui_dependencies.bat` installs the **H3 Latent Upscale Tiled (TJ)** pack (`REPOS[26]` = https://github.com/designloves2/H3-Latent-Upscale-Tiled-TJ-, `COUNT=27`, loop `0..26`, `ALT[26]=comfyui-tj_latent_upscale_tiled` so an existing Manager folder is not cloned twice). The file stays ASCII English / CRLF. `docs/ONE_SHOT_INSTALL.md` names the pack and says not to install the old AI-KIMCHY Kimchy pack next to it.

## [0.17.0] — 2026-11-03

### Changed
- H3 upscaler B **"H3 Kimchy Up Scaler" is replaced by our own fork "H3 Latent Upscale Tiled (TJ)"** (node commits 26a1b6f, 59f0607, 7ca8240; `SPEC_RELAY_TILED_UPSCALER.md`). ComfyUI node id `KimchyH3ZeroSplitMP` -> `TJLatentUpscaleTiledMP` (inputs unchanged), new pack https://github.com/designloves2/H3-Latent-Upscale-Tiled-TJ- (it also fixes `mat1 is on cpu` above about 2.5 MP). Capsule label, warning line, hint, errors, Postprocess texts (`Neural (trained upscaler)`, `Postprocess: Tiled upscale tile i/n`) follow the node.
- Internal names renamed: value `"kimchy"` -> `"tiled"` (`hiresUpscaler`, `ppH3Upscaler`), keys `hiresKimStartMp` / `hiresKimFinalMp` / `ppH3KimFinalMp` -> `hiresTiledStartMp` / `hiresTiledFinalMp` / `ppH3TiledFinalMp` (also in presets and clip metadata), `kimchyTileCount` -> `tiledTileCount`, graph ids `MM:hr_kimchy_upscale` / `MM:hr_kimchy_negative` -> `MM:hr_tiled_*`.
- Postprocess VRAM warning now ends `handles 2.0 and above.` (as the node).

### Fixed
- Old saved data keeps working: a saved state, user preset or clip metadata with `"kimchy"` / the old key names is read as the Tiled upscaler with the same values (state load, Reuse Setting, preset apply).

## [0.16.2] — 2026-11-03

### Changed
- H3 Split Sigma: the explanation block under the checkbox is gone; a small `?` dot next to the checkbox carries the same text as a tooltip (node commit "Show the Split Sigma explanation as a ? tooltip"). The checkbox's own title was removed.

## [0.16.1] — 2026-11-03

### Changed
- H3 Split Sigma follow-up (node commit 885bf51): the typed value is the **LOW Sigma** step (`LOW Sigma step (1~7, 7 recommended)`, key `hiresSplitStep` unchanged, 1~7, default 7, Kimchy fixed at 7). A read-only line under it shows `HIGH Sigma: N step(s) (8 − LOW) — the latent upscale runs here, then these steps at Final MP` and updates on every change without rebuilding the panel. The size line shows only the sizes (the `· N small + M full steps` tail is gone). The Split Sigma note text now explains LOW / HIGH.

## [0.16.0] — 2026-11-03

### Changed
- H3 "7+1 hi-res finish" is now **Split Sigma** (node commit e5fbdd0, `SPEC_RELAY_SPLIT_SIGMA.md`): checkbox, its note and title, the Megapixels hint, the Settings label (`UNET · Split Sigma last step …`), the Models hint and the error texts. The state key `hiresFinish` stays, so saved files keep working.
- Upscale banner: text `Upscaling in progress...`, yellow `#ffd84a`, 24px. It now appears as soon as stage 1 finishes its last step (before it waited for the last-step sampler, so the latent upscale showed nothing).

### Added
- H3 Latent Upscaler: editable **Split Sigma step** (`Split Sigma step (1~7, 7 recommended)`, state `hiresSplitStep`, default 7, Kimchy fixed at 7). It sets the `SplitSigmas` step of the clip graph, travels with presets (`RECIPE_KEYS`), clip metadata and Reuse Setting, and the size line shows `N small + M full step(s)`. Postprocess → Latent Upscale (Use H3) keeps step 7.

## [0.15.3] — 2026-10-27

### Added
- OpenRouter chosen but its model empty (Prompt Write / Enhance / Refine in the image tools, H3 and LTX 2.5 Prompt Write / vision, the translation): no request is sent; a popup says "OpenRouter 모델이 선택되지 않았습니다. 설정 > LLM 에서 모델을 선택하세요." A model the user picked is never touched.

## [0.15.2] — 2026-10-27

### Added
- Per-tool "한글 번역 사용" setting (off = no automatic translation; the EN / 한 button and ↻ still translate once when pressed), Model / LLM / Translation tabs in the image tools' Settings (the Prompt Edit popup's ⚙ opens the LLM tab) and a Translation LLM tab in LTX 2.5 Settings (node v1.49.2, `PORT_LEDGER.md` row 72).
- Prompt Refine result shows English (editable) and a Korean translation side by side; the word comparison is gone.
- Image -> Prompt Write works from the image alone; the new checkbox "Use the existing text" merges the prompt box into the request.

### Fixed
- LLM settings are saved per changed field, so a panel opened earlier no longer puts old values over a model or backend changed elsewhere.
- No OpenRouter model is picked for the user any more: the list starts with "— choose a model —".
- A long text that fails to translate no longer triggers one model call per line (limit 12 lines).
- The image tools' Settings opened behind the Prompt Edit popup; it is now above it.

## [0.15.1] — 2026-10-27

### Changed
- A prompt field is covered with a dark layer and "⏳ 번역중 (…)" while it is being translated (KO / EN button, ↻, the Generate step, Write / Refine Korean fill), on every field that has the KO / EN button (node 7dbc254).

## [0.15.0] — 2026-10-27

### Added
- Korean / English toggle (KO / EN button) on every prompt field, with a shared Translation LLM setting (Settings → Translation LLM) and a Generate guard that turns a Korean-only edit into English first (node v1.49.0, `PORT_LEDGER.md` row 71): the eight image tools, MiniMax H3 (clip prompts, Prompt Edit, Common, image / character sheet / Face Refine prompts, prompt sets) and LTX 2.5 clip prompts.
- MiniMax H3: Merge clips (main screen + Prompt Edit; clips over 15 s turn red) and a Prompt Write menu: Single Shot / Long Shot / One-Take (total length, Long Shot cut into clips by time, Reference mode switched on for Long Shot, One-Take switched on for One-Take Write). Refine now also sends the Common header / tail as read-only context.

## [0.14.3] — 2026-10-27

### Added
- MiniMax H3 Postprocess → Latent Upscale (Use H3): Split mode (long clips) with By seconds / By count (node v1.48.0, `PORT_LEDGER.md` row 70). Pieces are cut from the source with a whole-frame overlap, joined with ffmpeg, and the source's own sound goes under the joined clip; a reload resumes the run.

## [0.14.2] — 2026-10-26

### Fixed
- MiniMax H3 Postprocess: typing in Latent Upscale Final MP no longer rebuilds the left panel (it jumped the scroll to the top and dropped focus); the two MP warnings now update in place.

## [0.14.1] — 2026-10-26

### Changed
- MiniMax H3: the prompt header buttons follow the node per mode (`PORT_LEDGER.md` row 69): Postprocess shows no buttons and a "No prompt needed" note, Image Generator only Prompt Edit / Templates, Face Refine keeps Picture-Subject-Shot / Refine / Prompt Write / Prompt Edit.

## [0.14.0] — 2026-10-26

Node v1.47.0 and the asset-name fix on the web (`PORT_LEDGER.md` rows 64-68).

### Added
- MiniMax H3: the 7+1 hi-res finish has an Upscaler switch (H3 Latent Upscaler / H3 Kimchy Up Scaler) with its own Start / Final MP for each.
- Postprocess → C. Upscale: new methods "Latent Upscale (Use H3)" and "LTX 2.5 Upscale" (with Split mode); the mode tab "Upscale by LTX 2.5" is gone, a saved one opens Postprocess. Tab order is now Asset, Text To Video, Image to Video (F/L), Reference to Video, Face Refine MMH3, Postprocess, Image Generator.
- A Postprocess run that was in flight when the page reloaded is picked up again and finished, metadata included (LTX 2.5 keeps its run record through a reload too).

### Fixed
- Asset library names: spaces and hyphens become underscores so @mentions match (node `9c834c5`).

## [0.13.0] — 2026-10-22

### Added
- The width of the left settings column can be dragged in every tool (image tools, MiniMax H3, LTX 2.5, ITDA media bin, MusicMaker); one width is shared by all of them and remembered (`PORT_LEDGER.md` rows 60-63).

## [0.12.0] — 2026-10-22

MiniMax H3 / LTX 2.5 catch-up with node v1.45.0 (`PORT_LEDGER.md` rows 57-59).

### Added
- Auto Prompt (H3 and LTX 2.5): right before Generate every enabled clip's prompt is written by the LLM, no review; H3 uses the Ref2VA guide in Reference mode and the base guide otherwise (node `8b8517a`).
- H3: 7+1 hi-res finish with Turbo None, a fixed "last step model", a switch to bypass H3 Memory Optimization on the last step; user presets now keep every Turbo / Attention / H3 optimizer / cache / Spectrum / patch setting (node `c627fb3`).
- H3 preview box can be dragged up to 1600 px tall.

### Changed
- H3 and LTX 2.5 prompt header is two rows (title + count, then the buttons, nothing wraps).

## [0.11.0] — 2026-10-22

New tool **Moss Image ONE STUDIO** and live sampling preview (`PORT_LEDGER.md` rows 52-56).

### Added
- Moss Image (node `f730ee9`, `ca925eb`, `680f142`): T2I, I2I, R2I (bboxes) with a box editor, INPAINT; MOSS-Image system prompts for Prompt Enhance / Auto Enhance (node `0efab92`, `115f575`).
- Live sampling preview (`ModelPreviewOverrideKJ`, `Preview [step/total]` bar) in Anima, Klein, Krea2, Moss, Qwen 2.1, Qwen 2511, SDXL and Z-Image.

### Changed
- Mask modes (Z-Image, Klein, Qwen 2511, SDXL, Anima, Moss): Generate saves the mask as painted now, so Save Mask no longer has to be pressed.

## [0.10.2] — 2026-10-20

### Fixed
- LTX 2.5: the preview box can be dragged taller at narrow widths (a CSS rule forced its height).
- LTX 2.5: synced to node `73001e5` (prompt strip default 190, page width 1280, clip rows and prompt fields no longer shrink).

### Added
- LTX 2.5: a result video that does not load within 15 s shows a note and a Retry button instead of spinning forever (ComfyUI `/view` stall).

## [0.10.1] — 2026-10-19

### Added
- `h3-headless`: job JSON accepts the audio-lock fields (`audioLock`, `lockAudioFile`, `audioLockMode`, `audioLockStrength`, `audioLockFit`, `audioLockTrimStart`, `audioLockTrimEnd`).

## [0.10.0] — 2026-10-16

New tool **LTX 2.5 ONE STUDIO** under Media Generator (`PORT_LEDGER.md` rows 44-49).

### Added
- LTX 2.5 page: Text To Video, Image to Video (F/L), LTX Director (multi-track timeline editor), Postprocess, Asset tab, relay loop, gallery, prompt editor.
- Top menu is the single dropdown at every width.

### Fixed
- `/ltx25_one` is proxied to ComfyUI (models, saved settings, node availability).
- Stop sits beside Generate; preview and prompt strip are resizable; clip prompt fields resize; timeline tracks resizable, Segment Prompt under the play controls.

## [0.9.2] — 2026-10-13

H3 brief split and One-Take single-shot sentence (node v1.40.2: `bdc2409`, `7d85450`, `c1b4135`). See `PORT_LEDGER.md` row 42.

### Fixed
- A `[Shot N]` marker written on the same line after a sentence now starts its own line, so header / shots / sound are split correctly.
- One-Take clips without the "single uninterrupted shot" sentence (neither in the clip header nor in the text) get it right after `[Shot 1]` when a brief is applied.

## [0.9.1] — 2026-10-13

OpenRouter brief writing with a reasoning model (node `c8440b9`, node v1.40.1). See `PORT_LEDGER.md` row 41.

### Fixed
- Prompt Write over OpenRouter sends `max_tokens` (default 2000); with several clips the room for the answer grows (`min(16000, 2200 x clips + 1500)`), so a reasoning model no longer runs out of tokens while still thinking. Refine keeps the default. The server side (low reasoning effort, cut-off thinking reported as an error instead of being returned as the brief) is shared with the node.

## [0.9.0] — 2026-10-13

H3 Prompt Edit and left menu (node `13f9ea4`..`c037056`, node v1.40.0). See `PORT_LEDGER.md` row 40.

### Added
- **Clip time override** in Prompt Edit (1-15 s, half-second steps, nearest 17k+5 frames); the render queue, totals and metadata follow each clip's own length.
- **CLIPS list**: running clock, One-Take `stitched` clock, shot ranges (late shots red), override colours (orange / pink for the Asset Library).
- **Shot times restart in every clip** and are written in half-second steps; Prompt Write asks for one full brief per clip and Auto Split gives each clip its own header / sound.
- **One-Take prompt rules** (checkbox, auto-detected from 원테이크 / one take), folding of extra `[Shot N]`, seam warnings in the review.
- F/L **Source switch** in LOCAL ENHANCE; F/L Asset Library as two 58 px cards; Asset Library block full width with the Load result beside it.
- Left menu **accordions** for Canvas / Clip length / Preset / Steps with live summaries and "?" tooltips; Continuity explanations as tooltips.

### Changed
- Prompt Write / Refine sit beside Done; header / footer boxes keep the dragged height; Postprocess hides Picture/Subject/Shot, Refine, Prompt Write and Prompt Edit.
- Brief parsing accepts `[shot 1]`, `[[Shot 2] ...]` and markdown-prefixed shot lines, and the structured audio tail wins over a shot's own `Audio:` line.

## [0.8.2] — 2026-10-13

H3 Image to Video (F/L): Files / Gallery or Asset Library as one source (node `1e46dc7`). See `PORT_LEDGER.md` row 39.

### Changed
- **First / Last Keyframes** has the same source toggle as Reference: with the Asset Library only the library block shows and the file slots are neither shown nor sent.
- Prompt Edit shows the library first/last frames, and Prompt Write / Refine send them to the Vision model (scaled to 1 MP, uploaded as `input/h3lib_<id>.jpg`).

## [0.8.1] — 2026-10-12

ITDA ONE STUDIO catch-up with the node (`0165d77`, `a327888`). See `PORT_LEDGER.md` rows 37–38.

### Changed
- Render button reads `⏺ Render`; gallery empty text points to it.
- Clip title thumbnail 20x20 with border, normal font weight; media names normal weight.
- All ITDA text 12px except the timeline; visible range-slider track and 8px thumb in Properties.
- App Settings > Gallery Path placeholder is `output/[Enter folder name]`.

## [0.8.0] — 2026-10-12

Ledger rows 29–36 (node `e14b6a9` .. `6056b8a`, `f09f062`).

### Added
- **UPSCALE: VOSR** tab next to SEEDVR2 on every image tool (SDXL: new VOSR sub-mode); **Anima UPSCALE mode** with Send-to / gallery targets.
- **Qwen 2.1 POSE** rework: Preview & Angle with a live 3D viewer (three.js), Load 3D Pose list (thumbnails, delete, Open file), Image Size panel (Image 1 / Image 2 / Custom), LoRA list; pose renders saved in `<folder>/pose`; crop removed.
- **Image-prompt Refine** on all 7 image tools, Prompt Edit image paste.
- **Gallery Grid / Masonry** switch; **full KSampler sampler / scheduler lists** in the image tools.
- **One zoom / pan / fit gesture set** in every image viewer (wheel, drag, double-click; pinch / one-finger pan / double-tap on phones).
- Qwen 2.1 Settings: every control saves on change; Reset keeps the POSE settings.
- `h3-headless`: 7+1 and core-native Turbo LoRA (Basic).

### Fixed
- Image cards forget a saved file that no longer exists (empty card instead of a broken image).
- Gallery header buttons wrap and right-align, so Close stays reachable on phones.
- Krea2 mode label is "Upscale".

## [Unreleased]

Image-prompt Refine on all 7 image tools, Prompt Edit image paste (node `5a52038`..`9bac1a5`). See `PORT_LEDGER.md` row 30.

### Added
- **🔧 Refine** (Krea2, Anima, Z-Image, Klein, Qwen2511, SDXL, Qwen2.1): instruction popup -> original / refined compare window
  (changed or removed original words highlighted, refined side editable) -> Re:Refine / Apply / Close. New main PROMPT header
  button (Auto Enhance | Refine | Prompt Edit | Prompt Preset) with a busy overlay on the prompt box, plus a fourth equal button
  in Prompt Edit (Image -> Prompt Write / Prompt Enhance / Refine / APPLY). Uses the existing `/llm/enhance` route with
  `refine_instruction`; the server side lives in the node.
- **Ctrl+V image paste** into Prompt Edit (text paste untouched).
- Phone: the compare window stacks the two columns; Prompt Edit's four buttons wrap two per row.

### Notes
- The node's image-URL redirect fix and its input-card clear (X) buttons need no web change: the download route is server side,
  and every web image slot already had its own clear button.

## [0.7.1] — 2026-10-07

Asset Library "+ Add" menu and gallery import (node `5549f48`). See `PORT_LEDGER.md` row 26.

### Added
- **"+ Add ▾" menu** (was "+ Register"): Single Image / Images as a set (2-10) / Video / Audio / From Gallery, with per-type file
  filters, wrong-extension and set-size checks, and set creation (`POST /tj_node/reflib/sets`).
- **Gallery import** now has everything the gallery pickers have: per-tile hide toggle + blur (also for video and audio), the
  Show/Hide and Cache header buttons, INPUT Video / OUTPUT Video tabs, ▶ preview on MusicMaker tracks (one at a time), folder
  list refresh every 5 s, and the `maxImages` / `singleVideoAudio` options with "Register as set".
- Phone: the 14 gallery-import tabs are one combo box.

### Changed
- Tabs renamed "H3 Image" / "H3 Video" (also the ITDA video picker's former "MiniMax H3" tab).

## [0.7.0] — 2026-10-07

Asset Library follow-ups. See `PORT_LEDGER.md` rows 24–25.

### Added
- **Phone layout (≤767px) for every Asset Library screen** (desktop unchanged): categories and project names are a combo box, the
  Assets-tab viewer opens as a full-screen sheet (✕ closes), cards 3 / 2 / 2 per row, touch-size controls and 16px inputs, wrapping
  top / bottom bars, 3-column gallery-import and picker grids, full-width `@` list that moves above the box when the keyboard
  leaves no room.
- `@` autocomplete on the main clip prompt boxes (it was only in Prompt Edit), sharing the 4 s library-context memo
  (`libraryContextCached`).

### Fixed
- Clip meta now records the library set the clip actually used (its own when overriding; a chained clip without `first`), not the
  node-wide one.

### Notes
- Using the library through `https://studio.tjtj.cloud` needs `allowed_origins` in ComfyUI's `tj_reflib.json` (see README);
  without it the Asset tab shows "FORBIDDEN: Cross-origin requests are not allowed."
- Package version set to 0.7.0 (it had stayed at 0.2.0 / 0.0.0 while this changelog moved on).

## [0.6.0] — 2026-10-07

Coordinated with `ComfyUI-TJ_NODE_STUDIO_ONE` (node → web). See `PORT_LEDGER.md` rows 22–23.

### Added
- **MiniMax H3 "7+1 hi-res finish"** (Turbo LoRA (Basic) only): 7 of the 8 steps at Start MP, latent upscale, the last step at
  Final MP; Canvas MP and steps lock while on; preview overlay "Upscaling & refining detail…"; pink border on such clips in the
  gallery; kept in presets / Reuse / clip meta. Needs `BlockSparseAttention` (added to the availability list).
- **MiniMax H3 Asset Library** (ComfyUI-TJ_NODE's `/tj_node/reflib` REST): an **Asset** tab (first pill) to browse / register /
  replace / save / delete assets and build projects; "Files / Gallery | Asset Library" source switch for Reference and a library
  frame block for First/Last (node-wide and per clip in Prompt Edit); `@` autocomplete + Load check; library-aware Prompt
  Write / Refine; graph emits `TJ_H3Reference` / `TJ_H3ImageToVideo` (also at the final size with 7+1).
- Dev proxy: `/tj_node` (kept at its original Host — the library's guard only accepts same-origin requests).

### Changed
- Prompt entries keep their per-clip override fields (override / refImages / refVideos / refAudios / lastFrame / header / footer)
  across a reload, as the node does.
- `ctx.refreshModes` is now wired (settings that change the available modes re-render the pills, left panel and prompts).

## [0.5.0] — 2026-10-06

Coordinated with `ComfyUI-TJ_NODE_STUDIO_ONE` (node → web). See `PORT_LEDGER.md` rows 13–21.

### Added
- **MiniMax H3**: Prompt Refine **Include Images** (inside the Refine dialog); main-screen Refine / Prompt Write open
  the Prompt Edit popup transiently (closes after cancel/apply/discard); **Load more** gallery paging with a user-set
  page size (Settings → Output, default 50) for the video gallery, image gallery and video picker; filter-empty
  message keeps Load more; Image Generator **2nd Pass Steps** 3/4/5, Steps default 20, "Prompt Edit" popup, editable
  Character Sheet box with System Prompt Save/Reset; LTX ✨ Write from frame samples several frames; **Image LLM**
  settings section; Turbo mode remembered immediately.
- **Connect Custom** (OpenAI-compatible) LLM backend in every LLM picker (shared `customLlmControls`).
- Image tools' LLM settings stored on the server (`llmSettingsStore.ts`); **Auto Enhance** checkbox in all image tools.
- **Krea2** Enhance toggle (Enhanced KSampler); **Anima** LoRA section (max 3).
- MusicMaker: stops the playing `<audio>` before deleting a track (Windows file lock).

### Fixed
- Refine dialog now prefills the last instruction (textarea default was set as an attribute).
- Prompt Edit popup no longer closes under the user after a cancelled "Refine again".

## [0.4.0] — 2026-10-03

Coordinated with `ComfyUI-TJ_NODE_STUDIO_ONE` (node → web, plus web-only items marked). See `PORT_LEDGER.md`.

### Added
- **QWEN IMAGE 2.1 ONE STUDIO (TJ)** — new tool (`src/tools/qwen21/`): T2I / I2I / Ref to Image /
  Edit (Draw annotation) / Inpaint / Outpaint / Upscale, plus **POSE** mode (2-stage SAM3D-Body
  extract → generate, interactive crop tool with aspect-ratio presets). Edit/Inpaint annotations
  replace their own image slot (never a second image — that shifted `<imageN>` indices).
- **ITDA ONE STUDIO** — 3-lane video/audio stitch timeline (desktop only; blocked on ≤767px).
- **MiniMax H3**: Image Generator (T2I / Ref2I), Character Sheet, Postprocess (Deblur / Denoise /
  Upscale / Skin Retouch / Grain / Interpolate / Resize + Compare range-trim), FlashVSR upscale,
  Face Refine, LTX 2.5 Upscale, Prompt Write / Prompt Refine, Llama GGUF backend, RTX size modes.
- **MusicMaker**: YuE2 as the 3rd engine (Text to Music / Cover Music); **Melody Editor**
  (piano roll → ABC → `YuE2GenerateMusic` mode "melody", Web MIDI, MIDI import/export);
  album-cover Copy / Paste / Upload / From Gallery (+ multi-select, square crop) and a pre-generation
  custom cover; playlist ↻ refresh.
- **Mobile**: single dropdown tool nav showing the active tool, landscape-orientation guard.
- **Headless CLIs** (`*-headless/`, for the Hermes agent): new `qwen21-headless`; `h3-headless` gained
  `onetake` (N clips chained via latent checkpoints + auto-stitch), `facerefine`, `imagegen_*`,
  `charsheet`, `imageupscale` and the FlashVSR clip-upscale branch; `music-headless` gained `yue2`
  (incl. optional own ABC melody) and file tagging via `save_meta`.

### Changed
- MusicMaker: tags (title/artist/album/comment/lyrics/seed/engine/cover) are embedded in the saved
  original at generation/meta-edit time; the Download button now serves the original file and uses
  its real extension (was a forced mp3 transcode).
- Shared Prompt Edit popup: Local GGUF backend gets GGUF/mmproj pickers; per-tool Model Format
  default applies reliably (per-instance `modelFormatTouched` flag).
- ITDA App Settings: LLM Backend section removed (ITDA makes no LLM calls); reopens the last-used project.
- Working spec docs moved to `docs/` (`HEADLESS_HANDOFF.md` stays at the root).

### Fixed
- POSE crop tool: ratio-locked drags from the n/w handles teleported the box.
- POSE stage 2 "Invalid image file" (render now copied output → input first).
- `/qwenimage21_one` was missing from the dev-server proxy list (models "none", settings not saved).

## [0.3.1] — 2026-09-11

Coordinated with `ComfyUI-TJ_NODE_STUDIO_ONE` v1.25.x (node → web). See `PORT_LEDGER.md`.

### Changed
- **OpenRouter LLM: separate text and vision model + backend per surface** (node `49422ca` /
  `488bad2` / `b995d8d`). The Enhance / brief-writing call (text only — can be a cheap model
  like DeepSeek) and the Image→Prompt / analyze call (reads pixels — needs a multimodal model
  like Gemini or Qwen-VL) each pick their own OpenRouter model **and** backend. Image tools:
  `backend`/`or_model` → `backend_text`/`backend_vision` + `or_model_text`/`or_model_vision`.
  MiniMax H3 Settings → LLM: two independent rows (Brief / Vision), any native/OpenRouter
  combination. One shared `.env` key. Legacy single values migrate into both roles. Model
  pickers are now a filterable full list (no capability filter — the user chooses).
- **MiniMax H3 — PDD Acc is a core-native LoRA now** (node `e77dfc9` / v1.25.1). ComfyUI
  v0.35.0 (#15908) absorbed the PDD progressive-distillation head bank into core `FinalLayer`.
  PDD turbo now emits `LoraLoaderModelOnly` (was `MiniMaxH3PDDAccApply`) on a plain
  `BasicScheduler` — no apply node, no dedicated pack. The PDD Acc picker draws from the
  regular LoRA list; "head strength" is gone. **Use the ComfyUI-converted file**
  (`…_pruned_comfy.safetensors`) — the raw alibaba-pai one applies 0 patches. Needs core ≥ v0.35.0.

### Removed
- **MiniMax H3 — "H3 Cache" block-cache option** (`ComfyUI-MiniMaxH3-Cache`). It global-patched
  `MiniMaxH3Model._forward` at import with a pre-#15908 fork, breaking **every** H3 render on
  ComfyUI core 0.35+. `FirstBlockCache` is the survivor; a saved `h3cache` state / preset
  falls back to `none`. Its `reuse threshold` / `max steps` / `start %` / `end %` fields are gone.

## [0.3.0] — 2026-09-06

**MusicMaker** joins the studio, and an **OpenRouter cloud LLM backend** is wired through
every tool's text/vision helpers. Ported overnight in coordination with
`ComfyUI-TJ_NODE_STUDIO_ONE` (node → web); each item verified against a live ComfyUI. See
`PORT_LEDGER.md` for the per-change node↔web mapping.

### Added
- **MusicMaker** (`#music`, node `MusicMakerOneTJNode`) — one tool, two engines (**MiniMax
  Music 3** native + **Ace-Step 1.5** 3× progressive SamplerCustom). SUNO-style layout:
  left compose panel (Title / Song·Instrumental / lyrics + section tags / style + chips /
  vocals / BPM·key·time-sig / advanced per-engine), always-visible right playlist, bottom
  player bar. Generation **queue** (snapshot-per-click, per-job cards with live stage/%),
  **Krea2 album covers** generated with each track, per-track **regenerate cover**
  (Auto / Prompt), **tagged-MP3 download** (ID3 cover + lyrics + style). Lyrics / style /
  title / cover-prompt go through an LLM with three backends — **Local GGUF** (ComfyUI-TJ_NODE),
  **OpenRouter**, **ComfyUI TextGenerate** — all server-side (`POST /music_one/llm/run`); the
  static SPA never holds an API key. Ace-Step sampling stages 2 & 3 are sequential opt-in
  checkboxes. Engine order: Ace-Step first + default.
- **MusicMaker library on the standalone gallery page** (`gallery.html#music`) — 2-column
  track grid, player, multi-select delete, favourite, info, rename, tagged-MP3 download,
  Reuse (hops to `#music`), a Save-folder setting, and the same 👁 blur toggle as every
  other gallery tab.
- **OpenRouter backend for the image tools' LLM panel** (Krea2 / Z-Image / Flux2 Klein /
  Qwen 2511 / SDXL / Anima) — a **Backend** select (Local GGUF | OpenRouter) in both the
  ✨ Enhance and 🖼 Image→Prompt tabs, an OpenRouter model picker, and a masked key field.
  When the local GGUF LLM (ComfyUI-TJ_NODE) isn't installed the panel falls back to
  OpenRouter instead of a dead banner.
- **OpenRouter backend for MiniMax H3 Image→Brief** — Settings → LLM: **Native (ComfyUI
  CLIP)** or **OpenRouter**; under OpenRouter the CLIP pickers hide and a model + key field
  appear. `analyze` sends every reference image in one vision message.
- **Menu group renamed** `Video Generator` → `Media Generator`; MusicMaker sits directly
  right of MiniMax H3.
- **Reference audio / Audio Lock from the MusicMaker playlist** — MiniMax H3's audio slots
  (left panel + per-clip override) and the Audio Lock file picker gain a 🎵 button that
  lists MusicMaker tracks and copies the pick into `input/`.
- **MusicMaker mobile layout** (≤767px) — compose / playlist stack vertically, drag-resize
  handle hidden, player bar trims to the essentials, card grids drop to one column.

### Changed
- **Sensitive-media hide list moved to a shared server list** (`GET/POST
  /tj_shared/sensitive_media`) — the node galleries and this web twin now read/write one
  list, so hiding a picture in one place hides it everywhere. `src/shared/sensitiveMedia.ts`
  switched off `localStorage`; on first run the browser's existing list is unioned into the
  server set (`{add:[...]}`), then a `migrated` flag is set. localStorage stays only as a
  read-through mirror (instant blurred paint, offline fallback) — the server is
  authoritative, clearing the mirror can't lose anything. The 👁 toggle now also appears on
  MusicMaker playlist rows.
- **Track detail shows the LLM that wrote it** — `commonMeta` records the resolved model per
  backend; the Info panel adds an `LLM` line.
- The Vite dev proxy forwards `/music_one` to ComfyUI (was hitting the SPA fallback).
- `install_comfyui_dependencies.bat` adds `ComfyUI-Openrouter_node` and `JK-AceStep-Nodes`
  (MusicMaker's Ace-Step `jkass_quality` sampler; the Ace-Step 1.5 / MiniMax Music 3
  encode + latent + sampler-select nodes are ComfyUI-core); `ONE_SHOT_INSTALL.md` bumps the
  node version check to 1.25.0, verifies `MusicMakerOneTJNode`, and lists the MusicMaker
  model + OpenRouter-key setup.

### Fixed
- **MusicMaker playback on iOS Safari** — (1) the playlist title tap deferred `audio.play()`
  by 200ms (a debounce), which loses the user gesture iOS requires — now plays synchronously,
  a fast second tap restarts; (2) FLAC tracks (iOS can't decode FLAC in `<audio>`) stream the
  server's MP3 transcode (`/music_one/download`) unless `canPlayType` is confident.
- **Queue no longer silently passes an LLM failure through** — a caption/lyrics LLM error in
  `processJob` now fails the job (red card) instead of rendering a track with the raw brief.
- Choosing an audio Format or adding/removing a LoRA no longer snaps the compose panel back
  to the top; the lyric LLM now receives the real song length (a `3:00` in the brief wins
  over the slider).
- Gallery Reuse "No meta" — `loadMeta()` returned the raw `{ok, meta}` wrapper; callers
  checked `meta.mode`.
- Sensitive-media blur flicker / bleed over the H3 hover video (dropped `backdrop-filter`
  and `transform: scale`, blur the media in place, clip the tile).

## [0.2.0] — 2026-09-03

MiniMax H3 brought to parity with `ComfyUI-TJ_NODE_STUDIO_ONE` v1.20.0 → v1.24.0. Ported
overnight in coordination with the node repo; each item verified against a live ComfyUI.
See `PORT_LEDGER.md` for the per-change node↔web mapping.

### Added
- **Continue / Extend** (node v1.21.0–1.21.2) — resume a multi-clip run from a finished
  clip ("Continue generating the clip", gallery frame picker), one-click **Extend** from a
  gallery clip (LLM-drafted continuation prompt → FL2VA render → auto-stitch), and user
  pipeline presets that carry the full left-panel recipe (steps / sampler / PDD file /
  turbo axes), not just the accelerator mode
- **Enhance result — 3 apply modes** (node v1.22.0): One Prompt / Auto Split (default) /
  Use selected, chosen after the model answers; `parseBrief` broadened for structured audio
  sections and instruction/vision-echo stripping
- **Per-field Undo / Clear** on the three Prompt Edit text fields, button text dimming when
  it can't act (node v1.22.1–1.22.2)
- **Drag-reorder** the CLIPS list and every attached-media grid (reference images, per-clip
  images, the shared video/audio tiles); CLIPS rows labelled `N - Clip Prompt #N`;
  drag-resizable preview box (node v1.23.0)
- **Inline deblur / upscale now recorded in clip metadata** (node v1.23.1–1.23.2): the
  sidecar re-probes the real output size, keeps `sourceW/H`; gallery post-process names
  every stage (`deblur + upscale`, `rtx upscale`, `interpolation`); thumbnail cards show
  `⇪` upscaled / `✧` deblurred / `⇄` interpolated badges; a "save the clip before
  deblur/upscale" toggle keeps the raw decode as a separate `_raw` clip
- **H3 attention forward patch no longer gated on the backend** (node `0876abc`) — CK /
  SolAttn / SLA no longer disable MemEff Sage; both run, with an overlap note explaining
  which layer each covers. The migration no longer lets SLA hijack the backend slot
- **H3 optimizer axis** (node v1.24.0, `SPEC_MINIMAX_H3_PIPELINE_AXES.md` §③) — a third
  Attention-accordion control wrapping Zironic `H3-Optimizations`. **H3 Memory Opt**
  preserves the selected dense backend (Sage / **Comfy Kitchen** / stock) and wraps it —
  the way to run a memory-efficient CK; never blocked. **+ Sparse** adds `H3SparseAttention`,
  gated wherever it can't own the attention (any turbo, an already-sparse backend, or an H3
  forward patch)
- `install_comfyui_dependencies.bat`: finds ComfyUI Desktop's `<ComfyUI>\.venv` Python (was
  falling through to system Python); the system-Python fallback is opt-in only now; adds
  `ComfyUI-VFI` (gallery interpolate) and `H3-Optimizations`; 7-entry Python discovery order
  matching the node's installer
- `.gitattributes` forces CRLF on `*.bat` / `*.cmd` / `*.ps1`
- `ONE_SHOT_INSTALL.md` — a copy-paste full-stack install prompt for Claude Code / Codex users

### Fixed
- **PDD Acc file (FL2VA / Ref2VA) selections weren't persisting** — missing from the
  `saveConfig` payload and the `getConfig` restore; the node's `mmh3_get_config` also
  dropped them
- **"Sampling · step N/M" showed wrong totals** — the progress handler forwarded every
  ComfyUI `progress` event; now filtered to the sampler node + running job
- Stitched mp4s wouldn't play on iOS Safari over the tunnel (node added `-movflags
  +faststart`); gallery upscale/interpolate hang on iPhone (missing `/history` completion
  poll on the fresh-submit path); post-process meta showed source dimensions, not the
  upscaled/interpolated output
- Duration-based chunk sizing for gallery post-process (RTX VSR whole-file < 15s / 15s
  chunks; upscale model whole-file < 10s / 5s chunks)
- Single-shot gallery post-process now survives a tab reload (snapshot on queue, resume on
  next gallery open)
- Both `.bat` files had LF line endings — `cmd.exe` misparses an LF-only batch file once
  labels / subroutines are involved
- The installer's numpy version probe printed "The filename … is incorrect" and skipped the
  numpy pin-back (a `for /f ('"%PYTHON%" … | findstr …')` quoting bug)
- `groundingdino-py` `UnicodeDecodeError` on cp949 Windows (the web installer already set
  `PYTHONUTF8=1`; the node adopted it)
- `public/comfy_port.txt` no longer tracked — it's machine-local config the installer writes

## [0.1.0] — 2026-08-26

First tagged release. Highlights since the last untagged snapshot (2026-08-18):

### Added
- **Next Gen FIFO queue** for MiniMax H3 — queue up follow-up runs (any clip count) while one
  is in progress, with a popup to inspect/cancel individual queued entries
- Run-state snapshot freeze: a run now reads only the panel state captured at its own start,
  so editing the live panel for a queued Next Gen entry no longer affects a run in progress
- Refresh-recovery hardening — `/history` polling fallback on reattach, so a genuine tab
  close+reopen (not just a refresh) no longer leaves a resumed run stuck forever
- Tab-close warning (checkbox, on by default) plus a "Force Stop Queue" escape hatch in the
  restart popup for a job stuck past what the ordinary Stop button can clear
- Stop button now checks whether the currently-running server job is actually this screen's
  clip before interrupting, with a confirm if it looks like someone else's
- Gallery clip metadata now records per-clip LoRA config (turbo + general slots) and actual
  render time; gallery "Reuse" restores a clip's full generation settings, not just the prompt
- Settings' "Avg minutes per clip" is now measured from past clips matching the current
  settings, instead of a fixed manual guess
- **MiniMax H3 pipeline axis redesign** (ported from ComfyUI-TJ_NODE_STUDIO_ONE v1.17.0) —
  replaced the single Acceleration dropdown + scattered attention/cache checkboxes with one
  control per patch layer (Turbo / Attention backend+forward / Block Cache / Spectrum / Model
  Patches), each shown as a collapsible section in the left panel; blocked combinations are
  greyed out with the reason shown inline instead of hidden. Fixes two silent no-op bugs found
  in the audit (H3 SLA Attention could silently overwrite Sage/SolAttn; MemEff Sage could
  silently disable whichever attention backend was selected). Adds the
  `MiniMaxH3FusedModulation` and `MiniMaxH3ScheduledSolAttentionPatch` nodes. Saved workflows
  migrate to the new axes automatically on load
- Free Text Encoder VRAM optimization for MiniMax H3 (`TJ_FreeTextEncoderVRAM`) — frees the
  text encoder right after conditioning is built, before the diffuse model needs full VRAM
- H3 FirstBlockCache detail settings (mode presets + custom threshold/window/hits/temporal
  guard), previously hardcoded
- Local ComfyUI port is now configurable (`?comfy_port=` URL override, `public/comfy_port.txt`,
  or `VITE_COMFY_PORT`) instead of a hardcoded 8188 — needed for running multiple ComfyUI
  installs side by side
- `install_comfyui_dependencies.bat` overhaul: rewritten fully in English, restructured to
  avoid a class of `cmd.exe` parenthesis-parsing bugs, now upgrades pip/setuptools/wheel and
  installs `wheel-stub` up front, retries a failed install with `--no-build-isolation`,
  re-checks/updates (`git pull`) already-cloned repos instead of skipping them outright, and
  adds the `ComfyUI-TJ_NODE` and `ComfyUI-PlagueKind-Nodes` dependencies that were missing

### Fixed
- Image gallery picker (used by MiniMax H3's frame/reference slots and the Ollama vision
  picker) defaulted to the first image tool's gallery instead of the INPUT tab
- Gallery hover-preview video was loading on touch-device taps due to synthesized mouseenter
  events, silently eating the tap meant for the info icon next to it

## [Unreleased] — 2026-08-18

### Added
- ComfyUI 서버 주소를 **접속 호스트에 따라 런타임에 자동 선택** (`shared/comfyBase.ts`) —
  `127.0.0.1`/`localhost`로 열면 항상 로컬 ComfyUI로 직접 연결, 그 외 도메인(터널 등)으로
  열면 `VITE_COMFY_URL`을 사용. 로컬 접속과 외부(모바일) 접속이 재시작·설정 전환 없이
  동시에 동작한다. 저장소가 public으로 전환됨에 따라 실제 `.env`는 gitignore 처리하고
  플레이스홀더 값의 `.env.example`만 커밋 (README에 외부 접속 설정 안내 추가)
- 이미지 도구 5종(Krea2/Z-Image/Klein/Qwen2511/SDXL) 갤러리의 Select 모드에 **→ FL2VA** /
  **→ REF2VA** 버튼 추가 — 선택한 결과 이미지를 MiniMax H3의 First/Last Frame 또는
  Reference 슬롯으로 보내고 해당 모드로 자동 전환
- 도구 간 공용 **갤러리 이미지 피커** (`shared/imageGalleryPicker.ts`) — 5개 이미지 도구의
  갤러리를 한 오버레이에서 상단 탭으로 넘나들며 볼 수 있음
- MiniMax H3와 5개 이미지 도구의 **모든 이미지 업로드 카드**에 갤러리 피커 버튼 추가 —
  로컬 업로드/드래그 외에 다른 도구의 갤러리에서 바로 소스 이미지를 선택 가능
- 이미지 업로드 카드에 현재 선택된 이미지를 지우는 **✕ 삭제 버튼** 추가 (기존에는
  MiniMax H3에만 있었음)
- ComfyUI 백엔드 의존성 자동 설치 배치 스크립트 (`install_comfyui_dependencies.bat`) —
  ComfyUI 설치 경로를 입력받아 `ComfyUI-TJ_NODE_STUDIO_ONE`과 필요한 의존 커스텀 노드
  전부를 설치(이미 설치된 항목은 스킵)

### Fixed
- 갤러리 피커에서 네이티브 `align-items: center` 중앙 정렬 flex 레이어와 스크롤 그리드가
  겹치며 썸네일이 얇게 눌려 보이던 버그 수정 (`min-height: 0` + `grid-auto-rows: min-content`)
- 프리뷰 브라우저 환경에서 네이티브 `confirm()`/`prompt()` 다이얼로그가 조용히 실패해
  Reset 버튼·갤러리 삭제·템플릿 삭제가 먹통이던 문제를 자체 오버레이 다이얼로그
  (`confirmDialog`/`promptDialog`)로 교체해 해결 (6개 도구 전체 영향)

### Changed
- 갤러리 이미지 피커 크기를 6열 그리드, 가로 1056px·세로 840px로 확대

## 2026-08-17

### Added
- **SDXL** 도구 포팅 — T2I/I2I/Inpaint/Outpaint/Upscale(ESRGAN·Refiner·SeedVR2), Checkpoint
  ↔ Separate(UNet+DualCLIP+VAE) 모델 로딩 전환, 옵션형 Refiner
- **Qwen Image Edit 2511** 도구 포팅 — 7개 모드(T2I/I2I/Edit/Inpaint·Outpaint/Faceswap/
  Angle/Upscale)와 3D 카메라 각도 인터랙티브 컨트롤(Angle 모드), Lightning LoRA
- **Flux2 Klein** 도구 포팅 — T2I/I2I/Edit/Inpaint+Outpaint/Faceswap/Upscale, KV Cache 토글
- **Z-Image Turbo** 도구 포팅 — Phase 1(T2I/I2I/Upscale) 이후 Phase 2로 Inpaint/RE-BG(→
  REDRAW-BG로 개명)/ControlNet/Face Redraw 모드 완성
- 상단 메뉴를 4개 카테고리로 재구성하고 랜딩 페이지 재설계
- `ComfyUI-TJ_NODE_STUDIO_ONE` 저장소 링크, `127.0.0.1:8774`에서 서비스

### Fixed
- 여러 도구에서 반복 발견된 **프롬프트 누수 버그** — 모드 전환 시 이전 모드의 프롬프트가
  새 모드로 새어 들어가던 문제 (Z-Image → Krea2에서 동일 근본 원인 확인 후 일괄 수정)
- 프롬프트 마이그레이션 로직이 리로드할 때마다 마지막으로 입력한 프롬프트를 계속
  재누출시키던 문제
- 프롬프트 템플릿 오버레이가 도구마다 동일한 사본을 보여주던 버그
- I2I/Identity 모드에서 Send-to 이후 W/H 필드가 512 플레이스홀더로 보이던 문제
- Re-BG 모드의 BG Removal Model 드롭다운이 채워지지 않던 문제
- Inpaint 마스크 브러시 커서가 십자선 대신 실제 브러시 크기의 원으로 보이도록 수정

## 초기 커밋 — 2026-08-17

- Vite + Vanilla TypeScript + Tailwind CSS 스캐폴딩, 해시 기반 라우팅
- 공용 UI 헬퍼(`shared/ui.ts`)와 갤러리 컴포넌트
- **MiniMax H3** 도구 포팅 — Text/First-Last(FL2VA)/Reference(REF2VA) 모드, 클립 릴레이 +
  자동 합본, LLM 프롬프트 보강 오버레이, Settings, 실시간 생성 큐 연동, 갤러리
- **Krea 2** 도구 포팅 — T2I/I2I/ControlNet/Identity/Upscale(SeedVR2)
