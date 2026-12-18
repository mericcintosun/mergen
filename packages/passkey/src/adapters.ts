/** The same wallet in the two shapes that other code asks for. */
import { TransactionBuilder, hash, xdr, type Transaction } from "@stellar/stellar-sdk";
import { fromBase64, toBase64 } from "./bytes";
import { insideOf, type PasskeyWallet } from "./wallet";

/** What @mergenpay/sdk takes as the `owner` of a number, and its `signTransaction` as a `signer`. */
export interface PasskeyOwner {
  address: string;
  signTransaction: (tx: Transaction) => Promise<Transaction>;
}

export function asOwner(wallet: PasskeyWallet): PasskeyOwner {
  return { address: wallet.address, signTransaction: (tx) => wallet.sign(tx) };
}

/**
 * The functions of SEP-43, the standard that Stellar wallets follow. Wallet kits and the
 * contract client of @stellar/stellar-sdk take this object as it is.
 */
export interface StellarWallet {
  getAddress: () => Promise<{ address: string }>;
  getNetwork: () => Promise<{ network: string; networkPassphrase: string }>;
  signTransaction: (
    transactionXdr: string,
    options?: SigningOptions,
  ) => Promise<{ signedTxXdr: string; signerAddress: string }>;
  /** Takes the preimage of an approval, as wallets do, and returns the signature in base64. */
  signAuthEntry: (
    preimageXdr: string,
    options?: SigningOptions,
  ) => Promise<{ signedAuthEntry: string; signerAddress: string }>;
}

export interface SigningOptions {
  networkPassphrase?: string;
  address?: string;
}

export function asStellarWallet(wallet: PasskeyWallet): StellarWallet {
  const { address, networkPassphrase } = wallet;

  /** An app that expects another account or another network must not get a signature. */
  function check(options: SigningOptions = {}): void {
    if (options.address !== undefined && options.address !== address) {
      throw new TypeError("This wallet has another address. Nothing was signed.");
    }
    if (options.networkPassphrase !== undefined && options.networkPassphrase !== networkPassphrase)
      throw new TypeError("This wallet signs for another network. Nothing was signed.");
  }

  return {
    getAddress: async () => ({ address }),
    getNetwork: async () => ({
      network: networkPassphrase.startsWith("Public") ? "PUBLIC" : "TESTNET",
      networkPassphrase,
    }),
    signTransaction: async (transactionXdr, options) => {
      check(options);
      const tx = await wallet.sign(TransactionBuilder.fromXdr(transactionXdr, networkPassphrase));
      return { signedTxXdr: tx.toXdr(), signerAddress: address };
    },
    signAuthEntry: async (preimageXdr, options) => {
      check(options);
      const bytes = fromBase64(preimageXdr);
      if (!isApprovalFor(bytes, networkPassphrase)) {
        throw new TypeError("This is not a contract approval for this wallet's network.");
      }
      const signature = await insideOf(wallet).secret.sign(hash(bytes));
      return { signedAuthEntry: toBase64(signature), signerAddress: address };
    },
  };
}

/** Only contract approvals, and only for our network: nothing else is worth a signature here. */
function isApprovalFor(bytes: Uint8Array, networkPassphrase: string): boolean {
  let preimage: xdr.HashIdPreimage;
  try {
    preimage = xdr.HashIdPreimage.fromXdr(bytes);
  } catch {
    return false;
  }
  const approval =
    preimage.type === "envelopeTypeSorobanAuthorization"
      ? preimage.sorobanAuthorization
      : preimage.type === "envelopeTypeSorobanAuthorizationWithAddress"
        ? preimage.sorobanAuthorizationWithAddress
        : null;
  if (!approval) return false;
  const network = hash(networkPassphrase);
  return approval.networkId.toBytes().every((byte, i) => byte === network[i]);
}
