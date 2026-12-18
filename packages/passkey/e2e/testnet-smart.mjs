#!/usr/bin/env node
// The same proof for a smart wallet, on Stellar's TEST network: a passkey that gives no secret
// makes a contract account, which gets test money, is closed, is found again by the passkey
// alone, and then approves a payment that somebody else sends and pays the fee for.
//
// Run: pnpm --filter @mergenpay/passkey e2e:testnet
// It uses throwaway accounts and test money only, and prints public addresses and hashes.

import { chromium } from "@playwright/test";
import {
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { addPasskeyDevice, visit } from "./device.mjs";
import { serve } from "./serve.mjs";

const RPC = new rpc.Server("https://soroban-testnet.stellar.org");
const EXPLORER = "https://stellar.expert/explorer/testnet";
const networkPassphrase = Networks.TESTNET;
const xlm = new Contract(Asset.native().contractId(networkPassphrase));
const say = (text) => console.log(text);

const helper = Keypair.random();

async function drafted(operation) {
  const source = await RPC.getAccount(helper.publicKey());
  return new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase })
    .addOperation(operation)
    .setTimeout(90)
    .build();
}

/** Sends one call from the helper's account and waits for the ledger. */
async function send(operation) {
  const prepared = await RPC.prepareTransaction(await drafted(operation));
  prepared.sign(helper);
  const { hash } = await RPC.sendTransaction(prepared);
  const done = await RPC.pollTransaction(hash, { attempts: 60, sleepStrategy: () => 500 });
  if (done.status !== "SUCCESS") throw new Error(`the call ended as ${done.status}: ${hash}`);
  return { hash, fee: Number(prepared.fee) / 1e7 };
}

const transfer = (from, to, amount) =>
  xlm.call(
    "transfer",
    new Address(from).toScVal(),
    new Address(to).toScVal(),
    nativeToScVal(amount, { type: "i128" }),
  );

async function balance(address) {
  const draft = await drafted(xlm.call("balance", new Address(address).toScVal()));
  const answer = await RPC.simulateTransaction(draft);
  return Number(scValToNative(answer.result.retval)) / 1e7;
}

/** A function of the test page. Its answers are { ok, value } or { ok: false, reason }. */
async function ask(page, name, ...args) {
  const answer = await page.evaluate(([fn, given]) => window.app[fn](...given), [name, args]);
  if (answer?.ok === false) throw new Error(`${name}: ${answer.reason}`);
  return answer?.value;
}

const friendbot = new URL("https://friendbot.stellar.org");
friendbot.searchParams.set("addr", helper.publicKey());
const funded = await fetch(friendbot, { signal: AbortSignal.timeout(45_000) });
if (!funded.ok) throw new Error(`Friendbot answered ${funded.status}: no test money.`);

const site = await serve();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await addPasskeyDevice(page, { givesSecret: false });
  let creation = null;
  await page.exposeFunction("send", async (operationXdr) => {
    creation = await send(xdr.Operation.fromXdr(operationXdr, "base64"));
  });
  await visit(page, site.url);

  const started = performance.now();
  const { address } = await ask(page, "createEither");
  const took = ((performance.now() - started) / 1000).toFixed(1);
  if (!address.startsWith("C") || !creation) throw new Error("that is not a smart wallet");
  say(`Made a smart wallet with a passkey in ${took} s: ${address}`);
  say(`  created for ${creation.fee} XLM: ${EXPLORER}/tx/${creation.hash}`);
  await page.evaluate(() => window.app.rememberSmart("+447700900215"));
  await send(transfer(helper.publicKey(), address, 50_000_000n));

  await page.goto("about:blank");
  await visit(page, site.url);
  const back = await ask(page, "reopenSmart");
  if (back.address !== address) throw new Error("the passkey opened another wallet");
  if ((await ask(page, "recallSmart")) !== "+447700900215") throw new Error("the note is lost");
  say("Closed the page, came back, and the passkey alone found the same wallet and its note.");

  // A payment out of the wallet, in a transaction that the helper sends and pays for.
  const friend = Keypair.random().publicKey();
  const other = new URL(friendbot);
  other.searchParams.set("addr", friend);
  await fetch(other, { signal: AbortSignal.timeout(45_000) });
  const draft = await drafted(transfer(address, friend, 10_000_000n));
  const asked = await RPC.simulateTransaction(draft);
  if (rpc.Api.isSimulationError(asked)) throw new Error(asked.error);
  const until = asked.latestLedger + 60;
  const auth = [];
  for (const entry of asked.result.auth) {
    const signed = await ask(page, "approve", entry.toXdr("base64"), until);
    auth.push(xdr.SorobanAuthorizationEntry.fromXdr(signed, "base64"));
  }
  const [{ func }] = draft.operations;
  const paid = await send(Operation.invokeHostFunction({ func, auth }));
  if ((await balance(address)) !== 4) throw new Error("the payment cannot be read back");
  say(`Approved a payment of 1 XLM: ${EXPLORER}/tx/${paid.hash}`);
  say("Stellar accepted the passkey's signature.");
} finally {
  await browser.close();
  site.stop();
}
