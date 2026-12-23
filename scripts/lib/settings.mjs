// Shared by the scripts that work on Stellar TESTNET: where it is, local settings files and test
// money. Nothing here can reach another network.

import { chmod, readFile, writeFile } from "node:fs/promises";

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
/** Where test prices come from: Reflector's feed for crypto assets on testnet. */
export const PRICES = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
/**
 * Telegram, for the contract that vouches for real numbers: the bot of the public site, and the
 * key that signs what Telegram says about a person who logs in with it.
 */
export const TELEGRAM = {
  app: "9181814317",
  keysUrl: "https://oauth.telegram.org/.well-known/jwks.json",
  keyId: "oidc-1",
};
/** The test network, as scripts/lib/ledger.mjs wants it. */
export const TESTNET = {
  name: "testnet",
  passphrase: "Test SDF Network ; September 2015",
  rpcUrls: [RPC_URL],
  horizonUrl: HORIZON_URL,
};
/** How long the sample payee's record lasts. The contract allows at most 180 days. */
export const SAMPLE_DAYS = 90;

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

/**
 * Sets the given keys in a KEY=value file and keeps every other line. Null removes a key. A key
 * that is there keeps its place: the types that wrangler generates follow the order. A file that
 * says all of it already is left alone: a running dev server restarts when one changes.
 */
export async function writeVars(path, values) {
  const before = await readVars(path);
  const left = new Map(Object.entries(values));
  const after = before.flatMap((line) => {
    const key = line.slice(0, line.indexOf("="));
    if (!left.has(key)) return [line];
    const value = left.get(key);
    left.delete(key);
    return value === null ? [] : [`${key}=${value}`];
  });
  for (const [key, value] of left) if (value !== null) after.push(`${key}=${value}`);
  if (after.join("\n") === before.join("\n")) return;
  // One of these files holds the attester's key: only this user reads them, and that goes for
  // a file that was there before as well.
  await writeFile(path, after.join("\n") + "\n", { encoding: "utf8", mode: 0o600 });
  await chmod(path, 0o600);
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
