import { defineConfig } from "tsdown";

/**
 * One self-contained file for the function: every dependency is bundled, so the deployment
 * needs no node_modules next to it. api/svc.js at the repo root imports this file.
 */
export default defineConfig({
  entry: { vercel: "src/vercel.ts" },
  format: ["esm"],
  platform: "node",
  target: "node24",
  dts: false,
  clean: true,
  deps: { alwaysBundle: [/.*/], onlyBundle: false },
  outExtensions: () => ({ js: ".mjs" }),
});
