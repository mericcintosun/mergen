/** What the browser tests share: a device with a fingerprint reader, hands, and the house rules. */
import { expect, type Locator, type Page } from "@playwright/test";

/** A Stellar secret key. None may ever be seen outside the page that made it. */
export const SECRET_KEY = /S[A-Z2-7]{55}/;

type WordList = readonly (readonly [string, RegExp])[];

/** Words no screen may show (src/i18n/copy.test.ts has the full list, for the words as written). */
const FORBIDDEN: WordList = [
  ["blockchain", /\bblock ?chains?\b/i],
  ["on-chain", /\bon[- ]?chain\b/i],
  ["ledger", /\bledgers?\b/i],
  ["hash", /\bhash(es|ed)?\b/i],
  ["contract", /\bcontracts?\b/i],
  ["Soroban", /\bsoroban\b/i],
  ["federation", /\bfederat(ion|ed)\b/i],
  ["identifier", /\bidentifiers?\b/i],
  ["key", /\bkeys?\b/i],
  ["secret", /\bsecrets?\b/i],
  ["signature", /\bsignatures?\b/i],
  ["proof", /\bproofs?\b/i],
  ["zero-knowledge", /\bzero[- ]knowledge\b/i],
  ["circuit", /\bcircuits?\b/i],
  ["attester", /\battest(er|ers|ed|ation)?\b/i],
  ["bridge", /\bbridges?\b/i],
  ["oracle", /\boracles?\b/i],
  ["testnet", /\btest-?net\b/i],
  ["USDC", /\bUSDC\b/i],
  ["API", /\bAPIs?\b/],
  ["SDK", /\bSDKs?\b/i],
  ["verified on its own", /\bverified\b(?! by telegram)/i],
];

/** The same for a screen in Spanish: the Spanish words, and the English ones people borrow. */
const FORBIDDEN_ES: WordList = [
  ["cadena de bloques", /cadenas? de bloques|block ?chain/iu],
  ["en cadena", /(^|[^\p{L}])en (la )?cadena([^\p{L}]|$)|on[- ]?chain/iu],
  ["libro mayor", /libro (mayor|contable)|(^|[^\p{L}])ledger/iu],
  ["hash", /\bhash(es)?\b/i],
  ["contrato", /(^|[^\p{L}])contratos?([^\p{L}]|$)|\bcontracts?\b/iu],
  ["Soroban", /soroban/i],
  ["federación", /federaci[oó]n|federad/iu],
  ["protocolo", /protocolo|\bprotocols?\b/iu],
  ["identificador", /identificador/iu],
  ["clave", /(^|[^\p{L}])claves?([^\p{L}]|$)/iu],
  ["llave", /(^|[^\p{L}])llaves?([^\p{L}]|$)|\bkeys?\b/iu],
  ["secreto", /(^|[^\p{L}])secret[oa]s?([^\p{L}]|$)|\bsecrets?\b/iu],
  ["firma", /(^|[^\p{L}])firm[aáeéoó]\p{L}*|\bsignatures?\b/iu],
  [
    "la prueba",
    /(^|[^\p{L}])(la|las|una|unas|esta|estas|esa|esas|tu|tus|su|sus) pruebas?([^\p{L}]|$)|\bproofs?\b/iu,
  ],
  ["conocimiento cero", /conocimiento[- ]cero|zero[- ]knowledge/iu],
  ["circuito", /(^|[^\p{L}])circuitos?([^\p{L}]|$)|\bcircuits?\b/iu],
  ["atestiguador", /atestigu|atestaci[oó]n|\battest/iu],
  ["puente", /(^|[^\p{L}])puentes?([^\p{L}]|$)|\bbridges?\b/iu],
  ["oráculo", /or[aá]culo|\boracles?\b/iu],
  ["testnet", /test-?net|red de test/iu],
  ["USDC", /usdc/i],
  ["API", /\bAPIs?\b/],
  ["SDK", /\bSDKs?\b/i],
  ["verificado", /verificad/iu],
];

/** The list for the language a page is in. Turkish screens are read with the English one. */
const FORBIDDEN_IN: Record<string, WordList> = { es: FORBIDDEN_ES };

/** Puts another device in the place of this one, with the same passkeys. */
export type CopyPasskeys = (options: { secret: boolean }) => Promise<void>;

/**
 * Gives the page a fingerprint reader: Chromium's virtual authenticator, which keeps passkeys
 * for as long as the page lives. `secret: false` is a device whose passkeys can only sign.
 */
export async function withFingerprint(page: Page, { secret = true } = {}): Promise<CopyPasskeys> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const add = async (hasPrf: boolean) => {
    const options = {
      protocol: "ctap2",
      ctap2Version: "ctap2_1",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf,
    } as const;
    return (await cdp.send("WebAuthn.addVirtualAuthenticator", { options })).authenticatorId;
  };
  let device = await add(secret);
  return async (next) => {
    const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId: device });
    await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: device });
    device = await add(next.secret);
    for (const credential of credentials)
      await cdp.send("WebAuthn.addCredential", { authenticatorId: device, credential });
  };
}

export const tab = (page: Page, name: string): Locator =>
  page.getByRole("navigation", { name: "Mergen" }).getByRole("link", { name, exact: true });

/**
 * The app has taken the place of the page that the HTML holds (see first-paint.spec.ts). Until
 * then the page can be read and its buttons keep a press, but nobody hears a key: wait for this
 * before a keyboard shortcut or typing that comes straight after a load.
 */
export async function appStarted(page: Page): Promise<void> {
  await expect(page.locator("#root:not([data-still]) > *").first()).toBeAttached();
}

