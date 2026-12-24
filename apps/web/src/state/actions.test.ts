import { beforeEach, describe, expect, it, vi } from "vitest";
import { createActions } from "./actions";
import { guideNext } from "./machine";
import {
  FRIEND,
  OPTION,
  OWN,
  PASSKEY,
  TEST,
  THEIRS,
  addressOf,
  entryE164,
  found,
  hashOf,
  iso,
  keys,
  linkedState,
  mineOf,
  ownLinkedState,
  recordView,
  refusal,
  setup,
  standingOrder,
  transactionOf,
  trayOf,
  txHref,
  type World,
} from "./test-kit";
import { clearGuestKeys, setGuestKeys } from "./wallets/key-vault";

beforeEach(clearGuestKeys);

/** The app as the screens have it: they press, and look at the state. */
function screen(world: World = {}) {
  const app = setup(world);
  const press = createActions(app.store, app.effects);
  const until = (check: () => void) => vi.waitFor(check);
  return { app, press, until, mine: () => app.state().mine };
}

describe("what a press starts", () => {
  it("links a number with one press", async () => {
    const { press, until, mine } = screen();
    press.start("passkey");
    expect(mine().kind).toBe("setup");
    await until(() => expect(mine().kind).toBe("linked"));
  });

  it("makes a link last longer, and hands over a question only for a number of one's own", async () => {
    const { press, until, mine } = screen({ state: linkedState(PASSKEY) });
    expect(press.keepNumber()).toBeNull();
    expect(mine().kind).toBe("keeping");
    await until(() => expect(mine()).toMatchObject({ kind: "linked", kept: true }));

    const own = screen({ state: ownLinkedState() });
    expect(own.press.keepNumber()).toEqual({ clientId: "42", nonce: "nonce-1", practice: null });
    own.press.answerProof("token");
    await own.until(() => expect(own.mine()).toMatchObject({ kind: "linked", kept: true }));
    // Nothing is asked while something else is happening to the number.
    own.press.unlink();
    expect(own.press.keepNumber()).toBeNull();
  });

  it("asks the person's own wallet for access before it starts anything", async () => {
    const { app, press, until, mine } = screen();
    press.startWithOwnWallet(OPTION);
    expect(app.state().wallets.ask.status).toBe("asking");
    expect(mine().kind).toBe("start");
    await until(() => expect(mine()).toMatchObject({ kind: "linked", claim: { wallet: THEIRS } }));

    const no = screen({ wallets: { connect: () => Promise.reject({ code: -4 }) } });
    no.press.startWithOwnWallet(OPTION);
    await no.until(() => expect(no.app.state().wallets.ask.status).toBe("failed"));
    expect(no.mine().kind).toBe("start");
  });

  it("moves to the wallet that is open, to a new one, or to one that gives access", async () => {
    setGuestKeys(keys);
    const { app, press, until, mine } = screen({ state: linkedState(TEST) });
    press.moveTo("passkey");
    expect(mine()).toMatchObject({ kind: "moving", to: null });
    await until(() => expect(mine()).toMatchObject({ kind: "linked", claim: { wallet: PASSKEY } }));
    press.moveTo("test");
    await until(() => expect(mine()).toMatchObject({ kind: "linked", claim: { wallet: TEST } }));
    press.moveTo("passkey");
    expect(mine()).toMatchObject({ kind: "moving", to: PASSKEY });
    await until(() => expect(mine()).toMatchObject({ kind: "linked", claim: { wallet: PASSKEY } }));
    expect(app.passkeys.make).toHaveBeenCalledTimes(1);

    press.moveToOwnWallet(OPTION);
    expect(mine().kind).toBe("linked");
    await until(() => expect(mine()).toMatchObject({ kind: "linked", claim: { wallet: THEIRS } }));
  });

  it("takes a pasted number, and nothing that is not one", () => {
    const { app, press } = screen();
    press.paste("My number is +44 7700 900777, call me");
    expect(entryE164(app.state())).toBe(FRIEND);
    const before = app.state();
    press.paste("no digits here");
    expect(app.state()).toBe(before);
  });

  it("changes the amount by one, inside its limits", () => {
    const { app, press } = screen();
    press.decrementAmount();
    expect(app.state().pay.amount).toBe(1);
    press.incrementAmount();
    expect(app.state().pay.amount).toBe(2);
    press.setAmount(100);
    press.incrementAmount();
    expect(app.state().pay.amount).toBe(100);
  });

  it("ends a payment that repeats with the wallet that makes it", async () => {
    const { app, press, until } = screen({
      state: { ...linkedState(PASSKEY), orders: [standingOrder({ id: "7" })] },
    });
    press.stopOrder("7");
    await until(() => expect(app.state().orders).toEqual([]));
    expect(app.sdk.stopOrder).toHaveBeenCalledWith(
      expect.objectContaining({ id: "7", from: PASSKEY.address }),
    );
  });
});

