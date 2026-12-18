/** Routes, looks and languages. None of these needs test money. */
import { expect, test, type Page } from "@playwright/test";
import { tab } from "./kit";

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
  await page.keyboard.press("ControlOrMeta+k");
  await expect(menu.getByRole("option", { name: "Dark look" })).toBeVisible();
  await page.waitForTimeout(300); // it stays open: one key press, one listener
  await menu.getByRole("option", { name: "Dark look" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);

  // The choice is the visitor's: it survives a reload, and paper is one choice away.
  await page.reload();
  await expect(first(page)).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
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
    const toEnglish = page.getByRole("button", { name: "English" });
    await toEnglish.click();
    await expect(first(page)).toBeVisible();
    await page.reload();
    await expect(first(page)).toBeVisible();
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("a link in a language stays in that language", async ({ page }) => {
    await page.goto("/app");
    await page.getByRole("button", { name: "English" }).click();
    await expect(first(page)).toBeVisible();
    await page.goto("/tr/how-it-works");
    await expect(page.locator("html")).toHaveAttribute("lang", "tr");
    await expect(page).toHaveURL(/\/tr\/how-it-works$/);
  });
});
