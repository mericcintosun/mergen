/**
 * Sending a payment, from our test wallet or from the person's own.
 *
 * Rules kept here:
 * - A payment is built in this tab, for the test network, and only that payment is ever
 *   submitted. A wallet is asked to approve it; nothing but its signature is used.
 * - How it is built and submitted is the rail's part, see rails.ts.
 * - A failed payment is never resent automatically.
 */
import type { Transaction } from "@stellar/stellar-sdk";
import { getPayerKey } from "../key-vault";
import type { SendFailure } from "../machine";
import type { ConnectedWallet } from "../wallets";
import type { Shared } from "./context";
import { createRails, type Sending } from "./rails";
import type { LookupEffects } from "./lookup";
import type { WalletEffects } from "./wallets";

/** Who pays: an account, and the way it approves. `approve` says why not, or null. */
interface Payer {
  address: string;
  approve: (tx: Transaction) => Promise<SendFailure | null>;
}

export function createPayEffects(
  shared: Shared,
  deps: {
    ensureGuestKeys: () => Promise<boolean>;
    lookup: LookupEffects;
    wallets: WalletEffects;
  },
) {
  const { dispatch, getState, config, sdk, now, horizon, txHref } = shared;
  const { ensureGuestKeys, wallets } = deps;
  const rail = createRails(shared, deps.lookup);
  let inflight = false;
  /** Counts attempts, so that a wallet's answer to one the person has left is dropped. */
  let run = 0;

  const stop = (reason: SendFailure) =>
    dispatch({ type: "SEND_FAILED", code: reason, reason, unknown: false, at: now() });

  /** Our test wallet. Null when it could not be made: the tray already says so. */
  async function testPayer(): Promise<Payer | null> {
    if (!(await ensureGuestKeys())) return null; // GUEST_FAILED closes the attempt.
    const key = getPayerKey();
    const { tray } = getState().pay;
    // A wallet that got no dollars has ended an attempt in dollars as well.
    if (!key || tray.kind !== "sending") return null;
    dispatch({ type: "SEND_STAGE", stage: "signing" });
    const approve = async (tx: Transaction) => {
      sdk.keySigner(key)(tx);
      return null;
    };
    return { address: key.publicKey(), approve };
  }

  /** The person's own wallet, once it is known that it can pay. */
  async function ownPayer(wallet: ConnectedWallet, tray: Sending): Promise<Payer | null> {
    if (await wallets.onAnotherNetwork(wallet)) {
      stop("wrong_network");
      return null;
    }
    const funds = await sdk.checkPayerFunds({
      horizon: horizon(),
      account: wallet.address,
      amount: String(tray.amount),
      asset: config.pay?.assets.find((asset) => asset.code === tray.currency),
      feeStroops: rail.feeStroops,
    });
    if (funds !== "ok") {
      stop(funds === "no_account" ? "no_funds" : "not_enough");
      return null;
    }
    return { address: wallet.address, approve: (tx) => wallets.approve(wallet, tx) };
  }

  /** Builds the payment in the open tray, has it approved, and submits it. */
  async function send(): Promise<void> {
    const tray = getState().pay.tray;
    if (inflight || tray.kind !== "sending") return;
    inflight = true;
    const mine = ++run;
    /** False once the person stopped waiting: from then on this attempt does nothing. */
    const current = () => mine === run;
    /** True from the moment the payment may have reached the network. */
    let submitted = false;
    try {
      const payer = tray.wallet ? await ownPayer(tray.wallet, tray) : await testPayer();
      if (!payer || !current()) return;
      const tx = await rail.build(tray, payer.address);
      if (!tx || !current()) return;
      const refusal = await payer.approve(tx);
      // The person stopped waiting: whatever the wallet sent back is dropped.
      if (!current()) return;
      if (refusal) return stop(refusal);

      // From here the person can no longer stop it: the payment built above is submitted.
      dispatch({ type: "SEND_STAGE", stage: "signing" });
      submitted = true;
      const sent = await rail.submit(tray, tx);
      if (sent) {
        const { hash } = sent;
        dispatch({ type: "SEND_SUCCEEDED", hash, href: txHref(hash), at: now() });
      }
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
    const tray = getState().pay.tray;
    if (tray.kind !== "sending" || tray.stage !== "approve") return;
    run += 1;
    inflight = false;
    dispatch({ type: "SEND_STOPPED", at: now() });
  }

  return { send, stopWaiting };
}
