// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { phoneForSpeech } from "@/lib/format";
import { createInitialState } from "@/state/machine";
import { NOW, OPTION, OWN, PASSKEY, SMART, THEIRS, deferred, run } from "@/state/test-kit";
import { leave, show } from "../test-screen";
import { SetupScreen } from "./setup-screen";

const support = vi.hoisted(() => ({ passkeySupport: vi.fn(), unlockMethod: vi.fn() }));
vi.mock("@mergenpay/passkey/support", () => support);

beforeEach(() => {
  support.passkeySupport.mockResolvedValue("yes");
  support.unlockMethod.mockReturnValue("touch-id");
});
afterEach(async () => {
  await leave();
  vi.useRealTimers();
});

/** The three steps, as they look: "done", "active" and so on. */
const steps = () =>
  [...document.querySelectorAll("li[data-step]")].map((step) => step.getAttribute("data-state"));

type Failed = "passkey_unsupported" | "passkey_cancelled" | "passkey_unfinished" | "taken";
const failed = (reason: Failed, made = false) =>
  run(
    createInitialState(),
    { type: "SETUP_STARTED", how: "passkey" },
    ...(made ? [{ type: "SETUP_WALLET", wallet: PASSKEY } as const] : []),
    { type: "SETUP_FAILED", reason, at: NOW },
  );

describe("the first screen", () => {
  it("has one press, and does the rest while it says what is happening", async () => {
    const approval = deferred<null>();
    const page = await show(<SetupScreen />, { passkeys: { sign: () => approval.promise } });
    expect(steps()).toEqual(["waiting", "waiting", "waiting"]);
    expect(page.says("setup.steps.wallet.passkey", { method: "Touch ID" })).toBe(true);

    await page.press("setup.start");
    expect(steps()).toEqual(["done", "done", "active"]);
    // The number is on the card before the link is there.
    expect(page.text()).toContain(phoneForSpeech(OWN));
    expect(page.find("setup.start")).toBeNull();

    await act(async () => approval.resolve(null));
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { wallet: PASSKEY } });
  });

  it("says why the fingerprint is asked for again, on a device where that is needed", async () => {
    const approval = deferred<void>();
    const { address } = SMART;
    const page = await show(<SetupScreen />, {
      passkeys: {
        make: async () => ({ ok: true, value: { address } }),
        signAuthEntry: (entry) => approval.promise.then(() => entry),
      },
    });
    await page.press("setup.start");
    expect(steps()).toEqual(["done", "done", "active"]);
    expect(page.says("tray.sending.approvePasskey", { method: "Touch ID" })).toBe(true);
    await act(async () => approval.resolve());
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { wallet: SMART } });
  });

  it("says first that the wallet will not stay, where this browser cannot keep one", async () => {
    support.passkeySupport.mockResolvedValue("no");
    const page = await show(<SetupScreen />);
    // A passkey that can sign is enough: it does not have to give a secret.
    expect(support.passkeySupport).toHaveBeenCalledWith({ orSmart: true });
    expect(page.says("setup.steps.wallet.test")).toBe(true);
    await page.press("setup.start");
    expect(page.state().mine).toMatchObject({ claim: { wallet: { kind: "test" } } });
    expect(page.passkeys.make).not.toHaveBeenCalled();
  });

  it("lets somebody who only wants to pay go there", async () => {
    const page = await show(<SetupScreen />);
    await page.press("setup.payOnly");
    expect(page.state().tab).toBe("pay");
  });

  it("offers the person's own number only where that is switched on", async () => {
    expect((await show(<SetupScreen />)).find("setup.ownNumber")).toBeNull();
    const page = await show(<SetupScreen />, {
      fetch: async () => Response.json({ telegram: true }),
    });
    await page.press("setup.ownNumber");
    expect(page.find("setup.telegram")).not.toBeNull();
    expect(page.says("setup.steps.number.prove")).toBe(true);
    // Changing one's mind is one press away.
    await page.press("setup.madeUp");
    expect(page.state().mine).toMatchObject({ claim: { number: OWN, source: "demo" } });
  });
});

