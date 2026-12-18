import { expect, test, type Page } from "@playwright/test";
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { addPasskeyDevice, visit } from "./device.mjs";
import type { App } from "./page";

/** Calls one function of the test page. */
function ask<K extends keyof App>(
  page: Page,
  name: K,
  ...args: Parameters<App[K]>
): Promise<Awaited<ReturnType<App[K]>>> {
  return page.evaluate(
    ([fn, given]) => (window.app[fn as keyof App] as (...a: unknown[]) => unknown)(...given),
    [name, args] as [string, unknown[]],
  ) as Promise<Awaited<ReturnType<App[K]>>>;
}

/** The value of a call that has to work. */
function valueOf<T>(answer: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!answer.ok) throw new Error(`the page answered: ${answer.reason}`);
  return answer.value;
}

/** The page is closed as far as memory goes; the device and its passkeys stay. */
async function leaveAndComeBack(page: Page): Promise<void> {
  await page.goto("about:blank");
  await visit(page, "/");
  expect(await ask(page, "isOpen")).toBe(false);
}

function payment(from: string) {
  const account = new Account(from, "1");
  return new TransactionBuilder(account, { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: "1",
      }),
    )
    .setTimeout(60)
    .build();
}

test("a wallet survives closing the page, with nothing secret left behind", async ({ page }) => {
  const device = await addPasskeyDevice(page);
  await visit(page, "/");
  expect(await ask(page, "support")).toBe("yes");

  const made = valueOf(await ask(page, "create"));
  expect(made.address).toMatch(/^G[A-Z2-7]{55}$/);
  expect(await device.count()).toBe(1);
  await ask(page, "remember", "+447700900215");

  // What is left in the browser: one sealed text, and neither the number nor a key.
  const kept = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(kept).toContain("mgs1.");
  expect(kept).not.toContain("7700900215");
  expect(kept).not.toMatch(/S[A-Z2-7]{55}/);

  await leaveAndComeBack(page);
  const back = valueOf(await ask(page, "reopen"));
  expect(back).toEqual(made);
  expect(valueOf(await ask(page, "recall"))).toBe("+447700900215");

  const tx = payment(back.address);
  const signed = TransactionBuilder.fromXdr(
    valueOf(await ask(page, "signTransaction", tx.toXdr())),
    Networks.TESTNET,
  );
  expect(signed.hash()).toEqual(tx.hash());
  expect(
    Keypair.fromPublicKey(made.address).verify(
      tx.hash(),
      signed.signatures[0]!.signature.toBytes(),
    ),
  ).toBe(true);
});

test("a remembered passkey opens its own wallet among several", async ({ page }) => {
  await addPasskeyDevice(page);
  await visit(page, "/");
  const first = valueOf(await ask(page, "create"));
  const second = valueOf(await ask(page, "create"));
  expect(second.address).not.toBe(first.address);
  await leaveAndComeBack(page);
  expect(valueOf(await ask(page, "reopen", first.credentialId)).address).toBe(first.address);
});

test("a provider that gives no secret makes no wallet", async ({ page }) => {
  await addPasskeyDevice(page, { givesSecret: false });
  await visit(page, "/");
  expect(await ask(page, "create")).toEqual({ ok: false, reason: "no_prf", credentialId: null });
  expect(await ask(page, "isOpen")).toBe(false);
});

test("a deleted passkey is said to be gone", async ({ page }) => {
  const device = await addPasskeyDevice(page);
  await visit(page, "/");
  const { credentialId } = valueOf(await ask(page, "create"));
  await leaveAndComeBack(page);
  await device.deletePasskeys();
  expect(await ask(page, "reopen", credentialId)).toMatchObject({ ok: false, reason: "not_found" });
  expect(await ask(page, "reopen")).toMatchObject({ ok: false, reason: "not_found" });
});
