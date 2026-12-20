import { Networks, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APPROVE_TIMEOUT_MS } from "../effects";
import { SETTLE_TIMEOUT_MS } from "./number";
import { createInitialState, type SetupFailure } from "../machine";
import {
  OWN,
  PASSKEY,
  THEIRS,
  addressOf,
  config,
  deferred,
  hashOf,
  keys,
  mineOf,
  recordView,
  run,
  setup,
  setupAt,
  signedBy,
  start,
  transactionOf,
  txHref,
  watch,
  type App,
} from "../test-kit";
import { clearGuestKeys } from "../wallets/key-vault";

beforeEach(clearGuestKeys);
afterEach(() => vi.useRealTimers());

/** The wallet of the passkey, as the state has it once it is open. */
const PASSKEY_OPEN = { address: PASSKEY.address };

const tryAgain = async (app: App) => {
  app.dispatch({ type: "SETUP_RETRY" });
  await app.effects.setUp();
};

describe("a wallet that opens with a passkey", () => {
  it("is made, gets test money, then a number, and the two are linked", async () => {
    const app = setup();
    const stages = watch(app.store, setupAt);
    await start(app, "passkey");

    // Stellar has no account for a wallet made just now, so the faucet comes first, unasked.
    expect(app.sdk.checkPayerFunds).not.toHaveBeenCalled();
    expect(stages).toEqual([
      "wallet",
      "money",
      "number",
      "linking",
      "approve",
      "linking",
      "linked",
    ]);
    expect(app.sdk.fundAccount).toHaveBeenCalledWith({
      address: PASSKEY.address,
      horizonUrl: config.horizonUrl,
      friendbotUrl: config.friendbotUrl,
      fundProxyUrl: "/svc/attester/v1/dev/fund",
    });
    expect(app.sdk.claimDemoNumber).toHaveBeenCalledWith(
      expect.objectContaining({
        attesterUrl: config.attesterUrl,
        directory: config.directory,
        pay: config.pay,
        owner: expect.objectContaining({ address: PASSKEY.address }),
      }),
    );
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: OWN, source: "demo", wallet: PASSKEY, record: { mark: 40_217 } },
    });
    expect(app.state().activity[0]).toMatchObject({ kind: "linked", href: txHref(hashOf("1")) });
    // Nothing of this needs the code that talks to other wallets.
    expect(app.loadWallets).not.toHaveBeenCalled();
  });

  it("shows the number while the person is still being asked to approve", async () => {
    const asked = deferred<null>();
    const app = setup({ passkeys: { sign: () => asked.promise } });
    const done = start(app, "passkey");
    await vi.waitFor(() => expect(setupAt(app.state())).toBe("approve"));
    expect(app.state().mine).toMatchObject({ number: OWN, wallet: PASSKEY });
    asked.resolve(null);
    await done;
    expect(app.state().mine.kind).toBe("linked");
  });

  it("asks for no money when it has some", async () => {
    // Opened again: it was made, and got its test money, on an earlier visit.
    const opened = { type: "OPENED", address: PASSKEY.address, remembered: true } as const;
    const app = setup({ state: run(createInitialState(), opened) });
    const stages = watch(app.store, setupAt);
    await start(app, "passkey");
    expect(app.sdk.checkPayerFunds).toHaveBeenCalled();
    expect(stages).not.toContain("money");
    expect(app.sdk.fundAccount).not.toHaveBeenCalled();
  });

  it("is not made twice: the next number uses the one that is open", async () => {
    const app = setup();
    await start(app, "passkey");
    app.dispatch({ type: "START_OVER" });
    await start(app, "passkey");
    expect(app.passkeys.make).toHaveBeenCalledTimes(1);
    expect(app.state().mine).toMatchObject({ kind: "linked", claim: { wallet: PASSKEY } });
  });

  it("is told to remember its number", async () => {
    const app = setup();
    await start(app, "passkey");
    expect(app.passkeys.remember).toHaveBeenLastCalledWith({
      number: { e164: OWN, identifier: "c".repeat(64), source: "demo" },
      people: {},
    });
  });

  it("gets some test dollars right after the link, and its balance is read", async () => {
    const app = setup();
    await start(app, "passkey");
    await vi.waitFor(() => expect(app.state().balance).toEqual({ USDC: 20, XLM: 100 }));
    expect(app.sdk.prepareTestDollars).toHaveBeenCalledWith(
      expect.objectContaining({ account: PASSKEY.address, dollars: config.pay.assets[1] }),
    );
    const [, tx] = vi.mocked(app.sdk.submitPayment).mock.calls[0]!;
    expect(keys.passkey.verify(tx.hash(), tx.signatures[0]!.signature)).toBe(true);
  });

  it("keeps its number when there are no dollars to be had", async () => {
    const nobodySells = setup({ sdk: { prepareTestDollars: async () => null } });
    await start(nobodySells, "passkey");
    const failed = setup({
      sdk: { prepareTestDollars: () => Promise.reject(new Error("offline")) },
    });
    await start(failed, "passkey");
    for (const app of [nobodySells, failed]) {
      await vi.waitFor(() => expect(app.state().balance).not.toBeNull());
      expect(app.sdk.submitPayment).not.toHaveBeenCalled();
      expect(app.state().mine.kind).toBe("linked");
    }
  });

  it("shows no balance until its test dollars are settled, and then the one that stays", async () => {
    const funds = deferred<"ok">();
    const trade = deferred<void>();
    let holds = { XLM: "10000.0000000", USDC: "0.0000000" };
    const app = setup({
      sdk: {
        checkPayerFunds: () => funds.promise,
        readBalances: async () => holds,
        submitPayment: async () => {
          await trade.promise;
          return { hash: hashOf("5"), ledger: 1 };
        },
      },
    });
    const figures = watch(app.store, (state) => state.balance);

    // The wallet is there, with XLM only. The screen asks for its balance at every turn: when
    // the wallet is made, when the number is linked, and when a payment arrives.
    const done = start(app, "passkey");
    await vi.waitFor(() => expect(app.state().wallets.passkey).toEqual(PASSKEY_OPEN));
    await app.effects.readBalance();
    funds.resolve("ok");
    await done;
    await app.effects.readBalance();
    await vi.waitFor(() => expect(app.sdk.submitPayment).toHaveBeenCalledTimes(1));
    await app.effects.readBalance();
    expect(app.state().mine.kind).toBe("linked");
    expect(app.state().balance).toBeNull();
    expect(app.sdk.readBalances).not.toHaveBeenCalled();

    holds = { XLM: "9750.0000000", USDC: "552.5000000" };
    trade.resolve();
    await vi.waitFor(() => expect(app.state().balance).toEqual({ USDC: 552.5, XLM: 9750 }));
    expect(figures.filter((figure) => figure !== null)).toEqual([{ USDC: 552.5, XLM: 9750 }]);
    // From here on it is a wallet like any other.
    holds = { XLM: "9750.0000000", USDC: "553.5000000" };
    await app.effects.readBalance();
    expect(app.state().balance).toEqual({ USDC: 553.5, XLM: 9750 });
  });

  it("shows what it has when the test dollars never answer", async () => {
    vi.useFakeTimers();
    const app = setup({ sdk: { prepareTestDollars: () => new Promise<null>(() => {}) } });
    const done = start(app, "passkey");
    await vi.advanceTimersByTimeAsync(0);
    await done;
    await vi.advanceTimersByTimeAsync(SETTLE_TIMEOUT_MS - 1_000);
    await app.effects.readBalance();
    expect(app.state().mine.kind).toBe("linked");
    expect(app.state().balance).toBeNull();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(app.state().balance).toEqual({ USDC: 20, XLM: 100 });
  });

  it("shows its balance also when the test dollars did not come", async () => {
    const offline = () => Promise.reject(new Error("offline"));
    const asked = deferred<null>();
    const worlds = [
      { prepareTestDollars: async () => null },
      { prepareTestDollars: offline },
      { submitPayment: offline },
      { prepareTestDollars: () => asked.promise },
    ];
    for (const sdk of worlds) {
      const app = setup({ sdk });
      await start(app, "passkey");
      // Nothing is shown while it is still being tried, however it ends.
      await app.effects.readBalance();
      if (sdk === worlds.at(-1)) {
        expect(app.state().balance).toBeNull();
        asked.reject(new Error("offline"));
      }
      await vi.waitFor(() => expect(app.state().balance).toEqual({ USDC: 20, XLM: 100 }));
      expect(app.state().mine.kind).toBe("linked");
    }
  });

  it("shows its balance at once when it was not made just now", async () => {
    // Opened again: it had its test dollars on an earlier visit.
    const opened = { type: "OPENED", address: PASSKEY.address, remembered: true } as const;
    const app = setup({ state: run(createInitialState(), opened) });
    await app.effects.readBalance();
    expect(app.state().balance).toEqual({ USDC: 20, XLM: 100 });

    const trade = deferred<void>();
    vi.mocked(app.sdk.prepareTestDollars).mockImplementation(() => trade.promise.then(() => null));
    await start(app, "passkey");
    expect(app.state().balance).toBeNull();
    await app.effects.readBalance();
    expect(app.state().balance).toEqual({ USDC: 20, XLM: 100 });
    expect(app.passkeys.make).not.toHaveBeenCalled();
    expect(app.sdk.prepareTestDollars).not.toHaveBeenCalled();
  });
});

