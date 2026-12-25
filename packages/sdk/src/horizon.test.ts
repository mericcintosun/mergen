import { Horizon, Keypair, Networks } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareTestDollars, readBalances } from "./balances";
import { buildPayment, checkPayerFunds, readPaymentMemo, recentIncomingPayments } from "./payments";
import { LATE_MS, RPC_TIMEOUT_MS } from "./rpc";
import { createGuestKeys } from "./testnet";

// Horizon answers about accounts and their past. Its machines can be slow or silent too, and
// Stellar's own client would wait for good. Time is replaced here.
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const limit = new AbortController();
    setTimeout(() => limit.abort(new DOMException("late", "TimeoutError")), ms);
    return limit.signal;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const account = Keypair.random().publicKey();
const DOLLARS = { code: "USDC", issuer: Keypair.random().publicKey(), contractId: "C" };
const HASH = "ab".repeat(32);
/** An account that nobody has made. */
const NOBODY = Keypair.random().publicKey();

/** What Horizon knows, by the first part of the path. */
const KNOWN: Record<string, (rest: string) => unknown> = {
  accounts: (id) => ({
    id,
    account_id: id,
    sequence: "100",
    subentry_count: 0,
    num_sponsoring: 0,
    num_sponsored: 0,
    data: {},
    _links: { data: { href: "https://horizon.example/data/{key}", templated: true } },
    balances: [{ asset_type: "native", balance: "50.0000000" }],
  }),
  payments: () => ({ _links: {}, _embedded: { records: [] } }),
  paths: () => ({
    _links: {},
    _embedded: { records: [{ destination_amount: "30.0000000", path: [] }] },
  }),
  transactions: () => ({ hash: HASH, ledger: 7, successful: true, memo_type: "none" }),
};

/** Horizon, where the first questions of each kind get no answer, or those that a test names. */
function network(silent: number | ((kind: string, nth: number) => boolean)) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", (address: string | URL, init?: RequestInit) => {
    const { hostname, pathname } = new URL(address);
    // The faucet is another machine, and it answers.
    if (hostname === "friendbot.example") return Promise.resolve(Response.json({}));
    const [first = "", ...rest] = pathname.slice(1).split("/");
    const kind = pathname.endsWith("/payments") ? "payments" : first;
    asked.push(kind);
    const nth = asked.filter((other) => other === kind).length;
    const isSilent = typeof silent === "number" ? nth <= silent : silent(kind, nth);
    if (isSilent && init?.method?.toUpperCase() !== "POST") {
      return new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error));
      });
    }
    const last = rest.at(-1) ?? "";
    if (last === NOBODY) return Promise.resolve(Response.json({ status: 404 }, { status: 404 }));
    return Promise.resolve(Response.json(KNOWN[kind]!(last)));
  });
  return new Horizon.Server("https://horizon.example");
}

/** How long something took, and what came of it. */
async function timed<T>(work: Promise<T>) {
  const began = Date.now();
  const outcome = work.then(
    (value) => ({ value, at: Date.now() - began }),
    () => ({ value: "no answer", at: Date.now() - began }),
  );
  await vi.advanceTimersByTimeAsync(60_000);
  return outcome;
}

type Question = (horizon: Horizon.Server) => Promise<unknown>;
const QUESTIONS: [string, Question, unknown][] = [
  [
    "what an account holds",
    (horizon) => readBalances({ horizon, account, assets: [DOLLARS] }),
    { XLM: "50.0000000", USDC: "0" },
  ],
  [
    "whether a payer has enough",
    (horizon) => checkPayerFunds({ horizon, account, amount: "1" }),
    "ok",
  ],
  [
    "the account that a payment comes from",
    (horizon) => buildPayment({ horizon, from: account, to: account, amountXlm: "1" }),
    expect.objectContaining({ sequence: "101" }),
  ],
  ["what arrived", (horizon) => recentIncomingPayments({ horizon, account }), []],
  ["the note of a payment", (horizon) => readPaymentMemo(horizon, HASH), null],
];

describe("a question to Horizon", () => {
  it.each(QUESTIONS)("goes on when one machine is silent: %s", async (_, ask, value) => {
    expect(await timed(ask(network(1)))).toEqual({ value, at: LATE_MS });
  });

  it("takes a no for an answer, too, while the first machine is silent", async () => {
    const nobody = { account: NOBODY, assets: [], amount: "1" };
    const held = await timed(readBalances({ horizon: network(1), ...nobody }));
    expect(held).toEqual({ value: null, at: LATE_MS });
    const funds = await timed(checkPayerFunds({ horizon: network(1), ...nobody }));
    expect(funds).toEqual({ value: "no_account", at: LATE_MS });
  });

  it.each(QUESTIONS)("has an end when all of them are: %s", async (_, ask) => {
    expect(await timed(ask(network(Infinity)))).toEqual({ value: "no answer", at: RPC_TIMEOUT_MS });
  });

  it("goes on when one machine is silent: the trade that gives test dollars", async () => {
    const horizon = network(1);
    const { value, at } = await timed(prepareTestDollars({ horizon, account, dollars: DOLLARS }));
    expect(value).toMatchObject({ networkPassphrase: Networks.TESTNET, sequence: "101" });
    expect(at).toBe(2 * LATE_MS);
  });

  it("holds the making of a test wallet up for a few seconds, and not for good", async () => {
    const wallet = (silent: Parameters<typeof network>[0]) => {
      network(silent);
      return timed(
        createGuestKeys({
          horizonUrl: "https://horizon.example",
          friendbotUrl: "https://friendbot.example",
          dollars: DOLLARS,
        }),
      );
    };
    const made = await wallet(1);
    expect(made.value).toMatchObject({ fundingHash: HASH, dollars: true });
    expect(made.at).toBe(2 * LATE_MS);
    expect(await wallet(Infinity)).toEqual({ value: "no answer", at: 2 * RPC_TIMEOUT_MS });
    // Stellar's client has a question of its own before it sends: does the receiver want a memo?
    const last = await wallet((kind, nth) => kind === "accounts" && nth === 2);
    expect(last).toEqual({ value: "no answer", at: RPC_TIMEOUT_MS });
  });
});
