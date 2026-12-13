import {
  Account,
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
  type Transaction,
} from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  acceptWalletSignature,
  buildPayment,
  checkPayerFunds,
  readPaymentMemo,
  recentIncomingPayments,
  watchPayments,
} from "./index";
import type { IncomingPayment } from "./index";

const ME = Keypair.random().publicKey();
const PAYER = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();

type Rec = Record<string, unknown>;

/** A built transaction holds its text memo as bytes. */
function memoWords(memo: Memo): string {
  const value = memo.value;
  return typeof value === "string" ? value : new TextDecoder().decode(value as Uint8Array);
}

/** A payment record the way the Stellar SDK hands it over, with the included transaction. */
function payment(id: string, over: Rec = {}, tx: Rec | null = { memo_type: "none" }): Rec {
  return {
    id,
    paging_token: id,
    type: "payment",
    to: ME,
    from: PAYER,
    asset_type: "native",
    amount: "5.0000000",
    created_at: `2026-01-01T00:00:0${id}Z`,
    transaction_hash: `hash-${id}`,
    transaction_successful: true,
    ...(tx ? { transaction_attr: tx } : {}),
    ...over,
  };
}

/** Just enough of Horizon.Server for these calls. It records what each request asked for. */
function fakeHorizon(opts: { records?: Rec[]; transactions?: Record<string, Rec> } = {}) {
  const requests: Array<{ kind: "call" | "stream"; join: string | null; order: string | null }> =
    [];
  let streamHandlers: { onmessage: (rec: unknown) => void; onerror: (e: unknown) => void } | null =
    null;
  let closed = false;
  const server = {
    loadAccount: async (id: string) => new Account(id, "41"),
    payments: () => {
      const q = { join: null as string | null, order: null as string | null };
      const builder = {
        forAccount: () => builder,
        join: (what: string) => ((q.join = what), builder),
        cursor: () => builder,
        order: (o: string) => ((q.order = o), builder),
        limit: () => builder,
        call: async () => {
          requests.push({ kind: "call", ...q });
          const records = [...(opts.records ?? [])];
          return { records: q.order === "desc" ? records.reverse() : records };
        },
        stream: (handlers: NonNullable<typeof streamHandlers>) => {
          requests.push({ kind: "stream", ...q });
          streamHandlers = handlers;
          return () => {
            closed = true;
          };
        },
      };
      return builder;
    },
    transactions: () => ({
      transaction: (hash: string) => ({
        call: async () => {
          const tx = opts.transactions?.[hash];
          if (!tx) throw new Error("not found");
          return tx;
        },
      }),
    }),
  };
  return {
    server: server as unknown as Horizon.Server,
    requests,
    emit: (rec: Rec) => streamHandlers?.onmessage(rec),
    isClosed: () => closed,
  };
}

describe("buildPayment", () => {
  it("builds a testnet XLM payment and adds a text memo only when one is given", async () => {
    const { server } = fakeHorizon();
    const plain = await buildPayment({ horizon: server, from: PAYER, to: ME, amountXlm: "5" });
    expect(plain.networkPassphrase).toBe(Networks.TESTNET);
    expect(plain.memo.type).toBe("none");
    expect(plain.operations).toHaveLength(1);
    expect(plain.operations[0]).toMatchObject({
      type: "payment",
      destination: ME,
      amount: "5.0000000",
    });

    const noted = await buildPayment({
      horizon: server,
      from: PAYER,
      to: ME,
      amountXlm: "5",
      memoText: "Lunch, thanks",
    });
    expect(noted.memo.type).toBe("text");
    expect(memoWords(noted.memo)).toBe("Lunch, thanks");
    expect(noted.networkPassphrase).toBe(Networks.TESTNET);

    const empty = await buildPayment({
      horizon: server,
      from: PAYER,
      to: ME,
      amountXlm: "5",
      memoText: "",
    });
    expect(empty.memo.type).toBe("none");
  });

  it("refuses a memo longer than 28 bytes instead of cutting it", async () => {
    const { server } = fakeHorizon();
    await expect(
      buildPayment({
        horizon: server,
        from: PAYER,
        to: ME,
        amountXlm: "1",
        memoText: "x".repeat(29),
      }),
    ).rejects.toThrow();
  });
});

