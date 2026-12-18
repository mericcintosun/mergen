// Run: pnpm test:scripts
//
// The money step as it is on the main network, where there is no faucet. The network is played.

import assert from "node:assert/strict";
import { test } from "node:test";
import { stellar } from "../../lib/stellar.mjs";
import { waitForMoney } from "./money.mjs";

const { Keypair } = stellar;
const NAMES = ["bank", "attester", "owner", "secondWallet"];

/** A launch whose contracts are there already, so that 10 XLM are needed and nothing is asked. */
function launch(balances) {
  const vault = Object.fromEntries(NAMES.map((name) => [name, Keypair.random()]));
  let asked = 0;
  const session = {
    profile: { friendbotUrl: null },
    vault,
    state: { deployedAt: "2026-12-19T00:00:00.000Z" },
    ledger: {
      balance: async (address) => {
        if (address !== vault.bank.publicKey()) return null;
        return balances[Math.min(asked++, balances.length - 1)];
      },
    },
  };
  return session;
}

/** Runs the step with a clock that is moved by hand, and returns what it said and how it ended. */
async function run(t, session, minutes) {
  const said = [];
  t.mock.method(console, "log", (line) => said.push(line));
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let ended = null;
  const step = waitForMoney(session).then(
    () => (ended = "went on"),
    (err) => (ended = `stopped: ${err.message}`),
  );
  for (let i = 0; i < minutes * 12 && ended === null; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(5_000);
  }
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.reset();
  if (ended !== null) await step;
  return { said: said.join("\n"), ended };
}

test("less than was asked for arrives: it says how much is there and how much is missing", async (t) => {
  // An exchange took its fee out of the 10 XLM. Later the rest comes.
  const session = launch([null, 9.99999, 9.99999, 10.5]);
  const { said, ended } = await run(t, session, 5);
  assert.match(said, /Send 10 XLM to this address/);
  assert.match(said, /9\.99999 XLM is there now\. 0\.00001 XLM is still missing/);
  assert.equal(said.match(/is still missing/g).length, 1, "said once, not every five seconds");
  assert.equal(ended, "went on");
});

test("after an hour with a part of the money it does not say that none arrived", async (t) => {
  const session = launch([null, 9.5]);
  const { ended } = await run(t, session, 62);
  assert.match(ended, /^stopped: 9\.5 XLM is there, and 0\.5 XLM is still missing/);
  assert.doesNotMatch(ended, /no money arrived/);
});

test("run again with a part of the money there: it asks for exactly the rest", async (t) => {
  const session = launch([9.5, 9.5, 10]);
  const { said, ended } = await run(t, session, 5);
  assert.match(said, /Send 0\.5 XLM to this address/);
  assert.match(said, /9\.5 XLM is there already/);
  assert.equal(ended, "went on");
});

test("an hour with nothing at all still says so", async (t) => {
  const { ended } = await run(t, launch([null]), 62);
  assert.equal(ended, "stopped: no money arrived in an hour. Run `pnpm mainnet` again later.");
});
