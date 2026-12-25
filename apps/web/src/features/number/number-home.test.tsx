// @vitest-environment happy-dom
import { act } from "react";
import { picturesInWords } from "@mergenpay/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config as siteConfig } from "@/lib/config";
import { formatPhone, phoneForSpeech } from "@/lib/format";
import type { State } from "@/state/machine";
import {
  DAY,
  NOW,
  OPTION,
  OWN,
  PASSKEY,
  PRACTICE,
  SMART,
  TELEGRAM,
  TEST,
  THEIRS,
  addressOf,
  config,
  deferred,
  hashOf,
  iso,
  linkedState,
  linkedTo,
  ownLinkedState,
  practising,
  run,
  txHref,
  unlinkedState,
  type World,
} from "@/state/test-kit";
import { leave, plain, show, words } from "../test-screen";
import NumberScreen from "./number-screen";

const support = vi.hoisted(() => ({ passkeySupport: vi.fn() }));
vi.mock("@mergenpay/passkey/support", async (original) => ({
  ...(await original<typeof import("@mergenpay/passkey/support")>()),
  ...support,
}));

beforeEach(() => {
  support.passkeySupport.mockResolvedValue("yes");
});
afterEach(async () => {
  await leave();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The second test wallet, which a number can move to from the first. */
const SECOND = { kind: "test", second: true } as const;
const dialog = () => document.querySelector('[role="dialog"]');
const paid = (state: State, id: string, over: Partial<{ amount: string; memo: string }> = {}) =>
  run(state, {
    type: "PAYMENT_ARRIVED",
    payment: {
      id,
      hash: hashOf("a"),
      from: addressOf("stranger"),
      amount: "5.0000000",
      currency: "USDC",
      at: iso(NOW),
      memo: null,
      ...over,
    },
    via: "poll",
    href: txHref(hashOf("a")),
    at: NOW,
  });

describe("the number at work", () => {
  it("shows the number, its three pictures and the wallet by name, and no address", async () => {
    vi.useFakeTimers({ now: NOW });
    const state = linkedState(THEIRS, { expiresAt: iso(NOW + 7 * DAY) });
    const page = await show(<NumberScreen />, { state });
    expect(page.text()).toContain(phoneForSpeech(OWN));
    expect(page.text()).toContain(OPTION.name);
    expect(page.all('[data-slot="pictures"]')[0]?.getAttribute("aria-label")).toBe(
      picturesInWords(40_217, "en"),
    );
    expect(page.says("number.ready")).toBe(true);
    expect(page.says("number.ends.days", { days: 7 })).toBe(true);
    expect(page.text()).not.toContain(THEIRS.address.slice(0, 6));
  });

  it("says that Telegram has confirmed a person's own number", async () => {
    const page = await show(<NumberScreen />, { state: ownLinkedState() });
    expect(page.says("number.confirmed")).toBe(true);
    // Nobody but us stands behind a made-up one, so nothing of that is said.
    const madeUp = await show(<NumberScreen />, { state: linkedState(PASSKEY) });
    expect(madeUp.says("number.confirmed")).toBe(false);
    expect(madeUp.text()).not.toContain("Telegram");
    expect(madeUp.says("number.practice")).toBe(false);
  });

  it("says that a practice number is one, and that nobody has confirmed it", async () => {
    vi.useFakeTimers({ now: NOW });
    const state = linkedState(PASSKEY, { attester: PRACTICE, expiresAt: iso(NOW + DAY) });
    const page = await show(<NumberScreen />, { state, config: practising });
    expect(page.says("number.practice")).toBe(true);
    expect(page.says("number.confirmed")).toBe(false);
    // Nobody is sent to Telegram either when the day is over.
    expect(page.text()).not.toContain("Telegram");
    // Once: on the card, and in no other place.
    expect(page.all('[data-slot="login-line"]')).toHaveLength(1);
  });

  it("lists what arrived, with the payer's words as plain text", async () => {
    const state = paid(linkedState(), "1", { memo: "<b>Lunch</b> https://example.com" });
    const page = await show(<NumberScreen />, { state });
    expect(page.says("number.plus", { money: "$5" })).toBe(true);
    expect(page.text()).toContain("<b>Lunch</b> https://example.com");
    expect(page.all("b")).toHaveLength(0);
    expect(page.all('a[href*="example.com"]')).toHaveLength(0);
    expect((await show(<NumberScreen />, { state: linkedState() })).says("number.nothingYet")).toBe(
      true,
    );
  });

  it("says for ten minutes that money arrived, and where it is", async () => {
    vi.useFakeTimers({ now: NOW });
    const page = await show(<NumberScreen />, { state: paid(linkedState(), "1") });
    const news = () => page.says("number.arrivedHere", { money: "$5" });
    expect(news()).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(9 * 60_000));
    expect(news()).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(2 * 60_000));
    expect(news()).toBe(false);
    expect(page.says("number.ready")).toBe(true);
  });

  it("names the wallet that the money is in", async () => {
    for (const [wallet, which] of [
      [PASSKEY, "passkey"],
      [TEST, "test"],
      [SECOND, "second"],
      [THEIRS, "own"],
    ] as const) {
      await show(<NumberScreen />, { state: linkedState(wallet) });
      const title = document.getElementById("balance-title");
      expect(plain(title?.firstElementChild?.textContent), which).toBe(
        words(`number.inWallet.${which}`, { wallet: OPTION.name }),
      );
    }
  });

  it("adds the wallet up in dollars once the rate is known", async () => {
    const balance = () => document.querySelector('[aria-labelledby="balance-title"]')?.textContent;
    await show(<NumberScreen />, { state: linkedState() });
    // Nothing is better than a wrong amount.
    expect(balance()).not.toContain("$");
    const rates = { at: iso(NOW), dollarsPer: { XLM: 0.1 } };
    await show(<NumberScreen />, {
      state: linkedState(),
      sdk: { fetchRates: async () => rates },
    });
    // 20 dollars and 100 XLM.
    expect(balance()).toContain("$30");
  });
});

