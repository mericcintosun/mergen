// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { telegramLogin } from "@/lib/deployment";
import { phoneForSpeech } from "@/lib/format";
import { createInitialState } from "@/state/machine";
import {
  NOW,
  OPTION,
  OWN,
  PASSKEY,
  REAL,
  SMART,
  THEIRS,
  config,
  deferred,
  run,
  type World,
} from "@/state/test-kit";
import { leave, show, words } from "../test-screen";
import { SetupScreen } from "./setup-screen";
import { askTelegram } from "./telegram";

const support = vi.hoisted(() => ({ passkeySupport: vi.fn(), unlockMethod: vi.fn() }));
vi.mock("@mergenpay/passkey/support", () => support);
// Only the window is a stand-in here. The link and what listens behind it are the real ones.
vi.mock("./telegram", async (original) => ({
  ...(await original<typeof import("./telegram")>()),
  askTelegram: vi.fn(),
}));

beforeEach(() => {
  support.passkeySupport.mockResolvedValue("yes");
  support.unlockMethod.mockReturnValue("touch-id");
  vi.mocked(askTelegram).mockResolvedValue({ ok: true, idToken: "token" });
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

  it("offers the person's own number only where Stellar can check it", async () => {
    const directory = { ...config.directory, telegram: null };
    const without = await show(<SetupScreen />, { config: { directory } });
    expect(without.find("setup.ownNumber")).toBeNull();
    const page = await show(<SetupScreen />);
    expect(page.find("setup.ownNumber")).not.toBeNull();
    // Right under "Start": it is what somebody who likes this wants to do next.
    const labels = [...document.querySelectorAll('[data-slot="button"]')].map((b) => b.textContent);
    expect(labels.slice(0, 2)).toEqual([words("setup.start"), words("setup.ownNumber")]);
  });
});

/** The screen that offers to go to Telegram. */
const chosen = async (world: World = {}) => {
  const page = await show(<SetupScreen />, world);
  await page.press("setup.ownNumber");
  return page;
};

