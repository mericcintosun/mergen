/**
 * Every way a call to one of the contracts can fail, in one table: what happened, and what a
 * developer can do about it. `reason` is safe to branch on. The sentences are for logs and
 * consoles, not for the people who use an app.
 */
const REASONS = {
  // Looking a number up, linking it and unlinking it
  bad_voucher: [
    "The permission from the number service is not for this call",
    "Ask the service for a new one. Never send a voucher that fails this check.",
  ],
  taken: [
    "The number is linked to somebody else, or kept for them",
    "Offer another number, or ask its owner to move or unlink it.",
  ],
  not_found: ["Nobody has linked this number", "Look for a typo, or ask the person to link it."],
  expired: ["The link behind this number has ended", "Its owner can link the number again."],
  conflict: [
    "The trusted services name different wallets for this number",
    "Do not pay. Trust fewer services, or wait until they agree.",
  ],
  not_authorized: [
    "This address may not change the record",
    "Only the owner, or the service that vouched for the number, can.",
  ],
  same_wallet: ["The number leads to this wallet already", "There is nothing to move."],

  // Paying
  recipient_changed: [
    "The number leads to another wallet than the payer confirmed",
    "Look the number up again and let the payer confirm the new result.",
  ],
  new_owner: [
    "The number got this wallet less than 7 days ago, and the payer has not accepted that",
    "Show the payer since when, then pay with acceptNewOwner: true if they agree.",
  ],
  person_changed: [
    "Somebody else has this number now",
    "Stop and tell the payer. The pictures of the person are different ones.",
  ],
  rate_moved: [
    "The exchange rate moved further than the payer allowed",
    "Work the amount out again from the current rate and ask the payer again.",
  ],
  no_rate: [
    "There is no fresh exchange rate for this asset on the network",
    "Pay in dollars, or try again when the price feed is back.",
  ],
  no_line: [
    "One of the two wallets cannot hold this asset yet",
    "Pay in XLM, or open a line for the asset in the wallet that has none.",
  ],
  no_account: [
    "The wallet has no account on this network",
    "An account starts with its first XLM. On the test network, fundAccount gives some.",
  ],
  not_enough: ["The payer does not have this much", "Check with checkPayerFunds before paying."],
  low_reserve: [
    "The network holds back 0.5 XLM for a new line, and the wallet does not have it",
    "Add some XLM to the wallet, then try again.",
  ],

  // Payments that happen later: standing orders and what an assistant may spend
  not_due: ["The next payment of this order is not due yet", "Try again at nextAt."],
  over_limit: [
    "This would be more than the payer allowed for the period",
    "Pay less, or wait: the limit frees up again over time.",
  ],
  not_a_listed_person: [
    "The payer did not allow payments to this number",
    "Only the payer can set up a new permission with more people.",
  ],
  stopped: ["There is no such order or permission any more", "It ran out, or the payer ended it."],
  bad_schedule: [
    "The times do not fit",
    "Between 60 seconds and 160 days apart, at least one payment, and the last one due within 160 days.",
  ],
  too_many_rules: [
    "The payer has ten standing orders and permissions already",
    "Stop one that is not needed any more.",
  ],
  shared_account: [
    "The number leads to one customer inside a shared account, which these payments cannot reach",
    "Pay it once with prepareCheckedPayment instead.",
  ],

  // Anything
  fee_too_high: [
    "The server asked for a fee far above what this call costs",
    "Nothing was signed. Use another RPC server.",
  ],
  rejected: ["The network refused the call", "`code` is the contract's own error number."],
  declined: [
    "The wallet did not sign, or an approval that the call needs was not accepted",
    "Its owner may have said no. `refusedBy` says whose approval it was, when Stellar told.",
  ],
  failed: [
    "A ledger took the transaction and the call in it failed",
    "Nothing moved except the fee. `hash` is the transaction.",
  ],
  not_included: ["No ledger took the transaction, and none can any more", "Build a new one."],
  timeout: [
    "The transaction was sent and nobody could say how it ended",
    "Look `hash` up before sending anything again: it may have worked.",
  ],
  unavailable: ["The network could not be asked", "Check the addresses, then try again."],
} as const satisfies Record<string, readonly [means: string, hint: string]>;

export type MergenErrorReason = keyof typeof REASONS;

/** What a reason means and what to do about it, for logs and developer tools. */
export function explain(reason: MergenErrorReason): { means: string; hint: string } {
  const [means, hint] = REASONS[reason];
  return { means, hint };
}

/**
 * A call to a Mergen contract did not go through. Nothing was changed, unless the reason is
 * "timeout": then the outcome is not known yet, and `hash` is the transaction to look up.
 */
