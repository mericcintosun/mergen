// Run: pnpm test:scripts
//
// `close` with a network that is played: what it would send is looked at, and nothing is sent.

import assert from "node:assert/strict";
import { test } from "node:test";
import { stellar } from "../lib/stellar.mjs";
import { closeDown } from "./close.mjs";
import { addressesOf } from "./vault.mjs";

const { Keypair } = stellar;
const USDC = { code: "USDC", issuer: Keypair.random().publicKey() };
const xlm = (balance) => ({ asset_type: "native", balance });
const dollars = (balance) => ({
  asset_type: "credit_alphanum4",
  asset_code: USDC.code,
  asset_issuer: USDC.issuer,
  balance,
});

/** A deployment with nothing linked, whose wallet holds these lines. */
function deployment(ownerLines, destinationLines) {
  const names = ["bank", "attester", "owner", "secondWallet"];
  const vault = Object.fromEntries(names.map((name) => [name, Keypair.random()]));
  const destination = Keypair.random().publicKey();
  const accounts = new Map([
    [destination, destinationLines],
    [vault.owner.publicKey(), ownerLines],
    [vault.bank.publicKey(), [xlm("11.5000000")]],
  ]);
  const sent = [];
  const session = {
    profile: { title: "nowhere" },
    core: {},
    state: { accounts: addressesOf(vault) },
    vault,
    tx: (hash) => `tx/${hash}`,
    agree: async () => {},
    ledger: {
      balance: async (address) => (accounts.has(address) ? 1 : null),
      horizon: { loadAccount: async (address) => ({ balances: accounts.get(address) }) },
      send: async (key, operations) => {
        sent.push({ from: key.publicKey(), operations: operations.map((op) => op.body.type) });
        return { hash: "ab" };
      },
    },
  };
  return { session, destination, sent, vault };
}

test("a wallet that was sent a crumb of dollars is closed all the same: they go along", async (t) => {
  t.mock.method(console, "log", () => {});
  const { session, destination, sent, vault } = deployment(
    [dollars("0.0000001"), xlm("8.1000000")],
    [xlm("20.0000000"), dollars("3.0000000")],
  );
  await closeDown(session, destination);
  assert.deepEqual(sent, [
    { from: vault.owner.publicKey(), operations: ["payment", "changeTrust", "accountMerge"] },
    { from: vault.bank.publicKey(), operations: ["accountMerge"] },
  ]);
});

test("where the money goes cannot hold dollars: it says what to do, and nothing is sent", async (t) => {
  t.mock.method(console, "log", () => {});
  const { session, destination, sent } = deployment(
    [dollars("5.0000000"), xlm("8.1000000")],
    [xlm("20.0000000")],
  );
  await assert.rejects(
    closeDown(session, destination),
    /holds 5\.0000000 USDC, and G.{5}….{4} cannot receive USDC yet\. Add USDC to that wallet/,
  );
  assert.deepEqual(sent, []);
});

test("the deposit address of an exchange is refused: this sends no memo", async (t) => {
  t.mock.method(console, "log", () => {});
  const { session, destination, sent } = deployment([xlm("8.1000000")], [xlm("900000.0000000")]);
  const { loadAccount } = session.ledger.horizon;
  session.ledger.horizon.loadAccount = async (address) => ({
    ...(await loadAccount(address)),
    // What an exchange sets on the account that all its customers pay into (SEP-29).
    data_attr: address === destination ? { "config.memo_required": "MQ==" } : {},
  });
  let asked = 0;
  session.agree = async () => void asked++;
  await assert.rejects(closeDown(session, destination), /asks for a memo.*wallet of your own/);
  assert.equal(asked, 0, "it stops before it asks");
  assert.deepEqual(sent, []);
});

test("an empty line for dollars goes, and then the account", async (t) => {
  t.mock.method(console, "log", () => {});
  const { session, destination, sent, vault } = deployment(
    [dollars("0.0000000"), xlm("8.1000000")],
    [xlm("20.0000000")],
  );
  await closeDown(session, destination);
  assert.deepEqual(sent[0], {
    from: vault.owner.publicKey(),
    operations: ["changeTrust", "accountMerge"],
  });
});
