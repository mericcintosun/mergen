/** Routes, looks and languages. None of these needs test money. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  appStarted,
  chooseLanguage,
  expectPlainWords,
  languageSwitch,
  openLanguages,
  tab,
} from "./kit";

const PAPER = "rgb(245, 243, 238)";
const GRAPHITE = "rgb(18, 19, 20)";
const first = (page: Page) => page.getByRole("heading", { name: "Get paid by phone number" });

test("a link straight to Pay opens Pay, and a reload keeps it", async ({ page }) => {
  const expectPay = async (where: string) => {
    await expect(page.getByRole("button", { name: "Continue" }), where).toBeVisible();
    // Give the route and the state time to settle: neither may pull the other back.
    await page.waitForTimeout(600);
    await expect(page, where).toHaveURL(/\/app\/pay$/);
    await expect(tab(page, "Pay"), where).toHaveAttribute("aria-current", "page");
    await expect(first(page), where).toHaveCount(0);
  };
  await page.goto("/app/pay");
  await expectPay("a direct load");
  await page.reload();
  await expectPay("a reload");

  // After that the tabs still move the route, and back returns to Pay.
  await tab(page, "My number").click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(first(page)).toBeVisible();
  await page.goBack();
  await expectPay("back");
  expect(await page.title()).toBe("Mergen");

  // Somebody who only wants to pay gets there from the first screen too.
  await page.goto("/app");
  await page.getByRole("button", { name: "I only want to pay someone" }).click();
  await expectPay("from the first screen");
});

/** How dark the darkest point is that the browser draws there, from 0 to 255. */
async function darkest(page: Page, place: Locator): Promise<number> {
  const picture = (await place.screenshot({ animations: "disabled" })).toString("base64");
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    canvas.drawImage(image, 0, 0);
    const { data: points } = canvas.getImageData(0, 0, image.width, image.height);
    return points.reduce((low, value, i) => (i % 4 === 3 ? low : Math.min(low, value)), 255);
  }, picture);
}

test("on a phone with a home bar, nothing is painted over the words under Start", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "Only a phone has one.");
  const device = await page.context().newCDPSession(page);
  const insets = { bottom: 34, bottomMax: 34 };
  await device.send("Emulation.setSafeAreaInsetsOverride", { insets });
  await page.goto("/app");
  await appStarted(page);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  // A strip of paper is behind "Start", so that what scrolls under the button does not show.
  const next = page.locator(".edge-action + div button").first();
  await expect(next).toBeInViewport({ ratio: 1 });
  expect(await darkest(page, next)).toBeLessThan(80);
});

test("a device in dark mode still gets paper, and the command menu changes the look", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  for (const path of ["/", "/how-it-works", "/app"]) {
    await page.goto(path);
    await expect(page.locator("html"), path).not.toHaveClass(/\bdark\b/);
    await expect(page.locator("body"), path).toHaveCSS("background-color", PAPER);
  }
  await expect(first(page)).toBeVisible();
  const menu = page.getByRole("dialog");
  // The first screen is in the HTML before the app is there to hear a key.
  await appStarted(page);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(menu.getByRole("option", { name: "Dark look" })).toBeVisible();
  await page.waitForTimeout(300); // it stays open: one key press, one listener
  await menu.getByRole("option", { name: "Dark look" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);

  // The choice is the visitor's: it survives a reload, and paper is one choice away.
  await page.reload();
  await expect(first(page)).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await appStarted(page);
  await page.keyboard.press("ControlOrMeta+k");
  await menu.getByRole("option", { name: "Light look" }).click();
  await expect(page.locator("body")).toHaveCSS("background-color", PAPER);
});

test("the switch in the header changes the look, on the site and in the app", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Switch to the dark look" }).click();
  await expect(page.locator("body")).toHaveCSS("background-color", GRAPHITE);
  await page.goto("/app");
  await expect(first(page)).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.getByRole("button", { name: "Switch to the light look" }).click();
  await expect(page.locator("body")).toHaveCSS("background-color", PAPER);
});

