/**
 * The whole journey of one person on Stellar's test network: make a wallet with a fingerprint,
 * get a number, be paid by it, keep it for longer, move it to another wallet, see Stellar stop a
 * payment that was approved before that and let a new one through, turn the number off, and see
 * that it cannot be paid any more. Every wallet here is a throwaway one made by the page.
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
/** Pay says this under the pictures of the person's own number. */
const OWN_PICTURES = "Whoever pays you sees the same three here.";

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
  await expect(dialog.getByText(/The money here is test money, not real money/)).toBeVisible();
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
  await expect(page.getByText("The link of this number ends in 7 days")).toBeVisible();
  const pictures = await picturesOn(main);
  expect(pictures?.split(", "), "three pictures").toHaveLength(3);
  await expect(page.getByText("In your wallet", { exact: true })).toBeVisible({ timeout: 30_000 });
  await checkScreen(page, "the number at work");

  // 2. Be paid, from our test wallet, with a note. The payer sees the same three pictures.
  await button("Send $1 to your number").click();
  await expect(page).toHaveURL(/\/app\/pay$/);
  await expect(main.getByText("Your own number", { exact: true })).toBeVisible();
  await expect(main.getByText(/^You play the payer here\./)).toBeVisible();
  await expect(main.getByText(OWN_PICTURES)).toBeVisible({ timeout: 30_000 });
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
  await expect(dialog.getByText(/^Whoever pays you with Mergen sees these three/)).toBeVisible();
  expect(await picturesOn(dialog)).toBe(pictures);
  await checkScreen(page, "confirm");
  await holdToSend(page);
  await expect(dialog.getByRole("heading", { name: "$1 arrived", exact: true })).toBeVisible({
    timeout: 90_000,
  });
  await expect(
    dialog.getByText("It was sent to your number and landed in your wallet."),
  ).toBeVisible();
  await expect(dialog.getByText(NOTE, { exact: true })).toBeVisible();
  const payment = await dialog.getByRole("link", { name: /View on Stellar/ }).getAttribute("href");
  expect(payment).toMatch(EXPLORER_TX);
  testInfo.annotations.push({ type: "testnet tx", description: payment! });
  await checkScreen(page, "sent");
  await dialog.getByRole("button", { name: "Done" }).click();

  // The next thing to see is the money, and the app goes there by itself.
  await expect(page).toHaveURL(/\/app$/);
  await expect(main.getByText(/^\+\$1$/)).toBeVisible({ timeout: 90_000 });
  await expect(main.getByText("$1 arrived. It is in your wallet.")).toBeVisible();
  await expect(main.getByText(NOTE, { exact: true })).toBeVisible();
  await checkScreen(page, "paid");

  // 3. The link lasts longer, with one press. It is the same person as before.
  await button("Keep it longer").click();
  await expect(page.getByText(/^Done\. Your number stays linked until \w+ \d+\.$/)).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.getByText("The link of this number ends in 7 days")).toBeVisible();
  expect(await numberShown(page)).toBe(number);
  expect(await picturesOn(main)).toBe(pictures);
  await checkScreen(page, "kept for longer");

  // 4. Another wallet, the same number and the same pictures.
  await button("Change wallet").first().click();
  await expect(dialog.getByRole("heading", { name: /keep your number/ })).toBeVisible();
  await expectPlainWords(page, "change wallet");
  await dialog.getByRole("button", { name: /A test wallet/ }).click();
  await expect(page.locator('[data-slot="wallet-chip"]')).toHaveText("Your test wallet", {
    timeout: 90_000,
  });
  await expect(main.getByText("Moved. Same number, new wallet.")).toBeVisible();
  // It is another wallet, so another amount: the page says where the rest is.
  await expect(main.getByText("In your test wallet", { exact: true })).toBeVisible();
  await expect(main.getByText("What you had before is still in your old wallet.")).toBeVisible();
  expect(await numberShown(page)).toBe(number);
  expect(await picturesOn(main)).toBe(pictures);

  // 5. Two payments to the same number. Our test wallet approved the first one for the old
  //    wallet, before the change: Stellar stops it, in public. The second one arrives.
  const lead = page.getByText(/^Before you changed wallets, our test wallet approved a payment/);
  await expect(lead.filter({ visible: true })).toBeVisible();
  await button("Send both payments").click();
  const ended = (which: string) => page.locator(`[data-payment="${which}"]:visible`);
  await expect(ended("old")).toContainText("Stopped, as it should be. The payer keeps the money.", {
    timeout: 60_000,
  });
  await expect(ended("fresh")).toContainText("It is in your new wallet.", { timeout: 60_000 });
  for (const which of ["old", "fresh"]) {
    // On a phone too, where the card starts below the number: nobody has to look for it.
    await expect(ended(which)).toBeInViewport({ ratio: 1 });
    const link = await ended(which).getByRole("link").getAttribute("href");
    expect(link).toMatch(EXPLORER_TX);
    testInfo.annotations.push({ type: `testnet tx (${which})`, description: link! });
  }
  const stopped = await ended("old").getByRole("link").getAttribute("href");
  await expect(main.getByText(/^\+\$1$/)).toHaveCount(2, { timeout: 90_000 });
  await checkScreen(page, "after the change of wallets");
  // A phone shows one step at a time: what came of the payments stays until the person goes on.
  const wide = (page.viewportSize()?.width ?? 0) >= 1024;
  const goOn = button("Next step");
  if (wide) await expect(goOn).toHaveCount(0);
  else await goOn.click();
  await expect(button("Turn it off")).toBeInViewport({ ratio: 1 });
  await checkScreen(page, "before turning it off");

  // 6. Turn it off: by keyboard where motion is reduced, by a slide everywhere else.
  await (testInfo.project.name === "reduced-motion" ? keyboardOff(page) : slideOff(page));
  await expectOff(page);
  // This line appears only when every real look-up afterwards found nothing.
  await expect(page.getByTestId("off-check")).toHaveText("Checked just now", { timeout: 30_000 });
  await checkScreen(page, "off");

  // 7. It cannot be paid any more.
  await button("Try to pay it").click();
  await expect(
    main.getByText("You turned this number off, so it leads to no wallet now."),
  ).toBeVisible({ timeout: 30_000 });
  await button("Continue").click();
  await expect(dialog.getByRole("heading", { name: "Nothing was sent" })).toBeVisible();
  await checkScreen(page, "nothing was sent");
  await dialog.getByRole("button", { name: "Done" }).click();

  // The tour ends here, and says so where the person is looking.
  await expect(page).toHaveURL(/\/app$/);
  const over = main.getByText("All six steps are done.").filter({ visible: true });
  await expect(over).toBeInViewport({ ratio: 1 });
  await checkScreen(page, "the end of the tour");

  // 8. Activity lists what really happened, newest first. What our test wallet sent to the
  //    person's own number is listed once: as money that they received.
  await tab(page, "Activity").click();
  const rows = page.getByRole("list", { name: "Activity" }).getByRole("listitem");
  await expect(rows).toHaveCount(7);
  await expect(rows.nth(0)).toContainText(new RegExp(`Turned off ${shown}`));
  await expect(rows.nth(1)).toContainText("Received $1");
  await expect(rows.nth(2)).toContainText("A payment of $1 to your old wallet was stopped");
  await expect(rows.nth(2).getByRole("link")).toHaveAttribute("href", stopped!);
  await expect(rows.nth(3)).toContainText(new RegExp(`Moved ${shown} to another wallet`));
  await expect(rows.nth(4)).toContainText(new RegExp(`Linked ${shown} for longer`));
  await expect(rows.nth(5)).toContainText("Received $1");
  await expect(rows.nth(5).getByText(NOTE, { exact: true })).toBeVisible();
  await expect(rows.nth(5).getByRole("link", { name: /^View on Stellar/ })).toHaveAttribute(
    "href",
    payment!,
  );
  await expect(rows.nth(6)).toContainText(new RegExp(`Linked ${shown}`));
  await expectPlainWords(page, "activity");

  // 9. The number and the secrets stayed where they belong.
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
