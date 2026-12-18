/**
 * The wallets that approve for themselves: the one opened with the person's passkey, and the
 * one they already have in this browser.
 *
 * The app always builds the transaction itself, for the test network. A wallet is only asked
 * to approve it, and nothing but its signature is used from what it sends back.
 */
import { Networks, StrKey, type Transaction } from "@stellar/stellar-sdk";
import type { WalletApproval } from "@mergenpay/sdk";
import type { WalletRefusal } from "../machine";
import {
  walletFailure,
  withTimeout,
  type ApprovingWallet,
  type ConnectedWallet,
  type WalletFailure,
  type WalletOption,
  type WalletPurpose,
} from "../wallets/types";
import type { Shared } from "./context";

/** How long a wallet has to give access before the app stops waiting. */
export const CONNECT_TIMEOUT_MS = 120_000;
/**
 * How long a wallet has to approve. Every transaction a wallet is asked about is valid for at
 * least 180 s from the moment it is built, so this leaves time to submit it.
 */
export const APPROVE_TIMEOUT_MS = 150_000;

/** What a wallet's failure to approve means. */
const REFUSAL: Record<WalletFailure, WalletRefusal> = {
  cancelled: "cancelled",
  no_answer: "no_answer",
  failed: "wallet_failed",
};

/** Why an answer that is not an approval does not count. */
const NOT_APPROVED: Record<Exclude<WalletApproval, "approved">, WalletRefusal> = {
  changed: "changed",
  other_network: "wrong_network",
  other_account: "other_account",
  unsigned: "wallet_failed",
};

export function createWalletEffects({ dispatch, loadWallets, passkeys, sdk }: Shared) {
  let searchRun = 0;
  let askRun = 0;

  /** Looks for Stellar wallets in this browser. The first call downloads the wallet code. */
  async function findWallets(): Promise<void> {
    const run = ++searchRun;
    dispatch({ type: "WALLET_SEARCH_STARTED" });
    try {
      const kit = await loadWallets();
      const wallets = await kit.findWallets();
      if (run === searchRun) dispatch({ type: "WALLET_SEARCH_DONE", wallets });
    } catch {
      if (run === searchRun) dispatch({ type: "WALLET_SEARCH_FAILED" });
    }
  }

  /**
   * Asks one wallet for access. The address it gives is kept in the in-memory state for
   * building transactions; it is never shown, stored or logged. Resolves with the wallet once
   * it has agreed, or null.
   */
  async function connectWallet(
    wallet: WalletOption,
    purpose: WalletPurpose,
  ): Promise<ConnectedWallet | null> {
    const run = ++askRun;
    dispatch({ type: "WALLET_ASK_STARTED", wallet });
    try {
      const kit = await loadWallets();
      const { address } = await withTimeout(kit.connect(wallet.id), CONNECT_TIMEOUT_MS);
      if (run !== askRun) return null;
      if (!StrKey.isValidEd25519PublicKey(address)) throw new Error("no usable address");
      const connected = { ...wallet, address };
      dispatch({ type: "WALLET_CONNECTED", wallet: connected, purpose });
      return connected;
    } catch (err) {
      if (run === askRun)
        dispatch({ type: "WALLET_ASK_FAILED", wallet, reason: walletFailure(err) });
      return null;
    }
  }

  /** The person left while a wallet was being asked: its late answer is dropped. */
  function leaveWalletAsk(): void {
    askRun += 1;
    dispatch({ type: "WALLET_ASK_LEFT" });
  }

  /**
   * Whether the wallet is known to be on another network. Not every wallet can say; the check
   * of what it signs, in approve(), does not depend on this.
   */
  async function onAnotherNetwork(wallet: ApprovingWallet): Promise<boolean> {
    if (wallet.kind === "passkey") return false;
    const kit = await loadWallets();
    const network = await kit.network(wallet.id);
    return network !== null && network !== Networks.TESTNET;
  }

  /**
   * Asks the wallet to approve one transaction, and checks its answer: it must be the very
   * transaction that was built, signed by the wallet's account for the test network. Only the
   * signature is added to `tx`, so a wallet cannot change where money goes, how much, or the
   * network. Resolves with null once approved, or with the reason it was not.
   */
  async function approve(wallet: ApprovingWallet, tx: Transaction): Promise<WalletRefusal | null> {
    if (wallet.kind === "passkey") return passkeys.sign(tx);
    const kit = await loadWallets();
    let answer: string;
    try {
      answer = await withTimeout(
        kit.sign(wallet.id, tx.toXdr(), wallet.address),
        APPROVE_TIMEOUT_MS,
      );
    } catch (err) {
      return REFUSAL[walletFailure(err)];
    }
    const approval = sdk.acceptWalletSignature(tx, answer, wallet.address);
    return approval === "approved" ? null : NOT_APPROVED[approval];
  }

  return { findWallets, connectWallet, leaveWalletAsk, onAnotherNetwork, approve };
}

export type WalletEffects = ReturnType<typeof createWalletEffects>;
