/**
 * The test wallets: two keys made in this tab and funded with free test money. One pays, one
 * can hold a number. They are made once per tab and live in key-vault.ts only; what goes into
 * state is their public side.
 */
import { guestPublicKeys, hasGuestKeys, setGuestKeys } from "../wallets/key-vault";
import type { Shared } from "./context";

/*
 * Once per tab: the keys and the request that makes them are module-level, like the vault,
 * so a remounted provider never makes a second pair.
 */
let inflight: Promise<boolean> | null = null;
let dollars = false;

export function createGuestEffects({ dispatch, getState, config, sdk, now, faucet }: Shared) {
  function ready(): void {
    const keys = guestPublicKeys();
    if (keys) dispatch({ type: "GUEST_READY", ...keys, dollars });
  }

  async function make(): Promise<boolean> {
    try {
      const keys = await sdk.createGuestKeys({
        ...faucet,
        // Enough for a wallet somebody has a look at, and to start a smart wallet with.
        ownerStartXlm: "2000",
        // Our test wallet can pay in dollars too, when testnet's market has some.
        dollars: config.pay.assets.find((asset) => asset.code === "USDC"),
        onStep: (step) => dispatch({ type: "GUEST_STEP", step }),
      });
      setGuestKeys({ owner: keys.owner, payer: keys.payer });
      dollars = keys.dollars;
      ready();
      return true;
    } catch {
      dispatch({ type: "GUEST_FAILED", at: now() });
      return false;
    } finally {
      inflight = null;
    }
  }

  /** Makes and funds the two keys, once per tab. Resolves false on failure. */
  function ensureGuestKeys(): Promise<boolean> {
    if (hasGuestKeys()) {
      if (getState().guest.phase !== "ready") ready();
      return Promise.resolve(true);
    }
    return (inflight ??= make());
  }

  return { ensureGuestKeys };
}
