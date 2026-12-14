/**
 * The demo wallets: two keys made in this tab and funded with free test money. They are made
 * once per tab and live in key-vault.ts only; what goes into state is their public side.
 */
import { guestPublicKeys, hasGuestKeys, setGuestKeys } from "../key-vault";
import type { Shared } from "./context";

/*
 * Once per tab: the keys and the request that makes them are module-level, like the vault,
 * so a remounted provider never makes a second pair.
 */
let inflight: Promise<boolean> | null = null;
let madeBy: string | null = null;

export function createGuestEffects({ dispatch, getState, sdk, now, txHref, faucet }: Shared) {
  /** Makes and funds the two keys, once per tab. Resolves false on failure. */
  async function ensureGuestKeys(): Promise<boolean> {
    if (hasGuestKeys()) {
      const pub = guestPublicKeys();
      if (pub && getState().guest.phase !== "ready" && madeBy) {
        dispatch({
          type: "GUEST_READY",
          owner: pub.owner,
          payer: pub.payer,
          fundingHash: madeBy,
          fundingHref: txHref(madeBy),
          at: now(),
        });
      }
      return true;
    }
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const keys = await sdk.createGuestKeys({
          ...faucet,
          onStep: (step) => dispatch({ type: "GUEST_STEP", step, at: now() }),
        });
        setGuestKeys({ owner: keys.owner, payer: keys.payer });
        madeBy = keys.fundingHash;
        dispatch({
          type: "GUEST_READY",
          owner: keys.owner.publicKey(),
          payer: keys.payer.publicKey(),
          fundingHash: keys.fundingHash,
          fundingHref: txHref(keys.fundingHash),
          at: now(),
        });
        return true;
      } catch {
        dispatch({ type: "GUEST_FAILED", at: now() });
        return false;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  return { ensureGuestKeys };
}
