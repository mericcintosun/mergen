/**
 * Asking Telegram for the person's own phone number, in a window of Telegram's.
 *
 * Telegram shows the person what is asked for. When they agree, its window hands this page a
 * signed answer with `postMessage` and closes. Nothing of Telegram's runs in our page: no
 * script of theirs is loaded, so the content security policy stays as strict as it is.
 *
 * The protocol is that of Telegram's own library (oauth.telegram.org/js/telegram-login.js,
 * read on 2026-12-17): response_type=post_message, and a message from their origin with
 * `{ event: "auth_result", result: "<id_token>" }`, or `error` in place of `result`.
 *
 * The answer names the person's number, so it goes to nobody: this device checks it and makes a
 * proof of it, and only that proof is sent, to Stellar (state/effects/number.ts).
 *
 * Two pages of this site speak the same protocol, for people who do not log in to Telegram: the
 * pretend Telegram of the sandbox, and the practice login of the public site. The caller says
 * which page is asked (`login`).
 *
 * There are two ways to that window. The app opens it itself, with `window.open` (askTelegram).
 * Where that gives nothing, the person opens it, with a link (telegramLink and hearTelegram).
 */
import { telegramLogin } from "@/lib/deployment";

/** The page that BotFather knows as an allowed address, whatever tab of the app is open. */
const RETURN_PATH = "/app";
/** The name of Telegram's window. A second press, and the link, use the same one again. */
const WINDOW_NAME = "mergen_telegram";
const WINDOW = { width: 550, height: 650 };
const LOOK_EVERY_MS = 250;

export type TelegramAnswer =
  | { ok: true; idToken: string }
  | {
      ok: false;
      reason:
        /** The browser opened no window for this page. The person can open it: telegramLink. */
        | "blocked"
        /** This page is open inside Telegram, which has no second window. Use a browser. */
        | "inside_telegram"
        /** They closed the window, or said no. */
        | "closed"
        | "refused";
    };

/** What somebody decided in Telegram's window: their answer, or a no. */
export type TelegramReply =
  Extract<TelegramAnswer, { ok: true }> | { ok: false; reason: "refused" };

export interface TelegramQuestion {
  /** The bot that people log in to. */
  clientId: string;
  /**
   * What Telegram signs together with the number. It was made on this device and stands for one
   * wallet, so the answer is worth nothing to anybody else.
   */
  nonce: string;
  language: string;
  /** The number that the practice login starts with. Telegram is never told one. */
  number?: string;
}

/** What a link to Telegram's window is made of. */
export interface TelegramLink {
  href: string;
  target: string;
  rel: string;
}

/**
 * Call this directly from a press, with nothing awaited before it: browsers open a window only
 * while they can see the press that asked for it.
 */
export async function askTelegram(
  question: TelegramQuestion,
  login: string = telegramLogin,
): Promise<TelegramAnswer> {
  if ("TelegramWebviewProxy" in window) return { ok: false, reason: "inside_telegram" };

  const left = Math.max(0, window.screenX + (window.outerWidth - WINDOW.width) / 2);
  const top = Math.max(0, window.screenY + (window.outerHeight - WINDOW.height) / 2);
  const address = addressFor(question, login);
  const popup = window.open(
    address.href,
    WINDOW_NAME,
    `width=${WINDOW.width},height=${WINDOW.height},left=${left},top=${top}`,
  );
  if (!popup) return { ok: false, reason: "blocked" };
  // Listening starts in the same moment, so no answer can come too early.
  const answer = answerOf(popup, address.origin);
  // One from an earlier press is used again, and may be behind this page.
  popup.focus();
  return answer;
}

function addressFor({ clientId, nonce, language, number }: TelegramQuestion, login: string): URL {
  const url = new URL(login, window.location.origin);
  url.search = new URLSearchParams({
    response_type: "post_message",
    client_id: clientId,
    redirect_uri: `${window.location.origin}${RETURN_PATH}`,
    scope: "openid phone",
    nonce,
    lang: language,
    // Which of the hundred practice numbers it is. No address ever has a whole number in it.
    ...(number && { start: number.slice(-2) }),
  }).toString();
  return url;
}

/** `telegram`: the origin that the window's page has while Telegram is in it. */
function answerOf(popup: Window, telegram: string): Promise<TelegramAnswer> {
  return new Promise((resolve) => {
    const finish = (result: TelegramAnswer) => {
      window.removeEventListener("message", listen);
      window.clearInterval(looking);
      if (!popup.closed) popup.close();
      resolve(result);
    };

    const listen = (event: MessageEvent<unknown>) => {
      // Any page can send a message. Only this window, showing Telegram, is listened to.
      if (event.origin !== telegram || event.source !== popup) return;
      const reply = replyIn(event.data);
      if (reply) finish(reply);
    };
    window.addEventListener("message", listen);

    // A window says nothing when a person closes it. It is looked at twice, because the answer
    // and the closing can arrive in either order.
    let seenClosed = false;
    const looking = window.setInterval(() => {
      if (!popup.closed) return;
      if (seenClosed) finish({ ok: false, reason: "closed" });
      seenClosed = true;
    }, LOOK_EVERY_MS);
  });
}

/**
 * The same window as a link, for when `askTelegram` says "blocked". A page blocker can put its
 * own `window.open` in the place of the browser's, and then no setting of the browser brings a
 * window back. A link that the person presses is followed by the browser itself, without
 * `window.open`.
 *
 * `rel="opener"` lets the page behind the link hand its answer to this one, as the window does.
 */
export function telegramLink(
  question: TelegramQuestion,
  login: string = telegramLogin,
): TelegramLink {
  return { href: addressFor(question, login).href, target: WINDOW_NAME, rel: "opener" };
}

/**
 * Listens for what the page behind that link says, until the function that comes back is
 * called. Every reply is passed on: after a no, the person can press the link once more.
 *
 * The browser opened that page, and tells this one nothing about its window. So there is no
 * window to compare a message with, as `askTelegram` does: only the origin it comes from counts.
 * The answer is still bound to one wallet. Telegram signs the nonce with the number, and the
 * proof holds only for the nonce of this wallet (TelegramQuestion).
 */
export function hearTelegram(
  onReply: (reply: TelegramReply) => void,
  login: string = telegramLogin,
): () => void {
  const telegram = new URL(login, window.location.origin).origin;
  const listen = (event: MessageEvent<unknown>) => {
    const { source } = event;
    // A login that is a page of this site has the same origin as this page. This page is never
    // the one that was asked.
    if (event.origin !== telegram || source === window) return;
    const reply = replyIn(event.data);
    if (!reply) return;
    // Telegram's page closes itself. One that has not is closed here, as `askTelegram` does.
    if (source && "close" in source) source.close();
    onReply(reply);
  };
  window.addEventListener("message", listen);
  return () => window.removeEventListener("message", listen);
}

/** What a message of Telegram's says, or null when it is about something else. */
function replyIn(data: unknown): TelegramReply | null {
  const said = read(data);
  if (said?.event !== "auth_result") return null;
  return typeof said.result === "string" && said.result
    ? { ok: true, idToken: said.result }
    : { ok: false, reason: "refused" };
}

/** The message as an object. Telegram sends JSON text. */
function read(data: unknown): { event?: unknown; result?: unknown } | null {
  try {
    const value: unknown = typeof data === "string" ? JSON.parse(data) : data;
    return typeof value === "object" && value !== null ? value : null;
  } catch {
    return null;
  }
}
