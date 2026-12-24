// The Mergen contracts as the scripts use them: their code, their addresses per deployment, and
// the calls to make and link records. The app and the SDK have clients of their own
// (packages/sdk); this is the maintainer's side: deploying, checking, keeping alive.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { args, call } from "./ledger.mjs";
import { stellar } from "./stellar.mjs";

export const root = fileURLToPath(new URL("../..", import.meta.url));
export const at = (...parts) => join(root, ...parts);

/** Each contract by the name a deployment file uses, and the file its build writes. */
export const CONTRACTS = {
  directory: "mergen_directory.wasm",
  pay: "mergen_pay.wasm",
  mandate: "mergen_mandate.wasm",
  onePerNumber: "one_per_number.wasm",
  telegram: "mergen_telegram_attester.wasm",
  // The same code once more, with a key that everybody knows. Only the demo has it.
  practice: "mergen_telegram_attester.wasm",
};
/** Where a contract is, by that name. The two that check a login stand next to its app. */
export const contractOf = (deployment, name) => {
  const there = deployment?.[name];
  return there?.contractId ?? there ?? null;
};
const BUILT = "contracts/target/wasm32v1-none/release";
export const builtFile = (name) => at(BUILT, CONTRACTS[name]);

export const deploymentFile = (name) => at("contracts/deployments", `${name}.json`);

/**
 * A deployment by name, or null when there is none:
 * - "sandbox": on the test network, for development and CI. Its lookup key is the published
 *   test key, so it hides nothing and holds made-up numbers only.
 * - "demo": on the test network, what the public site uses. Its lookup key is our own secret.
 * - "mainnet": on the main network, written by scripts/mainnet.
 */
export async function readDeployment(name) {
  try {
    return JSON.parse(await readFile(deploymentFile(name), "utf8"));
  } catch {
    return null;
  }
}

export const writeDeployment = (name, contents) =>
  writeFile(deploymentFile(name), JSON.stringify(contents, null, 2) + "\n", "utf8");

/** Loads a package of this repository. In a fresh clone none is built yet, so that comes first. */
export async function builtPackage(name) {
  const entry = at("packages", name, "dist/index.js");
  if (!existsSync(entry)) {
    console.log("Building the packages, once…");
    spawnSync("pnpm", ["build:packages"], {
      cwd: root,
      stdio: "ignore",
      shell: process.platform === "win32",
    });
  }
  return import(pathToFileURL(entry).href).catch(() => {
    throw new Error(`packages/${name} is not built. Run \`pnpm build:packages\` and see why.`);
  });
}

/**
 * Builds every contract from this checkout. Returns null, or what went wrong. "missing" means
 * that Rust or the Stellar CLI is not installed here.
 */
export function buildContracts() {
  const has = (command) => spawnSync(command, ["--version"], { stdio: "ignore" }).status === 0;
  if (!has("stellar") || !has("cargo")) return "missing";
  const done = spawnSync("stellar", ["contract", "build", "--locked"], {
    cwd: at("contracts"),
    encoding: "utf8",
  });
  if (done.status === 0) return null;
  return (done.stderr || done.stdout || "the build failed")
    .trim()
    .split("\n")
    .slice(-12)
    .join("\n");
}

/** The code a contract's last build wrote, or null when it was not built here. */
export const builtCode = (name) => readFile(builtFile(name)).catch(() => null);

// ---- What the constructors take.

/**
 * What a deployment pays in, the way its file lists it: XLM, which the price feed prices, and
 * dollars from `usdc` ({ code, issuer }), where one unit is one dollar.
 */
export function assetsOn(passphrase, usdc) {
  const { Asset } = stellar;
  const { code, issuer } = usdc;
  return [
    { code: "XLM", contractId: Asset.native().contractId(passphrase), issuer: null, symbol: "XLM" },
    { code, contractId: new Asset(code, issuer).contractId(passphrase), issuer, symbol: null },
  ];
}

/** The directory. No admin, so that its code can never be replaced, not even by us. */
export const directoryArgs = ({ lookupKey, keyVersion }) => [
  args.none(),
  args.bytes(lookupKey),
  args.u32(keyVersion),
];

/** `assets`: `{ contractId, symbol }`, with a symbol for those the price feed prices. */
export const payArgs = ({ directory, assets, oracle }) => [
  args.address(directory),
  args.list(
    assets.map(({ contractId, symbol }) =>
      args.struct({
        address: args.address(contractId),
        symbol: symbol ? args.symbol(symbol) : args.none(),
      }),
    ),
  ),
  oracle ? args.address(oracle) : args.none(),
];

