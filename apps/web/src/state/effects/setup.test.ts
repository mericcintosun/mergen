import { Networks, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APPROVE_TIMEOUT_MS } from "../effects";
import type { SetupFailure } from "../machine";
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

const tryAgain = async (app: App) => {
  app.dispatch({ type: "SETUP_RETRY" });
  await app.effects.setUp();
};

describe("a wallet that opens with a passkey", () => {
  it("is made, gets test money, then a number, and the two are linked", async () => {
    const app = setup({ sdk: { checkPayerFunds: async () => "no_account" } });
    const stages = watch(app.store, setupAt);
    await start(app, "passkey");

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
    const app = setup();
    const stages = watch(app.store, setupAt);
    await start(app, "passkey");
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
});

describe("a test wallet", () => {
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
