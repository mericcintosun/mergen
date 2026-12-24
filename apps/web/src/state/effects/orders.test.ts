import type { DirectoryRead, StandingOrder } from "@mergenpay/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sdk } from "../effects";
import type { State } from "../machine";
import {
  DAY,
  NOW,
  OPTION,
  OWN,
  PASSKEY,
  REAL,
  TELEGRAM,
  TEST,
  addressOf,
  config,
  deferred,
  endedFor,
  foundInfo,
  hashOf,
  iso,
  keys,
  linkedState,
  linkedTo,
  lookedUp,
  ownPlace,
  refusal,
  run,
  setup,
  standingOrder,
  transactionOf,
  trayOf,
  txHref,
  type World,
} from "../test-kit";
import { setGuestKeys } from "../wallets/key-vault";
import type { Currency } from "../money";
import type { Wallet } from "../wallets/types";

beforeEach(() => setGuestKeys(keys));

const MONTH = 30 * 86_400;
const IDENTIFIER = "c".repeat(64);
/** One as the SDK reads it from Stellar. */
const ORDER: StandingOrder = {
  id: "7",
  identifier: IDENTIFIER,
  mark: 40_217,
  assetId: "C-USDC",
  amount: "5.0000000",
  everySeconds: MONTH,
  left: 4,
  nextAt: NOW / 1000 + 60,
  note: "Rent",
};
/** The whole address book of the app: the SDK fills in nothing behind its back. */
const { attesterUrl, pepperUrl, lookupKey, directory, pay, mandateContractId } = config;
const target = { attesterUrl, pepperUrl, lookupKey, directory, pay, mandateContractId };

/** Asks for the payer's approval, as the SDK does. */
const createOrder: Sdk["createOrder"] = async ({ from, signer }) => {
  if (typeof signer === "function") await signer(await transactionOf(from));
  return { id: "7", hash: hashOf("7") };
};

/** Whom the payment went to: a number, and whose word the record that was found names. */
interface Paid {
  /** OWN, which is made up, or REAL, which stands for a person's own. */
  number?: string;
  attester?: string;
}

/** Pay with `number` typed in, and a look-up that found a stranger's wallet behind it. */
function found(state: State, { number = OWN, attester }: Paid): State {
  const result = foundInfo({ owner: addressOf("stranger"), attester }, number);
  if (number === OWN) return lookedUp(state, result);
  const entered = run(
    state,
    { type: "TAB_CHANGED", tab: "pay" },
    { type: "ENTRY_PASTED", country: "US", national: number.slice(2) },
  );
  return run(entered, { type: "LOOKUP_RESULT", seq: entered.pay.seq, result, at: NOW });
}

/** The app on the receipt of a payment of 5 dollars, made from `wallet`. */
function paid(
  wallet: Wallet = PASSKEY,
  world: World = {},
  currency: Currency = "USDC",
  to: Paid = {},
) {
  const state = run(
    found(linkedState(wallet), to),
    { type: "RATES_READ", rates: { at: iso(NOW), dollarsPer: { XLM: 0.1 } } },
    { type: "AMOUNT_CHANGED", amount: 5 },
    { type: "CURRENCY_CHOSEN", currency },
    { type: "NOTE_CHANGED", note: "Rent" },
    { type: "REVIEW", now: NOW },
    { type: "SEND_CONFIRMED" },
    { type: "SEND_SUCCEEDED", hash: hashOf("a"), href: txHref("a"), at: NOW },
  );
  const app = setup({ ...world, state, sdk: { createOrder, ...world.sdk } });
  const repeat = async () => {
    app.dispatch({ type: "REPEAT_REQUESTED" });
    await app.effects.repeat();
  };
  return { app, repeat };
}

