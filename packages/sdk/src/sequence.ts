import type { FeeBumpTransaction, Transaction } from "@stellar/stellar-sdk";

/**
 * Two transactions of one account, one right after the other.
 *
 * Several servers stand behind one address of Stellar's, and they can be a ledger apart. So
 * the next one to answer may not have seen the last transaction yet. It still gives out the
 * number that this transaction used up, and it refuses the number that comes after it. That is
 * why this program remembers the last number that a ledger took from each account.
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

/** Whether this transaction comes right after the last one that a ledger took. */
export function comesNext(next: Transaction | FeeBumpTransaction): boolean {
  const tx = inner(next);
  const last = used.get(keyOf(tx.networkPassphrase, tx.source));
  return last !== undefined && BigInt(tx.sequence) === last + 1n;
}

/**
 * Asks again while the server that answers is behind. The last answer is taken as it is, because
 * a test network can also start anew.
 */
async function upToDate<T>(ask: () => Promise<T>, isBehind: (answer: T) => boolean): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const answer = await ask();
    if (attempt === ATTEMPTS || !isBehind(answer)) return answer;
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }
}

/**
 * An account, ready for its next transaction. `read` asks a server for it, and asks again
 * while the answer is older than what this program knows.
 */
export function freshAccount<T extends { sequenceNumber(): string }>(
  read: () => Promise<T>,
  networkPassphrase: string,
  address: string,
): Promise<T> {
  const last = () => used.get(keyOf(networkPassphrase, address)) ?? -1n;
  return upToDate(read, (account) => BigInt(account.sequenceNumber()) < last());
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
