import { Keypair } from "@stellar/stellar-sdk";
import type { ClaimResult } from "@mergenpay/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SetupFailure } from "../machine";
import {
  FRIEND,
  OWN,
  PASSKEY,
  THEIRS,
  config,
  deferred,
  hashOf,
  keys,
  linkedTo,
  mineOf,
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
    expect(app.sdk.readDirectory).toHaveBeenCalledWith("d".repeat(64), config.directory);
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
        number: FRIEND,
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
    expect(app.state().mine).toMatchObject({ claim: { number: FRIEND, source: "telegram" } });
  });
});

describe("a phone number of the person's own", () => {
  const asking = async (world: World = {}) => {
    const app = setup(world);
    const done = start(app, "passkey", "telegram");
    await vi.waitFor(() => expect(mineOf(app.state(), "setup").proof).not.toBeNull());
    return { app, done };
  };

  it("is linked once Telegram has said that it is theirs", async () => {
    const { app, done } = await asking();
    expect(app.sdk.startNumberProof).toHaveBeenCalledWith({
      attesterUrl: config.attesterUrl,
      owner: PASSKEY.address,
    });
    expect(app.state().mine).toMatchObject({ proof: { clientId: "42", nonce: "nonce-1" } });

    app.effects.answerProof("token");
    await done;
    expect(app.sdk.claimProvenNumber).toHaveBeenCalledWith(
      expect.objectContaining({ nonce: "nonce-1", idToken: "token", directory: config.directory }),
    );
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: FRIEND, source: "telegram" },
    });
  });

  it("is not linked when the proof was not good enough", async () => {
    const { app, done } = await asking({
      sdk: { claimProvenNumber: async () => ({ ok: false, error: "not_proven" }) },
    });
    app.effects.answerProof("token");
    await done;
    expect(setupAt(app.state())).toBe("not_proven");
  });

  it("gives way to a made-up one when the person says so", async () => {
    const { app, done } = await asking();
    app.effects.answerProof(null);
    await done;
    expect(app.sdk.claimProvenNumber).not.toHaveBeenCalled();
    expect(app.state().mine).toMatchObject({ claim: { number: OWN, source: "demo" } });
  });

  it("is not swapped for a made-up one behind the person's back", async () => {
    const app = setup({ sdk: { startNumberProof: async () => null } });
    await start(app, "passkey", "telegram");
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    expect(setupAt(app.state())).toBe("unavailable");
  });

  it("drops an answer when nothing was asked", () => {
    const app = setup();
    expect(() => app.effects.answerProof("token")).not.toThrow();
    expect(app.state().mine).toEqual({ kind: "start" });
  });
});