describe("making a payment repeat", () => {
  it("allows the same amount to the same person, five times, a month apart", async () => {
    const { app, repeat } = paid();
    await repeat();
    expect(app.sdk.createOrder).toHaveBeenCalledExactlyOnceWith({
      ...target,
      attester: config.directory.attester,
      from: PASSKEY.address,
      signer: expect.any(Function),
      identifier: IDENTIFIER,
      mark: 40_217,
      assetId: "C-USDC",
      amount: "5",
      everySeconds: MONTH,
      times: 5,
      firstAt: NOW / 1000 + MONTH,
      note: "Rent",
    });
    expect(app.passkeys.sign).toHaveBeenCalledTimes(1);
    expect(trayOf(app.state(), "receipt").repeat).toBe("done");
    expect(app.state().orders).toEqual([
      {
        id: "7",
        identifier: IDENTIFIER,
        number: OWN,
        mark: 40_217,
        amount: "5",
        currency: "USDC",
        everySeconds: MONTH,
        left: 5,
        nextAt: iso(NOW + 30 * DAY),
        // From the record that the payment on this receipt went by.
        link: { state: "linked", until: iso(NOW + 30 * DAY) },
        stopping: false,
        notStopped: false,
      },
    ]);
  });

  it("names whose word the number goes by, when it is somebody's own", async () => {
    const { app, repeat } = paid(PASSKEY, {}, "USDC", { number: REAL, attester: TELEGRAM });
    await repeat();
    expect(app.sdk.createOrder).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ identifier: IDENTIFIER, attester: TELEGRAM }),
    );
    expect(app.state().orders).toMatchObject([{ id: "7", number: REAL }]);
  });

  it("works out from the number whose word counts, whatever the record says", async () => {
    // As for a single payment (pay.test.ts): a server could answer with an attester of its own.
    // Every payment of the order would then be held against that one, for months.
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
      const { app, repeat } = paid(PASSKEY, {}, "USDC", { number, attester });
      await repeat();
      expect(app.sdk.createOrder, `${number} ${attester}`).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ identifier: IDENTIFIER, attester: named }),
      );
    }
  });

  it("ends before the contract would refuse it: the last payment is inside 160 days", async () => {
    const { app, repeat } = paid();
    await repeat();
    const [order] = vi.mocked(app.sdk.createOrder).mock.calls[0]!;
    const last = order.firstAt + (order.times - 1) * order.everySeconds;
    expect(last * 1000 - NOW).toBeLessThanOrEqual(160 * DAY);
  });

  it("repeats what was sent when that was XLM", async () => {
    const { app, repeat } = paid(PASSKEY, {}, "XLM");
    await repeat();
    expect(app.sdk.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ assetId: "C-XLM", amount: "50.00" }),
    );
    expect(app.state().orders[0]).toMatchObject({ currency: "XLM", amount: "50.00" });
  });

  it("makes nothing when the wallet does not approve, or Stellar does not take it", async () => {
    const refused = paid(PASSKEY, { passkeys: { sign: async () => "cancelled" } });
    await refused.repeat();
    const failed = paid(PASSKEY, {
      sdk: { createOrder: () => Promise.reject(new Error("offline")) },
    });
    await failed.repeat();
    for (const { app } of [refused, failed]) {
      expect(trayOf(app.state(), "receipt").repeat).toBe("failed");
      expect(app.state().orders).toEqual([]);
    }
    // The person can ask once more from the same receipt.
    vi.mocked(refused.app.passkeys.sign).mockResolvedValueOnce(null);
    await refused.repeat();
    expect(refused.app.state().orders).toHaveLength(1);
  });

  it("does nothing that the person did not ask for", async () => {
    const { app } = paid();
    await app.effects.repeat();
    expect(app.sdk.createOrder).not.toHaveBeenCalled();
    app.dispatch({ type: "REPEAT_REQUESTED" });
    app.dispatch({ type: "TRAY_CLOSED" });
    await app.effects.repeat();
    expect(app.sdk.createOrder).not.toHaveBeenCalled();
  });
});

