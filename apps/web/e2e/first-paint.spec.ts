/**
 * What somebody sees before the scripts are there, or without them.
 *
 * The build writes the first screen of every page into its HTML, and the app takes its place when
 * it starts. These tests hold the scripts back, so they need a build (`E2E_TARGET=build`, or a
 * deployment); the dev server sends an empty page and is skipped. They need no service.
 */
import { expect, test, type Page } from "@playwright/test";

const SCRIPTS = /\/assets\/.*\.js$/;

/** Opens a page whose scripts wait until the returned function is called. */
async function openWithoutScripts(page: Page, path: string): Promise<() => Promise<void>> {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(SCRIPTS, async (route) => {
    await held;
    await route.continue().catch(() => undefined);
  });
  await page.goto(path, { waitUntil: "commit" });
  await expect(page.locator("#root[data-still]")).toBeVisible();
  return async () => {
    release();
    await expect(page.locator("#root")).not.toHaveAttribute("data-still");
  };
}

test.beforeEach(async ({ request }) => {
  const html = await (await request.get("/")).text();
  test.skip(!html.includes("data-still"), "only a build has its pages in the HTML");
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  for (const [path, heading] of [
    ["/", "Pay a phone number from the Stellar wallet you already have."],
    ["/how-it-works", "How Mergen works"],
    ["/privacy", "Privacy, in plain words"],
    ["/tr", "Stellar cüzdanından bir telefon numarasına para gönder."],
    ["/tr/how-it-works", "Mergen nasıl çalışır"],
    ["/tr/privacy", "Sade sözlerle gizlilik"],
    ["/es", "Paga a un número de teléfono desde la billetera Stellar que ya tienes."],
    ["/es/how-it-works", "Cómo funciona Mergen"],
    ["/es/privacy", "Privacidad, en palabras simples"],
    ["/app", "Get paid by phone number"],
  ] as const) {
    test(`${path} can be read`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    });
  }

  test("the answers on How it works are all open", async ({ page }) => {
    await page.goto("/how-it-works");
    const answers = page.locator('[data-slot="accordion-item"] p, [role="region"]');
    expect(await answers.count()).toBeGreaterThan(5);
    for (const answer of await answers.all()) await expect(answer).toBeVisible();
  });
});

test("the app takes the place of the page without moving anything", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { moved: 0 });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        (window as unknown as { moved: number }).moved += (
          entry as PerformanceEntry & { value: number }
        ).value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  const start = await openWithoutScripts(page, "/");
  await page.evaluate(() => document.fonts.ready);
  // Somebody has read on. They are not sent back to the top.
  await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
  await start();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.scrollY)).toBe(600);
  const moved = await page.evaluate(() => (window as unknown as { moved: number }).moved);
  expect(moved, "layout shift").toBeLessThan(0.02);
});

test("a press that came before the app is not lost", async ({ page }) => {
  const start = await openWithoutScripts(page, "/");
  await page.getByRole("button", { name: "Switch to the dark look" }).click();
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  await start();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
});

test("a press on the language switch before the app opens its list", async ({ page }) => {
  const start = await openWithoutScripts(page, "/app");
  await page
    .locator("header")
    .getByRole("button", { name: /^[A-Z]{2} · / })
    .click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await start();
  // The list is a part of the app that is fetched when it is wanted: the press waits for it.
  const names = page.getByRole("menu").getByRole("menuitemradio");
  await expect(names).toHaveText(["English", "Español", "Türkçe"]);
  await expect(page.getByRole("menuitemradio", { checked: true })).toHaveText("English");
});

test("a link works before the app is there", async ({ page }) => {
  await openWithoutScripts(page, "/");
  await page.getByRole("link", { name: "Try the demo" }).first().click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "Get paid by phone number" })).toBeVisible();
});

test("somebody who made a wallet here is greeted with it at once", async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("wallet", JSON.stringify({ v: 1, passkey: "AAAA", sealed: null })),
  );
  await openWithoutScripts(page, "/app");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Get paid by phone number" })).toBeHidden();
});

test.describe("in Turkish", () => {
  test.use({ locale: "tr-TR" });

  test("nobody sees the page in English first", async ({ page }) => {
    await openWithoutScripts(page, "/how-it-works#sorular");
    await expect(page).toHaveURL(/\/tr\/how-it-works#sorular$/);
    await expect(page.getByRole("heading", { name: "Mergen nasıl çalışır" })).toBeVisible();

    // The app has one address for every language.
    await page.goto("/app", { waitUntil: "commit" });
    await expect(page.getByRole("heading", { name: "Telefon numaranla para al" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Get paid by phone number" })).toBeHidden();
  });
});

test.describe("in Spanish", () => {
  test.use({ locale: "es-MX" });

  test("nobody sees the page in English first", async ({ page }) => {
    await openWithoutScripts(page, "/how-it-works#preguntas");
    await expect(page).toHaveURL(/\/es\/how-it-works#preguntas$/);
    await expect(page.getByRole("heading", { name: "Cómo funciona Mergen" })).toBeVisible();

    // The app has one address for every language.
    await page.goto("/app", { waitUntil: "commit" });
    await expect(
      page.getByRole("heading", { name: "Cobra con tu número de teléfono" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Get paid by phone number" })).toBeHidden();
    await expect(page.getByRole("heading", { name: "Telefon numaranla para al" })).toBeHidden();
  });

  test("somebody who made a wallet here is greeted in Spanish at once", async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem("wallet", JSON.stringify({ v: 1, passkey: "AAAA", sealed: null })),
    );
    await openWithoutScripts(page, "/app");
    await expect(page.getByRole("heading", { name: "Hola de nuevo" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeHidden();
  });
});
