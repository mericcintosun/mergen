// Run: pnpm test:scripts
//
// The command line itself, started the way `pnpm mainnet` starts it, with a home folder of its
// own and no terminal. Nothing here gets as far as a network.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const RUN = fileURLToPath(new URL("./run.mjs", import.meta.url));

async function run(t, ...args) {
  const home = await mkdtemp(join(tmpdir(), "mergen-run-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const { status, stderr } = spawnSync(process.execPath, [RUN, ...args], { env, encoding: "utf8" });
  return { status, stderr, left: await readdir(home) };
}

test("a mistyped --rehearse is refused, and is not taken for the main network", async (t) => {
  for (const args of [
    ["--rehearsal"],
    ["--rehearsal", "--yes"],
    ["-rehearse"],
    ["status", "--dry-run"],
  ]) {
    const { status, stderr, left } = await run(t, ...args);
    assert.equal(status, 1, args.join(" "));
    assert.match(stderr, /Stopped: there is no option "-/, args.join(" "));
    assert.deepEqual(left, [], "nothing was written");
  }
});

test("the main network is not for a program: without a terminal nothing starts", async (t) => {
  const { status, stderr, left } = await run(t);
  assert.equal(status, 1);
  assert.match(stderr, /needs a person at a terminal/);
  assert.deepEqual(left, []);
  const yes = await run(t, "--yes");
  assert.match(yes.stderr, /--yes works for the rehearsal only/);
});
