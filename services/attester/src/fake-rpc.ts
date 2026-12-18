import { Address, Networks, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { expect, vi } from "vitest";

/**
 * For tests only: a Stellar RPC that answers from memory, and contract answers in the form the
 * directory gives them. Nothing here reaches a network.
 */

export const LEDGER = 5000;
export const NOT_FOUND = { error: "HostError: Error(Contract, #100)" };
export const EXPIRED = { error: "HostError: Error(Contract, #101)" };

export type RpcCall = { url: string; method: string; body: string };

/** One simulated contract call, taken out of the transaction it arrived in. */
export type Invocation = { contractId: string; method: string; args: unknown[] };

/** What one address does: answer simulated calls, hand out a file, or fail. */
export type FakeRpc = {
  /** The answers to simulated calls, in order (the last one repeats), or made for each call. */
  simulate?: unknown[] | ((call: Invocation) => unknown);
  /** Answers to other methods, by name. */
  methods?: Record<string, unknown>;
  /** What a plain request gets, for an address that is not an RPC. */
  json?: unknown;
  /** "down" answers with an error page; "silent" never answers until the caller gives up. */
  fails?: "down" | "silent";
};

function invocationOf(body: string): Invocation {
  const { params } = JSON.parse(body) as { params: { transaction: string } };
  // The passphrase is not part of what was sent, and does not matter for reading the call.
  const tx = TransactionBuilder.fromXdr(params.transaction, Networks.TESTNET);
  const [operation] = tx.operations;
  if (operation?.type !== "invokeHostFunction") throw new Error("not a contract call");
  if (operation.func.type !== "hostFunctionTypeInvokeContract") throw new Error("not a call");
  const { contractAddress, functionName, args } = operation.func.invokeContract;
  return {
    contractId: Address.fromScAddress(contractAddress).toString(),
    method: functionName.toString(),
    args: args.map((arg) => scValToNative(arg)),
  };
}

/** A value as the RPC returns it from a simulated call. */
export const returns = (value: xdr.ScVal) => ({ results: [{ xdr: value.toXdr("base64") }] });

/** Answers for each RPC address. A request to any other address fails the test. */
export function fakeRpcs(rpcs: Record<string, FakeRpc>) {
  const calls: RpcCall[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    // Stellar's own client writes the address with a slash at the end, ours without.
    const url = String(input).replace(/\/$/, "");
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
    if (rpc!.json !== undefined) return Response.json(rpc!.json);
    return Response.json({ jsonrpc: "2.0", id: 1, result: answer(rpc!, method, body, asked(url)) });
  });
  const asked = (url: string) =>
    calls.filter((c) => c.url === url && c.method === "simulateTransaction").length;
  return {
    calls,
    simulated: () => calls.filter((c) => c.method === "simulateTransaction").length,
  };
}

function answer({ simulate = [], methods }: FakeRpc, method: string, body: string, nth: number) {
  if (methods && method in methods) return methods[method];
  if (method === "getLatestLedger") return { sequence: LEDGER };
  if (typeof simulate === "function") return simulate(invocationOf(body));
  return simulate[Math.min(nth, simulate.length) - 1];
}

function symbolEntry(key: string, val: xdr.ScVal): xdr.ScMapEntry {
  return new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
}

const u64 = (n: number) => xdr.ScVal.scvU64(BigInt(n));

/** The mark of every record here, and since when its person has held the number. */
export const MARK = 2_864_434_397;
export const MARK_SINCE = 1_798_000_000;

/** A `Record` as the contract stores it (struct fields are a map sorted by name). */
export function recordVal(
  owner: string,
  expiresAt: number,
  keyVersion = 0,
  customer: bigint | null = null,
): xdr.ScVal {
  return xdr.ScVal.scvMap([
    symbolEntry("discoverable", xdr.ScVal.scvBool(true)),
    symbolEntry("expires_at", u64(expiresAt)),
    symbolEntry("key_version", xdr.ScVal.scvU32(keyVersion)),
    symbolEntry("mark", xdr.ScVal.scvU32(MARK)),
    symbolEntry("mark_since", u64(MARK_SINCE)),
    symbolEntry("muxed_id", customer === null ? xdr.ScVal.scvVoid() : xdr.ScVal.scvU64(customer)),
    symbolEntry("owner", new Address(owner).toScVal()),
    symbolEntry("owner_since", u64(1_799_000_000)),
    symbolEntry("verified_at", u64(1_799_500_000)),
  ]);
}

/** A found record, as `resolve` returns it. */
export function found(
  attester: string,
  owner: string,
  {
    expiresAt = 1_800_000_000,
    keyVersion = 0,
    customer = null,
  }: { expiresAt?: number; keyVersion?: number; customer?: bigint | null } = {},
) {
  const value = xdr.ScVal.scvMap([
    symbolEntry("attester", new Address(attester).toScVal()),
    symbolEntry("record", recordVal(owner, expiresAt, keyVersion, customer)),
  ]);
  return returns(value);
}
