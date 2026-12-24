/**
 * The test wallets: two keys made in this tab and funded with free test money. One pays, one
 * can hold a number. They are made once per tab and live in key-vault.ts only; what goes into
 * state is their public side. A third one is made for somebody who moves their number from one
 * test wallet to another.
 */
import { Keypair } from "@stellar/stellar-sdk";
import {
  getSecondOwnerKey,
  guestPublicKeys,
  hasGuestKeys,
  setGuestKeys,
  setSecondOwnerKey,
} from "../wallets/key-vault";
import { LINK_NEEDS_XLM, type Shared } from "./context";

/*
 * Once per tab: the keys and the request that makes them are module-level, like the vault,
 * so a remounted provider never makes a second pair.
 */
let inflight: Promise<boolean> | null = null;
let dollars = false;

export function createGuestEffects(shared: Shared) {
  const { dispatch, getState, config, sdk, now, horizon, faucet } = shared;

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

  /**
   * The second one that can hold a number, with free test money. Its key is kept before the
   * money is there: an answer can get lost, and the next try has to go on with the same wallet.
   */
  async function ensureSecondOwner(): Promise<boolean> {
    const kept = getSecondOwnerKey();
    const key = kept ?? Keypair.random();
    const account = key.publicKey();
    if (kept) {
      // The faucet fills up a wallet that has spent a little, and that looks like a payment to
      // the number. So it is asked only when there is no money.
      const funds = await sdk.checkPayerFunds({
        horizon: horizon(),
        account,
        amount: LINK_NEEDS_XLM,
      });
      if (funds === "ok") return true;
    }
    setSecondOwnerKey(key);
    return sdk.fundAccount({ ...faucet, address: account });
  }

  return { ensureGuestKeys, ensureSecondOwner };
}
