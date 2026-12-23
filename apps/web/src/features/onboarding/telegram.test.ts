// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askTelegram } from "./telegram";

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
