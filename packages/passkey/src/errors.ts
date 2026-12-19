import type { Assertion, NewPasskey } from "./ceremony";

/**
 * Why a passkey did not answer. Browsers give one and the same error for several of these on
 * purpose, so that a site cannot find out which passkeys a person has. "cancelled",
 * "not_found" and "blocked" are therefore the best reading of what the browser said, good
 * enough to choose the next screen and not a fact about the person.
 */
export type PasskeyErrorReason =
  /** The person closed the prompt, let it time out, or was not recognised. */
  | "cancelled"
  /** This browser or device has no passkeys that ask for the person. */
  | "unsupported"
  /**
   * There is a passkey, but the app that keeps it gives no secret to make a wallet from.
   * Offer another kind of wallet: asking again will not help.
   */
  | "no_prf"
  /**
   * This site has no passkey here, or the one that was asked for is gone. For a smart wallet:
   * the passkey has no wallet on Stellar, or a contract that is not its wallet is in its place.
   */
  | "not_found"
  /**
   * The browser refused without asking the person: the page was not in front, it is not on a
   * secure address, or it is inside another page that does not allow it.
   */
  | "blocked"
  /** Another passkey prompt is still open. There can be one at a time. */
  | "busy"
  /** One of the passkeys named in `exclude` is on this device already. Open that one. */
  | "exists"
  /** Stellar could not be asked. Only a smart wallet needs it, to be made and to be opened. */
  | "offline";

const MESSAGES: Record<PasskeyErrorReason, string> = {
  cancelled: "The passkey prompt was closed or timed out.",
  unsupported: "This browser or device has no passkeys.",
  no_prf: "This passkey gives no secret (WebAuthn PRF), so it cannot open a wallet.",
  not_found: "No passkey for this site was found here.",
  blocked: "The browser refused to ask for a passkey.",
  busy: "Another passkey prompt is still open.",
  exists: "This device already has one of these passkeys.",
  offline: "Stellar could not be reached.",
};

/**
 * A passkey that can sign. `createSmartWallet` and `openSmartWallet` take it as it is, so that
 * nobody is asked again for what they have just said.
 */
export type SigningPasskey = Pick<NewPasskey, "credentialId" | "handle"> & {
  /** Known only for a passkey that was made in this visit. */
  publicKey: NewPasskey["publicKey"];
  /** What it signed last, or null when it was not asked yet. */
  assertion: Assertion | null;
};

/** Nothing was signed, and no wallet was made or opened. `reason` is safe to branch on. */
export class PasskeyError extends Error {
  override readonly name = "PasskeyError";
  readonly reason: PasskeyErrorReason;
  /**
   * Set when a new passkey was made and only the check after it is missing: the person closed
   * the second prompt, or the browser wants another press on the page before it asks again.
   * Show a button that calls `openPasskeyWallet({ credentialId })`. A second
   * `createPasskeyWallet` would leave an unused passkey in the person's list.
   */
  readonly credentialId: string | null;
  /**
   * Set when a passkey was made, or has answered, and there is no wallet of this kind for it.
   * With "no_prf" it still makes or opens a smart wallet (@mergenpay/passkey/smart).
   */
  readonly passkey: SigningPasskey | null;

  constructor(
    reason: PasskeyErrorReason,
    options: {
      cause?: unknown;
      credentialId?: string | null;
      passkey?: SigningPasskey | null;
    } = {},
  ) {
    super(MESSAGES[reason], { cause: options.cause });
    this.reason = reason;
    this.credentialId = options.credentialId ?? null;
    this.passkey = options.passkey ?? null;
  }
}
