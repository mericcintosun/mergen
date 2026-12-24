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
  deferred,
  hashOf,
  iso,
  linkedState,
  linkedTo,
  ownLinkedState,
  practising,
  run,
  txHref,
} from "@/state/test-kit";
import { leave, show, words } from "../test-screen";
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
    const writeText = vi.fn();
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
    await page.press("move.to.passkey");
    expect(dialog()).toBeNull();
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { wallet: PASSKEY } });
    expect(page.says("move.done")).toBe(true);
    expect(page.text()).toContain(phoneForSpeech(OWN));
  });

  it("says which wallet has to approve, with a way out", async () => {
    const answer = deferred<string>();
    const page = await show(<NumberScreen />, {
      state: linkedState(TEST),
      wallets: { sign: () => answer.promise },
    });
    await page.press("number.move");
    await page.press("move.to.own");
    await act(async () => page.all('[role="dialog"] li button')[0]!.click());
    expect(dialog()).toBeNull();
    expect(page.says("move.approve", { wallet: OPTION.name })).toBe(true);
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
    await off(page);
    expect(page.says("off.doneTitle")).toBe(true);
    expect(page.says("off.checked")).toBe(true);
    expect(page.text()).toContain(phoneForSpeech(OWN));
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
