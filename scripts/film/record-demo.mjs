// Films the story of the long video, for real, on Stellar's test network: Dani gets a number, a
// client pays it, Dani changes wallets, a payment for the old wallet is stopped, the client pays
// again and makes it monthly, Dani turns the number off, and somebody else gets it.
//
//   node scripts/film/record-demo.mjs      (with the app running, see README.md)
//
// Every press is a real one. The third person has no phone on the desk: they get the very same
// number through the SDK, the way another app would give it to them.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as sdk from "../../packages/sdk/dist/index.js";
import { stellar } from "../lib/stellar.mjs";
import { openPhone, rest } from "./lib/phone.mjs";
import { settings } from "./lib/settings.mjs";
import { LOCALE, wordsOf } from "./lib/words.mjs";

const { site, work } = settings();
const dir = join(work, "demo");
await mkdir(dir, { recursive: true });
const t = await wordsOf("en");
const AMOUNT = 50;
const wait = (ms) => new Promise((ready) => setTimeout(ready, ms));

const dani = await openPhone({ site, dir, name: "dani", locale: LOCALE.en });
const client = await openPhone({ site, dir, name: "client", locale: LOCALE.en });
const button = (phone, name) => phone.page.getByRole("button", { name, exact: true });
const tab = (phone, name) =>
  phone.page.getByRole("navigation").getByRole("link", { name, exact: true });
const tray = client.page.getByRole("dialog");
const heading = (name) => tray.getByRole("heading", { name });
/** The button under "Send $50 to …" of somebody who pays with their fingerprint. */
const send = tray.getByRole("button", { name: /^Send with/ });
/** The keys are folded away while somebody has the number that is written there. */
async function clear() {
  await client.tap(button(client, t("pay.changeNumber")));
  await client.tap(button(client, t("pay.keypad.clearShort")));
}

/* ------------------------------------------------------- before the camera runs */

// The client has a wallet of their own already, with test dollars in it.
await client.page.goto("/app");
await client.tap(button(client, t("setup.start")));
await client.hears(t("number.ready"));
await wait(14_000);
await client.tap(tab(client, t("shell.tabs.pay")));
await clear();
const amount = client.page.getByRole("spinbutton");
await amount.focus();
for (let i = 0; i < 4; i++) await client.page.keyboard.press("PageUp");
for (let i = 0; i < 9; i++) await client.page.keyboard.press("ArrowUp");
await amount.blur();

await dani.page.goto("/app");
await button(dani, t("setup.start")).waitFor();
await wait(6_000);

/* ---------------------------------------------------------------- the film */

await Promise.all([dani.film(), client.film()]);
const zero = Date.now() / 1000;
await rest(1_200);

// Dani gets a number.
dani.mark("start");
const done = (step) => dani.page.locator(`[data-step="${step}"][data-state="done"]`);
const steps = [
  done("wallet")
    .waitFor({ timeout: 120_000 })
    .then(() => dani.mark("hasWallet")),
  done("number")
    .waitFor({ timeout: 120_000 })
    .then(() => dani.mark("hasNumber")),
];
await dani.tap(button(dani, t("setup.start")));
await Promise.all(steps);
await dani.hears(t("number.ready"));
dani.mark("linked");
await rest(3_200);
dani.mark("seen");
/** What Dani's card says: the number without its country, and the three pictures in words. */
async function card() {
  const spoken = dani.page.locator('[data-slot="number-card"] .sr-only').first();
  const pictures = dani.page.locator('main [data-slot="pictures"]').first();
  return {
    number: (await spoken.textContent()).replace(/\D/g, "").slice(2),
    pictures: await pictures.getAttribute("aria-label"),
  };
}
const person = await card();
const { number } = person;
await dani.tap(button(dani, t("guide.hide")));
await rest(1_200);
dani.mark("ready");

/** The client types the number and stops at the last look before sending. */
async function review(round) {
  client.mark(`type${round}`);
  await client.type(number);
  await client.page.locator('main [data-slot="pictures"]').waitFor({ timeout: 30_000 });
  client.mark(`found${round}`);
  await rest(1_800);
  client.mark(`review${round}`);
  await client.tap(button(client, t("pay.review")));
}

async function pay(round) {
  await review(round);
  await send.waitFor();
  await rest(2_000);
  client.mark(`send${round}`);
  await client.tap(send);
  await heading(t("tray.receipt.title")).waitFor({ timeout: 90_000 });
  client.mark(`sent${round}`);
  const rows = dani.page.locator("main li").filter({ hasText: `+$${AMOUNT}` });
  await rows.nth(round - 1).waitFor({ timeout: 60_000 });
  dani.mark(`arrived${round}`);
  await rest(2_600);
}

// A client pays the number.
await pay(1);
await client.tap(tray.getByRole("button", { name: t("tray.receipt.done") }));
await rest(700);