describe("ending one", () => {
  it("asks the wallet that pays, and takes it off the list", async () => {
    const { app, repeat } = paid();
    await repeat();
    const done = app.effects.stopOrder("7", PASSKEY);
    expect(app.state().orders[0]?.stopping).toBe(true);
    await done;
    expect(app.sdk.stopOrder).toHaveBeenCalledWith({
      ...target,
      id: "7",
      from: PASSKEY.address,
      signer: expect.any(Function),
    });
    expect(app.state().orders).toEqual([]);
    expect(app.state().activity[0]).toMatchObject({ kind: "stopped", href: txHref(hashOf("8")) });
  });

  it("keeps it on the list when it did not end, and says so", async () => {
    const { app, repeat } = paid();
    await repeat();
    vi.mocked(app.sdk.stopOrder).mockRejectedValueOnce(new Error("offline"));
    vi.mocked(app.sdk.readOrders).mockResolvedValueOnce([ORDER]);
    await app.effects.stopOrder("7", PASSKEY);
    expect(app.state().orders).toMatchObject([{ id: "7", stopping: false, notStopped: true }]);
    expect(app.state().activity.some(({ kind }) => kind === "stopped")).toBe(false);

    // Nobody can say: it stays as well.
    vi.mocked(app.sdk.stopOrder).mockRejectedValueOnce(new Error("offline"));
    vi.mocked(app.sdk.readOrders).mockRejectedValueOnce(new Error("offline"));
    await app.effects.stopOrder("7", PASSKEY);
    expect(app.state().orders).toMatchObject([{ id: "7", notStopped: true }]);

    await app.effects.stopOrder("7", { ...OPTION, kind: "own", address: addressOf("own") });
    expect(app.state().orders).toEqual([]);
  });

  it("ends two that are stopped right after each other, one after the other", async () => {
    const readOrders = async () => [ORDER, { ...ORDER, id: "8" }];
    const app = setup({ state: linkedState(PASSKEY), sdk: { readOrders } });
    await app.effects.readOrders();
    const answer = deferred<Awaited<ReturnType<Sdk["stopOrder"]>>>();
    vi.mocked(app.sdk.stopOrder).mockReturnValueOnce(answer.promise);
    const both = ["7", "8"].map((id) => app.effects.stopOrder(id, PASSKEY));
    // Two of one wallet at the same moment would ask for the same place, and one would fail.
    await vi.waitFor(() => expect(app.sdk.stopOrder).toHaveBeenCalledTimes(1));
    expect(app.state().orders).toMatchObject([{ stopping: true }, { stopping: true }]);
    answer.resolve({ hash: hashOf("8") });
    await Promise.all(both);
    expect(vi.mocked(app.sdk.stopOrder).mock.calls.map(([asked]) => asked.id)).toEqual(["7", "8"]);
    expect(app.state().orders).toEqual([]);
  });

  it("looks on Stellar when no answer came, and it has ended after all", async () => {
    const { app, repeat } = paid();
    await repeat();
    vi.mocked(app.sdk.stopOrder).mockRejectedValueOnce(refusal("timeout"));
    vi.mocked(app.sdk.readOrders).mockResolvedValueOnce([{ ...ORDER, id: "8" }]);
    await app.effects.stopOrder("7", PASSKEY);
    expect(app.sdk.readOrders).toHaveBeenCalledWith({ ...target, from: PASSKEY.address });
    expect(app.state().orders).toEqual([]);
    expect(app.state().activity[0]).toMatchObject({ kind: "stopped", href: null });
  });
});

