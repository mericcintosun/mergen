import { Hono } from "hono";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { claimMessage, revokeMessage, type LookupKey } from "@mergen/core";
import { toRecordView } from "@mergen/sdk";
import { z } from "zod";
import { canSign, chainInfo, chainOf, readChain, signVoucher, type Chain } from "./chain";
import { clientKey, WindowLimiter } from "./limits";
import { deriveIdentifier, modeOfKey, standInMode, type IdentifierMode } from "./derive";
import type { RecordStore, StoredRecord } from "./record-store";
import { lookupKeyOf, networkOf, type Settings } from "./settings";

/**
 * Demo-number service for the Mergen prototype.
 *
 * - Hands out fictional demo numbers (+44 7700 900 000-999, skipping the sample payee 900 100).
 * - Answers lookups by number (server path) and by identifier (blind path).
 *
 * Records live in one of two places, chosen by configuration (see chain.ts):
 *
 * - On Stellar, in the directory contract. On the test network this service signs a voucher
 *   that lets one owner register one demo number, and the owner's wallet sends the
 *   transaction. Unlinking is the owner's own transaction and does not pass through here.
 * - In a local record store that stands in for the contract (a Durable Object). Claim and
 *   revoke requests are signed by the owner's Stellar key and handled here.
 *
 * On the main network it only answers lookups: it holds no key, hands out no numbers and has
 * no stand-in store (see settings.ts).
 *
 * This service never logs a request URL, a body, a number or an identifier.
 */

type AppEnv = { Bindings: Settings };

const DEMO_PREFIX = "+447700900";
const SAMPLE_SLOT = 100;
const SAMPLE_TTL_MS = 90 * 24 * 3600 * 1000;
const MAX_CLOCK_SKEW_S = 120;
/**
 * How many demo numbers a voucher request asks Stellar about before it reports the pool as
 * full: one first, which is enough while the pool is mostly free, then more and more at once.
 * With nine numbers in ten taken, 48 tries still find a free one more than 99 times in 100.
 */
const VOUCHER_BATCHES = [1, 7, 16, 24];
const UNAVAILABLE = { error: "unavailable", status: "unavailable" } as const;
const E164 = /^\+[1-9][0-9]{6,14}$/;
const HEX64 = /^[0-9a-f]{64}$/;

// Stand-in limits (in-memory, per isolate). See limits.ts.
const claimLimit = new WindowLimiter(30, 3600_000);
/** One owner needs one number at a time; a few more leave room for trying again. */
const ownerLimit = new WindowLimiter(10, 3600_000);
/** Everyone together: a pool of 999 numbers that last 24 hours must not go within the hour. */
const poolLimit = new WindowLimiter(240, 3600_000);
const lookupLimit = new WindowLimiter(120, 60_000);
const fundLimit = new WindowLimiter(10, 3600_000);

const COMMON_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
};

const ownerSchema = z.string().refine((s) => StrKey.isValidEd25519PublicKey(s));
const claimBody = z.object({ owner: ownerSchema, ts: z.number().int(), sig: z.string().min(1) });
const revokeBody = z.object({
  identifier: z.string().regex(HEX64),
  owner: ownerSchema,
  ts: z.number().int(),
  sig: z.string().min(1),
});
const voucherBody = z.object({ owner: ownerSchema });
const lookupBody = z.object({ number: z.string() });
const fundBody = z.object({ address: ownerSchema });

function store(env: Env): DurableObjectStub<RecordStore> {
  // One instance holds every record, so pool picks and revokes are atomic.
  return env.RECORDS.get(env.RECORDS.idFromName("records"));
}

function demoNumber(slot: number): string {
  return DEMO_PREFIX + String(slot).padStart(3, "0");
}

// Identifiers of the fictional demo slots are deterministic, so they are cached per isolate,
// apart for every lookup key.
const slotIds = new WeakMap<LookupKey, Map<string, string>>();
function slotIdentifier(slot: number, mode: IdentifierMode, key: LookupKey): string {
  let ids = slotIds.get(key);
  if (!ids) slotIds.set(key, (ids = new Map()));
  const name = `${mode}:${slot}`;
  let id = ids.get(name);
  if (!id) ids.set(name, (id = deriveIdentifier(demoNumber(slot), mode, key)));
  return id;
}

