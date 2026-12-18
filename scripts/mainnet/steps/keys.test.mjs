// Run: pnpm test:scripts

import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openVault } from "../vault.mjs";
import { makeKeys } from "./keys.mjs";

/** A launch in a folder of its own, with a person who says yes to everything. */
async function launch(t, state) {
  const dir = await mkdtemp(join(tmpdir(), "mergen-keys-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const profile = {
    name: "a test",
    title: "nowhere",
    network: "testnet",
    privateDir: join(dir, "private"),
    stateFile: join(dir, "state.json"),
  };
  const session = {
    profile,
    core: { newLookupSecret: () => "00".repeat(32) },
    state,
    vault: null,
    questions: 0,
    agree: async () => void session.questions++,
    save: async (more) => void (session.state = { ...session.state, ...more }),
  };
  return { dir, session };
}

test("the public facts of a launch without its keys: no new keys are made", async (t) => {
  // The keys file is on another machine, or was moved away. The addresses that hold the money
  // are in the state.
  const accounts = {
    bank: "GBANK",
    attester: "GATTESTER",
    owner: "GOWNER",
    secondWallet: "GSECOND",
  };
  const { dir, session } = await launch(t, { network: "testnet", accounts, deployedAt: "then" });
  t.mock.method(console, "log", () => {});
  await assert.rejects(makeKeys(session), /keys are not in .*keys\.json.*password manager/);
  assert.equal(session.questions, 0, "it stops before it asks");
  assert.deepEqual(session.state.accounts, accounts);
  assert.deepEqual(await readdir(dir), []);
});

test("a first run makes the keys and remembers their addresses", async (t) => {
  const { session } = await launch(t, {});
  t.mock.method(console, "log", () => {});
  await makeKeys(session);
  const vault = await openVault(session.profile);
  assert.equal(session.state.accounts.bank, vault.bank.publicKey());
  assert.equal(session.questions, 1);
});
