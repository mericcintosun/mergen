/**
 * The whole payment in one call: find the person behind a number, show the payer who it is,
 * let their wallet sign, and follow the payment until Stellar has decided. The money moves only
 * if the number still leads to the wallet the payer saw, at the moment the payment runs.
 */
import type { CountryCode, RecordView } from "@mergenpay/core";
import { prepareCheckedPayment, noteFits, type PayAsset, type Worth } from "./checked-payment";
import { submitSigned } from "./contract-call";
import { TESTNET_DEPLOYMENT, vouchingFor, type Deployment } from "./deployment";
import { MergenError, asMergenError, explain, type MergenErrorReason } from "./errors";
import { checkPerson, isNewWallet, type KnownPerson, type PersonCheck } from "./people";
import { amountForDollars, readPrice } from "./rates";
import { resolvePhone, type ResolveResult } from "./resolve";
import { walletSigner, type WalletSignTransaction } from "./wallet";

/** What the payer should see before they say yes. */
export type PaymentPreview = {
  /** The number in full form, for example "+447700900100". */
  number: string;
  record: RecordView;
  /** How this person compares with the one in `known`. */
  person: PersonCheck;
  /** The wallet behind the number is less than 7 days old to it. */
  newWallet: boolean;
  amount: string;
  asset: string;
  note?: string;
};

export type PayFailure =
  | MergenErrorReason
  | "invalid_number"
  | "invalid_amount"
  | "note_too_long"
  | "unknown_asset"
  | "rate_limited";

export type PayResult =
  | { status: "paid"; hash: string; explorerUrl: string; record: RecordView; amount: string }
  /**
   * No payment was made. `message` says why, for a developer. Only the reason "failed" costs
   * something: a ledger took the transaction and refused it, so the network fee is gone.
   */
  | { status: "not_paid"; reason: PayFailure; message: string; record?: RecordView; hash?: string }
  /** Sent, and nobody could say how it ended. Look the hash up before trying again. */
  | { status: "unknown"; hash: string; explorerUrl: string; record: RecordView; message: string };

export type PayPhoneNumberOptions = {
  /** In any form a person writes it. Without a calling code it needs `defaultCountry`. */
  number: string;
  defaultCountry?: CountryCode;
  /** How much, in the asset itself: "5" is 5 USDC, or 5 XLM. */
  amount?: string;
  /**
   * How much in dollars, instead of `amount`. Paid in XLM, the amount is worked out from the
   * price feed, and Stellar refuses the payment if the rate has moved by more than
   * `maxOffPercent` (1 when left out) by the time it runs.
   */
  dollars?: string;
  maxOffPercent?: number;
  /** "USDC" when left out, or "XLM". */
  asset?: string;
  /** Up to 64 bytes. Everybody can read it. */
  note?: string;
  /** The payer's address, and the function of their wallet that signs a transaction. */
  from: string;
  signTransaction: WalletSignTransaction;
  /** The person as you remember them from the last payment, if there was one. */
  known?: KnownPerson | null;
  /**
   * Asks the payer. Return false to stop: nothing is sent. Without it the payment goes out
   * unasked, except to somebody else than `known`, and to a wallet that got the number less
   * than 7 days ago and that `known` does not name. Those two are refused.
   */
  confirm?: (payment: PaymentPreview) => boolean | Promise<boolean>;
  /** Another deployment than the public demo. */
  deployment?: Deployment;
  fetch?: typeof fetch;
};

const OTHER_MESSAGES: Record<Exclude<PayFailure, MergenErrorReason>, string> = {
  invalid_number: "This is not a possible phone number. Give it with its country's calling code.",
  invalid_amount: "The amount has to be above zero, with at most 7 decimals, as text.",
  note_too_long: "A note can be 64 bytes long. Letters like ğ and emoji take more than one.",
  unknown_asset: "This deployment does not pay in that asset. See deployment.assets.",
  rate_limited: "Too many lookups from here. Wait a little, then try again.",
};

function messageOf(reason: PayFailure): string {
  if (reason in OTHER_MESSAGES) return OTHER_MESSAGES[reason as keyof typeof OTHER_MESSAGES];
  const { means, hint } = explain(reason as MergenErrorReason);
  return `${means}. ${hint}`;
}

const notPaid = (reason: PayFailure, more: { record?: RecordView; hash?: string } = {}) =>
  ({ status: "not_paid", reason, message: messageOf(reason), ...more }) satisfies PayResult;

