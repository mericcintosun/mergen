import { DurableObject } from "cloudflare:workers";

/**
 * RecordStore: a SQLite-backed Durable Object that STANDS IN for the directory contract.
 *
 * Records normally live in the directory contract on Stellar testnet (see chain.ts). This
 * store is the fallback for running without it: when no contract is configured, the record
 * (identifier -> owner) lives here, in one local Durable Object instance run by `wrangler dev`.
 * Nothing in this store is on Stellar. Every record view from it says `store: "stand-in"`.
 *
 * The table is keyed by the record identifier (64 hex). It never holds a phone number.
 */

export interface StoredRecord {
  identifier: string;
  owner: string;
  source: "demo";
  claimedAt: number; // unix ms
  ownerSince: number; // unix ms
  expiresAt: number; // unix ms
}

export type GetResult =
  | { status: "found"; record: StoredRecord }
  | { status: "expired"; expiredAt: number }
  | { status: "none" };

export type RevokeResult =
  { ok: true; revokedAt: number } | { ok: false; error: "not_found" | "not_owner" };

interface Row extends Record<string, SqlStorageValue> {
  identifier: string;
  owner: string;
  source: string;
  claimed_at: number;
  owner_since: number;
  expires_at: number;
}

function toRecord(row: Row): StoredRecord {
  return {
    identifier: row.identifier,
    owner: row.owner,
    source: "demo",
    claimedAt: row.claimed_at,
    ownerSince: row.owner_since,
    expiresAt: row.expires_at,
  };
}

export class RecordStore extends DurableObject<Env> {
  private readonly sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS records (
      identifier TEXT PRIMARY KEY,
      owner TEXT NOT NULL,
      source TEXT NOT NULL,
      claimed_at INTEGER NOT NULL,
      owner_since INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    )`);
  }

  private row(identifier: string): Row | undefined {
    return this.sql
      .exec<Row>("SELECT * FROM records WHERE identifier = ?", identifier)
      .toArray()[0];
  }

  /**
   * Claims the first identifier in `candidates` that has no live record.
   * Runs inside the Durable Object, so two claims can never take the same identifier.
   * Returns the index of the chosen candidate, or -1 when every candidate is live.
   */
  claim(
    candidates: string[],
    owner: string,
    now: number,
    ttlMs: number,
  ): { index: number; record: StoredRecord | null } {
    for (let i = 0; i < candidates.length; i++) {
      const identifier = candidates[i]!;
      const existing = this.row(identifier);
      if (existing && existing.expires_at > now) continue;
      this.sql.exec(
        `INSERT OR REPLACE INTO records (identifier, owner, source, claimed_at, owner_since, expires_at)
         VALUES (?, ?, 'demo', ?, ?, ?)`,
        identifier,
        owner,
        now,
        now,
        now + ttlMs,
      );
      return { index: i, record: toRecord(this.row(identifier)!) };
    }
    return { index: -1, record: null };
  }

  /**
   * Writes the sample payee record when SEED_OWNER is set (scripts/chain-setup.mjs sets it).
   * Idempotent: only writes when the record is missing or points at a different owner.
   */
  ensureSeed(identifier: string, owner: string, seededAt: number, ttlMs: number): void {
    const existing = this.row(identifier);
    if (existing && existing.owner === owner) return;
    this.sql.exec(
      `INSERT OR REPLACE INTO records (identifier, owner, source, claimed_at, owner_since, expires_at)
       VALUES (?, ?, 'demo', ?, ?, ?)`,
      identifier,
      owner,
      seededAt,
      seededAt,
      seededAt + ttlMs,
    );
  }

  get(identifier: string, now: number): GetResult {
    const row = this.row(identifier);
    if (!row) return { status: "none" };
    if (row.expires_at <= now) return { status: "expired", expiredAt: row.expires_at };
    return { status: "found", record: toRecord(row) };
  }

  /** Removes the record. Only the current owner may revoke (the Worker checks the signature first). */
  revoke(identifier: string, owner: string, now: number): RevokeResult {
    const row = this.row(identifier);
    if (!row) return { ok: false, error: "not_found" };
    if (row.owner !== owner) return { ok: false, error: "not_owner" };
    this.sql.exec("DELETE FROM records WHERE identifier = ?", identifier);
    return { ok: true, revokedAt: now };
  }
}
