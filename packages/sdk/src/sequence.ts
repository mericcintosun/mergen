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
const keyOf = (networkPassphrase: string, address: string) => `${address} ${networkPassphrase}`;

const ATTEMPTS = 4;
const PAUSE_MS = 800;

/** When somebody else pays the fee, the number is that of the transaction inside. */
const inner = (tx: Transaction | FeeBumpTransaction): Transaction =>
  "innerTransaction" in tx ? tx.innerTransaction : tx;

/** A ledger took this transaction, whether its call succeeded or not: its number is used up. */
export function markUsed(taken: Transaction | FeeBumpTransaction): void {
  const tx = inner(taken);
  const key = keyOf(tx.networkPassphrase, tx.source);
  const sequence = BigInt(tx.sequence);
  if (sequence > (used.get(key) ?? -1n)) used.set(key, sequence);
}

/** Whether this transaction comes right after the last one that a ledger took. */
export function comesNext(next: Transaction | FeeBumpTransaction): boolean {
  const tx = inner(next);
  const last = used.get(keyOf(tx.networkPassphrase, tx.source));
  return last !== undefined && BigInt(tx.sequence) === last + 1n;
}

/**
 * An account, ready for its next transaction. `read` asks a server for it, and asks again
 * while the answer is older than what this program knows. The last answer is taken as it is,
 * because a test network can also start anew.
 */
export async function freshAccount<T extends { sequenceNumber(): string }>(
  read: () => Promise<T>,
  networkPassphrase: string,
  address: string,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const account = await read();
    const last = used.get(keyOf(networkPassphrase, address)) ?? -1n;
    if (attempt === ATTEMPTS || BigInt(account.sequenceNumber()) >= last) return account;
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }
}
