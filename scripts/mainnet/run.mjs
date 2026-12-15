#!/usr/bin/env node
// Puts Mergen on Stellar's MAIN network, one step at a time, by hand.
//
// Run it yourself, in a terminal:
//
//   pnpm mainnet              shows where things stand and does the next step
//   pnpm mainnet status       only looks; changes nothing
//   pnpm mainnet close G…     when the demo is over: unlinks, and sends all the money left to G…
//   pnpm mainnet:rehearse     exactly the same steps on the test network, with test money
//
// Every step that spends money first says what it does and what it costs, and waits for you to
// type "yes". It needs a person at a terminal: an agent, a script or CI cannot spend with it.
//
// The steps:
//   1. keys       makes the keys of this deployment, in ~/.mergen/mainnet on your machine
//   2. money      shows one address to send XLM to, and waits for it to arrive
//   3. contracts  puts the two contracts on the main network: the same bytes as on testnet
//   4. link       links one made-up number, +44 7700 900 900, to a wallet of this deployment
//   5. host       gives https://mergenpay.vercel.app its settings and deploys it
//   6. wallet     waits while you pay the number from your own Stellar wallet
//   7. proof      links a second made-up number, pays it, unlinks it, and shows that a payment
//                 signed before the unlink fails on the main network
//
// What it writes: keys only to ~/.mergen (never printed, never in the repository), and public
// facts (addresses, transactions, dates) to contracts/mainnet.json.

import { spawnSync } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { stellar } from "../lib/stellar.mjs";
import { ledgerOf, sha256 } from "./ledger.mjs";
import { NUMBER, PROOF_NUMBER, at, profileFor } from "./profile.mjs";
import { makeVault, openVault, readState, vaultFile, writeState } from "./vault.mjs";

const { Asset, Keypair, Operation, StrKey, rpc } = stellar;

const argv = process.argv.slice(2);
const rehearse = argv.includes("--rehearse");
const assumeYes = argv.includes("--yes");
const command = argv.find((a) => !a.startsWith("-")) ?? "next";
const profile = profileFor(rehearse);

