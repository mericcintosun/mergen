import { hexToBytes } from "@mergenpay/core";
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import type { Chain } from "./chain";
import { readContract, Refused } from "./contract-read";

/**
 * Numbers that lead to one customer inside a shared account, such as an exchange's.
 *
 * The SDK reports such a record as "nobody", because a payment to the account alone would
 * reach it and nobody in it. A wallet that uses the standard address lookup can be told the
 * customer's number as a memo, so for that question alone the record is read once more here.
 */
export type SharedRecord = { owner: string; attester: string; muxedId: string };

const TIMEOUT_MS = 2_000;

/** The record when it is one of these, else null. Throws NoAnswer when Stellar stays silent. */
export async function readShared(
  chain: Chain,
  identifier: string,
  attester: string,
): Promise<SharedRecord | null> {
  const { contractId, networkPassphrase, rpcUrl, fallbackRpcUrl } = chain;
  const rpcUrls = fallbackRpcUrl ? [rpcUrl, fallbackRpcUrl] : [rpcUrl];
  let resolved: unknown;
  try {
    resolved = await readContract(
      { contractId, networkPassphrase, rpcUrls },
      "resolve",
      [
        xdr.ScVal.scvBytes(hexToBytes(identifier)),
        xdr.ScVal.scvVec([new Address(attester).toScVal()]),
        xdr.ScVal.scvU64(0n), // of any age, as long as it is live
      ],
      TIMEOUT_MS,
    );
  } catch (err) {
    if (err instanceof Refused) return null;
    throw err;
  }
  const { record } = (resolved ?? {}) as { record?: Record<string, unknown> };
  const { owner, muxed_id: customer, discoverable } = record ?? {};
  // An owner who asked not to be found is not found this way either.
  if (discoverable !== true || typeof customer !== "bigint") return null;
  if (typeof owner !== "string" || !StrKey.isValidEd25519PublicKey(owner)) return null;
  return { owner, attester, muxedId: customer.toString() };
}
