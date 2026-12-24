/**
 * Linking a number to a wallet the person already has, on Stellar testnet.
 *
 * The wallet is a stand-in for the Rabet extension: the same object on the page, with the same
 * two calls, backed by a throwaway key that stays in this test. It shows that the app works
 * through a wallet that only connects and signs. It does not show that an installed extension
 * behaves the same way.
 */
import { expect, test, type Page } from "@playwright/test";
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { resolvePhone } from "@mergenpay/sdk";
import { expectOff, holdToSend, keyboardOff, numberOn } from "./kit";

type Answer = "approve" | "refuse";

interface StandIn {
  address: string;
  /** What the wallet says the next time it is asked. Afterwards it approves. */
  next: Answer;
  /** The network of every transaction it was asked to sign. */
  asked: string[];
}

/** Puts the stand-in on every page of the test, before any of the app's code runs. */
async function installWallet(page: Page): Promise<StandIn> {
  const key = Keypair.random();
  const wallet: StandIn = { address: key.publicKey(), next: "approve", asked: [] };
  await page.exposeFunction("__walletSign", (xdr: string, network: string) => {
    wallet.asked.push(network);
    const answer = wallet.next;
    wallet.next = "approve";
    if (answer === "refuse") return null;
    const tx = TransactionBuilder.fromXdr(xdr, Networks.TESTNET);
    tx.sign(key);
    return tx.toXdr();
  });
  await page.addInitScript((publicKey) => {
    const sign = (xdr: string, network: string) =>
      (
        window as unknown as { __walletSign: (x: string, n: string) => Promise<string | null> }
      ).__walletSign(xdr, network);
    Object.assign(window, {
      rabet: {
        connect: async () => ({ publicKey }),
        sign: async (xdr: string, network: string) => {
          const signed = await sign(xdr, network);
          if (signed === null) throw new Error("User rejected the request");
          return { xdr: signed };
        },
      },
    });
  }, wallet.address);
  return wallet;
}

test("without a wallet in the browser, the app says so and offers to make one", async ({
  page,
}) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "I already have a Stellar wallet" }).click();
  const tray = page.getByRole("dialog", { name: "No wallet found" });
  await expect(tray).toBeVisible();
  await expect(tray.getByRole("button", { name: "Make one here" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
});

test("a person links the wallet they already have, is paid in it and turns it off with it", async ({
  page,
  baseURL,
}) => {
  const wallet = await installWallet(page);
  await page.goto("/app");

  // They change their mind in the wallet first: nothing is linked, and they can try again.
  wallet.next = "refuse";
  await page.getByRole("button", { name: "I already have a Stellar wallet" }).click();
  const tray = page.getByRole("dialog", { name: "Choose your wallet" });
  await tray.getByRole("button", { name: "Rabet" }).click();
  await expect(page.getByText("You said no in your wallet. Nothing was linked.")).toBeVisible({
    timeout: 120_000,
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();

  // The wallet approves, and the number leads to it.
  const number = await numberOn(page);
  const chip = page.locator('[data-slot="wallet-chip"]');
  await expect(chip).toHaveText("Rabet");
  const found = () => resolvePhone(number, { attesterUrl: `${baseURL}/svc/attester` });
  expect(await found()).toMatchObject({ status: "found", destination: wallet.address });

  // Starting over would leave the number on with no way to turn it off here: the app asks.
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Start over" }).click();
  const question = page.getByRole("dialog", { name: "Your number is still on" });
  await expect(question.getByRole("button", { name: "Turn it off first" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(chip).toHaveText("Rabet");

  // Money sent to the number arrives in that wallet. This payment is made in XLM.
  await page.getByRole("button", { name: "Send $1 to your number" }).click();
  await expect(page.locator('main [data-slot="pictures"]')).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Change to XLM" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await holdToSend(page);
  // It is their own number, so the receipt says what came in.
  const receipt = page.getByRole("dialog", { name: "$1 arrived", exact: true });
  await expect(receipt).toBeVisible({ timeout: 120_000 });
  await receipt.getByRole("button", { name: "Done" }).click();
  await page.getByRole("link", { name: "My number" }).click();
  await expect(page.getByText(/^\+[\d.]+\sXLM$/)).toBeVisible({ timeout: 60_000 });

  // The link lasts longer once the wallet has said yes again.
  await page.getByRole("button", { name: "Keep it longer" }).click();
  await expect(page.getByText(/^Done\. Your number stays linked until/)).toBeVisible({
    timeout: 90_000,
  });

  // The same wallet takes the number off the network.
  await keyboardOff(page);
  await expectOff(page);
  await expect.poll(async () => (await found()).status, { timeout: 30_000 }).toBe("none");

  // Asked four times: a link refused, a link approved, a longer one, a number turned off. Never
  // for another network.
  expect(wallet.asked).toEqual(["testnet", "testnet", "testnet", "testnet"]);
  // Its address was used, and never shown.
  expect(await page.locator("body").innerText()).not.toContain(wallet.address.slice(0, 8));
});
