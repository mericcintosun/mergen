import { Keypair } from "@stellar/stellar-sdk";
import type { ClaimResult } from "@mergenpay/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SetupFailure } from "../machine";
import {
  FRIEND,
  OWN,
  PASSKEY,
  REAL,
  THEIRS,
  deferred,
  demoPlace,
  hashOf,
  keys,
  linkedTo,
  mineOf,
  ownPlace,
  setup,
  setupAt,
  signedBy,
  start,
  txHref,
  type App,
  type World,
} from "../test-kit";
import { clearGuestKeys } from "../wallets/key-vault";

beforeEach(clearGuestKeys);
afterEach(() => vi.useRealTimers());

const tryAgain = async (app: App) => {
  app.dispatch({ type: "SETUP_RETRY" });
  await app.effects.setUp();
};

describe("leaving while a wallet is being asked", () => {
  it("drops its late answer, and the next try is not held up by it", async () => {
    const first = deferred<string>();
    const app = setup();
    vi.mocked(app.kit.sign).mockReturnValueOnce(first.promise);
    const asked = start(app, "own", "demo", THEIRS);
    await vi.waitFor(() => expect(setupAt(app.state())).toBe("approve"));

    app.effects.stopChange();
    expect(setupAt(app.state())).toBe("stopped");

    const left = app.state();
    const [, xdr] = vi.mocked(app.kit.sign).mock.calls[0]!;
    first.resolve(await signedBy(keys.own, xdr));
    await asked;
    expect(app.state()).toBe(left);

    await tryAgain(app);
    expect(app.state().mine.kind).toBe("linked");
    expect(app.state().activity).toHaveLength(1);
  });

  it("is possible only while the wallet is being asked", async () => {
    const offer = deferred<ClaimResult>();
    const app = setup({ sdk: { claimDemoNumber: () => offer.promise } });
    const asked = start(app, "own", "demo", THEIRS);
    await vi.waitFor(() => expect(setupAt(app.state())).toBe("number"));
    const before = app.state();
    app.effects.stopChange();
    expect(app.state()).toBe(before);
    offer.resolve({ ok: false, error: "unavailable" });
    await asked;
    expect(setupAt(app.state())).toBe("unavailable");
  });
});