describe("a number of the person's own", () => {
  it("needs one more thing of the person, and says so", async () => {
    const page = await chosen();
    expect(page.says("setup.leadOwn")).toBe(true);
    expect(page.says("setup.steps.number.titleOwn")).toBe(true);
    expect(page.says("setup.steps.number.prove")).toBe(true);
    // The card shows the start of a made-up number only while one is on its way.
    expect(page.text()).not.toContain("+44");
    // Nothing runs while the app waits for them, so nothing turns.
    expect(document.querySelector("li [class*=spin]")).toBeNull();
    await page.press("setup.telegram");
    expect(askTelegram).toHaveBeenCalledExactlyOnceWith(
      { clientId: "42", nonce: "nonce-1", language: "en" },
      telegramLogin,
    );
    expect(page.state().mine).toMatchObject({ claim: { number: REAL, source: "telegram" } });
  });

  it("can be a made-up one after all, one press away", async () => {
    const page = await chosen();
    await page.press("setup.madeUp");
    expect(page.state().mine).toMatchObject({ claim: { number: OWN, source: "demo" } });
  });

  it("stays on the same screen when the window was closed, and says what else can help", async () => {
    const page = await chosen();
    vi.mocked(askTelegram).mockResolvedValueOnce({ ok: false, reason: "closed" });
    await page.press("setup.telegram");
    expect(page.all('[role="alert"]')).toHaveLength(0);
    for (const reason of ["inside_telegram", "refused"] as const) {
      vi.mocked(askTelegram).mockResolvedValueOnce({ ok: false, reason });
      await page.press("setup.telegram");
      expect(page.says(`setup.telegramErrors.${reason}`)).toBe(true);
    }
    expect(page.find("setup.telegram")).not.toBeNull();
    // A link would help with none of these.
    expect(page.find("setup.telegramLink")).toBeNull();
  });

  it("is checked by the device, which says how long that takes and how long it has been", async () => {
    vi.useFakeTimers({ now: NOW });
    const proof = deferred<Uint8Array>();
    const page = await chosen({ prover: { prove: () => proof.promise } });
    await page.press("setup.telegram");
    expect(steps()).toEqual(["done", "active", "waiting"]);
    for (const key of ["steps.number.checking", "checking.body", "checking.keep"])
      expect(page.says(`setup.${key}`), key).toBe(true);
    // The number is on the card already.
    expect(page.text()).toContain(phoneForSpeech(REAL));

    const timer = page.all('[role="timer"]')[0]!;
    expect(timer.textContent).toBe("0:00");
    await act(() => vi.advanceTimersByTimeAsync(12_000));
    expect(timer.textContent).toBe("0:12");
    // Nothing that looks like progress: how far it is cannot be known.
    expect(page.text()).not.toContain("%");
    expect(page.all('[role="progressbar"]')).toHaveLength(0);

    await act(async () => proof.resolve(new Uint8Array(4)));
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { number: REAL } });
  });

  it("can be stopped meanwhile", async () => {
    const page = await chosen({ prover: { prove: () => new Promise(() => undefined) } });
    await page.press("setup.telegram");
    await page.press("setup.stop");
    expect(page.says("setup.errors.stopped")).toBe(true);
    expect(page.find("setup.retry")).not.toBeNull();
  });

  it("says what to do when this device cannot check it, and goes to Telegram again", async () => {
    let tries = 0;
    const page = await chosen({
      prover: {
        prove: async () => {
          if (++tries === 1) throw new Error("too little memory");
          return new Uint8Array(4);
        },
      },
    });
    await page.press("setup.telegram");
    expect(page.says("setup.errors.no_proof")).toBe(true);
    // The device's own words for it stay inside.
    expect(page.text()).not.toContain("memory");
    expect(steps()).toEqual(["done", "error", "waiting"]);
    await page.press("setup.retry");
    await page.press("setup.telegram");
    expect(askTelegram).toHaveBeenCalledTimes(2);
    expect(page.state().mine.kind).toBe("linked");
  });

  it("says to shorten the name when Telegram's answer is too long, in plain words", async () => {
    // What packages/telegram-proof says before it starts anything.
    const raw = "Telegram's answer is too long: 1793 letters, and 1792 fit.";
    const page = await chosen({ prover: { prove: () => Promise.reject(new Error(raw)) } });
    await page.press("setup.telegram");
    expect(page.says("setup.errors.name_too_long")).toBe(true);
    expect(page.says("setup.errors.no_proof")).toBe(false);
    expect(page.text()).not.toContain("1793");
    expect(steps()).toEqual(["done", "error", "waiting"]);
    expect(page.find("setup.retry")).not.toBeNull();
  });

  it("asks for a press when the wallet has closed again, and once more if it stays closed", async () => {
    const answers = ["cancelled", null] as const;
    let asked = 0;
    const page = await chosen({
      passkeys: { asks: () => true, unlock: async () => answers[asked++] ?? null },
    });
    await page.press("setup.telegram");
    expect(steps()).toEqual(["done", "done", "active"]);
    expect(page.says("tray.sending.approvePasskey", { method: "Touch ID" })).toBe(true);
    await page.press("setup.confirm", { method: "Touch ID" });
    expect(page.says("open.errors.cancelled")).toBe(true);
    await page.press("setup.confirm", { method: "Touch ID" });
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { number: REAL } });
  });
});

