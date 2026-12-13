#!/usr/bin/env node
// Keeps the two Mergen contracts stored on Stellar TESTNET.
//
// Stellar stores a contract for a limited time. When the time runs out the contract is
// archived, and the next caller has to pay to restore it before it answers again. Both
// contracts have a `keepalive` function that anyone may call: it extends the stored lifetime
// of the contract and its code to the longest the network allows (about 180 days on testnet).
//
// This script calls it on both contracts from a throwaway account that Friendbot funds. It
// needs no key of the project, so anyone can run it. Once a month is plenty.
//
// Run: pnpm chain:keepalive
// Testnet only: no flag changes the network.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { EXPLORER, RPC_URL, fund } from "./lib/settings.mjs";
import { stellar } from "./lib/stellar.mjs";

const { BASE_FEE, Contract, Keypair, Networks, Operation, TransactionBuilder, rpc, xdr } = stellar;
const LEDGER_SECONDS = 5;

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (...parts) => join(root, ...parts);

function fail(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

let deployment;
try {
  deployment = JSON.parse(await readFile(at("contracts/testnet.json"), "utf8"));
} catch {
  fail("contracts/testnet.json is missing, so there is no deployment to keep.");
}
const sdk = await import(pathToFileURL(at("packages/sdk/dist/index.js")).href).catch(() =>
  fail("the SDK is not built yet (run `pnpm install` and `pnpm build`)."),
);

const rpcUrl = deployment.rpcUrl ?? RPC_URL;
const server = new rpc.Server(rpcUrl);
const CONTRACTS = [
  { name: "directory", id: deployment.directory },
  { name: "pay", id: deployment.pay },
];

/** The last ledger in which the contract and its code are stored (the earlier of the two). */
async function storedUntil(contractId) {
  const instanceKey = new Contract(contractId).getFootprint();
  const instance = (await server.getLedgerEntries(instanceKey)).entries[0];
  if (!instance) return null;
  const { wasmHash } = instance.val.contractData.val.instance.executable;
  const codeKey = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: wasmHash }));
  const code = (await server.getLedgerEntries(codeKey)).entries[0];
  if (!code) return null;
  return Math.min(instance.liveUntilLedgerSeq, code.liveUntilLedgerSeq);
}

/** A ledger number as a date, from the pace of the network (one ledger in about 5 seconds). */
function dateOf(ledger, latest) {
  const at = new Date(Date.now() + (ledger - latest) * LEDGER_SECONDS * 1000);
  return `${at.toISOString().slice(0, 10)} (ledger ${ledger})`;
}

const payer = Keypair.random();
console.log("Getting test money for a throwaway account…");
await fund(payer.publicKey()).catch((err) => fail(err.message));

let failed = 0;
for (const contract of CONTRACTS) {
  console.log(`\n${contract.name}  ${contract.id}`);
  try {
    const latest = (await server.getLatestLedger()).sequence;
    const before = await storedUntil(contract.id);
    if (before === null) {
      throw new Error("it is not stored on testnet any more (archived, or the network was reset)");
    }
    const account = await server.getAccount(payer.publicKey());
    const call = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.invokeContractFunction({
          contract: contract.id,
          function: "keepalive",
          args: [],
        }),
      )
      .setTimeout(120)
      .build();
    const prepared = await server.prepareTransaction(call);
    prepared.sign(payer);
    const { hash } = await sdk.submitSigned(rpcUrl, prepared);
    const after = await storedUntil(contract.id);
    console.log(`  stored until  ${dateOf(before, latest)}  ->  ${dateOf(after, latest)}`);
    console.log(`  ${EXPLORER}/tx/${hash}`);
  } catch (err) {
    failed += 1;
    console.log(`  not extended: ${err?.reason ?? err?.message ?? "error"}`);
  }
}

if (failed > 0) fail("one of the contracts could not be extended.");
console.log("\nBoth contracts are stored for the longest testnet allows.");
