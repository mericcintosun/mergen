/**
 * Two people, each with a browser of their own, and nothing but Stellar between them. What one
 * does with their number has to reach a payment that the other has already started.
 */
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import {
  appStarted,
  expectOff,
  holdToSend,
  keyboardOff,
  picturesOn,
  start,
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

/** Types a number on Pay and stops at the confirm step. */
async function review(payer: Page, number: string): Promise<void> {
  await payer.goto("/app/pay");
  // The digits are typed for the app: the page that the HTML holds does not hear them.
  await appStarted(payer);
  // The sample number is there already, so the keys are away. They come back with "Change".
  await payer.getByRole("button", { name: "Change the number" }).click();
  await payer.getByRole("button", { name: "Clear" }).click();
  await payer.keyboard.type(number.slice(3));
  await expect(payer.locator('main [data-slot="pictures"]')).toBeVisible({ timeout: 30_000 });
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
      payer.getByRole("dialog").getByText(/^This number was linked .*Compare the pictures/),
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
    await owner.getByRole("button", { name: /A second test wallet/ }).click();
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
    await expect(tray.getByText(/It is still the same person\./)).toBeVisible();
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
