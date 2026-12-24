/**
 * Every page of the production build opens and shows its content.
 *
 * The other tests run against `pnpm dev` unless they are pointed elsewhere, and a build can
 * fail in ways the dev server never does (a module dropped by the bundler once left a blank
 * page). CI runs this file against `vite preview`, so it needs no service and no test money:
 *
 *   E2E_TARGET=build pnpm exec playwright test pages
 */
import { expect, test } from "@playwright/test";

const PAGES = [
  {
    path: "/",
    title: /^Mergen: pay a phone number/,
    shows: "Get paid by phone number, even after",
  },
  { path: "/how-it-works", title: "How it works \u00b7 Mergen", shows: "How Mergen works" },
  { path: "/privacy", title: "Privacy \u00b7 Mergen", shows: "Privacy, in plain words" },
  { path: "/app", title: "Mergen", shows: "Get paid by phone number" },
  { path: "/app/pay", title: "Mergen", shows: "Continue" },
  { path: "/app/activity", title: "Mergen", shows: "Activity" },
  { path: "/tr", title: /^Mergen: Stellar cüzdanından/, shows: "Telefon numaranla para al" },
  { path: "/tr/how-it-works", title: "Nasıl çalışır \u00b7 Mergen", shows: "Mergen nasıl çalışır" },
  { path: "/tr/privacy", title: "Gizlilik \u00b7 Mergen", shows: "Sade sözlerle gizlilik" },
  { path: "/es", title: /^Mergen: paga a un número/, shows: "Cobra con tu número de teléfono" },
  { path: "/es/how-it-works", title: "Cómo funciona \u00b7 Mergen", shows: "Cómo funciona Mergen" },
  {
    path: "/es/privacy",
    title: "Privacidad \u00b7 Mergen",
    shows: "Privacidad, en palabras simples",
  },
  {
    path: "/no-such-page",
    title: "Page not found \u00b7 Mergen",
    shows: "Nothing is linked to this",
  },
];

for (const { path, title, shows } of PAGES) {
  test(`${path} opens and shows its content`, async ({ page }) => {
    const crashes: string[] = [];
    page.on("pageerror", (error) => crashes.push(String(error)));
    // `vite preview` and the host send the site's content security policy: nothing may need more.
    page.on("console", (message) => {
      if (/content security policy/i.test(message.text())) crashes.push(message.text());
    });
    await page.goto(path);
    // The text is in the HTML already, so it says nothing about the scripts: wait for the app.
    await expect(page.locator("#root:not([data-still]) > *").first()).toBeAttached();
    await expect(page.locator("#root").getByText(shows).first()).toBeVisible();
    await expect(page).toHaveTitle(title);
    expect(crashes, "errors thrown while the page opened").toEqual([]);
  });
}

// The narrowest phones are 320 pixels wide. A page that is wider than its screen slides sideways
// under the thumb, and what stands at its right edge is cut off.
for (const [locale, site] of [
  ["en-US", ""],
  ["tr-TR", "/tr"],
  ["es-MX", "/es"],
] as const) {
  test.describe(`on the narrowest phone, ${locale}`, () => {
    test.use({ locale, viewport: { width: 320, height: 568 } });

    test("no page is wider than the screen", async ({ page }) => {
      const pages = [
        site || "/",
        `${site}/how-it-works`,
        `${site}/privacy`,
        "/app",
        "/app/pay",
        "/app/activity",
        "/no-such-page",
      ];
      for (const path of pages) {
        await page.goto(path);
        await expect(page.locator("#root:not([data-still]) > *").first()).toBeAttached();
        const over = () => {
          const { scrollWidth, clientWidth } = document.documentElement;
          return scrollWidth - clientWidth;
        };
        expect(await page.evaluate(over), `${path} is this much too wide`).toBe(0);
      }
    });
  });
}