/** Records on Stellar always use the BLS identifier, whatever IDENTIFIER_MODE says. */
function modeFor(env: Settings, chain: Chain | null, key: LookupKey): IdentifierMode {
  return chain ? modeOfKey(key) : standInMode(env, key);
}

/** The stand-in store exists only for development on the test network, without a contract. */
function hasStandIn(env: Settings): boolean {
  return networkOf(env) === "testnet" && chainOf(env) === null;
}

function ttlMs(env: Env): number {
  const hours = Number(env.DEMO_TTL_HOURS);
  return (Number.isFinite(hours) && hours > 0 ? hours : 24) * 3600 * 1000;
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function view(env: Settings, key: LookupKey, r: StoredRecord) {
  return {
    identifier: r.identifier,
    owner: r.owner,
    source: r.source,
    claimedAt: iso(r.claimedAt),
    ownerSince: iso(r.ownerSince),
    expiresAt: iso(r.expiresAt),
    store: "stand-in" as const,
    identifierMode: standInMode(env, key),
  };
}

function base64ToBytes(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/**
 * Checks an ed25519 signature by `owner` over `message` (UTF-8 bytes).
 * Accepts the raw-message signature (Keypair.sign) and, for wallets that sign with the
 * SEP-53 message prefix, Keypair.signMessage.
 */
function signatureOk(owner: string, message: string, sigB64: string, ts: number): boolean {
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > MAX_CLOCK_SKEW_S) return false;
  const sig = base64ToBytes(sigB64);
  if (!sig || sig.length !== 64) return false;
  try {
    const kp = Keypair.fromPublicKey(owner);
    const bytes = new TextEncoder().encode(message);
    return kp.verify(bytes, sig) || kp.verifyMessage(bytes, sig);
  } catch {
    return false;
  }
}

async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

// The sample payee is written once per isolate when SEED_OWNER is set.
let seededFor: string | null = null;
async function ensureSample(env: Settings, key: LookupKey): Promise<void> {
  const owner = env.SEED_OWNER;
  if (!owner || !StrKey.isValidEd25519PublicKey(owner) || seededFor === owner) return;
  const at = Date.parse(env.SEED_AT ?? "");
  const seededAt = Number.isFinite(at) ? at : Date.now();
  await store(env).ensureSeed(
    slotIdentifier(SAMPLE_SLOT, standInMode(env, key), key),
    owner,
    seededAt,
    SAMPLE_TTL_MS,
  );
  seededFor = owner;
}

function randomSlots(count: number): number[] {
  const picked = new Set<number>();
  const buf = new Uint32Array(count * 4);
  crypto.getRandomValues(buf);
  for (const n of buf) {
    const slot = n % 1000;
    if (slot !== SAMPLE_SLOT) picked.add(slot);
    if (picked.size === count) break;
  }
  return [...picked];
}

const app = new Hono<AppEnv>();

// CORS and no-store on every response, errors included. No logging middleware on purpose.
app.use(async (c, next) => {
  if (c.req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...COMMON_HEADERS,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "600",
      },
    });
  }
  await next();
  for (const [k, v] of Object.entries(COMMON_HEADERS)) c.res.headers.set(k, v);
});

app.notFound((c) => c.json({ error: "not_found" }, 404));
// Never logs the error: it may carry request data.
app.onError((_err, c) => c.json(UNAVAILABLE, 503));

app.get("/health", (c) => {
  const key = lookupKeyOf(c.env);
  const chain = chainOf(c.env);
  const network = networkOf(c.env);
  if (!key || (network === "mainnet" && !chain)) return c.json(UNAVAILABLE, 503);
  const { keyVersion } = key;
  return c.json({ ok: true, service: "attester", network, keyVersion, ...chainInfo(chain) });
});

