// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askTelegram, hearTelegram, telegramLink, type TelegramReply } from "./telegram";

const TELEGRAM = "https://oauth.telegram.org";
const question = { clientId: "42", nonce: "nonce-1", language: "tr" };

/** The window that the browser would open. It shows nothing. */
const fakeWindow = () => ({
  closed: false,
  focus: vi.fn(),
  close: vi.fn(function (this: { closed: boolean }) {
    this.closed = true;
  }),
});
let popup: ReturnType<typeof fakeWindow>;

beforeEach(() => {
  vi.useFakeTimers();
  popup = fakeWindow();
  vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const ask = () => askTelegram(question, `${TELEGRAM}/auth`);
/** A message that arrives at this page, from anybody. */
function message(data: unknown, from: { origin?: string; source?: unknown } = {}): void {
  const { origin = TELEGRAM, source = popup } = from;
  window.dispatchEvent(
    Object.assign(new Event("message"), { data: JSON.stringify(data), origin, source }),
  );
}
const yes = { event: "auth_result", result: "id-token" };

describe("asking Telegram for the person's own number", () => {
  it("opens Telegram's page inside the press, with our question", async () => {
    const answer = ask();
    // A browser blocks a window that is opened later than the press itself.
    expect(window.open).toHaveBeenCalledTimes(1);
    const address = new URL(String(vi.mocked(window.open).mock.calls[0]![0]));
    expect(address.origin).toBe(TELEGRAM);
    expect(Object.fromEntries(address.searchParams)).toEqual({
      response_type: "post_message",
      client_id: "42",
      redirect_uri: `${window.location.origin}/app`,
      scope: "openid phone",
      nonce: "nonce-1",
      lang: "tr",
    });
    message(yes);
    expect(await answer).toEqual({ ok: true, idToken: "id-token" });
    expect(popup.close).toHaveBeenCalledTimes(1);
  });

  it("asks the pretend Telegram of this site in a build for the sandbox", async () => {
    const answer = askTelegram(question);
    const address = new URL(String(vi.mocked(window.open).mock.calls[0]![0]));
    expect(address.origin).toBe(window.location.origin);
    expect(address.pathname).toBe("/pretend-telegram");
    expect(address.searchParams.get("nonce")).toBe("nonce-1");
    // The real one has no say there.
    message({ ...yes, result: "forged" });
    message(yes, { origin: window.location.origin });
    expect(await answer).toEqual({ ok: true, idToken: "id-token" });
  });

  it("listens to nobody but that window, while it shows Telegram", async () => {
    const answer = ask();
    await vi.advanceTimersByTimeAsync(0);
    message({ ...yes, result: "forged" }, { origin: "https://example.com" });
    message({ ...yes, result: "forged" }, { source: fakeWindow() });
    message({ event: "something else" });
    message("not an object");
    message(yes);
    expect(await answer).toMatchObject({ idToken: "id-token" });
  });

  it("tells a no from a window that was closed", async () => {
    const refused = ask();
    await vi.advanceTimersByTimeAsync(0);
    message({ event: "auth_result", error: "access_denied" });
    expect(await refused).toEqual({ ok: false, reason: "refused" });

    popup = fakeWindow();
    vi.mocked(window.open).mockReturnValue(popup as unknown as Window);
    const closed = ask();
    await vi.advanceTimersByTimeAsync(0);
    popup.closed = true;
    await vi.advanceTimersByTimeAsync(500);
    expect(await closed).toEqual({ ok: false, reason: "closed" });
  });

  it("takes an answer that comes while the window closes", async () => {
    const answer = ask();
    await vi.advanceTimersByTimeAsync(0);
    popup.closed = true;
    await vi.advanceTimersByTimeAsync(250);
    message(yes);
    expect(await answer).toMatchObject({ ok: true });
  });

  it("says when there can be no window", async () => {
    vi.mocked(window.open).mockReturnValueOnce(null);
    expect(await ask()).toEqual({ ok: false, reason: "blocked" });

    vi.mocked(window.open).mockClear();
    vi.stubGlobal("TelegramWebviewProxy", {});
    Object.assign(window, { TelegramWebviewProxy: {} });
    expect(await ask()).toEqual({ ok: false, reason: "inside_telegram" });
    expect(window.open).not.toHaveBeenCalled();
    Reflect.deleteProperty(window, "TelegramWebviewProxy");
    vi.unstubAllGlobals();
  });
});

describe("the same window as a link, where the browser opens none for the page", () => {
  /** What the page hears through the link, and the way to stop listening. */
  function hear(login = `${TELEGRAM}/auth`) {
    const heard: TelegramReply[] = [];
    return { heard, stop: hearTelegram((reply) => heard.push(reply), login) };
  }

  it("leads where the window would have opened, by the same name, and lets the page answer", async () => {
    // What a page blocker leaves of `window.open`: it opens nothing and gives nothing.
    vi.mocked(window.open).mockReturnValue(null);
    expect(await ask()).toEqual({ ok: false, reason: "blocked" });
    const [address, name] = vi.mocked(window.open).mock.calls[0]!;
    expect(telegramLink(question, `${TELEGRAM}/auth`)).toEqual({
      href: String(address),
      target: name,
      rel: "opener",
    });
    expect(name).toBe("mergen_telegram");
    // In a build for the sandbox it is the pretend Telegram of this site.
    const pretend = new URL(telegramLink(question).href);
    expect(pretend.origin).toBe(window.location.origin);
    expect(pretend.pathname).toBe("/pretend-telegram");
    expect(pretend.searchParams.get("nonce")).toBe("nonce-1");
  });

  it("takes the answer of Telegram's page, whichever window the browser gave it", () => {
    const { heard } = hear();
    // No window was handed to this page, so the one that answers is new to it.
    const tab = fakeWindow();
    message(yes, { source: tab });
    expect(heard).toEqual([{ ok: true, idToken: "id-token" }]);
    // Nothing is left to do there.
    expect(tab.close).toHaveBeenCalledTimes(1);
  });

  it("takes an answer from nowhere else", () => {
    const { heard } = hear();
    const tab = fakeWindow();
    message({ ...yes, result: "forged" }, { origin: "https://example.com", source: tab });
    message({ ...yes, result: "forged" }, { origin: "https://oauth.telegram.org.example.com" });
    message({ ...yes, result: "forged" }, { origin: window.location.origin, source: tab });
    message({ event: "something else" }, { source: tab });
    message("not an object", { source: tab });
    expect(heard).toEqual([]);
    expect(tab.close).not.toHaveBeenCalled();
  });

  it("does not take this page for Telegram's, where the two share an origin", () => {
    const { heard } = hear("/pretend-telegram");
    message({ ...yes, result: "forged" }, { origin: window.location.origin, source: window });
    expect(heard).toEqual([]);
    // The real one has no say in the sandbox.
    message({ ...yes, result: "forged" }, { source: fakeWindow() });
    expect(heard).toEqual([]);
    message(yes, { origin: window.location.origin, source: fakeWindow() });
    expect(heard).toEqual([{ ok: true, idToken: "id-token" }]);
  });

  it("passes on a no, and goes on listening for the next press", () => {
    const { heard } = hear();
    message({ event: "auth_result", error: "access_denied" }, { source: fakeWindow() });
    message({ event: "auth_result", result: "" }, { source: fakeWindow() });
    message(yes, { source: fakeWindow() });
    expect(heard).toEqual([
      { ok: false, reason: "refused" },
      { ok: false, reason: "refused" },
      { ok: true, idToken: "id-token" },
    ]);
  });

  it("hears nothing more once it was told to stop", () => {
    const { heard, stop } = hear();
    stop();
    message(yes, { source: fakeWindow() });
    expect(heard).toEqual([]);
  });
});
