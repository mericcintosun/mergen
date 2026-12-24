import { bytesToHex } from "@mergenpay/core";
import type { DirectoryErrorReason, ResolveResult } from "@mergenpay/sdk";
import { Networks, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LookupResult, OutcomeKind, SendFailure, State } from "../machine";
import type { Currency } from "../money";
import {
  DAY,
  NOW,
  OWN,
  PASSKEY,
  PRACTICE,
  REAL,
  TELEGRAM,
  TEST,
  THEIRS,
  addressOf,
  config,
  deferred,
  found,
  foundInfo,
  hashOf,
  iso,
  keys,
  linkedState,
  lookedUp,
  practising,
  refusal,
  run,
  setup,
  signedBy,
  transactionOf,
  trayOf,
  txHref,
  watch,
  type World,
} from "../test-kit";
import { clearGuestKeys, setGuestKeys } from "../wallets/key-vault";
import type { Wallet } from "../wallets/types";

beforeEach(() => setGuestKeys(keys));

const IDENTIFIER = "c".repeat(64);
const FRIENDS = addressOf("stranger");

interface Payment {
  from?: Wallet;
  currency?: Currency;
  note?: string;
  /** When the number came to the wallet it leads to. */
  since?: number;
  /** The number that is paid: OWN, which is made up, or REAL, which stands for a person's own. */
  number?: string;
  /** Whose word the record that was found names, if it names any. */
  attester?: string;
}

/** Pay, with the American number that stands for a person's own typed in and looked up. */
function lookedUpReal(state: State, result: LookupResult): State {
  const entered = run(
    state,
    { type: "TAB_CHANGED", tab: "pay" },
    { type: "ENTRY_PASTED", country: "US", national: REAL.slice(2) },
  );
  return run(entered, { type: "LOOKUP_RESULT", seq: entered.pay.seq, result, at: NOW });
}

/** The app with 5 dollars for a number confirmed, which leads to a friend's wallet. */
function confirmed(payment: Payment = {}, world: World = {}) {
  const { from = TEST, currency = "USDC", note = "", since = NOW - 30 * DAY } = payment;
  const { number = OWN, attester } = payment;
  const result = foundInfo({ owner: FRIENDS, ownerSince: iso(since), attester }, number);
  const linked = linkedState(from);
  let state = run(
    number === OWN ? lookedUp(linked, result) : lookedUpReal(linked, result),
    { type: "RATES_READ", rates: { at: iso(NOW), dollarsPer: { XLM: 0.1 } } },
    { type: "AMOUNT_CHANGED", amount: 5 },
    { type: "CURRENCY_CHOSEN", currency },
    { type: "NOTE_CHANGED", note },
  );
  if (from.kind === "own") {
    const wallet = { id: from.id, name: from.name, address: from.address };
    state = run(
      state,
      { type: "WALLET_ASK_STARTED", wallet },
      { type: "WALLET_CONNECTED", wallet, purpose: "pay" },
    );
  }
  state = run(state, { type: "REVIEW", now: NOW }, { type: "SEND_CONFIRMED" });
  return setup({
    ...world,
    state,
    sdk: { resolvePhone: async () => found({ owner: FRIENDS }), ...world.sdk },
  });
}

const failure = (state: State) => trayOf(state, "failed");
const refuse =
  (reason: DirectoryErrorReason, hash: string | null = null) =>
  () =>
    Promise.reject(refusal(reason, hash));

