// Wire formats shared by the SDK, the web app and the local demo services.
// The exact strings below are what the owner key signs; keep them byte-for-byte stable.

/**
 * How the identifier was derived: "bls" with a lookup key that is kept secret, "bls-test-key"
 * with the published test key, which hides nothing. "hmac-dev" is a labelled fallback, not
 * the spec.
 */
export type IdentifierMode = "bls" | "bls-test-key" | "hmac-dev";

/** Signed requests are accepted only when ts is within this many seconds of the service clock. */
export const SIGNATURE_WINDOW_SECONDS = 120;

/** Message the owner signs (ed25519, base64) to claim a demo number. */
export function claimMessage(owner: string, ts: number): string {
  return `mergen-proto/v1/claim\n${owner}\n${ts}`;
}

/** Message the owner signs (ed25519, base64) to revoke a record. */
export function revokeMessage(identifier: string, owner: string, ts: number): string {
  return `mergen-proto/v1/revoke\n${identifier}\n${owner}\n${ts}`;
}

/**
 * A record as a lookup returns it. It never includes the number.
 * store says where the record lives: "stellar" is the directory contract on Stellar;
 * "stand-in" is the local demo store that takes the contract's place when none is configured.
 */
export type RecordView = {
  /** 64 lowercase hex characters. */
  identifier: string;
  /** G address that receives payments. */
  owner: string;
  /**
   * Who vouches for the number: an account (G...) with a key, or a contract (C...) that checks
   * what Telegram has signed. Missing when the record does not come from Stellar.
   */
  attester?: string;
  /** The same for every record of this prototype. Whose word it is says `attester`. */
  source: "demo";
  /** ISO time of this claim. */
  claimedAt: string;
  /** ISO time since this owner has held the record. */
  ownerSince: string;
  /**
   * The mark that Stellar drew for the person who holds this number (see pictures.ts). The
   * same mark means the same person, also after they moved the number to another wallet.
   */
  mark: number;
  /** ISO time since this person has held the number, whatever wallet was behind it. */
  markSince: string;
  /** ISO time the record stops resolving. */
  expiresAt: string;
  store: "stand-in" | "stellar";
  identifierMode: IdentifierMode;
};

export type LookupResponse =
  | { status: "found"; record: RecordView }
  | { status: "none" }
  | { status: "expired"; expiredAt: string }
  /** Trusted records disagree. Only the contract can answer this; the stand-in store cannot. */
  | { status: "conflict" }
  | { status: "rate_limited"; retryAfter: number };

export type ClaimRequest = { owner: string; ts: number; sig: string };
export type ClaimResponse = { number: string; record: RecordView };

export type RevokeRequest = { identifier: string; owner: string; ts: number; sig: string };
export type RevokeResponse = { revoked: true; identifier: string; revokedAt: string };

export type LookupRequest = { number: string };

export type KeyResponse = { keyVersion: number; publicKey: string; testKey: boolean };
export type EvaluateRequest = { keyVersion: number; blinded: string };
export type EvaluateResponse = { evaluated: string };

export type ErrorBody = { error: string; retryAfter?: number };

/** True for a 64-character lowercase hex identifier. */
export function isIdentifier(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}
