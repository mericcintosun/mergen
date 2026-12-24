import {
  DEMO_RANGE,
  PRACTICE_RANGE,
  isDemoNumber,
  type IdentifierVersion,
  type LookupKey,
} from "@mergenpay/core";
import { deriveIdentifier, modeOfKey, type IdentifierMode } from "./derive";

/**
 * The made-up numbers this service hands out: +44 7700 900 000 to 999, a range reserved for
 * fiction. One of them is the sample payee and is never handed out.
 */
const { prefix: PREFIX, size: COUNT } = DEMO_RANGE;

declare const inRange: unique symbol;
/**
 * The place of a made-up number in that range, 0 to 999. Only this file makes one. A voucher is
 * signed for a slot and for nothing else (signVoucher in chain.ts), so there is no way to ask
 * this service to vouch for a real number.
 */
export type Slot = number & { readonly [inRange]: true };

export const SAMPLE_SLOT = 100 as Slot;

/** The number of a slot. Throws for anything outside the range, whatever its type says. */
export function demoNumber(slot: Slot): string {
  const number = PREFIX + String(slot).padStart(3, "0");
  if (!isDemoNumber(number)) throw new RangeError("Not the slot of a demo number");
  return number;
}

/** The slot of a demo number that can be handed out, or null for any other number. */
export function slotOf(number: string): Slot | null {
  if (!isDemoNumber(number)) return null;
  const slot = Number(number.slice(PREFIX.length)) as Slot;
  return slot === SAMPLE_SLOT ? null : slot;
}

/** `count` different slots in random order, never the sample's. */
export function randomSlots(count: number): Slot[] {
  const picked = new Set<Slot>();
  const buf = new Uint32Array(count * 4);
  crypto.getRandomValues(buf);
  for (const n of buf) {
    const slot = (n % COUNT) as Slot;
    if (slot !== SAMPLE_SLOT) picked.add(slot);
    if (picked.size === count) break;
  }
  return [...picked];
}

// The identifiers of made-up numbers never change, so they are kept, apart for every lookup key.
const known = new WeakMap<LookupKey, Map<string, string>>();
const nameOf = (number: string, mode: IdentifierMode, version: IdentifierVersion) =>
  `${mode}:${version}:${number}`;

function keptIdentifier(
  number: string,
  mode: IdentifierMode,
  key: LookupKey,
  version: IdentifierVersion,
): string {
  let ids = known.get(key);
  if (!ids) known.set(key, (ids = new Map()));
  const name = nameOf(number, mode, version);
  let id = ids.get(name);
  if (!id) ids.set(name, (id = deriveIdentifier(number, mode, key, version)));
  return id;
}

export const slotIdentifier = (slot: Slot, mode: IdentifierMode, key: LookupKey): string =>
  keptIdentifier(demoNumber(slot), mode, key, 1);

/** How many identifiers are worked out in a row before other requests get their turn. */
const AT_ONCE = 8;

/**
 * Whether an identifier, as it is used on Stellar, belongs to one of these numbers. It does not
 * say so itself, so it is compared with theirs. Working one out takes milliseconds. So this ends
 * at the first match, and works each one out only once.
 */
async function isOneOf(
  numbers: readonly string[],
  version: IdentifierVersion,
  identifier: string,
  key: LookupKey,
): Promise<boolean> {
  const mode = modeOfKey(key);
  const isIt = (number: string) => keptIdentifier(number, mode, key, version) === identifier;
  const isKnown = (number: string) => known.get(key)?.has(nameOf(number, mode, version)) === true;
  if (numbers.filter(isKnown).some(isIt)) return true;
  const rest = numbers.filter((number) => !isKnown(number));
  while (rest.length > 0) {
    if (rest.splice(0, AT_ONCE).some(isIt)) return true;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return false;
}

/** All of them, beginning with the sample, which the examples ask for. */
const DEMO_NUMBERS = Array.from({ length: COUNT }, (_, n) =>
  demoNumber(((SAMPLE_SLOT + n) % COUNT) as Slot),
);

/** Whether an identifier belongs to a demo number. All thousand take seconds the first time. */
export const isDemoIdentifier = (identifier: string, key: LookupKey): Promise<boolean> =>
  isOneOf(DEMO_NUMBERS, 1, identifier, key);

const PRACTICE_NUMBERS = Array.from(
  { length: PRACTICE_RANGE.size },
  (_, n) => PRACTICE_RANGE.prefix + String(n).padStart(2, "0"),
);

/**
 * Whether an identifier belongs to a practice number, under which the practice contract keeps
 * it. This service hands none of those out and vouches for none of them.
 */
export const isPracticeIdentifier = (identifier: string, key: LookupKey): Promise<boolean> =>
  isOneOf(PRACTICE_NUMBERS, 2, identifier, key);

/** How long a demo number stays linked: a week, so that somebody can come back to it. */
export function demoTtlMs(env: Pick<Env, "DEMO_TTL_HOURS">): number {
  const hours = Number(env.DEMO_TTL_HOURS);
  return (Number.isFinite(hours) && hours > 0 ? hours : 168) * 3600 * 1000;
}
