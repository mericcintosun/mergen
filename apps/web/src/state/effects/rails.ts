/**
 * The two ways a payment can be made. A rail builds the transaction and, once somebody has
 * approved it, hands it to the network.
 *
 * - `checked`: through the pay contract. Stellar reads the link again inside the payment
 *   itself, so a payment that was approved before an unlink moves nothing after it. It can be
 *   in dollars or in XLM, and carries its note with it. This is the usual one.
 * - `plain`: an ordinary XLM payment. It is used when the settings name no pay contract, which
 *   is the case with the local stand-in store. The app looks the number up right before.
 *
 * A rail that cannot pay says why in the tray and returns null; then nothing was sent.
 */
import type { Transaction } from "@stellar/stellar-sdk";
import { DirectoryError, PaymentError, type PayTarget } from "@mergen/sdk";
import { bytesToHex } from "@mergen/core";
import type { SendFailure, Tray } from "../machine";
import type { Shared } from "./context";
import type { LookupEffects } from "./lookup";

export type Sending = Extract<Tray, { kind: "sending" }>;

export interface Rail {
  /** Builds the payment, from the account that pays, ready to be approved. */
  build(tray: Sending, from: string): Promise<Transaction | null>;
  /** Submits the approved payment and waits for the network. */
  submit(tray: Sending, tx: Transaction): Promise<{ hash: string } | null>;
  /** What sending may cost, in stroops, on top of the amount. */
  feeStroops: bigint;
}

/** A person has to find and read a request in their wallet, so a wallet gets longer. */
const VALID_SECONDS = { key: 120, wallet: 240 };
/** A plain payment costs 100 stroops; a contract call about 15 000. With room to spare. */
const PLAIN_FEE = 100n;
const CALL_FEE = 1_000_000n;

/** The network's way of saying the payer does not have the money. */
const UNDERFUNDED = new Set(["op_underfunded", "tx_insufficient_balance"]);

/** Horizon result codes mean the network refused the transaction: nothing was sent. */
export function isDefiniteFailure(codes: string[]): boolean {
  if (codes.length === 0) return false;
  return codes.every((c) => c !== "network" && !/^http_5\d\d$/.test(c));
}

/** Failures the pay contract can name that are not about who is being paid. */
const CHECKED_FAILURE: Partial<Record<DirectoryError["reason"], SendFailure>> = {
  no_line: "no_line",
  not_enough: "not_enough",
};
/** The link is not what the person confirmed. A new look-up says what it is now. */
const LINK_CHANGED: ReadonlySet<DirectoryError["reason"]> = new Set([
  "not_found",
  "expired",
  "recipient_changed",
  "new_owner",
]);

export function createRails(
  { dispatch, config, sdk, now, horizon, txHref }: Shared,
  { stillTheRecipient, linkedAgain }: LookupEffects,
): Rail {
  const notSent = (code: string, reason?: SendFailure, href?: string) => {
    dispatch({ type: "SEND_FAILED", code, reason, unknown: false, href, at: now() });
    return null;
  };
  const unknown = (code: string, hash: string) => {
    dispatch({ type: "SEND_FAILED", code, unknown: true, href: txHref(hash), at: now() });
    return null;
  };

  function checked(pay: PayTarget, directory: NonNullable<Shared["config"]["directory"]>): Rail {
    const { rpcUrl, attester } = directory;

    /** What a refusal of the pay contract means. Nothing moved. */
    async function refused(tray: Sending, reason: DirectoryError["reason"]): Promise<null> {
      if (reason === "new_owner") return linkedAgain(tray);
      if (LINK_CHANGED.has(reason) && !(await stillTheRecipient(tray))) return null;
      return notSent(reason, CHECKED_FAILURE[reason]);
    }

    return {
      feeStroops: CALL_FEE,
      async build(tray, from) {
        const asset = pay.assets.find((a) => a.code === tray.currency);
        if (!asset) return notSent("no_asset");
        try {
          return await sdk.prepareCheckedPayment({
            rpcUrl,
            attester,
            payContractId: pay.payContractId,
            identifier: tray.recipient.record.identifier,
            from,
            to: tray.recipient.destination,
            assetId: asset.contractId,
            amount: String(tray.amount),
            note: tray.note ?? undefined,
            // Said only when the confirm step showed that the number is newly linked.
            acceptNewOwner: tray.isNew,
            validForSeconds: tray.wallet ? VALID_SECONDS.wallet : VALID_SECONDS.key,
          });
        } catch (err) {
          return refused(tray, err instanceof DirectoryError ? err.reason : "unavailable");
        }
      },
      async submit(tray, tx) {
        const hash = bytesToHex(tx.hash());
        try {
          return await sdk.submitSigned(rpcUrl, tx);
        } catch (err) {
          const reason = err instanceof DirectoryError ? err.reason : "timeout";
          if (reason === "timeout") return unknown(reason, hash);
          if (reason !== "failed") return notSent(reason);
          // Stellar ran the payment and it failed there: the link changed after it was built.
          return (await stillTheRecipient(tray)) ? notSent(reason, undefined, txHref(hash)) : null;
        }
      },
    };
  }

  const plain: Rail = {
    feeStroops: PLAIN_FEE,
    async build(tray, from) {
      if (!(await stillTheRecipient(tray))) return null;
      return sdk.buildPayment({
        horizon: horizon(),
        from,
        to: tray.recipient.destination,
        amountXlm: String(tray.amount),
        // The note travels as the payment's public text memo. No note, no memo.
        ...(tray.note ? { memoText: tray.note } : {}),
      });
    },
    async submit(tray, tx) {
      // An approval in a wallet can take minutes: the number is looked up once more.
      if (tray.wallet && !(await stillTheRecipient(tray))) return null;
      const hash = bytesToHex(tx.hash());
      try {
        return await sdk.submitPayment(horizon(), tx);
      } catch (err) {
        const codes = err instanceof PaymentError ? err.codes : ["network"];
        const code = codes.join(", ") || "unknown";
        if (!isDefiniteFailure(codes)) return unknown(code, hash);
        const broke = codes.some((c) => UNDERFUNDED.has(c));
        return notSent(code, broke ? "not_enough" : undefined, txHref(hash));
      }
    },
  };

  return config.pay && config.directory ? checked(config.pay, config.directory) : plain;
}
