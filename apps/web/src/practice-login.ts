/**
 * The practice login of the public site, behind /practice-login. The app opens it in the place of
 * Telegram's window, for somebody who only wants to see how a number of their own would work. It
 * answers in the same way, it says that it is not Telegram, and it looks like Mergen.
 *
 * It signs with a key that everybody knows (packages/telegram-proof/src/pretend-telegram.ts), so
 * its answer proves nothing about anybody. What keeps that harmless is not on this page: readers
 * take the word of the practice contract for +1 212 555 0100 to 0199 and for no other number
 * (`vouchingFor` in @mergenpay/sdk).
 *
 * What is typed here stays in the browser. This script asks no server for anything, and the
 * page's own content security policy would stop a fetch or a form (vite.practice-login.ts). Its
 * answer goes to the page of this site that opened it, and to nobody else.
 *
 * Plain DOM, and no module that the app has too. The build would give the two a file in common,
 * and every visitor of the site would fetch that one more.
 */
import { pretendLogin } from "@mergenpay/telegram-proof/pretend";
import { practice as en } from "./i18n/en/practice";
import { practice as es } from "./i18n/es/practice";
import type { Language } from "./i18n/languages";
import { practice as tr } from "./i18n/tr/practice";
import type { PracticeWords } from "./i18n/words";
import "./practice-login.css";

const WORDS: Record<Language, PracticeWords> = { en, es, tr };

/** PRACTICE_RANGE of @mergenpay/core. practice-login.test.ts holds the two together. */
const PRACTICE_NUMBER = /^\+121255501\d\d$/;
const BEGINNING = "+1 212 555 01";
const FIRST = `${BEGINNING}00`;
const LAST = `${BEGINNING}99`;

/** The last two digits to start with: those of a number that the app has found free, or any. */
const startWith = (named: string | null) =>
  named && /^\d\d$/.test(named) ? named : String(Math.floor(Math.random() * 100)).padStart(2, "0");

/**
 * How long ago the answer was given, in seconds, as far as it says. Telegram has a clock of its
 * own. Here it is the device's, which can be wrong. The contract refuses an answer that is more
 * than a minute ahead or 15 minutes old. Like this a clock may be five minutes fast, and one that
 * is five minutes slow still leaves five for the proof.
 */
const EARLIER = 300;

/** The mark of components/brand/logo-mark.tsx. The colours are in the stylesheet. */
const LOGO = `<svg viewBox="0 0 32 32" aria-hidden="true">
  <rect class="tile" width="32" height="32" rx="9" />
  <g class="keys">
    <circle cx="16" cy="9" r="1.3" /><circle cx="9" cy="16" r="1.3" />
    <circle cx="16" cy="16" r="1.3" /><circle cx="23" cy="16" r="1.3" />
    <circle cx="16" cy="23" r="1.3" /><circle cx="23" cy="23" r="1.3" />
  </g>
  <path class="arc" d="M9 23 C9 14.5 14.5 9 23 9" />
  <circle class="number" cx="9" cy="23" r="3.6" />
  <rect class="wallet" x="19.5" y="5.5" width="7" height="7" rx="2" />
</svg>`;

/** What this browser keeps under a name, or null. Some browsers keep nothing for a page. */
function saved(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

/** The look that the person has chosen in the app. The script in index.html has the same rule. */
function setLook(): void {
  const look = saved("theme");
  const device = () => window.matchMedia("(prefers-color-scheme: dark)").matches;
  if (look !== "dark" && !(look === "system" && device())) return;
  document.documentElement.classList.add("dark");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#121314");
}

/** The language that the app names, else the one chosen on this device, else the browser's. */
function languageFor(named: string | null): Language {
  for (const tag of [named, saved("language"), ...navigator.languages]) {
    const base = tag?.toLowerCase().split("-")[0] ?? "";
    if (Object.hasOwn(WORDS, base)) return base as Language;
  }
  return "en";
}

/** The practice number in what was typed, with or without "+1" before it, or null. */
function numberIn(typed: string): string | null {
  const digits = typed.replace(/\D/g, "");
  const whole = typed.trim().startsWith("+") || digits.length !== 10 ? digits : `1${digits}`;
  return PRACTICE_NUMBER.test(`+${whole}`) ? `+${whole}` : null;
}

/** A sentence with the ends of the range filled in. A number stays on one line. */
const withRange = (text: string) =>
  text
    .replace("{{first}}", FIRST.replaceAll(" ", "\u00a0"))
    .replace("{{last}}", LAST.replaceAll(" ", "\u00a0"));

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
function answer(app: Window, message: { result: string } | { error: string }): void {
  // The browser delivers it to a page of this site only, whoever has opened the window.
  app.postMessage(JSON.stringify({ event: "auth_result", ...message }), window.location.origin);
  window.close();
}

/** The number to practise with, and the two ways out of here. */
function form(words: PracticeWords, app: Window, nonce: string, start: string): HTMLFormElement {
  const field = make("input", "", { id: "number", inputmode: "tel", autocomplete: "off" });
  field.value = BEGINNING + start;
  const range = make("p", withRange(words.range), { id: "range", class: "line" });
  const problem = make("p", "", { id: "problem", class: "line problem", role: "alert" });
  const use = make("button", words.use, { class: "primary" });
  const cancel = make("button", words.cancel, { class: "quiet", type: "button" });

  const say = (wrong: boolean) => {
    range.hidden = wrong;
    problem.textContent = wrong ? withRange(words.wrong) : "";
    field.setAttribute("aria-invalid", String(wrong));
    field.setAttribute("aria-describedby", wrong ? problem.id : range.id);
  };
  say(false);

  const card = make("div", "", { class: "card" });
  card.append(
    make("span", "+1", { class: "tab", "aria-hidden": "true" }),
    make("label", words.label, { for: field.id }),
    field,
    range,
    problem,
  );
  const whole = make("form", "", { novalidate: "" });
  whole.append(card, use, cancel, make("p", words.private, { class: "note" }));

  whole.addEventListener("submit", (event) => {
    event.preventDefault();
    const number = numberIn(field.value);
    say(number === null);
    if (number === null) return;
    // One press, one answer.
    use.disabled = true;
    const madeAt = Math.floor(Date.now() / 1000) - EARLIER;
    void pretendLogin({ number, nonce, madeAt })
      .then((result) => answer(app, { result }))
      .finally(() => {
        use.disabled = false;
      });
  });
  field.addEventListener("input", () => say(false));
  cancel.addEventListener("click", () => answer(app, { error: "access_denied" }));
  return whole;
}

function show(): void {
  setLook();
  const asked = new URLSearchParams(window.location.search);
  const language = languageFor(asked.get("lang"));
  const words = WORDS[language];
  document.documentElement.lang = language;
  document.title = words.title;

  const brand = make("p", "", { class: "brand" });
  brand.innerHTML = LOGO;
  brand.append("Mergen");
  const lead = make("p", "", { class: "lead" });
  lead.append(make("strong", words.notTelegram), ` ${words.what}`);
  const main = document.body.appendChild(make("main"));
  main.append(brand, make("h1", words.heading), lead);

  const app = window.opener as Window | null;
  // What the app asks: a word that stands for one wallet, and is signed with the number.
  const nonce = asked.get("nonce");
  if (app && nonce) main.append(form(words, app, nonce, startWith(asked.get("start"))));
  else {
    main.append(
      make("p", words.alone, { class: "lead" }),
      make("a", words.open, { href: "/app", class: "primary" }),
    );
  }
}

show();
