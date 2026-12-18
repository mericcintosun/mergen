/**
 * A wallet that a passkey opens: a classic Stellar account (G...) whose key is worked out from
 * the passkey's secret each time it is needed. Nothing about it is stored, here or on a server.
 *
 * When each thing asks for the passkey:
 * - making a wallet asks twice: once to make the passkey, once to see that it opens again;
 * - opening a wallet asks once;
 * - every signature asks once more, unless a session is running (`sessionMs`, `session`);
 * - sealing and opening local data asks nothing more while the wallet is open.
 */
import {
  Networks,
  authorizeEntry,
  type FeeBumpTransaction,
  type Transaction,
  type xdr,
} from "@stellar/stellar-sdk";
import { toBase64, wipe } from "./bytes";
import { askPasskey, discardPasskey, makePasskey, type CeremonyOptions } from "./ceremony";
import { deriveKeys, type DerivedKeys } from "./derive";
import { PasskeyError, type SigningPasskey } from "./errors";
import { seal, unseal } from "./seal";
import { checkSession, holdSecret, type WalletSecret } from "./secret";

export interface WalletOptions extends CeremonyOptions {
  /** The network this wallet signs for; it refuses any other. The test network when left out. */
  networkPassphrase?: string;
  /**
   * Keeps the wallet open this long after the prompt, so that the steps right after it ("link
   * my number") do not ask again. Nothing when left out; five minutes at most.
   */
  sessionMs?: number;
}

export interface CreateOptions extends WalletOptions {
  /**
   * What the person sees in the prompt and in their list of passkeys, for example "Example
   * wallet". Never a phone number or an email: other people may see that list.
   */
  name: string;
  /** Ids of passkeys this device may already have, so that no second wallet is made by accident. */
  exclude?: readonly string[];
  /** Called before each of the two prompts, so that the screen can say why there is a second. */
  onStep?: (step: "make" | "check") => void;
  /**
   * Keeps a passkey that gives no secret, for `createSmartWallet`: it is in the error's
   * `passkey`. Left out, such a passkey is taken off the person's list, since it opens nothing.
   */
  orSmart?: boolean;
}

export interface OpenOptions extends WalletOptions {
  /** Opens this passkey straight away. Left out, the person picks from the ones they have. */
  credentialId?: string;
}

/** Ends the prompt of one call. */
export interface Abortable {
  signal?: AbortSignal;
}

export interface PasskeyWallet {
  /** The wallet's Stellar address (G...). Public. */
  readonly address: string;
  /** The name of the passkey. Not a secret: keep it to open the same wallet directly next time. */
  readonly credentialId: string;
  /** The network this wallet signs for. */
  readonly networkPassphrase: string;
  /** Adds the wallet's signature to a transaction and returns the same transaction. */
  sign: <T extends Transaction | FeeBumpTransaction>(tx: T, options?: Abortable) => Promise<T>;
  /** Approves one contract call inside somebody else's transaction. Returns a signed copy. */
  signAuthEntry: (
    entry: xdr.SorobanAuthorizationEntry,
    options: Abortable & {
      /** The ledger from which the approval is no longer good. */
      validUntilLedger: number;
    },
  ) => Promise<xdr.SorobanAuthorizationEntry>;
  /** Seals a text for this device's storage. Only this wallet can open it again. */
  seal: (text: string) => Promise<string>;
  /** Opens a text sealed by this wallet. Throws SealError when it was not, or is damaged. */
  unseal: (blob: string) => Promise<string>;
  /**
   * Asks for the passkey now (unless a session is running) and then signs without asking for
   * `ms` from now. Ends by itself and when the page goes away. `session(0)` ends it at once:
   * call it when the steps it was for are done. Local data stays open; `forget()` closes that too.
   */
  session: (ms: number, options?: Abortable) => Promise<void>;
  /** Wipes every secret at once. The wallet still works: the next use asks for the passkey. */
  forget: () => void;
}

/**
 * Makes a new passkey on this device and the wallet that goes with it. The account does not
 * exist on the network yet: put money in it first.
 *
 * The passkey is asked again before this returns. Some apps make a passkey and then refuse to
 * use it, or give no secret; an account behind one of those could never be opened again, so it
 * must never get any money. Throws PasskeyError.
 */
