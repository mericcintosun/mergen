import type { DirectoryErrorReason } from "@mergenpay/sdk";
import type { Transaction } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sdk } from "../effects";
import { guideNext, type State } from "../machine";
import {
  NOW,
  OWN,
  PASSKEY,
  TEST,
  addressOf,
  deferred,
  hashOf,
  keys,
  linkedState,
  refusal,
  run,
  setup,
  transactionOf,
  txHref,
} from "../test-kit";
import { clearGuestKeys, setGuestKeys } from "../wallets/key-vault";

beforeEach(() => setGuestKeys(keys));

/** What the test network does: the pay contract knows only the wallet of the last change. */
function network({ oldEnds = "failed" }: { oldEnds?: DirectoryErrorReason } = {}) {
  const wallets = new Map<Transaction, string>();
  let owner = addressOf("owner");
  const sent: { to: string; tx: Transaction }[] = [];
  const known = (tx: Transaction) => {
    const [payment] = [...wallets].filter(([draft]) => operationsOf(draft) === operationsOf(tx));
    return payment![1];
  };
  const sdk: Partial<Sdk> = {
    prepareCheckedPayment: async ({ from, to, amount }) => {
      if (to !== owner) throw refusal("recipient_changed");
      expect(amount).toBe("1");
      // A payment of its own for each wallet, so that it can be told apart later.
      const tx = await transactionOf(from);
      wallets.set(tx, to);
      return tx;
    },
    submitSigned: async (_rpcUrl, tx) => {
      const to = sent.length === 0 && wallets.size > 1 ? known(tx) : owner;
      sent.push({ to, tx });
      if (BigInt(tx.sequence) > 1_000n) throw refusal(oldEnds, hashOf("f"));
      return { hash: hashOf("a") };
    },
  };
  return { sdk, sent, moveTo: (address: string) => (owner = address) };
}
const operationsOf = (tx: Transaction) => JSON.stringify(tx.operations);

/** The app after the number was moved from our test wallet to the one with the passkey. */
async function moved(world = network(), state: State = linkedState(TEST)) {
  const app = setup({
    state: run(state, { type: "SETUP_WALLET", wallet: PASSKEY }),
    sdk: {
      ...world.sdk,
      moveNumber: async () => {
        world.moveTo(PASSKEY.address);
        const { record } = (app.state().mine as Extract<State["mine"], { kind: "moving" }>).claim;
        return {
          ok: true,
          hash: hashOf("3"),
          record: { ...record, owner: PASSKEY.address } as never,
        };
      },
    },
  });
  app.dispatch({ type: "MOVE_REQUESTED", to: PASSKEY });
  await app.effects.move("passkey");
  const sendBoth = async () => {
    app.dispatch({ type: "AFTER_MOVE_REQUESTED" });
    await app.effects.sendAfterMove();
  };
  return { app, world, sendBoth, trials: () => app.state().guide.afterMove };
}

