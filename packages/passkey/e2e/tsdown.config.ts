import { defineConfig } from "tsdown";

/** One script with everything in it, for the test page. Paths are from this folder. */
export default defineConfig({
  entry: ["page.ts"],
  outDir: "dist",
  format: ["esm"],
  platform: "browser",
  deps: { alwaysBundle: [/.*/] },
  dts: false,
  clean: true,
});