describe("where the browser opens no window for the page", () => {
  const yes = { event: "auth_result", result: "id-token" };
  let open: MockInstance<Window["open"]>;

  beforeEach(async () => {
    // The whole way from the press: the real code asks, and gets what a page blocker leaves of
    // `window.open`. Whatever the browser's own settings say, it opens nothing and gives nothing.
    const real = await vi.importActual<typeof import("./telegram")>("./telegram");
    vi.mocked(askTelegram).mockImplementation(real.askTelegram);
    open = vi.spyOn(window, "open").mockReturnValue(null);
  });
  afterEach(() => open.mockRestore());

  /** The screen after a press that opened nothing. */
  const blocked = async (world: World = {}) => {
    const page = await chosen(world);
    await page.press("setup.telegram");
    return page;
  };
  const link = () => document.querySelector<HTMLAnchorElement>("a[target]");

  /** What a page says to this one, from the tab that the browser opened for the link. */
  async function hears(data: object, origin = window.location.origin) {
    const tab = { close: vi.fn() };
    const message = Object.assign(new Event("message"), {
      data: JSON.stringify(data),
      origin,
      source: tab,
    });
    await act(async () => void window.dispatchEvent(message));
    return tab;
  }
  /** The person looks at this page again. */
  const comesBack = () => act(async () => void window.dispatchEvent(new Event("focus")));

  /**
   * A press on the link, as far as the app has a part in it. True when the app left the rest to
   * the browser. The one of these tests would go and fetch the page, so it is stopped there.
   */
  async function pressLink(): Promise<boolean> {
    let left = false;
    const afterTheApp = (event: Event) => {
      left = !event.defaultPrevented;
      event.preventDefault();
    };
    document.addEventListener("click", afterTheApp, { once: true });
    await act(async () => link()!.click());
    return left;
  }

  /**
   * A press of another kind on the link. What comes back is every press that the app left to the
   * browser, each stopped there as in `pressLink`.
   */
  async function pressWith(type: string, how: MouseEventInit = {}): Promise<MouseEvent[]> {
    const left: MouseEvent[] = [];
    const afterTheApp = (event: Event) => {
      if (!event.defaultPrevented) left.push(event as MouseEvent);
      event.preventDefault();
    };
    const kinds = ["click", "auxclick", "contextmenu"];
    for (const kind of kinds) document.addEventListener(kind, afterTheApp);
    const press = new MouseEvent(type, { bubbles: true, cancelable: true, ...how });
    await act(async () => void link()!.dispatchEvent(press));
    for (const kind of kinds) document.removeEventListener(kind, afterTheApp);
    return left;
  }
  /** The person goes to another tab, or returns from it. */
  async function tabIs(shown: boolean) {
    const state = vi.spyOn(document, "visibilityState", "get");
    state.mockReturnValue(shown ? "visible" : "hidden");
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    state.mockRestore();
  }

  it("offers Telegram as a link in the place of the button, to the same address", async () => {
    const page = await blocked();
    expect(open).toHaveBeenCalledTimes(1);
    const [address, name] = open.mock.calls[0]!;
    expect(page.says("setup.telegramErrors.blocked")).toBe(true);
    expect(page.all('[role="alert"]')).toHaveLength(1);

    expect(page.find("setup.telegramLink")).toBe(link());
    expect(link()?.href).toBe(String(address));
    expect(Object.fromEntries(new URL(link()!.href).searchParams)).toEqual({
      response_type: "post_message",
      client_id: "42",
      redirect_uri: `${window.location.origin}/app`,
      scope: "openid phone",
      nonce: "nonce-1",
      lang: "en",
    });
    // The same window by name, and its page may answer this one.
    expect(link()?.target).toBe(name);
    expect(link()?.target).toBe("mergen_telegram");
    expect(link()?.rel).toBe("opener");

    // The button would open nothing again. The link is the one thing to press, and it is where
    // the keyboard is.
    expect(page.find("setup.telegram")).toBeNull();
    expect(page.all('[data-slot="button"][data-variant="default"]')).toEqual([link()]);
    expect(document.activeElement).toBe(link());
    expect(page.find("setup.madeUp")).not.toBeNull();
  });

  it("leaves the press on the link to the browser, and opens nothing itself", async () => {
    await blocked();
    expect(await pressLink()).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("takes the answer that Telegram's page hands to this one, and goes on", async () => {
    const page = await blocked();
    const tab = await hears(yes);
    expect(page.sdk.claimProvenNumber).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ idToken: "id-token" }),
    );
    expect(page.state().mine).toMatchObject({ claim: { number: REAL, source: "telegram" } });
    expect(tab.close).toHaveBeenCalledTimes(1);
  });

  it("takes no answer from any other origin", async () => {
    const page = await blocked();
    const tab = await hears({ ...yes, result: "forged" }, "https://oauth.telegram.org");
    await hears({ ...yes, result: "forged" }, "https://example.com");
    expect(page.sdk.claimProvenNumber).not.toHaveBeenCalled();
    expect(tab.close).not.toHaveBeenCalled();
    expect(page.state().mine).toMatchObject({ kind: "setup", proof: { nonce: "nonce-1" } });
    expect(page.says("setup.telegramErrors.blocked")).toBe(true);
    expect(link()).not.toBeNull();
  });

  it("says so when Telegram shared nothing, and the link is there for another try", async () => {
    const page = await blocked();
    await hears({ event: "auth_result", error: "access_denied" });
    expect(page.says("setup.telegramErrors.refused")).toBe(true);
    expect(page.says("setup.telegramErrors.blocked")).toBe(false);
    expect(page.sdk.claimProvenNumber).not.toHaveBeenCalled();
    expect(link()).not.toBeNull();
    await hears(yes);
    expect(page.state().mine).toMatchObject({ claim: { number: REAL, source: "telegram" } });
  });

  it("says what can help when the person is back and nothing has come", async () => {
    const page = await blocked();
    // Nothing was pressed yet, so nothing is missing.
    await comesBack();
    expect(page.says("setup.telegramErrors.blocked")).toBe(true);

    await pressLink();
    await comesBack();
    expect(page.says("setup.telegramErrors.no_answer")).toBe(true);
    expect(page.all('[role="alert"]')).toHaveLength(1);
    expect(link()).not.toBeNull();

    // A no is an answer. Coming back after it changes nothing.
    await pressLink();
    await hears({ event: "auth_result", error: "access_denied" });
    await comesBack();
    expect(page.says("setup.telegramErrors.refused")).toBe(true);

    // A phone says that its tab is shown again, and nothing about a window.
    await pressLink();
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(page.says("setup.telegramErrors.no_answer")).toBe(true);
  });

  it("makes a plain press of one that would open a tab with no way back", async () => {
    const page = await blocked();
    // The middle button. The browser gives such a tab no way to answer, so the app presses.
    const plain = [{ type: "click", button: 0, held: false }];
    const seen = (left: MouseEvent[]) =>
      left.map(({ type, button, metaKey, ctrlKey, shiftKey, altKey }) => ({
        type,
        button,
        held: metaKey || ctrlKey || shiftKey || altKey,
      }));
    expect(seen(await pressWith("auxclick", { button: 1 }))).toEqual(plain);
    await comesBack();
    expect(page.says("setup.telegramErrors.no_answer")).toBe(true);

    // The same with a key held, which opens a tab or a window of that kind too.
    for (const key of ["metaKey", "ctrlKey", "shiftKey", "altKey"] as const)
      expect(seen(await pressWith("click", { [key]: true })), key).toEqual(plain);
    // Other buttons open nothing, and stay the browser's.
    expect(seen(await pressWith("auxclick", { button: 2 }))).toMatchObject([{ type: "auxclick" }]);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("takes leaving the page after the link's menu for a visit to Telegram", async () => {
    const page = await blocked();
    // The menu is the browser's. It can open the link in a tab, and tells the page nothing.
    expect(await pressWith("contextmenu", { button: 2 })).toHaveLength(1);
    // The menu closed again: nobody went anywhere.
    await comesBack();
    expect(page.says("setup.telegramErrors.blocked")).toBe(true);

    await tabIs(false);
    await tabIs(true);
    expect(page.says("setup.telegramErrors.no_answer")).toBe(true);
    expect(page.all('[role="alert"]')).toHaveLength(1);

    // Without the menu, another tab is only another tab.
    await hears({ event: "auth_result", error: "access_denied" });
    await tabIs(false);
    await tabIs(true);
    expect(page.says("setup.telegramErrors.refused")).toBe(true);
  });

  it("stops listening when the person takes a made-up number instead", async () => {
    const page = await blocked();
    await page.press("setup.madeUp");
    expect(page.state().mine).toMatchObject({ claim: { number: OWN, source: "demo" } });
    const tab = await hears(yes);
    expect(tab.close).not.toHaveBeenCalled();
    expect(page.sdk.claimProvenNumber).not.toHaveBeenCalled();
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
    // The wallet that was made is still there, and "Start" goes on with it.
    expect(steps()).toEqual(["done", "waiting", "waiting"]);
    expect(page.find("setup.start")).not.toBeNull();
  });

  it("brings a step into view when it starts, and again when it waits for the person", async () => {
    const shown = vi.spyOn(Element.prototype, "scrollIntoView").mockReturnValue(undefined);
    const page = await show(<SetupScreen />);
    const steps = () =>
      shown.mock.contexts.map((step) => (step as Element).getAttribute("data-step"));
    await page.press("setup.ownNumber");
    expect(page.find("setup.telegram")).not.toBeNull();
    // The buttons for the login lie over the bottom edge: the step has to be clear of them.
    expect(steps().slice(-2)).toEqual(["number", "number"]);
    const step = document.querySelector('li[data-step="number"]')!;
    expect(step.classList).toContain("scroll-mb-[88px]");
    shown.mockRestore();
  });

  it("keeps what to press in view while it waits for it", async () => {
    const stays = () => document.querySelector(".edge-action")?.textContent ?? "";
    await show(<SetupScreen />, { state: failed("taken", true) });
    expect(stays()).toContain(words("setup.errors.taken"));
    expect(stays()).toContain(words("setup.retry"));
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
