// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { phoneForSpeech } from "@/lib/format";
import { createInitialState, type SetupFailure } from "@/state/machine";
import {
  NOW,
  OWN,
  PASSKEY,
  PRACTISED,
  REAL,
  deferred,
  practising,
  run,
  type World,
} from "@/state/test-kit";
import { leave, plain, show, words } from "../test-screen";
import { SetupScreen } from "./setup-screen";

// The two logins as they are on the public site: Telegram's window is another site, and the
// practice login is a page of this one. In the sandbox there is only the pretend Telegram
// (setup-screen.test.tsx).
const TELEGRAM_SITE = "https://oauth.telegram.org";
vi.mock("@/lib/deployment", async (original) => ({
  ...(await original<typeof import("@/lib/deployment")>()),
  telegramLogin: "https://oauth.telegram.org/auth",
}));
vi.mock("@mergenpay/passkey/support", () => ({
  passkeySupport: async () => "yes",
  unlockMethod: () => "touch-id",
}));

/** The window that the browser would open. It shows nothing. */
const fakeWindow = () => ({
  closed: false,
  focus: vi.fn(),
  close: vi.fn(function (this: { closed: boolean }) {
    this.closed = true;
  }),
});
let popup: ReturnType<typeof fakeWindow>;
let open: MockInstance<Window["open"]>;

beforeEach(() => {
  popup = fakeWindow();
  open = vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
});
afterEach(async () => {
  await leave();
  open.mockRestore();
  vi.useRealTimers();
});

const HERE = window.location.origin;
const yes = { event: "auth_result", result: "id-token" };
const no = { event: "auth_result", error: "access_denied" };

/** What the page in the window says to this one. */
async function says(data: object, origin = HERE, source: unknown = popup) {
  const message = Object.assign(new Event("message"), {
    data: JSON.stringify(data),
    origin,
    source,
  });
  await act(async () => void window.dispatchEvent(message));
}

/** The screen that asks for a login, on a site with both. */
const chosen = async (world: World = {}) => {
  const page = await show(<SetupScreen />, { config: practising, ...world });
  await page.press("setup.ownNumber");
  return page;
};
const buttons = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="button"]')].map((button) => ({
    words: plain(button.textContent),
    filled: button.dataset.variant === "default",
  }));