describe("sending dollars from our test wallet", () => {
  it("has Stellar check the link inside the payment, and shows the receipt", async () => {
    const app = confirmed({ note: " Lunch " });
    await app.effects.send();
    expect(app.sdk.prepareCheckedPayment).toHaveBeenCalledExactlyOnceWith({
      rpcUrl: config.directory.rpcUrl,
      attester: config.directory.attester,
      payContractId: config.pay.payContractId,
      identifier: IDENTIFIER,
      from: addressOf("payer"),
      to: FRIENDS,
      assetId: "C-USDC",
      amount: "5",
      note: "Lunch",
      acceptNewOwner: false,
      validForSeconds: 120,
    });
    const [rpcUrl, tx] = vi.mocked(app.sdk.submitSigned).mock.calls[0]!;
    expect(rpcUrl).toBe(config.directory.rpcUrl);
    expect(keys.payer.verify(tx.hash(), tx.signatures[0]!.signature)).toBe(true);
    expect(trayOf(app.state(), "receipt")).toMatchObject({
      hash: hashOf("6"),
      href: txHref(hashOf("6")),
      note: "Lunch",
    });
    expect(app.state().activity[0]).toMatchObject({ kind: "sent", number: OWN, note: "Lunch" });
    // Nothing of this needs the code that talks to wallets.
    expect(app.loadWallets).not.toHaveBeenCalled();
  });

  it("goes by the word of the contract when the number is somebody's own", async () => {
    const app = confirmed({ number: REAL, attester: TELEGRAM });
    expect(trayOf(app.state(), "sending").recipient.e164).toBe(REAL);
    await app.effects.send();
    expect(app.sdk.prepareCheckedPayment).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ attester: TELEGRAM, identifier: IDENTIFIER, to: FRIENDS }),
    );
    expect(app.state().pay.tray.kind).toBe("receipt");
  });

  it("works out from the number whose word counts, whatever the record says", async () => {
    // A server could answer with an attester of its own, who vouches for a wallet of its own.
    // Stellar would then hold the payment against that one, and let it through.
    const ours = config.directory.attester;
    const cases: Array<[number: string, said: string | undefined, named: string]> = [
      [OWN, undefined, ours],
      [OWN, "G-SOMEBODY-ELSE", ours],
      [OWN, TELEGRAM, ours],
      [REAL, undefined, TELEGRAM],
      [REAL, "G-SOMEBODY-ELSE", TELEGRAM],
      [REAL, ours, TELEGRAM],
    ];
    for (const [number, attester, named] of cases) {
      const app = confirmed({ number, attester });
      await app.effects.send();
      expect(
        app.sdk.prepareCheckedPayment,
        `${number} ${attester}`,
      ).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ attester: named, identifier: IDENTIFIER, to: FRIENDS }),
      );
    }
  });

  it("pays a practice number by the practice contract, and nobody else by it", async () => {
    const ours = config.directory.attester;
    // REAL is one of the practice numbers, wherever a practice contract is named.
    const cases: Array<[number: string, said: string | undefined, named: string]> = [
      [REAL, PRACTICE, PRACTICE],
      [REAL, TELEGRAM, PRACTICE],
      [REAL, ours, PRACTICE],
      [OWN, PRACTICE, ours],
      [OWN, undefined, ours],
    ];
    for (const [number, attester, named] of cases) {
      const app = confirmed({ number, attester }, { config: practising });
      expect(trayOf(app.state(), "sending").recipient.e164).toBe(number);
      await app.effects.send();
      expect(
        app.sdk.prepareCheckedPayment,
        `${number} ${attester}`,
      ).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ attester: named, identifier: IDENTIFIER, to: FRIENDS }),
      );
    }
  });

  it("accepts a new owner only when the confirm step has shown one", async () => {
    const app = confirmed({ since: NOW - DAY });
    expect(trayOf(app.state(), "sending").isNew).toBe(true);
    await app.effects.send();
    expect(app.sdk.prepareCheckedPayment).toHaveBeenCalledWith(
      expect.objectContaining({ acceptNewOwner: true }),
    );
  });

  it("waits for the wallet to be made, and then goes on by itself", async () => {
    clearGuestKeys();
    const app = confirmed();
    const fresh = {
      ...app.state(),
      guest: { phase: "idle", owner: null, payer: null, dollars: null },
    };
    const early = setup({ state: fresh as State, sdk: { resolvePhone: async () => found() } });
    await early.effects.send();
    expect(early.sdk.createGuestKeys).toHaveBeenCalledTimes(1);
    expect(early.state().pay.tray.kind).toBe("receipt");
  });

  it("sends nothing when the wallet could not be made, or has no dollars", async () => {
    clearGuestKeys();
    const broken = confirmed({}, { sdk: { createGuestKeys: refuse("unavailable") } });
    await broken.effects.send();
    expect(failure(broken.state())).toMatchObject({ reason: "refused", unknown: false });

    const { owner, payer } = keys;
    const broke = confirmed(
      {},
      {
        sdk: {
          createGuestKeys: async () => ({ owner, payer, fundingHash: hashOf("0"), dollars: false }),
        },
      },
    );
    broke.dispatch({ type: "SEND_STAGE", stage: "wallet" });
    await broke.effects.send();
    expect(failure(broke.state())).toMatchObject({ reason: "no_dollars", unknown: false });
    for (const app of [broken, broke]) {
      expect(app.sdk.prepareCheckedPayment).not.toHaveBeenCalled();
    }
  });
});

