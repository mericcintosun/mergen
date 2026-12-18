import type { LookupKey } from "@mergenpay/core";
import { deriveIdentifier, type IdentifierMode } from "./derive";

/**
 * The made-up numbers this service hands out: +44 7700 900 000 to 999, a range reserved for
 * fiction. One of them is the sample payee and is never handed out.
 */
const PREFIX = "+447700900";
const COUNT = 1000;
export const SAMPLE_SLOT = 100;

export function demoNumber(slot: number): string {
  return PREFIX + String(slot).padStart(3, "0");
}

/** The slot of a demo number that can be handed out, or null for any other number. */
export function slotOf(number: string): number | null {
  const match = new RegExp(`^\\${PREFIX}(\\d{3})$`).exec(number);
  const slot = match ? Number(match[1]) : SAMPLE_SLOT;
  return slot === SAMPLE_SLOT ? null : slot;
}

/** `count` different slots in random order, never the sample's. */
export function randomSlots(count: number): number[] {
  const picked = new Set<number>();
  const buf = new Uint32Array(count * 4);
  crypto.getRandomValues(buf);
  for (const n of buf) {
    const slot = n % COUNT;
    if (slot !== SAMPLE_SLOT) picked.add(slot);
    if (picked.size === count) break;
  }
  return [...picked];
}

// The identifiers of these numbers never change, so they are kept, apart for every lookup key.
const known = new WeakMap<LookupKey, Map<string, string>>();

export function slotIdentifier(slot: number, mode: IdentifierMode, key: LookupKey): string {
  let ids = known.get(key);
  if (!ids) known.set(key, (ids = new Map()));
  const name = `${mode}:${slot}`;
  let id = ids.get(name);
  if (!id) ids.set(name, (id = deriveIdentifier(demoNumber(slot), mode, key)));
  return id;
}

/** How long a demo number stays linked: a week, so that somebody can come back to it. */
export function demoTtlMs(env: Pick<Env, "DEMO_TTL_HOURS">): number {
  const hours = Number(env.DEMO_TTL_HOURS);
  return (Number.isFinite(hours) && hours > 0 ? hours : 168) * 3600 * 1000;
}
