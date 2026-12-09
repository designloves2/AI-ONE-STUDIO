// updates.ts — the headlines under "Latest updates" on the landing page, newest first (the page shows the first five).
// Add one line here with every release that users can notice.
export const UPDATES: { version: string; date: string; title: string }[] = [
  { version: "0.43.0", date: "2026-12-09", title: "RunningHub model picker in every image tool, with separate local and RunningHub choices" },
  { version: "0.42.0", date: "2026-12-09", title: "Pick models straight from RunningHub, no local ComfyUI needed" },
  { version: "0.41.1", date: "2026-12-09", title: "RunningHub-only computers no longer get stuck on Local, and Face Refine stays open" },
  { version: "0.41.0", date: "2026-12-09", title: "Face Refine on RunningHub, refine just a range, live points and low-balance notices" },
  { version: "0.40.0", date: "2026-12-09", title: "An Asset tab in the image tools, and your assets inside the gallery picker" },
  { version: "0.39.1", date: "2026-12-09", title: "To Asset no longer renames a picture that is already in your library" },
  { version: "0.39.0", date: "2026-12-09", title: "Load images from your Asset Library, and save results to it with one button" },
  { version: "0.38.3", date: "2026-12-09", title: "RunningHub leaves out the options it cannot run instead of switching to your GPU" },
  { version: "0.38.2", date: "2026-12-08", title: "RunningHub: Stop cancels at once, and H3 can use a 48 GB GPU" },
  { version: "0.38.1", date: "2026-12-08", title: "Pick local GPU or RunningHub right above each Generate button" },
  { version: "0.38.0", date: "2026-12-08", title: "On RunningHub: use your Asset Library, and local-only features run on this PC (green dot)" },
  { version: "0.37.1", date: "2026-12-08", title: "RTX VSR upscaling now works with the RunningHub backend" },
  { version: "0.37.0", date: "2026-12-08", title: "Upscale, deblur and smooth your videos on RunningHub, with sharper 16 MP H3 images" },
  { version: "0.36.0", date: "2026-12-08", title: "Generate in the cloud with RunningHub when this PC's GPU is busy or off" },
  { version: "0.35.0", date: "2026-12-07", title: "A new home screen with model cards, a live gallery strip and the latest updates" },
  { version: "0.34.0", date: "2026-12-07", title: "Make a RefMod straight from a gallery, a playlist or a file on your computer" },
  { version: "0.33.0", date: "2026-12-07", title: "Prompt History brings back what you typed, and RefMod saves references for MiniMax H3" },
  { version: "0.32.1", date: "2026-12-05", title: "Prompt writing and generation now take turns on the GPU" },
  { version: "0.32.0", date: "2026-12-05", title: "Camera Control comes to the MiniMax H3 Image Generator" },
  { version: "0.30.0", date: "2026-12-05", title: "New 3D Camera Control in all eight image tools" },
];
