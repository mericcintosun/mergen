import { claimMessage, revokeMessage, type LookupKey } from "@mergenpay/core";
import { Hono } from "hono";
import { z } from "zod";
import { canSign, chainOf, readChain, signVoucher, type Chain } from "../chain";
import { demoNumber, demoTtlMs, randomSlots, slotIdentifier, slotOf } from "../demo-numbers";
import { modeOfKey, standInMode } from "../derive";
import {
  accountSchema,
  INVALID_REQUEST,
  iso,
  NOT_FOUND,
  ownerSchema,
  rateLimited,
  readJson,
  UNAVAILABLE,
  unixNow,
  type AppEnv,
} from "../http";
import { clientKey, WindowLimiter } from "@mergenpay/limits";
import { lookupKeyOf, networkOf } from "../settings";
import { ensureSample, hasStandIn, signatureOk, standIn, standInView } from "../stand-in";

/** Made-up numbers for trying things out, and free test money. Test network only. */

/**
 * How many demo numbers a voucher request asks Stellar about before it reports the pool as
 * full: one first, which is enough while the pool is mostly free, then more and more at once.
 * With nine numbers in ten taken, 48 tries still find a free one more than 99 times in 100.
 */
const VOUCHER_BATCHES = [1, 7, 16, 24];

// Stand-in limits, in memory and per running copy. See limits.ts.
let claims = { max: 0, limit: new WindowLimiter(0, 0) };
/** Made-up numbers for one client in an hour: what the host says, or 30 when that is no count. */
function claimLimit({ DEMO_NUMBERS_PER_HOUR: said }: Env): WindowLimiter {
  const max = /^[1-9]\d{0,3}$/.test(said) ? Number(said) : 30;
  if (claims.max !== max) claims = { max, limit: new WindowLimiter(max, 3600_000) };
  return claims.limit;
}
/** One owner needs one number at a time; a few more leave room for trying again. */
const ownerLimit = new WindowLimiter(10, 3600_000);
/** Everyone together: the pool has 999 numbers, and each stays linked for a week. */
const poolLimit = new WindowLimiter(120, 3600_000);
const fundLimit = new WindowLimiter(10, 3600_000);

const voucherBody = z.object({ owner: ownerSchema, number: z.string().optional() });
const claimBody = z.object({ owner: accountSchema, ts: z.number().int(), sig: z.string().min(1) });
const revokeBody = z.object({
  identifier: z.string().regex(/^[0-9a-f]{64}$/),
  owner: accountSchema,
  ts: z.number().int(),
  sig: z.string().min(1),
});
const fundBody = z.object({ address: accountSchema });

export const demoRoutes = new Hono<AppEnv>();