describe("the orders on Stellar", () => {
  const order = (over: Partial<StandingOrder> = {}): StandingOrder => ({ ...ORDER, ...over });
  const reading = (orders: StandingOrder[], world: World = {}) =>
    setup({
      state: linkedState(PASSKEY),
      ...world,
      sdk: { readOrders: async () => orders, ...world.sdk },
    });

  it("are read for the wallet that is open, each in what it pays", async () => {
    const app = reading([order(), order({ id: "8", assetId: "C-XLM", amount: "50.0000000" })]);
    await app.effects.readOrders();
    expect(app.sdk.readOrders).toHaveBeenCalledWith({ ...target, from: PASSKEY.address });
    expect(app.state().orders).toMatchObject([
      { id: "7", number: null, left: 4, amount: "5.0000000", currency: "USDC" },
      { id: "8", amount: "50.0000000", currency: "XLM" },
    ]);
    expect(app.state().orders[0]?.nextAt).toBe(iso(NOW + 60_000));
  });

  it("are not asked for while no wallet is open", async () => {
    const app = reading([order()], { state: linkedState(TEST) });
    await app.effects.readOrders();
    expect(app.sdk.readOrders).not.toHaveBeenCalled();
  });

  it("stay on the list while they cannot be read", async () => {
    const app = reading([order()]);
    await app.effects.readOrders();
    vi.mocked(app.sdk.readOrders).mockRejectedValueOnce(new Error("offline"));
    await app.effects.readOrders();
    expect(app.state().orders).toHaveLength(1);
  });

  it("are asked to be paid when they are due, and not before", async () => {
    const app = reading([order({ id: "1" }), order({ id: "2", nextAt: NOW / 1000 })]);
    await app.effects.readOrders();
    expect(app.sdk.askToRunOrder).toHaveBeenCalledExactlyOnceWith({
      attesterUrl: config.attesterUrl,
      id: "2",
    });
  });

  it("are read once more when one was paid, so that the list says so", async () => {
    let paid = false;
    const due = order({ nextAt: NOW / 1000 });
    const app = reading([], {
      sdk: {
        readOrders: async () => [paid ? order({ left: 3, nextAt: NOW / 1000 + MONTH }) : due],
        askToRunOrder: async () => (paid = true),
      },
    });
    await app.effects.readOrders();
    await vi.waitFor(() => expect(app.state().orders).toMatchObject([{ left: 3 }]));
    expect(app.sdk.askToRunOrder).toHaveBeenCalledTimes(1);
  });

  it("look into the wallet as well while one is due, and again when it was paid", async () => {
    let now = NOW;
    let paid = false;
    const app = reading([], {
      now: () => now,
      sdk: {
        readOrders: async () => [order({ nextAt: NOW / 1000 + (paid ? MONTH : 0) })],
        readBalances: async () => ({ XLM: "3", USDC: "4.5" }),
        askToRunOrder: async () => false,
      },
    });
    const reads = () => vi.mocked(app.sdk.readBalances).mock.calls.length;
    await app.effects.readOrders();
    expect(reads()).toBe(1);
    await vi.waitFor(() => expect(app.state().balance).toEqual({ XLM: 3, USDC: 4.5 }));

    // A minute later there is enough, and it goes out.
    now += 60_000;
    vi.mocked(app.sdk.askToRunOrder).mockImplementation(async () => (paid = true));
    await app.effects.readOrders();
    await vi.waitFor(() => expect(reads()).toBe(3));

    // The next one is a month away. What is in the wallet does not matter to it yet.
    now += 60_000;
    await app.effects.readOrders();
    expect(app.sdk.readOrders).toHaveBeenCalledTimes(4);
    expect(reads()).toBe(3);
  });

  it("stay as they are when our service could not pay one, or cannot be reached", async () => {
    for (const askToRunOrder of [
      async () => false,
      () => Promise.reject(new Error("offline")),
    ] as const) {
      const app = reading([order({ nextAt: 0 })], { sdk: { askToRunOrder } });
      await app.effects.readOrders();
      await vi.waitFor(() => expect(app.sdk.askToRunOrder).toHaveBeenCalledTimes(1));
      expect(app.sdk.readOrders).toHaveBeenCalledTimes(1);
      expect(app.state().orders).toHaveLength(1);
    }
  });

  it("are asked for once a minute at most, each on its own", async () => {
    let now = NOW;
    const due = [order({ id: "1", nextAt: 0 }), order({ id: "2", nextAt: 0 })];
    const app = reading(due, { now: () => now });
    await app.effects.readOrders();
    now += 59_999;
    await app.effects.readOrders();
    expect(app.sdk.askToRunOrder).toHaveBeenCalledTimes(2);
    now += 1;
    await app.effects.readOrders();
    expect(app.sdk.askToRunOrder).toHaveBeenCalledTimes(4);
  });

  describe("and the numbers they are for", () => {
    /** What each of the two who vouch for numbers says about this one. */
    const answers = (ours: DirectoryRead, telegram: DirectoryRead) =>
      vi.fn(async (_identifier: string, { attester }: { attester: string }) =>
        attester === TELEGRAM ? telegram : ours,
      );
    const NONE = { status: "none" } as const;
    const theirs = (over = {}) => linkedTo(addressOf("stranger"), over);
    const linkOf = async (readDirectory: Sdk["readDirectory"]) => {
      const app = reading([order()], { sdk: { readDirectory } });
      await app.effects.readOrders();
      return app.state().orders[0]!.link;
    };

    it("are looked up, whoever vouches for them", async () => {
      const until = { state: "linked", until: iso(NOW + 30 * DAY) };
      const ended = (over = {}) => endedFor(addressOf("stranger"), over);
      const other = { state: "someone-else" };
      const cases: Array<[ours: DirectoryRead, telegram: DirectoryRead, link: unknown]> = [
        [theirs(), NONE, until],
        [NONE, theirs(), until],
        [ended(), NONE, { state: "ended" }],
        [NONE, ended(), { state: "ended" }],
        // Older answers do not say who had it.
        [{ status: "expired", expiredAt: NOW / 1000 }, NONE, { state: "ended" }],
        // Another person has other pictures. The payment is for the one who had these.
        [theirs({ mark: 7 }), NONE, other],
        [NONE, theirs({ mark: 7 }), other],
        // Also when that one's link has ended meanwhile: linking it again would not help.
        [ended({ mark: 7 }), NONE, other],
        [NONE, NONE, { state: "off" }],
      ];
      for (const [ours, telegram, link] of cases) {
        expect(await linkOf(answers(ours, telegram))).toEqual(link);
      }
    });

    it("are not called off while somebody has not answered", async () => {
      const silent = { status: "unavailable" } as const;
      expect(await linkOf(answers(NONE, silent))).toBeNull();
      expect(await linkOf(answers(silent, NONE))).toBeNull();
      expect(await linkOf(() => Promise.reject(new Error("offline")))).toBeNull();
    });

    it("are asked about where they were found, from then on", async () => {
      const readDirectory = answers(NONE, theirs());
      const app = reading([order()], { sdk: { readDirectory } });
      const asked = () => readDirectory.mock.calls.map(([, { attester }]) => attester);
      await app.effects.readOrders();
      expect(readDirectory).toHaveBeenCalledWith(IDENTIFIER, ownPlace());
      expect(asked()).toHaveLength(2);
      // Turned off since. One answer says so now.
      readDirectory.mockResolvedValue(NONE);
      await app.effects.readOrders();
      expect(asked().slice(2)).toEqual([TELEGRAM]);
      expect(app.state().orders[0]?.link).toEqual({ state: "off" });
    });

    it("do not keep the list waiting, and undo nothing that happened meanwhile", async () => {
      const answer = deferred<DirectoryRead>();
      const app = reading([order({ id: "1" }), order({ id: "2" })], {
        sdk: { readDirectory: () => answer.promise },
      });
      const done = app.effects.readOrders();
      await vi.waitFor(() => expect(app.state().orders).toHaveLength(2));
      app.dispatch({ type: "ORDER_STOPPED", id: "1", href: txHref(hashOf("8")), at: NOW });
      app.dispatch({ type: "ORDER_MADE", order: standingOrder({ id: "3" }) });
      answer.resolve(theirs());
      await done;
      expect(app.state().orders).toMatchObject([
        { id: "3", link: null },
        { id: "2", link: { state: "linked" } },
      ]);
    });
  });
});
