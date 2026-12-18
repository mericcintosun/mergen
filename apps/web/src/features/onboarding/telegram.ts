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
 * The answer is only passed on. Our number service checks it.
 */

const TELEGRAM = "https://oauth.telegram.org";
/** The page that BotFather knows as an allowed address, whatever tab of the app is open. */
const RETURN_PATH = "/app";
const WINDOW = { width: 550, height: 650 };
const LOOK_EVERY_MS = 250;

export type TelegramAnswer =
  | { ok: true; idToken: string; nonce: string }
  | {
      ok: false;
      reason:
        /** The browser did not open a window. Ask the person to allow it, then try again. */
        | "blocked"
        /** This page is open inside Telegram, which has no second window. Use a browser. */
        | "inside_telegram"
        /** They closed the window, or said no. */
        | "closed"
        | "refused"
        /** Our own service did not answer the first question. */
        | "unavailable";
    };

export interface TelegramQuestion {
  /** Asks our service to begin: POST /v1/numbers/telegram/start for the wallet's address. */
  begin: () => Promise<{ clientId: string; nonce: string }>;
  language: string;
}

/**
 * Call this directly from a press, with nothing awaited before it: browsers open a window only
 * while they can see the press that asked for it. That is why the window opens empty, and gets
 * its address once our service has answered.
 */
export async function askTelegram({ begin, language }: TelegramQuestion): Promise<TelegramAnswer> {
  if ("TelegramWebviewProxy" in window) return { ok: false, reason: "inside_telegram" };

  const left = Math.max(0, window.screenX + (window.outerWidth - WINDOW.width) / 2);
  const top = Math.max(0, window.screenY + (window.outerHeight - WINDOW.height) / 2);
  const popup = window.open(
    "",
    "mergen_telegram",
    `width=${WINDOW.width},height=${WINDOW.height},left=${left},top=${top}`,
  );
  if (!popup) return { ok: false, reason: "blocked" };

  let begun: { clientId: string; nonce: string };
  try {
    begun = await begin();
  } catch {
    popup.close();
    return { ok: false, reason: "unavailable" };
  }
  // Listening starts before the window has an address, so no answer can come too early.
  const answer = answerOf(popup, begun.nonce);
  popup.location.href = addressFor(begun, language);
  popup.focus();
  return answer;
}

function addressFor({ clientId, nonce }: { clientId: string; nonce: string }, language: string) {
  const url = new URL("/auth", TELEGRAM);
  url.search = new URLSearchParams({
    response_type: "post_message",
    client_id: clientId,
    redirect_uri: `${window.location.origin}${RETURN_PATH}`,
    scope: "openid phone",
    nonce,
    lang: language,
  }).toString();
  return url.href;
}

function answerOf(popup: Window, nonce: string): Promise<TelegramAnswer> {
  return new Promise((resolve) => {
    const finish = (result: TelegramAnswer) => {
      window.removeEventListener("message", listen);
      window.clearInterval(looking);
      if (!popup.closed) popup.close();
      resolve(result);
    };

    const listen = (event: MessageEvent<unknown>) => {
      // Any page can send a message. Only this window, showing Telegram, is listened to.
      if (event.origin !== TELEGRAM || event.source !== popup) return;
      const data = read(event.data);
      if (data?.event !== "auth_result") return;
      finish(
        typeof data.result === "string" && data.result
          ? { ok: true, idToken: data.result, nonce }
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
