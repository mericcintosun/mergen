import { bytesToHex } from "@mergenpay/core";
import {
  Account,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  Operation,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  rpc,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepare, submitSigned } from "./contract-call";
import { latestLedger } from "./directory";
import { MergenError } from "./errors";
import { NO_ACCOUNT, accountAt } from "./fake-account";
import { LATE_MS, RPC_TIMEOUT_MS, soonest } from "./rpc";

// One of the machines behind Stellar's address can be slow. Time is replaced here.
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Told = { after: number; answer?: string; error?: Error };

const DOWN = new TypeError("fetch failed");
const NOBODY = new Error("Account not found: GABC");

/** Asks machines that take turns, and notes when each was asked, and when and how it ended. */
async function ask(...machines: Told[]) {
  const began = Date.now();
  const asked: number[] = [];
  const outcome = soonest(async () => {
    const { after, answer, error } = machines[asked.push(Date.now() - began) - 1]!;
    await new Promise((resolve) => setTimeout(resolve, after));
    if (error) throw error;
    return answer;
  }).then(
    (answer) => ({ answer, at: Date.now() - began }),
    (error: unknown) => ({ error, at: Date.now() - began }),
  );
  await vi.runAllTimersAsync();
  return { asked, ...(await outcome) };
}

const NEVER = 60_000;

/** A simulated call that the contract would take. */
const ACCEPTED: rpc.Api.SimulateTransactionSuccessResponse = {
  _parsed: true,
  id: "1",
  latestLedger: 1000,
  events: [],
  transactionData: new SorobanDataBuilder(),
  minResourceFee: "100",
  result: { auth: [], retval: xdr.ScVal.scvVoid() },
};

