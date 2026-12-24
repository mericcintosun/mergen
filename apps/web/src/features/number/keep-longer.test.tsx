// @vitest-environment happy-dom
import { act } from "react";
import { picturesInWords } from "@mergenpay/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { telegramLogin } from "@/lib/deployment";
import type { KeepFailure, State } from "@/state/machine";
import {
  DAY,
  NOW,
  OPTION,
  PASSKEY,
  PRACTICE,
  TELEGRAM,
  TEST,
  THEIRS,
  deferred,
  iso,
  linkedState,
  ownLinkedState,
  practising,
  recordView,
  run,
  type World,
} from "@/state/test-kit";
import { askTelegram, type TelegramAnswer } from "../onboarding/telegram";
import { leave, show, words } from "../test-screen";
import NumberScreen from "./number-screen";

vi.mock("@mergenpay/passkey/support", () => ({
  passkeySupport: async () => "yes",
  unlockMethod: () => "touch-id",
}));
// Only the window is a stand-in. The link that takes its place is the real one.
vi.mock("../onboarding/telegram", async (original) => ({
  ...(await original<typeof import("../onboarding/telegram")>()),
  askTelegram: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.mocked(askTelegram).mockResolvedValue({ ok: true, idToken: "token" });
});
afterEach(async () => {
  await leave();
  vi.useRealTimers();
  vi.mocked(askTelegram).mockReset();
});

const inDays = (days: number) => ({ expiresAt: iso(NOW + days * DAY) });
const primaries = () => document.querySelectorAll('[data-slot="button"][data-variant="default"]');
const alerts = () => [...document.querySelectorAll('[role="alert"]')].map((a) => a.textContent);
const pictures = () => document.querySelector('[data-slot="pictures"]')?.getAttribute("aria-label");

/** My number, where Stellar makes the link last for another `days`. */
const screen = (state: State, days: number, world: World = {}) => {
  const record = (attester?: string) =>
    recordView({ owner: PASSKEY.address, attester, ...inDays(days) });
  return show(<NumberScreen />, {
    ...world,
    state,
    sdk: {
      claimDemoNumber: async ({ number }) => ({ ok: true, number: number!, record: record() }),
      claimProvenNumber: async ({ makeProof }) => {
        await makeProof({} as Parameters<typeof makeProof>[0]);
        return { ok: true, number: "", record: record(TELEGRAM) };
      },
      ...world.sdk,
    },
  });
};

describe("a made-up number", () => {
  it("says when its link ends, and takes one press to last longer", async () => {
    const answer = deferred<void>();
    const page = await screen(linkedState(PASSKEY, inDays(2)), 7, {
      sdk: {
        claimDemoNumber: async ({ number }) => {
          await answer.promise;
          const record = recordView({ owner: PASSKEY.address, ...inDays(7) });
          return { ok: true, number: number!, record };
        },
      },
    });
    const ends = words("number.ends.days", { days: 2 });
    expect(page.says("keep.after", { ends })).toBe(true);
    // It is not what this screen is about, so the button is a quiet one.
    expect(page.find("keep.action")?.dataset.variant).toBe("ghost");

    page.find("keep.action")!.focus();
    await page.press("keep.action");
    expect(page.says("keep.working")).toBe(true);
    expect(page.find("keep.action")).toBeNull();
    for (const key of ["number.share", "number.move", "number.off"]) {
      expect(page.find(key)?.disabled, key).toBe(true);
    }

    await act(async () => answer.resolve());
    expect(page.says("number.ends.days", { days: 7 })).toBe(true);
    expect(page.says("keep.done", { date: "December 24" })).toBe(true);
    // It is the same person as before, and whoever used the keyboard is where they were.
    expect(pictures()).toBe(picturesInWords(40_217, "en"));
    expect(document.activeElement).toBe(page.find("keep.action"));
    expect(alerts()).toEqual([]);
    expect(askTelegram).not.toHaveBeenCalled();
  });

  it("says which wallet has to approve, with a way out", async () => {
    const page = await screen(linkedState(THEIRS, inDays(2)), 7, {
      sdk: {
        claimDemoNumber: async ({ owner }) => {
          if ("signTransaction" in owner) await owner.signTransaction({ toXdr: () => "" } as never);
          return { ok: false, error: "declined" };
        },
      },
      wallets: { sign: () => new Promise(() => undefined) },
    });
    await page.press("keep.action");
    expect(page.says("move.approve", { wallet: OPTION.name })).toBe(true);
    await page.press("setup.stop");
    expect(alerts()).toEqual([words("keep.errors.stopped")]);
    expect(page.find("keep.action")?.disabled).toBe(false);
    expect(page.says("number.ends.days", { days: 2 })).toBe(true);
  });

  it("counts down when there were too many tries", async () => {
    const page = await screen(linkedState(PASSKEY, inDays(2)), 7, {
      sdk: {
        claimDemoNumber: async () => ({ ok: false, error: "rate_limited", retryAfter: 65 }),
      },
    });
    await page.press("keep.action");
    const wait = (minutes: number, seconds: string) =>
      words("keep.errors.rate_limited", {
        remaining: words("time.remainingSeconds", { minutes, seconds }),
      });
    expect(alerts()).toEqual([wait(1, "05")]);
    expect(page.find("keep.action")?.disabled).toBe(true);
    await act(async () => vi.advanceTimersByTime(5_000));
    expect(alerts()).toEqual([wait(1, "00")]);
    await act(async () => vi.advanceTimersByTime(60_000));
    expect(page.find("keep.action")?.disabled).toBe(false);
  });
});

describe("a number of the person's own", () => {
  const own = (world: World = {}) => screen(ownLinkedState(PASSKEY, inDays(4)), 30, world);
  /** What Telegram's window comes to. */
  const answers = (answer: TelegramAnswer) => vi.mocked(askTelegram).mockResolvedValue(answer);

  it("says what it takes, and opens Telegram from within the press", async () => {
    const page = await own();
    const ends = words("number.ends.days", { days: 4 });
    expect(page.says("keep.renew", { ends })).toBe(true);
    await act(async () => {
      page.find("keep.action")!.click();
      // Before anything else gets its turn. A moment later the browser would block the window.
      expect(askTelegram).toHaveBeenCalledExactlyOnceWith(
        { clientId: "42", nonce: "nonce-1", language: "en" },
        telegramLogin,
      );
    });
    expect(page.says("keep.renew", { ends: words("number.ends.days", { days: 30 }) })).toBe(true);
    expect(page.says("keep.done", { date: "January 16" })).toBe(true);
    expect(page.says("number.confirmed")).toBe(true);
    expect(page.prover.prove).toHaveBeenCalledTimes(1);
  });

  it("has one thing to press while Telegram is open, and a way back", async () => {
    vi.mocked(askTelegram).mockReturnValue(new Promise(() => undefined));
    const page = await own();
    await page.press("keep.action");
    expect(primaries()).toHaveLength(1);
    expect(page.find("setup.telegram")).not.toBeNull();
    // The window can be behind this page, so the page says where to go on.
    expect(page.says("setup.open.telegram")).toBe(true);
    await page.press("setup.stop");
    expect(page.find("keep.action")).not.toBeNull();
    expect(alerts()).toEqual([]);
  });

  it("is as before when the person closes the window, and nothing is said about it", async () => {
    answers({ ok: false, reason: "closed" });
    const page = await own();
    await page.press("keep.action");
    expect(page.find("keep.action")?.disabled).toBe(false);
    expect(alerts()).toEqual([]);
    expect(page.says("keep.renew", { ends: words("number.ends.days", { days: 4 }) })).toBe(true);
    expect(page.sdk.claimProvenNumber).not.toHaveBeenCalled();
  });

  it("says so when Telegram said no, or cannot open a window here", async () => {
    for (const reason of ["refused", "inside_telegram"] as const) {
      answers({ ok: false, reason });
      const page = await own();
      await page.press("keep.action");
      expect(alerts()).toEqual([words(`setup.telegramErrors.${reason}`)]);
      expect(page.find("keep.action")?.disabled).toBe(false);
      // The sentence goes with the next press.
      answers({ ok: true, idToken: "token" });
      await page.press("keep.action");
      expect(alerts()).toEqual([]);
    }
  });

  it("gives a link when the browser opens no window", async () => {
    answers({ ok: false, reason: "blocked" });
    const page = await own();
    await page.press("keep.action");
    expect(alerts()).toEqual([words("setup.telegramErrors.blocked")]);
    expect(page.find("setup.telegramLink")?.getAttribute("href")).toContain("nonce-1");
    expect(primaries()).toHaveLength(1);
    await page.press("setup.stop");
    expect(page.find("setup.telegramLink")).toBeNull();
    expect(alerts()).toEqual([]);
  });

  it("changes nothing for another number, and says so", async () => {
    const page = await own({ sdk: { numberInToken: () => "+12125550199" } });
    await page.press("keep.action");
    expect(alerts()).toEqual([words("keep.errors.other_number")]);
    expect(page.says("keep.renew", { ends: words("number.ends.days", { days: 4 }) })).toBe(true);
    expect(page.says("keep.done", { date: "January 16" })).toBe(false);
  });

  it("goes on counting how long the check takes, also after a look at another tab", async () => {
    const checking = run(
      ownLinkedState(PASSKEY, inDays(4)),
      { type: "KEEP_REQUESTED" },
      { type: "PROOF_STARTED", at: NOW - 32_000 },
    );
    await screen(checking, 30);
    const soFar = () => document.querySelector('[role="timer"]')?.textContent;
    const clock = (seconds: string) => words("time.remainingSeconds", { minutes: 0, seconds });
    expect(soFar()).toBe(clock("32"));
    await act(async () => vi.advanceTimersByTime(5_000));
    expect(soFar()).toBe(clock("37"));
  });

  it("shows that this device is checking, and can be stopped", async () => {
    const page = await own({ prover: { prove: () => new Promise(() => undefined) } });
    await page.press("keep.action");
    expect(page.says("setup.steps.number.checking")).toBe(true);
    expect(page.says("setup.checking.body")).toBe(true);
    // Telegram has answered. Nobody has to say yes there again.
    expect(page.text()).not.toContain(words("keep.renew", { ends: "" }).slice(2));
    await page.press("setup.stop");
    expect(alerts()).toEqual([words("keep.errors.stopped")]);
  });

  it("asks for one more press when the wallet has closed again", async () => {
    const page = await own({ passkeys: { asks: () => true } });
    await page.press("keep.action");
    expect(page.says("tray.sending.approvePasskey", { method: "Touch ID" })).toBe(true);
    expect(primaries()).toHaveLength(1);
    await page.press("setup.confirm", { method: "Touch ID" });
    expect(page.says("keep.done", { date: "January 16" })).toBe(true);
  });
});

describe("a number of the person's own in a wallet that is gone with the page", () => {
  it("says so, and what to do before that", async () => {
    const page = await screen(ownLinkedState(TEST, inDays(1)), 1);
    expect(page.says("keep.passing", { ends: words("number.ends.day") })).toBe(true);
    // For longer would only be worse: nobody could turn it off.
    expect(page.find("keep.action")).toBeNull();

    const ended = await screen(ownLinkedState(TEST, inDays(0)), 1);
    expect(ended.says("keep.endedOwn")).toBe(true);
    expect(ended.find("keep.again")).not.toBeNull();
  });
});

describe("a practice number", () => {
  it("says when it ends, and offers no way to keep it", async () => {
    const practised = (days: number) => {
      const state = linkedState(PASSKEY, { attester: PRACTICE, ...inDays(days) });
      return screen(state, days, { config: practising });
    };
    const page = await practised(1);
    expect(page.says("number.ends.day")).toBe(true);
    expect(page.says("number.practice")).toBe(true);
    expect(page.find("keep.action")).toBeNull();

    const ended = await practised(0);
    expect(ended.says("keep.ended")).toBe(true);
    expect(ended.find("keep.again")).toBeNull();
    // Nothing here works without the link, so the one thing to do is to get another number.
    expect(primaries()).toHaveLength(1);
    await ended.press("off.again");
    expect(ended.says("setup.leadBack")).toBe(true);
  });
});

describe("once the link has ended", () => {
  it("has one thing to do: to link it again", async () => {
    const page = await screen(linkedState(PASSKEY, inDays(0)), 7);
    expect(page.says("keep.nobody")).toBe(true);
    expect(page.says("keep.ended")).toBe(true);
    expect(page.says("number.ready")).toBe(false);
    expect(primaries()).toHaveLength(1);
    // There is nothing to share or to turn off, and Stellar moves no number whose link has ended.
    const others = () =>
      ["number.share", "number.move", "number.off"].map((key) => page.find(key)?.disabled);
    expect(others()).toEqual([true, true, true]);

    await page.press("keep.again");
    expect(page.says("number.ends.days", { days: 7 })).toBe(true);
    expect(page.says("number.ready")).toBe(true);
    expect(page.find("keep.action")?.dataset.variant).toBe("ghost");
    expect(others()).toEqual([false, false, false]);
  });

  it("happens while somebody is looking", async () => {
    const page = await screen(linkedState(PASSKEY, inDays(2)), 7);
    await page.press("keep.action");
    const done = () => page.says("keep.done", { date: "December 24" });
    expect(done()).toBe(true);
    await act(async () => vi.advanceTimersByTime(7 * DAY));
    expect(page.find("keep.again")).not.toBeNull();
    expect(page.says("keep.nobody")).toBe(true);
    // What was true a week ago is not said next to it.
    expect(done()).toBe(false);
  });

  it("says that a number of one's own needs Telegram again", async () => {
    const page = await screen(ownLinkedState(PASSKEY, inDays(0)), 30);
    expect(page.says("keep.endedOwn")).toBe(true);
    // Telegram's word was for the time that is over.
    expect(page.says("number.confirmed")).toBe(false);
  });

  it("says when somebody else has the number by now", async () => {
    const page = await screen(linkedState(PASSKEY, inDays(0)), 7, {
      sdk: { claimDemoNumber: async () => ({ ok: false, error: "taken" }) },
    });
    await page.press("keep.again");
    expect(alerts()).toEqual([words("keep.errors.taken")]);
    // Somebody can pay it now: the other person. So the card does not say that nobody can.
    expect(page.says("keep.nobody")).toBe(false);
    expect(page.says("number.ready")).toBe(false);

    // To ask again gets the same answer, so that is not what the button offers.
    expect(page.find("keep.again")).toBeNull();
    expect(page.says("keep.ended")).toBe(false);
    expect(primaries()).toHaveLength(1);
    await page.press("off.again");
    expect(page.says("setup.leadBack")).toBe(true);
  });
});

describe("when it did not work", () => {
  it("has a sentence for every reason, next to the button and nowhere else", async () => {
    const reasons: KeepFailure[] = [
      "failed",
      "unknown",
      "no_money",
      "low_funds",
      "stopped",
      "cancelled",
      "no_answer",
      "wrong_network",
      "other_account",
      "changed",
      "wallet_failed",
      "other_number",
      "taken",
      "not_proven",
      "no_proof",
      "no_prover",
      "name_too_long",
    ];
    for (const reason of reasons) {
      const state = run(
        linkedState(PASSKEY),
        { type: "KEEP_REQUESTED" },
        { type: "KEEP_FAILED", reason, at: NOW },
      );
      const page = await screen(state, 7);
      expect(alerts(), reason).toEqual([words(`keep.errors.${reason}`)]);
      // The number is on as before, but not when it leads to somebody else.
      expect(page.says("number.ready"), reason).toBe(reason !== "taken");
    }
  });
});