test.describe("in Turkish", () => {
  test.use({ locale: "tr-TR" });

  test("a Turkish browser gets the Turkish page, and can leave it", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/tr$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "tr");
    await expect(page).toHaveTitle(/telefon numarasına para gönder/);

    // Links keep the language, and the app follows it.
    await page.goto("/tr/privacy");
    await expect(page).toHaveTitle("Gizlilik · Mergen");
    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Telefon numaranla para al" })).toBeVisible();

    // The choice wins over the browser from then on, also after a reload.
    await chooseLanguage(page, "English");
    await expect(first(page)).toBeVisible();
    await page.reload();
    await expect(first(page)).toBeVisible();
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("a link in a language stays in that language", async ({ page }) => {
    await page.goto("/app");
    await chooseLanguage(page, "English");
    await expect(first(page)).toBeVisible();
    await page.goto("/tr/how-it-works");
    await expect(page.locator("html")).toHaveAttribute("lang", "tr");
    await expect(page).toHaveURL(/\/tr\/how-it-works$/);
  });
});

test.describe("in Spanish", () => {
  test.use({ locale: "es-CO" });
  const firstInSpanish = (page: Page) =>
    page.getByRole("heading", { name: "Cobra con tu número de teléfono" });

  test("a Spanish browser gets the Spanish page, and can leave it", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/es$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page).toHaveTitle(/paga a un número de teléfono/);
    await expectPlainWords(page, "the landing page in Spanish");

    // Links keep the language, and the app follows it.
    await page.goto("/es/privacy");
    await expect(page).toHaveTitle("Privacidad · Mergen");
    await page.goto("/app");
    await expect(firstInSpanish(page)).toBeVisible();
    await expectPlainWords(page, "the first screen in Spanish");

    // The choice wins over the browser from then on, also after a reload.
    await chooseLanguage(page, "English");
    await expect(first(page)).toBeVisible();
    await page.reload();
    await expect(first(page)).toBeVisible();
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("a link in a language stays in that language", async ({ page }) => {
    await page.goto("/app");
    await chooseLanguage(page, "Türkçe");
    await expect(page.getByRole("heading", { name: "Telefon numaranla para al" })).toBeVisible();
    await page.goto("/es/how-it-works");
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page).toHaveURL(/\/es\/how-it-works$/);
  });

  test("the switch says which language the page is in, and lists every one by its own name", async ({
    page,
  }) => {
    await page.goto("/app");
    await expect(firstInSpanish(page)).toBeVisible();
    // The keys below are pressed for the app, not for the page that the HTML holds.
    await appStarted(page);
    await expect(languageSwitch(page)).toHaveText("ES");
    await expect(languageSwitch(page)).toHaveAccessibleName("ES · Idioma: Español");
    const before = await languageSwitch(page).boundingBox();

    const list = await openLanguages(page);
    const names = list.getByRole("menuitemradio");
    await expect(names).toHaveText(["English", "Español", "Türkçe"]);
    await expect(names.nth(0)).toHaveAttribute("lang", "en");
    await expect(names.nth(2)).toHaveAttribute("lang", "tr");
    await expect(list.getByRole("menuitemradio", { checked: true })).toHaveText("Español");
    // Every name is a target a thumb can hit. (Its size on the page: the list is still growing.)
    for (const name of await names.all()) {
      expect(await name.evaluate((item) => (item as HTMLElement).offsetHeight)).toBe(44);
    }

    // The same list by keyboard: Escape closes it and gives the focus back to the button.
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(languageSwitch(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(names.first()).toBeVisible();
    await page.keyboard.press("End");
    await expect(names.nth(2)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Telefon numaranla para al" })).toBeVisible();
    await expect(languageSwitch(page)).toHaveText("TR");
    // The button has not moved or changed its size, so nothing in the header has.
    expect(await languageSwitch(page).boundingBox()).toEqual(before);
  });

  test("on a phone, the menu of the site has the languages by name", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "phone", "the menu sheet exists on narrow screens only");
    await page.goto("/es");
    await page.getByRole("button", { name: "Abrir el menú" }).click();
    const languages = page.getByRole("dialog").getByRole("group", { name: "Idioma" });
    await expect(languages.getByRole("button")).toHaveText(["English", "Español", "Türkçe"]);
    await expect(languages.getByRole("button", { pressed: true })).toHaveText("Español");
    await languages.getByRole("button", { name: "Türkçe" }).click();
    await expect(page).toHaveURL(/\/tr$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "tr");
    // The sheet stays, in the new language, and the choice is remembered.
    await expect(page.getByRole("button", { name: "Menüyü kapat" })).toBeVisible();
    await page.goto("/");
    await expect(page).toHaveURL(/\/tr$/);
  });
});