describe("when it does not work", () => {
  it("says why, and goes on from where it was", async () => {
    const page = await show(<SetupScreen />, { state: failed("taken", true) });
    expect(page.all('[role="alert"]')).toHaveLength(1);
    expect(page.says("setup.errors.taken")).toBe(true);
    expect(steps()).toContain("error");
    // The wallet is there, so a quick one instead would be a step back.
    expect(page.find("setup.quick")).toBeNull();
    await page.press("setup.retry");
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { wallet: PASSKEY } });
    expect(page.passkeys.make).not.toHaveBeenCalled();
  });

  it("offers a test wallet to somebody whose passkey prompt was closed", async () => {
    const page = await show(<SetupScreen />, { state: failed("passkey_cancelled") });
    expect(page.find("setup.retry")).not.toBeNull();
    await page.press("setup.quick");
    expect(page.state().mine).toMatchObject({ claim: { wallet: { kind: "test" } } });
  });

  it("keeps to the number they asked for when the wallet becomes a quick one", async () => {
    const state = run(
      createInitialState(),
      { type: "SETUP_STARTED", how: "passkey", source: "telegram" },
      { type: "SETUP_FAILED", reason: "passkey_cancelled", at: NOW },
    );
    const page = await show(<SetupScreen />, { state });
    await page.press("setup.quick");
    // They wanted their own number. A made-up one has to be their own choice.
    expect(page.state().mine).toMatchObject({ kind: "setup", how: "test", source: "telegram" });
    expect(page.find("setup.madeUp")).not.toBeNull();
  });

  it("does not ask to try again what can never work", async () => {
    const page = await show(<SetupScreen />, { state: failed("passkey_unsupported") });
    expect(page.find("setup.retry")).toBeNull();
    await page.press("setup.quick");
    expect(page.state().mine).toMatchObject({ claim: { wallet: { kind: "test" } } });
  });

  it("says that one more press finishes a wallet whose passkey is made already", async () => {
    const page = await show(<SetupScreen />, { state: failed("passkey_unfinished") });
    expect(page.all('[role="alert"]')).toHaveLength(1);
    expect(page.says("setup.errors.passkey_unfinished")).toBe(true);
    // Something was made, so it never says that nothing was.
    expect(page.says("setup.errors.passkey_cancelled")).toBe(false);
    expect(page.says("setup.errors.passkey_unsupported")).toBe(false);
    // The one press goes on with it.
    await page.press("setup.retry");
    expect(page.passkeys.make).toHaveBeenCalledTimes(1);
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { wallet: PASSKEY } });
  });

  it("goes back to the first screen", async () => {
    const page = await show(<SetupScreen />, { state: failed("taken", true) });
    await page.press("setup.back");
    expect(steps()).toEqual(["waiting", "waiting", "waiting"]);
    expect(page.find("setup.start")).not.toBeNull();
  });

  it("makes the person wait after too many tries, and counts down", async () => {
    vi.useFakeTimers({ now: NOW });
    const state = run(
      createInitialState(),
      { type: "SETUP_STARTED", how: "test" },
      { type: "SETUP_FAILED", reason: "rate_limited", retryAfter: 90, at: NOW },
    );
    const page = await show(<SetupScreen />, { state });
    expect(page.says("setup.errors.rate_limited", { remaining: "1:30" })).toBe(true);
    expect(page.find("setup.retry")?.disabled).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(90_000));
    expect(page.find("setup.retry")?.disabled).toBe(false);
  });
});

describe("with a wallet the person already has", () => {
  it("lets them pick it, asks it, and leaves the rest to the steps", async () => {
    const approval = deferred<string>();
    const page = await show(<SetupScreen />, { wallets: { sign: () => approval.promise } });
    await page.press("setup.own");
    expect(page.all('[role="dialog"]')).toHaveLength(1);
    expect(page.says("source.approveNote.link")).toBe(true);

    const row = page.all('[role="dialog"] li button')[0]!;
    expect(row.textContent).toBe(OPTION.name);
    await act(async () => row.click());
    expect(page.all('[role="dialog"]')).toHaveLength(0);
    expect(page.says("setup.steps.link.approve", { wallet: OPTION.name })).toBe(true);
    expect(page.text()).not.toContain(THEIRS.address);

    // Nothing happens until the wallet answers, so there is a way out.
    await page.press("setup.stop");
    expect(page.says("setup.errors.stopped")).toBe(true);
  });

  it("says when there is none, and offers one made here", async () => {
    const page = await show(<SetupScreen />, { wallets: { findWallets: async () => [] } });
    await page.press("setup.own");
    expect(page.says("source.none")).toBe(true);
    await page.press("source.useOurs.link");
    expect(page.state().mine).toMatchObject({ claim: { wallet: PASSKEY } });
  });

  it("says which wallet did not agree, and changes nothing", async () => {
    const connect = () => Promise.reject({ code: -4, message: "rejected" });
    const page = await show(<SetupScreen />, { wallets: { connect } });
    await page.press("setup.own");
    await act(async () => page.all('[role="dialog"] li button')[0]!.click());
    expect(page.says("source.askFailed.cancelled", { wallet: OPTION.name })).toBe(true);
    expect(page.state().mine).toEqual({ kind: "start" });
    await page.press("tray.close");
    expect(page.state().wallets.ask.status).toBe("idle");
  });
});