// Records on Stellar: signs the permission for `owner` to register one free demo number.
// No proof of the owner's key is asked for here, because the contract asks for it: the
// voucher is useless to anyone who cannot also sign as `owner`.
app.post("/v1/demo/voucher", async (c) => {
  const chain = chainOf(c.env);
  if (!canSign(chain)) return c.json({ error: "not_found" }, 404);
  const key = lookupKeyOf(c.env);
  if (!key) return c.json(UNAVAILABLE, 503);
  const parsed = voucherBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success) return c.json({ error: "invalid_request" }, 400);

  const { owner } = parsed.data;
  const wait =
    claimLimit.take(clientKey(c.req.raw.headers)) ||
    ownerLimit.take(owner) ||
    poolLimit.take("everyone");
  if (wait) return c.json({ error: "rate_limited", retryAfter: wait }, 429);

  const free = await freeSlot(chain, key);
  if (free === "unavailable") return c.json(UNAVAILABLE, 503);
  if (free === null) return c.json({ error: "pool_exhausted" }, 409);

  const issuedAt = Math.floor(Date.now() / 1000);
  const voucher = await signVoucher(chain, {
    identifier: slotIdentifier(free, modeOfKey(key), key),
    owner,
    issuedAt,
    expiresAt: issuedAt + Math.floor(ttlMs(c.env) / 1000),
  });
  if (!voucher) return c.json(UNAVAILABLE, 503);
  return c.json({ number: demoNumber(free), voucher }, 201);
});

/** A random demo number with no live record in the contract, or null when none was found. */
async function freeSlot(chain: Chain, key: LookupKey): Promise<number | null | "unavailable"> {
  const slots = randomSlots(VOUCHER_BATCHES.reduce((a, b) => a + b, 0));
  for (const size of VOUCHER_BATCHES) {
    const batch = slots.splice(0, size);
    const reads = await Promise.all(
      batch.map((slot) => readChain(chain, slotIdentifier(slot, modeOfKey(key), key))),
    );
    const free = reads.findIndex((read) => read.status === "none" || read.status === "expired");
    if (free >= 0) return batch[free]!;
    if (reads.some((read) => read.status === "unavailable")) return "unavailable";
  }
  return null;
}

// Stand-in store only. With records on Stellar, linking goes through /v1/demo/voucher.
app.post("/v1/demo/claim", async (c) => {
  if (!hasStandIn(c.env)) return c.json({ error: "not_found" }, 404);
  const key = lookupKeyOf(c.env);
  if (!key) return c.json(UNAVAILABLE, 503);
  const parsed = claimBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
  const { owner, ts, sig } = parsed.data;

  const wait = claimLimit.take(clientKey(c.req.raw.headers));
  if (wait) return c.json({ error: "rate_limited", retryAfter: wait }, 429);

  if (!signatureOk(owner, claimMessage(owner, ts), sig, ts)) {
    return c.json({ error: "bad_signature" }, 401);
  }

  await ensureSample(c.env, key);
  const now = Date.now();
  // Up to three batches of random free slots; a slot is free when it has no live record.
  for (let attempt = 0; attempt < 3; attempt++) {
    const slots = randomSlots(24);
    const ids = slots.map((s) => slotIdentifier(s, standInMode(c.env, key), key));
    const { index, record } = await store(c.env).claim(ids, owner, now, ttlMs(c.env));
    if (index >= 0 && record) {
      return c.json({ number: demoNumber(slots[index]!), record: view(c.env, key, record) }, 201);
    }
  }
  return c.json({ error: "pool_exhausted" }, 409);
});

// Stand-in store only. With records on Stellar, the owner unlinks with their own transaction.
app.post("/v1/demo/revoke", async (c) => {
  if (!hasStandIn(c.env)) return c.json({ error: "not_found" }, 404);
  const parsed = revokeBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
  const { identifier, owner, ts, sig } = parsed.data;

  if (!signatureOk(owner, revokeMessage(identifier, owner, ts), sig, ts)) {
    return c.json({ error: "bad_signature" }, 401);
  }
  const result = await store(c.env).revoke(identifier, owner, Date.now());
  if (!result.ok) return c.json({ error: result.error }, result.error === "not_owner" ? 403 : 404);
  return c.json({ revoked: true, identifier, revokedAt: iso(result.revokedAt) });
});

