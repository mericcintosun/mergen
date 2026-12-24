/**
 * Two people, each with a browser of their own, and nothing but Stellar between them. What one
 * does with their number has to reach a payment that the other has already started.
 */
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import {
  appStarted,
  checkScreen,
  expectOff,
  expectPlainWords,
  holdToSend,
  keyboardOff,
  picturesOn,
  start,
  tab,
  withFingerprint,
} from "./kit";

async function apart(
  browser: Browser,
  testInfo: TestInfo,
  play: (owner: Page, payer: Page) => Promise<void>,
): Promise<void> {
  const { baseURL, viewport } = testInfo.project.use;
  const sides = await Promise.all(
    [0, 1].map(() => browser.newContext({ baseURL, viewport: viewport ?? undefined })),
  );
  try {
    const [owner, payer] = await Promise.all(sides.map((side) => side.newPage()));
    await withFingerprint(owner!);
    await play(owner!, payer!);
  } finally {
    await Promise.all(sides.map((side) => side.close()));
  }
}

/**
 * Types a number on Pay, and waits until it was found. One is there already, so the keys are
 * away. They come back with "Change".
 */
async function enter(payer: Page, number: string): Promise<void> {
  await payer.getByRole("button", { name: "Change the number" }).click();
  await payer.getByRole("button", { name: "Clear" }).click();
  await payer.keyboard.type(number.slice(3));
  await expect(payer.locator('main [data-slot="pictures"]')).toBeVisible({ timeout: 30_000 });
}

/** Types a number on Pay and stops at the confirm step. */
async function review(payer: Page, number: string): Promise<void> {
  await payer.goto("/app/pay");
  // The digits are typed for the app: the page that the HTML holds does not hear them.
  await appStarted(payer);
  await enter(payer, number);
  await payer.getByRole("button", { name: "Continue" }).click();
  await expect(
    payer.getByRole("dialog").getByRole("button", { name: /Hold to send/ }),
  ).toBeVisible();
}

test("a number turned off stops a payment confirmed on the other side", async ({
  browser,
}, testInfo) => {
  await apart(browser, testInfo, async (owner, payer) => {
    const number = await start(owner);
    await review(payer, number);
    await expect(
      payer.getByRole("dialog").getByText(/^This number was linked .*Ask them which three/),
    ).toBeVisible();
    await keyboardOff(owner);
    await expectOff(owner);

    await holdToSend(payer);
    const tray = payer.getByRole("dialog");
    await expect(tray.getByText("Nobody has linked this number. Nothing was sent.")).toBeVisible({
      timeout: 90_000,
    });
    await expect(payer.getByText("Sent", { exact: true })).toHaveCount(0);
  });
});

test("a number moved to a new wallet stops it too, and is still the same person", async ({
  browser,
}, testInfo) => {
  await apart(browser, testInfo, async (owner, payer) => {
    const number = await start(owner);
    const tray = payer.getByRole("dialog");
    // The first payment goes through, so the payer knows this person from now on.
    await review(payer, number);
    const pictures = await picturesOn(tray);
    await holdToSend(payer);
    await expect(tray.getByRole("heading", { name: "Sent", exact: true })).toBeVisible({
      timeout: 90_000,
    });
    await tray.getByRole("button", { name: "Done" }).click();

    // A second one waits at the confirm step while the owner changes wallets.
    await payer.getByRole("button", { name: "Continue" }).click();
    await expect(tray.getByText("The same person as last time.")).toBeVisible();
    await owner.getByRole("button", { name: "Change wallet" }).first().click();
    await owner.getByRole("button", { name: /A test wallet/ }).click();
    await expect(owner.getByText("Moved. Same number, new wallet.")).toBeVisible({
      timeout: 90_000,
    });
    await holdToSend(payer);
    await expect(tray.getByRole("heading", { name: "New wallet" })).toBeVisible({
      timeout: 90_000,
    });
    await expect(tray.getByText(/Nothing was sent\./)).toBeVisible();

    // Checked again, it is the same person with a new wallet, and the money follows them.
    await tray.getByRole("button", { name: "Check it again" }).click();
    const main = payer.locator("main");
    await expect(main.getByText("The same person, with a new wallet.")).toBeVisible({
      timeout: 30_000,
    });
    expect(await picturesOn(main)).toBe(pictures);
    await payer.getByRole("button", { name: "Continue" }).click();
    await expect(tray.getByText(/Their old wallet approved it\./)).toBeVisible();
    await holdToSend(payer);
    await expect(tray.getByRole("heading", { name: "Sent", exact: true })).toBeVisible({
      timeout: 90_000,
    });
    await expect(
      owner
        .locator("main")
        .getByText(/^\+\$1$/)
        .first(),
    ).toBeVisible({
      timeout: 60_000,
    });
  });
});

test("a payment that repeats says beforehand when it will not go out, and why", async ({
  browser,
}, testInfo) => {
  // It takes two made-up numbers, and the service gives only so many in an hour.
  test.skip(testInfo.project.name === "reduced-motion", "nothing in it moves on its own");
  await apart(browser, testInfo, async (owner, payer) => {
    const number = await start(owner);
    // Only a wallet that stays can repeat a payment: with it goes the way to stop.
    await withFingerprint(payer);
    await start(payer);
    await tab(payer, "Pay").click();
    await enter(payer, number);
    await payer.getByRole("button", { name: "Change to XLM" }).click();
    await payer.getByRole("button", { name: "Continue" }).click();
    const tray = payer.getByRole("dialog");
    await tray.getByRole("button", { name: /^Send with/ }).click();
    await expect(tray.getByRole("heading", { name: "Sent", exact: true })).toBeVisible({
      timeout: 90_000,
    });

    // A made-up number is linked for a week, and the first of these payments is a month away.
    await tray.getByRole("button", { name: "Repeat every month" }).click();
    const ends =
      /^The link of this number ends on \w+ \d+, before this payment goes out\. They can/;
    await expect(tray.getByText(/^The next one is due on \w+ \d+\. It goes out/)).toBeVisible({
      timeout: 60_000,
    });
    await expect(tray.getByText(ends)).toBeVisible();
    await checkScreen(payer, "a payment that repeats");
    await tray.getByRole("button", { name: "Done" }).click();
    await tab(payer, "Activity").click();
    const orders = payer.getByRole("region", { name: "Every month" });
    await expect(orders.getByText(ends)).toBeVisible();

    // The app looks again every minute.
    await keyboardOff(owner);
    await expectOff(owner);
    await expect(orders.getByText("This number is off, so nothing goes out.")).toBeVisible({
      timeout: 90_000,
    });
    await expect(orders.getByText(/^Next: /)).toHaveCount(0);
    await expectPlainWords(payer, "a payment that will not go out");
    await orders.getByRole("button", { name: "Stop" }).click();
    await expect(orders).toHaveCount(0, { timeout: 60_000 });
  });
});
