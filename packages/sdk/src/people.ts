/**
 * Recognising a person again. A number can change wallets, and it can change hands. The mark
 * tells the two apart: it stays when the owner moves the number to another wallet, and it is
 * another one when anybody else gets the number.
 *
 * So remember `{ mark, owner }` of everybody you pay, and compare it the next time.
 */
import type { RecordView } from "@mergenpay/core";

/** What to remember about somebody who was paid. Neither part is secret. */
export type KnownPerson = { mark: number; owner: string };

/**
 * - "first_time": nothing to compare with. Show the pictures, so that the payer can ask the
 *   recipient whether they see the same ones.
 * - "same": the same person in the same wallet.
 * - "moved": the same person, who moved the number to another wallet.
 * - "someone_else": the number belongs to another person now. Warn, and do not pay by default.
 */
export type PersonCheck = "first_time" | "same" | "moved" | "someone_else";

export function checkPerson(
  record: Pick<RecordView, "mark" | "owner">,
  known: KnownPerson | null | undefined,
): PersonCheck {
  if (!known) return "first_time";
  if (record.mark !== known.mark) return "someone_else";
  return record.owner === known.owner ? "same" : "moved";
}

/** A wallet that has had the number for less than this is worth a word to the payer. */
export const NEW_WALLET_SECONDS = 7 * 86_400;

/** Whether the number came to this wallet less than 7 days ago, as the pay contract counts it. */
export function isNewWallet(record: Pick<RecordView, "ownerSince">, now = Date.now()): boolean {
  return now - Date.parse(record.ownerSince) < NEW_WALLET_SECONDS * 1000;
}
