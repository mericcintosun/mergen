/**
 * Async flows behind the reducer. Each one calls @mergenpay/sdk and reports every real result as
 * an event; nothing is simulated or padded. The flows live in ./effects, one file for each:
 * guest (the test wallets), wallets (the person's own), smart (the kind of wallet that only
 * approves), holder, number, after-move, lookup, pay, orders, incoming and world (the rates).
 *
 * Rules kept in every one of them:
 * - Secret keys come from and go to state/wallets only. Only public keys are dispatched into
 *   state. Nothing is logged: no console calls at all.
 * - A person's own phone number is sent to nobody: it is in what Telegram signed, and that stays
 *   on this device. Looking a number up sends a blinded point (blind path). Only where the
 *   blind service is switched off (server path), and in the checks after a made-up number was
 *   turned off, does a number go out, in a POST body.
 * - The code that talks to wallets is downloaded when the person needs it, not before.
 */
import { createAfterMoveEffects } from "./effects/after-move";
import { createShared, type EffectContext } from "./effects/context";
import { createGuestEffects } from "./effects/guest";
import { createHolders } from "./effects/holder";
import { createIncomingEffects } from "./effects/incoming";
import { createLookupEffects } from "./effects/lookup";
import { createNumberEffects } from "./effects/number";
import { createOrderEffects } from "./effects/orders";
import { createPayEffects } from "./effects/pay";
import { createSmartEffects } from "./effects/smart";
import { createWalletEffects } from "./effects/wallets";
import { createWorldEffects } from "./effects/world";

export { defaultSdk, type EffectContext, type Sdk } from "./effects/context";
export { APPROVE_TIMEOUT_MS, CONNECT_TIMEOUT_MS } from "./effects/wallets";

export function createEffects(ctx: EffectContext) {
  const shared = createShared(ctx);
  const { ensureGuestKeys, ensureSecondOwner } = createGuestEffects(shared);
  const lookup = createLookupEffects(shared);
  const wallets = createWalletEffects(shared);
  const smart = createSmartEffects(shared, ensureGuestKeys);
  const holderOf = createHolders(shared, wallets, ensureGuestKeys);
  const { keepOne, take, sendAfterMove } = createAfterMoveEffects(shared, {
    ensureGuestKeys,
    onPaid: () => void number.readBalance(),
  });
  const number = createNumberEffects(shared, {
    ensureGuestKeys,
    ensureSecondOwner,
    wallets,
    smart,
    holderOf,
    lookup,
    keepOne,
    take,
  });
  const world = createWorldEffects(shared);
  const onPaid = () => {
    number.remember();
    void number.readBalance();
  };
  return {
    ensureGuestKeys,
    sendAfterMove,
    lookup: lookup.lookup,
    ...number,
    ...createPayEffects(shared, {
      ensureGuestKeys,
      lookup,
      wallets,
      smart,
      holderOf,
      onPaid,
      readRates: world.readRates,
    }),
    ...createOrderEffects(shared, { wallets, holderOf, readBalance: number.readBalance }),
    ...createIncomingEffects(shared, smart),
    ...world,
    findWallets: wallets.findWallets,
    connectWallet: wallets.connectWallet,
    leaveWalletAsk: wallets.leaveWalletAsk,
  };
}

export type Effects = ReturnType<typeof createEffects>;
