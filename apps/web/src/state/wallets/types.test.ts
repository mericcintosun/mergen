import { afterEach, describe, expect, it, vi } from "vitest";
import { en } from "@/i18n/en/app";
import type { SendFailure } from "../machine";
import { WalletTimeout, walletFailure, withTimeout, type WalletFailure } from "./types";

describe("what a wallet's refusal means", () => {
  it("knows the person said no, by the standard code or by the words", () => {
    expect(walletFailure({ code: -4, message: "The user rejected this request." })).toBe(
      "cancelled",
    );
    expect(walletFailure({ code: -4 })).toBe("cancelled");
    expect(walletFailure(new Error("User declined access"))).toBe("cancelled");
    expect(walletFailure("Transaction rejected by user")).toBe("cancelled");
    expect(walletFailure({ error: { code: -4, message: "denied" } })).toBe("cancelled");
    expect(walletFailure({ error: "User cancelled the request" })).toBe("cancelled");
    expect(walletFailure({ code: -1, message: "The request was refused" })).toBe("cancelled");
  });

  it("knows a wallet that is not there or too slow", () => {
    expect(walletFailure(new WalletTimeout("slow"))).toBe("no_answer");
    expect(walletFailure({ code: -1, message: "Varial is not connected" })).toBe("no_answer");
    expect(walletFailure(new Error("Wallet not installed"))).toBe("no_answer");
    expect(walletFailure(new Error("Request timed out"))).toBe("no_answer");
    expect(walletFailure(new Error("timeout"))).toBe("no_answer");
  });

  it("calls everything else a failure, whatever shape it has", () => {
    expect(walletFailure({ code: -1, message: "The wallet encountered an internal error." })).toBe(
      "failed",
    );
    expect(walletFailure({ code: -3, message: "Invalid request" })).toBe("failed");
    expect(walletFailure(new Error("boom"))).toBe("failed");
    expect(walletFailure(undefined)).toBe("failed");
    expect(walletFailure(null)).toBe("failed");
    expect(walletFailure(42)).toBe("failed");
    expect(walletFailure({})).toBe("failed");
  });
});

describe("waiting for a wallet", () => {
  afterEach(() => vi.useRealTimers());

  it("passes the answer or the error through when it comes in time", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 1_000)).resolves.toBe("ok");
    await expect(withTimeout(Promise.reject(new Error("no")), 1_000)).rejects.toThrow("no");
  });

  it("stops waiting after the limit, and a late answer changes nothing", async () => {
    vi.useFakeTimers();
    let answer!: (value: string) => void;
    const slow = new Promise<string>((resolve) => (answer = resolve));
    const waited = withTimeout(slow, 1_000);
    const outcome = waited.then(
      (value) => value,
      (err: unknown) => err,
    );
    await vi.advanceTimersByTimeAsync(999);
    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toBeInstanceOf(WalletTimeout);
    answer("too late");
    expect(await outcome).toBeInstanceOf(WalletTimeout);
  });

  it("leaves no timer behind once the wallet has answered", async () => {
    vi.useFakeTimers();
    await withTimeout(Promise.resolve(1), 60_000);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the words for a wallet that could not pay or connect", () => {
  // Compile-time lists: a new reason without a sentence fails the typecheck here.
  const reasons: Record<Exclude<SendFailure, "refused">, string> = en.tray.failed.reasons;
  const asks: Record<WalletFailure, string> = {
    cancelled: en.source.askFailed.cancelled,
    no_answer: en.source.askFailed.no_answer,
    failed: en.source.askFailed.failed,
  };

  it("every way a payment can stop says that nothing was sent", () => {
    expect(Object.keys(reasons).sort()).toEqual(
      [
        "cancelled",
        "changed",
        "no_answer",
        "no_dollars",
        "no_funds",
        "no_line",
        "not_enough",
        "other_account",
        "rate_moved",
        "stopped",
        "wallet_failed",
        "wrong_network",
      ].sort(),
    );
    for (const sentence of [...Object.values(reasons), en.tray.failed.body])
      expect(sentence).toMatch(/Nothing was sent\.$/);
    // The one outcome that is not known must not say so.
    expect(en.tray.failed.unknown).not.toContain("Nothing was sent");
  });

  it("a wallet that did not connect is named, and no payment is mentioned", () => {
    for (const sentence of Object.values(asks)) {
      expect(sentence).toContain("{{wallet}}");
      expect(sentence).not.toContain("sent");
    }
  });
});
