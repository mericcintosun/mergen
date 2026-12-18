/**
 * Wallets as they come: anything with the standard `signTransaction` of SEP-43, which Stellar
 * Wallets Kit, Varial and the other browser wallets share. Only text crosses the border, so it
 * does not matter which version of the Stellar SDK the app or the wallet uses.
 */
import { base64ToBytes } from "@mergenpay/core";
import {
  TransactionBuilder,
  authorizeEntry,
  xdr as stellarXdr,
  type Keypair,
} from "@stellar/stellar-sdk";
import type { TransactionSigner } from "./contract-call";
import type { AuthEntrySigner } from "./owner";
import { acceptWalletSignature } from "./payments";

/** `kit.signTransaction` of Stellar Wallets Kit fits as it is. */
export type WalletSignTransaction = (
  xdr: string,
  opts: { networkPassphrase: string; address: string },
) => Promise<{ signedTxXdr: string } | string>;

/**
 * Turns a wallet's `signTransaction` into the signer the other functions take. From the
 * wallet's answer only the signature is used, and only when it is good for exactly the
 * transaction that was built: a wallet cannot put another payment in its place.
 */
export function walletSigner(address: string, sign: WalletSignTransaction): TransactionSigner {
  return async (tx) => {
    const { networkPassphrase } = tx;
    const answer = await sign(tx.toXDR(), { networkPassphrase, address });
    const signed = typeof answer === "string" ? answer : answer.signedTxXdr;
    const approval = acceptWalletSignature(tx, signed, address);
    if (approval !== "approved") throw new Error(`the wallet's answer was "${approval}"`);
    return tx;
  };
}

/**
 * The `signTransaction` of a key in memory, for programs that have no wallet to ask: a server
 * that pays people, a script, a test. Where a person pays, let their own wallet sign.
 */
export function signWithKey(keypair: Keypair): WalletSignTransaction {
  return async (xdr, { networkPassphrase }) => {
    const transaction = TransactionBuilder.fromXdr(xdr, networkPassphrase);
    transaction.sign(keypair);
    return { signedTxXdr: transaction.toXDR() };
  };
}

/** `signAuthEntry` of SEP-43: it gets the text that is signed for an approval, not the approval. */
export type WalletSignAuthEntry = (
  preimageXdr: string,
  opts: { networkPassphrase: string; address: string },
) => Promise<{ signedAuthEntry: string } | string>;

/**
 * Turns a wallet's `signAuthEntry` into the one an `Owner` has, for the side of a move that
 * does not send the transaction. A signature that does not fit the approval is refused.
 */
export function walletEntrySigner(address: string, sign: WalletSignAuthEntry): AuthEntrySigner {
  return async (entryXdr, { networkPassphrase, validUntilLedger }) => {
    const entry = stellarXdr.SorobanAuthorizationEntry.fromXDR(entryXdr, "base64");
    const signed = await authorizeEntry(
      entry,
      async (preimage) => {
        const answer = await sign(preimage.toXdr("base64"), { networkPassphrase, address });
        const signature = typeof answer === "string" ? answer : answer.signedAuthEntry;
        return { signature: base64ToBytes(signature), publicKey: address };
      },
      validUntilLedger,
      networkPassphrase,
    );
    return signed.toXdr("base64");
  };
}
