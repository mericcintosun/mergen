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
import { resolvePhone } from "@mergen/sdk";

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

test("without a wallet in the browser, the app says so and offers a demo wallet", async ({
  page,
}) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Use my own wallet" }).click();
  const tray = page.getByRole("dialog", { name: "No wallet found" });
  await expect(tray).toBeVisible();
  await expect(tray.getByText("You can try it with a demo wallet instead.")).toBeVisible();
  await expect(tray.getByRole("button", { name: "Use a demo wallet" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Get a demo number" })).toBeVisible();
});

test("a person links the wallet they already have, gets paid in it and unlinks with it", async ({
  page,
  baseURL,
}) => {
  const wallet = await installWallet(page);
  await page.goto("/app");

  // They change their mind in the wallet first: nothing is linked, and they can try again.
  wallet.next = "refuse";
  await page.getByRole("button", { name: "Use my own wallet" }).click();
  const tray = page.getByRole("dialog", { name: "Choose your wallet" });
  await tray.getByRole("button", { name: "Rabet" }).click();
  await expect(page.getByText("You said no in your wallet. Nothing was linked.")).toBeVisible({
    timeout: 120_000,
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();

  // The wallet approves, and the number leads to it.
  await expect(page.getByText("Anyone with Mergen can now pay this number.")).toBeVisible({
    timeout: 120_000,
  });
  const chip = page.locator('[data-slot="wallet-chip"]');
  await expect(chip).toHaveText("Rabet");
  const spoken = await page.locator('[data-slot="number-card"] .sr-only').first().textContent();
  const number = `+${(spoken ?? "").replace(/\D/g, "")}`;
  expect(number).toMatch(/^\+447700900\d{3}$/);
  const found = () => resolvePhone(number, { attesterUrl: `${baseURL}/svc/attester` });
  expect(await found()).toMatchObject({ status: "found", destination: wallet.address });

  // Starting over would leave the number linked with no way to unlink it here: the app asks.
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Start over" }).click();
  const question = page.getByRole("dialog", { name: "Your number is still linked" });
  await expect(question.getByRole("button", { name: "Unlink it first" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(chip).toHaveText("Rabet");

  // Money sent to the number arrives in that wallet. This payment is in XLM.
  await page.getByRole("button", { name: "Pay it from our test wallet" }).click();
  await expect(page.getByText("Linked to a wallet").first()).toBeVisible();
  await page.getByRole("button", { name: "Paying in dollars. Change to XLM" }).click();
  await expect(page.getByRole("spinbutton")).toHaveAttribute("aria-valuetext", /^1\sXLM$/);
  await page.getByRole("button", { name: "Review" }).click();
  const send = page.getByRole("dialog").getByRole("button", { name: /Hold to send/ });
  await expect(send).toBeEnabled();
  await send.focus();
  await page.keyboard.down("Enter");
  await page.waitForTimeout(1_300);
  await page.keyboard.up("Enter");
  const receipt = page.getByRole("dialog", { name: "Sent" });
  await expect(receipt).toBeVisible({ timeout: 120_000 });
  await receipt.getByRole("button", { name: "Done" }).click();
  await page.getByRole("link", { name: "My number" }).click();
  await expect(page.getByText(/^\+1\sXLM$/)).toBeVisible({ timeout: 60_000 });

  // The same wallet takes the number off the network.
  await page.getByRole("button", { name: "Slide to unlink" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "Unlink", exact: true }).click();
  await expect(page.getByText("Unlinked. This number no longer leads to your wallet.")).toBeVisible(
    { timeout: 90_000 },
  );
  await expect.poll(async () => (await found()).status, { timeout: 30_000 }).toBe("none");

  // Asked three times: a link refused, a link approved, an unlink. Never for another network.
  expect(wallet.asked).toEqual(["testnet", "testnet", "testnet"]);
  // Its address was used, and never shown.
  expect(await page.locator("body").innerText()).not.toContain(wallet.address.slice(0, 8));
});
