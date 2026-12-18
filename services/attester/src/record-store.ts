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
  /** Drawn at random for a new owner and kept while the same one holds the number. */
  mark: number;
  markSince: number; // unix ms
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
  mark: number;
  mark_since: number;
}

function toRecord(row: Row): StoredRecord {
  return {
    identifier: row.identifier,
    owner: row.owner,
    source: "demo",
    claimedAt: row.claimed_at,
    ownerSince: row.owner_since,
    mark: row.mark,
    markSince: row.mark_since,
    expiresAt: row.expires_at,
  };
}

/** In the contract the ledger draws this number. Here it is this machine's own random source. */
const drawMark = (): number => crypto.getRandomValues(new Uint32Array(1))[0]!;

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
      expires_at INTEGER NOT NULL,
      mark INTEGER NOT NULL DEFAULT 0,
      mark_since INTEGER NOT NULL DEFAULT 0
    )`);
    this.addMissingColumns();
  }

  /** A table that an earlier version made on this machine gets the two newer columns. */
  private addMissingColumns(): void {
    const columns = this.sql.exec<{ name: string }>("PRAGMA table_info(records)").toArray();
    for (const name of ["mark", "mark_since"]) {
      if (columns.some((column) => column.name === name)) continue;
      this.sql.exec(`ALTER TABLE records ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 0`);
    }
  }

  private row(identifier: string): Row | undefined {
    return this.sql
      .exec<Row>("SELECT * FROM records WHERE identifier = ?", identifier)
      .toArray()[0];
  }

  /** Writes a record as the contract would: the last owner coming back keeps their mark. */
  private write(identifier: string, owner: string, now: number, ttlMs: number): Row {
    const last = this.row(identifier);
    const same = last?.owner === owner ? last : undefined;
    this.sql.exec(
      `INSERT OR REPLACE INTO records
         (identifier, owner, source, claimed_at, owner_since, expires_at, mark, mark_since)
       VALUES (?, ?, 'demo', ?, ?, ?, ?, ?)`,
      identifier,
      owner,
      now,
      same?.owner_since ?? now,
      now + ttlMs,
      same?.mark ?? drawMark(),
      same?.mark_since ?? now,
    );
    return this.row(identifier)!;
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
    const index = candidates.findIndex((id) => (this.row(id)?.expires_at ?? 0) <= now);
    if (index < 0) return { index, record: null };
    return { index, record: toRecord(this.write(candidates[index]!, owner, now, ttlMs)) };
  }

  /**
   * Writes the sample payee record when SEED_OWNER is set (scripts/chain-setup.mjs sets it).
   * Idempotent: only writes when the record is missing or points at a different owner.
   */
  ensureSeed(identifier: string, owner: string, seededAt: number, ttlMs: number): void {
    if (this.row(identifier)?.owner !== owner) this.write(identifier, owner, seededAt, ttlMs);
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
