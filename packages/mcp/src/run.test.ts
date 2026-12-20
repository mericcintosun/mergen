import { describe, expect, it } from "vitest";
import manifest from "../package.json" with { type: "json" };
import { USAGE, run } from "./run";

// Every line here ends before a file is read, a key is made or anybody is asked.
async function runWith(argv: string[]) {
  const out: string[] = [];
  const said: string[] = [];
  const code = await run(argv, {
    terminal: { say: (line) => said.push(line), ask: async () => "" },
    out: (line) => out.push(line),
    env: {},
  });
  return { code, out: out.join("\n"), said: said.join("\n") };
}

describe("the command line", () => {
  it("says its version in one line, on standard output", async () => {
    for (const flag of ["--version", "-v"]) {
      expect(await runWith([flag])).toEqual({ code: 0, out: manifest.version, said: "" });
    }
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("explains itself in its own words when it makes no sense", async () => {
    for (const argv of [
      ["--nonsense"],
      ["setup", "--nonsense"],
      ["setup", "--limit"],
      ["start"],
      ["stop", "now"],
    ]) {
      expect(await runWith(argv), argv.join(" ")).toEqual({ code: 2, out: "", said: USAGE });
    }
    expect(await runWith(["--help"])).toEqual({ code: 0, out: "", said: USAGE });
    expect(await runWith(["-h"])).toEqual({ code: 0, out: "", said: USAGE });
  });

  it("names the command as people type it, and never the bare name", () => {
    expect(USAGE).toContain('npx @mergenpay/mcp setup --person "Sample=+447700900100"');
    expect(USAGE).toContain("npx @mergenpay/mcp stop");
    expect(USAGE).not.toContain("mergen-mcp");
  });
});
