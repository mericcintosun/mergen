/**
 * Sending a payment, from our test wallet or from one of the person's own.
 *
 * Rules kept here:
 * - A payment is built in this tab, for the test network, and only that payment is ever
 *   submitted. A wallet is asked to approve it; nothing but its signature is used.
 * - Every payment goes through the pay contract: Stellar reads the link again inside the
 *   payment itself, so one that was approved before an unlink or a move pays nobody after it.
 *   In XLM, Stellar also checks that it is still worth the dollars the person typed.
 * - A failed payment is never resent automatically.
 */
import type { Transaction } from "@stellar/stellar-sdk";
import { bytesToHex } from "@mergenpay/core";
import { DirectoryError, vouchingFor } from "@mergenpay/sdk";
import type { SendFailure, Tray } from "../machine";
import { MAX_OFF_PERCENT } from "../money";
import { getPayerKey } from "../wallets/key-vault";
import { isSmartAddress, type ApprovingWallet } from "../wallets/types";
import type { Shared } from "./context";
import type { HolderOf } from "./holder";
import type { LookupEffects } from "./lookup";
import type { SmartEffects } from "./smart";
import type { WalletEffects } from "./wallets";

type Sending = Extract<Tray, { kind: "sending" }>;
type Reason = DirectoryError["reason"];

/** Who pays: an account, and the way it approves. */
export interface Payer {
  address: string;
  /** Who sends the payment and pays the fee, when the payer's own account cannot. */
  source?: string;
  /** Gives back what can be sent now, or says why there is nothing. */
  approve: (tx: Transaction) => Promise<Transaction | SendFailure>;
}

/** A person has to find and read a request in their wallet, so a wallet gets longer. */
const VALID_SECONDS = { key: 120, wallet: 240 };
/** What a payment may cost on top of the amount, in stroops, with room to spare. */
const FEE_STROOPS = 1_000_000n;

/** Failures the pay contract can name that are not about who is being paid. */
const FAILURE: Partial<Record<Reason, SendFailure>> = {
  no_line: "no_line",
  not_enough: "not_enough",
  rate_moved: "rate_moved",
  no_rate: "rate_moved",
};
/** The link is not what the person confirmed. A new look-up says what it is now. */
const LINK_CHANGED: ReadonlySet<Reason> = new Set([
  "not_found",
  "expired",
  "recipient_changed",
  "new_owner",
]);

const reasonOf = (err: unknown, otherwise: Reason): Reason =>
  err instanceof DirectoryError ? err.reason : otherwise;

