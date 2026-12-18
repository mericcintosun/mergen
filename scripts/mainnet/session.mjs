// What every step works with: the network, the keys, what is done so far, and the person at the
// terminal.

import { createInterface } from "node:readline/promises";
import { builtPackage } from "../lib/contracts.mjs";
import { ledgerOf } from "../lib/ledger.mjs";
import { openVault, readState, vaultFile, writeState } from "./vault.mjs";

/** Stops everything, with a reason that the person at the terminal can act on. */
export function stop(message) {
  throw new Error(message);
}

export const say = (...lines) => console.log(lines.join("\n"));
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
export const isoDate = (seconds) => new Date(seconds * 1000).toISOString();

/** How long a question waits for what was typed before it, in milliseconds. */
const TYPED_BEFORE_MS = 150;

/**
 * Asks at the terminal and returns the line that is typed after the question is on the screen.
 * What was typed before it is thrown away: a "yes" for one step, typed twice or while that step
 * was still working, must never answer the next step, which may be the one that spends.
 */
export async function question(text, input = process.stdin, output = process.stdout) {
  const forget = () => {};
  input.on("data", forget);
  // The question before this one left the input paused, and a listener alone does not wake it.
  input.resume();
  await pause(TYPED_BEFORE_MS);
  input.off("data", forget);
  const rl = createInterface({ input, output });
  try {
    return (await rl.question(text)).trim();
  } finally {
    rl.close();
  }
}

/** `assumeYes` answers every question with yes. run.mjs allows it in a rehearsal only. */
export async function openSession(profile, { assumeYes = false } = {}) {
  const session = {
    profile,
    ledger: ledgerOf(profile),
    core: await builtPackage("core"),
    vault: await openVault(profile),
    state: (await readState(profile)) ?? {},
    /** Where to look at a transaction. */
    tx: (hash) => `${profile.explorer}/tx/${hash}`,
    save,
    record,
    agree,
  };
  // The two files are made together. Without the second one this would deploy everything again.
  if (session.vault && !session.state.accounts) {
    stop(
      `the keys are in ${vaultFile(profile)}, but ${profile.stateFile} is gone. ` +
        "Bring it back from git or a backup before you go on.",
    );
  }

  /** Remembers public facts: addresses, transactions, dates. */
  async function save(more) {
    session.state = { ...session.state, ...more };
    await writeState(profile, session.state);
  }

  /** Remembers a transaction and shows where to look at it. */
  async function record(what, hash) {
    const transactions = session.state.transactions ?? [];
    const at = new Date().toISOString();
    await save({ transactions: [...transactions, { what, hash, at }] });
    say(`  ${session.tx(hash)}`);
  }

  async function ask(text) {
    if (assumeYes) {
      say(`${text}yes (rehearsal)`);
      return "yes";
    }
    return question(text);
  }

  /** Says what is about to happen and what it costs, and stops unless the person types yes. */
  async function agree(title, lines, cost) {
    say(`\n${title}`, ...lines.map((line) => `  ${line}`), `  Cost: ${cost}`);
    const answer = await ask("Type yes to do this, anything else to stop: ");
    if (answer.toLowerCase() !== "yes") {
      stop("nothing was done. Run the command again when you are ready.");
    }
  }

  return session;
}
