/**
 * The whole journey of one person on Stellar's test network: make a wallet with a fingerprint,
 * get a number, be paid by it, keep it for longer, move it to another wallet, turn it off, and
 * see that it cannot be paid any more. Every wallet here is a throwaway one made by the page.
 *
 * Along the way it checks that the number and the wallet's secret never reach the address bar,
 * the title, the console or anything the browser keeps; that a screen with something to do has
 * one primary button; and that no technical word is ever on screen.
 */
import { expect, test } from "@playwright/test";
import {
  SECRET_KEY,
  checkScreen,
  expectOff,
  expectPlainWords,
  holdToSend,
  keyboardOff,
  mentions,
  numberOn,
  picturesOn,
  slideOff,
  stored,
  tab,
  withFingerprint,
} from "./kit";

const EXPLORER_TX = /^https:\/\/stellar\.expert\/explorer\/testnet\/tx\/[0-9a-f]{64}$/;
/** It has a digit in it: typed into the note, it must not also land in the phone number. */
const NOTE = "Invoice 014 for 2 days, thanks";

test("a number from the first press to the last, with nothing leaking", async ({
  page,
}, testInfo) => {
  const said: string[] = [];
  page.on("console", (m) => said.push(m.text()));
  page.on("pageerror", (e) => said.push(e.message));
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  const dialog = page.getByRole("dialog");
  const main = page.locator("main");

  await withFingerprint(page);
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Get paid by phone number" })).toBeVisible();
  await checkScreen(page, "the first screen");

  // "About this demo" says what is not real.
  await button("More").click();
  await page.getByRole("menuitem", { name: "About this demo" }).click();
  await expect(dialog.getByText(/The money is test money, not real money/)).toBeVisible();
  await expect(dialog.getByText(/no outside expert has looked at it/)).toBeVisible();
  await expectPlainWords(page, "about this demo");
  await button("Got it").click();

  // 1. One press. The steps tick themselves off.
  await button("Start").click();
  await expect(page.locator('[data-step="wallet"][data-state="done"]')).toBeVisible({
    timeout: 60_000,
  });
  await expectPlainWords(page, "setting up");
  const number = await numberOn(page);
  const last3 = number.slice(-3);
  const shown = `\\+44\\s7700\\s900\\s${last3}`;
  await expect(page.locator('[data-slot="wallet-chip"]')).toHaveText("Your wallet");
  await expect(page.getByText("Ends in 7 days")).toBeVisible();
  const pictures = await picturesOn(main);
  expect(pictures?.split(", "), "three pictures").toHaveLength(3);
  await expect(page.getByText("In your wallet")).toBeVisible({ timeout: 30_000 });
  await checkScreen(page, "the number at work");

  // 2. Be paid, from our test wallet, with a note. The payer sees the same three pictures.
  await button("Receive $1 from our test wallet").click();
  await expect(page).toHaveURL(/\/app\/pay$/);
  await expect(main.getByText("Their three pictures")).toBeVisible({ timeout: 30_000 });
  expect(await picturesOn(main)).toBe(pictures);
  await expect(page.getByRole("spinbutton")).toHaveAttribute("aria-valuetext", "$1");
  await button("Add a note").click();
  await page.keyboard.type(NOTE);
  await expect(page.getByRole("textbox", { name: "Note" })).toHaveValue(NOTE);
  await checkScreen(page, "pay");
  await button("Continue").click();

  await expect(
    dialog.getByRole("heading", { name: new RegExp(`^Send \\$1 to ${shown}$`) }),
  ).toBeVisible();
  await expect(dialog.getByText(/^This number was linked .*Compare the pictures/)).toBeVisible();
  expect(await picturesOn(dialog)).toBe(pictures);
  await checkScreen(page, "confirm");
  await holdToSend(page);
  await expect(dialog.getByRole("heading", { name: "Sent", exact: true })).toBeVisible({
    timeout: 90_000,
  });
  await expect(dialog.getByText(NOTE, { exact: true })).toBeVisible();
  const payment = await dialog.getByRole("link", { name: /View on Stellar/ }).getAttribute("href");
  expect(payment).toMatch(EXPLORER_TX);
  testInfo.annotations.push({ type: "testnet tx", description: payment! });
  await checkScreen(page, "sent");
  await dialog.getByRole("button", { name: "Done" }).click();

  await tab(page, "My number").click();
  await expect(main.getByText(/^\+\$1$/)).toBeVisible({ timeout: 90_000 });
  await expect(main.getByText(NOTE, { exact: true })).toBeVisible();
  await checkScreen(page, "paid");

  // 3. The link lasts longer, with one press. It is the same person as before.
  await button("Keep it longer").click();
  await expect(page.getByText(/^Done\. Your number stays linked until \w+ \d+\.$/)).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.getByText("Ends in 7 days")).toBeVisible();
  expect(await numberShown(page)).toBe(number);
  expect(await picturesOn(main)).toBe(pictures);
  await checkScreen(page, "kept for longer");

  // 4. Another wallet, the same number and the same pictures.
  await button("Change wallet").first().click();
  await expect(dialog.getByRole("heading", { name: /keep your number/ })).toBeVisible();
  await expectPlainWords(page, "change wallet");
  await dialog.getByRole("button", { name: /A second test wallet/ }).click();
  await expect(page.locator('[data-slot="wallet-chip"]')).toHaveText("Test wallet", {
    timeout: 90_000,
  });
  await expect(main.getByText("Moved. Same number, new wallet.")).toBeVisible();
  expect(await numberShown(page)).toBe(number);
  expect(await picturesOn(main)).toBe(pictures);

  // 5. Turn it off: by keyboard where motion is reduced, by a slide everywhere else.
  await (testInfo.project.name === "reduced-motion" ? keyboardOff(page) : slideOff(page));
  await expectOff(page);
  // This line appears only when every real look-up afterwards found nothing.
  await expect(page.getByTestId("off-check")).toHaveText("Checked just now", { timeout: 30_000 });
  await checkScreen(page, "off");

  // 6. It cannot be paid any more.
  await button("Try to pay it").click();
  await expect(main.getByText("Nobody has linked this number.")).toBeVisible({ timeout: 30_000 });
  await button("Continue").click();
  await expect(dialog.getByRole("heading", { name: "Nothing was sent" })).toBeVisible();
  await checkScreen(page, "nothing was sent");
  await dialog.getByRole("button", { name: "Done" }).click();

  // 7. Activity lists what really happened, newest first.
  await tab(page, "Activity").click();
  const rows = page.getByRole("list", { name: "Activity" }).getByRole("listitem");
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(0)).toContainText(new RegExp(`Turned off ${shown}`));
  await expect(rows.nth(1)).toContainText(new RegExp(`Moved ${shown} to another wallet`));
  await expect(rows.nth(2)).toContainText(new RegExp(`Linked ${shown} for longer`));
  await expect(rows.nth(5)).toContainText(new RegExp(`Linked ${shown}`));
  for (const what of [new RegExp(`Sent \\$1 to ${shown}`), /Received \$1/]) {
    const row = rows.filter({ hasText: what });
    await expect(row).toHaveCount(1);
    await expect(row.getByText(NOTE, { exact: true })).toBeVisible();
    await expect(row.getByRole("link", { name: /^View on Stellar/ })).toHaveAttribute(
      "href",
      payment!,
    );
  }
  await expectPlainWords(page, "activity");

  // 8. The number and the secrets stayed where they belong.
  expect(mentions(page.url(), number), "the number in the address").toBe(false);
  expect(await page.title()).toBe("Mergen");
  const kept = await stored(page);
  expect(mentions(kept, number), "the number in what the browser keeps").toBe(false);
  const log = said.join("\n");
  expect(mentions(log, number), "the number in the console").toBe(false);
  for (const text of [kept, log]) expect(SECRET_KEY.test(text), "a secret key").toBe(false);
});

async function numberShown(page: import("@playwright/test").Page): Promise<string> {
  const spoken = await page.locator('[data-slot="number-card"] .sr-only').first().textContent();
  return `+${(spoken ?? "").replace(/\D/g, "")}`;
}
