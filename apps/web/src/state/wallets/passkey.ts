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
import {
  parseNote,
  readSaved,
  readUnfinished,
  writeSaved,
  writeUnfinished,
  type Note,
} from "../device";
import type { PasskeyFailure, WalletRefusal } from "../machine";

/** Enough for the steps that follow: money, a number, the link and some test dollars. */
const SESSION_MS = 90_000;
/** What the next approval needs of that: a wallet that is about to close counts as closed. */
const NEEDS_MS = 15_000;
const { rpcUrl } = config.directory;

/**
 * What the browser calls the wallet in its own prompt and in the list of passkeys: "Mergen" and
 * the day it was made, in the page's language ("Mergen Dec 19", "Mergen 19 Ara"). Two wallets can
 * then be told apart in that list. It says nothing about the person.
 */
export function passkeyName(now: Date = new Date()): string {
  const language = (typeof document === "undefined" ? "" : document.documentElement.lang) || "en";
  try {
    const day = new Intl.DateTimeFormat(language, { day: "numeric", month: "short" }).format(now);
    return `Mergen ${day}`;
  } catch {
    return "Mergen";
  }
}

const load = () => import("@mergenpay/passkey");
const loadSmart = () => import("@mergenpay/passkey/smart");

let wallet: PasskeyWallet | SmartWallet | null = null;
/** When the ordinary kind closes again. */
let openUntil = 0;
/**
 * A passkey that was made and has no wallet yet: the next try goes on with it and makes no
 * second one. `signs` is true once it is known to give no secret. `restored` marks one that this
 * page did not make itself: it comes from an earlier load of the page (see `unfinishedNow`).
 */
type Unfinished = { passkey: SigningPasskey; signs: boolean; restored?: true };
let unfinished: Unfinished | null = null;

/** Keeps the unfinished passkey, here and on the device, or lets it go in both places. */
function keep(next: Unfinished | null): void {
  unfinished = next;
  // Its id and its public key, which are public. Never what it answered or was made with.
  writeUnfinished(next && { passkey: next.passkey.credentialId, key: next.passkey.publicKey });
}

/**
 * The unfinished passkey: the one of this visit, or the one that the device still knows from
 * before the page was loaded again. That one has to answer once before anything is made with
 * it, which also brings back what only an answer has.
 */
function unfinishedNow(): Unfinished | null {
  if (unfinished) return unfinished;
  const saved = readUnfinished();
  if (!saved) return null;
  const passkey = {
    credentialId: saved.passkey,
    publicKey: saved.key,
    handle: null,
    assertion: null,
  };
  return (unfinished = { passkey, signs: false, restored: true });
}

/** `unfinished`: a passkey is there and only its wallet is missing. One more try finishes it. */
type MakeFailure = PasskeyFailure | "unfinished";
type Result<T, Why = PasskeyFailure> = { ok: true; value: T } | { ok: false; reason: Why };

const REASONS: Record<PasskeyError["reason"], PasskeyFailure> = {
  cancelled: "cancelled",
  unsupported: "unsupported",
  no_prf: "unsupported",
  // The browser did not ask the person at all. Asking again after a press can work.
  blocked: "failed",
  not_found: "not_found",
  busy: "failed",
  exists: "failed",
  offline: "failed",
};

/** What stops one try and not the passkey: it was not asked, or the person closed the prompt. */
const PASSING: ReadonlySet<unknown> = new Set(["cancelled", "blocked", "busy"]);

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
  make(create: Create): Promise<Result<{ address: string }, MakeFailure>>;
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
  /** Whether the browser asks for the passkey at the next approval. */
  asks(): boolean;
  /**
   * Opens the wallet again for the steps that follow, right after a press. Null once it is
   * open, or why not. A smart wallet has nothing to open: it asks when there is something to
   * approve, and can do so now.
   */
  unlock(): Promise<PasskeyFailure | null>;
}

function opened(): PasskeyWallet | SmartWallet {
  if (!wallet) throw new Error("the wallet is not open");
  return wallet;
}

/** A smart wallet cannot sign a transaction. That is how the two are told apart. */
const isSmart = (some: PasskeyWallet | SmartWallet): some is SmartWallet => !("sign" in some);

/** Makes the ordinary kind. Null when the passkey can only sign. */
async function makeOrdinary(): Promise<PasskeyWallet | null> {
  const before = unfinishedNow();
  if (before?.signs) return null;
  const { createPasskeyWallet, openPasskeyWallet } = await load();
  try {
    return before
      ? await openPasskeyWallet({
          credentialId: before.passkey.credentialId,
          sessionMs: SESSION_MS,
        })
      : await createPasskeyWallet({ name: passkeyName(), sessionMs: SESSION_MS, orSmart: true });
  } catch (error) {
    const { passkey, reason } = error as Partial<PasskeyError>;
    const signs = reason === "no_prf";
    if (passkey) {
      // Its public key is told only once, when it is made.
      const publicKey = passkey.publicKey ?? before?.passkey.publicKey ?? null;
      keep({ passkey: { ...passkey, publicKey }, signs });
    } else if (reason === "not_found" || before?.restored) {
      // One that the person has removed since then cannot be finished any more. One from before
      // the page was loaded again gets this one try: the browser does not say whether it is
      // still there, and somebody who presses Start must not be asked for it for ever.
      keep(null);
    }
    if (signs && unfinished) return null;
    throw error;
  }
}

async function makeSmart(create: Create): Promise<SmartWallet> {
  const { createSmartWallet } = await loadSmart();
  const { passkey } = unfinished!;
  try {
    return await createSmartWallet({ name: passkeyName(), passkey, rpcUrl, send: create });
  } catch (error) {
    // A passkey that Stellar cannot check will not do next time either. Nor will one whose
    // place on Stellar somebody else has taken: the next try starts with a new passkey.
    const { reason } = error as Partial<PasskeyError>;
    if (reason === "unsupported" || reason === "not_found") keep(null);
    // To the person that is a wallet that could not be made, and trying again helps.
    if (reason === "not_found") throw new Error("the passkey's place is taken", { cause: error });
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
  async make(create) {
    try {
      wallet = (await makeOrdinary()) ?? (await makeSmart(create));
      openUntil = Date.now() + SESSION_MS;
      keep(null);
      // It has no number yet, and the next visit should know that rather than ask for one.
      await remember({ number: null, people: {} });
      return { ok: true, value: { address: wallet.address } };
    } catch (error) {
      // The passkey is made and waits: this try did not get to it, and the next one goes on.
      const waits = unfinished !== null && PASSING.has((error as Partial<PasskeyError>)?.reason);
      return { ok: false, reason: waits ? "unfinished" : reasonOf(error) };
    }
  },

  open: ({ pick = false } = {}) =>
    attempt(async () => {
      wallet = await openSaved(pick ? null : readSaved());
      openUntil = Date.now() + SESSION_MS;
      // Its wallet is there after all: an earlier try made it and never heard so.
      if (unfinishedNow()?.passkey.credentialId === wallet.credentialId) keep(null);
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

  asks: () => wallet !== null && (isSmart(wallet) || Date.now() > openUntil - NEEDS_MS),

  async unlock() {
    const result = await attempt(async () => {
      const open = opened();
      if (isSmart(open)) return;
      await open.session(SESSION_MS);
      openUntil = Date.now() + SESSION_MS;
    });
    return result.ok ? null : result.reason;
  },
};
