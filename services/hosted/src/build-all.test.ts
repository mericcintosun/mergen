import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// What the build script refuses before it builds anything. Nothing is built by this file: the
// script finds no pnpm here, so a build that is not refused stops at its first step, silently.

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url).href);
const script = at("../scripts/build-all.mjs");
const nothingToRun = at(".");

type Settings = Record<string, string>;

function build(settings: Settings, ...flags: string[]) {
  return spawnSync(process.execPath, [script, "--skip-packages", ...flags], {
    // Only these: nothing of the machine's own settings reaches the script.
    env: { PATH: nothingToRun, ...settings } as Settings as NodeJS.ProcessEnv,
    encoding: "utf8",
  });
}

describe("the build", () => {
  it("never makes the demo's site on the main network's host", () => {
    // The services read this setting with a space or a line end around it, so the build must.
    for (const MERGEN_NETWORK of ["mainnet", "mainnet\n", " mainnet "]) {
      const done = build({ MERGEN_NETWORK });
      expect(done.status).toBe(1);
      expect(done.stderr).toContain("the site is the test network's demo");
    }
  });

  it("makes the main network's host only where the services will know that they are it", () => {
    // Without the setting they would answer as the test network's, with its published key.
    const wrong: Settings[] = [{}, { MERGEN_NETWORK: "testnet" }, { MERGEN_NETWORK: "Mainnet" }];
    for (const settings of wrong) {
      const done = build(settings, "--services-only");
      expect(done.status).toBe(1);
      expect(done.stderr).toContain("MERGEN_NETWORK");
    }
  });

  it("refuses neither of the two that fit together", () => {
    const fitting: Array<[Settings, string[]]> = [
      [{}, []],
      [{ MERGEN_NETWORK: "mainnet\n" }, ["--services-only"]],
    ];
    for (const [settings, flags] of fitting) {
      const done = build(settings, ...flags);
      // It got as far as its first step, which is not there to run.
      expect(done.status).toBe(1);
      expect(done.stderr).toBe("");
    }
  });
});