// Signs the permission for `owner` to register one demo number: a free one, or the one they
// ask for by name, so that somebody who unlinked a number can have the same one back.
// No proof of the owner's key is asked for here, because the contract asks for it: the
// voucher is useless to anyone who cannot also sign as `owner`.
demoRoutes.post("/v1/demo/voucher", async (c) => {
  const chain = chainOf(c.env);
  if (!canSign(chain)) return c.json(NOT_FOUND, 404);
  const key = lookupKeyOf(c.env);
  if (!key) return c.json(UNAVAILABLE, 503);
  const parsed = voucherBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success) return c.json(INVALID_REQUEST, 400);

  const { owner, number } = parsed.data;
  const wanted = number === undefined ? null : slotOf(number);
  if (number !== undefined && wanted === null) return c.json({ error: "not_a_demo_number" }, 400);

  const wait =
    claimLimit(c.env).take(clientKey(c.req.raw.headers)) ||
    ownerLimit.take(owner) ||
    poolLimit.take("everyone");
  if (wait) return c.json(rateLimited(wait), 429);

  const slot =
    wanted === null ? await freeSlot(chain, key) : await slotFor(chain, key, wanted, owner);
  if (slot === "unavailable") return c.json(UNAVAILABLE, 503);
  if (slot === "taken") return c.json({ error: "taken" }, 409);
  if (slot === null) return c.json({ error: "pool_exhausted" }, 409);

  const issuedAt = unixNow();
  const voucher = await signVoucher(chain, {
    identifier: slotIdentifier(slot, modeOfKey(key), key),
    owner,
    issuedAt,
    expiresAt: issuedAt + Math.floor(demoTtlMs(c.env) / 1000),
  });
  if (!voucher) return c.json(UNAVAILABLE, 503);
  return c.json({ number: demoNumber(slot), voucher }, 201);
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

/** The slot that was asked for, when it is free or already this owner's (then it is renewed). */
async function slotFor(
  chain: Chain,
  key: LookupKey,
  slot: number,
  owner: string,
): Promise<number | "taken" | "unavailable"> {
  const read = await readChain(chain, slotIdentifier(slot, modeOfKey(key), key));
  if (read.status === "unavailable") return "unavailable";
  if (read.status === "none" || read.status === "expired") return slot;
  return read.status === "found" && read.record.owner === owner ? slot : "taken";
}

// Stand-in store only. With records on Stellar, linking goes through /v1/demo/voucher.
demoRoutes.post("/v1/demo/claim", async (c) => {
  if (!hasStandIn(c.env)) return c.json(NOT_FOUND, 404);
  const key = lookupKeyOf(c.env);
  if (!key) return c.json(UNAVAILABLE, 503);
  const parsed = claimBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success) return c.json(INVALID_REQUEST, 400);
  const { owner, ts, sig } = parsed.data;

  const wait = claimLimit(c.env).take(clientKey(c.req.raw.headers));
  if (wait) return c.json(rateLimited(wait), 429);

  if (!signatureOk(owner, claimMessage(owner, ts), sig, ts)) {
    return c.json({ error: "bad_signature" }, 401);
  }

  await ensureSample(c.env, key);
  const now = Date.now();
  // Up to three batches of random slots; a slot is free when it has no live record.
  for (let attempt = 0; attempt < 3; attempt++) {
    const slots = randomSlots(24);
    const ids = slots.map((slot) => slotIdentifier(slot, standInMode(c.env, key), key));
    const { index, record } = await standIn(c.env).claim(ids, owner, now, demoTtlMs(c.env));
    if (index >= 0 && record) {
      const view = standInView(c.env, key, record);
      return c.json({ number: demoNumber(slots[index]!), record: view }, 201);
    }
  }
  return c.json({ error: "pool_exhausted" }, 409);
});

// Stand-in store only. With records on Stellar, the owner unlinks with their own transaction.
demoRoutes.post("/v1/demo/revoke", async (c) => {
  if (!hasStandIn(c.env)) return c.json(NOT_FOUND, 404);
  const parsed = revokeBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success) return c.json(INVALID_REQUEST, 400);
  const { identifier, owner, ts, sig } = parsed.data;

  if (!signatureOk(owner, revokeMessage(identifier, owner, ts), sig, ts)) {
    return c.json({ error: "bad_signature" }, 401);
  }
  const result = await standIn(c.env).revoke(identifier, owner, Date.now());
  if (!result.ok) return c.json({ error: result.error }, result.error === "not_owner" ? 403 : 404);
  return c.json({ revoked: true, identifier, revokedAt: iso(result.revokedAt) });
});

// Friendbot proxy, for browsers that cannot reach Friendbot directly. Test network only: there
// is no free money on the main one.
demoRoutes.post("/v1/dev/fund", async (c) => {
  if (networkOf(c.env) === "mainnet" || !c.env.FRIENDBOT_URL) return c.json(NOT_FOUND, 404);
  const parsed = fundBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success) return c.json(INVALID_REQUEST, 400);
  const wait = fundLimit.take(clientKey(c.req.raw.headers));
  if (wait) return c.json(rateLimited(wait), 429);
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
