import type { LookupKey } from "@mergenpay/core";
import { Hono } from "hono";
import { z } from "zod";
import { canSign, chainOf, readChain, signVoucher, type Chain } from "../chain";
import { deriveIdentifier } from "../derive";
import {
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
import { lookupKeyOf, networkOf, type Settings } from "../settings";
import { telegramKeys } from "../telegram/keys";
import { checkNonce, makeNonce } from "../telegram/nonce";
import { phoneFromToken, TELEGRAM_ISSUER, type TokenError } from "../telegram/token";
import { UsedOnce } from "../telegram/used";

/**
 * Linking a REAL phone number, proved with "Log in with Telegram". Test network only.
 *
 * 1. `start`: the app names the wallet that will own the number and gets a nonce for it.
 * 2. In Telegram's own window the person agrees to share their number. Telegram hands the app
 *    an answer that it has signed, with the nonce in it.
 * 3. The app sends that answer here. This service checks it, makes the identifier of the
 *    number and signs the voucher that lets this one wallet link it. The wallet does the rest.
 *
 * What this service sees, and for how long: the phone number, the wallet's address and
 * Telegram's id for the person, while it answers one request. It writes none of them down: not
 * in a store, a log or an error, and never in a URL.
 *
 * What stays, for good: the ledger is public and keeps its history. It holds a blinded
 * identifier and the wallet's address, never the number. Who knows the number and may ask the
 * lookup service can find the wallet, which is the point. That is also why this is switched
 * off while the lookup key is the published test key: with that key, anybody could try every
 * number there is and read the ledger like a phone book.
 *
 * What it proves: that a Telegram account is bound to the number. Not who holds the SIM today.
 */

/** A real number stays linked for a month. Then the person proves it again. */
const LINK_SECONDS = 30 * 86_400;

const HOUR_MS = 3600_000;
const startLimit = new WindowLimiter(30, HOUR_MS);
const proofLimit = new WindowLimiter(10, HOUR_MS);
const everyoneLimit = new WindowLimiter(240, HOUR_MS);
const used = new UsedOnce();

const startBody = z.object({ owner: ownerSchema });
const proofBody = z.object({
  owner: ownerSchema,
  nonce: z.string().max(200),
  idToken: z.string().min(1).max(10_000),
});

type Setup = { clientId: string; chain: Chain & { secret: string }; key: LookupKey };

/** Everything this needs, or null when one part is missing: then the routes are not there. */
export function telegramSetup(env: Settings): Setup | null {
  const clientId = env.TELEGRAM_CLIENT_ID?.trim() ?? "";
  if (networkOf(env) !== "testnet" || !/^\d{5,20}$/.test(clientId)) return null;
  const chain = chainOf(env);
  const key = lookupKeyOf(env);
  return canSign(chain) && key && !key.testKey ? { clientId, chain, key } : null;
}

/** An answer that is Telegram's and this person's, but holds no number that could be linked. */
const NO_NUMBER = new Set<TokenError>(["phone_missing", "phone_not_verified", "phone_unsupported"]);

export const telegramRoutes = new Hono<AppEnv>();

telegramRoutes.post("/v1/numbers/telegram/start", async (c) => {
  const setup = telegramSetup(c.env);
  if (!setup) return c.json(NOT_FOUND, 404);
  const parsed = startBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success) return c.json(INVALID_REQUEST, 400);
  const wait = startLimit.take(clientKey(c.req.raw.headers));
  if (wait) return c.json(rateLimited(wait), 429);

  const { owner } = parsed.data;
  const { nonce, expiresAt } = await makeNonce(setup.chain.secret, owner, unixNow());
  return c.json({ clientId: setup.clientId, nonce, expiresAt: iso(expiresAt * 1000) });
});

telegramRoutes.post("/v1/numbers/telegram", async (c) => {
  const setup = telegramSetup(c.env);
  if (!setup) return c.json(NOT_FOUND, 404);
  const parsed = proofBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success) return c.json(INVALID_REQUEST, 400);
  const { owner, nonce, idToken } = parsed.data;
  // Only the sender is counted here. A request can name any wallet, so that wallet's
  // allowance and everybody's are taken further down, by an answer of Telegram's that was not
  // used before: nobody can use them up for somebody else with requests that hold nothing.
  const wait = proofLimit.take(clientKey(c.req.raw.headers));
  if (wait) return c.json(rateLimited(wait), 429);

  const { clientId, chain, key } = setup;
  const now = unixNow();
  const nonceState = await checkNonce(chain.secret, owner, nonce, now);
  if (nonceState !== "ok") return c.json({ error: nonceState }, 400);

  const issuer = c.env.TELEGRAM_ISSUER || TELEGRAM_ISSUER;
  const keys = telegramKeys(c.env.TELEGRAM_KEYS_URL || undefined);
  const token = await phoneFromToken(idToken, keys, { issuer, clientId, nonce, now });
  if (!token.ok) {
    if (token.error === "unavailable") return c.json(UNAVAILABLE, 503);
    return c.json({ error: token.error }, NO_NUMBER.has(token.error) ? 403 : 401);
  }
  if (!used.take(token.signature, token.expiresAt, now))
    return c.json({ error: "token_used" }, 401);
  const full = proofLimit.take(owner) || everyoneLimit.take("everyone");
  if (full) {
    used.release(token.signature);
    return c.json(rateLimited(full), 429);
  }

  const identifier = deriveIdentifier(token.number, "bls", key);
  const held = await readChain(chain, identifier);
  if (held.status === "found" && held.record.owner !== owner) {
    // Its owner can unlink or move it at any time. Otherwise it is free when the link ends.
    return c.json({ error: "taken", until: iso(held.record.expiresAt * 1000) }, 409);
  }
  if (held.status === "conflict") return c.json({ error: "taken" }, 409);
  const voucher =
    held.status === "unavailable"
      ? null
      : await signVoucher(chain, {
          identifier,
          owner,
          issuedAt: now,
          expiresAt: now + LINK_SECONDS,
        });
  if (!voucher) {
    // Stellar could not be asked. The person should not have to log in again for that.
    used.release(token.signature);
    return c.json(UNAVAILABLE, 503);
  }
  return c.json({ number: token.number, voucher }, 201);
});