describe("a login for somebody who only wants to see it", () => {
  it("is a quiet line under the button for Telegram", async () => {
    await chosen();
    expect(buttons()).toEqual([
      { words: words("setup.telegram"), filled: true },
      { words: words("setup.practice.offer"), filled: false },
      { words: words("setup.madeUp"), filled: false },
    ]);
  });

  it("is not offered where there is none", async () => {
    const page = await chosen({ config: {} });
    expect(page.find("setup.practice.offer")).toBeNull();
    expect(buttons()).toHaveLength(2);
  });

  it("opens our own page in the window, with a question of its own", async () => {
    const page = await chosen();
    await page.press("setup.practice.offer");
    expect(open).toHaveBeenCalledTimes(1);
    const address = new URL(String(open.mock.calls[0]![0]));
    expect(address.origin + address.pathname).toBe(`${HERE}/practice-login`);
    expect(Object.fromEntries(address.searchParams)).toMatchObject({
      client_id: "43",
      nonce: "nonce-2",
      lang: "en",
    });

    // Telegram's window has its own, and nothing about the practice login is in it.
    await page.press("setup.telegram");
    const telegram = new URL(String(open.mock.calls[1]![0]));
    expect(telegram.origin).toBe(TELEGRAM_SITE);
    expect(Object.fromEntries(telegram.searchParams)).toMatchObject({
      client_id: "42",
      nonce: "nonce-1",
    });
  });

  it("tells our own page a number that is free, and Telegram none", async () => {
    const page = await chosen({
      sdk: { resolvePhone: async () => ({ status: "none", path: "blind" }) },
    });
    await page.press("setup.practice.offer");
    await page.press("setup.telegram");
    const [practice, telegram] = open.mock.calls.map(([url]) => new URL(String(url)));
    const [free] = vi.mocked(page.sdk.resolvePhone).mock.calls[0]!;
    expect(practice!.searchParams.get("start")).toBe(free.slice(-2));
    expect(telegram!.searchParams.has("start")).toBe(false);
    // Its last two digits are enough. No address has a phone number in it.
    expect(practice!.search).not.toContain(free.slice(1));
  });

  it("says which window is open, for as long as it is", async () => {
    const page = await chosen();
    expect(page.says("setup.open.practice")).toBe(false);
    await page.press("setup.practice.offer");
    expect(page.says("setup.open.practice")).toBe(true);
    await page.press("setup.telegram");
    expect(page.says("setup.open.telegram")).toBe(true);
    expect(page.says("setup.open.practice")).toBe(false);
    await says(no, TELEGRAM_SITE);
    expect(page.says("setup.open.telegram")).toBe(false);
  });

  it("goes on like the real one, and says at every step that it is practice", async () => {
    const proof = deferred<Uint8Array>();
    const page = await chosen({ prover: { prove: () => proof.promise } });
    // Up to here nobody has chosen it, so the steps speak of the person's own number.
    expect(page.says("setup.steps.number.titleOwn")).toBe(true);
    await page.press("setup.practice.offer");
    await says(yes);
    expect(popup.close).toHaveBeenCalledTimes(1);

    expect(page.says("setup.leadPractice")).toBe(true);
    expect(page.says("setup.steps.number.titlePractice")).toBe(true);
    expect(page.says("setup.steps.number.checkingPractice")).toBe(true);
    // The device does the same work, and says the same about it.
    expect(page.says("setup.checking.body")).toBe(true);
    expect(page.text()).toContain(phoneForSpeech(PRACTISED));
    expect(page.text()).not.toContain("Telegram");

    await act(async () => proof.resolve(new Uint8Array(4)));
    expect(page.sdk.claimProvenNumber).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ idToken: "id-token", practice: true }),
    );
    expect(page.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: PRACTISED, source: "practice", wallet: PASSKEY },
    });
  });

  it("listens to the page that was opened, and not to the other login", async () => {
    const page = await chosen();
    await page.press("setup.practice.offer");
    await says({ ...yes, result: "from elsewhere" }, TELEGRAM_SITE);
    await says({ ...yes, result: "from elsewhere" }, HERE, fakeWindow());
    expect(page.sdk.claimProvenNumber).not.toHaveBeenCalled();
    await says(yes);
    expect(page.state().mine).toMatchObject({ claim: { source: "practice" } });

    // And our own page can say nothing in Telegram's name.
    const other = await chosen();
    popup = fakeWindow();
    open.mockReturnValue(popup as unknown as Window);
    await other.press("setup.telegram");
    await says({ ...yes, result: "from elsewhere" }, HERE);
    expect(other.sdk.claimProvenNumber).not.toHaveBeenCalled();
    await says(yes, TELEGRAM_SITE);
    expect(other.state().mine).toMatchObject({ claim: { number: REAL, source: "telegram" } });
  });

  it("says so when the person left it, and Telegram is still the filled button", async () => {
    const page = await chosen();
    await page.press("setup.practice.offer");
    await says(no);
    expect(page.says("setup.practice.errors.refused")).toBe(true);
    expect(page.text()).not.toContain(words("setup.telegramErrors.refused"));
    expect(buttons()[0]).toEqual({ words: words("setup.telegram"), filled: true });
  });

  it("leaves a made-up number one press away", async () => {
    const page = await chosen();
    await page.press("setup.madeUp");
    expect(page.state().mine).toMatchObject({ claim: { number: OWN, source: "demo" } });
  });
});