describe("sending XLM", () => {
  it("has Stellar check that it is still worth the dollars that were typed", async () => {
    const app = confirmed({ currency: "XLM" });
    await app.effects.send();
    expect(app.sdk.prepareCheckedPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        assetId: "C-XLM",
        amount: "50.00",
        worth: { dollars: "5", maxOffPercent: 1 },
      }),
    );
    expect(app.state().activity[0]).toMatchObject({
      money: { dollars: 5, currency: "XLM", amount: "50.00" },
    });
  });

  it("works the amount out again from a new rate after the price moved", async () => {
    const fetchRates = async () => ({ at: iso(NOW), dollarsPer: { XLM: 0.2 } });
    const app = confirmed(
      { currency: "XLM" },
      { sdk: { fetchRates, prepareCheckedPayment: refuse("rate_moved") } },
    );
    await app.effects.send();
    expect(failure(app.state())).toMatchObject({ reason: "rate_moved", unknown: false });

    // "Try again" closes the tray. The next confirm step must not show the old amount, or
    // Stellar refuses it again, until the rates are read a few minutes later.
    await vi.waitFor(() => expect(app.sdk.fetchRates).toHaveBeenCalled());
    await vi.waitFor(() => expect(app.state().rates?.dollarsPer.XLM).toBe(0.2));
    app.dispatch({ type: "TRAY_CLOSED" });
    app.dispatch({ type: "REVIEW", now: NOW });
    expect(trayOf(app.state(), "confirm").money).toMatchObject({ dollars: 5, amount: "25.00" });
  });
});

describe("sending from a wallet that the person has to approve with", () => {
  it("asks the one that opens with a passkey once, and gives it more time", async () => {
    const app = confirmed({ from: PASSKEY });
    const stages = watch(app.store, ({ pay: { tray } }) =>
      "stage" in tray ? tray.stage : tray.kind,
    );
    await app.effects.send();
    expect(stages).toEqual(["signing", "receipt"]);
    expect(app.passkeys.sign).toHaveBeenCalledTimes(1);
    expect(app.sdk.prepareCheckedPayment).toHaveBeenCalledWith(
      expect.objectContaining({ from: PASSKEY.address, validForSeconds: 240 }),
    );
    expect(app.sdk.checkPayerFunds).toHaveBeenCalledWith({
      horizon: expect.anything(),
      account: PASSKEY.address,
      amount: "5",
      asset: config.pay.assets[1],
      feeStroops: 1_000_000n,
    });
    expect(app.loadWallets).not.toHaveBeenCalled();
  });

  it("submits the payment that was built here, with their signature on it", async () => {
    const app = confirmed({ from: THEIRS });
    await app.effects.send();
    const [, tx] = vi.mocked(app.sdk.submitSigned).mock.calls[0]!;
    expect(keys.own.verify(tx.hash(), tx.signatures[0]!.signature)).toBe(true);
    expect(tx).toBe(await vi.mocked(app.sdk.prepareCheckedPayment).mock.results[0]!.value);
    expect(app.state().pay.tray.kind).toBe("receipt");
  });

  it("does not ask for an approval that could not be used", async () => {
    const cases: Array<[World, SendFailure]> = [
      [{ wallets: { network: async () => Networks.PUBLIC } }, "wrong_network"],
      [{ sdk: { checkPayerFunds: async () => "no_account" } }, "no_funds"],
      [{ sdk: { checkPayerFunds: async () => "not_enough" } }, "not_enough"],
    ];
    for (const [world, reason] of cases) {
      const app = confirmed({ from: THEIRS }, world);
      await app.effects.send();
      expect(failure(app.state())).toMatchObject({ reason, unknown: false });
      expect(app.kit.sign).not.toHaveBeenCalled();
    }
    // A wallet that cannot say which network it is on is asked, and its answer is checked.
    const silent = confirmed({ from: THEIRS }, { wallets: { network: async () => null } });
    await silent.effects.send();
    expect(silent.state().pay.tray.kind).toBe("receipt");
  });

  it("sends nothing without a good approval, and says what was wrong with it", async () => {
    const other = async () => signedBy(keys.own, (await transactionOf(FRIENDS)).toXdr());
    const forPublic = async (_id: string, text: string) => {
      const tx = TransactionBuilder.fromXdr(text, Networks.PUBLIC) as Transaction;
      tx.sign(keys.own);
      return tx.toXdr();
    };
    const cases: Array<[World["wallets"], SendFailure]> = [
      // Also when the wallet could not say before that it is on another network.
      [{ network: async () => null, sign: forPublic }, "wrong_network"],
      [{ sign: () => Promise.reject({ code: -4 }) }, "cancelled"],
      [{ sign: () => Promise.reject(new Error("timed out")) }, "no_answer"],
      [{ sign: (_id, xdr) => signedBy(keys.stranger, xdr) }, "other_account"],
      [{ sign: other }, "changed"],
      [{ sign: async (_id, xdr) => xdr }, "wallet_failed"],
    ];
    for (const [wallets, reason] of cases) {
      const app = confirmed({ from: THEIRS }, { wallets });
      await app.effects.send();
      expect(failure(app.state())).toMatchObject({ reason, unknown: false, href: null });
      expect(app.sdk.submitSigned).not.toHaveBeenCalled();
    }
    const closed = confirmed({ from: PASSKEY }, { passkeys: { sign: async () => "cancelled" } });
    await closed.effects.send();
    expect(failure(closed.state()).reason).toBe("cancelled");
    expect(closed.sdk.submitSigned).not.toHaveBeenCalled();
  });

  it("never submits an approval that comes after the person stopped waiting", async () => {
    const answer = deferred<string>();
    const app = confirmed({ from: THEIRS });
    vi.mocked(app.kit.sign).mockReturnValueOnce(answer.promise);
    const sent = app.effects.send();
    await vi.waitFor(() => expect(app.kit.sign).toHaveBeenCalled());
    app.effects.stopWaiting();
    expect(failure(app.state())).toMatchObject({ reason: "stopped", unknown: false });

    const stopped = app.state();
    const [, xdr] = vi.mocked(app.kit.sign).mock.calls[0]!;
    answer.resolve(await signedBy(keys.own, xdr));
    await sent;
    expect(app.state()).toBe(stopped);
    expect(app.sdk.submitSigned).not.toHaveBeenCalled();

    // The next try is a payment of its own, and one payment is all that goes out.
    app.dispatch({ type: "SEND_RETRY" });
    await app.effects.send();
    expect(app.state().pay.tray.kind).toBe("receipt");
    expect(app.sdk.submitSigned).toHaveBeenCalledTimes(1);
  });

  it("can be stopped only while the wallet is being asked", async () => {
    const result = deferred<{ hash: string }>();
    const app = confirmed({ from: THEIRS }, { sdk: { submitSigned: () => result.promise } });
    const sent = app.effects.send();
    await vi.waitFor(() => expect(app.sdk.submitSigned).toHaveBeenCalled());
    const before = app.state();
    app.effects.stopWaiting();
    expect(app.state()).toBe(before);
    result.resolve({ hash: hashOf("6") });
    await sent;
    expect(app.state().pay.tray.kind).toBe("receipt");
  });
});