describe("a test wallet", () => {
  it("shows its balance at once, and so does a wallet the person already has", async () => {
    const ours = setup();
    await start(ours, "test");
    const theirs = setup();
    await start(theirs, "own", "demo", THEIRS);
    for (const app of [ours, theirs]) {
      expect(app.state().mine.kind).toBe("linked");
      await app.effects.readBalance();
      expect(app.state().balance).toEqual({ USDC: 20, XLM: 100 });
    }
  });

  it("is made in this tab, and asks nobody for anything", async () => {
    const app = setup();
    const stages = watch(app.store, setupAt);
    await start(app, "test");
    expect(stages).toEqual(["wallet", "number", "linking", "linked"]);
    expect(app.state().mine).toMatchObject({
      claim: { number: OWN, wallet: { kind: "test" }, record: { owner: addressOf("owner") } },
    });
    expect(app.passkeys.make).not.toHaveBeenCalled();
    expect(app.passkeys.remember).not.toHaveBeenCalled();
    expect(app.sdk.prepareTestDollars).not.toHaveBeenCalled();
    expect(app.loadWallets).not.toHaveBeenCalled();
  });

  it("keeps its keys out of the state", async () => {
    const app = setup();
    await start(app, "test");
    const state = JSON.stringify(app.state());
    expect(state).toContain(addressOf("payer"));
    expect(state).not.toContain(keys.owner.secret());
    expect(state).not.toContain(keys.payer.secret());
  });

  it("says so when the test money did not come, and can be tried again", async () => {
    const app = setup();
    vi.mocked(app.sdk.createGuestKeys).mockRejectedValueOnce(new Error("no money today"));
    await start(app, "test");
    expect(setupAt(app.state())).toBe("no_money");
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    await tryAgain(app);
    expect(app.state().mine.kind).toBe("linked");
  });
});

