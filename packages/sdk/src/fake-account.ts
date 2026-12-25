import type { rpc } from "@stellar/stellar-sdk";

/** For tests: what Stellar's server says about an account whose last transaction had this number. */
export const accountAt = (sequence: number | string) =>
  ({
    latestLedger: 1000,
    entries: [{ val: { type: "account", value: { seqNum: BigInt(sequence) } } }],
  }) as unknown as rpc.Api.GetLedgerEntriesResponse;

/** For tests: what it says when there is no such account. */
export const NO_ACCOUNT: rpc.Api.GetLedgerEntriesResponse = { latestLedger: 1000, entries: [] };
