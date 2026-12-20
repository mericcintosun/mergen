/**
 * What Mergen has done on Stellar's main network, for the landing page.
 *
 * The launch tool (scripts/mainnet) writes public facts to contracts/deployments/mainnet.json
 * while a maintainer runs it: when the contracts went up, the made-up number it linked, the
 * payment an ordinary wallet sent that number, and the proof with a second made-up number. The
 * file is read when the site is built, so the facts are in the HTML of the page and nothing is
 * fetched. Without the file, or without its first facts, there is nothing to show.
 *
 * Every fact is checked before it is shown: a transaction is 64 hex digits, a date can be read,
 * a number is in the range kept for fiction. A fact that fails the check is left out.
 */
import { PICTURES, isMark } from "@mergenpay/core";

/**
 * The file, if it is there. A glob, because an import of a missing file stops the build, and a
 * glob that finds nothing is only empty.
 */
const files = import.meta.glob<unknown>("../../../../contracts/deployments/mainnet.json", {
  eager: true,
  import: "default",
});

/** Where Stellar's public explorer shows a transaction of the main network. */
export const txUrl = (hash: string): string => `https://stellar.expert/explorer/public/tx/${hash}`;

/**
 * What happened, in the order the launch does it. The two refusals are payments that were
 * signed before a move or an unlink and sent after it: Stellar refused both.
 */
export type StepKind =
  "linked" | "paid" | "moved" | "refusedAfterMove" | "turnedOff" | "refusedAfterTurnOff";

export interface Step {
  kind: StepKind;
  /** The transaction, 64 lowercase hex digits. */
  tx: string;
  /** When it happened, ISO 8601. */
  at: string;
}

export interface Mainnet {
  /** The made-up number that stays linked, E.164. */
  number: string;
  /** Since when it is linked, ISO 8601. */
  linkedAt: string;
  /**
   * A mark that shows the three pictures Stellar drew for the number's owner, or null when the
   * file does not name three of them. Only for showing them: the file keeps the pictures, not the
   * owner's mark, and code compares whole marks.
   */
  mark: number | null;
  /** What happened, oldest first. The link is always there, and always first. */
  steps: readonly Step[];
}

/** Only numbers made up for fiction are ever linked on the main network. */
const FICTION = /^\+447700900\d{3}$/;
const HASH = /^[0-9a-f]{64}$/i;

type Facts = Record<string, unknown>;

const isFacts = (value: unknown): value is Facts =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const hashOf = (value: unknown): string | null =>
  typeof value === "string" && HASH.test(value) ? value.toLowerCase() : null;

const dateOf = (value: unknown): string | null =>
  typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;

/**
 * "cake, cherry, cherry", as the launch tool writes them (their English names), back to a mark
 * that shows the same three. Null unless all three are in the frozen list.
 */
export function markOfPictures(words: unknown): number | null {
  if (typeof words !== "string") return null;
  const names = words.split(",").map((word) => word.trim().toLowerCase());
  if (names.length !== 3) return null;
  const places = names.map((name) => PICTURES.findIndex((p) => p.en === name || p.id === name));
  if (places.some((place) => place < 0)) return null;
  const [first, second, third] = places as [number, number, number];
  const mark = first | (second << 7) | (third << 14);
  return isMark(mark) ? mark : null;
}

/** The facts in a mainnet.json, as far as they go, or null when there is nothing to show. */
export function readMainnet(file: unknown): Mainnet | null {
  if (!isFacts(file) || !dateOf(file.deployedAt) || !isFacts(file.sample)) return null;
  const { sample } = file;
  const number = typeof sample.number === "string" ? sample.number : "";
  const linkTx = hashOf(sample.tx);
  const linkedAt = dateOf(sample.linkedAt);
  if (!FICTION.test(number) || !linkTx || !linkedAt) return null;

  // When each transaction was sent, as the launch tool noted it.
  const sentAt = new Map<string, string>();
  for (const entry of Array.isArray(file.transactions) ? file.transactions : []) {
    if (!isFacts(entry)) continue;
    const hash = hashOf(entry.hash);
    const at = dateOf(entry.at);
    if (hash && at) sentAt.set(hash, at);
  }

  const steps: Step[] = [{ kind: "linked", tx: linkTx, at: sentAt.get(linkTx) ?? linkedAt }];
  /** Adds a step when its transaction and its time are there. True when it did. */
  const add = (kind: StepKind, tx: unknown, at: unknown): boolean => {
    const hash = hashOf(tx);
    const when = hash ? (sentAt.get(hash) ?? dateOf(at)) : null;
    if (!hash || !when) return false;
    steps.push({ kind, tx: hash, at: when });
    return true;
  };

  if (isFacts(file.walletPayment)) add("paid", file.walletPayment.hash, file.walletPayment.at);
  if (isFacts(file.proof)) {
    const { proof } = file;
    // A refusal is only told after what it refers to.
    if (add("moved", proof.move, proof.at)) {
      add("refusedAfterMove", proof.refusedAfterMove, proof.at);
    }
    if (add("turnedOff", proof.unlink, proof.at)) {
      add("refusedAfterTurnOff", proof.refusedAfterUnlink, proof.at);
    }
  }

  return { number, linkedAt, mark: markOfPictures(sample.pictures), steps };
}

/** What this build knows about the main network: null when the launch has left no facts yet. */
export const mainnet: Mainnet | null = readMainnet(Object.values(files)[0]);
