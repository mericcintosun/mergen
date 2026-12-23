import { DEMO_RANGE, isDemoNumber, type LookupKey } from "@mergenpay/core";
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

// The identifiers of these numbers never change, so they are kept, apart for every lookup key.
const known = new WeakMap<LookupKey, Map<string, string>>();

export function slotIdentifier(slot: Slot, mode: IdentifierMode, key: LookupKey): string {
  let ids = known.get(key);
  if (!ids) known.set(key, (ids = new Map()));
  const name = `${mode}:${slot}`;
  let id = ids.get(name);
  if (!id) ids.set(name, (id = deriveIdentifier(demoNumber(slot), mode, key)));
  return id;
}

/** How many identifiers are worked out in a row before other requests get their turn. */
const AT_ONCE = 8;

/**
 * Whether an identifier, as it is used on Stellar, belongs to a demo number. It does not say so
 * itself, but there are only a thousand to compare it with. Working one out takes milliseconds,
 * and all of them seconds. So this begins with the sample, which the examples ask for, ends at
 * the first match, and works each one out only once.
 */
export async function isDemoIdentifier(identifier: string, key: LookupKey): Promise<boolean> {
  const mode = modeOfKey(key);
  const isIt = (slot: Slot) => slotIdentifier(slot, mode, key) === identifier;
  const isKnown = (slot: Slot) => known.get(key)?.has(`${mode}:${slot}`) === true;
  const all = Array.from({ length: COUNT }, (_, n) => ((SAMPLE_SLOT + n) % COUNT) as Slot);
  if (all.filter(isKnown).some(isIt)) return true;
  const rest = all.filter((slot) => !isKnown(slot));
  while (rest.length > 0) {
    if (rest.splice(0, AT_ONCE).some(isIt)) return true;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return false;
}

/** How long a demo number stays linked: a week, so that somebody can come back to it. */
export function demoTtlMs(env: Pick<Env, "DEMO_TTL_HOURS">): number {
  const hours = Number(env.DEMO_TTL_HOURS);
  return (Number.isFinite(hours) && hours > 0 ? hours : 168) * 3600 * 1000;
}