export async function createPasskeyWallet(options: CreateOptions): Promise<PasskeyWallet> {
  checkSession(options.sessionMs ?? 0);
  options.onStep?.("make");
  const { prf: hint, neverGivesSecret, ...made } = await makePasskey(options);
  const { credentialId } = made;
  let passkey: SigningPasskey = { ...made, assertion: null };

  const noSecret = async () => {
    if (!options.orSmart) await discardPasskey(credentialId, options.rpId);
    return new PasskeyError("no_prf", { passkey: options.orSmart ? passkey : null });
  };
  try {
    if (neverGivesSecret) throw await noSecret();
    options.onStep?.("check");
    // The answer at creation is only a hint: several browsers leave it out, one app gives it
    // and then never answers again. The answer to a question asked now is what counts.
    const { prf, assertion } = await askPasskey({ ...options, credentialId });
    passkey = { ...passkey, assertion };
    if (!prf || (hint && !sameBytes(hint, prf))) {
      wipe(prf);
      throw await noSecret();
    }
    return walletOf(passkey, await deriveKeys(prf), options);
  } catch (error) {
    if (!(error instanceof PasskeyError) || error.reason === "no_prf") throw error;
    // The passkey is there and was not opened, so "not found" would be wrong: the browser (or
    // the app that keeps it) did not want to be asked. The caller can finish with this id.
    const reason = error.reason === "not_found" ? "blocked" : error.reason;
    throw new PasskeyError(reason, { cause: error.cause, credentialId, passkey });
  } finally {
    wipe(hint);
  }
}

/**
 * Opens the wallet of somebody who comes back. Needs nothing from an earlier visit: without
 * `credentialId` the browser lists this site's passkeys. Throws PasskeyError.
 */
export async function openPasskeyWallet(options: OpenOptions = {}): Promise<PasskeyWallet> {
  checkSession(options.sessionMs ?? 0);
  const { prf, ...answer } = await askPasskey(options);
  const passkey = { ...answer, publicKey: null };
  if (!prf) throw new PasskeyError("no_prf", { passkey });
  return walletOf(passkey, await deriveKeys(prf), options);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/** What is inside a wallet, for the other files of this package and for nobody else. */
interface Inside {
  /**
   * Signs digests for the adapters, which have to speak the language of other wallets. It is
   * not on PasskeyWallet on purpose: an app that holds a wallet cannot make it sign bytes that
   * nobody has looked at.
   */
  secret: WalletSecret;
  /** What the passkey said when it was asked. */
  passkey: SigningPasskey;
}
const insides = new WeakMap<PasskeyWallet, Inside>();

export function insideOf(wallet: PasskeyWallet): Inside {
  const inside = insides.get(wallet);
  if (!inside) throw new TypeError("This is not a wallet made by this package.");
  return inside;
}

function walletOf(
  passkey: SigningPasskey,
  keys: DerivedKeys,
  options: WalletOptions,
): PasskeyWallet {
  const { credentialId } = passkey;
  const { networkPassphrase = Networks.TESTNET, rpId, timeout, sessionMs = 0 } = options;
  const secret = holdSecret(credentialId, keys, { rpId, timeout }, sessionMs);
  const { address } = secret;

  const wallet: PasskeyWallet = {
    address,
    credentialId,
    networkPassphrase,
    async sign(tx, { signal } = {}) {
      if (tx.networkPassphrase !== networkPassphrase) {
        throw new TypeError("This wallet signs for another network. Nothing was signed.");
      }
      tx.addSignature(address, toBase64(await secret.sign(tx.hash(), signal)));
      return tx;
    },
    signAuthEntry: (entry, { validUntilLedger, signal }) =>
      authorizeEntry(
        entry,
        async (_preimage, digest) => ({
          signature: await secret.sign(digest, signal),
          publicKey: address,
        }),
        validUntilLedger,
        networkPassphrase,
        address,
      ),
    seal: async (text) => seal(text, await secret.sealKey(), address),
    unseal: async (blob) => unseal(blob, await secret.sealKey(), address),
    session: (ms, { signal } = {}) => secret.session(ms, signal),
    forget: () => secret.forget(),
  };
  insides.set(wallet, { secret, passkey });
  return Object.freeze(wallet);
}
