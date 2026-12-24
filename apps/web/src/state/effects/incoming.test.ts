import type { IncomingPayment, IncomingPaymentSummary } from "@mergenpay/sdk";
import { describe, expect, it, vi } from "vitest";
import {
  DAY,
  NOW,
  PASSKEY,
  addressOf,
  config,
  deferred,
  hashOf,
  iso,
  linkedState,
  mineOf,
  setup,
  txHref,
  type World,
} from "../test-kit";

const SINCE = iso(NOW - DAY);
const payment = (over: Partial<IncomingPaymentSummary> = {}): IncomingPaymentSummary => ({
  id: "1",
  hash: hashOf("a"),
  from: addressOf("stranger"),
  amount: "1.0000000",
  asset: "USDC",
  at: iso(NOW),
  memo: null,
  ...over,
});

/** The app with a number linked a day ago, and one look at what arrived since. */
function linked(world: World = {}) {
  const record = { claimedAt: SINCE, ownerSince: SINCE };
  const app = setup({ ...world, state: linkedState(PASSKEY, record) });
  const items = () => app.state().incoming.items;
  const poll = () => app.effects.pollOnce(PASSKEY.address, SINCE);
  return { app, items, poll };
}
const listing = (...payments: IncomingPaymentSummary[]) => ({
  recentIncomingPayments: vi.fn(async () => payments),
});

describe("asking what arrived", () => {
  it("lists payments in both currencies since the number was linked", async () => {
    const sdk = listing(
      payment({ id: "0", at: iso(NOW - 2 * DAY) }),
      payment({ id: "1", memo: "Lunch" }),
      payment({ id: "2", asset: "XLM" }),
    );
    const { app, items, poll } = linked({ sdk });
    await poll();
    expect(sdk.recentIncomingPayments).toHaveBeenCalledWith({
      horizon: expect.anything(),
      account: PASSKEY.address,
      payContractId: config.pay.payContractId,
      assets: config.pay.assets,
    });
    expect(items().map(({ id, currency, note }) => ({ id, currency, note }))).toEqual([
      { id: "2", currency: "XLM", note: null },
      { id: "1", currency: "USDC", note: "Lunch" },
    ]);
    expect(items()[0]?.href).toBe(txHref(hashOf("a")));
    expect(app.state().incoming.watcher).toBe("polling");
  });

  it("goes on where it was when the number is kept for longer", async () => {
    // The payment came while the link was being renewed, and was not listed yet.
    const { app, items, poll } = linked({ sdk: listing(payment({ at: iso(NOW - 5_000) })) });
    const { record } = mineOf(app.state(), "linked").claim;
    app.dispatch({ type: "KEEP_REQUESTED" });
    app.dispatch({ type: "KEEP_DONE", record: { ...record, claimedAt: iso(NOW) }, at: NOW });
    await poll();
    expect(items()).toHaveLength(1);
  });

  it("does not call money the wallet changed for itself a payment", async () => {
    // Right after the link a new wallet changes some of its XLM into dollars: from itself, to
    // itself. Nobody paid the person.
    const { app, items, poll } = linked({ sdk: listing(payment({ from: PASSKEY.address })) });
    await poll();
    expect(items()).toEqual([]);
    expect(app.state().guide.done.receive).toBe(false);
  });

  it("reads the note of a plain payment with one more request, once", async () => {
    const readPaymentMemo = vi.fn(async () => "Lunch");
    const sdk = { ...listing(payment({ memo: undefined })), readPaymentMemo };
    const { items, poll } = linked({ sdk });
    await poll();
    await poll();
    expect(items()[0]).toMatchObject({ note: "Lunch" });
    expect(readPaymentMemo).toHaveBeenCalledTimes(1);
  });

  it("shows a payment without its note when the note cannot be read", async () => {
    const readPaymentMemo = vi.fn(() => Promise.reject(new Error("offline")));
    const sdk = { ...listing(payment({ memo: undefined }), payment({ id: "2" })), readPaymentMemo };
    const { items, poll } = linked({ sdk });
    await poll();
    await poll();
    // The next one waits, so that the order on the screen is the order they came in.
    expect(items()).toEqual([]);
    await poll();
    expect(items().map(({ id, note }) => [id, note])).toEqual([
      ["2", null],
      ["1", null],
    ]);
    expect(readPaymentMemo).toHaveBeenCalledTimes(3);
  });

  it("drops what it finds for a number that was turned off meanwhile", async () => {
    const note = deferred<string | null>();
    const sdk = { ...listing(payment({ memo: undefined })), readPaymentMemo: () => note.promise };
    const { app, items, poll } = linked({ sdk });
    const done = poll();
    await vi.waitFor(() => expect(app.sdk.recentIncomingPayments).toHaveBeenCalled());
    app.dispatch({ type: "START_OVER" });
    note.resolve("Lunch");
    await done;
    expect(items()).toEqual([]);
    expect(app.state().activity.map((item) => item.kind)).toEqual(["linked"]);
  });

  it("says when it is cut off, and when it is back", async () => {
    const { app, poll } = linked();
    vi.mocked(app.sdk.recentIncomingPayments).mockRejectedValueOnce(new Error("offline"));
    await poll();
    expect(app.state().incoming.watcher).toBe("offline");
    await poll();
    expect(app.state().incoming.watcher).toBe("polling");
  });

  it("does not ask again while it is still waiting", async () => {
    const answer = deferred<IncomingPaymentSummary[]>();
    const { app, poll } = linked({ sdk: { recentIncomingPayments: vi.fn(() => answer.promise) } });
    const first = poll();
    await poll();
    expect(app.sdk.recentIncomingPayments).toHaveBeenCalledTimes(1);
    answer.resolve([]);
    await first;
    await poll();
    expect(app.sdk.recentIncomingPayments).toHaveBeenCalledTimes(2);
  });
});

