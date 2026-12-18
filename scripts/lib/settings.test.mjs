// Run: pnpm test:scripts

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readVar, writeVars } from "./settings.mjs";

test("a settings file with a key in it can be read by this user only", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mergen-vars-"));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const fresh = join(dir, ".dev.vars");
  await writeVars(fresh, { ATTESTER_SECRET: "S-made-up" });
  assert.equal((await stat(fresh)).mode & 0o777, 0o600);

  // A file from before, as an editor or an older version of these scripts left it.
  const old = join(dir, "old.vars");
  await writeFile(old, "RPC_URL=https://example.invalid\n", { mode: 0o644 });
  await writeVars(old, { ATTESTER_SECRET: "S-made-up" });
  assert.equal((await stat(old)).mode & 0o777, 0o600);
  assert.equal(await readVar(old, "ATTESTER_SECRET"), "S-made-up");
  assert.equal(
    await readFile(old, "utf8"),
    "RPC_URL=https://example.invalid\nATTESTER_SECRET=S-made-up\n",
  );
});
