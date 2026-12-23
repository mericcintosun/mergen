import {
  Account,
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  type Transaction,
} from "@stellar/stellar-sdk";
import type { RecordView } from "@mergenpay/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as checkedModule from "./checked-payment";
import * as callModule from "./contract-call";
import { TESTNET_DEPLOYMENT } from "./deployment";
import { MergenError } from "./errors";
import { payPhoneNumber, type PayPhoneNumberOptions } from "./pay-phone-number";
import * as ratesModule from "./rates";
import * as resolveModule from "./resolve";
import { signWithKey, type WalletSignTransaction } from "./wallet";

// The whole payment with every step replaced by a stand-in. The real one runs on testnet in
// examples/. Fictional demo numbers only.
vi.mock("./resolve", () => ({ resolvePhone: vi.fn() }));
vi.mock("./rates", async (original) => ({
  ...(await original<typeof ratesModule>()),
  readPrice: vi.fn(),
}));
vi.mock("./checked-payment", async (original) => ({
  ...(await original<typeof checkedModule>()),
  prepareCheckedPayment: vi.fn(),
}));
vi.mock("./contract-call", async (original) => ({
  ...(await original<typeof callModule>()),
  submitSigned: vi.fn(),
}));
const resolve = vi.mocked(resolveModule.resolvePhone);
const price = vi.mocked(ratesModule.readPrice);
const prepare = vi.mocked(checkedModule.prepareCheckedPayment);
const submit = vi.mocked(callModule.submitSigned);

const NUMBER = "+447700900214";
/** Stands for a real number: +1 212 555 01xx is kept for films and books. */
const REAL = "+12125550123";
const HASH = "cd".repeat(32);
const payer = Keypair.random();
const owner = Keypair.random().publicKey();
const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();

const recordOf = (over: Partial<RecordView> = {}): RecordView => ({
  identifier: "ab".repeat(32),
  owner,
  source: "demo",
  claimedAt: daysAgo(30),
  ownerSince: daysAgo(30),
  expiresAt: daysAgo(-30),
  mark: 7,
  markSince: daysAgo(30),
  store: "stellar",
  identifierMode: "bls",
  ...over,
});
const found = (record = recordOf(), e164 = NUMBER) =>
  resolve.mockResolvedValue({
    status: "found",
    path: "blind",
    e164,
    record,
    destination: record.owner,
  });

/** Stands in for the built contract call: any transaction of the payer's will do here. */
function someTransaction(): Transaction {
  return new TransactionBuilder(new Account(payer.publicKey(), "7"), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.payment({ destination: owner, asset: Asset.native(), amount: "1" }))
    .setTimeout(60)
    .build();
}
const wallet = signWithKey(payer);
const pay = (over: Partial<PayPhoneNumberOptions> = {}) =>
  payPhoneNumber({
    number: NUMBER,
    amount: "5",
    from: payer.publicKey(),
    signTransaction: wallet,
    ...over,
  });

beforeEach(() => {
  found();
  price.mockReset().mockResolvedValue({ dollars: 0.1, at: daysAgo(0) });
  prepare.mockReset().mockImplementation(async () => someTransaction());
  submit.mockReset().mockResolvedValue({ hash: HASH });
});

