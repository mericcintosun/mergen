// Shared by the scripts that prepare a machine for Stellar TESTNET: local settings files,
// test money, and the sample payee's record. Nothing here can reach another network.

import { readFile, writeFile } from "node:fs/promises";

export const RPC_URL = "https://soroban-testnet.stellar.org";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";
export const HORIZON_URL = "https://horizon-testnet.stellar.org";
export const EXPLORER = "https://stellar.expert/explorer/testnet";
/**
 * The dollar asset payments can use on testnet: USDC from its own issuer, Circle. Anyone can
 * get some at https://faucet.circle.com.
 */
export const USDC = {
  code: "USDC",
  issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
};
/** How long the sample payee's record lasts. The contract allows at most 180 days. */
export const SAMPLE_DAYS = 90;
/** How long a voucher signed by a script can be used, in ledgers (about 5 minutes). */
const VOUCHER_LEDGERS = 60;

/** The non-empty lines of a KEY=value file, or none when the file does not exist. */
export async function readVars(path) {
  try {
    return (await readFile(path, "utf8")).split("\n").filter((line) => line.trim() !== "");
  } catch {
    return [];
  }
}

/** One value from a KEY=value file, or undefined. */
export async function readVar(path, key) {
  const line = (await readVars(path)).find((l) => l.startsWith(`${key}=`));
  return line?.slice(key.length + 1).trim() || undefined;
}

/** Sets the given keys in a KEY=value file and keeps every other line. */
export async function writeVars(path, values) {
  const keys = Object.keys(values);
  const kept = (await readVars(path)).filter((line) => !keys.some((k) => line.startsWith(`${k}=`)));
  await writeFile(
    path,
    [...kept, ...keys.map((k) => `${k}=${values[k]}`)].join("\n") + "\n",
    "utf8",
  );
}

/** The account's XLM balance on testnet, or null when the account does not exist. */
export async function balanceOf(address) {
  try {
    const res = await fetch(`${HORIZON_URL}/accounts/${address}`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const native = (await res.json()).balances?.find((b) => b.asset_type === "native");
    return native ? Number(native.balance) : null;
  } catch {
    return null;
  }
}

/**
 * Asks Friendbot for test money. Throws when the account ends up without any.
 * Friendbot turns away an account that still holds its starting balance (a key that an
 * earlier run funded), so a refusal counts as funded when the account has test money.
 */
export async function fund(address) {
  const url = new URL(FRIENDBOT_URL);
  url.searchParams.set("addr", address);
  const res = await fetch(url, { signal: AbortSignal.timeout(45_000) }).catch(() => null);
  if (res?.ok) return;
  if (((await balanceOf(address)) ?? 0) >= 100) return;
  throw new Error(
    `Friendbot answered ${res ? res.status : "nothing"} (test money did not arrive).`,
  );
}

/** The sample demo number's identifier, as the directory stores it. */
export function sampleIdentifier(core) {
  return core.identifierForNumber(
    core.SAMPLE_NUMBER,
    core.TEST_KEY.secretKey,
    core.TEST_KEY.keyVersion,
    "bls-test-key",
  );
}

/**
 * Registers the sample payee the way the app registers a number: the attester signs a
 * voucher and the owner sends the call, which also opens the owner's line for dollars. Reads
 * the record back before it returns. `attester` and `owner` are keys in memory; both accounts
 * must hold test money. `pay` is the pay contract and the assets it moves.
 */
export async function registerSample({ sdk, core, contractId, pay, attester, owner }) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const identifier = sampleIdentifier(core);
  const target = { rpcUrl: RPC_URL, contractId, attester: attester.publicKey() };
  const voucher = await sdk.signRegisterVoucher({
    contractId,
    identifier,
    owner: owner.publicKey(),
    expiresAt: issuedAt + SAMPLE_DAYS * 86_400,
    issuedAt,
    attesterSecret: attester.secret(),
    validUntilLedger: (await sdk.latestLedger({ rpcUrl: RPC_URL })) + VOUCHER_LEDGERS,
  });
  const { hash } = await sdk.linkInDirectory({ ...target, ...pay, voucher, signer: owner });
  const read = await sdk.readDirectory(identifier, target);
  if (read.status !== "found" || read.record.owner !== owner.publicKey()) {
    throw new Error("the sample record was sent but cannot be read back.");
  }
  return { hash, at: new Date(issuedAt * 1000).toISOString() };
}
