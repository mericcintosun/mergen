import type { LookupKey } from "@mergenpay/core";
import { toRecordView } from "@mergenpay/sdk";
import { chainOf, readChain, type Chain } from "./chain";
import { modeOfKey, standInMode, type IdentifierMode } from "./derive";
import { iso, UNAVAILABLE } from "./http";
import type { Settings } from "./settings";
import { readShared } from "./shared-account";
import { ensureSample, hasStandIn, standIn, standInView } from "./stand-in";

export type Lookup = { code: 200 | 503; body: Record<string, unknown> };

const NOBODY: Lookup = { code: 200, body: { status: "none" } };
const NO_ANSWER: Lookup = { code: 503, body: UNAVAILABLE };

/** Records on Stellar always use the BLS identifier, whatever IDENTIFIER_MODE says. */
export function modeFor(env: Settings, chain: Chain | null, key: LookupKey): IdentifierMode {
  return chain ? modeOfKey(key) : standInMode(env, key);
}

/**
 * Who the number behind an identifier belongs to, wherever records are kept. With `shared`, a
 * number that leads into a shared account is found too, and comes with its customer's number.
 */
export async function lookupByIdentifier(
  env: Settings,
  identifier: string,
  key: LookupKey,
  { shared = false } = {},
): Promise<Lookup> {
  const chain = chainOf(env);
  if (chain) {
    const found = await lookupOnStellar(chain, identifier);
    return shared && found === NOBODY ? lookupShared(chain, identifier) : found;
  }
  // The main network has no stand-in: without the contract there is no answer.
  return hasStandIn(env) ? lookupInStandIn(env, identifier, key) : NO_ANSWER;
}

async function lookupShared(chain: Chain, identifier: string): Promise<Lookup> {
  try {
    const record = await readShared(chain, identifier);
    return record ? { code: 200, body: { status: "found", record } } : NOBODY;
  } catch {
    return NO_ANSWER;
  }
}

async function lookupOnStellar(chain: Chain, identifier: string): Promise<Lookup> {
  const read = await readChain(chain, identifier);
  switch (read.status) {
    case "found": {
      const record = toRecordView(identifier, read.record);
      return { code: 200, body: { status: "found", record } };
    }
    case "expired":
      return { code: 200, body: { status: "expired", expiredAt: iso(read.expiredAt * 1000) } };
    case "none":
      return NOBODY;
    case "conflict":
      return { code: 200, body: { status: "conflict" } };
    default:
      return NO_ANSWER;
  }
}

async function lookupInStandIn(env: Settings, identifier: string, key: LookupKey): Promise<Lookup> {
  await ensureSample(env, key);
  const found = await standIn(env).get(identifier, Date.now());
  if (found.status === "found") {
    return { code: 200, body: { status: "found", record: standInView(env, key, found.record) } };
  }
  if (found.status === "expired") {
    return { code: 200, body: { status: "expired", expiredAt: iso(found.expiredAt) } };
  }
  return NOBODY;
}
