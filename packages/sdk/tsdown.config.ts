import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  dts: true,
  platform: "neutral",
  clean: true,
  // One output file per source file, as in @mergenpay/core: an app that only looks numbers up
  // does not carry standing orders, budgets and the login for real numbers along.
  unbundle: true,
});
