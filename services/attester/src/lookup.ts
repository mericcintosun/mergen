import type { LookupKey } from "@mergenpay/core";
import { toRecordView, vouchingFor } from "@mergenpay/sdk";
import { chainOf, readChain, type Chain } from "./chain";
import { isDemoIdentifier, isPracticeIdentifier } from "./demo-numbers";
import { deriveIdentifier, modeOfKey, standInMode } from "./derive";
import { iso, UNAVAILABLE } from "./http";
import type { Settings } from "./settings";
import { readShared } from "./shared-account";
import { ensureSample, hasStandIn, standIn, standInView } from "./stand-in";

export type Lookup = { code: 200 | 503; body: Record<string, unknown> };

const NOBODY: Lookup = { code: 200, body: { status: "none" } };
const NO_ANSWER: Lookup = { code: 503, body: UNAVAILABLE };

/**
 * Who a number belongs to, wherever records are kept. Whose word counts for it, and under which
 * of its two identifiers it is stored, is the SDK's rule: a made-up number is this attester's to
 * vouch for, a real one the contract's that checks what Telegram has signed, and a practice
 * number the practice contract's.
 *
 * With `shared`, a number that leads into a shared account is found too, and comes with its
 * customer's number.
 */
export async function lookupNumber(
  env: Settings,
  number: string,
  key: LookupKey,
  { shared = false } = {},
): Promise<Lookup> {
  const chain = chainOf(env);
  if (!chain) {
    return lookupWithoutContract(env, deriveIdentifier(number, standInMode(env, key), key), key);
  }
  const { attester, version } = vouchingFor(number, chain);
  // Records on Stellar always use the BLS identifier, whatever IDENTIFIER_MODE says.
  const identifier = deriveIdentifier(number, modeOfKey(key), key, version);
  const found = await lookupOnStellar(chain, identifier, attester);
  return shared && found === NOBODY ? lookupShared(chain, identifier, attester) : found;
}

/**
 * The same by identifier, and by the same rule. An identifier does not say what kind of number
 * it was made from, so both are asked whose word can count. What the contract says stands. Our
 * own record is given only when the identifier turns out to be a made-up number's: whoever asks
 * this way takes what they get, and our word for a real number must not reach them.
 *
 * The practice contract would vouch for anything, so it is asked only after the identifier has
 * turned out to be one of the hundred practice numbers'. Nobody else is asked about those.
 */
export async function lookupIdentifier(
  env: Settings,
  identifier: string,
  key: LookupKey,
): Promise<Lookup> {
  const chain = chainOf(env);
  if (!chain) return lookupWithoutContract(env, identifier, key);
  const { attester, telegram, practice } = chain;
  if (practice && (await isPracticeIdentifier(identifier, key))) {
    return lookupOnStellar(chain, identifier, practice.contractId);
  }
  if (!telegram) return lookupOnStellar(chain, identifier, attester);
  const [proven, ours] = await Promise.all([
    lookupOnStellar(chain, identifier, telegram.contractId),
    lookupOnStellar(chain, identifier, attester),
  ]);
  if (proven !== NOBODY) return proven;
  if (ours === NOBODY || ours === NO_ANSWER) return ours;
  return (await isDemoIdentifier(identifier, key)) ? ours : NOBODY;
}

async function lookupShared(chain: Chain, identifier: string, attester: string): Promise<Lookup> {
  try {
    const record = await readShared(chain, identifier, attester);
    return record ? { code: 200, body: { status: "found", record } } : NOBODY;
  } catch {
    return NO_ANSWER;
  }
}

async function lookupOnStellar(
  chain: Chain,
  identifier: string,
  attester: string,
): Promise<Lookup> {
  const read = await readChain(chain, identifier, attester);
  switch (read.status) {
    case "found": {
      const record = toRecordView(identifier, read.record, read.attester);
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

/** The main network has no stand-in: without the contract there is no answer. */
async function lookupWithoutContract(
  env: Settings,
  identifier: string,
  key: LookupKey,
): Promise<Lookup> {
  if (!hasStandIn(env)) return NO_ANSWER;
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