type Lookup = { code: 200 | 503; body: Record<string, unknown> };

async function lookupByIdentifier(
  env: Settings,
  identifier: string,
  key: LookupKey,
): Promise<Lookup> {
  const chain = chainOf(env);
  if (chain) {
    const read = await readChain(chain, identifier);
    switch (read.status) {
      case "found":
        return {
          code: 200,
          body: { status: "found", record: toRecordView(identifier, read.record) },
        };
      case "expired":
        return { code: 200, body: { status: "expired", expiredAt: iso(read.expiredAt * 1000) } };
      case "none":
        return { code: 200, body: { status: "none" } };
      case "conflict":
        return { code: 200, body: { status: "conflict" } };
      default:
        return { code: 503, body: UNAVAILABLE };
    }
  }

  // The main network has no stand-in: without the contract there is no answer.
  if (!hasStandIn(env)) return { code: 503, body: UNAVAILABLE };
  await ensureSample(env, key);
  const r = await store(env).get(identifier, Date.now());
  if (r.status === "found") {
    return { code: 200, body: { status: "found", record: view(env, key, r.record) } };
  }
  if (r.status === "expired") {
    return { code: 200, body: { status: "expired", expiredAt: iso(r.expiredAt) } };
  }
  return { code: 200, body: { status: "none" } };
}

// Server path: the number arrives in the POST body, so this service sees it. It is not logged or stored.
app.post("/v1/lookup", async (c) => {
  const parsed = lookupBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success || !E164.test(parsed.data.number)) {
    return c.json({ error: "invalid_number" }, 400);
  }
  const wait = lookupLimit.take(clientKey(c.req.raw.headers));
  if (wait) return c.json({ status: "rate_limited", error: "rate_limited", retryAfter: wait }, 429);

  const key = lookupKeyOf(c.env);
  if (!key) return c.json(UNAVAILABLE, 503);
  const mode = modeFor(c.env, chainOf(c.env), key);
  const { code, body } = await lookupByIdentifier(
    c.env,
    deriveIdentifier(parsed.data.number, mode, key),
    key,
  );
  return c.json(body, code);
});

// Blind path: only the identifier arrives; the record never includes the number.
app.get("/v1/records/:identifier", async (c) => {
  const identifier = c.req.param("identifier");
  if (!HEX64.test(identifier)) return c.json({ error: "invalid_identifier" }, 400);
  const wait = lookupLimit.take(clientKey(c.req.raw.headers));
  if (wait) return c.json({ status: "rate_limited", error: "rate_limited", retryAfter: wait }, 429);

  const key = lookupKeyOf(c.env);
  if (!key) return c.json(UNAVAILABLE, 503);
  const { code, body } = await lookupByIdentifier(c.env, identifier, key);
  return c.json(body, code);
});

// Friendbot proxy, for browsers that cannot reach Friendbot directly. Test network only: there
// is no free money on the main one.
app.post("/v1/dev/fund", async (c) => {
  if (networkOf(c.env) === "mainnet" || !c.env.FRIENDBOT_URL) {
    return c.json({ error: "not_found" }, 404);
  }
  const parsed = fundBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
  const wait = fundLimit.take(clientKey(c.req.raw.headers));
  if (wait) return c.json({ error: "rate_limited", retryAfter: wait }, 429);
  try {
    const url = new URL(c.env.FRIENDBOT_URL);
    url.searchParams.set("addr", parsed.data.address);
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return c.json({ error: "friendbot_failed" }, 502);
    const body = (await res.json()) as { hash?: unknown };
    if (typeof body.hash !== "string") return c.json({ error: "friendbot_failed" }, 502);
    return c.json({ funded: true, hash: body.hash });
  } catch {
    return c.json({ error: "friendbot_failed" }, 502);
  }
});

export default app;