describe("two payments after a change of wallets", () => {
  it("are one that was approved for the old wallet before it, and a new one", async () => {
    const { app, world, sendBoth, trials } = await moved();
    expect(trials()).toEqual({
      old: { status: "waiting", href: null },
      fresh: { status: "waiting", href: null },
    });
    const before = vi.mocked(app.sdk.prepareCheckedPayment).mock.calls[0]![0];
    expect(before).toMatchObject({
      from: addressOf("payer"),
      to: addressOf("owner"),
      amount: "1",
      validForSeconds: 86_400,
    });
    // It was approved before the change was sent, and nothing has been sent of it.
    const [approved] = vi.mocked(app.sdk.prepareCheckedPayment).mock.invocationCallOrder;
    const [change] = vi.mocked(app.sdk.moveNumber).mock.invocationCallOrder;
    expect(approved).toBeLessThan(change!);
    expect(world.sent).toHaveLength(0);

    await sendBoth();
    expect(trials()).toEqual({
      old: { status: "stopped", href: txHref(hashOf("f")) },
      fresh: { status: "arrived", href: txHref(hashOf("a")) },
    });
    expect(app.state().guide.done.again).toBe(true);
    expect(guideNext(app.state())).toBe("receive");
    // The two are gone with the number's next change, so Activity keeps the one that was stopped.
    expect(app.state().activity.filter(({ kind }) => kind === "refused")).toMatchObject([
      { dollars: 1, href: txHref(hashOf("f")) },
    ]);
  });

  it("leaves the places in between to whatever else our test wallet sends", async () => {
    const { world, sendBoth } = await moved();
    await sendBoth();
    const [old, fresh] = world.sent.map(({ tx }) => tx);
    // The account is at 100: 101 is the next place, and the kept payment does not need that one.
    expect(fresh!.sequence).toBe("101");
    expect(old!.minAccountSequence).toBe("100");
    expect(BigInt(old!.sequence)).toBeGreaterThan(1_000n);
    expect(old!.signatures).toHaveLength(1);
  });

  it("says nothing about the change when the old one failed for another reason", async () => {
    const world = network();
    const { app, sendBoth, trials } = await moved(world);
    // The number leads to the old wallet again, so that it is not why the payment failed.
    world.moveTo(addressOf("owner"));
    await sendBoth();
    expect(trials()).toMatchObject({ old: { status: "failed" }, fresh: { status: "waiting" } });
    expect(app.state().guide.done.again).toBe(false);
    expect(app.state().activity.some(({ kind }) => kind === "refused")).toBe(false);
  });

  it("does not count a payment that never reached a ledger as stopped, and can try again", async () => {
    const lost = network({ oldEnds: "not_included" });
    const { app, sendBoth, trials } = await moved(lost);
    await sendBoth();
    expect(trials()).toEqual({
      old: { status: "failed", href: null },
      fresh: { status: "waiting", href: null },
    });
    const works = network();
    works.moveTo(PASSKEY.address);
    vi.mocked(app.sdk.submitSigned).mockImplementation(works.sdk.submitSigned!);
    await sendBoth();
    expect(trials()).toMatchObject({ old: { status: "stopped" }, fresh: { status: "arrived" } });
  });

  it("tries only the new one again when the old one has been stopped", async () => {
    const { app, world, sendBoth, trials } = await moved();
    const answer = vi.mocked(app.sdk.submitSigned).getMockImplementation()!;
    vi.mocked(app.sdk.submitSigned)
      .mockImplementationOnce(answer)
      .mockImplementationOnce(async () => {
        throw refusal("unavailable");
      });
    await sendBoth();
    expect(trials()).toMatchObject({ old: { status: "stopped" }, fresh: { status: "failed" } });
    await sendBoth();
    expect(trials()).toMatchObject({ old: { status: "stopped" }, fresh: { status: "arrived" } });
    expect(world.sent).toHaveLength(2);
  });

  it("sends the new one that may have arrived again, and never a second one beside it", async () => {
    const { app, sendBoth, trials } = await moved();
    const answer = vi.mocked(app.sdk.submitSigned).getMockImplementation()!;
    const lost = async () => {
      throw refusal("timeout", hashOf("a"));
    };
    vi.mocked(app.sdk.submitSigned).mockImplementationOnce(answer).mockImplementationOnce(lost);
    await sendBoth();
    expect(trials()).toMatchObject({ old: { status: "stopped" }, fresh: { status: "failed" } });
    const { calls } = vi.mocked(app.sdk.submitSigned).mock;
    const isSame = () => expect(calls.at(-1)![1]).toBe(calls[1]![1]);
    vi.mocked(app.sdk.prepareCheckedPayment).mockClear();

    // Still nobody to ask.
    vi.mocked(app.sdk.submitSigned).mockImplementationOnce(lost);
    await sendBoth();
    expect(trials()).toMatchObject({ fresh: { status: "failed" } });
    isSame();
    // Now there is, and it says that this one arrived.
    await sendBoth();
    expect(trials()).toMatchObject({ fresh: { status: "arrived", href: txHref(hashOf("a")) } });
    isSame();
    expect(calls).toHaveLength(4);
    expect(app.sdk.prepareCheckedPayment).not.toHaveBeenCalled();
  });

  it("makes another new one as soon as it is sure that the last one never arrived", async () => {
    const { app, sendBoth, trials } = await moved();
    const answer = vi.mocked(app.sdk.submitSigned).getMockImplementation()!;
    const ends = (reason: DirectoryErrorReason) => async () => {
      throw refusal(reason, hashOf("a"));
    };
    vi.mocked(app.sdk.submitSigned)
      .mockImplementationOnce(answer)
      .mockImplementationOnce(ends("timeout"))
      .mockImplementationOnce(ends("not_included"));
    await sendBoth();
    await sendBoth();
    expect(trials()).toMatchObject({ fresh: { status: "arrived" } });
    const [, first, again, second] = vi.mocked(app.sdk.submitSigned).mock.calls;
    expect(again![1]).toBe(first![1]);
    expect(second![1]).not.toBe(first![1]);
  });

  it("starts with another new one after the next change", async () => {
    const { app, sendBoth, trials } = await moved();
    const answer = vi.mocked(app.sdk.submitSigned).getMockImplementation()!;
    vi.mocked(app.sdk.submitSigned)
      .mockImplementationOnce(answer)
      .mockImplementationOnce(async () => {
        throw refusal("timeout", hashOf("a"));
      });
    await sendBoth();
    vi.mocked(app.sdk.prepareCheckedPayment).mockRejectedValueOnce(refusal("unavailable"));
    app.dispatch({ type: "MOVE_REQUESTED", to: null });
    await app.effects.move("test");
    await sendBoth();
    expect(trials()).toMatchObject({ old: null, fresh: { status: "arrived" } });
    const [, before, after] = vi.mocked(app.sdk.submitSigned).mock.calls;
    expect(after![1]).not.toBe(before![1]);
  });

  it("gives every kept payment a place behind the one before it", async () => {
    const { app, sendBoth } = await moved();
    await sendBoth();
    // A second change, while our test wallet is where it was: a ledger may still take the first.
    app.dispatch({ type: "GUIDE_RESTARTED" });
    app.dispatch({ type: "MOVE_REQUESTED", to: null });
    await app.effects.move("test");
    await sendBoth();
    const sent = vi.mocked(app.sdk.submitSigned).mock.calls.map(([, tx]) => tx.sequence);
    expect(sent.filter((place) => place !== "101")).toEqual(["1101", "2101"]);
  });

  it("are waited for as long as makes sense: the new one to its end, the old one not", async () => {
    const { app, sendBoth, trials } = await moved();
    const answer = vi.mocked(app.sdk.submitSigned).getMockImplementation()!;
    const slow = deferred<{ hash: string }>();
    const never = deferred<{ hash: string }>();
    vi.useFakeTimers();
    try {
      vi.mocked(app.sdk.submitSigned).mockImplementationOnce(() => never.promise);
      const first = sendBoth();
      await vi.advanceTimersByTimeAsync(45_000);
      await first;
      // It is the same payment when it is sent again, so nobody pays twice.
      expect(trials()).toMatchObject({ old: { status: "failed" }, fresh: { status: "waiting" } });

      vi.mocked(app.sdk.submitSigned)
        .mockImplementationOnce(answer)
        .mockImplementationOnce(() => slow.promise);
      const second = sendBoth();
      await vi.advanceTimersByTimeAsync(110_000);
      expect(trials()).toMatchObject({ old: { status: "stopped" }, fresh: { status: "sending" } });
      slow.resolve({ hash: hashOf("a") });
      await second;
      expect(trials()).toMatchObject({ fresh: { status: "arrived" } });
    } finally {
      vi.useRealTimers();
    }
  });

  it("stay as they are when another change does not go through", async () => {
    const { app, sendBoth, trials } = await moved();
    const before = trials();
    vi.mocked(app.sdk.moveNumber).mockResolvedValueOnce({ ok: false, error: "unavailable" });
    app.dispatch({ type: "MOVE_REQUESTED", to: null });
    await app.effects.move("test");
    expect(app.state().mine).toMatchObject({ kind: "linked", problem: { what: "move" } });
    // A payment for the present wallet was approved meanwhile. It is not the one that is shown.
    expect(app.sdk.prepareCheckedPayment).toHaveBeenLastCalledWith(
      expect.objectContaining({ to: PASSKEY.address }),
    );
    expect(trials()).toEqual(before);
    await sendBoth();
    expect(trials()).toMatchObject({ old: { status: "stopped" }, fresh: { status: "arrived" } });
  });

  it("is only the new one when none could be approved in time", async () => {
    const world = network();
    const { app, sendBoth, trials } = await moved({
      ...world,
      sdk: {
        ...world.sdk,
        prepareCheckedPayment: async (asked) => {
          if (asked.validForSeconds === 86_400) throw refusal("unavailable");
          return transactionOf(asked.from);
        },
      },
    });
    expect(trials()).toEqual({ old: null, fresh: { status: "waiting", href: null } });
    expect(app.state().mine.kind).toBe("linked");
    await sendBoth();
    expect(trials()).toEqual({
      old: null,
      fresh: { status: "arrived", href: txHref(hashOf("a")) },
    });
    expect(app.state().guide.done.again).toBe(true);
  });

  it("waits for the first one on a slow line, and never holds the change up for long", async () => {
    vi.useFakeTimers();
    try {
      const oldAfter = async (ms: number) => {
        const world = network();
        const slowly: typeof world.sdk.prepareCheckedPayment = async (...asked) => {
          await new Promise((resolve) => setTimeout(resolve, ms));
          return world.sdk.prepareCheckedPayment!(...asked);
        };
        const moving = moved({ ...world, sdk: { ...world.sdk, prepareCheckedPayment: slowly } });
        await vi.advanceTimersByTimeAsync(15_000);
        const { app, trials } = await moving;
        expect(app.state().mine.kind).toBe("linked");
        return trials()!.old;
      };
      expect(await oldAfter(9_000)).toEqual({ status: "waiting", href: null });
      expect(await oldAfter(60_000)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for nothing when the person has put the guide away, or has seen it", async () => {
    const hidden = await moved(network(), run(linkedState(TEST), { type: "GUIDE_HIDDEN" }));
    expect(hidden.app.sdk.prepareCheckedPayment).not.toHaveBeenCalled();
    const seen = linkedState(TEST);
    const again = { ...seen, guide: { ...seen.guide, done: { ...seen.guide.done, again: true } } };
    const second = await moved(network(), again);
    expect(second.app.sdk.prepareCheckedPayment).not.toHaveBeenCalled();
    expect(second.trials()).toBeNull();
  });

  it("goes out from a wallet of ours that is made for it", async () => {
    clearGuestKeys();
    const { app, trials } = await moved(network(), linkedState(PASSKEY));
    // A wallet of the person's own holds the number, and nothing has been paid yet.
    expect(app.sdk.createGuestKeys).toHaveBeenCalledTimes(1);
    expect(trials()).not.toBeNull();
  });

  it("is about the number that was moved, and not about the next one", async () => {
    const { app } = await moved();
    app.dispatch({ type: "UNLINK_REQUESTED" });
    app.dispatch({ type: "UNLINK_DONE", unlinkedAt: new Date(NOW).toISOString(), at: NOW });
    expect(app.state().guide).toMatchObject({ afterMove: null, done: { move: true } });
    app.dispatch({ type: "SETUP_STARTED", how: "test" });
    const { claim } = linkedState(TEST).mine as Extract<State["mine"], { kind: "linked" }>;
    app.dispatch({ type: "SETUP_DONE", ...claim, number: OWN, at: NOW });
    // The two payments are still worth seeing, and they need a change of wallets first.
    expect(app.state().guide.done).toMatchObject({ move: false, again: false });
  });
});