describe("watchPayments", () => {
  it("asks Horizon to include the transaction and hands over the text memo", () => {
    const horizon = fakeHorizon();
    const got: IncomingPayment[] = [];
    const stop = watchPayments({
      horizon: horizon.server,
      account: ME,
      onPayment: (p) => got.push(p),
    });
    expect(horizon.requests).toEqual([{ kind: "stream", join: "transactions", order: null }]);

    horizon.emit(payment("1", {}, { memo_type: "text", memo: "Lunch, thanks" }));
    horizon.emit(payment("2"));
    expect(got).toEqual([
      {
        id: "1",
        hash: "hash-1",
        from: PAYER,
        amount: "5.0000000",
        asset: "XLM",
        at: "2026-01-01T00:00:01Z",
        memo: "Lunch, thanks",
      },
      {
        id: "2",
        hash: "hash-2",
        from: PAYER,
        amount: "5.0000000",
        asset: "XLM",
        at: "2026-01-01T00:00:02Z",
        memo: null,
      },
    ]);
    stop();
    expect(horizon.isClosed()).toBe(true);
  });

  it("treats only a text memo as a note", () => {
    const horizon = fakeHorizon();
    const got: IncomingPayment[] = [];
    const stop = watchPayments({
      horizon: horizon.server,
      account: ME,
      onPayment: (p) => got.push(p),
    });
    horizon.emit(payment("1", {}, { memo_type: "id", memo: "12345" }));
    horizon.emit(payment("2", {}, { memo_type: "hash", memo: "3q2+7w==" }));
    horizon.emit(payment("3", {}, { memo_type: "text", memo: "" }));
    horizon.emit(payment("4", {}, { memo_type: "text" }));
    horizon.emit(payment("5", {}, null));
    stop();
    expect(got.map((p) => p.memo)).toEqual([null, null, null, null, null]);
  });

  it("delivers each payment once and skips what is not a payment to this account", () => {
    const horizon = fakeHorizon();
    const got: IncomingPayment[] = [];
    const stop = watchPayments({
      horizon: horizon.server,
      account: ME,
      onPayment: (p) => got.push(p),
    });
    horizon.emit(payment("1"));
    horizon.emit(payment("1"));
    horizon.emit(payment("2", { to: OTHER, from: ME }));
    horizon.emit(payment("3", { asset_type: "credit_alphanum4" }));
    horizon.emit(payment("4", { transaction_successful: false }));
    horizon.emit(payment("5", { type: "create_account" }));
    stop();
    horizon.emit(payment("6"));
    expect(got.map((p) => p.id)).toEqual(["1"]);
  });
});

describe("recentIncomingPayments and readPaymentMemo", () => {
  it("lists payments into the account, oldest first, without reading memos", async () => {
    const horizon = fakeHorizon({
      records: [
        payment("1", { type: "create_account" }),
        payment("2"),
        payment("3", { to: OTHER, from: ME }),
        payment("4", { transaction_successful: false }),
        payment("5", { amount: "12.5000000" }),
      ],
    });
    const list = await recentIncomingPayments({ horizon: horizon.server, account: ME });
    expect(list).toEqual([
      {
        id: "2",
        hash: "hash-2",
        from: PAYER,
        amount: "5.0000000",
        asset: "XLM",
        at: "2026-01-01T00:00:02Z",
      },
      {
        id: "5",
        hash: "hash-5",
        from: PAYER,
        amount: "12.5000000",
        asset: "XLM",
        at: "2026-01-01T00:00:05Z",
      },
    ]);
    expect(horizon.requests).toEqual([{ kind: "call", join: null, order: "desc" }]);
  });

  it("reads the text memo of one transaction", async () => {
    const horizon = fakeHorizon({
      transactions: {
        a: { memo_type: "text", memo: "Lunch, thanks" },
        b: { memo_type: "none" },
        c: { memo_type: "id", memo: "7" },
      },
    });
    expect(await readPaymentMemo(horizon.server, "a")).toBe("Lunch, thanks");
    expect(await readPaymentMemo(horizon.server, "b")).toBeNull();
    expect(await readPaymentMemo(horizon.server, "c")).toBeNull();
    await expect(readPaymentMemo(horizon.server, "missing")).rejects.toThrow();
  });
});

