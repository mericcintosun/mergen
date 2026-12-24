import type { FeeBumpTransaction, Transaction } from "@stellar/stellar-sdk";

/**
 * Two transactions of one account, one right after the other.
 *
 * Several servers stand behind one address of Stellar's, and they can be a ledger apart. So
 * the next one to answer may not have seen the last transaction yet. It still gives out the
 * number that this transaction used up, and it refuses the number that comes after it. That is
 * why this program remembers the last number that a ledger took from each account. An account
 * that a faucet has just made stands here with 0: it is there, and has sent nothing.
 */
const used = new Map<string, bigint>();
/** The newest ledger of each network that took a transaction of this program. */
const newest = new Map<string, number>();
const keyOf = (networkPassphrase: string, address: string) => `${address} ${networkPassphrase}`;

/** A ledger takes five to six seconds: by the last attempt, a server that was one behind has it. */
const ATTEMPTS = 8;
const PAUSE_MS = 800;

/** When somebody else pays the fee, the number is that of the transaction inside. */
export const inner = (tx: Transaction | FeeBumpTransaction): Transaction =>
  "innerTransaction" in tx ? tx.innerTransaction : tx;

/**
 * A ledger took this transaction, whether its call succeeded or not: its number is used up.
 * `ledger` says which one, where the server told.
 */
export function markUsed(taken: Transaction | FeeBumpTransaction, ledger = 0): void {
  const tx = inner(taken);
  const key = keyOf(tx.networkPassphrase, tx.source);
  const sequence = BigInt(tx.sequence);
  if (sequence > (used.get(key) ?? -1n)) used.set(key, sequence);
  if (ledger > (newest.get(tx.networkPassphrase) ?? 0)) newest.set(tx.networkPassphrase, ledger);
}

/** A faucet has made this account. A server that is a ledger behind does not know it yet. */
export function markMade(networkPassphrase: string, address: string): void {
  const key = keyOf(networkPassphrase, address);
  if (!used.has(key)) used.set(key, 0n);
}

/** Whether the account is there for sure: it was made for this program, or has sent something. */
export const isThere = (networkPassphrase: string, address: string): boolean =>
  used.has(keyOf(networkPassphrase, address));

/** Whether this transaction comes right after the last one that a ledger took. */
export function comesNext(next: Transaction | FeeBumpTransaction): boolean {
  const tx = inner(next);
  const last = used.get(keyOf(tx.networkPassphrase, tx.source));
  return last !== undefined && BigInt(tx.sequence) === last + 1n;
}

/** Horizon's answer about an account that it does not know. */
const isMissing = (err: unknown): boolean =>
  (err as { response?: { status?: number } } | null)?.response?.status === 404;

/**
 * Asks again while the server that answers is behind. The last answer is taken as it is, because
 * a test network can also start anew. `mayBeMissing` says that "there is none" is such an answer.
 */
async function upToDate<T>(
  ask: () => Promise<T>,
  isBehind: (answer: T) => boolean,
  mayBeMissing = () => false,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      const answer = await ask();
      if (attempt === ATTEMPTS || !isBehind(answer)) return answer;
    } catch (err) {
      if (attempt === ATTEMPTS || !mayBeMissing() || !isMissing(err)) throw err;
    }
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }
}

/**
 * An account, ready for its next transaction. `read` asks a server for it, and asks again
 * while the answer is older than what this program knows: the number is one that is used up, or
 * Horizon has not heard of an account that is there.
 */
export function freshAccount<T extends { sequenceNumber(): string }>(
  read: () => Promise<T>,
  networkPassphrase: string,
  address: string,
): Promise<T> {
  // Looked up at each answer: another transaction can use up a number while this one waits.
  const last = () => used.get(keyOf(networkPassphrase, address)) ?? -1n;
  return upToDate(
    read,
    (account) => BigInt(account.sequenceNumber()) < last(),
    () => isThere(networkPassphrase, address),
  );
}

/**
 * The simulation of a transaction, on a ledger that has this program's last one in it. An older
 * ledger does not know the money that a wallet has just got, so it refuses a payment that is
 * good. Or it accepts one with a cost that is too low by now, and then the payment fails.
 */
export function freshSimulation<T extends { latestLedger: number }>(
  simulate: () => Promise<T>,
  networkPassphrase: string,
): Promise<T> {
  return upToDate(simulate, (seen) => seen.latestLedger < (newest.get(networkPassphrase) ?? 0));
}