export class MergenError extends Error {
  override readonly name = "MergenError";
  readonly reason: MergenErrorReason;
  /** What to do about it, in one sentence for a developer. */
  readonly hint: string;
  /** The contract's own error number, when a contract refused the call. */
  readonly code: number | null;
  /** The transaction, once it has been handed to the network. */
  readonly hash: string | null;
  /**
   * Whose approval Stellar did not accept, when that is why it refused the call: a wallet
   * (G...), or a contract (C...) that looked at what it was shown and said no. `code` is then
   * the error number of that contract, if it gave one.
   */
  readonly refusedBy: string | null;

  constructor(
    reason: MergenErrorReason,
    code: number | null = null,
    hash: string | null = null,
    options: ErrorOptions & { refusedBy?: string } = {},
  ) {
    const { means, hint } = explain(reason);
    const details = [reason, code === null ? null : `contract error #${code}`, hash]
      .filter((part) => part !== null)
      .join(", ");
    const { refusedBy = null, ...underneath } = options;
    super(`${means} (${details}). ${hint}`, underneath);
    this.reason = reason;
    this.hint = hint;
    this.code = code;
    this.hash = hash;
    this.refusedBy = refusedBy;
  }
}

/** Any thrown value as a MergenError. What is not one of ours is "unavailable". */
export function asMergenError(err: unknown): MergenError {
  return err instanceof MergenError
    ? err
    : new MergenError("unavailable", null, null, { cause: err });
}

/** The numbers the contracts answer with. Codes below 100 come from the asset's own contract. */
export const CODES = {
  NO_ACCOUNT: 6,
  ALLOWANCE: 9,
  BALANCE: 10,
  NO_LINE: 13,
  LOW_RESERVE: 14,
  NOT_FOUND: 100,
  EXPIRED: 101,
  CONFLICT: 102,
} as const;

/** What each contract error number means to a caller. Any other number is "rejected". */
const REASON_OF_CODE: Readonly<Record<number, MergenErrorReason>> = {
  [CODES.NO_ACCOUNT]: "no_account",
  // A standing order moves money the payer has set aside. Too little of it left is the same to
  // a caller as too little money.
  [CODES.ALLOWANCE]: "not_enough",
  [CODES.BALANCE]: "not_enough",
  [CODES.NO_LINE]: "no_line",
  [CODES.LOW_RESERVE]: "low_reserve",
  // contracts/interface: the directory
  [CODES.NOT_FOUND]: "not_found",
  [CODES.EXPIRED]: "expired",
  [CODES.CONFLICT]: "conflict",
  107: "not_authorized",
  108: "taken",
  112: "taken",
  113: "same_wallet",
  // contracts/pay
  122: "recipient_changed",
  123: "new_owner",
  127: "no_rate",
  128: "no_rate",
  129: "rate_moved",
  // contracts/mandate
  140: "person_changed",
  141: "shared_account",
  145: "bad_schedule",
  146: "stopped",
  147: "not_due",
  148: "stopped",
  149: "not_a_listed_person",
  150: "over_limit",
  151: "over_limit",
  153: "too_many_rules",
};

export function reasonForCode(code: number | null): MergenErrorReason {
  return (code === null ? undefined : REASON_OF_CODE[code]) ?? "rejected";
}

/** Whose approval was not accepted, and why. */
export type Refusal = {
  by: string;
  /** The error number of its contract, if it gave one. */
  code: number | null;
  /** It has no account, or the server that answered has not seen it yet. */
  isMissing: boolean;
};

/**
 * Why a call could not be prepared. A contract's refusal carries its number. Without one, the
 * text tells a refusal of the network itself from a network that could not be asked. `refusal`
 * is what the server's log says about an approval, for the case that one was not accepted.
 */
export function errorFromRpc(err: unknown, refusal: Refusal | null = null): MergenError {
  // Anything can be thrown: the server's own error object, as it came, has no text of its own.
  const text = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  // The first line is how the call ended. Some servers add a log below it. When an approval was
  // not accepted, the numbers in there are those of the account's own contract, and they mean
  // something else than ours: a smart wallet's 6 is not "no account".
  const [outcome = ""] = text.split("\n");
  if (/Error\(Auth,/.test(outcome)) {
    const { by: refusedBy, code = null, isMissing } = refusal ?? {};
    const reason = isMissing ? "no_account" : "declined";
    return new MergenError(reason, code, null, { cause: err, refusedBy });
  }
  const code = contractErrorCode(text);
  const reason: MergenErrorReason =
    code !== null
      ? reasonForCode(code)
      : /^Account not found/i.test(text)
        ? "no_account"
        : /HostError/.test(text)
          ? "rejected"
          : "unavailable";
  return new MergenError(reason, code, null, { cause: err });
}

/** The contract error number inside an RPC error text, for example "Error(Contract, #100)". */
export function contractErrorCode(text: unknown): number | null {
  if (typeof text !== "string") return null;
  const match = /Error\(Contract, #(\d+)\)/.exec(text);
  return match ? Number(match[1]) : null;
}