const say = (...lines) => console.log(lines.join("\n"));
const tx = (hash) => `${profile.explorer}/tx/${hash}`;
const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fail(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

// ---- A person at a terminal, for the main network.
if (profile.name === "mainnet" && command !== "status") {
  if (assumeYes) fail("--yes works for the rehearsal only.");
  if (!process.stdin.isTTY || process.env.CI) {
    fail("the main network needs a person at a terminal. Open one and run `pnpm mainnet` there.");
  }
}

async function ask(question) {
  if (assumeYes) {
    say(`${question}yes (rehearsal)`);
    return "yes";
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

/** Says what is about to happen and what it costs, and stops unless the person types yes. */
async function agree(title, lines, cost) {
  say(`\n${title}`, ...lines.map((line) => `  ${line}`));
  if (cost !== undefined) say(`  Cost: ${cost}`);
  const answer = await ask(`Type yes to do this, anything else to stop: `);
  if (answer.toLowerCase() !== "yes")
    fail("nothing was done. Run the command again when you are ready.");
}

// ---- The built packages, and the code to deploy.
const built = (path) =>
  import(pathToFileURL(at(path)).href).catch(() =>
    fail(`${path} is not built yet. Run \`pnpm build\` once, then try again.`),
  );
const core = await built("packages/core/dist/index.js");
const sdk = await built("packages/sdk/dist/index.js");
const ledger = ledgerOf(profile, sdk);

const WASM = { directory: "mergen_directory.wasm", pay: "mergen_pay.wasm" };
async function contractCode() {
  const read = (file) =>
    readFile(at("contracts/target/wasm32v1-none/release", file)).catch(() =>
      fail("the contracts are not built here. Run `pnpm contracts:build` once."),
    );
  const code = { directory: await read(WASM.directory), pay: await read(WASM.pay) };
  // Only code that has been running on the test network goes to the main network.
  const testnet = JSON.parse(await readFile(at("contracts/testnet.json"), "utf8"));
  const there = new rpc.Server(testnet.rpcUrl);
  for (const name of ["directory", "pay"]) {
    const running = await there.getContractWasmByContractId(testnet[name]);
    if (sha256(running) !== sha256(code[name])) {
      fail(
        `the ${name} contract built here is not the one running on testnet. Build and test first.`,
      );
    }
  }
  return code;
}

let vault = await openVault(profile);
let state = await readState(profile);
const save = async (more) => writeState(profile, (state = { ...state, ...more }));
const record = (what, hash) =>
  save({
    transactions: [...(state.transactions ?? []), { what, hash, at: new Date().toISOString() }],
  });

const assets = [
  { code: "XLM", contractId: Asset.native().contractId(profile.passphrase), issuer: null },
  {
    code: "USDC",
    contractId: new Asset("USDC", profile.usdc.issuer).contractId(profile.passphrase),
    issuer: profile.usdc.issuer,
  },
];

// ---- 1. keys
async function stepKeys() {
  await agree(
    `Step 1 of 7: make the keys (${profile.title})`,
    [
      `Writes three new Stellar keys and the lookup secret to ${vaultFile(profile)}.`,
      "Only this user account can read that file. Nothing in it is printed or sent anywhere.",
      "Keep a copy of the file in your password manager: without it, the number can never be",
      "unlinked or moved by us again.",
    ],
    "nothing",
  );
  vault = await makeVault(profile, core.newLookupSecret);
  await save({
    network: profile.name === "mainnet" ? "mainnet" : "testnet",
    accounts: {
      bank: vault.bank.publicKey(),
      attester: vault.attester.publicKey(),
      owner: vault.owner.publicKey(),
    },
  });
  say("  Done.");
}

// ---- 2. money
/** What the remaining steps need in the bank account, in XLM. */
async function moneyNeeded() {
  const code = await contractCode();
  let total = 0;
  for (const name of ["directory", "pay"]) {
    if (state[name] || (await ledger.hasCode(sha256(code[name])))) continue;
    const source = Keypair.random().publicKey();
    total += await ledger.cost(source, Operation.uploadContractWasm({ wasm: code[name] }));
  }
  if (!state.directory || !state.pay) total += 0.8; // creating the two contracts
  if (!state.number) total += 5.5; // two accounts, and linking
  if (!state.proof) total += 3; // the second number, the payments and the unlink
  return Math.ceil(total + 2.5); // the account's own minimum, and room
}

async function stepMoney() {
  const bank = vault.bank.publicKey();
  const needed = await moneyNeeded();
  const have = (await ledger.balance(bank)) ?? 0;
  if (have >= needed) return;
  if (profile.friendbotUrl) {
    say(`\nStep 2 of 7: money. Asking the test network's faucet…`);
    const res = await fetch(`${profile.friendbotUrl}/?addr=${bank}`, {
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) fail(`the faucet answered ${res.status}.`);
    return;
  }
  say(
    `\nStep 2 of 7: money`,
    `  Send ${Math.ceil(needed - have)} XLM to this address, from your own wallet:`,
    "",
    `      ${bank}`,
    "",
    "  On the main network, in XLM, without a memo. What is not used comes back at the end",
    "  (`pnpm mainnet close G…`). Leave this open: it goes on as soon as the money is there.",
    "  (You can also stop it with Ctrl C and run `pnpm mainnet` again later.)",
  );
  const start = Date.now();
  for (;;) {
    await pause(5_000);
    const now = (await ledger.balance(bank).catch(() => null)) ?? 0;
    if (now >= needed) {
      say(`  ${now.toFixed(2)} XLM arrived.`);
      return;
    }
    if (Date.now() - start > 60 * 60_000)
      fail("no money arrived in an hour. Run `pnpm mainnet` again later.");
  }
}

// ---- 3. contracts
async function stepContracts() {
  const code = await contractCode();
  const lookupKey = core.lookupKeyFromHex(vault.lookupSecret, vault.lookupKeyVersion);
  const toUpload = [];
  for (const name of ["directory", "pay"]) {
    if (!(await ledger.hasCode(sha256(code[name])))) toUpload.push(name);
  }
  let cost = 0.8;
  for (const name of toUpload) {
    cost += await ledger.cost(
      vault.bank.publicKey(),
      Operation.uploadContractWasm({ wasm: code[name] }),
    );
  }
  await agree(
    `Step 3 of 7: the contracts, on ${profile.title}`,
    [
      `The same code that runs on testnet: directory ${sha256(code.directory).slice(0, 12)}…, pay ${sha256(code.pay).slice(0, 12)}….`,
      "Nobody can change the code at these addresses afterwards, not even us.",
      `The directory is created with our own lookup key, version ${lookupKey.keyVersion}.`,
    ],
    `up to ${cost.toFixed(1)} XLM; a part of it is returned at once`,
  );
  for (const name of toUpload) {
    say(`  Uploading the ${name} contract…`);
    const hash = await ledger.upload(vault.bank, code[name], 25);
    await record(`upload the ${name} code`, hash);
    say(`  ${tx(hash)}`);
  }
  if (!state.directory) {
    say("  Creating the directory…");
    const { id, hash } = await ledger.create(
      vault.bank,
      sha256(code.directory),
      [
        ledger.args.none(), // no admin, so the code can never be replaced
        ledger.args.bytes(core.uncompressedPublicKey(lookupKey.publicKey)),
        ledger.args.u32(lookupKey.keyVersion),
      ],
      2,
    );
    await record("create the directory", hash);
    await save({ directory: id });
    say(`  ${tx(hash)}`);
  }
  if (!state.pay) {
    say("  Creating the pay contract…");
    const { id, hash } = await ledger.create(
      vault.bank,
      sha256(code.pay),
      [
        ledger.args.address(state.directory),
        ledger.args.addresses(assets.map((a) => a.contractId)),
      ],
      2,
    );
    await record("create the pay contract", hash);
    await save({ pay: id });
    say(`  ${tx(hash)}`);
  }
  for (const name of ["directory", "pay"]) {
    const found = await ledger.codeOf(state[name]);
    if (found?.hash !== sha256(code[name]))
      fail(`the ${name} on the ledger does not run our code.`);
  }
  await save({
    rpcUrl: profile.rpcUrls[0],
    assets,
    attester: vault.attester.publicKey(),
    lookupKeyVersion: lookupKey.keyVersion,
    lookupPublicKey: core.publicKeyHex(lookupKey),
    deployedAt: new Date().toISOString(),
  });
  say(`  Done. ${profile.explorer}/contract/${state.directory}`);
}

// ---- 4. link
const directoryTarget = () => ({
  rpcUrl: profile.rpcUrls[0],
  networkPassphrase: profile.passphrase,
  contractId: state.directory,
  attester: vault.attester.publicKey(),
});

function identifierOf(number) {
  const key = core.lookupKeyFromHex(vault.lookupSecret, vault.lookupKeyVersion);
  return core.identifierForNumber(number, key.secretKey, key.keyVersion, "bls");
}

/** Links `number` to the owner for `days`: the attester signs here, then the owner sends it. */
async function link(number, days) {
  const identifier = identifierOf(number);
  const target = directoryTarget();
  const already = await sdk.readDirectory(identifier, target);
  if (already.status === "found" && already.record.owner === vault.owner.publicKey()) {
    return { identifier, record: already.record, hash: null };
  }
  if (already.status !== "none" && already.status !== "expired") {
    fail(`the number cannot be linked: the directory answers "${already.status}".`);
  }
  const issuedAt = Math.floor(Date.now() / 1000);
  const voucher = await sdk.signRegisterVoucher({
    attesterSecret: vault.attester.secret(),
    contractId: state.directory,
    identifier,
    owner: vault.owner.publicKey(),
    issuedAt,
    expiresAt: issuedAt + days * 86_400,
    validUntilLedger: (await sdk.latestLedger({ rpcUrl: profile.rpcUrls[0] })) + 60,
    networkPassphrase: profile.passphrase,
  });
  const { hash } = await sdk.linkInDirectory({
    ...target,
    payContractId: state.pay,
    assets,
    voucher,
    signer: vault.owner,
  });
  await ledger.settled(hash);
  const read = await sdk.readDirectory(identifier, target);
  if (read.status !== "found")
    fail("the link was sent, but it cannot be read back yet. Run it again.");
  return { identifier, record: read.record, hash };
}

async function stepLink() {
  const attester = vault.attester.publicKey();
  const owner = vault.owner.publicKey();
  const missing = [];
  if ((await ledger.balance(attester)) === null) {
    missing.push(Operation.createAccount({ destination: attester, startingBalance: "1.5" }));
  }
  if ((await ledger.balance(owner)) === null) {
    missing.push(Operation.createAccount({ destination: owner, startingBalance: "3.5" }));
  }
  await agree(
    `Step 4 of 7: link ${core.formatGrouped(NUMBER)}, on ${profile.title}`,
    [
      "This number is made up (a range reserved for fiction), so it is nobody's real number.",
      `It leads to a wallet of this deployment, ${short(owner)}, for ${profile.linkDays} days.`,
      "The link is signed by our own vouching key, which stays on this machine.",
    ],
    `${missing.length ? "5 XLM stay in two new accounts; " : ""}the link itself about 0.2 XLM`,
  );
  if (missing.length) {
    say("  Creating the two accounts…");
    const hash = await ledger.send(vault.bank, missing, 1);
    await record("create the attester's and the owner's accounts", hash);
    say(`  ${tx(hash)}`);
  }
  say("  Linking…");
  const done = await link(NUMBER, profile.linkDays);
  if (done.hash) {
    await record(`link ${NUMBER}`, done.hash);
    say(`  ${tx(done.hash)}`);
  }
  await save({
    number: {
      e164: NUMBER,
      identifier: done.identifier,
      owner,
      linkedAt: new Date(done.record.verifiedAt * 1000).toISOString(),
      expiresAt: new Date(done.record.expiresAt * 1000).toISOString(),
    },
  });
  say(
    `  Done: ${core.formatGrouped(NUMBER)} is linked until ${state.number.expiresAt.slice(0, 10)}.`,
  );
}

// ---- 5. host
const hostSettings = () => ({
  MERGEN_NETWORK: "mainnet",
  DIRECTORY_CONTRACT_ID: state.directory,
  ATTESTER_ADDRESS: vault.attester.publicKey(),
  LOOKUP_KEY_VERSION: String(vault.lookupKeyVersion),
  LOOKUP_SECRET: vault.lookupSecret,
  RPC_URL: profile.rpcUrls[0],
  RPC_URL_FALLBACK: profile.rpcUrls[1] ?? profile.rpcUrls[0],
});

/** What a wallet asks: the standard address lookup. Returns the status and the answer. */
async function askHost(fetchAt, number, host) {
  const url = new URL(`https://${host}/address`);
  url.searchParams.set("q", `${number}*${host}`);
  url.searchParams.set("type", "name");
  const res = await fetchAt(url);
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function checkHost(fetchAt, host) {
  const found = await askHost(fetchAt, NUMBER, host);
  if (found.status !== 200 || found.body?.account_id !== vault.owner.publicKey()) return found;
  if (found.body.memo !== undefined)
    return { status: "a memo on the main network", body: found.body };
  const stranger = await askHost(fetchAt, "+447700900100", host);
  return stranger.status === 404
    ? { status: "ok" }
    : { status: "a number we did not link is found" };
}

async function stepHost() {
  if (!profile.host) {
    // The rehearsal asks the same code the host runs, in this process, with these settings.
    say("\nStep 5 of 7: the host, in this process (rehearsal)");
    for (const [name, value] of Object.entries(hostSettings())) process.env[name] = value;
    const gateway = (await built("services/hosted/dist/vercel.mjs")).default;
    const host = "rehearsal.example";
    const fetchAt = (url) =>
      gateway.fetch(
        new Request(url, { headers: { "x-forwarded-host": host, "x-forwarded-proto": "https" } }),
      );
    const answer = await checkHost(fetchAt, host);
    if (answer.status !== "ok") fail(`the host answers ${JSON.stringify(answer)}.`);
    await save({ host: { domain: host, checkedAt: new Date().toISOString() } });
    say("  Done: it finds the linked number, adds no memo, and knows no other number.");
    return;
  }
  const project = profile.host.split(".")[0];
  await agree(
    `Step 5 of 7: ${profile.host}`,
    [
      `Gives the Vercel project "${project}" its settings, one of them secret (the lookup secret),`,
      "and deploys the committed code to it. It never gets a signing key.",
    ],
    "nothing",
  );
  const dir = await mkdtemp(join(tmpdir(), "mergen-host-"));
  const vercel = (args, input) =>
    spawnSync("vercel", [...args, "--cwd", dir], { encoding: "utf8", input, maxBuffer: 64 << 20 });
  try {
    const archive = spawnSync("git", ["archive", "HEAD"], { cwd: at("."), maxBuffer: 512 << 20 });
    if (archive.status !== 0) fail("git could not pack the committed code.");
    const unpacked = spawnSync("tar", ["-x", "-C", dir], { input: archive.stdout });
    if (unpacked.status !== 0) fail("the committed code could not be unpacked.");
    // The build on Vercel reads vercel.json, so in this copy it is the main network's.
    await copyFile(join(dir, "vercel.mainnet.json"), join(dir, "vercel.json"));
    const linked = vercel(["link", "--yes", "--project", project]);
    if (linked.status !== 0)
      fail(`vercel link: ${(linked.stderr || linked.stdout).trim().split("\n").at(-1)}`);
    for (const [name, value] of Object.entries(hostSettings())) {
      if (!value) continue;
      // The value goes in through standard input, never on the command line. Only the lookup
      // secret is secret: it cannot be read back from the host either.
      const secrecy = name === "LOOKUP_SECRET" ? "--sensitive" : "--no-sensitive";
      const added = vercel(["env", "add", name, "production", "--force", "--yes", secrecy], value);
      if (added.status !== 0) {
        fail(`setting ${name} failed: ${(added.stderr || "").trim().split("\n").at(-1)}`);
      }
      say(`  ${name} is set.`);
    }
    say("  Deploying…");
    const deployed = vercel(["deploy", "--prod", "--yes"]);
    if (deployed.status !== 0)
      fail(`vercel deploy: ${(deployed.stderr || "").trim().split("\n").at(-1)}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  const fetchAt = (url) => fetch(url, { signal: AbortSignal.timeout(10_000) });
  let answer = { status: "no answer" };
  for (let i = 0; i < 12; i++) {
    answer = await checkHost(fetchAt, profile.host).catch((err) => ({ status: String(err) }));
    if (answer.status === "ok") break;
    await pause(5_000);
  }
  if (answer.status !== "ok") fail(`https://${profile.host} answers ${JSON.stringify(answer)}.`);
  await save({ host: { domain: profile.host, checkedAt: new Date().toISOString() } });
  say(`  Done: https://${profile.host} finds the linked number and no other.`);
}

// ---- 6. wallet
async function stepWallet() {
  const owner = vault.owner.publicKey();
  const ours = new Set([vault.bank, vault.attester, vault.owner].map((k) => k.publicKey()));
  const address = `${NUMBER}*${state.host.domain}`;
  if (profile.friendbotUrl) {
    say("\nStep 6 of 7: a wallet pays the number (the rehearsal plays the wallet)");
    const wallet = Keypair.random();
    await fetch(`${profile.friendbotUrl}/?addr=${wallet.publicKey()}`, {
      signal: AbortSignal.timeout(45_000),
    });
    const pay = Operation.payment({ destination: owner, asset: Asset.native(), amount: "5" });
    await ledger.send(wallet, [pay], 1);
  } else {
    say(
      "\nStep 6 of 7: pay the number from your own wallet",
      "  Open your Stellar wallet (Varial, formerly Freighter, for example), on the MAIN network.",
      "  Send 5 XLM, and type this as the recipient:",
      "",
      `      ${address}`,
      "",
      "  The wallet looks the number up and shows the address it found. No memo is needed.",
      "  Leave this open: it goes on when the payment arrives. (Ctrl C stops it; run it again later.)",
    );
  }
  const since = Date.parse(state.number.linkedAt);
  const start = Date.now();
  for (;;) {
    const page = await ledger.horizon
      .payments()
      .forAccount(owner)
      .order("desc")
      .limit(20)
      .call()
      .catch(() => null);
    const hit = page?.records.find(
      (p) =>
        ["payment", "path_payment_strict_send", "path_payment_strict_receive"].includes(p.type) &&
        p.to === owner &&
        !ours.has(p.from) &&
        Date.parse(p.created_at) >= since,
    );
    if (hit) {
      const asset = hit.asset_type === "native" ? "XLM" : hit.asset_code;
      await save({
        walletPayment: {
          hash: hit.transaction_hash,
          from: hit.from,
          amount: hit.amount,
          asset,
          at: hit.created_at,
        },
      });
      say(`  It arrived: ${Number(hit.amount)} ${asset}. ${tx(hit.transaction_hash)}`);
      return;
    }
    if (Date.now() - start > 60 * 60_000)
      fail("no payment in an hour. Run `pnpm mainnet` again later.");
    await pause(4_000);
  }
}

// ---- 7. proof
async function stepProof() {
  await agree(
    `Step 7 of 7: the unlink proof, on ${profile.title}`,
    [
      `Links a second made-up number, ${core.formatGrouped(PROOF_NUMBER)}, and pays it 1 XLM with a note.`,
      "Signs a second payment of 1 XLM and keeps it. Unlinks the number. Then sends the kept payment:",
      "Stellar must refuse it, because the number no longer leads to anyone.",
    ],
    "about 0.5 XLM in fees; the 1 XLM goes to our own wallet",
  );
  const bank = vault.bank.publicKey();
  const owner = vault.owner.publicKey();
  const proof = { number: PROOF_NUMBER, note: "Lunch, thanks" };
  say("  Linking the second number…");
  const second = await link(PROOF_NUMBER, 1);
  proof.identifier = second.identifier;
  proof.link = second.hash;
  const payment = async () => {
    const prepared = await sdk.prepareCheckedPayment({
      rpcUrl: profile.rpcUrls[0],
      networkPassphrase: profile.passphrase,
      payContractId: state.pay,
      attester: vault.attester.publicKey(),
      identifier: second.identifier,
      from: bank,
      to: owner,
      assetId: assets[0].contractId,
      amount: "1",
      note: proof.note,
      acceptNewOwner: true, // linked a moment ago, and we know by whom
      validForSeconds: 600,
    });
    prepared.sign(vault.bank);
    return prepared;
  };
  say("  Paying it 1 XLM…");
  const first = await payment();
  proof.paymentWhileLinked = (await sdk.submitSigned(profile.rpcUrls[0], first)).hash;
  await ledger.settled(proof.paymentWhileLinked);
  say("  Signing another payment, and keeping it…");
  const held = await payment();
  say("  Unlinking…");
  proof.unlink = (
    await sdk.revokeInDirectory({
      ...directoryTarget(),
      identifier: second.identifier,
      owner,
      signer: vault.owner,
    })
  ).hash;
  await ledger.settled(proof.unlink);
  say("  Sending the payment that was signed before the unlink…");
  const outcome = await sdk.submitSigned(profile.rpcUrls[0], held).then(
    ({ hash }) => ({ result: "PAID", hash }),
    (err) => ({ result: err?.reason ?? "error", hash: err?.hash ?? null }),
  );
  // Asked of the ledger itself: it took the payment and the call in it failed, so nothing moved.
  const status = outcome.hash ? (await ledger.server.getTransaction(outcome.hash)).status : null;
  if (outcome.result !== "failed" || status !== "FAILED") {
    fail(`the kept payment must fail on the ledger, and it was: ${outcome.result}, ${status}.`);
  }
  proof.paymentAfterUnlink = outcome.hash;
  proof.at = new Date().toISOString();
  await save({ proof });
  say(
    "  Done. The kept payment is on the ledger as failed, and no money moved.",
    `  Link                  ${proof.link ? tx(proof.link) : "(linked earlier)"}`,
    `  Payment while linked  ${tx(proof.paymentWhileLinked)}`,
    `  Unlink                ${tx(proof.unlink)}`,
    `  Payment after unlink  ${tx(proof.paymentAfterUnlink)}`,
  );
}

// ---- status and close
async function status() {
  say(`Where things stand on ${profile.title}`);
  if (!state.network) return say("  Nothing yet. Start with `pnpm mainnet`.");
  const latest = (await ledger.server.getLatestLedger()).sequence;
  for (const name of ["directory", "pay"]) {
    if (!state[name]) {
      say(`  ${name.padEnd(10)} not deployed`);
      continue;
    }
    const found = await ledger.codeOf(state[name]);
    const days = found ? Math.round(((found.untilLedger - latest) * 5) / 86_400) : 0;
    say(`  ${name.padEnd(10)} ${state[name]}  stored for about ${days} more days`);
  }
  if (state.number) {
    const read = await sdk.readDirectory(state.number.identifier, {
      rpcUrl: profile.rpcUrls[0],
      networkPassphrase: profile.passphrase,
      contractId: state.directory,
      attester: state.attester,
    });
    say(
      `  number     ${core.formatGrouped(state.number.e164)}: ${read.status}, until ${state.number.expiresAt.slice(0, 10)}`,
    );
  }
  if (state.host) {
    const res = profile.host
      ? await fetch(
          `https://${state.host.domain}/address?q=${encodeURIComponent(`${NUMBER}*${state.host.domain}`)}&type=name`,
          {
            signal: AbortSignal.timeout(10_000),
          },
        ).then(
          (r) => r.status,
          () => "no answer",
        )
      : "rehearsal";
    say(`  host       ${state.host.domain}: ${res}`);
  }
  for (const [who, address] of Object.entries(state.accounts ?? {})) {
    const b = await ledger.balance(address);
    say(`  ${who.padEnd(10)} ${address}  ${b === null ? "no account yet" : `${b.toFixed(2)} XLM`}`);
  }
  for (const { what, hash } of state.transactions ?? []) say(`  ${what}: ${tx(hash)}`);
  if (state.walletPayment) say(`  paid by a wallet: ${tx(state.walletPayment.hash)}`);
  if (state.proof) say(`  refused after the unlink: ${tx(state.proof.paymentAfterUnlink)}`);
}

async function close(to) {
  if (!StrKey.isValidEd25519PublicKey(to ?? ""))
    fail("say where the money goes: `pnpm mainnet close G…`.");
  if ((await ledger.balance(to)) === null) fail("that account does not exist on this network.");
  await agree(
    `Close this deployment on ${profile.title}`,
    [
      `Unlinks ${core.formatGrouped(NUMBER)} and sends everything left in our three accounts to`,
      `${to}.`,
      "The contracts stay on the network; nobody can delete them. The keys stay in the file.",
    ],
    "a few thousandths of an XLM",
  );
  const target = directoryTarget();
  const identifier = state.number?.identifier;
  if (identifier && (await sdk.readDirectory(identifier, target)).status === "found") {
    await sdk.revokeInDirectory({
      ...target,
      identifier,
      owner: vault.owner.publicKey(),
      signer: vault.owner,
    });
    say("  Unlinked.");
  }
  for (const key of [vault.owner, vault.attester, vault.bank]) {
    const address = key.publicKey();
    const account = await ledger.horizon.loadAccount(address).catch(() => null);
    if (!account) continue;
    const operations = [];
    for (const b of account.balances) {
      if (b.asset_type === "native") continue;
      if (Number(b.balance) > 0)
        fail(`${short(address)} still holds ${b.balance} ${b.asset_code}: move it first.`);
      operations.push(
        Operation.changeTrust({ asset: new Asset(b.asset_code, b.asset_issuer), limit: "0" }),
      );
    }
    const hash = await ledger.send(
      key,
      [...operations, Operation.accountMerge({ destination: to })],
      1,
    );
    say(`  ${short(address)} is closed and its money is on its way: ${tx(hash)}`);
  }
}

// ---- The order of things.
await ledger.checkNetwork().catch((err) => fail(err.message));
if (command === "status") {
  await status();
} else if (command === "close") {
  if (!vault) fail("there are no keys here to close with.");
  await close(argv.find((a) => a.startsWith("G")));
} else if (command === "next") {
  say(`Mergen on ${profile.title}`);
  if (!vault) await stepKeys();
  if (!state.directory || !state.pay || !state.deployedAt) {
    await stepMoney();
    await stepContracts();
  }
  if (!state.number) await stepLink();
  if (!state.host) await stepHost();
  if (!state.walletPayment) await stepWallet();
  if (!state.proof) await stepProof();
  say("\nEverything is done. `pnpm mainnet status` shows it all.");
} else {
  fail(`there is no step called "${command}". See the top of scripts/mainnet/run.mjs.`);
}
