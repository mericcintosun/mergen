// What was asked for already, so that running the payout again never pays twice.
//
// Every line of people.csv has a reference. Before Fystack is asked for the money, the
// reference goes into payouts.json with the key of the request, and the withdrawal's id follows
// with Fystack's answer. An approval by hand can take hours: the next run finds the withdrawal
// here and follows it, instead of asking for a second one.

import { createHash } from "node:crypto";
import { readFile, realpath, rename, writeFile } from "node:fs/promises";
import { FINAL_STATUSES } from "./fystack.mjs";

export const JOURNAL_FILE = "payouts.json";

/** Fystack gives the same withdrawal for the same key for 24 hours. An hour less, to be sure. */
const KEY_LASTS_MS = 23 * 3_600_000;

/**
 * The journal in `folder` (a file URL ending in /). Without a file, nothing was asked yet. It is
 * read again for every step, so that a second run at the same time sees this one's lines.
 */
export async function openJournal(folder) {
  const url = new URL(JOURNAL_FILE, folder);
  async function read() {
    try {
      return new Map(Object.entries(JSON.parse(await readFile(url, "utf8"))));
    } catch (err) {
      if (err.code === "ENOENT") return new Map();
      // A journal that cannot be read is not an empty one: paying now could pay twice.
      throw new Error(`${JOURNAL_FILE} cannot be read: ${err.message}`, { cause: err });
    }
  }
  const save = async (entries) => {
    const text = `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`;
    // In one step, so that a run that stops here, or a second one, never finds half a file. The
    // real path, because run.mjs gives a link.
    const file = await realpath(url).catch(() => null);
    if (!file) return writeFile(url, text);
    await writeFile(`${file}.${process.pid}`, text);
    await rename(`${file}.${process.pid}`, file);
  };
  await read();
  return {
    all: async () => [...(await read())],
    get: async (reference) => (await read()).get(reference),
    async set(reference, entry) {
      await save((await read()).set(reference, entry));
    },
    async remove(reference) {
      const entries = await read();
      entries.delete(reference);
      await save(entries);
    },
  };
}

/**
 * The key that Fystack knows a request by. It is made from the line's reference, not drawn at
 * random: whoever asks for the same line again, a second run at the same time or one after
 * payouts.json was lost, asks with the same key and gets the same withdrawal, for 24 hours. After
 * a final answer, a payment that failed or a request that was refused, Fystack wants a new key, so
 * the number of those goes in as well.
 */
export function keyFor(walletId, reference, tries = 0) {
  const text = JSON.stringify([walletId, reference, tries]);
  const hex = createHash("sha256").update(text).digest("hex");
  // In the form of a UUID, which is what Fystack asks for.
  const parts = [hex.slice(0, 8), hex.slice(8, 12), `4${hex.slice(13, 16)}`];
  return [...parts, `a${hex.slice(17, 20)}`, hex.slice(20, 32)].join("-");
}

/** What to do with a line of the list, from what an earlier run wrote about it. */
export function nextStep(entry, now = Date.now()) {
  // Never asked, or refused: nothing was made.
  if (!entry || (!entry.asked && !entry.withdrawal)) return "ask";
  if (!entry.withdrawal) {
    // Asked, and no answer came: nobody knows whether it was made. While Fystack knows the key,
    // asking again is safe. After that, somebody has to look.
    return entry.key && now - Date.parse(entry.asked) < KEY_LASTS_MS ? "ask again" : "look";
  }
  if (!FINAL_STATUSES.has(entry.status)) return "follow";
  // FAILED moved no money, so it is asked for anew. A no to a withdrawal stays a no.
  return entry.status === "FAILED" ? "ask" : "done";
}
