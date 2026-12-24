/**
 * Closing the page and coming back, on Stellar's test network. The browser keeps the passkey,
 * as a phone does, and the app keeps one sealed note. Everything else has to come back from
 * the fingerprint and from Stellar.
 *
 * There are two kinds of device. On one a passkey gives a secret, which opens an ordinary
 * wallet. On the other it can only sign, and the wallet is an account of its own kind on
 * Stellar. Nobody should be able to tell which one they have, so the steps are the same.
 */
import { expect, test, type Page } from "@playwright/test";
import {
  SECRET_KEY,
  expectOff,
  expectPlainWords,
  holdToSend,
  keyboardOff,
  mentions,
  numberOn,
  picturesOn,
  start,
  stored,
  tab,
  withFingerprint,
} from "./kit";

const WALLET = '[data-slot="wallet-chip"]';

/** The note is sealed a moment after the link. Until then there is nothing to come back to. */
const untilKept = (page: Page) =>
  expect.poll(async () => (await stored(page)).includes("sealed"), { timeout: 15_000 }).toBe(true);

/** Away and back: nothing of the app is left in memory. */
async function comeBack(page: Page): Promise<void> {
  await page.goto("about:blank");
  await page.goto("/app");
}

/** Our test wallet pays this person's number, and the money arrives. */
async function bePaid(page: Page): Promise<void> {
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Send $1 to your number" }).click();
  await expect(page.getByText("Whoever pays you sees the same three here.")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await holdToSend(page);
  await expect(dialog.getByRole("heading", { name: "$1 arrived", exact: true })).toBeVisible({
    timeout: 90_000,
  });
  await dialog.getByRole("button", { name: "Done" }).click();
  await expectArrived(page);
}

const expectArrived = (page: Page) =>
  expect(page.locator("main").getByText(/^\+\$1$/)).toBeVisible({ timeout: 90_000 });

for (const { device, secret } of [
  { device: "whose passkeys open a wallet", secret: true },
  { device: "whose passkeys can only sign", secret: false },
]) {
  test.describe(`on a device ${device}`, () => {
    test("a wallet is still there after the page was closed, and works", async ({ page }) => {
      await withFingerprint(page, { secret });
      const main = page.locator("main");
      const number = await start(page);
      const pictures = await picturesOn(main);
      await bePaid(page);
      await untilKept(page);
      const kept = await stored(page);
      expect(mentions(kept, number), "the number in what the browser keeps").toBe(false);
      expect(SECRET_KEY.test(kept), "a secret key in what the browser keeps").toBe(false);

      await comeBack(page);
      await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
      await expect(page.getByText(number.slice(-3), { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Open my wallet" }).click();
      expect(await numberOn(page)).toBe(number);
      expect(await picturesOn(main)).toBe(pictures);
      await expect(page.locator(WALLET)).toHaveText("Your wallet");
      await expectArrived(page);

      // It pays with a fingerprint and no hold.
      await tab(page, "Pay").click();
      await expect(page.getByRole("button", { name: /From:.*Your wallet/ })).toBeVisible();
      await expect(page.getByText("Their three pictures")).toBeVisible();
      await page.getByRole("button", { name: "Change to XLM" }).click();
      await page.getByRole("button", { name: "Continue" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByText(/^That is [\d.]+\sXLM right now\./)).toBeVisible();
      await dialog.getByRole("button", { name: /^Send with/ }).click();
      await expect(dialog.getByRole("heading", { name: "Sent", exact: true })).toBeVisible({
        timeout: 90_000,
      });

      // The same payment every month, and the way to stop it.
      await dialog.getByRole("button", { name: "Repeat every month" }).click();
      await expect(dialog.getByText(/^It repeats every 30 days, up to 5 more times\./)).toBeVisible(
        {
          timeout: 60_000,
        },
      );
      await expect(dialog.getByText(/^The next one is due on \w+ \d+\. It goes out/)).toBeVisible();
      await dialog.getByRole("button", { name: "Done" }).click();
      await tab(page, "Activity").click();
      const orders = page.getByRole("region", { name: "Every month" });
      await expect(orders.getByText(/5 to go/)).toBeVisible();
      await orders.getByRole("button", { name: "Stop" }).click();
      await expect(orders).toHaveCount(0, { timeout: 60_000 });
      // The sentence is in the list, and a second time for whoever uses a screen reader.
      const list = page.getByRole("list", { name: "Activity" });
      await expect(list.getByText(/^Stopped the monthly payment of [\d.]+\sXLM$/)).toBeVisible();
      await expect(list.getByText(/^Sent \$\d+ to \+44\s7700\s900\s100$/)).toBeVisible();

      // The link lasts longer in a wallet that was opened again, and it is the same person. The
      // journey does this with the other kind of wallet. Each time counts as a made-up number,
      // and the service gives only so many in an hour.
      await tab(page, "My number").click();
      if (!secret) {
        await page.getByRole("button", { name: "Keep it longer" }).click();
        const done = page.getByText(/^Done\. Your number stays linked until \w+ \d+\.$/);
        await expect(done).toBeVisible({ timeout: 90_000 });
        expect(await picturesOn(main)).toBe(pictures);
      }

      await keyboardOff(page);
      await expectOff(page);
      await expect(page.getByTestId("off-check")).toHaveText("Checked just now");
      await expectPlainWords(page, "the number turned off");
    });

    test("another device opens it as well, once the number is typed", async ({ page }) => {
      const copyPasskeys = await withFingerprint(page, { secret });
      const main = page.locator("main");
      const number = await start(page);
      const pictures = await picturesOn(main);
      await untilKept(page);
      // The person's other device has their passkey and has never seen this page. It may get
      // more out of the passkey, and still has to find the wallet that is there.
      if (!secret) await copyPasskeys({ secret: true });
      await page.evaluate(() => localStorage.clear());
      await comeBack(page);
      await page.getByRole("button", { name: "I made a wallet here before" }).click();
      await expect(page.getByRole("heading", { name: "Which number is yours?" })).toBeVisible();
      await expectPlainWords(page, "which number is yours");

      const field = page.getByRole("textbox", { name: "Your phone number" });
      const typed = async (last3: string) => {
        await field.fill(`+44 7700 900 ${last3}`);
        await page.getByRole("button", { name: "Continue" }).click();
      };
      await typed(number.endsWith("999") ? "998" : "999");
      await expect(page.getByText("That number does not lead to this wallet.")).toBeVisible();
      await typed(number.slice(-3));
      expect(await numberOn(page)).toBe(number);
      expect(await picturesOn(main)).toBe(pictures);
      await expect(page.locator(WALLET)).toHaveText("Your wallet");
      // From now on this device knows, and asks for the fingerprint only.
      await untilKept(page);
      await comeBack(page);
      await page.getByRole("button", { name: "Open my wallet" }).click();
      expect(await numberOn(page)).toBe(number);
    });
  });
}

test("a browser that cannot open the wallet says so, and does not call it gone", async ({
  page,
}) => {
  const copyPasskeys = await withFingerprint(page);
  await start(page);
  await untilKept(page);
  await copyPasskeys({ secret: false });
  await page.evaluate(() => localStorage.clear());
  await comeBack(page);
  await page.getByRole("button", { name: "I made a wallet here before" }).click();
  await expect(page.getByRole("alert")).toHaveText("This browser cannot open it.");
});

test("a browser without passkeys gets test wallets, and shows the same with them", async ({
  page,
}) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, "PublicKeyCredential"));
  await page.goto("/app");
  await expect(page.getByText(/^A quick test wallet\. It is gone when you close/)).toBeVisible();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await numberOn(page);
  await expect(page.locator(WALLET)).toHaveText("Your test wallet");
  await bePaid(page);

  // Nothing is offered that cannot work here, and there is still a wallet to change to.
  await page.getByRole("button", { name: "Change wallet" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: /A wallet I already have/ })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /A new wallet here/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: /A second test wallet/ }).click();
  await expect(page.locator(WALLET)).toHaveText("Second test wallet", { timeout: 90_000 });
  await expect(page.getByText("Moved. Same number, new wallet.")).toBeVisible();

  await page.getByRole("button", { name: "Send both payments" }).click();
  const payment = (which: string) => page.locator(`[data-payment="${which}"]:visible`);
  await expect(payment("old")).toContainText("Stopped, as it should be.", { timeout: 60_000 });
  await expect(payment("old")).toBeInViewport({ ratio: 1 });
  await expect(payment("fresh")).toContainText("It is in your new wallet.", { timeout: 60_000 });

  // The wallet that has the number now is the one that turns it off.
  await keyboardOff(page);
  await expectOff(page);
});