describe("a payment that Stellar does not take", () => {
  it("says why, when the reason is not who is being paid", async () => {
    const cases: Array<[DirectoryErrorReason, SendFailure]> = [
      ["no_line", "no_line"],
      ["not_enough", "not_enough"],
      ["rate_moved", "rate_moved"],
      ["no_rate", "rate_moved"],
      ["rejected", "refused"],
      ["unavailable", "refused"],
      ["fee_too_high", "refused"],
    ];
    for (const [answer, reason] of cases) {
      const app = confirmed({}, { sdk: { prepareCheckedPayment: refuse(answer) } });
      await app.effects.send();
      expect(failure(app.state()), answer).toMatchObject({ reason, code: answer, unknown: false });
      expect(app.sdk.submitSigned).not.toHaveBeenCalled();
      expect(app.state().activity.map((item) => item.kind)).toEqual(["linked"]);
    }
  });

  it("looks the number up again when the link is not what was confirmed", async () => {
    const now: Array<[DirectoryErrorReason, ResolveResult, OutcomeKind]> = [
      ["not_found", { status: "none", path: "blind" }, "none"],
      ["expired", { status: "expired", path: "blind", expiredAt: iso(NOW) }, "expired"],
      ["recipient_changed", found({ owner: addressOf("own") }), "moved"],
      ["new_owner", found({ owner: FRIENDS, ownerSince: iso(NOW) }), "moved"],
      // The same wallet, and somebody else's word for it: the person did not confirm that.
      ["not_found", found({ owner: FRIENDS, attester: TELEGRAM }), "moved"],
      ["not_found", { status: "unavailable" }, "unavailable"],
    ];
    for (const [answer, result, outcome] of now) {
      const app = confirmed(
        {},
        { sdk: { prepareCheckedPayment: refuse(answer), resolvePhone: async () => result } },
      );
      await app.effects.send();
      expect(trayOf(app.state(), "outcome").outcome, answer).toBe(outcome);
      expect(app.state().pay.lookup).toMatchObject({ result: { status: result.status } });
      expect(app.sdk.submitSigned).not.toHaveBeenCalled();
    }
  });

  it("is simply refused when the number still leads to the same wallet", async () => {
    const app = confirmed({}, { sdk: { prepareCheckedPayment: refuse("recipient_changed") } });
    await app.effects.send();
    expect(failure(app.state())).toMatchObject({ reason: "refused", code: "recipient_changed" });
  });

  it("finds out as well when the link changed after the payment was built", async () => {
    const app = confirmed(
      {},
      {
        sdk: {
          submitSigned: refuse("failed", hashOf("f")),
          resolvePhone: async () => ({ status: "none", path: "blind" }),
        },
      },
    );
    await app.effects.send();
    expect(trayOf(app.state(), "outcome").outcome).toBe("none");
    expect(app.state().activity.map((item) => item.kind)).toEqual(["linked"]);
  });

  it("is never sent again by itself", async () => {
    const app = confirmed({}, { sdk: { submitSigned: refuse("not_included") } });
    await app.effects.send();
    await app.effects.send();
    expect(app.sdk.submitSigned).toHaveBeenCalledTimes(1);
    expect(failure(app.state())).toMatchObject({ reason: "refused", unknown: false });

    vi.mocked(app.sdk.submitSigned).mockResolvedValueOnce({ hash: hashOf("6") });
    app.dispatch({ type: "SEND_RETRY" });
    await app.effects.send();
    expect(app.sdk.submitSigned).toHaveBeenCalledTimes(2);
    expect(app.state().pay.tray.kind).toBe("receipt");
  });
});

