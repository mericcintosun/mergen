import { defineConfig } from "tsdown";

export default defineConfig({
  // support.ts is an entry of its own: a page needs it for its first button, long before the rest.
  // So is smart.ts: it brings smart-account-kit, which most people never need.
  entry: ["src/index.ts", "src/support.ts", "src/smart.ts"],
  format: ["esm"],
  dts: true,
  platform: "neutral",
  // Every browser that can get a secret from a passkey is from 2025 or later.
  target: "es2022",
  clean: true,
});