export function createPayEffects(
  shared: Shared,
  deps: {
    ensureGuestKeys: () => Promise<boolean>;
    lookup: LookupEffects;
    wallets: WalletEffects;
    smart: SmartEffects;
    holderOf: HolderOf;
    /** Told after a payment went through. */
    onPaid: () => void;
    /** Reads the live rates again. */
    readRates: () => Promise<void>;
  },
) {
  const { dispatch, getState, config, sdk, now, horizon, txHref } = shared;
  const { ensureGuestKeys, wallets, lookup, smart, holderOf } = deps;
  const { rpcUrl } = config.directory;
  let inflight = false;
  /** Counts attempts, so that a wallet's answer to one the person has left is dropped. */
  let run = 0;

  const stop = (reason: SendFailure, code: string = reason, href?: string): null => {
    dispatch({ type: "SEND_FAILED", code, reason, unknown: false, href, at: now() });
    return null;
  };

  /* ------------------------------------------------------------ who pays */

  /** Our test wallet. Null when it could not be made: the tray already says so. */
  async function testPayer(): Promise<Payer | null> {
    if (!(await ensureGuestKeys())) return null; // GUEST_FAILED closes the attempt.
    const key = getPayerKey();
    // A wallet that got no dollars has ended an attempt in dollars as well.
    if (!key || getState().pay.tray.kind !== "sending") return null;
    dispatch({ type: "SEND_STAGE", stage: "signing" });
    const approve = async (tx: Transaction) => sdk.keySigner(key)(tx);
    return { address: key.publicKey(), approve };
  }

  /** A smart wallet. It approves, and our test wallet sends the payment for it. */
  async function smartPayer(
    wallet: ApprovingWallet,
    { money }: Sending,
    current: () => boolean,
  ): Promise<Payer | null> {
    const held = await smart.balance(wallet.address);
    if (held[money.currency] < Number(money.amount)) return stop("not_enough");
    const holder = await holderOf(wallet, { current });
    const owner = holder?.owner;
    if (!owner || !("feePayer" in owner)) return stop("wallet_failed");
    const { feePayer } = owner;
    return {
      address: holder.address,
      source: "publicKey" in feePayer ? feePayer.publicKey() : feePayer.address,
      approve: async (tx) => {
        try {
          return await sdk.approveForContract(config.directory, tx, owner);
        } catch (err) {
          const refusal = holder.refusal();
          if (refusal) return refusal;
          throw err;
        }
      },
    };
  }

  /** One of the person's wallets, once it is known that it can pay. */
  async function ownPayer(
    wallet: ApprovingWallet,
    tray: Sending,
    current: () => boolean,
  ): Promise<Payer | null> {
    if (isSmartAddress(wallet.address)) return smartPayer(wallet, tray, current);
    const { money } = tray;
    if (await wallets.onAnotherNetwork(wallet)) return stop("wrong_network");
    const funds = await sdk.checkPayerFunds({
      horizon: horizon(),
      account: wallet.address,
      amount: money.amount,
      asset: config.pay.assets.find((asset) => asset.code === money.currency),
      feeStroops: FEE_STROOPS,
    });
    if (funds !== "ok") return stop(funds === "no_account" ? "no_funds" : "not_enough");
    const approve = async (tx: Transaction) => (await wallets.approve(wallet, tx)) ?? tx;
    return { address: wallet.address, approve };
  }

  /* --------------------------------------------------------- the payment */

  /** What a refusal of the pay contract means. Nothing moved. */
  async function refused(tray: Sending, reason: Reason, href?: string): Promise<null> {
    if (reason === "new_owner") return lookup.linkedAgain(tray);
    const changed = LINK_CHANGED.has(reason) || reason === "failed";
    if (changed && !(await lookup.stillTheRecipient(tray))) return null;
    const failure = FAILURE[reason] ?? "refused";
    // The next try works the amount out from the rate of now and not from the old one.
    if (failure === "rate_moved") await deps.readRates();
    return stop(failure, reason, href);
  }

  async function build(
    tray: Sending,
    { address: from, source }: Payer,
  ): Promise<Transaction | null> {
    const { recipient, money, note, isNew } = tray;
    const asset = config.pay.assets.find((a) => a.code === money.currency);
    if (!asset) return stop("refused", "no_asset");
    // A smart wallet's first test dollars come from our test wallet, so that one is busy too.
    const ours = getState().wallets.passkey?.address ?? "";
    if (tray.from.kind === "passkey" || isSmartAddress(ours)) await shared.turn.wait();
    try {
      return await sdk.prepareCheckedPayment({
        rpcUrl,
        // Stellar reads the record again, and has to be told whose word counts for it. That is
        // worked out here, from the number: no answer of a server says it.
        attester: vouchingFor(recipient.e164, config.directory).attester,
        payContractId: config.pay.payContractId,
        identifier: recipient.record.identifier,
        from,
        source,
        to: recipient.destination,
        assetId: asset.contractId,
        amount: money.amount,
        // A dollar is a dollar. XLM has a price, and Stellar checks it inside the payment.
        ...(money.currency === "XLM"
          ? { worth: { dollars: String(money.dollars), maxOffPercent: MAX_OFF_PERCENT } }
          : {}),
        note: note ?? undefined,
        // Said only when the confirm step showed that the number is newly linked.
        acceptNewOwner: isNew,
        validForSeconds: tray.from.kind === "test" ? VALID_SECONDS.key : VALID_SECONDS.wallet,
      });
    } catch (err) {
      return refused(tray, reasonOf(err, "unavailable"));
    }
  }

  async function submit(tray: Sending, tx: Transaction): Promise<string | null> {
    const hash = bytesToHex(tx.hash());
    try {
      return (await sdk.submitSigned(rpcUrl, tx)).hash;
    } catch (err) {
      const reason = reasonOf(err, "timeout");
      if (reason === "timeout") {
        const href = txHref(hash);
        dispatch({ type: "SEND_FAILED", code: reason, unknown: true, href, at: now() });
        return null;
      }
      // Stellar ran the payment and it failed there: the link changed after it was built.
      return refused(tray, reason, txHref(hash));
    }
  }

  /** Builds the payment in the open tray, has it approved, and submits it. */
  async function send(): Promise<void> {
    const { tray } = getState().pay;
    if (inflight || tray.kind !== "sending") return;
    inflight = true;
    const mine = ++run;
    /** False once the person stopped waiting: from then on this attempt does nothing. */
    const current = () => mine === run;
    /** True from the moment the payment may have reached the network. */
    let submitted = false;
    try {
      const payer = await (tray.from.kind === "test"
        ? testPayer()
        : ownPayer(tray.from, tray, current));
      if (!payer || !current()) return;
      const draft = await build(tray, payer);
      if (!draft || !current()) return;
      const tx = await payer.approve(draft);
      // The person stopped waiting: whatever the wallet sent back is dropped.
      if (!current()) return;
      if (typeof tx === "string") {
        stop(tx);
        return;
      }

      // From here the person can no longer stop it: the payment built above is submitted.
      dispatch({ type: "SEND_STAGE", stage: "signing" });
      submitted = true;
      const hash = await submit(tray, tx);
      if (!hash) return;
      dispatch({ type: "SEND_SUCCEEDED", hash, href: txHref(hash), at: now() });
      deps.onPaid();
    } catch {
      if (current())
        dispatch({ type: "SEND_FAILED", code: "not_built", unknown: submitted, at: now() });
    } finally {
      if (current()) inflight = false;
    }
  }

  /**
   * The person stops waiting for their wallet. Only possible until the wallet's answer
   * has been accepted; the attempt is left behind, so a late answer is never submitted.
   */
  function stopWaiting(): void {
    const { tray } = getState().pay;
    if (tray.kind !== "sending" || tray.stage !== "approve") return;
    run += 1;
    inflight = false;
    dispatch({ type: "SEND_STOPPED", at: now() });
  }

  return { send, stopWaiting };
}
