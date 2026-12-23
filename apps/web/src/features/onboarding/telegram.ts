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
 * In the sandbox the window is a pretend Telegram on this site, which speaks the same protocol.
 */
import { telegramLogin } from "@/lib/deployment";

/** The page that BotFather knows as an allowed address, whatever tab of the app is open. */
const RETURN_PATH = "/app";
const WINDOW = { width: 550, height: 650 };
const LOOK_EVERY_MS = 250;

export type TelegramAnswer =
  | { ok: true; idToken: string }
  | {
      ok: false;
      reason:
        /** The browser did not open a window. Ask the person to allow it, then try again. */
        | "blocked"
        /** This page is open inside Telegram, which has no second window. Use a browser. */
        | "inside_telegram"
        /** They closed the window, or said no. */
        | "closed"
        | "refused";
    };

export interface TelegramQuestion {
  /** The bot that people log in to. */
  clientId: string;
  /**
   * What Telegram signs together with the number. It was made on this device and stands for one
   * wallet, so the answer is worth nothing to anybody else.
   */
  nonce: string;
  language: string;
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
    "mergen_telegram",
    `width=${WINDOW.width},height=${WINDOW.height},left=${left},top=${top}`,
  );
  if (!popup) return { ok: false, reason: "blocked" };
  // Listening starts in the same moment, so no answer can come too early.
  const answer = answerOf(popup, address.origin);
  // One from an earlier press is used again, and may be behind this page.
  popup.focus();
  return answer;
}

function addressFor({ clientId, nonce, language }: TelegramQuestion, login: string): URL {
  const url = new URL(login, window.location.origin);
  url.search = new URLSearchParams({
    response_type: "post_message",
    client_id: clientId,
    redirect_uri: `${window.location.origin}${RETURN_PATH}`,
    scope: "openid phone",
    nonce,
    lang: language,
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
      const data = read(event.data);
      if (data?.event !== "auth_result") return;
      finish(
        typeof data.result === "string" && data.result
          ? { ok: true, idToken: data.result }
          : { ok: false, reason: "refused" },
      );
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

/** The message as an object. Telegram sends JSON text. */
function read(data: unknown): { event?: unknown; result?: unknown } | null {
  try {
    const value: unknown = typeof data === "string" ? JSON.parse(data) : data;
    return typeof value === "object" && value !== null ? value : null;
  } catch {
    return null;
  }
}