describe("sharing it", () => {
  const address = `${OWN}*${siteConfig.federationDomain}`;

  it("gives only a practice number: a wallet without Mergen could not say that it is one", async () => {
    const writeText = vi.fn(async () => undefined);
    const state = linkedState(PASSKEY, { attester: PRACTICE });
    const page = await show(<NumberScreen />, { state, config: practising });
    vi.stubGlobal("navigator", { clipboard: { writeText }, languages: ["en"] });
    await page.press("number.share");
    const [text] = writeText.mock.calls[0] as unknown as [string];
    expect(text).toContain(formatPhone(OWN));
    expect(text).not.toContain("*");
  });

  it("copies a text that works in any wallet", async () => {
    const writeText = vi.fn(async () => undefined);
    const page = await show(<NumberScreen />, { state: linkedState() });
    vi.stubGlobal("navigator", { clipboard: { writeText }, languages: ["en"] });
    await page.press("number.share");
    const [text] = writeText.mock.calls[0] as unknown as [string];
    expect(text).toContain(formatPhone(OWN));
    expect(text).toContain(address);
  });

  it("gives only the number, when a wallet without Mergen could not pay it", async () => {
    const writeText = vi.fn(async () => undefined);
    const page = await show(<NumberScreen />, { state: linkedState(SMART) });
    vi.stubGlobal("navigator", { clipboard: { writeText }, languages: ["en"] });
    await page.press("number.share");
    const [text] = writeText.mock.calls[0] as unknown as [string];
    expect(text).toContain(formatPhone(OWN));
    expect(text).not.toContain("*");
  });

  it("sends nobody to our server with a person's own number", async () => {
    const writeText = vi.fn(async () => undefined);
    const state = linkedState(PASSKEY, { attester: TELEGRAM });
    const page = await show(<NumberScreen />, { state });
    vi.stubGlobal("navigator", { clipboard: { writeText }, languages: ["en"] });
    await page.press("number.share");
    const [text] = writeText.mock.calls[0] as unknown as [string];
    expect(text).toContain(formatPhone(OWN));
    expect(text).not.toContain("*");
  });

  it("goes to the apps of a phone, and closing them without sharing is fine", async () => {
    const share = vi.fn(() => Promise.reject(new DOMException("closed", "AbortError")));
    const writeText = vi.fn(async () => undefined);
    const page = await show(<NumberScreen />, { state: linkedState() });
    const matches = (query: string) => query.includes("coarse") || query.includes("min-width");
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: matches(query),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    vi.stubGlobal("navigator", { share, clipboard: { writeText }, languages: ["en"] });
    await page.press("number.share");
    expect(share).toHaveBeenCalledWith({ text: expect.stringContaining(address) });
    expect(writeText).not.toHaveBeenCalled();

    // A browser inside another app may have the function and refuse it. The press does something.
    share.mockRejectedValueOnce(new DOMException("not here", "NotAllowedError"));
    await page.press("number.share");
    expect(writeText).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(address));
  });
});

