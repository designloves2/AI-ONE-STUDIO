import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve, dirname } from "node:path";

const root = dirname(fileURLToPath(import.meta.url));

// Local ComfyUI port for the dev proxy. Same precedence the old client-side getComfyBase used,
// minus the per-browser ?comfy_port= override (that can't reach a build-time config — it now
// forces a direct connection instead, see src/shared/comfyBase.ts):
//   VITE_COMFY_PORT (env)  >  public/comfy_port.txt  >  8188
function localComfyPort(): string {
  const fromEnv = process.env.VITE_COMFY_PORT;
  if (fromEnv && /^\d+$/.test(fromEnv.trim())) return fromEnv.trim();
  try {
    const p = fileURLToPath(new URL("./public/comfy_port.txt", import.meta.url));
    const val = readFileSync(p, "utf8").trim();
    if (/^\d+$/.test(val)) return val;
  } catch {}
  return "8188";
}

const COMFY = `http://127.0.0.1:${localComfyPort()}`;

// LLM routes (OpenRouter / local GGUF / TextGenerate) can legitimately run a minute or more
// server-side. http-proxy defaults to a short socket timeout and, on timeout, silently RESETs
// the connection — the browser then sees only a raw `TypeError: Failed to fetch` with no
// status to surface. Give upstream a long leash, and when it does fail, hand back a readable
// 504 JSON body instead of a dead socket.
const PROXY_TIMEOUT_MS = 600_000;
const longProxy = (extra: Record<string, unknown> = {}) => ({
  target: COMFY,
  changeOrigin: true,
  timeout: PROXY_TIMEOUT_MS,
  proxyTimeout: PROXY_TIMEOUT_MS,
  configure: (proxy: any) => {
    proxy.on("error", (err: any, _req: any, res: any) => {
      if (res && !res.headersSent && typeof res.writeHead === "function") {
        res.writeHead(504, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: `upstream proxy error: ${err?.code || err?.message || "failed"}`, stage: "proxy" }));
      } else if (res && typeof res.end === "function") {
        try { res.end(); } catch {}
      }
    });
  },
  ...extra,
});

// Every path prefix ComfyUI (core + the TJ_NODE_STUDIO_ONE packs + Manager) serves. On a local
// or LAN visit the frontend talks to its own origin (getComfyBase() === "") and Vite forwards
// these here — so a direct :8774→:8188 request, which the studio-only --enable-cors-header would
// otherwise block, never happens.
// The list lives in comfy_paths.json, shared with the production server (serve.mjs) so the two cannot drift.
// (/h3_facerefine is ComfyUI-H3-FaceRefine's own unprefixed picker route; without it a request falls through to the SPA fallback.)
const comfyPaths: string[] = JSON.parse(readFileSync(resolve(root, "comfy_paths.json"), "utf8")).paths;

const appVersion: string = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).version;

export default defineConfig({
  // the one place the version comes from: package.json (shown in the window / tab title)
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  plugins: [
    tailwindcss(),
    // RunningHub mode: same handler as serve.mjs, in front of the ComfyUI proxy
    {
      name: "aos-cloud",
      async configureServer(server) {
        const mod = pathToFileURL(resolve(root, "server-lib/cloud/index.mjs")).href;   // the config runs from a temp folder
        const { handleCloud, handleCloudUpgrade, setLocalComfy } = await import(/* @vite-ignore */ mod);
        setLocalComfy(() => ({ url: COMFY, headers: {} }));
        // before the /ws proxy: a taken socket is renamed so the proxy leaves it alone
        server.httpServer?.prependListener("upgrade", (req, socket) => { if (handleCloudUpgrade(req, socket)) req.url = "/__aos_ws"; });
        server.middlewares.use((req, res, next) => { handleCloud(req, res).then((done: boolean) => { if (!done) next(); }, next); });
      },
    },
  ],
  // index.html = the studio app; gallery.html = the standalone gallery-only page
  // (not linked from the menu, reached by its own URL).
  build: {
    rollupOptions: {
      input: {
        main: resolve(root, "index.html"),
        gallery: resolve(root, "gallery.html"),
      },
    },
  },
  server: {
    // true = bind 0.0.0.0 so another machine on the LAN can reach http://<this PC's LAN IP>:8774
    // directly. External tunnels forward to this same port; studio.tjnode.cloud stays allowed via
    // allowedHosts. (127.0.0.1-only used to leave LAN visitors' HMR socket unable to connect,
    // looping reconnects/refreshes — host must actually be open for the HMR client too.)
    host: true,
    port: 8774,
    strictPort: true,
    allowedHosts: ["studio.tjnode.cloud", "studio.tjtj.cloud"],
    proxy: {
      ...Object.fromEntries(comfyPaths.map((p) => [p, longProxy()])),
      // ComfyUI-TJ_NODE's Reference Asset Library REST (the H3 Asset tab). Its guard only accepts a request whose
      // Origin host equals the Host header, so unlike the routes above the original Host must reach it (changeOrigin: false).
      "/tj_node": longProxy({ changeOrigin: false }),
      "/ws": longProxy({ target: COMFY.replace(/^http/, "ws"), ws: true }),
    },
  },
});
