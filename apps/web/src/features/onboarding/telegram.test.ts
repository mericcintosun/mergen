// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askTelegram } from "./telegram";

const TELEGRAM = "https://oauth.telegram.org";
const question = { clientId: "42", nonce: "nonce-1" };

/** The window that the browser would open. It shows nothing and remembers where it was sent. */
const fakeWindow = () => ({
  closed: false,
  location: { href: "" },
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

const ask = (begin = async () => question) => askTelegram({ begin, language: "tr" });
/** A message that arrives at this page, from anybody. */
function message(data: unknown, from: { origin?: string; source?: unknown } = {}): void {
  const { origin = TELEGRAM, source = popup } = from;
  window.dispatchEvent(
    Object.assign(new Event("message"), { data: JSON.stringify(data), origin, source }),
  );
}
const yes = { event: "auth_result", result: "id-token" };

describe("asking Telegram for the person's own number", () => {
  it("opens a window inside the press, and sends it to Telegram with our question", async () => {
    const answer = ask();
    // A browser blocks a window that is opened later than the press itself.
    expect(window.open).toHaveBeenCalledTimes(1);
    expect(popup.location.href).toBe("");
    await vi.advanceTimersByTimeAsync(0);
    const address = new URL(popup.location.href);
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
    expect(await answer).toEqual({ ok: true, idToken: "id-token", nonce: "nonce-1" });
    expect(popup.close).toHaveBeenCalledTimes(1);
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

  it("closes the empty window when our own service does not answer", async () => {
    expect(await ask(() => Promise.reject(new Error("offline")))).toEqual({
      ok: false,
      reason: "unavailable",
    });
    expect(popup.close).toHaveBeenCalledTimes(1);
  });
});
