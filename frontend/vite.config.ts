import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Writes dist/sw.js with the exact files of this build, so the whole app can open without a network. */
function offlineShell(): Plugin {
  return {
    name: "offline-shell",
    apply: "build",
    writeBundle(options, bundle) {
      const files = [
        "/",
        "/finance-home-fg-icon-192.png",
        "/finance-home-fg-icon-dark-192.png",
        "/finance-home-cover.webp",
        ...Object.keys(bundle).filter((name) => !/\.(html|map)$/.test(name)).sort().map((name) => `/${name}`),
      ];
      const template = readFileSync(join(__dirname, "sw.template.js"), "utf8");
      const html = bundle["index.html"];
      const version = createHash("sha256").update(template).update(files.join())
        .update(html?.type === "asset" ? String(html.source) : "").digest("hex").slice(0, 12);
      writeFileSync(join(options.dir!, "sw.js"), template
        .replace("__VERSION__", version).replace('["__FILES__"]', JSON.stringify(files)));
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const cloudBuild = env.NETLIFY === "true" || env.VITE_DEPLOYMENT === "cloud";

  if (cloudBuild && env.VITE_AUTH_REQUIRED !== "true") {
    throw new Error(
      "Cloud builds require VITE_AUTH_REQUIRED=true; refusing to build an unprotected finance UI.",
    );
  }

  return {
    plugins: [react(), offlineShell()],
    build: {
      emptyOutDir: false,
    },
    server: {
      host: "127.0.0.1",
      port: 5173,
      proxy: {
        "/api": "http://127.0.0.1:8000",
      },
    },
  };
});
