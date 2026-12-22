// Run once: an MPC wallet at Fystack's sandbox, its address on Stellar's test network, and free
// test XLM in it from Friendbot. What it finds goes to .env.wallet, and the next run uses the
// same wallet.
//
//   node setup.mjs
//
// Exit codes: 0 done, 1 something failed, 2 not configured.

import { TESTNET, explorerUrl, fundAccount, isAccountId } from "@mergenpay/sdk";
import { notConfigured, readConfig, saveWallet } from "./config.mjs";
import { FystackError, fystackClient } from "./fystack.mjs";

const here = new URL(".", import.meta.url);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const DASHBOARD = "https://enterprise-sandbox.fystack.io/";

console.log("Setting up a Fystack custody wallet that pays on Stellar's test network.");
const { values, missing } = await readConfig(here);
if (missing.length) {
  console.log(notConfigured(missing));
  process.exit(2);
}
const fystack = fystackClient({
  apiKey: values.FYSTACK_API_KEY,
  apiSecret: values.FYSTACK_API_SECRET,
});

class Stop extends Error {}

/** XLM on Stellar's test network, as Fystack's sandbox names them. */
async function findXlm() {
  const networks = await fystack.networks();
  const stellar = networks.find((n) => n.internal_code === "STELLAR_TESTNET" && n.is_testnet);
  if (!stellar) throw new Stop("Fystack's sandbox lists no Stellar test network.");
  const assets = await fystack.assets({ network_id: stellar.id, is_native: true });
  const xlm = assets.find((a) => a.symbol === "XLM" && a.network_id === stellar.id);
  if (!xlm) throw new Stop("Fystack's sandbox lists no XLM on the Stellar test network.");
  return xlm;
}

/** The wallet from .env or .env.wallet, or a new MPC wallet. Waits until its keys exist. */
async function findWallet() {
  let walletId = values.FYSTACK_WALLET_ID;
  const madeNow = !walletId;
  if (madeNow) {
    const made = await fystack.createWallet("Mergen payouts (test network)");
    walletId = made?.wallet_id;
    if (!walletId) throw new Stop("Fystack's answer names no wallet. Look in the dashboard.");
    // Written down at once, so that a run stopped half way does not make a second wallet.
    await saveWallet(here, { FYSTACK_WALLET_ID: walletId });
    console.log(`Wallet: a new MPC wallet, ${walletId}.`);
  } else {
    console.log(`Wallet: ${walletId}, made before.`);
  }
  // The key of an MPC wallet is made by several parties: 7 to 15 seconds, says Fystack.
  for (let attempt = 0; attempt < 40; attempt++) {
    let status;
    try {
      ({ status } = await fystack.walletCreationStatus(walletId));
    } catch (err) {
      if (madeNow) throw err;
      return walletId; // A wallet made in the dashboard may have no creation to ask about.
    }
    if (status === "success") return walletId;
    if (status === "error") throw new Stop("Fystack could not make the wallet's keys.");
    await sleep(3000);
  }
  throw new Stop(`The wallet's keys are still being made. Run this again in a minute.`);
}

/** The wallet's Stellar address. The documentation names no address type for Stellar, so the
 *  asset's own is tried first, then none (Fystack picks it from the asset), then adding the
 *  asset to the wallet, which also answers with the address. */
async function findAddress(walletId, xlm) {
  if (values.FYSTACK_STELLAR_ADDRESS) return values.FYSTACK_STELLAR_ADDRESS;
  const answers = [];
  const ways = [
    () => fystack.depositAddress(walletId, { asset_id: xlm.id, address_type: xlm.address_type }),
    () => fystack.depositAddress(walletId, { asset_id: xlm.id }),
    async () => ({ address: (await fystack.addAsset(walletId, xlm.id))?.deposit_address }),
  ];
  for (const ask of ways) {
    try {
      const address = (await ask())?.address ?? "";
      if (isAccountId(address)) return address;
      answers.push(`an address that is not a Stellar account: "${address}"`);
    } catch (err) {
      if (!(err instanceof FystackError)) throw err;
      answers.push(err.message);
    }
  }
  throw new Stop(
    [
      "Fystack gave no Stellar address for this wallet. It answered:",
      ...answers.map((answer) => `  ${answer}`),
      `Open the wallet in the dashboard (${DASHBOARD}), add Stellar Lumens (XLM) on`,
      "Stellar Testnet, copy its deposit address, put FYSTACK_STELLAR_ADDRESS=G... in .env",
      "and run this again.",
    ].join("\n"),
  );
}

/** XLM that Stellar's test network shows for an address, or null if it has no account yet. */
async function xlmOnStellar(address) {
  const res = await fetch(`${TESTNET.horizonUrl}/accounts/${address}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Stop(`Stellar's test network answered ${res.status}.`);
  const account = await res.json();
  return account.balances.find((b) => b.asset_type === "native")?.balance ?? "0";
}

try {
  const xlm = await findXlm();
  const walletId = await findWallet();
  const address = await findAddress(walletId, xlm);
  console.log(`Stellar address: ${address}`);
  console.log(`  ${explorerUrl(TESTNET.explorerUrl, "account", address)}`);
  await saveWallet(here, {
    FYSTACK_WALLET_ID: walletId,
    FYSTACK_STELLAR_ADDRESS: address,
    FYSTACK_XLM_ASSET_ID: xlm.id,
  });

  // Free test XLM. Friendbot creates the account with 10,000 test XLM; testnet only.
  const before = await xlmOnStellar(address);
  if (before === null) {
    if (!(await fundAccount({ ...TESTNET, address }))) {
      throw new Stop("Friendbot gave no test XLM. Try again in a minute.");
    }
    console.log(`Test XLM: Friendbot gave ${await xlmOnStellar(address)} XLM.`);
  } else {
    console.log(`Test XLM: the account has ${before} XLM already.`);
  }

  // Fystack keeps its own count of the wallet's money, and pays only from that count.
  let counted = "0";
  for (let attempt = 0; attempt < 20 && !(Number(counted) > 0); attempt++) {
    if (attempt) await sleep(5000);
    counted = String((await fystack.balance(walletId, xlm.id)) ?? "0");
  }
  if (Number(counted) > 0) {
    console.log(`Fystack counts ${counted} XLM in the wallet.`);
  } else {
    console.log("Fystack counts no XLM in the wallet yet. A deposit can take a minute:");
    console.log(`look at the wallet in the dashboard (${DASHBOARD}) before you pay.`);
  }
  console.log("\nSaved in .env.wallet. Next: npm start -- --dry-run, then npm start.");
} catch (err) {
  if (err instanceof Stop || err instanceof FystackError) {
    console.log(err.message);
    if (err.status === 401 || err.status === 403) {
      console.log(
        "Check FYSTACK_API_KEY and FYSTACK_API_SECRET in .env, and the key's permissions.",
      );
    }
  } else {
    console.log(`Something went wrong: ${err.message}`);
  }
  process.exitCode = 1;
}