describe("a question to Stellar's server", () => {
  it("is asked once when the answer comes in time", async () => {
    expect(await ask({ after: 800, answer: "first" })).toEqual({
      asked: [0],
      answer: "first",
      at: 800,
    });
  });

  it("is asked again beside the first one when that is late", async () => {
    const [slow, quick] = [
      { after: NEVER, answer: "first" },
      { after: 500, answer: "second" },
    ];
    expect(await ask(slow, quick)).toEqual({
      asked: [0, LATE_MS],
      answer: "second",
      at: LATE_MS + 500,
    });
    expect(await ask(slow, slow, quick)).toEqual({
      asked: [0, LATE_MS, 2 * LATE_MS],
      answer: "second",
      at: 2 * LATE_MS + 500,
    });
  });

  it("still takes the first answer when that comes before the second", async () => {
    const seen = await ask({ after: 4000, answer: "first" }, { after: NEVER, answer: "second" });
    expect(seen).toEqual({ asked: [0, LATE_MS], answer: "first", at: 4000 });
  });

  it("takes a no for an answer", async () => {
    const seen = await ask({ after: NEVER, answer: "first" }, { after: 200, error: NOBODY });
    expect(seen).toEqual({ asked: [0, LATE_MS], error: NOBODY, at: LATE_MS + 200 });
  });

  it("does not give up on the others when one could not be asked", async () => {
    const seen = await ask(
      { after: 5000, answer: "first" },
      { after: 100, error: DOWN },
      { after: NEVER, answer: "third" },
    );
    expect(seen).toMatchObject({ answer: "first", at: 5000 });
  });

  it("fails at once where nobody can be asked, as on a device that is offline", async () => {
    expect(await ask({ after: 10, error: DOWN })).toEqual({ asked: [0], error: DOWN, at: 10 });
  });

  it("has an end when nobody ever answers", async () => {
    const silent = { after: NEVER, answer: "too late" };
    const seen = await ask(silent, silent, silent);
    expect(seen).toMatchObject({ asked: [0, LATE_MS, 2 * LATE_MS], at: RPC_TIMEOUT_MS });
    expect("error" in seen && seen.error).toBeInstanceOf(MergenError);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("one slow machine behind the address", () => {
  const RPC_URL = "https://rpc.example";
  const said = (result: unknown) => Response.json({ jsonrpc: "2.0", id: 1, result });
  /** The time limit of a request goes by the clock of these tests as well. */
  const limitByThisClock = () =>
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const limit = new AbortController();
      setTimeout(() => limit.abort(new DOMException("late", "TimeoutError")), ms);
      return limit.signal;
    });

  /** A network whose answer to the nth question of a kind takes `after(method, nth)`. */
  function network(
    answers: Record<string, unknown>,
    after: (method: string, nth: number) => number,
  ) {
    const asked: string[] = [];
    const fetch = (_: unknown, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        const { method } = JSON.parse(String(init?.body)) as { method: string };
        const nth = asked.push(method) && asked.filter((name) => name === method).length;
        setTimeout(() => resolve(said(answers[method])), after(method, nth));
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error));
      });
    return { asked, fetch };
  }
  /** The first question of this kind never gets an answer, and everything else gets one at once. */
  const silentAtFirst = (kind: string) => (method: string, nth: number) =>
    method === kind && nth === 1 ? NEVER : 0;

  it("does not keep a read from being answered", async () => {
    limitByThisClock();
    const answers = { getLatestLedger: { sequence: 987654 } };
    const { asked, fetch } = network(answers, silentAtFirst("getLatestLedger"));
    const read = latestLedger({ rpcUrl: RPC_URL, fetch });
    await vi.advanceTimersByTimeAsync(LATE_MS + 1);
    await expect(read).resolves.toBe(987654);
    expect(asked).toEqual(["getLatestLedger", "getLatestLedger"]);
  });

  it("does not keep a payment from being prepared", async () => {
    const payer = Keypair.random().publicKey();
    const silent = () => new Promise<never>(() => {});
    vi.spyOn(rpc.Server.prototype, "getLedgerEntries")
      .mockResolvedValue(accountAt(7))
      .mockImplementationOnce(silent);
    vi.spyOn(rpc.Server.prototype, "simulateTransaction")
      .mockResolvedValue(ACCEPTED)
      .mockImplementationOnce(silent);
    const call = new Contract(StrKey.encodeContract(new Uint8Array(32))).call("pay");
    const prepared = prepare({ rpcUrl: RPC_URL }, payer, call);
    await vi.advanceTimersByTimeAsync(2 * LATE_MS);
    await expect(prepared).resolves.toMatchObject({ source: payer, sequence: "8" });
  });

  it("is heard when the others are too busy to say whether there is an account", async () => {
    const payer = Keypair.random().publicKey();
    const read = vi.spyOn(rpc.Server.prototype, "getLedgerEntries").mockRejectedValue(DOWN);
    const simulate = vi.spyOn(rpc.Server.prototype, "simulateTransaction");
    simulate.mockResolvedValue(ACCEPTED);
    const slowly = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      return accountAt(7);
    };
    read.mockImplementationOnce(slowly);
    const call = new Contract(StrKey.encodeContract(new Uint8Array(32))).call("pay");
    const prepared = prepare({ rpcUrl: RPC_URL }, payer, call);
    await vi.advanceTimersByTimeAsync(5000);
    await expect(prepared).resolves.toMatchObject({ sequence: "8" });
  });

  it("is not taken for a no: only a server that looked can say that there is no account", async () => {
    const read = vi.spyOn(rpc.Server.prototype, "getLedgerEntries");
    const reasonAfter = async (answer: () => Promise<rpc.Api.GetLedgerEntriesResponse>) => {
      read.mockImplementation(answer);
      const call = new Contract(StrKey.encodeContract(new Uint8Array(32))).call("pay");
      const outcome = prepare({ rpcUrl: RPC_URL }, Keypair.random().publicKey(), call).catch(
        (error: MergenError) => error.reason,
      );
      await vi.runAllTimersAsync();
      return outcome;
    };
    expect(await reasonAfter(async () => NO_ACCOUNT)).toBe("no_account");
    expect(await reasonAfter(() => Promise.reject(DOWN))).toBe("unavailable");
  });

  /** A signed transaction, and its last second. */
  function transaction() {
    const key = Keypair.random();
    const end = Math.floor(Date.now() / 1000) + 90;
    const tx = new TransactionBuilder(new Account(key.publicKey(), "1"), {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
      timebounds: { minTime: 0, maxTime: end },
    })
      .addOperation(Operation.bumpSequence({ bumpTo: "0" }))
      .build();
    tx.sign(key);
    return { tx, end };
  }

  /** Sends it, and says how that ended and when. */
  async function outcomeOf(tx: Transaction) {
    const began = Date.now();
    const outcome = submitSigned(RPC_URL, tx).then(
      () => ({ said: "made", after: Date.now() - began }),
      (error: MergenError) => ({ said: error.reason, after: Date.now() - began }),
    );
    await vi.runAllTimersAsync();
    return outcome;
  }

  /** Hands a transaction over to a network where no ledger took it before its last second. */
  async function handOver(after: Parameters<typeof network>[1]) {
    limitByThisClock();
    const { tx, end } = transaction();
    const { asked, fetch } = network(
      {
        sendTransaction: { status: "PENDING", hash: bytesToHex(tx.hash()), latestLedger: 5 },
        // This server has seen a ledger after that second, and no such transaction in it.
        getTransaction: {
          status: "NOT_FOUND",
          latestLedger: 6,
          latestLedgerCloseTime: `${end + 1}`,
        },
      },
      after,
    );
    vi.stubGlobal("fetch", fetch);
    return { asked, ...(await outcomeOf(tx)) };
  }

  it("does not keep a transaction for itself: the next one has it a few seconds later", async () => {
    const { asked, said, after } = await handOver(silentAtFirst("sendTransaction"));
    expect(said).toBe("not_included");
    expect(asked).toEqual(["sendTransaction", "sendTransaction", "getTransaction"]);
    expect(after).toBeLessThan(LATE_MS + 2000);
  });

  it("does not keep anybody from hearing how a transaction ended", async () => {
    const { asked, said, after } = await handOver(silentAtFirst("getTransaction"));
    expect(said).toBe("not_included");
    expect(asked).toEqual(["sendTransaction", "getTransaction", "getTransaction"]);
    expect(after).toBeLessThan(LATE_MS + 2000);
  });

  it("is still waited for: a hand-over that takes four seconds is not cut off", async () => {
    const { said, after } = await handOver((method) => (method === "sendTransaction" ? 4000 : 0));
    expect(said).toBe("not_included");
    expect(after).toBeLessThan(4000 + 1000);
  });

  /** Machines that take turns with what they say to a transaction, and what the ledgers say then. */
  async function handedTo(machines: { after: number; status: string }[], ...ledgers: string[]) {
    const { tx, end } = transaction();
    const turns = [...machines];
    const send = vi.spyOn(rpc.Server.prototype, "sendTransaction").mockImplementation(async () => {
      const { after, status } = turns.length > 1 ? turns.shift()! : turns[0]!;
      await new Promise((resolve) => setTimeout(resolve, after));
      const errorResult = { result: { type: "txBadSeq" } };
      return { status, errorResult } as unknown as rpc.Api.SendTransactionResponse;
    });
    vi.spyOn(rpc.Server.prototype, "getTransaction").mockImplementation(async () => {
      const status = ledgers.length > 1 ? ledgers.shift()! : ledgers[0]!;
      const seen = { status, ledger: 7, latestLedgerCloseTime: end - 60 };
      return seen as unknown as rpc.Api.GetTransactionResponse;
    });
    return { ...(await outcomeOf(tx)), times: send.mock.calls.length };
  }

  it("may have taken what the next one refuses, so that refusal is not the last word", async () => {
    // The first one took it, and a ledger has it. The second one says that its number is used
    // up. The server that is asked first is a ledger behind and does not know it yet.
    const first = { after: 5000, status: "PENDING" };
    const second = { after: 100, status: "ERROR" };
    const seen = await handedTo([first, second], "NOT_FOUND", "SUCCESS");
    expect(seen.said).toBe("made");
  });

  it("is a refusal when nobody took it, as soon as the last one has said so", async () => {
    const seen = await handedTo(
      [
        { after: 4000, status: "ERROR" },
        { after: 100, status: "ERROR" },
      ],
      "NOT_FOUND",
    );
    expect(seen).toEqual({ said: "not_included", after: 4000, times: 2 });
  });

  it("is looked for in the ledgers when nobody says anything about it", async () => {
    const seen = await handedTo([{ after: NEVER, status: "PENDING" }], "SUCCESS");
    expect(seen).toMatchObject({ said: "made", times: 3 });
    expect(seen.after).toBeLessThan(RPC_TIMEOUT_MS + 1000);
  });
});
