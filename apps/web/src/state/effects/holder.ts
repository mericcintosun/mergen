/**
 * One wallet as the holder of a number: how the SDK reaches it, and what it said when it did
 * not approve. A test wallet's key is in this tab; the others are asked every time. A smart
 * wallet approves, and our test wallet sends what it approved.
 */
import { xdr, type Transaction } from "@stellar/stellar-sdk";
import type { AuthEntrySigner, Owner } from "@mergenpay/sdk";
import type { WalletRefusal } from "../machine";
import { getOwnerKey, getPayerKey, getSecondOwnerKey } from "../wallets/key-vault";
import { isSmartAddress, type ApprovingWallet, type Wallet } from "../wallets/types";
import type { Shared } from "./context";
import type { WalletEffects } from "./wallets";

export interface Holder {
  address: string;
  owner: Owner;
  /** Why the wallet did not approve, when it did not. */
  refusal: () => WalletRefusal | null;
}

export interface HolderOptions {
  /** False once the person has left: whatever the wallet still sends back is dropped. */
  current: () => boolean;
  /** Told when the wallet is asked, and when it has answered. */
  onStage?: (stage: "approve" | "linking") => void;
}

export function createHolders(
  { passkeys }: Shared,
  wallets: WalletEffects,
  ensureGuestKeys: () => Promise<boolean>,
) {
  function approving(wallet: ApprovingWallet, { current, onStage }: HolderOptions): Holder | null {
    let refusal: WalletRefusal | null = null;
    /** Runs one question to the wallet; a refusal is kept and ends the SDK's call. */
    async function ask<T>(question: () => Promise<T | WalletRefusal>): Promise<T> {
      onStage?.("approve");
      const answer = await question();
      if (!current()) throw new Error("left");
      if (typeof answer === "string" && REFUSALS.has(answer)) {
        refusal = answer as WalletRefusal;
        throw new Error(refusal);
      }
      onStage?.("linking");
      return answer as T;
    }
    const { address } = wallet;
    const signTransaction = (tx: Transaction) =>
      ask(async () => (await wallets.approve(wallet, tx)) ?? tx);
    const signAuthEntry: AuthEntrySigner = (entryXdr, { validUntilLedger }) =>
      ask(async () => {
        const entry = xdr.SorobanAuthorizationEntry.fromXdr(entryXdr, "base64");
        try {
          return {
            signed: (await passkeys.signAuthEntry(entry, validUntilLedger)).toXdr("base64"),
          };
        } catch (error) {
          const { reason } = error as { reason?: string };
          return reason === "cancelled" ? "cancelled" : "wallet_failed";
        }
      }).then((answer) => (answer as { signed: string }).signed);

    const holder = (owner: Owner): Holder => ({ address, owner, refusal: () => refusal });
    if (wallet.kind === "own") return holder({ address, signTransaction });
    if (!isSmartAddress(address)) return holder({ address, signTransaction, signAuthEntry });
    const feePayer = getPayerKey();
    return feePayer && holder({ address, signAuthEntry, feePayer });
  }

  /**
   * Null when one of our test wallets is needed and not there. The one that pays for a smart
   * wallet can be made now; the one that holds a number itself cannot be made again.
   */
  return async function holderOf(wallet: Wallet, options: HolderOptions): Promise<Holder | null> {
    if (wallet.kind === "test") {
      const key = wallet.second ? getSecondOwnerKey() : getOwnerKey();
      return key && { address: key.publicKey(), owner: key, refusal: () => null };
    }
    if (isSmartAddress(wallet.address) && !(await ensureGuestKeys())) return null;
    return approving(wallet, options);
  };
}

export type HolderOf = ReturnType<typeof createHolders>;

const REFUSALS: ReadonlySet<string> = new Set<WalletRefusal>([
  "cancelled",
  "no_answer",
  "wrong_network",
  "other_account",
  "changed",
  "wallet_failed",
]);
