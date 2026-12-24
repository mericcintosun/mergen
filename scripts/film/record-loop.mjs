// Films the loop of the landing page: two phones, two payments and a change of wallet between
// them, for real, on Stellar's test network.
//
//   node scripts/film/record-loop.mjs en|tr|es   (with the app running, see README.md)

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openPhone, rest } from "./lib/phone.mjs";
import { settings } from "./lib/settings.mjs";
import { LANGUAGES, LOCALE, wordsOf } from "./lib/words.mjs";

const language = LANGUAGES.includes(process.argv[2]) ? process.argv[2] : "en";
const { site, work } = settings();
const dir = join(work, `loop-${language}`);
await mkdir(dir, { recursive: true });
const t = await wordsOf(language);
const locale = LOCALE[language];
const AMOUNT = 25;

const owner = await openPhone({ site, dir, name: "owner", locale });
const payer = await openPhone({ site, dir, name: "payer", locale });
const button = (phone, name) => phone.page.getByRole("button", { name, exact: true });

/** The keys are folded away while somebody has the number that is written there. */
async function clear() {
  const change = button(payer, t("pay.changeNumber"));
  if (await change.isVisible()) await payer.tap(change);
  await payer.tap(button(payer, t("pay.keypad.clearShort")));
}

/* ------------------------------------------------------- before the camera runs */

await owner.page.goto("/app");
await owner.tap(button(owner, t("setup.start")));
await owner.hears(t("number.ready"));
const spoken = await owner.page.locator('[data-slot="number-card"] .sr-only').first().textContent();
const number = spoken.replace(/\D/g, "").slice(2);
await owner.tap(button(owner, t("guide.hide")));

await payer.page.goto("/app/pay");
// The page opens with a sample number in the field, and a press made before the page has woken
// up is lost: clear it until it is gone, so the film starts from an empty field.
const sample = payer.page.getByText(t("pay.prefilled.sample"), { exact: true });
await sample.waitFor({ timeout: 20_000 }).catch(() => undefined);
for (let tries = 0; await sample.isVisible(); tries++) {
  if (tries === 10) throw new Error("The sample number stays in the field.");
  await clear();
  await new Promise((done) => setTimeout(done, 600));
}
const amount = payer.page.getByRole("spinbutton");
await amount.focus();
for (const key of ["PageUp", "PageUp", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp"]) {
  await payer.page.keyboard.press(key);
}
await amount.blur();
// Both test wallets have their money, and the first one its test dollars.
await new Promise((ready) => setTimeout(ready, 12_000));

/* ---------------------------------------------------------------- the film */

await Promise.all([owner.film(), payer.film()]);
const zero = Date.now() / 1000;
await rest(1_500);

async function pay(round) {
  const { page } = payer;
  payer.mark(`type${round}`);
  await payer.type(number);
  await page.locator('main [data-slot="pictures"]').waitFor({ timeout: 30_000 });
  payer.mark(`found${round}`);
  await rest(1_300);
  payer.mark(`review${round}`);
  await payer.tap(button(payer, t("pay.review")));
  const tray = page.getByRole("dialog");
  const hold = tray.getByRole("button", { name: t("tray.confirm.hold") });
  await hold.waitFor();
  await rest(1_500);
  payer.mark(`hold${round}`);
  const sending = tray.getByRole("heading", { name: t("tray.sending.title") });
  const left = sending.waitFor().then(() => payer.mark(`sending${round}`));
  await payer.tap(hold, { hold: 1_100 });
  await left;
  await tray.getByRole("heading", { name: t("tray.receipt.title") }).waitFor({ timeout: 90_000 });
  payer.mark(`sent${round}`);
  // "+$25", "+$ 25" or "+US$ 25": every language writes money its own way. The row's text goes
  // on with its time ("+$251 minute ago"), so nothing is asked of what follows.
  const money = new RegExp(`\\+\\D{0,4}${AMOUNT}`);
  const row = owner.page.locator("main li").filter({ hasText: money });
  await row.nth(round - 1).waitFor({ timeout: 60_000 });
  owner.mark(`arrived${round}`);
  await rest(2_500);
  await payer.tap(tray.getByRole("button", { name: t("tray.receipt.done") }));
  await rest(900);
  payer.mark(`closed${round}`);
}

await pay(1);
// The word that the money arrived has gone before the wallet changes.
await owner.page.locator("[data-sonner-toast]").first().waitFor({ state: "detached" });

owner.mark("change");
await owner.tap(button(owner, t("number.move")));
const second = owner.page.getByRole("dialog").getByRole("button", { name: t("move.to.test") });
await second.waitFor();
await rest(1_400);
owner.mark("choose");
await owner.tap(second);
await owner.hears(t("move.done"));
owner.mark("moved");
await rest(2_600);

await clear();
await rest(500);
await pay(2);
await rest(1_500);

const takes = { owner: await owner.close(zero), payer: await payer.close(zero) };
const facts = { language, number: `+44${number}`, amount: AMOUNT };
await writeFile(join(dir, "facts.json"), JSON.stringify(facts, null, 2));
for (const [name, take] of Object.entries(takes)) {
  const length = take.frames.at(-1).t - take.frames[0].t;
  console.log(`${name}: ${take.frames.length} pictures in ${length.toFixed(1)} s`, take.marks);
}
for (const phone of [owner, payer]) {
  if (phone.problems.length) console.log(phone.name, phone.problems);
}
