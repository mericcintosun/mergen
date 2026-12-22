import {
  Account,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  rpc,
  xdr,
  type Horizon,
  type Transaction,
} from "@stellar/stellar-sdk";
import { bytesToHex } from "@mergenpay/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareCheckedPayment } from "./checked-payment";
import { submitSigned, type TransactionGateway } from "./contract-call";
import { submitPayment } from "./payments";
import { comesNext, freshAccount, freshSimulation, markUsed } from "./sequence";

// One transaction right after another, while Stellar's servers are a ledger apart: the first
// one is in a ledger, and the next server to answer has not seen it yet.

const RPC_URL = "https://rpc.example";
const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(7));

/** A transaction with the number `sequence`, signed. */
function txOf(owner: Keypair, sequence: number, networkPassphrase: string = Networks.TESTNET) {
  const tx = new TransactionBuilder(new Account(owner.publicKey(), String(sequence - 1)), {
    fee: BASE_FEE,
    networkPassphrase,
  })
    .addOperation(Operation.bumpSequence({ bumpTo: "0" }))
    .setTimeout(90)
    .build();
  tx.sign(owner);
  return tx;
}

/** An account as a server answers it: with the last number that this server has seen. */
const seenBy = (owner: Keypair, ...numbers: number[]) => {
  const read = vi.fn(async () => {
    const number = numbers.length > 1 ? numbers.shift()! : numbers[0]!;
    return new Account(owner.publicKey(), String(number));
  });
  return read;
};

/** A server's answers to a simulation: the newest ledger it knows, and the error if it refuses. */
const simulatedBy = (...answers: { ledger: number; error?: string }[]) =>
  vi.fn(async (): Promise<rpc.Api.SimulateTransactionResponse> => {
    const { ledger, error } = answers.length > 1 ? answers.shift()! : answers[0]!;
    const seen = { _parsed: true, id: "1", latestLedger: ledger, events: [] };
    if (error) return { ...seen, error };
    return {
      ...seen,
      transactionData: new SorobanDataBuilder(),
      minResourceFee: "100",
      result: { auth: [], retval: xdr.ScVal.scvVoid() },
    };
  });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Runs the pauses out, however many there are. */
async function through<T>(work: Promise<T>): Promise<T> {
  const settled = work.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await vi.runAllTimersAsync();
  const outcome = await settled;
  if ("error" in outcome) throw outcome.error;
  return outcome.value;
}

