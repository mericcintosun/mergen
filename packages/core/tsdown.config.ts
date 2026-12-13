import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  dts: true,
  platform: "neutral",
  clean: true,
  // One output file per source file. Together with "sideEffects": false in package.json,
  // a bundler that imports one helper (say, isDemoNumber) no longer takes the curve
  // arithmetic of blind.ts along with it. The web app's public pages rely on this.
  unbundle: true,
});
