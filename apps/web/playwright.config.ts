import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests on Stellar testnet, through the app routes /app (My
 * number), /app/pay (Pay) and /app/activity (Activity). The root `pnpm dev`
 * starts the web app on 5173 and the local Workers on 8791-8793 (never 8787).
 * Each test makes throwaway test keys, funds them with Friendbot and sends
 * test XLM, so the timeouts are long and the projects run one after another.
 */
const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

/**
 * Set E2E_BASE_URL to take the same journey against a deployment instead of the
 * local stack, for example E2E_BASE_URL=https://<site> pnpm e2e. Nothing is
 * started locally in that case.
 */
const deployedUrl = process.env.E2E_BASE_URL?.replace(/\/+$/, "");

/** E2E_TARGET=build opens the production build (`pnpm build` first) and not the dev server. */
const testsTheBuild = process.env.E2E_TARGET === "build";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  use: {
    baseURL: deployedUrl ?? (testsTheBuild ? "http://localhost:4173" : "http://localhost:5173"),
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
    trace: "retain-on-failure",
  },
  webServer: deployedUrl
    ? undefined
    : testsTheBuild
      ? {
          command: "pnpm exec vite preview --port 4173 --strictPort",
          url: "http://localhost:4173/",
          reuseExistingServer: true,
          timeout: 60_000,
        }
      : {
          command: "pnpm dev",
          cwd: repoRoot,
          url: "http://localhost:5173/app",
          reuseExistingServer: true,
          timeout: 240_000,
          stdout: "ignore",
          stderr: "pipe",
        },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      // The room that Safari leaves a page on an iPhone, not the whole screen of one.
      name: "phone",
      use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 664 } },
    },
    {
      name: "reduced-motion",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        contextOptions: { reducedMotion: "reduce" },
      },
    },
  ],
});