// Dani changes wallets, once the word about the first payment has gone. With the guide on the
// screen, our test wallet approves a payment for the old wallet first, and keeps it.
await dani.page.locator("[data-sonner-toast]").first().waitFor({ state: "detached" });
await dani.tap(button(dani, t("shell.menu.label")));
await dani.tap(dani.page.getByRole("menuitem", { name: t("shell.menu.guide") }));
await rest(900);
dani.mark("change");
await dani.tap(button(dani, t("number.move")).last());
const second = dani.page.getByRole("dialog").getByRole("button", { name: t("move.to.test") });
await second.waitFor();
await rest(1_500);
dani.mark("choose");
await dani.tap(second);
await dani.hears(t("move.done"));
dani.mark("moved");
// The film says that both stay. So they have to.
const moved = await card();
if (moved.number !== number || moved.pictures !== person.pictures) {
  throw new Error("The number or the pictures changed with the wallet.");
}
await rest(2_600);

// It sends that payment now, and then a new one.
const guide = dani.page.locator('section[aria-labelledby="guide-title"]');
const payment = (which, status) =>
  guide.locator(`[data-payment="${which}"][data-status="${status}"]`).filter({ visible: true });
await payment("old", "waiting").waitFor();
await rest(600);
const { y: guideAt } = await guide.boundingBox();
dani.mark("both");
await dani.tap(guide.getByRole("button", { name: t("guide.actions.again"), exact: true }));
await payment("old", "stopped").waitFor({ timeout: 90_000 });
dani.mark("oldStopped");
await payment("fresh", "arrived").waitFor({ timeout: 90_000 });
dani.mark("newArrived");
await rest(3_000);
await dani.tap(button(dani, t("guide.hide")));
await dani.page.evaluate(() => window.scrollTo({ top: 0 }));

// The client pays again, and makes it monthly.
await clear();
await rest(400);
await pay(2);
client.mark("repeat");
await client.tap(tray.getByRole("button", { name: t("tray.receipt.repeat") }));
await tray.getByText(/^It repeats every 30 days/).waitFor({ timeout: 90_000 });
client.mark("repeats");
await rest(2_200);
await client.tap(tray.getByRole("button", { name: t("tray.receipt.done") }));
await rest(600);
client.mark("activity");
await client.tap(tab(client, t("shell.tabs.activity")));
await client.page.getByRole("region", { name: t("orders.title") }).waitFor();
await rest(2_600);
client.mark("listed");

// Dani turns the number off.
dani.mark("off");
await dani.tap(button(dani, t("number.off")));
const slide = dani.page.getByRole("dialog").getByRole("button", { name: t("off.slide") });
await slide.waitFor();
await rest(1_300);
dani.mark("slide");
await dani.drag(slide, 290);
await dani.page.getByText(t("off.doneTitle")).last().waitFor({ timeout: 90_000 });
dani.mark("isOff");
await rest(2_600);

// Somebody else gets the very same number.
const { Keypair } = stellar;
const file = new URL("../../contracts/deployments/sandbox.json", import.meta.url);
const place = JSON.parse(await readFile(file, "utf8"));
// Each machine that runs `pnpm dev` has an attester of its own.
const { attester } = await fetch(`${site}/svc/attester/health`).then((answer) => answer.json());
const other = Keypair.random();
await fetch(`https://friendbot.stellar.org?addr=${other.publicKey()}`);
const taken = await sdk.claimDemoNumber({
  attesterUrl: `${site}/svc/attester`,
  pepperUrl: `${site}/svc/pepper`,
  directory: { rpcUrl: place.rpcUrl, contractId: place.directory, attester },
  pay: { payContractId: place.pay, assets: place.assets },
  owner: other,
  number: `+44${number}`,
});
if (!taken.ok) throw new Error(`The number could not be given to somebody else: ${taken.error}`);

await client.tap(tab(client, t("shell.tabs.pay")));
await clear();
await rest(400);
await review(3);
await heading(t("tray.confirm.changedTitle")).waitFor({ timeout: 30_000 });
client.mark("stopped");
const others = await tray.locator('[data-slot="pictures"]').first().getAttribute("aria-label");
if (others === person.pictures) throw new Error("Somebody else has the same pictures.");
await rest(3_400);
client.mark("end");

const takes = { dani: await dani.close(zero), client: await client.close(zero) };
const facts = {
  ...person,
  number: `+44${number}`,
  others,
  amount: AMOUNT,
  lastLink: taken.hash,
  guideAt,
};
await writeFile(join(dir, "facts.json"), JSON.stringify(facts, null, 2));
for (const [name, take] of Object.entries(takes)) {
  const length = take.frames.at(-1).t - take.frames[0].t;
  console.log(`${name}: ${take.frames.length} pictures in ${length.toFixed(1)} s`, take.marks);
}
for (const phone of [dani, client]) {
  if (phone.problems.length) console.log(phone.name, phone.problems);
}