describe("where the browser opens no window for it", () => {
  const links = () => [...document.querySelectorAll<HTMLAnchorElement>("a[target]")];
  const blocked = async (press: string) => {
    open.mockReturnValue(null);
    const page = await chosen();
    await page.press(press);
    return page;
  };
  /** The link in front, as far as the app has a part in the press. The rest is the browser's. */
  const pressLink = (link: HTMLAnchorElement) => {
    document.addEventListener("click", (event) => event.preventDefault(), { once: true });
    return act(async () => link.click());
  };

  it("puts the login that was pressed in front, as a link to the same address", async () => {
    const page = await blocked("setup.practice.offer");
    expect(page.says("setup.practice.errors.blocked")).toBe(true);
    expect(page.all('[role="alert"]')).toHaveLength(1);
    expect(buttons()).toEqual([
      { words: words("setup.practice.link"), filled: true },
      { words: words("setup.telegramLink"), filled: false },
      { words: words("setup.madeUp"), filled: false },
    ]);
    const [front, other] = links();
    expect(front!.href).toBe(String(open.mock.calls[0]![0]));
    expect(front!.rel).toBe("opener");
    expect(new URL(other!.href).origin).toBe(TELEGRAM_SITE);
    // The button is gone, so somebody with a keyboard goes on from the link.
    expect(document.activeElement).toBe(front);
    // The steps speak of it from now on.
    expect(page.says("setup.steps.number.provePractice")).toBe(true);
  });

  it("offers it as a link too when it was Telegram's window that did not open", async () => {
    const page = await blocked("setup.telegram");
    expect(page.says("setup.telegramErrors.blocked")).toBe(true);
    expect(buttons().map((button) => button.words)).toEqual([
      words("setup.telegramLink"),
      words("setup.practice.offer"),
      words("setup.madeUp"),
    ]);
    expect(document.activeElement).toBe(links()[0]);
    expect(new URL(links()[1]!.href).pathname).toBe("/practice-login");
  });

  it("knows from where an answer comes which login it is of", async () => {
    const first = await blocked("setup.practice.offer");
    await says(yes, TELEGRAM_SITE, { close: vi.fn() });
    expect(first.state().mine).toMatchObject({ claim: { number: REAL, source: "telegram" } });

    const second = await blocked("setup.telegram");
    await says(yes, HERE, { close: vi.fn() });
    expect(second.state().mine).toMatchObject({ claim: { number: PRACTISED, source: "practice" } });
  });

  it("speaks of the link that was pressed when nothing has come back", async () => {
    const page = await blocked("setup.practice.offer");
    await pressLink(links()[0]!);
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expect(page.says("setup.practice.errors.no_answer")).toBe(true);

    await pressLink(links()[1]!);
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expect(page.says("setup.telegramErrors.no_answer")).toBe(true);
    expect(page.all('[role="alert"]')).toHaveLength(1);
  });
});

describe("when practising does not work", () => {
  const failed = (reason: SetupFailure, source: "practice" | "telegram" = "practice") =>
    run(
      createInitialState(),
      { type: "SETUP_STARTED", how: "passkey", source },
      { type: "SETUP_WALLET", wallet: PASSKEY },
      { type: "SETUP_FAILED", reason, at: NOW },
    );
  const at = (reason: SetupFailure, source?: "practice" | "telegram") =>
    show(<SetupScreen />, { state: failed(reason, source), config: practising });

  it("says why in the words of the practice login", async () => {
    for (const reason of ["taken", "not_proven"] as const) {
      expect((await at(reason)).says(`setup.practice.errors.${reason}`), reason).toBe(true);
      const real = await at(reason, "telegram");
      expect(real.says(`setup.errors.${reason}`), reason).toBe(true);
      expect(real.says(`setup.practice.errors.${reason}`), reason).toBe(false);
    }
    // What this device could not do is the same for both.
    expect((await at("no_proof")).says("setup.errors.no_proof")).toBe(true);
  });

  it("has the practice login in front on the next try, with Telegram under it", async () => {
    const page = await at("taken");
    await page.press("setup.retry");
    expect(buttons()).toEqual([
      { words: words("setup.practice.open"), filled: true },
      { words: words("setup.telegram"), filled: false },
      { words: words("setup.madeUp"), filled: false },
    ]);
    expect(page.says("setup.leadPractice")).toBe(true);
    await page.press("setup.practice.open");
    await says(yes);
    expect(page.state().mine).toMatchObject({ claim: { number: PRACTISED, source: "practice" } });
  });
});
