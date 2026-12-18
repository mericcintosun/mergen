/**
 * The wallet that is made here and opens with the person's passkey (@mergenpay/passkey). One per
 * page: it is held in this module, like the test wallets, and never in the app's state.
 *
 * Two kinds, and the person never has to know which one they have:
 * - An ordinary account, when the passkey gives a secret. It holds none while nothing is being
 *   approved, except for a short while after it was made or opened, so that the steps right
 *   after it do not ask for the fingerprint again.
 * - A smart wallet (a contract account), when the passkey can only sign. It asks every time, and
 *   our test wallet sends its transactions: see effects/smart.ts.
 *
 * The code for either is downloaded the first time it is needed.
 */
import type { PasskeyError, PasskeyWallet, SigningPasskey } from "@mergenpay/passkey";
import type { SmartWallet } from "@mergenpay/passkey/smart";
import type { Transaction, xdr } from "@stellar/stellar-sdk";
import { config } from "@/lib/config";
import { parseNote, readSaved, writeSaved, type Note } from "../device";
import type { PasskeyFailure, WalletRefusal } from "../machine";

/** Enough for the steps that follow: money, a number, the link and some test dollars. */
const SESSION_MS = 90_000;
/** What the browser calls the wallet in its own prompt and in the list of passkeys. */
const NAME = "Mergen";
const { rpcUrl } = config.directory;

const load = () => import("@mergenpay/passkey");
const loadSmart = () => import("@mergenpay/passkey/smart");

let wallet: PasskeyWallet | SmartWallet | null = null;
/**
 * A passkey that was made and has no wallet yet: the next try goes on with it and makes no
 * second one. `signs` is true once it is known to give no secret.
 */
let unfinished: { passkey: SigningPasskey; signs: boolean } | null = null;

type Result<T> = { ok: true; value: T } | { ok: false; reason: PasskeyFailure };

const REASONS: Record<PasskeyError["reason"], PasskeyFailure> = {
  cancelled: "cancelled",
  unsupported: "unsupported",
  no_prf: "unsupported",
  blocked: "unsupported",
  not_found: "not_found",
  busy: "failed",
  exists: "failed",
  offline: "failed",
};

function reasonOf(error: unknown): PasskeyFailure {
  const reason = (error as Partial<PasskeyError> | null)?.reason;
  return (reason && REASONS[reason]) ?? "failed";
}

async function attempt<T>(work: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
}

/** Sends the call that creates a smart wallet, and resolves once Stellar has it. */
export type Create = (creation: xdr.Operation, address: string) => Promise<unknown>;

/** What the app asks of this module. Tests pass a fake. */
export interface PasskeyKit {
  /** Makes a wallet. `create` is needed only when it has to be a smart wallet. */
  make(create: Create): Promise<Result<{ address: string }>>;
  /**
   * Opens a wallet: the one that was made on this device or, with `pick`, one that the person
   * picks from the browser's own list. `note` is what it was told to remember, or null when
   * nothing on this device says.
   */
  open(options?: { pick?: boolean }): Promise<Result<{ address: string; note: Note | null }>>;
  /** Seals the note and keeps it on this device. */
  remember(note: Note): Promise<void>;
  /** Asks for the passkey and signs. Null once signed, or why not. Not for a smart wallet. */
  sign(tx: Transaction): Promise<WalletRefusal | null>;
  signAuthEntry(
    entry: xdr.SorobanAuthorizationEntry,
    validUntilLedger: number,
  ): Promise<xdr.SorobanAuthorizationEntry>;
}

function opened(): PasskeyWallet | SmartWallet {
  if (!wallet) throw new Error("the wallet is not open");
  return wallet;
}

/** A smart wallet cannot sign a transaction. That is how the two are told apart. */
const isSmart = (some: PasskeyWallet | SmartWallet): some is SmartWallet => !("sign" in some);