describe("a payment approved by a wallet", () => {
  const wallet = Keypair.random();
  const stranger = Keypair.random();

  /** The payment as this app builds it: 5 XLM from the wallet to ME on testnet. */
  async function built(): Promise<Transaction> {
    return buildPayment({
      horizon: fakeHorizon().server,
      from: wallet.publicKey(),
      to: ME,
      amountXlm: "5",
      memoText: "Lunch, thanks",
    });
  }

  /** What an honest wallet does: sign its own copy of what it was sent. */
  function signedCopy(tx: Transaction, signer: Keypair, passphrase: string = Networks.TESTNET) {
    const copy = TransactionBuilder.fromXdr(tx.toXdr(), passphrase);
    copy.sign(signer);
    return copy.toXdr();
  }

  it("takes the wallet's signature when the same payment comes back", async () => {
    const tx = await built();
    const before = tx.hash();
    expect(acceptWalletSignature(tx, signedCopy(tx, wallet), wallet.publicKey())).toBe("approved");
    expect(tx.signatures).toHaveLength(1);
    expect(wallet.verify(tx.hash(), tx.signatures[0]!.signature)).toBe(true);
    expect(tx.hash()).toEqual(before);
    expect(tx.networkPassphrase).toBe(Networks.TESTNET);
  });

  it("refuses a payment the wallet changed, and takes nothing from it", async () => {
    const tx = await built();
    const account = new Account(wallet.publicKey(), "41");
    const elsewhere = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.payment({ destination: OTHER, asset: Asset.native(), amount: "5" }))
      .addMemo(Memo.text("Lunch, thanks"))
      .setTimeout(180)
      .build();
    elsewhere.sign(wallet);
    expect(acceptWalletSignature(tx, elsewhere.toXdr(), wallet.publicKey())).toBe("changed");

    const more = new TransactionBuilder(new Account(wallet.publicKey(), "41"), {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.payment({ destination: ME, asset: Asset.native(), amount: "50" }))
      .addMemo(Memo.text("Lunch, thanks"))
      .setTimeout(180)
      .build();
    more.sign(wallet);
    expect(acceptWalletSignature(tx, more.toXdr(), wallet.publicKey())).toBe("changed");

    const wrapped = TransactionBuilder.buildFeeBumpTransaction(
      stranger,
      "1000",
      TransactionBuilder.fromXdr(signedCopy(tx, wallet), Networks.TESTNET) as Transaction,
      Networks.TESTNET,
    );
    wrapped.sign(stranger);
    expect(acceptWalletSignature(tx, wrapped.toXdr(), wallet.publicKey())).toBe("changed");

    expect(acceptWalletSignature(tx, "not a transaction", wallet.publicKey())).toBe("changed");
    expect(acceptWalletSignature(tx, "", wallet.publicKey())).toBe("changed");
    expect(tx.signatures).toHaveLength(0);
  });

  it("counts only a signature this wallet made for testnet, and says what it got instead", async () => {
    const tx = await built();
    // Signed for another network: the same payment, but the signature is over another hash.
    expect(
      acceptWalletSignature(tx, signedCopy(tx, wallet, Networks.FUTURENET), wallet.publicKey()),
    ).toBe("other_network");
    // Signed by another account, or not signed at all.
    expect(acceptWalletSignature(tx, signedCopy(tx, stranger), wallet.publicKey())).toBe(
      "other_account",
    );
    expect(acceptWalletSignature(tx, tx.toXdr(), wallet.publicKey())).toBe("unsigned");
    expect(tx.signatures).toHaveLength(0);

    // With two signatures in the answer, only the wallet's own is kept.
    const both = TransactionBuilder.fromXdr(tx.toXdr(), Networks.TESTNET);
    both.sign(stranger);
    both.sign(wallet);
    expect(acceptWalletSignature(tx, both.toXdr(), wallet.publicKey())).toBe("approved");
    expect(tx.signatures).toHaveLength(1);
    expect(wallet.verify(tx.hash(), tx.signatures[0]!.signature)).toBe(true);
  });

  /** A Horizon that knows one account with this balance, in XLM. */
  function horizonWith(
    balance: string | null,
    over: { subentries?: number; selling?: string; sponsoring?: number; sponsored?: number } = {},
  ) {
    return {
      loadAccount: async () => {
        if (balance === null)
          throw Object.assign(new Error("Not Found"), { response: { status: 404 } });
        return {
          balances: [
            { asset_type: "credit_alphanum4", balance: "900.0000000" },
            {
              asset_type: "native",
              balance,
              buying_liabilities: "0.0000000",
              selling_liabilities: over.selling ?? "0.0000000",
            },
          ],
          subentry_count: over.subentries ?? 0,
          num_sponsoring: over.sponsoring ?? 0,
          num_sponsored: over.sponsored ?? 0,
        };
      },
    } as unknown as Horizon.Server;
  }
  const funds = (horizon: Horizon.Server, amountXlm: string) =>
    checkPayerFunds({ horizon, account: wallet.publicKey(), amountXlm });

  it("says whether the wallet has the money, counting what the network holds back", async () => {
    // 1 XLM is held back for the account itself; the fee is 0.00001 XLM.
    expect(await funds(horizonWith("10000.0000000"), "100")).toBe("ok");
    expect(await funds(horizonWith("6.0000100"), "5")).toBe("ok");
    expect(await funds(horizonWith("6.0000099"), "5")).toBe("not_enough");
    expect(await funds(horizonWith("5.0000000"), "5")).toBe("not_enough");
    // Each thing the account owns holds back another half XLM, and open offers tie money up.
    expect(await funds(horizonWith("7.0000100", { subentries: 2 }), "5")).toBe("ok");
    expect(await funds(horizonWith("7.0000099", { subentries: 2 }), "5")).toBe("not_enough");
    expect(await funds(horizonWith("8.0000100", { selling: "2.0000000" }), "5")).toBe("ok");
    expect(await funds(horizonWith("8.0000000", { selling: "2.0000000" }), "5")).toBe("not_enough");
    expect(await funds(horizonWith("6.5000100", { sponsoring: 2, sponsored: 1 }), "5")).toBe("ok");
  });

  it("tells an account that does not exist from a network that cannot be reached", async () => {
    expect(await funds(horizonWith(null), "1")).toBe("no_account");
    const offline = {
      loadAccount: async () => {
        throw new Error("offline");
      },
    } as unknown as Horizon.Server;
    await expect(funds(offline, "1")).rejects.toThrow("offline");
  });
});