describe("changing the wallet behind it", () => {
  const choices = async (state: State) => {
    const page = await show(<NumberScreen />, { state });
    await page.press("number.move");
    const has = (key: string) => page.find(key) !== null;
    return {
      page,
      passkey: has("move.to.passkey") || has("move.to.passkeyBack"),
      // Of the two test wallets, the one that the number is not in.
      test: (["test", "second", "first"] as const).filter((name) => has(`move.to.${name}`)),
      own: has("move.to.own"),
    };
  };
  const chip = (page: Awaited<ReturnType<typeof show>>) =>
    page.all('[data-slot="wallet-chip"]').map((wallet) => wallet.textContent);

  it("offers every wallet but the one it is in, and nothing that cannot work", async () => {
    expect(await choices(linkedState(TEST))).toMatchObject({
      passkey: true,
      test: ["second"],
      own: true,
    });
    expect(await choices(linkedState(SECOND))).toMatchObject({
      passkey: true,
      test: ["first"],
      own: true,
    });
    expect(await choices(linkedState(PASSKEY))).toMatchObject({
      passkey: false,
      test: ["test"],
      own: true,
    });
    expect(await choices(linkedState(THEIRS))).toMatchObject({
      passkey: true,
      test: ["test"],
      own: false,
    });
  });

  it("offers no passkey where the browser has none, and still a wallet to move to", async () => {
    support.passkeySupport.mockResolvedValue("no");
    const { page, ...offered } = await choices(linkedState(TEST));
    expect(offered).toMatchObject({ passkey: false, test: ["second"], own: true });
    expect(page.says("move.to.alsoTestHint")).toBe(true);

    await page.press("move.to.second");
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { wallet: SECOND } });
    expect(page.says("move.done")).toBe(true);
    // The wallet on the card is another one, and its name says so.
    expect(chip(page)).toEqual([words("wallet.second")]);
    expect(page.text()).toContain(phoneForSpeech(OWN));

    // One that was made here before is there, whatever the browser says of itself.
    const before = linkedState(THEIRS);
    const { passkey } = await choices({
      ...before,
      wallets: { ...before.wallets, passkey: { address: PASSKEY.address } },
    });
    expect(passkey).toBe(true);
  });

  it("keeps the number on the screen, and says what stayed", async () => {
    const { page } = await choices(linkedState(TEST));
    expect(page.says("number.freeMoney")).toBe(true);
    await page.press("move.to.passkey");
    expect(dialog()).toBeNull();
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { wallet: PASSKEY } });
    expect(page.says("move.done")).toBe(true);
    expect(page.text()).toContain(phoneForSpeech(OWN));
    // Another wallet has another amount in it. What was in the old one did not come along.
    expect(page.says("number.inWallet.passkey")).toBe(true);
    // And what is in the new one did not come from there either.
    expect(page.says("number.stayedFree")).toBe(true);
    expect(page.says("number.freeMoney")).toBe(false);
  });

  it("does not call it free money in a wallet that somebody had already", async () => {
    const { page } = await choices(linkedState(TEST));
    await page.press("move.to.own");
    await act(async () => page.all('[role="dialog"] li button')[0]!.click());
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { wallet: THEIRS } });
    expect(page.says("number.stayed")).toBe(true);
    expect(page.says("number.stayedFree")).toBe(false);
  });

  it("says what becomes of the number in a wallet that goes with the page", async () => {
    const madeUp = await choices(linkedState(PASSKEY));
    expect(madeUp.page.says("move.to.testHint")).toBe(true);
    expect(madeUp.page.says("move.to.testHintOwn")).toBe(false);
    // Nobody can get a new number of their own, so they are told to bring it back in time.
    const own = await choices(ownLinkedState());
    expect(own.page.says("move.to.testHintOwn")).toBe(true);
  });

  /** The number at the step of the guide that is about another wallet. */
  const atMove = (state: State): State => ({
    ...state,
    guide: { ...state.guide, done: { ...state.guide.done, receive: true } },
  });
  const line = () => document.querySelector('[role="status"]')!;

  it("says how it goes in the place of the guide's button, and draws it once", async () => {
    const moving = run(atMove(linkedState()), { type: "MOVE_REQUESTED", to: null });
    await show(<NumberScreen />, { state: moving });
    expect(line().textContent).toBe(words("move.money"));
    expect(line().classList).toContain("opacity-0");
    expect(document.querySelector(".guide-action")?.textContent).toBe(words("move.money"));

    // Without the guide the line under the number is the only one to say it.
    await show(<NumberScreen />, { state: run(moving, { type: "GUIDE_HIDDEN" }) });
    expect(line().textContent).toBe(words("move.money"));
    expect(line().classList).not.toContain("opacity-0");
    expect(document.querySelector(".guide-action")).toBeNull();
  });

  it("says it under the number when another step of the guide is up", async () => {
    // The guide is at the first payment, and the person used the button under the number.
    const state = run(linkedState(), { type: "MOVE_REQUESTED", to: null });
    const page = await show(<NumberScreen />, { state });
    expect(line().textContent).toBe(words("move.money"));
    expect(line().classList).not.toContain("opacity-0");
    // Its own button keeps its place, and waits.
    const button = document.querySelector<HTMLButtonElement>(".guide-action button");
    expect(button?.textContent).toBe(words("guide.actions.receive", { money: "$1" }));
    expect(button?.disabled).toBe(true);
    expect(page.text().split(words("move.money"))).toHaveLength(2);
  });

  it("waits until the two payments of the last change have their answers", async () => {
    const state = linkedState(PASSKEY);
    const fresh = { status: "sending", href: null } as const;
    const sending = { ...state, guide: { ...state.guide, afterMove: { old: null, fresh } } };
    const page = await show(<NumberScreen />, { state: sending });
    expect(page.find("number.move")?.disabled).toBe(true);
    // Nothing is in the way of turning it off.
    expect(page.find("number.off")?.disabled).toBe(false);
  });

  it("says which wallet has to approve, with a way out", async () => {
    const answer = deferred<string>();
    const page = await show(<NumberScreen />, {
      state: atMove(linkedState(TEST)),
      wallets: { sign: () => answer.promise },
    });
    await page.press("guide.actions.move");
    await page.press("move.to.own");
    await act(async () => page.all('[role="dialog"] li button')[0]!.click());
    expect(dialog()).toBeNull();
    // The way out stands under these words, so they stay here although the guide started it.
    expect(line().textContent).toBe(words("move.approve", { wallet: OPTION.name }));
    expect(line().classList).not.toContain("opacity-0");
    for (const key of ["number.share", "number.move", "number.off"]) {
      expect(page.find(key)?.disabled, key).toBe(true);
    }
    await page.press("off.stop");
    expect(page.says("move.errors.stopped")).toBe(true);
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { wallet: TEST } });
  });
});

