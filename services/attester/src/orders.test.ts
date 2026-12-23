import { env } from "cloudflare:test";
import { bytesToHex } from "@mergenpay/core";
import * as sdk from "@mergenpay/sdk";
import { Keypair, SorobanDataBuilder, StrKey, xdr, type Transaction } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "./app";
import { fakeRpcs, LEDGER, type FakeRpc, type Invocation } from "./fake-rpc";
import { runnerOf } from "./orders";
import type { Settings } from "./settings";

// Triggering a standing order. The network is faked up to the point where the signed
// transaction is handed over: following it there is the SDK's job, with tests of its own.

vi.mock("@mergenpay/sdk", async (original) => ({
  ...(await original<typeof sdk>()),
  submitSigned: vi.fn(),
}));
const submitted = vi.mocked(sdk.submitSigned);

const RPC_URL = "https://rpc.test";
const FRIENDBOT = "https://friendbot.test/";
const MANDATE = StrKey.encodeContract(new Uint8Array(32).fill(6));
const attester = Keypair.random();
const runner = await runnerOf(attester.secret());
const HASH = "ab".repeat(32);

const settings: Settings = {
  ...env,
  DIRECTORY_CONTRACT_ID: StrKey.encodeContract(new Uint8Array(32).fill(5)),
  ATTESTER_SECRET: attester.secret(),
  MANDATE_CONTRACT_ID: MANDATE,
  RPC_URL,
  FRIENDBOT_URL: FRIENDBOT,
};

/** The fee account as the network stores it. */
const ACCOUNT = {
  entries: [
    {
      lastModifiedLedgerSeq: LEDGER,
      key: xdr.LedgerKey.account(
        new xdr.LedgerKeyAccount({ accountId: runner.xdrPublicKey() }),
      ).toXdr("base64"),
      xdr: xdr.LedgerEntryData.account(
        new xdr.AccountEntry({
          accountId: runner.xdrPublicKey(),
          balance: 10_000_0000000n,
          seqNum: 7n,
          numSubEntries: 0,
          inflationDest: null,
          flags: 0,
          homeDomain: "",
          thresholds: new Uint8Array([1, 0, 0, 0]),
          signers: [],
          ext: xdr.AccountEntryExt.v0(),
        }),
      ).toXdr("base64"),
    },
  ],
  latestLedger: LEDGER,
};

const allowed = (fee = "90000") => ({
  latestLedger: LEDGER,
  minResourceFee: fee,
  transactionData: new SorobanDataBuilder().setResourceFee(fee).build().toXdr("base64"),
  results: [{ auth: [], xdr: xdr.ScVal.scvVoid().toXdr("base64") }],
});

function network(simulate: FakeRpc["simulate"], account: unknown = ACCOUNT, more = {}) {
  return fakeRpcs({ [RPC_URL]: { simulate, methods: { getLedgerEntries: account } }, ...more });
}

let callers = 0;
function run(id: unknown, with_: Settings = settings): Promise<Response> {
  callers += 1;
  const request = new Request("http://attester.test/v1/orders/run", {
    method: "POST",
    headers: { "cf-connecting-ip": `198.51.100.${callers}` },
    body: JSON.stringify({ id }),
  });
  return Promise.resolve(app.fetch(request, with_));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  submitted.mockReset();
});

/** AbortSignal.timeout runs on the runtime's own clock; this one runs on the test's. */
function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

describe("a standing order that is due", () => {
  it("is run by an account that does nothing else, and the attester signs nothing", async () => {
    const calls: Invocation[] = [];
    network((call) => {
      calls.push(call);
      return allowed();
    });
    submitted.mockResolvedValue({ hash: HASH });
    const res = await run(41);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ran: true, hash: HASH });
    // Asked first as a read, whether the contract would run it, and then made ready to send. The
    // order's number is all that is said: who vouches for the payee stands in the order itself,
    // so an order to a real number is run like any other.
    const asked = { contractId: MANDATE, method: "run", args: [41n] };
    const nobody = StrKey.encodeEd25519PublicKey(new Uint8Array(32));
    expect(calls).toEqual([
      { ...asked, source: nobody },
      { ...asked, source: runner.publicKey() },
    ]);

    const [url, tx] = submitted.mock.calls[0] as [string, Transaction];
    expect(url).toBe(RPC_URL);
    expect(tx.source).toBe(runner.publicKey());
    expect(runner.publicKey()).not.toBe(attester.publicKey());
    expect(tx.signatures).toHaveLength(1);
    expect(runner.verify(tx.hash(), tx.signatures[0]!.signature)).toBe(true);
    // It ends soon, so that the answer is known before the host stops waiting.
    expect(Number(tx.timeBounds!.maxTime) - Date.now() / 1000).toBeLessThanOrEqual(18);
  });

  it("takes an order number that JSON numbers cannot hold", async () => {
    const calls: Invocation[] = [];
    network((call) => {
      calls.push(call);
      return allowed();
    });
    submitted.mockResolvedValue({ hash: HASH });
    expect((await run("18446744073709551615")).status).toBe(200);
    expect(calls[0]!.args).toEqual([2n ** 64n - 1n]);
  });

  it("gets test money for the fee account the first time", async () => {
    let funded = false;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(FRIENDBOT)) {
        expect(new URL(url).searchParams.get("addr")).toBe(runner.publicKey());
        funded = true;
        return Response.json({ hash: HASH });
      }
      const { method } = JSON.parse(String(init!.body)) as { method: string };
      const entries = funded ? ACCOUNT : { entries: [], latestLedger: LEDGER };
      const result = method === "getLedgerEntries" ? entries : allowed();
      return Response.json({ jsonrpc: "2.0", id: 1, result });
    });
    submitted.mockResolvedValue({ hash: HASH });
    expect((await run(42)).status).toBe(200);
    expect(funded).toBe(true);
  });
});

