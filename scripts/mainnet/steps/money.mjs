// Step 2: the money for everything that is still to do. The maintainer sends it to one address;
// what is not used, and what the accounts keep as their minimum, comes back with
// `pnpm mainnet close`.

import { fund } from "../../lib/settings.mjs";
import { pause, say, stop } from "../session.mjs";
import { CREATE_CAP, contractCode, uploadsToDo } from "./contracts.mjs";

/**
 * What each account of this deployment starts with, in XLM. Stellar asks every account to keep
 * 1 XLM, and 0.5 more for its line for dollars. The rest is for fees.
 */
export const START = { attester: "1.1", owner: "2.5", secondWallet: "2" };
/** What the bank keeps for itself: its own minimum, and room for the fees of plain payments. */
const BANK = 1.5;
/** What the bank spends in the proof: two payments of 1 XLM, and the fees of four. */
const PROOF = 2.1;
const ONE_HOUR = 60 * 60_000;

/** An amount of XLM to its last decimal, the seventh, without zeros at the end. */
const exact = (xlm) => xlm.toFixed(7).replace(/\.?0+$/, "");
/** What is still missing, counted in the seventh decimal so that nothing is lost in rounding. */
const missing = (needed, have) => (Math.round(needed * 1e7) - Math.round(have * 1e7)) / 1e7;

/** What the steps that are still to do need in the bank, in whole XLM. */
async function moneyNeeded(session) {
  const { ledger, state, vault } = session;
  let total = BANK + PROOF;
  if (!state.deployedAt) {
    const uploads = await uploadsToDo(session, await contractCode());
    total += uploads.reduce((sum, { cost }) => sum + cost, 2 * CREATE_CAP);
  }
  for (const [name, start] of Object.entries(START)) {
    const exists = (await ledger.balance(vault[name].publicKey())) !== null;
    if (!exists) total += Number(start);
  }
  return Math.ceil(total);
}

/** Returns once the bank has enough. It asks for money only when something is missing. */
export async function waitForMoney(session) {
  const { profile, ledger, vault } = session;
  const bank = vault.bank.publicKey();
  const needed = await moneyNeeded(session);
  const have = (await ledger.balance(bank)) ?? 0;
  if (have >= needed) return;
  if (profile.friendbotUrl) {
    say("\nStep 2 of 7: money. Asking the test network's faucet…");
    return fund(bank);
  }
  // The first time a round sum; after that exactly what is missing.
  const toSend = have > 0 ? exact(missing(needed, have)) : String(needed);
  say(
    "\nStep 2 of 7: money",
    `  Send ${toSend} XLM to this address, from your own wallet:`,
    "",
    `      ${bank}`,
    "",
    "  On the main network, in XLM, without a memo. What is not used comes back at the end",
    "  (`pnpm mainnet close G…`). Leave this open: it goes on as soon as the money is there.",
    "  (You can also stop it with Ctrl C and run `pnpm mainnet` again later.)",
  );
  if (have > 0)
    say(`  ${exact(have)} XLM is there already; a little over what is missing does no harm.`);
  const start = Date.now();
  let seen = have;
  for (;;) {
    await pause(5_000);
    // An answer that did not come says nothing about the money.
    const now = (await ledger.balance(bank).catch(() => null)) ?? seen;
    if (now >= needed) return say(`  ${now.toFixed(2)} XLM arrived.`);
    if (now !== seen) {
      // Less than was asked for: an exchange takes its fee for sending out of the amount.
      say(
        `  ${exact(now)} XLM is there now. ${exact(missing(needed, now))} XLM is still missing:`,
        "  send that much more, or a little over, to the same address.",
      );
      seen = now;
    }
    if (Date.now() - start > ONE_HOUR) {
      stop(
        seen > 0
          ? `${exact(seen)} XLM is there, and ${exact(missing(needed, seen))} XLM is still missing ` +
              "after an hour. Send that much more to the same address; `pnpm mainnet` shows it again."
          : "no money arrived in an hour. Run `pnpm mainnet` again later.",
      );
    }
  }
}
