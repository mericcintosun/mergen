/**
 * A smart wallet: a contract account (C...) that one passkey opens. It is for the passkeys that
 * give no secret. They cannot open the classic wallet of this package, but they can sign, and a
 * contract can check that signature. So a person keeps their wallet on these devices as well.
 *
 * What is different from the classic wallet, for the code around it:
 * - it cannot send a transaction or pay a fee: somebody else does both, and it approves;
 * - it asks for the passkey for every approval, because each one is the passkey's own signature;
 * - it can be paid through a contract, such as Mergen's, but not by most wallets.
 *
 * The account's code and the way it is signed for come from OpenZeppelin and smart-account-kit.
 * The kit is not audited: see the README.
 */
import {
  Networks,
  inspectAuthEntry,
  xdr,
  type Keypair,
  type Transaction,
} from "@stellar/stellar-sdk";
import { KNOWN_AUTH_DIGEST_SCHEMES, signAuthEntryWithSigners } from "smart-account-kit";
import type { Bytes } from "./bytes";
import { askPasskey, makePasskey, type Assertion, type CeremonyOptions } from "./ceremony";
import { sealKeyOfHandle } from "./derive";
import { PasskeyError, type SigningPasskey } from "./errors";
import { compactSignature, isSignedBy } from "./p256";
import { SealError, seal, unseal } from "./seal";
import { insideOf, openPasskeyWallet, type PasskeyWallet, type WalletOptions } from "./wallet";
import {
  addressOfPasskey,
  creationOf,
  ownerOf,
  partsOn,
  signerOf,
  type Place,
  type SmartParts,
} from "./smart-account";

export type { SmartParts } from "./smart-account";
export type { SigningPasskey } from "./errors";

export interface SmartOptions extends CeremonyOptions {
  /** The network this wallet signs for; it refuses any other. The test network when left out. */
  networkPassphrase?: string;
  /** Where to read the wallet. The public RPC server of the test network when left out. */
  rpcUrl?: string;
  /** The code and the verifier to use. Needed on every network but the test network. */
  parts?: SmartParts;
}

export interface CreateSmartOptions extends SmartOptions {
  /** What the person sees in their list of passkeys. Never a phone number or an email. */
  name: string;
  /**
   * A passkey that was just made and gives no secret (`PasskeyError.passkey`). Nobody is asked
   * again for it. Left out, a new passkey is made: one prompt.
   */
  passkey?: SigningPasskey;
  /**
   * Sends the one call that creates the wallet, from an account that pays for it (about 0.06
   * XLM), and resolves once a ledger has it. That account gets no say over the wallet. `address`
   * is where the wallet will be.
   */
  send: (creation: xdr.Operation, address: string) => Promise<unknown>;
}

export interface OpenSmartOptions extends SmartOptions {
  /** Opens this passkey straight away. Left out, the person picks from the ones they have. */
  credentialId?: string;
  /** A passkey that has just answered (`PasskeyError.passkey`). Nobody is asked again for it. */
  passkey?: SigningPasskey;
}

export interface SmartWallet {
  /** The wallet's Stellar address (C...). Public. */
  readonly address: string;
  /** The name of the passkey. Not a secret: the address can be worked out from it. */
  readonly credentialId: string;
  /** The network this wallet signs for. */
  readonly networkPassphrase: string;
  /** Approves one contract call in somebody else's transaction. Asks for the passkey. */
  signAuthEntry: (
    entry: xdr.SorobanAuthorizationEntry,
    options: {
      /** The ledger from which the approval is no longer good. */
      validUntilLedger: number;
      signal?: AbortSignal;
    },
  ) => Promise<xdr.SorobanAuthorizationEntry>;
  /** Whether this passkey can seal local data: some do not hand out what that takes. */
  readonly canSeal: boolean;
  /**
   * Seals a text for this device's storage. Opening it again takes this passkey and the person.
   * Weaker than with a classic wallet (the app that keeps the passkey could open it as well), so
   * it is for notes and not for secrets. Throws SealError when `canSeal` is false.
   */
  seal: (text: string) => Promise<string>;
  /** Opens a text sealed by this wallet. Throws SealError when it was not, or is damaged. */
  unseal: (blob: string) => Promise<string>;
}

function placeOf(options: SmartOptions): Place {
  const { networkPassphrase = Networks.TESTNET, parts } = options;
  const { rpcUrl = "https://soroban-testnet.stellar.org" } = options;
  if (networkPassphrase !== Networks.TESTNET && !options.rpcUrl) {
    throw new TypeError("Name an RPC server of this network (`rpcUrl`).");
  }
  return { networkPassphrase, rpcUrl, parts: partsOn(networkPassphrase, parts) };
}

/**
 * Makes the smart wallet of a passkey. Calling it again after something went wrong is safe: one
 * passkey has one wallet, and a wallet that is there already is opened.
 *
 * Throws PasskeyError: "unsupported" when Stellar cannot check this kind of passkey, "offline",
 * and what the prompt can end in. What `send` throws comes through as it is.
 */
export async function createSmartWallet(options: CreateSmartOptions): Promise<SmartWallet> {
  const place = placeOf(options);
  const passkey = options.passkey ?? { ...(await makePasskey(options)), assertion: null };
  const { credentialId, publicKey } = passkey;
  if (!publicKey) throw new PasskeyError("unsupported", { passkey });

  const address = addressOfPasskey(credentialId, place.networkPassphrase);
  const there = await ownerOf(address, credentialId, place);
  if (!there.publicKey) {
    const creation = await creationOf({ credentialId, publicKey }, place, there.ledger);
    await options.send(creation, address);
  }
  return walletOf(address, { ...passkey, publicKey }, place, options);
}

