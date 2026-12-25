import {
  Account,
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  type Transaction,
  type xdr,
} from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  acceptWalletSignature,
  buildPayment,
  checkPayerFunds,
  readPaymentMemo,
  recentIncomingPayments,
  watchPayments,
} from "./index";
import type { IncomingPayment, PayAsset } from "./index";
import { LATE_MS } from "./rpc";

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

/**
 * Just enough of Horizon.Server for these calls. It records what each request asked for, and
 * it treats cursors as Horizon does: records after the cursor in ascending order, the newest
 * ones in descending order, and nothing at all for cursor=now. A request that is `silent`, by
 * its number, gets no answer.
 */
function fakeHorizon(
  opts: { records?: Rec[]; transactions?: Record<string, Rec>; silent?: number[] } = {},
) {
  type Query = { join: string | null; order: string | null; cursor: string | null };
  const requests: Array<{ kind: "call" | "stream" } & Query> = [];
  let streamHandlers: { onmessage: (rec: unknown) => void; onerror: (e: unknown) => void } | null =
    null;
  let closed = false;
  const server = {
    loadAccount: async (id: string) => new Account(id, "41"),
    payments: () => {
      const q: Query = { join: null, order: null, cursor: null };
      let limit = 200;
      const builder = {
        forAccount: () => builder,
        join: (what: string) => ((q.join = what), builder),
        cursor: (c: string) => ((q.cursor = c), builder),
        order: (o: string) => ((q.order = o), builder),
        limit: (n: number) => ((limit = n), builder),
        call: async () => {
          requests.push({ kind: "call", ...q });
          const number = requests.filter(({ kind }) => kind === "call").length;
          if (opts.silent?.includes(number)) await new Promise(() => undefined);
          const { cursor } = q;
          const after = (opts.records ?? []).filter(
            (rec) =>
              cursor === null ||
              (cursor !== "now" && Number(rec.paging_token as string) > Number(cursor)),
          );
          return { records: (q.order === "desc" ? after.reverse() : after).slice(0, limit) };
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
    /** The stream reports an error, as it does when a network blocks event streams. */
    breakStream: () => streamHandlers?.onerror(new Error("no stream")),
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
    expect(horizon.requests.filter((r) => r.kind === "stream")).toEqual([
      { kind: "stream", join: "transactions", order: null, cursor: "now" },
    ]);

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

  describe("where event streams are blocked", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("finds a new payment by asking, and leaves out what was there before", async () => {
      const records = [payment("1"), payment("2")];
      const horizon = fakeHorizon({ records });
      const got: IncomingPayment[] = [];
      const stop = watchPayments({
        horizon: horizon.server,
        account: ME,
        onPayment: (p) => got.push(p),
      });
      await vi.advanceTimersByTimeAsync(10);
      horizon.breakStream();
      records.push(payment("3", {}, { memo_type: "text", memo: "Taxi home" }));
      await vi.advanceTimersByTimeAsync(5_000);
      expect(got.map((p) => [p.id, p.memo])).toEqual([["3", "Taxi home"]]);

      records.push(payment("4"));
      await vi.advanceTimersByTimeAsync(5_000);
      expect(got.map((p) => p.id)).toEqual(["3", "4"]);
      // Horizon answers cursor=now with an empty page, so a poll must never use it.
      const polls = horizon.requests.filter((r) => r.kind === "call" && r.order === "asc");
      expect(polls.length).toBeGreaterThan(0);
      expect(polls.map((r) => r.cursor)).not.toContain("now");
      stop();
    });

    it("goes on when a question gets no answer", async () => {
      const records = [payment("1")];
      // The one about where to begin, then the first look for something new.
      const horizon = fakeHorizon({ records, silent: [1, 3] });
      const got: IncomingPayment[] = [];
      const stop = watchPayments({
        horizon: horizon.server,
        account: ME,
        onPayment: (p) => got.push(p),
      });
      horizon.breakStream();
      await vi.advanceTimersByTimeAsync(LATE_MS + 10);
      records.push(payment("2"));
      await vi.advanceTimersByTimeAsync(LATE_MS + 5_000);
      expect(got.map((p) => p.id)).toEqual(["2"]);
      stop();
    });

    it("finds the very first payment of an account", async () => {
      const records: Rec[] = [];
      const horizon = fakeHorizon({ records });
      const got: IncomingPayment[] = [];
      const stop = watchPayments({
        horizon: horizon.server,
        account: ME,
        onPayment: (p) => got.push(p),
      });
      await vi.advanceTimersByTimeAsync(10);
      horizon.breakStream();
      records.push(payment("1"));
      await vi.advanceTimersByTimeAsync(5_000);
      expect(got.map((p) => p.id)).toEqual(["1"]);
      stop();
    });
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
    expect(horizon.requests).toEqual([{ kind: "call", join: null, order: "desc", cursor: null }]);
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

describe("dollars, and payments made through a contract", () => {
  const ISSUER = Keypair.random().publicKey();
  const PAY = StrKey.encodeContract(new Uint8Array(32).fill(9));
  const ELSEWHERE = StrKey.encodeContract(new Uint8Array(32).fill(8));
  const DOLLARS: PayAsset = {
    code: "USDC",
    contractId: StrKey.encodeContract(new Uint8Array(32).fill(4)),
    issuer: ISSUER,
  };
  const XLM: PayAsset = { code: "XLM", contractId: ELSEWHERE, issuer: null };
  const usdc = { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: ISSUER };

  const words = (value: xdr.ScVal) => ({ value: value.toXdr("base64"), type: "any" });
  /** A contract call the way Horizon lists it: what was called, and what money it moved. */
  function contractCall(id: string, over: Rec = {}, call: { to?: string; note?: string } = {}) {
    const filler = Array.from({ length: 8 }, () => words(nativeToScVal(0, { type: "u32" })));
    const note = call.note ? nativeToScVal(call.note, { type: "string" }) : nativeToScVal(null);
    return payment(id, {
      type: "invoke_host_function",
      to: undefined,
      from: undefined,
      amount: undefined,
      asset_type: undefined,
      parameters: [
        words(nativeToScVal(call.to ?? PAY, { type: "address" })),
        words(nativeToScVal("pay", { type: "symbol" })),
        ...filler,
        words(note),
      ],
      asset_balance_changes: [
        { type: "transfer", from: PAYER, to: ME, amount: "2.5000000", ...usdc },
      ],
      ...over,
    });
  }
  const list = (records: Rec[], asked: { assets?: PayAsset[]; payContractId?: string } = {}) =>
    recentIncomingPayments({ horizon: fakeHorizon({ records }).server, account: ME, ...asked });

  it("shows dollars only when they were asked for, and only from the right issuer", async () => {
    const records = [
      payment("1", usdc),
      payment("2", { ...usdc, asset_issuer: OTHER }),
      payment("3", { ...usdc, asset_code: "USDCX" }),
      payment("4"),
    ];
    expect((await list(records)).map((p) => p.id)).toEqual(["4"]);
    const got = await list(records, { assets: [XLM, DOLLARS] });
    expect(got.map((p) => [p.id, p.asset])).toEqual([
      ["1", "USDC"],
      ["4", "XLM"],
    ]);
  });

  it("counts money that was changed on the way, at what arrived", async () => {
    const records = ["path_payment_strict_send", "path_payment_strict_receive"].map((type, i) =>
      payment(String(i + 1), { type, ...usdc, amount: "7.0000000", source_amount: "3.0000000" }),
    );
    const got = await list(records, { assets: [DOLLARS] });
    expect(got.map((p) => p.amount)).toEqual(["7.0000000", "7.0000000"]);
  });

  it("leaves out what an account sends to itself, as when it trades one asset for another", async () => {
    const own = { from: ME, to: ME };
    const records = [
      payment("1", { type: "path_payment_strict_send", ...usdc, ...own }),
      payment("2", own),
      contractCall("3", {
        asset_balance_changes: [{ type: "transfer", ...own, amount: "1.0000000", ...usdc }],
      }),
      payment("4"),
    ];
    expect((await list(records, { assets: [DOLLARS] })).map((p) => p.id)).toEqual(["4"]);
  });

  it("finds a payment made through the pay contract, with its note", async () => {
    const [got] = await list([contractCall("1", {}, { note: "Lunch, ğüş 🙂" })], {
      assets: [DOLLARS],
      payContractId: PAY,
    });
    expect(got).toEqual({
      id: "1",
      hash: "hash-1",
      from: PAYER,
      amount: "2.5000000",
      asset: "USDC",
      at: "2026-01-01T00:00:01Z",
      memo: "Lunch, ğüş 🙂",
    });
  });

  it("reads a note only from the pay contract, and shows the money either way", async () => {
    const asked = { assets: [DOLLARS], payContractId: PAY };
    const other = contractCall("1", {}, { to: ELSEWHERE, note: "not ours" });
    const none = contractCall("2");
    const broken = contractCall("3", { parameters: [{ value: "AAAA", type: "Sym" }] });
    const got = await list([other, none, broken], asked);
    expect(got.map((p) => [p.id, p.memo])).toEqual([
      ["1", null],
      ["2", null],
      ["3", null],
    ]);
  });

  it("leaves out what a contract moved for someone else, and what failed", async () => {
    const moves = [
      { type: "transfer", from: ME, to: OTHER, amount: "1.0000000", ...usdc },
      { type: "mint", from: "", to: ME, amount: "9.0000000", ...usdc },
      { type: "transfer", from: PAYER, to: ME, amount: "1.0000000", asset_type: "native" },
      { type: "transfer", from: OTHER, to: ME, amount: "4.0000000", ...usdc },
    ];
    const got = await list(
      [
        contractCall("1", { asset_balance_changes: moves }),
        contractCall("2", { transaction_successful: false }),
        contractCall("3", { asset_balance_changes: undefined }),
      ],
      { assets: [DOLLARS] },
    );
    // Two movements of one call are two payments, each with an id of its own.
    expect(got.map((p) => [p.id, p.asset, p.amount])).toEqual([
      ["1-2", "XLM", "1.0000000"],
      ["1-3", "USDC", "4.0000000"],
    ]);
  });

  it("hands a contract payment over as it arrives, once, with its note", () => {
    const horizon = fakeHorizon();
    const got: IncomingPayment[] = [];
    const stop = watchPayments({
      horizon: horizon.server,
      account: ME,
      assets: [DOLLARS],
      payContractId: PAY,
      onPayment: (p) => got.push(p),
    });
    const rec = contractCall("1", {}, { note: "Taxi home" });
    horizon.emit(rec);
    horizon.emit(rec);
    horizon.emit(payment("2", usdc, { memo_type: "text", memo: "Plain" }));
    stop();
    expect(got.map((p) => [p.id, p.asset, p.memo])).toEqual([
      ["1", "USDC", "Taxi home"],
      ["2", "USDC", "Plain"],
    ]);
  });

  it("checks dollars against the dollars, and the fee against the XLM", async () => {
    const account = (dollars: string | null, xlm: string) =>
      ({
        loadAccount: async () => ({
          balances: [
            ...(dollars === null
              ? []
              : [{ ...usdc, balance: dollars, selling_liabilities: "1.0000000" }]),
            { asset_type: "native", balance: xlm, selling_liabilities: "0.0000000" },
          ],
          subentry_count: 1,
          num_sponsoring: 0,
          num_sponsored: 0,
        }),
      }) as unknown as Horizon.Server;
    const check = (horizon: Horizon.Server, amount: string) =>
      checkPayerFunds({
        horizon,
        account: PAYER,
        amount,
        asset: DOLLARS,
        feeStroops: 1_000_000n, // 0.1 XLM
      });
    // 1 dollar is tied up in an offer, and 1.5 XLM is held back for the account and its line.
    expect(await check(account("11.0000000", "1.6000000"), "10")).toBe("ok");
    expect(await check(account("10.9999999", "1.6000000"), "10")).toBe("not_enough");
    expect(await check(account("11.0000000", "1.5999999"), "10")).toBe("not_enough");
    expect(await check(account(null, "500.0000000"), "1")).toBe("not_enough");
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
      "100000",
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
  const funds = (horizon: Horizon.Server, amount: string) =>
    checkPayerFunds({ horizon, account: wallet.publicKey(), amount });

  it("says whether the wallet has the money, counting what the network holds back", async () => {
    // 1 XLM is held back for the account itself; the fee is at most 0.001 XLM.
    expect(await funds(horizonWith("10000.0000000"), "100")).toBe("ok");
    expect(await funds(horizonWith("6.0010000"), "5")).toBe("ok");
    expect(await funds(horizonWith("6.0009999"), "5")).toBe("not_enough");
    expect(await funds(horizonWith("5.0000000"), "5")).toBe("not_enough");
    // Each thing the account owns holds back another half XLM, and open offers tie money up.
    expect(await funds(horizonWith("7.0010000", { subentries: 2 }), "5")).toBe("ok");
    expect(await funds(horizonWith("7.0009999", { subentries: 2 }), "5")).toBe("not_enough");
    expect(await funds(horizonWith("8.0010000", { selling: "2.0000000" }), "5")).toBe("ok");
    expect(await funds(horizonWith("8.0000000", { selling: "2.0000000" }), "5")).toBe("not_enough");
    expect(await funds(horizonWith("6.5010000", { sponsoring: 2, sponsored: 1 }), "5")).toBe("ok");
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
