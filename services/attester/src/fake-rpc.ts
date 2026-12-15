import { Address, xdr } from "@stellar/stellar-sdk";
import { expect, vi } from "vitest";

/**
 * For tests only: a Stellar RPC that answers from memory, and contract answers in the form the
 * directory gives them. Nothing here reaches a network.
 */

export const LEDGER = 5000;
export const NOT_FOUND = { error: "HostError: Error(Contract, #100)" };
export const EXPIRED = { error: "HostError: Error(Contract, #101)" };

export type RpcCall = { url: string; method: string; body: string };

/** What one RPC address does: answer simulated calls in order, or fail. */
export type FakeRpc = {
  /** The answers to simulated calls, in order. The last one repeats. */
  simulate?: unknown[];
  /** "down" answers with an error page; "silent" never answers until the caller gives up. */
  fails?: "down" | "silent";
};

/** Answers for each RPC address. A request to any other address fails the test. */
export function fakeRpcs(rpcs: Record<string, FakeRpc>) {
  const calls: RpcCall[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = String(init?.body ?? "{}");
    const { method = "" } = JSON.parse(body) as { method?: string };
    // Listed before it is judged: the SDK turns whatever is thrown here into "unavailable", so
    // a test that expects no request has to find it in the list.
    calls.push({ url, method, body });
    const rpc = rpcs[url];
    expect(rpc, `a request to ${url}`).toBeDefined();
    if (rpc!.fails === "down") return new Response("down", { status: 502 });
    if (rpc!.fails === "silent") {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("gave up")));
      });
    }
    const simulate = rpc!.simulate ?? [];
    const asked = calls.filter((c) => c.url === url && c.method === "simulateTransaction").length;
    const result =
      method === "getLatestLedger"
        ? { sequence: LEDGER }
        : simulate[Math.min(asked, simulate.length) - 1];
    return Response.json({ jsonrpc: "2.0", id: 1, result });
  });
  return {
    calls,
    simulated: () => calls.filter((c) => c.method === "simulateTransaction").length,
  };
}

function symbolEntry(key: string, val: xdr.ScVal): xdr.ScMapEntry {
  return new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
}

const u64 = (n: number) => xdr.ScVal.scvU64(BigInt(n));

/** A `Record` as the contract stores it (struct fields are a map sorted by name). */
export function recordVal(owner: string, expiresAt: number, keyVersion = 0): xdr.ScVal {
  return xdr.ScVal.scvMap([
    symbolEntry("discoverable", xdr.ScVal.scvBool(true)),
    symbolEntry("expires_at", u64(expiresAt)),
    symbolEntry("key_version", xdr.ScVal.scvU32(keyVersion)),
    symbolEntry("muxed_id", xdr.ScVal.scvVoid()),
    symbolEntry("owner", new Address(owner).toScVal()),
    symbolEntry("owner_since", u64(1_799_000_000)),
    symbolEntry("verified_at", u64(1_799_500_000)),
  ]);
}

/** A found record, as `resolve` returns it. */
export function found(
  attester: string,
  owner: string,
  { expiresAt = 1_800_000_000, keyVersion = 0 } = {},
) {
  const value = xdr.ScVal.scvMap([
    symbolEntry("attester", new Address(attester).toScVal()),
    symbolEntry("record", recordVal(owner, expiresAt, keyVersion)),
  ]);
  return { results: [{ xdr: value.toXdr("base64") }] };
}
