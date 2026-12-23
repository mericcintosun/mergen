/**
 * The page behind /pretend-telegram in a build for the sandbox: a window that answers like
 * Telegram's, for people who try the app from a copy of this repository. It says what it is, and
 * it looks like nobody else's page. See vite.pretend-telegram.ts for where it is and is not.
 *
 * Only made-up numbers can be shared here. The sandbox hides nothing: whoever wants to can find
 * out which numbers are linked in it.
 */
import { pretendLogin } from "@mergenpay/telegram-proof/pretend";

/** The numbers that films use in the United States: +1 212 555 0100 to 0199. */
const MADE_UP = /^\+121255501\d\d$/;
const anyMadeUp = () => `+1 212 555 01${String(Math.floor(Math.random() * 100)).padStart(2, "0")}`;

const STYLE = `
  body { margin: 0; background: #f5f3ee; color: #17181a; font: 16px/24px system-ui, sans-serif; }
  main { max-width: 26rem; margin: 0 auto; padding: 2rem 1.5rem; }
  h1 { margin: 0 0 .5rem; font-size: 1.5rem; line-height: 2rem; }
  p { margin: 0 0 1.5rem; }
  label { display: block; margin-bottom: .375rem; font-weight: 600; }
  input, button { box-sizing: border-box; width: 100%; min-height: 48px; border-radius: 12px; font: inherit; }
  input { padding: 0 1rem; border: 1px solid #17181a66; background: #fff; }
  button { margin-top: .75rem; border: 0; background: #17181a; color: #f5f3ee; font-weight: 600; cursor: pointer; }
  button[type="button"] { background: none; color: inherit; font-weight: 400; }
  :focus-visible { outline: 3px solid #17181a80; outline-offset: 2px; }
  [role="alert"] { margin: .5rem 0 0; color: #a3271b; }
`;

/** One element with its text and what else it has. */
function make<Name extends keyof HTMLElementTagNameMap>(
  name: Name,
  text = "",
  attributes: Record<string, string> = {},
): HTMLElementTagNameMap[Name] {
  const element = document.createElement(name);
  element.textContent = text;
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

/** Hands the page that opened this window an answer, the way Telegram does. */
function answer(message: { result: string } | { error: string }): void {
  const data = JSON.stringify({ event: "auth_result", ...message });
  (window.opener as Window).postMessage(data, window.location.origin);
  window.close();
}

function show(): void {
  document.head.append(make("style", STYLE));
  const main = document.body.appendChild(make("main"));
  main.append(
    make("h1", "Pretend Telegram"),
    make(
      "p",
      "This is not Telegram. It stands in for Telegram in this copy of Mergen, so that you can try everything without an account.",
    ),
  );
  if (!window.opener) {
    main.append(make("p", "The app opens this page when you choose “Use my own phone number”."));
    return;
  }

  const form = main.appendChild(make("form"));
  const number = make("input", "", { id: "number", inputmode: "tel", autocomplete: "off" });
  number.value = anyMadeUp();
  const problem = make("p", "", { role: "alert" });
  problem.hidden = true;
  const refuse = make("button", "Do not share", { type: "button" });
  form.append(
    make("label", "Phone number", { for: "number" }),
    number,
    problem,
    make("button", "Share this number"),
    refuse,
  );

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const typed = number.value.replace(/[^+\d]/g, "");
    if (!MADE_UP.test(typed)) {
      problem.textContent = "Only made-up numbers here: +1 212 555 0100 to 0199.";
      problem.hidden = false;
      return;
    }
    const asked = new URLSearchParams(window.location.search);
    void pretendLogin({
      number: typed,
      nonce: asked.get("nonce") ?? "",
      app: asked.get("client_id") ?? "",
    }).then((result) => answer({ result }));
  });
  refuse.addEventListener("click", () => answer({ error: "access_denied" }));
}

show();
