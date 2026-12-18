import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "tsdown";
// The ".ts" is for Node, which loads this file with its own resolver.
import { DEPLOYMENT_NAMES } from "./src/deployments.ts";

/** What a deployment file says, or null when it is not there. The host then answers 503. */
function deployment(name: string): unknown {
  const file = `contracts/deployments/${name}.json`;
  try {
    const path = fileURLToPath(new URL(`../../${file}`, import.meta.url).href);
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    console.warn(
      `${file} is missing or is not JSON. A host with MERGEN_DEPLOYMENT=${name} will answer 503.`,
    );
    return null;
  }
}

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
  define: {
    __DEPLOYMENTS__: JSON.stringify(
      Object.fromEntries(DEPLOYMENT_NAMES.map((name) => [name, deployment(name)])),
    ),
  },
  deps: { alwaysBundle: [/.*/], onlyBundle: false },
  outputOptions: { codeSplitting: false },
  outExtensions: () => ({ js: ".mjs" }),
});
