// @vitest-environment happy-dom
/**
 * The practice login as a person gets it: opened by the app, in their language and their look.
 * What it signs is read here the way the practice contract reads it, with the key that everybody
 * knows. The page shares no module with the app (see practice-login.ts), so what the two have to
 * agree on is compared here: the numbers, the protocol and the languages. Their colours are
 * compared in vite.own-page.test.ts, because no stylesheet is loaded here.
 */
import { PRACTICE_RANGE } from "@mergenpay/core";
import { PRETEND_APP, PRETEND_KEY } from "@mergenpay/telegram-proof/pretend";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askTelegram } from "@/features/onboarding/telegram";
import { practice as en } from "@/i18n/en/practice";
import { practice as es } from "@/i18n/es/practice";
import { practice as tr } from "@/i18n/tr/practice";
import { practiceLogin } from "@/lib/deployment";

const app = { postMessage: vi.fn<(data: string, target: string) => void>() };
const fetched = vi.fn();
let darkDevice: boolean;

beforeEach(() => {
  localStorage.clear();
  document.head.innerHTML = `<meta name="theme-color" content="#f5f3ee" />`;
  document.documentElement.className = "";
  darkDevice = false;
  app.postMessage.mockReset();
  vi.stubGlobal("opener", app);
  vi.stubGlobal("close", vi.fn());
  vi.stubGlobal("fetch", fetched.mockReset());
  vi.stubGlobal("matchMedia", () => ({ matches: darkDevice }));
  vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Opens the page at an address, as a new window does. */
async function open(search = "?nonce=nonce-1&lang=en"): Promise<void> {
  document.body.innerHTML = "";
  history.replaceState(null, "", `${practiceLogin}${search}`);
  vi.resetModules();
  await import("./practice-login");
}

const text = () => document.body.textContent.replaceAll("\u00a0", " ");
const field = () => document.querySelector("input")!;
const button = (name: string) =>
  [...document.querySelectorAll("button")].find((found) => found.textContent === name)!;
function type(value: string): void {
  field().value = value;
  field().dispatchEvent(new Event("input", { bubbles: true }));
}

const bytes = (part: string) =>
  Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (l) => l.charCodeAt(0));
/** What the page has told the app, one message after the other. */
const told = () =>
  app.postMessage.mock.calls.map(([data]) => JSON.parse(data) as Record<string, string>);
/** The claims of the last answer, if its signature is good. */
async function signed(): Promise<Record<string, unknown>> {
  const [header, claims, signature] = told().at(-1)!.result!.split(".") as [string, string, string];
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "RSA",
      e: "AQAB",
      n: btoa(String.fromCharCode(...PRETEND_KEY))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, ""),
    },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const covered = new TextEncoder().encode(`${header}.${claims}`);
  const good = await crypto.subtle.verify(key.algorithm.name, key, bytes(signature), covered);
  expect(good).toBe(true);
  return JSON.parse(new TextDecoder().decode(bytes(claims))) as Record<string, unknown>;
}
async function share(number: string): Promise<Record<string, unknown>> {
  const before = told().length;
  type(number);
  button(en.use).click();
  await vi.waitFor(() => expect(told()).toHaveLength(before + 1), { interval: 1 });
  return signed();
}

