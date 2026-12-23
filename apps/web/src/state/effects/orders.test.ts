import type { StandingOrder } from "@mergenpay/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sdk } from "../effects";
import {
  DAY,
  NOW,
  OPTION,
  OWN,
  PASSKEY,
  TELEGRAM,
  TEST,
  addressOf,
  config,
  foundInfo,
  hashOf,
  iso,
  keys,
  linkedState,
  lookedUp,
  run,
  setup,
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
/** The whole address book of the app: the SDK fills in nothing behind its back. */
const { attesterUrl, pepperUrl, lookupKey, directory, pay, mandateContractId } = config;
const target = { attesterUrl, pepperUrl, lookupKey, directory, pay, mandateContractId };

/** Asks for the payer's approval, as the SDK does. */
const createOrder: Sdk["createOrder"] = async ({ from, signer }) => {
  if (typeof signer === "function") await signer(await transactionOf(from));
  return { id: "7", hash: hashOf("7") };
};

/** The app on the receipt of a payment of 5 dollars, made from `wallet`. */
function paid(
  wallet: Wallet = PASSKEY,
  world: World = {},
  currency: Currency = "USDC",
  attester?: string,
) {
  const state = run(
    lookedUp(linkedState(wallet), foundInfo({ owner: addressOf("stranger"), attester })),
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
        stopping: false,
      },
    ]);
  });

  it("names whose word the number goes by, when it is somebody's own", async () => {
    const { app, repeat } = paid(PASSKEY, {}, "USDC", TELEGRAM);
    await repeat();
    expect(app.sdk.createOrder).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ identifier: IDENTIFIER, attester: TELEGRAM }),
    );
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
  });

  it("keeps it on the list when it did not end", async () => {
    const { app, repeat } = paid();
    await repeat();
    vi.mocked(app.sdk.stopOrder).mockRejectedValueOnce(new Error("offline"));
    await app.effects.stopOrder("7", PASSKEY);
    expect(app.state().orders).toMatchObject([{ id: "7", stopping: false }]);
    await app.effects.stopOrder("7", { ...OPTION, kind: "own", address: addressOf("own") });
    expect(app.state().orders).toEqual([]);
  });
});

describe("the orders on Stellar", () => {
  const order = (over: Partial<StandingOrder> = {}): StandingOrder => ({
    id: "7",
    identifier: IDENTIFIER,
    mark: 40_217,
    assetId: "C-USDC",
    amount: "5.0000000",
    everySeconds: MONTH,
    left: 4,
    nextAt: NOW / 1000 + 60,
    note: "Rent",
    ...over,
  });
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
});