const REASON_OF_LOOKUP: Record<Exclude<ResolveResult["status"], "found">, PayFailure> = {
  none: "not_found",
  expired: "expired",
  conflict: "conflict",
  invalid: "invalid_number",
  rate_limited: "rate_limited",
  unavailable: "unavailable",
};

const AMOUNT = /^\d+(\.\d{1,7})?$/;
const isAmount = (text: string) => AMOUNT.test(text) && Number(text) > 0;

/** The amount to send and, for a payment named in dollars, what Stellar should hold it against. */
async function settleAmount(
  opts: PayPhoneNumberOptions,
  asset: PayAsset,
  deployment: Deployment,
): Promise<{ amount: string; worth?: Worth } | PayFailure> {
  if (opts.dollars === undefined) {
    return opts.amount !== undefined && isAmount(opts.amount)
      ? { amount: opts.amount }
      : "invalid_amount";
  }
  if (!isAmount(opts.dollars) || opts.amount !== undefined) return "invalid_amount";
  const worth = { dollars: opts.dollars, maxOffPercent: opts.maxOffPercent ?? 1 };
  // An issued asset of a deployment is a dollar.
  if (asset.issuer !== null) return { amount: opts.dollars, worth };
  const price = await readPrice(asset.code, { deployment, fetch: opts.fetch });
  return price ? { amount: amountForDollars(opts.dollars, price.dollars), worth } : "no_rate";
}

/**
 * Pays a phone number. Never throws for anything that can go wrong on the way: the answer says
 * what happened, and whether money moved.
 */
export async function payPhoneNumber(opts: PayPhoneNumberOptions): Promise<PayResult> {
  const deployment = opts.deployment ?? TESTNET_DEPLOYMENT;
  const code = opts.asset ?? "USDC";
  const asset = deployment.assets.find((a) => a.code === code);
  if (!asset) return notPaid("unknown_asset");
  if (opts.note !== undefined && !noteFits(opts.note)) return notPaid("note_too_long");

  const [found, sum] = await Promise.all([
    resolvePhone(opts.number, {
      deployment,
      defaultCountry: opts.defaultCountry,
      fetch: opts.fetch,
    }),
    settleAmount(opts, asset, deployment),
  ]);
  if (typeof sum === "string") return notPaid(sum);
  if (found.status !== "found") return notPaid(REASON_OF_LOOKUP[found.status]);
  const { record } = found;
  const { amount, worth } = sum;

  const person = checkPerson(record, opts.known);
  const newWallet = isNewWallet(record);
  if (opts.confirm) {
    const preview = { number: found.e164, record, person, newWallet, amount, asset: code };
    const yes = await opts.confirm({ ...preview, note: opts.note });
    if (!yes) {
      const message = "The payer said no, so the wallet was not asked.";
      return { status: "not_paid", reason: "declined", message, record };
    }
  } else if (person === "someone_else") {
    return notPaid("person_changed", { record });
  } else if (newWallet && person !== "same") {
    return notPaid("new_owner", { record });
  }

  const { rpcUrl, networkPassphrase } = deployment;
  // Whose word Stellar holds the payment against is worked out here, from the number. It is
  // never taken from an answer: a server could name an attester who vouches for its own wallet.
  const { attester } = vouchingFor(found.e164, deployment);
  try {
    const transaction = await prepareCheckedPayment({
      rpcUrl,
      networkPassphrase,
      payContractId: deployment.pay,
      attester,
      identifier: record.identifier,
      from: opts.from,
      to: found.destination,
      assetId: asset.contractId,
      amount,
      note: opts.note,
      acceptNewOwner: newWallet, // the payer has just said yes to it
      worth,
      validForSeconds: 240, // a person has to find and read the request in their wallet
    });
    const signed = await Promise.resolve(
      walletSigner(opts.from, opts.signTransaction)(transaction),
    ).catch((err: unknown) => {
      throw new MergenError("declined", null, null, { cause: err });
    });
    const { hash } = await submitSigned(rpcUrl, signed);
    const explorerUrl = `${deployment.explorerUrl}/tx/${hash}`;
    return { status: "paid", hash, explorerUrl, record, amount };
  } catch (err) {
    const { reason, hash, message } = asMergenError(err);
    if (reason === "timeout" && hash) {
      const explorerUrl = `${deployment.explorerUrl}/tx/${hash}`;
      return { status: "unknown", hash, explorerUrl, record, message };
    }
    return { status: "not_paid", reason, message, record, ...(hash ? { hash } : {}) };
  }
}
