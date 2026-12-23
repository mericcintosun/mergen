import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // Fixed values for tests, independent of a local .dev.vars: a sample payee (public key
      // only) and the stand-in store. Tests of records on Stellar pass their own settings.
      miniflare: {
        bindings: {
          SEED_OWNER: "GADT6LJQT5RN5G3GYJGNMAPLRTZIQ44XQQW3A6DPHVXPPWKL2DQID42T",
          SEED_AT: "2026-12-01T00:00:00.000Z",
          DIRECTORY_CONTRACT_ID: "",
          ATTESTER_SECRET: "",
          TELEGRAM_ATTESTER: "",
        },
      },
    }),
  ],
});
