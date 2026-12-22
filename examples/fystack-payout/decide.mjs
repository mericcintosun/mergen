// Whether to pay one person: the rule of this example, with no network in it, so that the
// tests can try every case.
//
// The payment is an ordinary Stellar payment from the custody wallet, not a payment through
// Mergen's pay contract. Nothing reads the number again inside the payment, so the program
// reads it twice: when it reads the list, and once more right before it asks for the money.

import { checkPerson, isAccountId } from "@mergenpay/sdk";

/** Why a lookup found nobody to pay, in plain words. */
export function notFound(lookup) {
  switch (lookup.status) {
    case "invalid":
      return "This is not a phone number.";
    case "none":
      return "Nobody has linked this number, or its owner has turned it off.";
    case "expired":
      return "The link of this number has run out.";
    case "conflict":
      return "Mergen has two different answers for this number.";
    case "rate_limited":
      return `Too many lookups: try again in ${lookup.retryAfter} seconds.`;
    default:
      return "Mergen could not be reached.";
  }
}

/** Mergen gave no answer about the number. That says nothing about the number itself. */
const noAnswer = ({ status }) => status === "unavailable" || status === "rate_limited";

/** What was looked up for a payment that was asked for, from its line in payouts.json. */
export const lookupOf = ({ destination, mark }) => ({
  status: "found",
  destination,
  record: { mark },
});

/**
 * `first` is the lookup made when the list was read, `second` the one made right before
 * paying (both as resolvePhone returns them). Pays only the wallet that both of them found,
 * for the same person. `trouble` marks a no that says nothing about the person: Mergen could
 * not be asked, the list has no phone number there, or the number moved just now.
 */
export function decide(first, second) {
  if (first.status !== "found") {
    const trouble = noAnswer(first) || first.status === "invalid";
    return { pay: false, trouble, reason: notFound(first) };
  }
  if (second.status !== "found") {
    const reason = `Since the list was read: ${notFound(second)}`;
    return { pay: false, trouble: noAnswer(second), reason };
  }
  const known = { mark: first.record.mark, owner: first.destination };
  const person = checkPerson({ mark: second.record.mark, owner: second.destination }, known);
  if (person === "someone_else") {
    return { pay: false, reason: "The number belongs to somebody else now." };
  }
  if (person === "moved") {
    // The same person, in another wallet: fine for Mergen, but not what was checked a moment
    // ago. Read the list again instead of paying a wallet nobody looked at.
    const reason = "The number moved to another wallet since the list was read.";
    return { pay: false, trouble: true, reason };
  }
  if (!isAccountId(second.destination)) {
    // A smart wallet is a contract account (C...). A custody withdrawal is a classic payment,
    // which reaches only an account (G...). Mergen's own payments reach both.
    return {
      pay: false,
      reason: "This person has a smart wallet, which this payment cannot reach.",
    };
  }
  return { pay: true, destination: second.destination };
}

/**
 * Why a payment that waits for somebody's approval should not be approved any more, or null.
 * `asked` says who was to be paid, and `now` is a lookup made while it waits. An answer that
 * Mergen could not give is no reason to stop: the next look comes soon.
 */
export function whyNot(asked, now) {
  if (noAnswer(now)) return null;
  const { pay, reason } = decide(lookupOf(asked), now);
  return pay ? null : reason;
}