/** Makes the ordinary kind. Null when the passkey can only sign. */
async function makeOrdinary(): Promise<PasskeyWallet | null> {
  if (unfinished?.signs) return null;
  const { createPasskeyWallet, openPasskeyWallet } = await load();
  try {
    return unfinished
      ? await openPasskeyWallet({
          credentialId: unfinished.passkey.credentialId,
          sessionMs: SESSION_MS,
        })
      : await createPasskeyWallet({ name: NAME, sessionMs: SESSION_MS, orSmart: true });
  } catch (error) {
    const { passkey, reason } = error as Partial<PasskeyError>;
    const signs = reason === "no_prf";
    if (passkey) {
      // Its public key is told only once, when it is made.
      const publicKey = passkey.publicKey ?? unfinished?.passkey.publicKey ?? null;
      unfinished = { passkey: { ...passkey, publicKey }, signs };
    } else if (reason === "not_found") {
      // One that the person has removed since then cannot be finished any more.
      unfinished = null;
    }
    if (signs && unfinished) return null;
    throw error;
  }
}

async function makeSmart(create: Create): Promise<SmartWallet> {
  const { createSmartWallet } = await loadSmart();
  const { passkey } = unfinished!;
  try {
    return await createSmartWallet({ name: NAME, passkey, rpcUrl, send: create });
  } catch (error) {
    // A passkey that Stellar cannot check will not do next time either.
    if ((error as Partial<PasskeyError>).reason === "unsupported") unfinished = null;
    throw error;
  }
}

/** Opens the wallet that this device knows of, or whichever the person picks. */
async function openSaved(saved: ReturnType<typeof readSaved>) {
  if (saved && !saved.smart) {
    const { openPasskeyWallet } = await load();
    return openPasskeyWallet({ credentialId: saved.passkey, sessionMs: SESSION_MS });
  }
  const { openEitherWallet, openSmartWallet } = await loadSmart();
  return saved
    ? openSmartWallet({ credentialId: saved.passkey, rpcUrl })
    : openEitherWallet({ rpcUrl, sessionMs: SESSION_MS });
}

/** What a wallet remembers, unsealed. Null when this device has nothing that it can open. */
async function noteOf(open: PasskeyWallet | SmartWallet): Promise<Note | null> {
  const saved = readSaved();
  if (saved?.passkey !== open.credentialId || !saved.sealed) return null;
  const text = await open.unseal(saved.sealed).catch(() => null);
  return text === null ? null : parseNote(text);
}

async function remember(note: Note): Promise<void> {
  const open = opened();
  const smart = isSmart(open);
  const sealed =
    smart && !open.canSeal ? null : await open.seal(JSON.stringify(note)).catch(() => null);
  writeSaved(open.credentialId, sealed, smart);
}

export const passkeyKit: PasskeyKit = {
  make: (create) =>
    attempt(async () => {
      wallet = (await makeOrdinary()) ?? (await makeSmart(create));
      unfinished = null;
      // It has no number yet, and the next visit should know that rather than ask for one.
      await remember({ number: null, people: {} });
      return { address: wallet.address };
    }),

  open: ({ pick = false } = {}) =>
    attempt(async () => {
      wallet = await openSaved(pick ? null : readSaved());
      const note = await noteOf(wallet);
      // Nothing that can be opened is here, so at least the next visit knows which passkey it is.
      if (!note) writeSaved(wallet.credentialId, null, isSmart(wallet));
      return { address: wallet.address, note };
    }),

  remember,

  async sign(tx) {
    const result = await attempt(async () => {
      const open = opened();
      if (isSmart(open)) throw new Error("a smart wallet approves, and sends nothing itself");
      return open.sign(tx);
    });
    if (result.ok) return null;
    return result.reason === "cancelled" ? "cancelled" : "wallet_failed";
  },

  signAuthEntry: (entry, validUntilLedger) => opened().signAuthEntry(entry, { validUntilLedger }),
};