describe("an order that is not run", () => {
  it("passes on the contract's own reason, and sends nothing", async () => {
    network([{ error: "HostError: Error(Contract, #143)" }]);
    const res = await run(50);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "refused", code: 143 });
    expect(submitted).not.toHaveBeenCalled();
  });

  it("is refused when somebody else has just run it", async () => {
    network([allowed()]);
    submitted.mockRejectedValue(Object.assign(new Error(), { reason: "failed", hash: HASH }));
    const res = await run(51);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "refused", code: null });
  });

  it("names the transaction when nobody can say how it ended", async () => {
    network([allowed()]);
    submitted.mockRejectedValue(Object.assign(new Error(), { reason: "timeout", hash: HASH }));
    const res = await run(52);
    expect(res.status).toBe(504);
    expect(await res.json()).toEqual({ error: "timeout", hash: HASH });
  });

  it("is never signed for a fee far above what it costs", async () => {
    network([allowed("50000000")]);
    expect((await run(53)).status).toBe(503);
    expect(submitted).not.toHaveBeenCalled();
  });

  it("does not count against what everybody may send when the contract says no", async () => {
    // Seventy requests in a minute, each from another address, for orders that are not there.
    network([{ error: "HostError: Error(Contract, #146)" }]);
    for (let id = 1000; id < 1070; id++) expect((await run(id)).status, String(id)).toBe(409);
    expect(submitted).not.toHaveBeenCalled();
    // Somebody's order that is due is still run.
    network([allowed()]);
    submitted.mockResolvedValue({ hash: HASH });
    expect((await run(1070)).status).toBe(200);
  });

  it("is asked for three times a minute at most", async () => {
    network([{ error: "HostError: Error(Contract, #143)" }]);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await run(54)).status);
    expect(statuses).toEqual([409, 409, 409, 429]);
  });

  it("has to have a number", async () => {
    const seen = network([allowed()]);
    for (const id of [undefined, -1, 1.5, "", "1e3", "18446744073709551616", "x"]) {
      expect((await run(id)).status, String(id)).toBe(400);
    }
    expect(seen.calls).toHaveLength(0);
  });

  it("does not ask for test money when Stellar cannot be reached", async () => {
    const seen = fakeRpcs({ [RPC_URL]: { fails: "down" } });
    expect((await run(56)).status).toBe(503);
    expect(seen.calls.every((call) => call.url === RPC_URL)).toBe(true);
  });

  it("is nobody's business here without the contract, the key or the test network", async () => {
    const seen = network([allowed()]);
    const address = { ATTESTER_ADDRESS: attester.publicKey() };
    for (const change of [
      { MANDATE_CONTRACT_ID: "" },
      { ATTESTER_SECRET: "", ...address },
      { FRIENDBOT_URL: "" },
      { MERGEN_NETWORK: "mainnet", ...address },
    ]) {
      expect((await run(55, { ...settings, ...change })).status).toBe(404);
    }
    expect(seen.calls).toHaveLength(0);
  });

  it("names the transaction before the host stops waiting, while it is still followed", async () => {
    vi.useFakeTimers();
    network([allowed()]);
    // The network took it, and for half a minute nobody can say how it ended.
    submitted.mockReturnValueOnce(
      new Promise((_, reject) => {
        setTimeout(() => reject(Object.assign(new Error(), { reason: "timeout" })), 33_000);
      }),
    );
    submitted.mockResolvedValue({ hash: HASH });
    let answer: Response | null = null;
    void run(59).then((res) => (answer = res));
    // A function has 30 seconds (vercel.json): an answer that comes later reaches nobody.
    await vi.advanceTimersByTimeAsync(28_000);
    expect(answer).not.toBeNull();
    expect(answer!.status).toBe(504);
    const [, signed] = submitted.mock.calls[0] as unknown as [string, Transaction];
    const hash = bytesToHex(signed.hash());
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await answer!.json()).toEqual({ error: "timeout", hash });

    // The fee account still sends one transaction after the other: the next order has its turn
    // when the first one is over.
    let next: number | null = null;
    void run(60).then((res) => (next = res.status));
    await vi.advanceTimersByTimeAsync(4_000);
    expect(next).toBeNull();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(next).toBe(200);
  });

  // Last in this file: the orders wait for each other, so one that never ended would keep
  // every later one waiting.
  it("gives up on a server that stays silent, and the next order is not kept waiting", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("AbortSignal", { ...AbortSignal, timeout: timeoutSignal });
    fakeRpcs({ [RPC_URL]: { fails: "silent" } });
    let answered: number | null = null;
    void run(57).then((res) => (answered = res.status));
    await vi.advanceTimersByTimeAsync(9_000);
    expect(answered).toBe(503);

    vi.useRealTimers();
    vi.unstubAllGlobals();
    network([allowed()]);
    submitted.mockResolvedValue({ hash: HASH });
    expect((await run(58)).status).toBe(200);
  });
});
