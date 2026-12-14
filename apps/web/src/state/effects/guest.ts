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
let made: { fundingHash: string; dollars: boolean } | null = null;

export function createGuestEffects(shared: Shared) {
  const { dispatch, getState, config, sdk, now, txHref, faucet } = shared;

  /** Puts the public side of the keys into state. */
  function ready(keys: { owner: string; payer: string }): void {
    if (!made) return;
    const { fundingHash, dollars } = made;
    const fundingHref = txHref(fundingHash);
    dispatch({ type: "GUEST_READY", ...keys, fundingHash, fundingHref, dollars, at: now() });
  }

  /** Makes and funds the two keys, once per tab. Resolves false on failure. */
  async function ensureGuestKeys(): Promise<boolean> {
    if (hasGuestKeys()) {
      const pub = guestPublicKeys();
      if (pub && getState().guest.phase !== "ready") ready(pub);
      return true;
    }
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const keys = await sdk.createGuestKeys({
          ...faucet,
          // Our test wallet can pay in dollars too, when testnet's market has some.
          dollars: config.pay?.assets.find((asset) => asset.code === "USDC"),
          onStep: (step) => dispatch({ type: "GUEST_STEP", step, at: now() }),
        });
        setGuestKeys({ owner: keys.owner, payer: keys.payer });
        made = { fundingHash: keys.fundingHash, dollars: keys.dollars };
        ready({ owner: keys.owner.publicKey(), payer: keys.payer.publicKey() });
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
