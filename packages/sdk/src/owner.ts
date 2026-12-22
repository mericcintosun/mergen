/**
 * The person on one side of a call: a key held in memory, a wallet that is asked, or a contract
 * account such as a smart wallet. The first two approve a whole transaction when they send one,
 * and a single authorization entry when the other side sends it. The third only ever signs
 * entries: see contract-owner.ts.
 */
import { Address, Keypair, authorizeEntry, inspectAuthEntry, xdr } from "@stellar/stellar-sdk";
import { passphraseOf, type TransactionSigner } from "./contract-call";
import { MergenError } from "./errors";

/** Signs one authorization entry: gets it unsigned and gives it back signed, both as base64 XDR. */
export type AuthEntrySigner = (
  entryXdr: string,
  opts: { networkPassphrase: string; validUntilLedger: number },
) => Promise<string>;

/** An owner whose key lives in a wallet. */
export type WalletOwner = {
  address: string;
  signTransaction: TransactionSigner;
  /** Needed only when the other side of a move sends the transaction. */
  signAuthEntry?: AuthEntrySigner;
};

/** An account that sends transactions and pays their fees: a key in memory, or a wallet. */
export type FeePayer = Keypair | Pick<WalletOwner, "address" | "signTransaction">;

/**
 * An owner that is a contract (C...), such as a smart wallet. A contract can approve, but it
 * cannot send a transaction or pay a fee. `feePayer` does both, and has no say in anything else.
 */
export type ContractOwner = {
  address: string;
  signAuthEntry: AuthEntrySigner;
  feePayer: FeePayer;
};

/** The owner of a record: a key in memory, a wallet that signs, or a contract that approves. */
export type Owner = Keypair | WalletOwner | ContractOwner;

/**
 * A key in memory. Not `instanceof`: a program that uses require() gets the other build of
 * Stellar's SDK, whose Keypair is another class with the same methods.
 */
export function isKeypair(owner: Owner | FeePayer): owner is Keypair {
  return "publicKey" in owner && typeof owner.publicKey === "function";
}

export function isContractOwner(owner: Owner): owner is ContractOwner {
  return "feePayer" in owner;
}

export function addressOf(owner: Owner | FeePayer): string {
  return isKeypair(owner) ? owner.publicKey() : owner.address;
}

export function signerOf(sender: FeePayer): Keypair | TransactionSigner {
  return isKeypair(sender) ? sender : sender.signTransaction;
}

/** Whether this side can approve without sending the transaction itself. */
export function canSignEntry(owner: Owner): boolean {
  return isKeypair(owner) || owner.signAuthEntry !== undefined;
}

/** An entry for `address` to sign: one call tree, with a nonce of its own. */
function unsignedEntry(
  address: string,
  rootInvocation: xdr.SorobanAuthorizedInvocation,
  validUntilLedger: number,
): xdr.SorobanAuthorizationEntry {
  const random = crypto.getRandomValues(new BigInt64Array(1))[0]!;
  return new xdr.SorobanAuthorizationEntry({
    // The address is part of what is signed (CAP-71), so a signature cannot be replayed for
    // another account that has the same key.
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
      new xdr.SorobanAddressCredentials({
        address: new Address(address).toScAddress(),
        nonce: random,
        signatureExpirationLedger: validUntilLedger,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation,
  });
}

/**
 * Asks one side to approve one call tree, without sending anything. Whether the signature is a
 * good one is for the network to say: an account may have other signers than its own key.
 * Throws MergenError("declined").
 */
export async function approveTree(
  owner: Owner,
  tree: xdr.SorobanAuthorizedInvocation,
  target: { networkPassphrase?: string },
  validUntilLedger: number,
): Promise<xdr.SorobanAuthorizationEntry> {
  const address = addressOf(owner);
  const networkPassphrase = passphraseOf(target);
  const entry = unsignedEntry(address, tree, validUntilLedger);
  if (isKeypair(owner)) {
    return authorizeEntry(entry, owner, validUntilLedger, networkPassphrase);
  }
  return askToSign(owner, entry, { networkPassphrase, validUntilLedger });
}

/**
 * Has a wallet sign an entry that is there already. What it gives back counts only when it is
 * the same approval, of its own address, and signed. Throws MergenError("declined").
 */
export async function askToSign(
  { address, signAuthEntry }: { address: string; signAuthEntry?: AuthEntrySigner },
  entry: xdr.SorobanAuthorizationEntry,
  how: { networkPassphrase: string; validUntilLedger: number },
): Promise<xdr.SorobanAuthorizationEntry> {
  if (!signAuthEntry) throw new MergenError("declined");
  try {
    const answer = await signAuthEntry(entry.toXdr("base64"), how);
    const signed = xdr.SorobanAuthorizationEntry.fromXDR(answer, "base64");
    const { address: by, signed: isSigned } = inspectAuthEntry(signed);
    const tree = entry.rootInvocation.toXdr("base64");
    const same = signed.rootInvocation.toXdr("base64") === tree;
    if (by !== address || isSigned !== true || !same) throw new Error("another approval");
    return signed;
  } catch (err) {
    throw new MergenError("declined", null, null, { cause: err });
  }
}
