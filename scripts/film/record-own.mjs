// Films how somebody links a number of their own, for the long film: Telegram says whose it is,
// the device makes a proof of that, and a contract on Stellar checks the proof.
//
//   node scripts/film/record-own.mjs      (with `pnpm dev` running, see README.md)
//
// The app, the proof, the contract and the link are real. Telegram is not: in the sandbox a page
// of the app stands in for its window (apps/web/vite.pretend-telegram.ts), and the number is one
// that films may use. The long film says so where it shows this.

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { lookupPublicKeyFromHex } from "../../packages/core/dist/index.js";
import { resolvePhone } from "../../packages/sdk/dist/index.js";
import sandbox from "../../contracts/deployments/sandbox.json" with { type: "json" };
import { openPhone, rest } from "./lib/phone.mjs";
import { settings } from "./lib/settings.mjs";
import { LOCALE, wordsOf } from "./lib/words.mjs";

const { site, work } = settings();
const dir = join(work, "demo");
await mkdir(dir, { recursive: true });
const t = await wordsOf("en");
const wait = (ms) => new Promise((ready) => setTimeout(ready, ms));

const standIn = await fetch(new URL("/pretend-telegram", site)).then((page) => page.text());
if (!standIn.includes("pretend-telegram")) {
  throw new Error(`${site} asks the real Telegram. This take needs the sandbox: run \`pnpm dev\`.`);
}

/** One that nobody has linked: a take that was broken off keeps its number for 30 days. */
async function freeNumber() {
  const { rpcUrl, directory: contractId, attester, telegram } = sandbox;
  for (let attempt = 0; attempt < 20; attempt++) {
    const number = `+121255501${String(Math.floor(Math.random() * 100)).padStart(2, "0")}`;
    const { status } = await resolvePhone(number, {
      directory: { rpcUrl, contractId, attester, telegram: { ...telegram, insteadOf: attester } },
      attesterUrl: `${site}/svc/attester`,
      pepperUrl: `${site}/svc/pepper`,
      lookupKey: lookupPublicKeyFromHex(sandbox.lookupPublicKey, sandbox.lookupKeyVersion),
    });
    if (status === "none" || status === "expired") return number;
  }
  throw new Error("No free number was found.");
}

const number = await freeNumber();
const own = await openPhone({ site, dir, name: "own", locale: LOCALE.en });
const button = (name) => own.page.getByRole("button", { name, exact: true });

await own.page.goto("/app");
await button(t("setup.ownNumber")).waitFor();
await wait(6_000);

await own.film();
const zero = Date.now() / 1000;
await rest(1_200);

own.mark("choose");
await own.tap(button(t("setup.ownNumber")));
await button(t("setup.telegram")).waitFor({ timeout: 120_000 });
own.mark("asks");
await rest(2_000);
own.mark("press");
const opens = own.page.waitForEvent("popup");
await own.tap(button(t("setup.telegram")));
const telegram = await opens;
own.mark("away");
await telegram.getByRole("textbox", { name: "Phone number" }).fill(number);
await telegram.getByRole("button", { name: "Share this number" }).click();

await own.page.getByText(t("setup.steps.number.checking")).waitFor();
own.mark("checks");
await own.hears(t("number.confirmed"));
own.mark("linked");
await rest(4_000);
own.mark("end");

// Nobody keeps the number after the take.
await own.tap(button(t("number.off")));
const slide = own.page.getByRole("dialog").getByRole("button", { name: t("off.slide") });
await slide.waitFor();
await rest(300);
await own.drag(slide, 290);
await own.page.getByText(t("off.doneTitle")).last().waitFor({ timeout: 90_000 });

const take = await own.close(zero);
const length = take.frames.at(-1).t - take.frames[0].t;
console.log(`own: ${take.frames.length} pictures in ${length.toFixed(1)} s`, take.marks);
if (own.problems.length) console.log(own.name, own.problems);