/** The language switch of a header: two letters, then what it is in the language of the page. */
export const languageSwitch = (page: Page): Locator =>
  page.locator("header").getByRole("button", { name: /^[A-Z]{2} · / });

/** Opens the list of the language switch, and answers with it. */
export async function openLanguages(page: Page): Promise<Locator> {
  await appStarted(page);
  await languageSwitch(page).click();
  const list = page.getByRole("menu");
  await expect(list.getByRole("menuitemradio").first()).toBeVisible();
  return list;
}

/** Chooses a language in the header, by its own name. */
export async function chooseLanguage(page: Page, name: string): Promise<void> {
  const list = await openLanguages(page);
  await list.getByRole("menuitemradio", { name, exact: true }).click();
  await expect(list).toHaveCount(0);
}

/** The numbers that the app gives away. */
const MADE_UP = /^\+447700900\d{3}$/;

/** Sets up a number with one press, and waits until it is linked on Stellar. */
export async function start(page: Page): Promise<string> {
  await page.goto("/app");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  return numberOn(page);
}

/** The line under a number that is linked. For ten minutes it is about the money that arrived. */
const LINKED = /^(Anyone can now pay this number\.|\$\d+ arrived\. It is in your wallet\.)$/;

/** The number on the card, once it is linked, as +447700900215. */
export async function numberOn(page: Page, looksLike = MADE_UP): Promise<string> {
  await expect(page.getByText(LINKED)).toBeVisible({ timeout: 120_000 });
  const spoken = await page.locator('[data-slot="number-card"] .sr-only').first().textContent();
  const number = `+${(spoken ?? "").replace(/\D/g, "")}`;
  expect(number, "the number on the card").toMatch(looksLike);
  return number;
}

/** The three pictures on a screen, as the words a screen reader says. */
export const picturesOn = (scope: Page | Locator): Promise<string | null> =>
  scope.locator('[data-slot="pictures"]').first().getAttribute("aria-label");

type Box = { x: number; y: number; width: number; height: number };

/** Where something is, once it has stopped moving: a tray is still arriving when it is there. */
async function settled(target: Locator): Promise<Box> {
  let box: Box | null = null;
  await expect
    .poll(
      async () => {
        const before = box;
        box = await target.boundingBox();
        return box !== null && before !== null && Math.abs(box.y - before.y) < 0.5;
      },
      { intervals: [100] },
    )
    .toBe(true);
  return box!;
}

/** Holds the pointer on "Hold to send" until the payment starts. */
export async function holdToSend(page: Page): Promise<void> {
  const button = page.getByRole("dialog").getByRole("button", { name: /Hold to send/ });
  await expect(button).toBeEnabled();
  const box = await settled(button);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1_300);
  await page.mouse.up();
}

/** Opens "Turn off" and drags the handle to the end of the track. */
export async function slideOff(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Turn off", exact: true }).click();
  const handle = page.getByRole("button", { name: "Slide to turn off" });
  await expect(handle).toBeVisible();
  const box = await settled(handle);
  const track = await settled(page.locator('[data-slot="slide-to-confirm"]'));
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(box.x + box.width / 2 + ((track.width - box.width) * i) / 20, y);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
}

/** The same with the keyboard, which asks once more instead of a drag. */
export async function keyboardOff(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Turn off", exact: true }).click();
  await page.getByRole("button", { name: "Slide to turn off" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Turn it off", exact: true }).click();
}

export async function expectOff(page: Page): Promise<void> {
  await expect(page.getByText("Your number is off.")).toBeVisible({ timeout: 90_000 });
}

/** One primary button on the screen, or in the dialog that is open. */
export async function expectOnePrimary(page: Page, where: string): Promise<void> {
  const primaries = () =>
    page.evaluate(() => {
      const top =
        [...document.querySelectorAll('[role="dialog"]')].pop() ?? document.querySelector("main");
      const all = top?.querySelectorAll<HTMLElement>(
        '[data-slot="button"][data-variant="default"]',
      );
      return [...(all ?? [])].filter((b) => b.getClientRects().length > 0).length;
    });
  await expect.poll(primaries, { message: where, timeout: 8_000 }).toBe(1);
}

/** No word of the word list in what a person can read, dialogs included. */
export async function expectPlainWords(page: Page, where: string): Promise<void> {
  const { text, language } = await page.evaluate(() => ({
    text: document.body.innerText,
    language: document.documentElement.lang,
  }));
  for (const [name, pattern] of FORBIDDEN_IN[language] ?? FORBIDDEN) {
    expect(pattern.test(text), `"${name}" is visible on ${where}`).toBe(false);
  }
}

export async function checkScreen(page: Page, where: string): Promise<void> {
  await expectOnePrimary(page, where);
  await expectPlainWords(page, where);
}

/** Everything the page has put away in this browser, as one text. */
export async function stored(page: Page): Promise<string> {
  const inPage = await page.evaluate(async () => {
    const dump = (s: Storage) =>
      Array.from({ length: s.length }, (_, i) => {
        const name = s.key(i) ?? "";
        return `${name}=${s.getItem(name) ?? ""}`;
      });
    const databases = "databases" in indexedDB ? await indexedDB.databases() : [];
    return [...dump(localStorage), ...dump(sessionStorage), ...databases.map((d) => d.name ?? "")];
  });
  const cookies = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`);
  return [...inPage, ...cookies].join("\n");
}

/** Whether a text has the number in it, with or without anything between its digits. */
export function mentions(text: string, number: string): boolean {
  const national = number.replace(/^\+(44|1)/, "");
  const spaced = national.split("").join("[\\s\\u00a0.\\-]?");
  return new RegExp(spaced).test(text);
}