describe("a payment whose end nobody knows", () => {
  it("is never called unsent, and can be looked up", async () => {
    for (const submitSigned of [
      refuse("timeout", hashOf("e")),
      () => Promise.reject(new TypeError("fetch failed")),
    ]) {
      const app = confirmed({ note: "Lunch" }, { sdk: { submitSigned } });
      await app.effects.send();
      const [, tx] = vi.mocked(app.sdk.submitSigned).mock.calls[0]!;
      const href = txHref(bytesToHex(tx.hash()));
      expect(failure(app.state())).toMatchObject({ unknown: true, href });
      expect(app.state().activity[0]).toMatchObject({
        kind: "unconfirmed",
        number: OWN,
        note: "Lunch",
        href,
      });
      await app.effects.send();
      expect(app.sdk.submitSigned).toHaveBeenCalledTimes(1);
    }
  });

  it("is not called unknown when it was never sent", async () => {
    const checkPayerFunds = () => Promise.reject(new Error("offline"));
    const app = confirmed({ from: PASSKEY }, { sdk: { checkPayerFunds } });
    await app.effects.send();
    expect(failure(app.state())).toMatchObject({ reason: "refused", unknown: false });
    expect(app.sdk.prepareCheckedPayment).not.toHaveBeenCalled();
  });
});

describe("after a payment went through", () => {
  it("remembers who was paid, sealed for the next visit, and reads the balance", async () => {
    const app = confirmed({ from: PASSKEY });
    await app.effects.send();
    const people = { [IDENTIFIER]: { mark: 40_217, owner: FRIENDS } };
    expect(app.state().people).toEqual(people);
    expect(app.passkeys.remember).toHaveBeenLastCalledWith({
      number: { e164: OWN, identifier: IDENTIFIER, source: "demo" },
      people,
    });
    await vi.waitFor(() => expect(app.state().balance).toEqual({ USDC: 20, XLM: 100 }));
  });

  it("remembers it for this visit only when no wallet here could keep it", async () => {
    const app = confirmed();
    await app.effects.send();
    expect(app.state().people[IDENTIFIER]).toBeDefined();
    expect(app.passkeys.remember).not.toHaveBeenCalled();
  });

  it("does not fail because the note about it could not be kept", async () => {
    const remember = () => Promise.reject(new Error("storage is full"));
    const app = confirmed({ from: PASSKEY }, { passkeys: { remember } });
    await app.effects.send();
    expect(app.state().pay.tray.kind).toBe("receipt");
  });
});

describe("one press, one payment", () => {
  it("sends once, however often the button is pressed", async () => {
    const app = confirmed();
    await Promise.all([app.effects.send(), app.effects.send(), app.effects.send()]);
    expect(app.sdk.submitSigned).toHaveBeenCalledTimes(1);
    await app.effects.send();
    expect(app.sdk.submitSigned).toHaveBeenCalledTimes(1);
  });

  it("sends nothing that was not confirmed", async () => {
    const state = run(lookedUp(linkedState()), { type: "REVIEW", now: NOW });
    const app = setup({ state });
    const before = app.state();
    await app.effects.send();
    expect(app.sdk.prepareCheckedPayment).not.toHaveBeenCalled();
    expect(app.state()).toBe(before);
  });
});
