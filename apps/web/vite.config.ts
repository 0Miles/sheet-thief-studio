import { fileURLToPath } from "node:url";

import { alphaTab } from "@coderline/alphatab-vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

// In development Vite serves the page and forwards /api and /collab to the server.
const server = process.env.SERVER_URL ?? "http://localhost:8031";
const proxy = {
  "/api": { target: server, changeOrigin: false },
  "/collab": { target: server, ws: true, changeOrigin: false },
};

// What the server adds to the page of a read-only link in production, where it serves the page
// itself (docs/spec/security.md, section 6): the token is in the URL.
const headers = { "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };

export default defineConfig({
  // Paths relative to the page, which its `<base>` resolves: `/` on its own, `/plugin/<key>/`
  // behind the karyl-chan bot (docs/spec/karyl-login.md, section 6).
  base: "./",
  plugins: [
    vue(),
    // Build tooling only: bundles alphaTab's workers and copies its font and soundfont into
    // public/. The app itself reaches alphaTab through @studio/score-render (docs/adr/0003).
    alphaTab({ alphaTabSourceDir: fileURLToPath(new URL("../../packages/score-render/node_modules/@coderline/alphatab/dist", import.meta.url)) }),
  ],
  // zod, as every module here imports it, set to parse without eval before any schema is built
  // (packages/contracts/src/withoutEval.ts).
  resolve: {
    alias: [
      { find: new RegExp("^zod$"), replacement: fileURLToPath(new URL("../../packages/contracts/src/withoutEval.ts", import.meta.url)) },
    ],
  },
  // @karyl-chan/ui ships .vue/.ts source with module-level state (confirm dialog, toasts):
  // pre-bundling it beside the source files would create two copies of that state in dev.
  optimizeDeps: { exclude: ["@karyl-chan/ui"] },
  server: { port: 5183, strictPort: true, proxy, headers },
  preview: { port: 5183, strictPort: true, proxy, headers },
  build: { chunkSizeWarningLimit: 2500 },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
  },
});