describe("what can go wrong", () => {
  it("says why no number was linked", async () => {
    const answers: Array<[Extract<ClaimResult, { ok: false }>["error"], SetupFailure]> = [
      ["pool_exhausted", "pool_exhausted"],
      ["taken", "taken"],
      ["not_proven", "not_proven"],
      ["not_a_phone", "not_a_phone"],
      ["bad_signature", "bad_signature"],
      ["bad_voucher", "unavailable"],
      ["unavailable", "unavailable"],
      ["low_reserve", "low_funds"],
    ];
    for (const [error, reason] of answers) {
      const claimDemoNumber = async () => ({ ok: false, error }) as ClaimResult;
      const app = setup({ sdk: { claimDemoNumber } });
      await start(app, "passkey");
      expect(setupAt(app.state()), error).toBe(reason);
    }
    const thrown = setup({ sdk: { claimDemoNumber: () => Promise.reject(new Error("offline")) } });
    await start(thrown, "passkey");
    expect(setupAt(thrown.state())).toBe("unavailable");
  });

  it("says how long to wait after too many tries", async () => {
    const app = setup({
      now: () => 1_000,
      sdk: { claimDemoNumber: async () => ({ ok: false, error: "rate_limited", retryAfter: 60 }) },
    });
    await start(app, "passkey");
    expect(mineOf(app.state(), "setup").error).toEqual({
      reason: "rate_limited",
      retryUntil: 61_000,
    });
  });

  it("says why there is no wallet, in the words for a passkey", async () => {
    for (const reason of ["cancelled", "unsupported", "not_found", "failed"] as const) {
      const app = setup({ passkeys: { make: async () => ({ ok: false, reason }) } });
      await start(app, "passkey");
      expect(app.state().mine).toMatchObject({
        wallet: null,
        error: { reason: `passkey_${reason}` },
      });
      expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    }
  });

  it("asks for no number without the money that the link costs", async () => {
    const cases: Array<[World["sdk"], SetupFailure]> = [
      [{ checkPayerFunds: async () => "no_account", fundAccount: async () => false }, "no_money"],
      [{ checkPayerFunds: async () => "not_enough" }, "low_funds"],
      [{ checkPayerFunds: () => Promise.reject(new Error("offline")) }, "unavailable"],
    ];
    for (const [sdk, reason] of cases) {
      // A person's own wallet may have an account already, so it is asked about first.
      const app = setup({ sdk });
      await start(app, "own", "demo", THEIRS);
      expect(setupAt(app.state())).toBe(reason);
      expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    }
    // A wallet made just now has none: it goes to the faucet unasked, and stops without money.
    const made = setup({ sdk: { fundAccount: async () => false } });
    await start(made, "passkey");
    expect(setupAt(made.state())).toBe("no_money");
    expect(made.sdk.checkPayerFunds).not.toHaveBeenCalled();
    expect(made.sdk.claimDemoNumber).not.toHaveBeenCalled();
  });

  it("keeps the wallet that was made for the next try", async () => {
    const app = setup();
    vi.mocked(app.sdk.claimDemoNumber).mockResolvedValueOnce({ ok: false, error: "unavailable" });
    await start(app, "passkey");
    expect(app.state().mine).toMatchObject({ wallet: PASSKEY, error: { reason: "unavailable" } });
    await tryAgain(app);
    expect(app.passkeys.make).toHaveBeenCalledTimes(1);
    expect(app.state().mine.kind).toBe("linked");
  });

  it("shows what is in a wallet that was made, when no number came to it", async () => {
    const app = setup();
    vi.mocked(app.sdk.claimDemoNumber).mockResolvedValueOnce({ ok: false, error: "unavailable" });
    await start(app, "passkey");
    expect(setupAt(app.state())).toBe("unavailable");
    // It has no test dollars, and none are on their way. "Back" shows this wallet.
    await vi.waitFor(() => expect(app.state().balance).toEqual({ USDC: 20, XLM: 100 }));
    app.dispatch({ type: "SETUP_LEFT" });
    await app.effects.readBalance();
    expect(app.sdk.readBalances).toHaveBeenCalledTimes(2);

    // The next try works, and the wallet gets its test dollars as ever.
    await start(app, "passkey");
    await vi.waitFor(() => expect(app.sdk.prepareTestDollars).toHaveBeenCalledTimes(1));
  });

  it("says that there is nothing in it when no test money came, and does not guess", async () => {
    const readBalances = async () => null;
    const made = setup({ sdk: { fundAccount: async () => false, readBalances } });
    await start(made, "passkey");
    expect(setupAt(made.state())).toBe("no_money");
    // Stellar does not know a wallet that never got any.
    await vi.waitFor(() => expect(made.state().balance).toEqual({ USDC: 0, XLM: 0 }));
    // The next try brings test money, and fails at the link.
    vi.mocked(made.sdk.fundAccount).mockResolvedValueOnce(true);
    vi.mocked(made.sdk.readBalances).mockResolvedValue({ XLM: "10000" });
    vi.mocked(made.sdk.claimDemoNumber).mockResolvedValueOnce({ ok: false, error: "unavailable" });
    await tryAgain(made);
    expect(setupAt(made.state())).toBe("unavailable");
    await vi.waitFor(() => expect(made.state().balance).toEqual({ USDC: 0, XLM: 10_000 }));

    // Of one that did, a server may not have heard yet. An empty place is better than a zero.
    const claimDemoNumber = async () => ({ ok: false, error: "unavailable" }) as ClaimResult;
    const paid = setup({ sdk: { claimDemoNumber, readBalances } });
    await start(paid, "passkey");
    await vi.waitFor(() => expect(paid.sdk.readBalances).toHaveBeenCalled());
    await paid.effects.readBalance();
    expect(paid.state().balance).toBeNull();
  });

  it("does the work once, however often the button is pressed", async () => {
    const app = setup();
    app.dispatch({ type: "SETUP_STARTED", how: "passkey" });
    await Promise.all([app.effects.setUp(), app.effects.setUp(), app.effects.setUp()]);
    expect(app.passkeys.make).toHaveBeenCalledTimes(1);
    expect(app.sdk.claimDemoNumber).toHaveBeenCalledTimes(1);
  });
});

