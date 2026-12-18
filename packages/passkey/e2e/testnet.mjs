#!/usr/bin/env node
// Proves on Stellar's TEST network that a passkey wallet is an ordinary account: it is made in
// a real browser with a virtual passkey device, gets test money, is closed, opened again, and
// then signs both things a wallet has to sign: a transaction of its own, and an approval
// inside somebody else's transaction.
//
// Run: pnpm --filter @mergenpay/passkey e2e:testnet
// It uses throwaway accounts and test money only, and prints public addresses and hashes.

import { chromium } from "@playwright/test";
import {
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
} from "@stellar/stellar-sdk";
import { addPasskeyDevice, visit } from "./device.mjs";
import { serve } from "./serve.mjs";

const HORIZON = new Horizon.Server("https://horizon-testnet.stellar.org");
const RPC = new rpc.Server("https://soroban-testnet.stellar.org");
const EXPLORER = "https://stellar.expert/explorer/testnet";
const NETWORK = Networks.TESTNET;

const say = (text) => console.log(text);

async function fund(address) {
  const url = new URL("https://friendbot.stellar.org");
  url.searchParams.set("addr", address);
  const res = await fetch(url, { signal: AbortSignal.timeout(45_000) });
  if (!res.ok) throw new Error(`Friendbot answered ${res.status}: no test money.`);
}

async function balance(address) {
  const account = await HORIZON.loadAccount(address);
  return Number(account.balances.find((b) => b.asset_type === "native").balance);
}

/** A function of the test page. Its answers are { ok, value } or { ok: false, reason }. */
async function ask(page, name, ...args) {
  const answer = await page.evaluate(([fn, given]) => window.app[fn](...given), [name, args]);
  if (answer?.ok === false) throw new Error(`${name}: ${answer.reason}`);
  return answer?.value;
}

const site = await serve();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await addPasskeyDevice(page);
  await visit(page, site.url);

  const { address } = await ask(page, "create");
  say(`Made a wallet with a passkey: ${address}`);
  const helper = Keypair.random();
  await Promise.all([fund(address), fund(helper.publicKey())]);

  await page.goto("about:blank");
  await visit(page, site.url);
  const back = await ask(page, "reopen");
  if (back.address !== address) throw new Error("the passkey opened another wallet");
  say("Closed the page, came back, and the passkey opened the same wallet.");

  // 1. A transaction of its own: a new account with 2 XLM from this wallet.
  const friend = Keypair.random().publicKey();
  const tx = new TransactionBuilder(await HORIZON.loadAccount(address), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK,
  })
    .addOperation(Operation.createAccount({ destination: friend, startingBalance: "2" }))
    .setTimeout(90)
    .build();
  const signed = await ask(page, "signTransaction", tx.toXdr());
  const sent = await HORIZON.submitTransaction(TransactionBuilder.fromXdr(signed, NETWORK));
  if ((await balance(friend)) !== 2) throw new Error("the payment cannot be read back");
  say(`Signed a payment of 2 XLM:    ${EXPLORER}/tx/${sent.hash}`);

  // 2. An approval inside a transaction that somebody else sends and pays for: the XLM
  //    contract moves 1 XLM out of this wallet, which only this wallet can allow.
  const xlm = new Contract(Asset.native().contractId(NETWORK));
  const call = xlm.call(
    "transfer",
    new Address(address).toScVal(),
    new Address(friend).toScVal(),
    nativeToScVal(10_000_000n, { type: "i128" }),
  );
  const draft = new TransactionBuilder(await RPC.getAccount(helper.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK,
  })
    .addOperation(call)
    .setTimeout(90)
    .build();
  const asked = await RPC.simulateTransaction(draft);
  if (rpc.Api.isSimulationError(asked)) throw new Error(asked.error);
  const until = (await RPC.getLatestLedger()).sequence + 60;
  const auth = [];
  for (const entry of asked.result.auth) {
    const approve = async (preimage) => ({
      signature: Buffer.from(await ask(page, "signAuthEntry", preimage.toXdr("base64")), "base64"),
      publicKey: address,
    });
    auth.push(await authorizeEntry(entry, approve, until, NETWORK));
  }
  const [operation] = draft.operations;
  const withApproval = new TransactionBuilder(await RPC.getAccount(helper.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK,
  })
    .addOperation(Operation.invokeHostFunction({ func: operation.func, auth }))
    .setTimeout(90)
    .build();
  const prepared = await RPC.prepareTransaction(withApproval);
  prepared.sign(helper);
  const { hash } = await RPC.sendTransaction(prepared);
  const done = await RPC.pollTransaction(hash, { attempts: 30 });
  if (done.status !== "SUCCESS") throw new Error(`the approved call ended as ${done.status}`);
  if ((await balance(friend)) !== 3) throw new Error("the approved payment cannot be read back");
  say(`Approved a call of another's: ${EXPLORER}/tx/${hash}`);
  say("Both signatures were accepted by Stellar.");
} finally {
  await browser.close();
  site.stop();
}
