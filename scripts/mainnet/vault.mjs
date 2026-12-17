// What a launch keeps on the disk, in two files:
//
// - The private keys, on the maintainer's machine, outside the repository (see profile.mjs).
//   Nothing here is ever printed. The file also holds the lookup secret: whoever has it can
//   tell which number belongs to which record.
// - The public facts: addresses, transactions and dates.
//
// A file that is there but cannot be read stops everything. Taking it for a missing one would
// replace keys that own money, or pay for the contracts a second time.

import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stellar } from "../lib/stellar.mjs";

const { Keypair } = stellar;

/** The keys of a deployment, by what each one is for. */
const KEYS = {
  bank: "pays for everything: the contracts, the accounts, the proof; the maintainer funds it",
  attester: "vouches for numbers; only ever used on this machine, no server has it",
  owner: "the wallet the number is linked to",
  secondWallet: "the wallet that the proof moves a number to",
};

export const vaultFile = (profile) => join(profile.privateDir, "keys.json");

/** The contents of a JSON file, or null when there is no such file. */
async function readJson(path) {
  let text;
  try {
    text = await readFile(path, "utf8");
  } catch (cause) {
    if (cause?.code === "ENOENT") return null;
    throw new Error(`${path} cannot be read (${cause?.code ?? "error"}).`, { cause });
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${path} is not valid JSON. Bring back a copy of it before you go on.`);
  }
}

/** Writes a file in one piece: a machine that stops half way leaves the old one as it was. */
async function writeJson(path, contents, options) {
  const part = `${path}.new`;
  await writeFile(part, JSON.stringify(contents, null, 2) + "\n", options);
  await rename(part, path);
}

/** The keys of this profile, ready to sign, or null when none were made yet. */
export async function openVault(profile) {
  const saved = await readJson(vaultFile(profile));
  if (!saved) return null;
  const keys = {};
  for (const name of Object.keys(KEYS)) {
    try {
      keys[name] = Keypair.fromSecret(saved[name]);
    } catch {
      throw new Error(`the key "${name}" in ${vaultFile(profile)} is missing or damaged.`);
    }
  }
  const { lookupSecret, lookupKeyVersion } = saved;
  return { ...keys, lookupSecret, lookupKeyVersion };
}

/** The public addresses of the accounts in a vault. */
export const addressesOf = (vault) =>
  Object.fromEntries(Object.keys(KEYS).map((name) => [name, vault[name].publicKey()]));

/** Makes new keys and writes them where only this user can read them. Never overwrites. */
export async function makeVault(profile, newLookupSecret) {
  if (await openVault(profile)) throw new Error("the keys exist already.");
  await mkdir(profile.privateDir, { recursive: true, mode: 0o700 });
  await chmod(profile.privateDir, 0o700);
  const keys = Object.keys(KEYS).map((name) => [name, Keypair.random().secret()]);
  const contents = {
    what: "Private keys of a Mergen deployment. Keep a copy in a password manager. Never share.",
    keys: KEYS,
    network: profile.name,
    createdAt: new Date().toISOString(),
    ...Object.fromEntries(keys),
    lookupSecret: newLookupSecret(),
    lookupKeyVersion: 1,
  };
  await writeJson(vaultFile(profile), contents, { mode: 0o600, flag: "wx" });
  return openVault(profile);
}

/** The public facts of this deployment, or null before there are any. */
export const readState = (profile) => readJson(profile.stateFile);

/** First what every file in contracts/deployments says, in their order, and then what is ours. */
const ORDER = [
  ...["network", "rpcUrl", "directory", "pay", "mandate", "onePerNumber", "oracle", "assets"],
  ...["attester", "lookupKeyVersion", "lookupPublicKey", "deployedAt", "sample"],
  ...["accounts", "host", "walletPayment", "proof", "transactions"],
];

export async function writeState(profile, state) {
  const named = ORDER.filter((name) => state[name] !== undefined);
  const ordered = Object.fromEntries(named.map((name) => [name, state[name]]));
  await writeJson(profile.stateFile, { ...ordered, ...state });
}