describe("the whole thing, once", () => {
  it("links, gets paid, moves, is paid again, turns off and refuses the next payment", async () => {
    // One number on a small Stellar of our own: who has it, and what was paid to whom.
    let owner: string | null = null;
    const { app, press, until, mine } = screen({
      sdk: {
        claimDemoNumber: async ({ owner: to, onNumber }) => {
          owner = "publicKey" in to ? to.publicKey() : to.address;
          onNumber?.(OWN);
          return { ok: true, number: OWN, record: recordView({ owner }), hash: hashOf("1") };
        },
        resolvePhone: async () => (owner ? found({ owner }) : { status: "none", path: "blind" }),
        moveNumber: async ({ to }) => {
          owner = "publicKey" in to ? to.publicKey() : to.address;
          return { ok: true, record: recordView({ owner }), hash: hashOf("3") };
        },
        prepareCheckedPayment: async ({ from, to }) => {
          if (to !== owner) throw refusal("recipient_changed");
          return transactionOf(from);
        },
        revokeDemoNumber: async () => {
          owner = null;
          return { ok: true, revokedAt: iso(0), hash: hashOf("4") };
        },
      },
    });
    const pay = async (kind: "receipt" | "outcome") => {
      const { seq } = app.state().pay;
      await app.effects.lookup(seq, OWN);
      press.review();
      press.confirmSend();
      await until(() => trayOf(app.state(), kind));
    };
    const next = () => guideNext(app.state());

    expect(next()).toBe("link");
    press.start("passkey");
    await until(() => expect(mine().kind).toBe("linked"));
    expect(next()).toBe("receive");

    press.payOwnNumber();
    await pay("receipt");
    expect(app.sdk.prepareCheckedPayment).toHaveBeenCalledWith(
      expect.objectContaining({ from: addressOf("payer"), to: PASSKEY.address }),
    );
    press.closeTray();
    vi.mocked(app.sdk.recentIncomingPayments).mockResolvedValueOnce([
      {
        id: "1",
        hash: hashOf("6"),
        from: addressOf("payer"),
        amount: "1.0000000",
        asset: "USDC",
        at: mineOf(app.state(), "linked").claim.record.claimedAt,
        memo: null,
      },
    ]);
    await app.effects.pollOnce(PASSKEY.address, recordView().claimedAt);
    expect(app.state().incoming.items[0]?.from).toBe(addressOf("payer"));
    expect(next()).toBe("move");

    press.moveTo("test");
    await until(() => expect(mine()).toMatchObject({ kind: "linked", claim: { wallet: TEST } }));
    expect(next()).toBe("again");

    // Our test wallet had approved a payment for the wallet before this one. Stellar stops it.
    vi.mocked(app.sdk.submitSigned).mockRejectedValueOnce(refusal("failed", hashOf("7")));
    press.sendAfterMove();
    await until(() => expect(next()).toBe("unlink"));
    expect(app.state().guide.afterMove).toMatchObject({
      old: { status: "stopped", href: txHref(hashOf("7")) },
      fresh: { status: "arrived" },
    });

    press.unlink();
    await until(() => expect(mineOf(app.state(), "unlinked").readers[0]?.status).toBe("not-found"));
    expect(next()).toBe("blocked");

    press.payAgain();
    await pay("outcome");
    expect(trayOf(app.state(), "outcome")).toMatchObject({ outcome: "none", afterUnlink: true });
    expect(next()).toBeNull();
    // The first payment and the two after the change. The last one never went out.
    expect(app.sdk.submitSigned).toHaveBeenCalledTimes(3);
    expect(app.state().activity.map((item) => item.kind)).toEqual([
      "unlinked",
      "refused",
      "moved",
      "received",
      "linked",
    ]);
  });
});
