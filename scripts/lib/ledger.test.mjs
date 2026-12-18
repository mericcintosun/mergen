// Run: pnpm test:scripts
//
// `submit` with a network that is played: no request leaves this machine.

import assert from "node:assert/strict";
import { test } from "node:test";
import { LedgerError, ledgerOf } from "./ledger.mjs";
import { stellar } from "./stellar.mjs";

const { Account, Asset, Keypair, Networks, Operation, TransactionBuilder } = stellar;

const NOWHERE = {
  name: "a played network",
  passphrase: Networks.TESTNET,
  rpcUrls: ["https://rpc.invalid"],
  horizonUrl: "https://horizon.invalid",
};

/** A signed payment that can be taken until `end`, in unix seconds. */
function payment(end) {
  const from = Keypair.random();
  const tx = new TransactionBuilder(new Account(from.publicKey(), "1"), {
    fee: "100",
    networkPassphrase: NOWHERE.passphrase,
    timebounds: { minTime: 0, maxTime: end },
  })
    .addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: "5",
      }),
    )
    .build();
  tx.sign(from);
  return tx;
}

/** A ledger whose server gives these answers to sendTransaction, one after the other. */
function played(sendAnswers, seen) {
  const ledger = ledgerOf(NOWHERE);
  const asked = { send: 0, get: 0 };
  ledger.server.sendTransaction = async () => {
    const answer = sendAnswers[asked.send++] ?? { status: "TRY_AGAIN_LATER" };
    if (answer === "lost") throw new Error("socket hang up");
    return answer;
  };
  ledger.server.getTransaction = async () => {
    asked.get++;
    return seen();
  };
  ledger.server.getLatestLedger = async () => ({ sequence: 100 });
  return { ledger, asked };
}

const soon = () => Math.floor(Date.now() / 1000) + 180;
const badSeq = { status: "ERROR", errorResult: { result: { type: "txBadSeq" } } };

test("an answer that was lost and then a refusal: the ledger is asked, and it went through", async () => {
  // The first request arrived and its answer did not. Sent again, the same transaction is
  // refused, because the first one used its sequence number up.
  const { ledger, asked } = played(["lost", badSeq], () => ({ status: "SUCCESS", ledger: 100 }));
  const tx = payment(soon());
  const { hash } = await ledger.submit(tx);
  assert.equal(hash, Buffer.from(tx.hash()).toString("hex"));
  assert.equal(asked.send, 2);
});

test("a refusal with no lost answer before it stops at once, with the reason", async () => {
  const { ledger, asked } = played([badSeq], () => ({ status: "NOT_FOUND" }));
  await assert.rejects(ledger.submit(payment(soon())), (err) => {
    assert.ok(err instanceof LedgerError);
    assert.match(err.message, /did not take the transaction \(txBadSeq\)/);
    assert.equal(err.hash, null);
    return true;
  });
  assert.equal(asked.get, 0);
});

test("lost, refused and not on the ledger after its time: nothing was taken, and it says why", async () => {
  const end = Math.floor(Date.now() / 1000) - 5;
  const { ledger } = played(["lost", badSeq], () => ({
    status: "NOT_FOUND",
    latestLedgerCloseTime: end + 3,
  }));
  await assert.rejects(ledger.submit(payment(end)), (err) => {
    assert.match(err.message, /no ledger took the transaction [0-9a-f]{64}\./);
    assert.match(err.message, /txBadSeq/);
    assert.equal(err.hash, null);
    return true;
  });
});

test("a server that cannot be asked until the end is not taken for a no", async () => {
  const end = Math.floor(Date.now() / 1000) - 60;
  const { ledger } = played([{ status: "PENDING" }], () => {
    throw new Error("offline");
  });
  await assert.rejects(ledger.submit(payment(end)), (err) => {
    assert.match(err.message, /could not be asked/);
    assert.doesNotMatch(err.message, /no ledger took/);
    assert.equal(err.hash, null);
    return true;
  });
});