describe("the practice login", () => {
  it("answers the app that opened it, in the way that Telegram does", async () => {
    const popup = { closed: false, focus: vi.fn(), close: vi.fn() };
    const opened = vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
    // The client id of somebody else: the page signs for the practice contract and no other.
    const question = { clientId: "42", nonce: "nonce-of-a-wallet", language: "en" };
    const answer = askTelegram(question, practiceLogin);
    const address = new URL(String(opened.mock.calls[0]![0]));
    expect(address.origin + address.pathname).toBe(`${window.location.origin}/practice-login`);

    // From here on this is the window that the app has opened.
    app.postMessage.mockImplementation((data, origin) => {
      const message = Object.assign(new Event("message"), { data, origin, source: popup });
      window.dispatchEvent(message);
    });
    await open(address.search);
    const claims = await share(PRACTICE_RANGE.first);
    expect(await answer).toEqual({ ok: true, idToken: told()[0]!.result });
    expect(claims).toMatchObject({
      aud: PRETEND_APP,
      nonce: "nonce-of-a-wallet",
      phone_number: PRACTICE_RANGE.first.slice(1),
    });
    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("gives its answer to no page but one of this site", async () => {
    await open();
    await share(PRACTICE_RANGE.first);
    button(en.cancel).click();
    const targets = app.postMessage.mock.calls.map(([, target]) => target);
    expect(targets).toEqual([window.location.origin, window.location.origin]);
  });

  it("says when it answered in a way that a clock five minutes fast or slow does not spoil", async () => {
    await open();
    const { iat } = await share(PRACTICE_RANGE.first);
    const age = Date.now() / 1000 - Number(iat);
    // The contract refuses an answer that is more than a minute ahead, or 15 minutes old.
    expect(age - 5 * 60).toBeGreaterThan(-60);
    // Of those 15 minutes, a slow phone may need a few for the proof.
    expect(age + 5 * 60).toBeLessThan(11 * 60);
  });

  it("says no for somebody who cancels", async () => {
    await open();
    button(en.cancel).click();
    expect(told()).toEqual([{ event: "auth_result", error: "access_denied" }]);
    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("gives one answer for one press", async () => {
    await open();
    button(en.use).click();
    button(en.use).click();
    await vi.waitFor(() => expect(told()).toHaveLength(1));
    await new Promise((later) => setTimeout(later, 50));
    expect(told()).toHaveLength(1);
  });

  it("has nothing to press for somebody who did not come from the app", async () => {
    for (const alone of [() => vi.stubGlobal("opener", null), () => vi.stubGlobal("opener", app)]) {
      alone();
      await open(window.opener ? "?lang=en" : undefined);
      expect(text()).toContain(en.alone);
      expect(document.querySelectorAll("input, button")).toHaveLength(0);
      const link = document.querySelector("a")!;
      expect([link.textContent, link.getAttribute("href")]).toEqual([en.open, "/app"]);
    }
  });
});

describe("the numbers of the practice login", () => {
  const digits = Number(PRACTICE_RANGE.first);

  it("are those that the practice contract counts for, all of them", async () => {
    await open();
    for (let i = 0; i < PRACTICE_RANGE.size; i++) {
      const { phone_number } = await share(`+${digits + i}`);
      expect(phone_number).toBe(String(digits + i));
    }
    expect(`+${digits + PRACTICE_RANGE.size - 1}`).toBe(PRACTICE_RANGE.last);
  });

  it("may be typed with or without the country's code", async () => {
    await open();
    for (const typed of ["+1 212 555 0142", "1 212 555 0142", "212 555 0142", "(212) 555-0142"]) {
      expect((await share(typed)).phone_number, typed).toBe("12125550142");
    }
  });

  it("start with one that works, so that nobody has to type anything", async () => {
    await open();
    expect(field().value).toMatch(/^\+1 212 555 01\d\d$/);
    button(en.use).click();
    await vi.waitFor(() => expect(told()).toHaveLength(1));
    expect(`+${String((await signed()).phone_number)}`).toBe(field().value.replaceAll(" ", ""));
  });

  it("start with the one that the app has found free", async () => {
    await open("?nonce=nonce-1&lang=en&start=42");
    expect(field().value).toBe("+1 212 555 0142");
    // Whatever else stands there is not shown.
    for (const start of ["7", "447700900123", "ab", ""]) {
      await open(`?nonce=nonce-1&lang=en&start=${start}`);
      expect(field().value, start).toMatch(/^\+1 212 555 01\d\d$/);
    }
  });

  it("are no others: a number of somebody's own is never signed here", async () => {
    await open();
    const beside = [digits - 1, digits + PRACTICE_RANGE.size].map((number) => `+${number}`);
    for (const wrong of [
      ...beside,
      "+44 7700 900123",
      "212 555 014",
      "+1 212 555 01420",
      "",
      "+",
    ]) {
      type(wrong);
      expect(field().getAttribute("aria-invalid")).toBe("false");
      button(en.use).click();
      // It says so in the place of the hint, and the field points to it.
      const problem = document.getElementById(field().getAttribute("aria-describedby")!)!;
      expect(problem.getAttribute("role")).toBe("alert");
      expect(problem.textContent.replaceAll("\u00a0", " ")).toBe(
        "That number does not work here. Use one from +1 212 555 0100 to +1 212 555 0199, never your own.",
      );
      expect(document.getElementById("range")!.hidden).toBe(true);
      expect(field().getAttribute("aria-invalid")).toBe("true");
    }
    type("+1 212 555 0142");
    expect(document.getElementById("range")!.hidden).toBe(false);
    expect(document.getElementById("problem")!.textContent).toBe("");
    expect(told()).toEqual([]);
  });

  it("stay on this page", async () => {
    await open();
    const [address, title] = [window.location.href, document.title];
    await share("+1 212 555 0142");
    expect([window.location.href, document.title]).toEqual([address, title]);
    expect({ ...localStorage, ...sessionStorage }).toEqual({});
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe("the words of the practice login", () => {
  it("come in the language that the app names, and say first that this is not Telegram", async () => {
    for (const [language, words] of Object.entries({ en, es, tr })) {
      await open(`?nonce=1&lang=${language}`);
      expect(document.documentElement.lang).toBe(language);
      expect(document.title).toBe(words.title);
      expect(document.querySelector("h1")!.textContent).toBe(words.heading);
      expect(document.querySelector("strong")!.textContent).toBe(words.notTelegram);
      expect(text()).toContain(words.private);
      expect(text()).toMatch(/\+1 212 555 0100 .+ \+1 212 555 0199/);
      expect(document.querySelector("label")!.htmlFor).toBe(field().id);
      expect(text()).not.toContain("{{");
    }
  });

  it("come in the language of this device where the app names none that there is", async () => {
    localStorage.setItem("language", "es");
    await open("?nonce=1&lang=de");
    expect(document.documentElement.lang).toBe("es");
    localStorage.clear();
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["de-DE", "tr-TR", "en"]);
    await open("?nonce=1");
    expect(document.documentElement.lang).toBe("tr");
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["de-DE"]);
    await open("?nonce=1&lang=constructor");
    expect(document.documentElement.lang).toBe("en");
  });
});

describe("the look of the practice login", () => {
  const look = async (chosen: string | null, device: boolean) => {
    document.documentElement.className = "";
    localStorage.clear();
    if (chosen) localStorage.setItem("theme", chosen);
    darkDevice = device;
    await open();
    return document.documentElement.className;
  };

  it("is the one that the person has chosen in the app", async () => {
    expect(await look(null, true)).toBe("");
    expect(await look("light", true)).toBe("");
    expect(await look("system", false)).toBe("");
    expect(await look("system", true)).toBe("dark");
    expect(await look("dark", false)).toBe("dark");
    // The browser's own bar goes along with it.
    const bar = document.querySelector('meta[name="theme-color"]')!.getAttribute("content");
    expect(bar).toBe("#121314");
  });
});
