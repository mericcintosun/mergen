import { defineConfig, devices } from "@playwright/test";

const PORT = 5287;

/** Real passkeys in a real browser: `pnpm --filter @mergenpay/passkey e2e`. No network is used. */
export default defineConfig({
  testDir: "./e2e",
  testMatch: "*.e2e.ts",
  reporter: [["list"]],
  use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `pnpm e2e:page && node e2e/serve.mjs ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
  },
});