export const mandateArgs = ({ directory, assets }) => [
  args.address(directory),
  args.addresses(assets.map(({ contractId }) => contractId)),
];

export const onePerNumberArgs = ({ directory, attester, token, amount }) => [
  args.address(directory),
  args.address(attester),
  args.address(token),
  args.i128(amount),
];

/** `key`: the 256 bytes of Telegram's public RSA key. `app`: the bot that people log in to. */
export const telegramArgs = ({ directory, app, key }) => [
  args.address(directory),
  args.u64(app),
  args.bytes(key),
];

// ---- Records.

/** Assets that need a line before an account can hold them. XLM needs none. */
const linesOf = ({ assets }) =>
  args.addresses(assets.filter(({ issuer }) => issuer !== null).map((a) => a.contractId));

/** A record as the directory keeps it, or null. Times are unix seconds. */
export async function readRecord(ledger, { directory }, identifier, attester) {
  const found = await ledger.read(directory, "get", [args.hex(identifier), args.address(attester)]);
  if (!found) return null;
  return {
    owner: found.owner,
    ownerSince: Number(found.owner_since),
    expiresAt: Number(found.expires_at),
    mark: found.mark,
    markSince: Number(found.mark_since),
  };
}

/**
 * Links a number to `owner` for `days` and opens its line for dollars, the way the app does it:
 * the attester approves the link, and the owner sends it. Both are keys in memory.
 */
export function linkNumber(ledger, deployment, { attester, owner, identifier, days, cap = 1 }) {
  const now = Math.floor(Date.now() / 1000);
  const link = call(deployment.pay, "link", [
    args.address(attester.publicKey()),
    args.hex(identifier),
    args.address(owner.publicKey()),
    args.none(),
    args.bool(true),
    args.u64(now + days * 86_400),
    args.u64(now),
    linesOf(deployment),
  ]);
  return ledger.send(owner, [link], cap, { signers: [attester] });
}

/** Moves a number to another wallet of the same person. The old one approves, the new one sends. */
export function moveNumber(ledger, deployment, { attester, from, to, identifier, cap = 1 }) {
  const move = call(deployment.pay, "move_link", [
    args.address(attester),
    args.hex(identifier),
    args.address(to.publicKey()),
    args.none(),
    linesOf(deployment),
  ]);
  return ledger.send(to, [move], cap, { signers: [from] });
}

/** Unlinks a number. Its owner sends it, and nobody else has to approve. */
export function unlinkNumber(ledger, deployment, { attester, owner, identifier, cap = 1 }) {
  const revoke = call(deployment.directory, "revoke", [
    args.address(owner.publicKey()),
    args.address(attester),
    args.hex(identifier),
  ]);
  return ledger.send(owner, [revoke], cap);
}

// ---- Payments.

/** The two reasons a payment that was right when it was signed can be refused later. */
export const REFUSED = { notLinked: 100, anotherWallet: 122 };

/**
 * A payment in XLM to a number, as an operation. Stellar checks inside it that the number still
 * leads to `to`, and with `worth` also that the amount is worth what the payer was told. Money
 * is counted in its seventh decimal, dollars as well.
 */
export function paymentTo(deployment, { from, to, attester, identifier, amount, note, worth }) {
  const { contractId } = deployment.assets.find(({ code }) => code === "XLM");
  return call(deployment.pay, "pay", [
    args.address(from),
    args.hex(identifier),
    args.addresses([attester]),
    args.u64(0), // any record that has not ended, however old
    args.address(contractId),
    args.i128(amount),
    args.address(to),
    args.bool(true), // the payer knows that the wallet has had the number for a moment only
    note ? args.text(note) : args.none(),
    worth
      ? args.struct({ dollars: args.i128(worth.dollars), max_off_bps: args.u32(worth.maxOffBps) })
      : args.none(),
  ]);
}

/** What an asset costs in dollars, by a price feed (SEP-0040). Throws when it has no price. */
export async function readPrice(ledger, feed, symbol) {
  const asset = args.list([args.symbol("Other"), args.symbol(symbol)]);
  const last = await ledger.read(feed, "lastprice", [asset]);
  if (!last) throw new Error(`the price feed has no price for ${symbol} right now.`);
  const decimals = await ledger.read(feed, "decimals");
  return {
    at: Number(last.timestamp),
    /** The dollars that `amount` is worth, both counted in their seventh decimal. */
    dollars: (amount) => (BigInt(amount) * last.price) / 10n ** BigInt(decimals),
  };
}