describe("a wallet the person already has", () => {
  it("approves the link itself, and only its signature is used", async () => {
    const app = setup();
    const stages = watch(app.store, setupAt);
    await start(app, "own", "demo", THEIRS);
    expect(stages).toEqual(["number", "linking", "approve", "linking", "linked"]);
    expect(app.kit.sign).toHaveBeenCalledWith(THEIRS.id, expect.any(String), THEIRS.address);
    expect(app.state().mine).toMatchObject({ claim: { wallet: THEIRS } });
    expect(app.passkeys.make).not.toHaveBeenCalled();
    // Paying stays with our test wallet: this one was only asked to hold the number.
    expect(app.state().wallets.source).toBe("test");
  });

  it("is told before anything is asked that it is on another network", async () => {
    const app = setup({ wallets: { network: async () => Networks.PUBLIC } });
    await start(app, "own", "demo", THEIRS);
    expect(setupAt(app.state())).toBe("wrong_network");
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    expect(app.kit.sign).not.toHaveBeenCalled();
  });

  it("links nothing when it does not approve, and the reason is its own", async () => {
    const another = async () =>
      signedBy(keys.own, (await transactionOf(addressOf("stranger"))).toXdr());
    const forPublic = async (_id: string, xdr: string) => {
      const tx = TransactionBuilder.fromXdr(xdr, Networks.PUBLIC) as Transaction;
      tx.sign(keys.own);
      return tx.toXdr();
    };
    const answers: Array<[SetupFailure, (id: string, xdr: string, at: string) => Promise<string>]> =
      [
        [
          "cancelled",
          () => Promise.reject({ code: -4, message: "The user rejected this request." }),
        ],
        ["no_answer", () => Promise.reject(new Error("Example Wallet is not connected"))],
        ["wallet_failed", () => Promise.reject(new Error("boom"))],
        ["wallet_failed", async (_id, xdr) => xdr],
        ["other_account", (_id, xdr) => signedBy(keys.stranger, xdr)],
        ["changed", another],
        ["changed", async () => "not a transaction"],
        ["wrong_network", forPublic],
      ];
    for (const [reason, sign] of answers) {
      const app = setup({ wallets: { sign } });
      await start(app, "own", "demo", THEIRS);
      expect(app.state().mine, reason).toMatchObject({
        kind: "setup",
        wallet: THEIRS,
        number: null,
        error: { reason },
      });
      expect(app.state().guide.done.link).toBe(false);
    }
  });

  it("is not waited for for ever", async () => {
    vi.useFakeTimers();
    const app = setup({ wallets: { sign: () => new Promise<string>(() => {}) } });
    const done = start(app, "own", "demo", THEIRS);
    await vi.advanceTimersByTimeAsync(APPROVE_TIMEOUT_MS - 1);
    expect(setupAt(app.state())).toBe("approve");
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(setupAt(app.state())).toBe("no_answer");
  });
});

describe("the record that comes back", () => {
  it("is kept as it is on Stellar", async () => {
    const record = recordView({ owner: PASSKEY.address, mark: 12 });
    const app = setup({
      sdk: { claimDemoNumber: async () => ({ ok: true, number: OWN, record }) },
    });
    await start(app, "passkey");
    expect(mineOf(app.state(), "linked").claim.record).toMatchObject({ mark: 12 });
    expect(app.state().activity[0]).toMatchObject({ href: null });
  });
});
