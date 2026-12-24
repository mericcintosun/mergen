/**
 * Memory-only holder for the guest Keypairs: an owner and a payer, and a second owner once
 * somebody moves their number from the first one.
 *
 * The secret keys live in this module's closure for the life of the tab. They
 * are never put in React state, never logged, never serialised and never
 * written to any storage. Closing or reloading the tab drops them.
 * Only public keys leave this module (through State.guest).
 */
import type { Keypair } from "@stellar/stellar-sdk";

let owner: Keypair | null = null;
let secondOwner: Keypair | null = null;
let payer: Keypair | null = null;

export function setGuestKeys(keys: { owner: Keypair; payer: Keypair }): void {
  owner = keys.owner;
  payer = keys.payer;
}

export function getOwnerKey(): Keypair | null {
  return owner;
}

export function setSecondOwnerKey(key: Keypair): void {
  secondOwner = key;
}

export function getSecondOwnerKey(): Keypair | null {
  return secondOwner;
}

export function getPayerKey(): Keypair | null {
  return payer;
}

export function hasGuestKeys(): boolean {
  return owner !== null && payer !== null;
}

/** Public keys only; safe to put in state. */
export function guestPublicKeys(): { owner: string; payer: string } | null {
  if (!owner || !payer) return null;
  return { owner: owner.publicKey(), payer: payer.publicKey() };
}

export function clearGuestKeys(): void {
  owner = null;
  secondOwner = null;
  payer = null;
}