describe("the account for the next transaction", () => {
  it("is asked for once when nothing was sent before", async () => {
    const owner = Keypair.random();
    const read = seenBy(owner, 5);
    const account = await through(freshAccount(read, Networks.TESTNET, owner.publicKey()));
    expect(account.sequenceNumber()).toBe("5");
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("is asked for again while the server has not seen the last transaction", async () => {
    const owner = Keypair.random();
    markUsed(txOf(owner, 6));
    const read = seenBy(owner, 5, 5, 6);
    const account = await through(freshAccount(read, Networks.TESTNET, owner.publicKey()));
    expect(account.sequenceNumber()).toBe("6");
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("may be ahead of what this program knows: another device sent something", async () => {
    const owner = Keypair.random();
    markUsed(txOf(owner, 6));
    const read = seenBy(owner, 9);
    const account = await through(freshAccount(read, Networks.TESTNET, owner.publicKey()));
    expect(account.sequenceNumber()).toBe("9");
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("is what the server says in the end, because a test network can start anew", async () => {
    const owner = Keypair.random();
    markUsed(txOf(owner, 600));
    const read = seenBy(owner, 2);
    const account = await through(freshAccount(read, Networks.TESTNET, owner.publicKey()));
    expect(account.sequenceNumber()).toBe("2");
    expect(read).toHaveBeenCalledTimes(8);
  });

  it("is another one on another network", async () => {
    const owner = Keypair.random();
    markUsed(txOf(owner, 600));
    const read = seenBy(owner, 2);
    await through(freshAccount(read, Networks.PUBLIC, owner.publicKey()));
    expect(read).toHaveBeenCalledTimes(1);
    expect(comesNext(txOf(owner, 601))).toBe(true);
    expect(comesNext(txOf(owner, 601, Networks.PUBLIC))).toBe(false);
  });
});

describe("the simulation of the next transaction", () => {
  // A network of its own for each test, because what is remembered here is the network's ledger.
  it("is asked for again while the server has not seen the last transaction", async () => {
    markUsed(txOf(Keypair.random(), 6, "a network"), 100);
    const simulate = simulatedBy({ ledger: 99 }, { ledger: 100 });
    const seen = await through(freshSimulation(simulate, "a network"));
    expect(seen.latestLedger).toBe(100);
    expect(simulate).toHaveBeenCalledTimes(2);
  });

  it("is asked for once when nothing was sent on this network", async () => {
    markUsed(txOf(Keypair.random(), 6, "a busy network"), 100);
    const simulate = simulatedBy({ ledger: 7 });
    await through(freshSimulation(simulate, "a quiet network"));
    expect(simulate).toHaveBeenCalledTimes(1);
  });

  it("is what the server says in the end, because a test network can start anew", async () => {
    markUsed(txOf(Keypair.random(), 6, "an old network"), 5_000_000);
    const simulate = simulatedBy({ ledger: 12 });
    const seen = await through(freshSimulation(simulate, "an old network"));
    expect(seen.latestLedger).toBe(12);
    expect(simulate).toHaveBeenCalledTimes(8);
  });
});

/** A network with one answer per request; the last one repeats. */
function gatewayOf(answers: string[], status = "SUCCESS", ledger?: number) {
  const send = vi.fn<TransactionGateway["send"]>(async () => {
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
    return answer === "txBadSeq"
      ? { status: "ERROR", errorResult: { result: { type: answer } } }
      : { status: answer };
  });
  const gateway: TransactionGateway = {
    send,
    status: async () => ({ status, ledgerTime: Math.floor(Date.now() / 1000), ledger }),
  };
  return { send, gateway };
}

describe("a payment right after another one", () => {
  const prepareNext = (payer: Keypair, networkPassphrase?: string) =>
    through(
      prepareCheckedPayment({
        rpcUrl: RPC_URL,
        networkPassphrase,
        payContractId: CONTRACT,
        attester: Keypair.random().publicKey(),
        identifier: "ab".repeat(32),
        from: payer.publicKey(),
        to: Keypair.random().publicKey(),
        assetId: CONTRACT,
        amount: "1",
        acceptNewOwner: false,
      }),
    );

  it("is built with the number after the last one, whichever server answers", async () => {
    const payer = Keypair.random();
    await through(
      submitSigned(RPC_URL, txOf(payer, 6), { gateway: gatewayOf(["PENDING"]).gateway }),
    );
    const read = seenBy(payer, 5, 6);
    vi.spyOn(rpc.Server.prototype, "getAccount").mockImplementation(read);
    vi.spyOn(rpc.Server.prototype, "simulateTransaction").mockImplementation(
      simulatedBy({ ledger: 1 }),
    );
    const next = await prepareNext(payer);
    expect(next.sequence).toBe("7");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("is simulated by a server that has seen the last one, also after a refusal", async () => {
    const payer = Keypair.random();
    const { gateway } = gatewayOf(["PENDING"], "SUCCESS", 100);
    await through(submitSigned(RPC_URL, txOf(payer, 6, "a shared network"), { gateway }));
    vi.spyOn(rpc.Server.prototype, "getAccount").mockImplementation(seenBy(payer, 6));
    const simulate = simulatedBy(
      { ledger: 99, error: "HostError: Error(Contract, #13)" },
      { ledger: 100 },
    );
    vi.spyOn(rpc.Server.prototype, "simulateTransaction").mockImplementation(simulate);
    const next = await prepareNext(payer, "a shared network");
    expect(next.sequence).toBe("7");
    expect(simulate).toHaveBeenCalledTimes(2);
  });

  it("is refused at once by a server that has seen the last one", async () => {
    const payer = Keypair.random();
    const { gateway } = gatewayOf(["PENDING"], "SUCCESS", 100);
    await through(submitSigned(RPC_URL, txOf(payer, 6, "a strict network"), { gateway }));
    vi.spyOn(rpc.Server.prototype, "getAccount").mockImplementation(seenBy(payer, 6));
    const simulate = simulatedBy({ ledger: 100, error: "HostError: Error(Contract, #13)" });
    vi.spyOn(rpc.Server.prototype, "simulateTransaction").mockImplementation(simulate);
    await expect(prepareNext(payer, "a strict network")).rejects.toMatchObject({ code: 13 });
    expect(simulate).toHaveBeenCalledTimes(1);
  });

  it("is handed over again when the server has not seen the last one yet", async () => {
    const payer = Keypair.random();
    markUsed(txOf(payer, 6));
    const { send, gateway } = gatewayOf(["txBadSeq", "PENDING"]);
    const tx = txOf(payer, 7);
    await expect(through(submitSigned(RPC_URL, tx, { gateway }))).resolves.toMatchObject({});
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.every(([sent]) => sent === tx)).toBe(true);
  });

  it("counts a call that failed in a ledger: its number is used up as well", async () => {
    const payer = Keypair.random();
    const { gateway } = gatewayOf(["PENDING"], "FAILED");
    await expect(through(submitSigned(RPC_URL, txOf(payer, 6), { gateway }))).rejects.toMatchObject(
      { reason: "failed" },
    );
    expect(comesNext(txOf(payer, 7))).toBe(true);
  });

  it("is refused at once when another transaction used its number up", async () => {
    const payer = Keypair.random();
    markUsed(txOf(payer, 6));
    const { send, gateway } = gatewayOf(["txBadSeq"], "NOT_FOUND");
    await expect(through(submitSigned(RPC_URL, txOf(payer, 6), { gateway }))).rejects.toMatchObject(
      { reason: "not_included" },
    );
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("is given up when every server refuses it, and nothing was sent", async () => {
    const payer = Keypair.random();
    markUsed(txOf(payer, 6));
    const { send, gateway } = gatewayOf(["txBadSeq"], "NOT_FOUND");
    await expect(through(submitSigned(RPC_URL, txOf(payer, 7), { gateway }))).rejects.toMatchObject(
      { reason: "not_included" },
    );
    expect(send).toHaveBeenCalledTimes(4);
    expect(comesNext(txOf(payer, 7))).toBe(true);
  });

  it.each(["txBadSeq", "TRY_AGAIN_LATER"])(
    "that a ledger took before is reported as what it was, also when the answer is %s",
    async (answer) => {
      const payer = Keypair.random();
      const tx = txOf(payer, 6);
      const paid = submitSigned(RPC_URL, tx, { gateway: gatewayOf([answer], "SUCCESS").gateway });
      await expect(through(paid)).resolves.toMatchObject({ hash: bytesToHex(tx.hash()) });
      const failed = submitSigned(RPC_URL, tx, { gateway: gatewayOf([answer], "FAILED").gateway });
      await expect(through(failed)).rejects.toMatchObject({ reason: "failed" });
    },
  );
});

describe("a payment that Horizon refuses", () => {
  const refusing = (transaction: string) =>
    ({
      submitTransaction: async () => {
        throw { response: { status: 400, data: { extras: { result_codes: { transaction } } } } };
      },
    }) as unknown as Horizon.Server;

  it("uses its number up when a ledger took it, and leaves it otherwise", async () => {
    const [failed, refused] = [Keypair.random(), Keypair.random()];
    await expect(submitPayment(refusing("tx_failed"), txOf(failed, 6))).rejects.toMatchObject({
      codes: ["tx_failed"],
    });
    expect(comesNext(txOf(failed, 7))).toBe(true);
    await expect(submitPayment(refusing("tx_bad_seq"), txOf(refused, 6))).rejects.toMatchObject({
      codes: ["tx_bad_seq"],
    });
    expect(comesNext(txOf(refused, 7))).toBe(false);
  });
});

describe("a payment whose fee somebody else pays", () => {
  const sponsored = (payer: Keypair, sequence: number) => {
    const sponsor = Keypair.random();
    const inside = txOf(payer, sequence);
    const tx = TransactionBuilder.buildFeeBumpTransaction(
      sponsor.publicKey(),
      String(Number(BASE_FEE) * 2),
      inside,
      Networks.TESTNET,
    );
    tx.sign(sponsor);
    // The types ask for a plain transaction, and a program without types can hand this one in.
    return tx as unknown as Transaction;
  };

  it("is paid, and uses up the number of the payer", async () => {
    const payer = Keypair.random();
    const { gateway } = gatewayOf(["PENDING"]);
    await expect(
      through(submitSigned(RPC_URL, sponsored(payer, 6), { gateway })),
    ).resolves.toHaveProperty("hash");
    expect(comesNext(txOf(payer, 7))).toBe(true);
    expect(comesNext(sponsored(payer, 7))).toBe(true);
  });

  it("is paid through Horizon as well", async () => {
    const payer = Keypair.random();
    const submitTransaction = async () => ({ successful: true, hash: "ab", ledger: 9 });
    const horizon = { submitTransaction } as unknown as Horizon.Server;
    await expect(submitPayment(horizon, sponsored(payer, 6))).resolves.toEqual({
      hash: "ab",
      ledger: 9,
    });
    expect(comesNext(txOf(payer, 7))).toBe(true);
    const simulate = simulatedBy({ ledger: 8 }, { ledger: 9 });
    await through(freshSimulation(simulate, Networks.TESTNET));
    expect(simulate).toHaveBeenCalledTimes(2);
  });
});
