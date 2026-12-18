import { describe, expect, it } from "vitest";
import { NOW, OPTION, PASSKEY, addressOf, linkedState, lookedUp, run } from "../test-kit";
import { createInitialState, type Event, type State } from ".";

const start = createInitialState();
const wallet = { ...OPTION, address: addressOf("own") };
const other = { id: "other", name: "Other Wallet" };
const asking = run(start, { type: "WALLET_ASK_STARTED", wallet: OPTION });
const agreed = (purpose: "pay" | "link" | "move"): Event => ({
  type: "WALLET_CONNECTED",
  wallet,
  purpose,
});

describe("finding the wallets in this browser", () => {
  it("lists what was found, also when that is nothing", () => {
    const looking = run(start, { type: "WALLET_SEARCH_STARTED" });
    expect(looking.wallets.search).toEqual({ status: "looking" });
    const search = (event: Event) => run(looking, event).wallets.search;
    expect(search({ type: "WALLET_SEARCH_DONE", wallets: [OPTION] })).toEqual({
      status: "done",
      wallets: [OPTION],
    });
    expect(search({ type: "WALLET_SEARCH_DONE", wallets: [] })).toMatchObject({ wallets: [] });
    expect(search({ type: "WALLET_SEARCH_FAILED" })).toEqual({ status: "failed" });
  });

  it("drops a result nobody is waiting for, and clears an old refusal", () => {
    expect(run(start, { type: "WALLET_SEARCH_DONE", wallets: [OPTION] })).toBe(start);
    expect(run(start, { type: "WALLET_SEARCH_FAILED" })).toBe(start);
    const refused = run(asking, { type: "WALLET_ASK_FAILED", wallet: OPTION, reason: "cancelled" });
    expect(run(refused, { type: "WALLET_SEARCH_STARTED" }).wallets.ask).toEqual({ status: "idle" });
  });
});

describe("asking a wallet for access", () => {
  it("pays from it at once only when that is what it was asked for", () => {
    expect(run(asking, agreed("pay")).wallets).toMatchObject({
      source: "own",
      connected: wallet,
      ask: { status: "idle" },
    });
    for (const purpose of ["link", "move"] as const) {
      expect(run(asking, agreed(purpose)).wallets).toMatchObject({
        source: "test",
        connected: wallet,
      });
    }
  });

  it("says which wallet did not agree, and why", () => {
    const state = run(asking, { type: "WALLET_ASK_FAILED", wallet: OPTION, reason: "no_answer" });
    expect(state.wallets.ask).toEqual({ status: "failed", wallet: OPTION, reason: "no_answer" });
    expect(state.wallets.connected).toBeNull();
  });

  it("drops an answer that comes after the person left, or from another wallet", () => {
    const left = run(asking, { type: "WALLET_ASK_LEFT" });
    expect(left.wallets.ask).toEqual({ status: "idle" });
    expect(run(left, agreed("pay"))).toBe(left);
    expect(run(left, { type: "WALLET_ASK_LEFT" })).toBe(left);

    const second = run(asking, { type: "WALLET_ASK_STARTED", wallet: other });
    expect(run(second, agreed("pay"))).toBe(second);
    const late: Event = { type: "WALLET_ASK_FAILED", wallet: OPTION, reason: "failed" };
    expect(run(second, late)).toBe(second);
  });
});

describe("choosing what to pay from", () => {
  const connected = run(asking, agreed("link"));

  it("takes only a wallet that is there", () => {
    const choose = (state: State, source: "test" | "own" | "passkey") =>
      run(state, { type: "SOURCE_CHOSEN", source });
    expect(choose(start, "own")).toBe(start);
    expect(choose(start, "passkey")).toBe(start);
    expect(choose(connected, "own").wallets.source).toBe("own");
    const opened = run(start, { type: "OPENED", address: PASSKEY.address, remembered: true });
    expect(choose(opened, "test").wallets.source).toBe("test");
    expect(choose(choose(opened, "test"), "passkey").wallets.source).toBe("passkey");
  });

  it("does not change under a payment that is being checked", () => {
    const open = run(lookedUp(linkedState(PASSKEY)), { type: "REVIEW", now: NOW });
    expect(run(open, { type: "SOURCE_CHOSEN", source: "test" })).toBe(open);
  });
});
