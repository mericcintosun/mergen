/**
 * Sending a payment, from our test wallet or from the person's own.
 *
 * Rules kept here:
 * - A payment is built in this tab, for the test network, and only that payment is ever
 *   submitted. A wallet is asked to approve it; nothing but its signature is used.
 * - The number is looked up again right before money moves.
 * - A failed payment is never resent automatically.
 */
import { PaymentError } from "@mergen/sdk";
import { bytesToHex } from "@mergen/core";
import { getPayerKey } from "../key-vault";
import type { SendFailure, Tray } from "../machine";
import type { ConnectedWallet } from "../wallets";
import type { Shared } from "./context";
import type { LookupEffects } from "./lookup";
import type { WalletEffects } from "./wallets";

type Sending = Extract<Tray, { kind: "sending" }>;

/** The network's way of saying the payer does not have the money. */
const UNDERFUNDED = new Set(["op_underfunded", "tx_insufficient_balance"]);

/** Horizon result codes mean the network refused the transaction: nothing was sent. */
export function isDefiniteFailure(codes: string[]): boolean {
  if (codes.length === 0) return false;
  return codes.every((c) => c !== "network" && !/^http_5\d\d$/.test(c));
}

export function createPayEffects(
  { dispatch, getState, sdk, now, horizon, txHref }: Shared,
  deps: {
    ensureGuestKeys: () => Promise<boolean>;
    lookup: LookupEffects;
    wallets: WalletEffects;
  },
) {
  const { ensureGuestKeys, wallets } = deps;
  const { stillTheRecipient } = deps.lookup;
  let inflight = false;
  /** Counts payments from the person's wallet, so an answer to an old one is dropped. */
  let run = 0;

  const build = (tray: Sending, from: string) =>
    sdk.buildPayment({
      horizon: horizon(),
      from,
      to: tray.recipient.destination,
      amountXlm: String(tray.amount),
      // The note travels as the payment's public text memo. No note, no memo.
      ...(tray.note ? { memoText: tray.note } : {}),
    });

  /** Builds, signs in this tab and submits the payment in the open tray. */
  async function send(): Promise<void> {
    const tray = getState().pay.tray;
    if (inflight || tray.kind !== "sending") return;
    if (tray.wallet) return sendFromOwnWallet(tray, tray.wallet);
    inflight = true;
    let submitted: string | null = null;
    try {
      if (!(await ensureGuestKeys())) return; // GUEST_FAILED closes the attempt: nothing was built.
      const payer = getPayerKey();
      if (!payer) throw new Error("no payer");
      dispatch({ type: "SEND_STAGE", stage: "signing" });
      if (!(await stillTheRecipient(tray))) return;
      const tx = await build(tray, payer.publicKey());
      sdk.keySigner(payer)(tx);
      submitted = bytesToHex(tx.hash());
      const { hash, ledger } = await sdk.submitPayment(horizon(), tx);
      dispatch({ type: "SEND_SUCCEEDED", hash, ledger, href: txHref(hash), at: now() });
    } catch (err) {
      reportError(err, submitted);
    } finally {
      inflight = false;
    }
  }

  /** A payment that threw: before it was submitted nothing left this tab; after, ask the codes. */
  function reportError(err: unknown, submitted: string | null): void {
    if (submitted === null) {
      dispatch({ type: "SEND_FAILED", code: "not_built", unknown: false, at: now() });
      return;
    }
    const codes = err instanceof PaymentError ? err.codes : ["network"];
    const definite = isDefiniteFailure(codes);
    dispatch({
      type: "SEND_FAILED",
      code: codes.join(", ") || "unknown",
      unknown: !definite,
      at: now(),
      href: txHref(submitted),
      ...(definite && codes.some((code) => UNDERFUNDED.has(code))
        ? { reason: "not_enough" as const }
        : {}),
    });
  }

  /** The same payment, paid from the person's own wallet: built here, approved there. */
  async function sendFromOwnWallet(tray: Sending, wallet: ConnectedWallet): Promise<void> {
    const mine = ++run;
    /** False once the person stopped waiting: from then on this attempt does nothing. */
    const current = () => mine === run;
    const stop = (reason: SendFailure) =>
      dispatch({ type: "SEND_FAILED", code: reason, reason, unknown: false, at: now() });
    inflight = true;
    let submitted: string | null = null;
    try {
      const elsewhere = await wallets.onAnotherNetwork(wallet);
      if (!current()) return;
      if (elsewhere) return stop("wrong_network");

      const funds = await sdk.checkPayerFunds({
        horizon: horizon(),
        account: wallet.address,
        amount: String(tray.amount),
      });
      if (!current()) return;
      if (funds === "no_account") return stop("no_funds");
      if (funds === "not_enough") return stop("not_enough");
      // Before the wallet is asked for anything.
      if (!(await stillTheRecipient(tray)) || !current()) return;

      const tx = await build(tray, wallet.address);
      if (!current()) return;
      const refusal = await wallets.approve(wallet, tx);
      // The person stopped waiting: whatever the wallet sent back is dropped.
      if (!current()) return;
      if (refusal) return stop(refusal);

      // From here the person can no longer stop it: the payment built above is submitted.
      dispatch({ type: "SEND_STAGE", stage: "signing" });
      // And once more: an approval in a wallet can take minutes.
      if (!(await stillTheRecipient(tray))) return;
      submitted = bytesToHex(tx.hash());
      const { hash, ledger } = await sdk.submitPayment(horizon(), tx);
      dispatch({ type: "SEND_SUCCEEDED", hash, ledger, href: txHref(hash), at: now() });
    } catch (err) {
      if (current()) reportError(err, submitted);
    } finally {
      if (current()) inflight = false;
    }
  }

  /**
   * The person stops waiting for their wallet. Only possible until the wallet's answer
   * has been accepted; the attempt is left behind, so a late answer is never submitted.
   */
  function stopWaiting(): void {
    const tray = getState().pay.tray;
    if (tray.kind !== "sending" || tray.stage !== "approve") return;
    run += 1;
    inflight = false;
    dispatch({ type: "SEND_STOPPED", at: now() });
  }

  return { send, stopWaiting };
}