describe("watching for payments", () => {
  function watching() {
    const close = vi.fn();
    const { app, items } = linked({ sdk: { watchPayments: () => close } });
    const stop = app.effects.startWatcher(PASSKEY.address);
    const [options] = vi.mocked(app.sdk.watchPayments).mock.calls[0]!;
    const onPayment = (p: IncomingPayment) => options.onPayment(p);
    const onError = () => options.onError?.(new Error("the stream broke"));
    return { app, items, stop, close, options, onPayment, onError };
  }

  it("lists a payment as it comes in, once, with its note", async () => {
    const { app, items, options, onPayment } = watching();
    expect(options).toMatchObject({ account: PASSKEY.address, assets: config.pay.assets });
    expect(app.state().incoming.watcher).toBe("live");
    onPayment({ ...payment(), memo: "Lunch" });
    expect(items()).toHaveLength(1);
    expect(items()[0]).toMatchObject({ note: "Lunch", currency: "USDC" });

    // The poll beside the stream sees the same payment.
    vi.mocked(app.sdk.recentIncomingPayments).mockResolvedValueOnce([payment()]);
    await app.effects.pollOnce(PASSKEY.address, SINCE);
    expect(items()).toHaveLength(1);
    expect(app.state().incoming.watcher).toBe("live");
  });

  it("goes over to asking when the stream breaks", () => {
    const { app, onError } = watching();
    onError();
    expect(app.state().incoming.watcher).toBe("polling");
  });

  it("does not call money the wallet changed for itself a payment", () => {
    const { items, onPayment } = watching();
    onPayment({ ...payment({ from: PASSKEY.address }), memo: null });
    expect(items()).toEqual([]);
  });

  it("hears nothing more after it was stopped", () => {
    const { app, items, stop, close, onPayment, onError } = watching();
    stop();
    expect(close).toHaveBeenCalledTimes(1);
    onPayment({ ...payment(), memo: null });
    onError();
    expect(items()).toEqual([]);
    expect(app.state().incoming.watcher).toBe("live");
  });
});
