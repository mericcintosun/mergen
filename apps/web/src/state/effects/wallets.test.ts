import { afterEach, describe, expect, it, vi } from "vitest";
import { CONNECT_TIMEOUT_MS } from "../effects";
import { OPTION, THEIRS, addressOf, deferred, setup } from "../test-kit";
import type { WalletOption } from "../wallets/types";

afterEach(() => vi.useRealTimers());

const OTHER: WalletOption = { id: "other", name: "Other Wallet" };

describe("finding the wallets in this browser", () => {
  it("loads the code for it only now, and lists what is there", async () => {
    const app = setup();
    expect(app.loadWallets).not.toHaveBeenCalled();
    await app.effects.findWallets();
    expect(app.state().wallets.search).toEqual({ status: "done", wallets: [OPTION] });
  });

  it("says when the list could not be loaded, and tries again when asked", async () => {
    const app = setup();
    app.loadWallets.mockRejectedValueOnce(new Error("offline"));
    await app.effects.findWallets();
    expect(app.state().wallets.search).toEqual({ status: "failed" });
    await app.effects.findWallets();
    expect(app.state().wallets.search.status).toBe("done");
  });

  it("shows the answer to the last search only", async () => {
    const first = deferred<WalletOption[]>();
    const app = setup();
    vi.mocked(app.kit.findWallets).mockReturnValueOnce(first.promise);
    const slow = app.effects.findWallets();
    await app.effects.findWallets();
    first.resolve([OTHER]);
    await slow;
    expect(app.state().wallets.search).toEqual({ status: "done", wallets: [OPTION] });
  });
});

describe("asking one for access", () => {
  it("gives its address to the app, and pays from it when that was the question", async () => {
    const app = setup();
    expect(await app.effects.connectWallet(OPTION, "pay")).toEqual({
      ...OPTION,
      address: THEIRS.address,
    });
    expect(app.kit.connect).toHaveBeenCalledWith(OPTION.id);
    expect(app.state().wallets).toMatchObject({
      source: "own",
      connected: { ...OPTION, address: THEIRS.address },
      ask: { status: "idle" },
    });

    const holder = setup();
    await holder.effects.connectWallet(OPTION, "move");
    expect(holder.state().wallets.source).toBe("test");
  });

  it("says why it did not agree", async () => {
    const answers: Array<[() => Promise<{ address: string }>, string]> = [
      [() => Promise.reject({ code: -4, message: "rejected" }), "cancelled"],
      [() => Promise.reject(new Error("not connected")), "no_answer"],
      [async () => ({ address: "not an address" }), "failed"],
      [async () => ({ address: "" }), "failed"],
    ];
    for (const [connect, reason] of answers) {
      const app = setup({ wallets: { connect } });
      expect(await app.effects.connectWallet(OPTION, "pay")).toBeNull();
      expect(app.state().wallets).toMatchObject({
        source: "test",
        connected: null,
        ask: { status: "failed", wallet: OPTION, reason },
      });
    }
  });

  it("is not waited for for ever", async () => {
    vi.useFakeTimers();
    const app = setup({ wallets: { connect: () => new Promise(() => {}) } });
    const asked = app.effects.connectWallet(OPTION, "link");
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS - 1);
    expect(app.state().wallets.ask.status).toBe("asking");
    await vi.advanceTimersByTimeAsync(1);
    expect(await asked).toBeNull();
    expect(app.state().wallets.ask).toMatchObject({ status: "failed", reason: "no_answer" });
  });

  it("drops the answer after the person left, or asked another one", async () => {
    const first = deferred<{ address: string }>();
    const app = setup();
    vi.mocked(app.kit.connect).mockReturnValueOnce(first.promise);
    const left = app.effects.connectWallet(OPTION, "link");
    app.effects.leaveWalletAsk();
    expect(app.state().wallets.ask).toEqual({ status: "idle" });
    first.resolve({ address: addressOf("stranger") });
    expect(await left).toBeNull();
    expect(app.state().wallets.connected).toBeNull();

    const second = deferred<{ address: string }>();
    vi.mocked(app.kit.connect).mockReturnValueOnce(second.promise);
    const slow = app.effects.connectWallet(OTHER, "pay");
    await app.effects.connectWallet(OPTION, "pay");
    second.reject(new Error("rejected"));
    expect(await slow).toBeNull();
    expect(app.state().wallets).toMatchObject({
      connected: { id: OPTION.id },
      ask: { status: "idle" },
    });
  });
});