describe("a link that was sent and never confirmed", () => {
  /** A wallet of its own for each test: what is not confirmed is remembered for the whole tab. */
  function unanswered(sdk: World["sdk"] = {}) {
    const address = Keypair.random().publicKey();
    const app = setup({ sdk, passkeys: { make: async () => ({ ok: true, value: { address } }) } });
    const lost: ClaimResult = {
      ok: false,
      error: "timeout",
      number: FRIEND,
      identifier: "d".repeat(64),
      hash: hashOf("9"),
    };
    vi.mocked(app.sdk.claimDemoNumber).mockResolvedValueOnce(lost);
    return { app, address };
  }

  it("is looked up before another number is asked for, and is there after all", async () => {
    const { app, address } = unanswered();
    await start(app, "passkey");
    expect(setupAt(app.state())).toBe("unconfirmed");

    vi.mocked(app.sdk.readDirectory).mockResolvedValueOnce(linkedTo(address, { mark: 7 }));
    await tryAgain(app);
    expect(app.sdk.readDirectory).toHaveBeenCalledWith("d".repeat(64), demoPlace());
    expect(app.sdk.claimDemoNumber).toHaveBeenCalledTimes(1);
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: FRIEND, record: { mark: 7, owner: address } },
    });
    expect(app.state().activity[0]).toMatchObject({ href: txHref(hashOf("9")) });
  });

  it("stays unconfirmed while Stellar cannot be asked, and no second number is taken", async () => {
    const { app, address } = unanswered({ readDirectory: async () => ({ status: "unavailable" }) });
    await start(app, "passkey");
    await tryAgain(app);
    await tryAgain(app);
    expect(setupAt(app.state())).toBe("unconfirmed");
    expect(app.sdk.claimDemoNumber).toHaveBeenCalledTimes(1);

    app.sdk.readDirectory = vi.fn(async () => linkedTo(address));
    const back = setup({
      state: app.state(),
      sdk: { readDirectory: async () => linkedTo(address) },
    });
    await tryAgain(back);
    expect(back.state().mine).toMatchObject({ kind: "linked", claim: { number: FRIEND } });
  });

  it("makes room for another number once Stellar says it never arrived", async () => {
    const { app } = unanswered();
    await start(app, "passkey");
    await tryAgain(app);
    expect(app.state().mine).toMatchObject({ kind: "linked", claim: { number: OWN } });
    expect(app.sdk.readDirectory).toHaveBeenCalledTimes(1);
  });

  it("is looked up as well after the person went back and started again", async () => {
    const { app, address } = unanswered({ readDirectory: async () => linkedTo(address) });
    await start(app, "passkey");
    app.dispatch({ type: "SETUP_LEFT" });
    await start(app, "passkey");
    expect(app.state().mine).toMatchObject({ kind: "linked", claim: { number: FRIEND } });
  });

  it("says nothing about another wallet", async () => {
    const { app } = unanswered();
    await start(app, "passkey");
    app.dispatch({ type: "SETUP_LEFT" });
    await start(app, "test");
    expect(app.sdk.readDirectory).not.toHaveBeenCalled();
    expect(app.state().mine).toMatchObject({ kind: "linked", claim: { number: OWN } });
    app.dispatch({ type: "START_OVER" });
    await start(app, "passkey"); // forgets it, for the tests after this one
  });

  it("is still the person's own number when a made-up one is asked for next", async () => {
    const { app, address } = unanswered({
      claimProvenNumber: async () => ({
        ok: false,
        error: "timeout",
        number: REAL,
        identifier: "d".repeat(64),
        hash: hashOf("9"),
      }),
      readDirectory: async () => linkedTo(address),
    });
    const first = start(app, "passkey", "telegram");
    await vi.waitFor(() => expect(mineOf(app.state(), "setup").proof).not.toBeNull());
    app.effects.answerProof("token");
    await first;
    app.dispatch({ type: "SETUP_LEFT" });
    await start(app, "passkey", "demo");
    expect(app.state().mine).toMatchObject({ claim: { number: REAL, source: "telegram" } });
    // It is looked up by the word that counts for it, which is not our number service's.
    expect(app.sdk.readDirectory).toHaveBeenCalledWith("d".repeat(64), ownPlace());
  });
});