describe("payPhoneNumber", () => {
  it("pays dollars to the person behind the number and says where to look", async () => {
    expect(await pay({ note: "Lunch, thanks" })).toEqual({
      status: "paid",
      hash: HASH,
      explorerUrl: `https://stellar.expert/explorer/testnet/tx/${HASH}`,
      record: recordOf({
        claimedAt: expect.any(String) as string,
        ownerSince: expect.any(String) as string,
        expiresAt: expect.any(String) as string,
        markSince: expect.any(String) as string,
      }),
      amount: "5",
    });
    const usdc = TESTNET_DEPLOYMENT.assets.find((a) => a.code === "USDC")!;
    expect(prepare).toHaveBeenCalledWith(
      expect.objectContaining({
        to: owner,
        assetId: usdc.contractId,
        amount: "5",
        note: "Lunch, thanks",
        acceptNewOwner: false,
        worth: undefined,
      }),
    );
  });

  it("has Stellar hold the payment against whoever vouches for that number, by the rule", async () => {
    const { attester, telegram } = TESTNET_DEPLOYMENT;
    const contract = telegram!.contractId;
    const foreign = Keypair.random().publicKey();
    // Whatever a record says about its attester, it does not change whom the payment names.
    const said = [undefined, attester, contract, foreign];
    for (const by of said) {
      found(recordOf({ attester: by }));
      await pay();
      expect(prepare).toHaveBeenLastCalledWith(expect.objectContaining({ attester }));
      // A real number: the contract that has seen Telegram's signature.
      found(recordOf({ attester: by }), REAL);
      await pay({ number: REAL });
      expect(prepare).toHaveBeenLastCalledWith(expect.objectContaining({ attester: contract }));
      // An app that goes by a word of its own does so for every number.
      await pay({ number: REAL, deployment: { ...TESTNET_DEPLOYMENT, attester: foreign } });
      expect(prepare).toHaveBeenLastCalledWith(expect.objectContaining({ attester: foreign }));
    }
    expect(prepare).toHaveBeenCalledTimes(3 * said.length);
  });

  it("works a price in dollars out in XLM, and has Stellar hold the payment against it", async () => {
    await pay({ amount: undefined, dollars: "5", asset: "XLM" });
    expect(prepare).toHaveBeenLastCalledWith(
      expect.objectContaining({ amount: "50", worth: { dollars: "5", maxOffPercent: 1 } }),
    );
    price.mockResolvedValue(null);
    expect(await pay({ amount: undefined, dollars: "5", asset: "XLM" })).toMatchObject({
      status: "not_paid",
      reason: "no_rate",
    });
  });

  it("without a question to the payer, pays only who needs none", async () => {
    // New to the payer, but linked long ago: nothing to ask.
    expect(await pay()).toMatchObject({ status: "paid" });
    // The same person as last time, who has just changed wallets themselves: fine as well.
    found(recordOf({ owner: payer.publicKey(), ownerSince: daysAgo(1) }));
    expect(await pay({ known: { mark: 7, owner } })).toMatchObject({ reason: "new_owner" });
    found(recordOf({ ownerSince: daysAgo(1) }));
    expect(await pay({ known: { mark: 7, owner } })).toMatchObject({ status: "paid" });
    // Linked yesterday and never seen before.
    expect(await pay()).toMatchObject({ status: "not_paid", reason: "new_owner" });
    // Somebody else has the number now.
    found();
    expect(await pay({ known: { mark: 8, owner } })).toMatchObject({
      status: "not_paid",
      reason: "person_changed",
    });
  });

  it("asks the payer with everything they should see, and stops when they say no", async () => {
    found(recordOf({ ownerSince: daysAgo(1) }));
    const confirm = vi.fn(() => true);
    expect(await pay({ confirm, known: { mark: 8, owner } })).toMatchObject({ status: "paid" });
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        number: NUMBER,
        person: "someone_else",
        newWallet: true,
        amount: "5",
        asset: "USDC",
      }),
    );
    // They said yes to a new wallet, so the contract is told so.
    expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ acceptNewOwner: true }));

    prepare.mockClear();
    expect(await pay({ confirm: async () => false })).toMatchObject({ reason: "declined" });
    expect(prepare).not.toHaveBeenCalled();
  });

  it("refuses what cannot be paid before it asks anybody", async () => {
    for (const [over, reason] of [
      [{ amount: "0" }, "invalid_amount"],
      [{ amount: "1,5" }, "invalid_amount"],
      [{ amount: undefined }, "invalid_amount"],
      [{ dollars: "5" }, "invalid_amount"], // both at once
      [{ asset: "DOGE" }, "unknown_asset"],
      [{ note: "ğ".repeat(33) }, "note_too_long"],
    ] as const) {
      expect(await pay(over)).toMatchObject({ status: "not_paid", reason });
    }
    expect(prepare).not.toHaveBeenCalled();
  });

  it("passes on why a number cannot be paid, with a sentence about it", async () => {
    for (const [status, reason] of [
      ["none", "not_found"],
      ["conflict", "conflict"],
      ["invalid", "invalid_number"],
    ] as const) {
      resolve.mockResolvedValue({ status, path: "blind" });
      const result = await pay();
      expect(result).toMatchObject({ status: "not_paid", reason });
      expect(result.status === "not_paid" && result.message.length).toBeGreaterThan(20);
    }
    resolve.mockResolvedValue({ status: "rate_limited", retryAfter: 9 });
    expect(await pay()).toMatchObject({ reason: "rate_limited" });
  });

  it("uses a wallet's answer only when it is this payment, signed by the payer", async () => {
    const stranger = Keypair.random();
    const answers: WalletSignTransaction[] = [
      async (xdr) => ({ signedTxXdr: xdr }), // unsigned
      async (xdr, { networkPassphrase }) => {
        const tx = TransactionBuilder.fromXdr(xdr, networkPassphrase) as Transaction;
        tx.sign(stranger);
        return tx.toXDR();
      },
      async () => {
        const other = someTransaction();
        other.sign(payer);
        return new TransactionBuilder(new Account(payer.publicKey(), "99"), {
          fee: BASE_FEE,
          networkPassphrase: Networks.TESTNET,
        })
          .addOperation(
            Operation.payment({
              destination: stranger.publicKey(),
              asset: Asset.native(),
              amount: "1",
            }),
          )
          .setTimeout(60)
          .build()
          .toXDR();
      },
      async () => Promise.reject(new Error("the person said no")),
    ];
    for (const signTransaction of answers) {
      expect(await pay({ signTransaction })).toMatchObject({ reason: "declined" });
    }
    expect(submit).not.toHaveBeenCalled();
    // The older shape, a plain string, is fine.
    const plain: WalletSignTransaction = async (xdr, opts) => {
      const answer = await wallet(xdr, opts);
      return typeof answer === "string" ? answer : answer.signedTxXdr;
    };
    expect(await pay({ signTransaction: plain })).toMatchObject({ status: "paid" });
  });

  it("never calls a payment failed while nobody knows how it ended", async () => {
    submit.mockRejectedValue(new MergenError("timeout", null, HASH));
    expect(await pay()).toMatchObject({ status: "unknown", hash: HASH });
    submit.mockRejectedValue(new MergenError("failed", null, HASH));
    expect(await pay()).toMatchObject({ status: "not_paid", reason: "failed", hash: HASH });
    prepare.mockRejectedValue(new MergenError("recipient_changed", 122));
    expect(await pay()).toMatchObject({ status: "not_paid", reason: "recipient_changed" });
  });
});