/**
 * Opens the smart wallet of somebody who comes back. Needs nothing from an earlier visit, on
 * any device that has the passkey. Throws PasskeyError: "not_found" when this passkey has no
 * smart wallet, "offline", and what the prompt can end in.
 */
export async function openSmartWallet(options: OpenSmartOptions = {}): Promise<SmartWallet> {
  const place = placeOf(options);
  const passkey = options.passkey ?? (await askPasskey(options));
  const { credentialId, assertion } = passkey;
  const address = addressOfPasskey(credentialId, place.networkPassphrase);
  const { publicKey } = await ownerOf(address, credentialId, place);
  // The wallet names a public key. The passkey that has just answered has to be its other half.
  if (!publicKey || (assertion && !(await isSignedBy(publicKey, assertion)))) {
    throw new PasskeyError("not_found");
  }
  return walletOf(address, { ...passkey, publicKey }, place, options);
}

/**
 * Opens whatever wallet a passkey has, with one prompt: for somebody who comes back on a device
 * that does not know which kind theirs is. What the passkey gives there does not say it either,
 * because one and the same passkey can give a secret on one device and none on another. So a
 * smart wallet counts when there is one, and the classic wallet otherwise.
 *
 * Throws PasskeyError like the functions that open one kind. "no_prf" means that this is the
 * passkey of a classic wallet, and that it cannot be opened in this browser.
 */
export async function openEitherWallet(
  options: Omit<OpenSmartOptions, "passkey"> & Pick<WalletOptions, "sessionMs"> = {},
): Promise<PasskeyWallet | SmartWallet> {
  const classic = await openPasskeyWallet(options).catch((error: unknown) => {
    if (error instanceof PasskeyError && error.reason === "no_prf") return error;
    throw error;
  });
  const closed = classic instanceof PasskeyError;
  const passkey = closed ? classic.passkey! : insideOf(classic).passkey;
  try {
    const smart = await openSmartWallet({ ...options, passkey });
    if (!closed) classic.forget();
    return smart;
  } catch (error) {
    if (!(error instanceof PasskeyError) || error.reason !== "not_found") throw error;
    if (closed) throw classic;
    return classic;
  }
}

type Signers = Parameters<typeof signAuthEntryWithSigners>[1];

function walletOf(
  address: string,
  passkey: SigningPasskey & { publicKey: Bytes },
  { networkPassphrase, parts }: Place,
  ceremony: CeremonyOptions,
): SmartWallet {
  const { credentialId, publicKey, handle } = passkey;
  const { rpId, timeout } = ceremony;
  const signer = signerOf({ credentialId, publicKey }, parts);
  const sealKey = handle ? sealKeyOfHandle(handle) : null;
  const key = async () => {
    if (!sealKey) throw new SealError();
    return sealKey;
  };

  return Object.freeze<SmartWallet>({
    address,
    credentialId,
    networkPassphrase,
    signAuthEntry: async (entry, { validUntilLedger, signal }) => {
      if (inspectAuthEntry(entry).address !== address) {
        throw new TypeError("This approval is for another account. Nothing was signed.");
      }
      const signAuthDigest = async (digest: Uint8Array) => {
        const asked = { rpId, timeout, signal, credentialId, sign: digest };
        const { assertion } = await askPasskey(asked);
        // Better no approval than one that Stellar refuses after a fee was paid for it.
        if (!(await isSignedBy(publicKey, assertion))) throw new PasskeyError("blocked");
        return asProof(assertion);
      };
      // The kit's types ask for Node's Buffer; plain bytes are all it needs.
      const signers = [{ signer, signAuthDigest }] as unknown as Signers;
      return signAuthEntryWithSigners(entry, signers, {
        networkPassphrase,
        authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[parts.accountCode]!,
        expiration: validUntilLedger,
        // The wallet has one rule, for everything, and names it once for each call it approves.
        contextRuleIds: callsIn(entry.rootInvocation).map(() => 0),
      });
    },
    canSeal: handle !== null,
    seal: async (text) => seal(text, await key(), address),
    unseal: async (blob) => unseal(blob, await key(), address),
  });
}

/** Every call in an approval: the one at the top and the ones it makes underneath. */
function callsIn(call: xdr.SorobanAuthorizedInvocation): xdr.SorobanAuthorizedInvocation[] {
  return [call, ...call.subInvocations.flatMap(callsIn)];
}

/** A passkey's answer in the form that the verifier contract reads. */
function asProof({ authenticatorData, clientData, signature }: Assertion): Uint8Array {
  const part = (name: string, bytes: Uint8Array) =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: xdr.ScVal.scvBytes(bytes) });
  return xdr.ScVal.scvMap([
    part("authenticator_data", authenticatorData),
    part("client_data", clientData),
    part("signature", compactSignature(signature)),
  ]).toXdr();
}

/** Somebody who sends transactions and pays for them: a key, or a wallet that signs. */
export type FeePayer =
  Keypair | { address: string; signTransaction: (tx: Transaction) => Promise<Transaction> };

/** The wallet as @mergenpay/sdk takes it: the owner of a number, or the one who pays. */
export function asContractOwner(wallet: SmartWallet, feePayer: FeePayer) {
  return {
    address: wallet.address,
    feePayer,
    signAuthEntry: async (entryXdr: string, { validUntilLedger }: { validUntilLedger: number }) => {
      const entry = xdr.SorobanAuthorizationEntry.fromXdr(entryXdr, "base64");
      return (await wallet.signAuthEntry(entry, { validUntilLedger })).toXdr("base64");
    },
  };
}