describe("turning it off", () => {
  const off = async (page: Awaited<ReturnType<typeof show>>) => {
    await page.press("number.off");
    // The slide has a way for people who use a keyboard or a screen reader.
    await page.press("off.slide");
    await page.press("off.keyboard");
  };

  it("asks first, and keeping it on is always possible", async () => {
    const page = await show(<NumberScreen />, { state: linkedState() });
    await page.press("number.off");
    expect(page.says("off.body")).toBe(true);
    await page.press("off.keep");
    expect(dialog()).toBeNull();
    expect(page.state().mine.kind).toBe("linked");
    expect(page.sdk.revokeDemoNumber).not.toHaveBeenCalled();
  });

  it("shows that it is off, and that this was checked", async () => {
    const page = await show(<NumberScreen />, {
      state: linkedState(),
      sdk: { resolvePhone: async () => ({ status: "none", path: "server" }) },
      fetch: async () => new Response("{}", { status: 404 }),
    });
    const toTop = vi.spyOn(window, "scrollTo").mockReturnValue(undefined);
    await off(page);
    expect(page.says("off.doneTitle")).toBe(true);
    expect(page.says("off.checked")).toBe(true);
    expect(page.text()).toContain(phoneForSpeech(OWN));
    // The slide was at the end of the screen before, and this one starts at its top.
    expect(toTop).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: "instant" });
    // The money is where it was.
    expect(page.says("number.inWallet.test")).toBe(true);
  });

  it("goes on with trying to pay it, and after that with a new number", async () => {
    const primary = () =>
      [...document.querySelectorAll('[data-slot="button"][data-variant="default"]')].map((button) =>
        plain(button.textContent),
      );
    const off = unlinkedState();
    await show(<NumberScreen />, { state: off });
    expect(primary()).toEqual([words("off.payAgain")]);
    const tried = { ...off.guide, done: { ...off.guide.done, blocked: true } };
    await show(<NumberScreen />, { state: { ...off, guide: tried } });
    expect(primary()).toEqual([words("off.again")]);
  });

  it("ends with the person's own number, where Stellar can check it", async () => {
    const off = unlinkedState(PASSKEY);
    const over = { ...off, guide: { ...off.guide, done: { ...off.guide.done, blocked: true } } };
    const offered = async (state: State, world: World = {}) =>
      (await show(<NumberScreen />, { state, ...world })).find("setup.ownNumber") !== null;
    const directory = { ...config.directory, telegram: null };
    expect(await offered(over, { config: { directory } })).toBe(false);
    // Before that there is one more thing to see, and it is about this number.
    expect(await offered(off)).toBe(false);

    const page = await show(<NumberScreen />, { state: over });
    await page.press("setup.ownNumber");
    expect(page.state().mine).toMatchObject({
      kind: "setup",
      how: "passkey",
      source: "telegram",
      wallet: PASSKEY,
    });

    // The number led to a test wallet last. The person's own goes to the wallet that stays.
    const moved = unlinkedState(TEST);
    const later = await show(<NumberScreen />, {
      state: {
        ...moved,
        wallets: { ...moved.wallets, passkey: PASSKEY },
        guide: { ...moved.guide, done: { ...moved.guide.done, blocked: true } },
      },
    });
    await later.press("setup.ownNumber");
    expect(later.state().mine).toMatchObject({ kind: "setup", how: "passkey", wallet: PASSKEY });
  });

  it("does not say it was checked when that was not possible, or when it still shows", async () => {
    const offline = await show(<NumberScreen />, {
      state: linkedState(),
      sdk: { resolvePhone: async () => ({ status: "unavailable" }) },
      fetch: () => Promise.reject(new Error("offline")),
    });
    await off(offline);
    expect(offline.says("off.couldNotCheck")).toBe(true);
    const still = await show(<NumberScreen />, {
      state: linkedState(),
      sdk: { resolvePhone: async () => ({ status: "none", path: "server" }) },
      fetch: async () => new Response("{}", { status: 200 }),
    });
    await off(still);
    expect(still.says("off.stillFound")).toBe(true);
  });

  it("says that the number is still on when it did not work", async () => {
    const page = await show(<NumberScreen />, {
      state: linkedState(),
      sdk: {
        revokeDemoNumber: async () => ({ ok: false, error: "timeout", hash: hashOf("e") }),
        readDirectory: async () => linkedTo(addressOf("owner")),
      },
    });
    await off(page);
    expect(page.all('[role="alert"]')[0]?.textContent).toBeTruthy();
    expect(page.says("off.errors.failed")).toBe(true);
    expect(page.find("number.off")?.disabled).toBe(false);
  });

  it("goes on with paying it, or with a new number in the same kind of wallet", async () => {
    const page = await show(<NumberScreen />, { state: linkedState(PASSKEY) });
    await off(page);
    await page.press("off.payAgain");
    expect(page.state()).toMatchObject({ tab: "pay", pay: { prefill: "own" } });
    await page.press("off.again");
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { wallet: PASSKEY } });
  });
});
