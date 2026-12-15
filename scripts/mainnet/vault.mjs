// The private keys of a deployment, in one file on the maintainer's machine, outside the
// repository (see profile.mjs). Nothing here is ever printed. The file also holds the lookup
// secret: whoever has it can tell which number belongs to which record.

import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stellar } from "../lib/stellar.mjs";

const { Keypair } = stellar;

export const vaultFile = (profile) => join(profile.privateDir, "keys.json");

/** The keys of this profile, or null when none were made yet. */
export async function openVault(profile) {
  let raw;
  try {
    raw = JSON.parse(await readFile(vaultFile(profile), "utf8"));
  } catch {
    return null;
  }
  const { bank, attester, owner, lookupSecret, lookupKeyVersion } = raw;
  return {
    /** Pays for everything: deploys, accounts, the proof. Funded by the maintainer. */
    bank: Keypair.fromSecret(bank),
    /** Vouches for numbers. Only ever used on this machine; no server has it. */
    attester: Keypair.fromSecret(attester),
    /** The wallet the number is linked to. */
    owner: Keypair.fromSecret(owner),
    lookupSecret,
    lookupKeyVersion,
  };
}

/** Makes new keys and writes them where only this user can read them. Never overwrites. */
export async function makeVault(profile, newLookupSecret) {
  if (await openVault(profile)) throw new Error("the keys exist already");
  await mkdir(profile.privateDir, { recursive: true, mode: 0o700 });
  await chmod(profile.privateDir, 0o700);
  const file = vaultFile(profile);
  const contents = {
    what: "Private keys of a Mergen deployment. Keep a copy in a password manager. Never share.",
    network: profile.name,
    createdAt: new Date().toISOString(),
    bank: Keypair.random().secret(),
    attester: Keypair.random().secret(),
    owner: Keypair.random().secret(),
    lookupSecret: newLookupSecret(),
    lookupKeyVersion: 1,
  };
  const part = `${file}.new`;
  await writeFile(part, JSON.stringify(contents, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  await rename(part, file);
  return openVault(profile);
}

/** The public facts of this deployment: addresses, transactions and dates. */
export async function readState(profile) {
  try {
    return JSON.parse(await readFile(profile.stateFile, "utf8"));
  } catch {
    return {};
  }
}

export async function writeState(profile, state) {
  if (profile.name === "rehearsal")
    await mkdir(profile.privateDir, { recursive: true, mode: 0o700 });
  await writeFile(profile.stateFile, JSON.stringify(state, null, 2) + "\n", "utf8");
}
