/**
 * Async flows behind the reducer. Each one calls @mergen/sdk and reports every real result as
 * an event; nothing is simulated or padded. The flows live in ./effects, one file for each:
 * guest (the demo wallets), lookup, wallets (the person's own), link, pay and incoming.
 *
 * Rules kept in every one of them:
 * - Secret keys come from and go to key-vault.ts only. Only public keys are dispatched into
 *   state. Nothing is logged: no console calls at all.
 * - The phone number is sent only where the running code says so: the lookup (blind path: only
 *   a blinded point; server path: the number in a POST body) and the checks after an unlink.
 * - The code that talks to wallets is downloaded when the person opens the wallet list, not
 *   before.
 */
import { createShared, type EffectContext } from "./effects/context";
import { createGuestEffects } from "./effects/guest";
import { createIncomingEffects } from "./effects/incoming";
import { createLinkEffects } from "./effects/link";
import { createLookupEffects } from "./effects/lookup";
import { createPayEffects } from "./effects/pay";
import { createWalletEffects } from "./effects/wallets";

export { defaultSdk, type EffectContext, type Sdk } from "./effects/context";
export { isDefiniteFailure } from "./effects/rails";
export { APPROVE_TIMEOUT_MS, CONNECT_TIMEOUT_MS } from "./effects/wallets";

export const LOOKUP_DEBOUNCE_MS = 250;
export const POLL_INTERVAL_MS = 4_000;

export function createEffects(ctx: EffectContext) {
  const shared = createShared(ctx);
  const { ensureGuestKeys } = createGuestEffects(shared);
  const lookup = createLookupEffects(shared);
  const wallets = createWalletEffects(shared);
  return {
    ensureGuestKeys,
    lookup: lookup.lookup,
    ...createLinkEffects(shared, { ensureGuestKeys, wallets }),
    ...createPayEffects(shared, { ensureGuestKeys, lookup, wallets }),
    ...createIncomingEffects(shared),
    findWallets: wallets.findWallets,
    connectWallet: wallets.connectWallet,
    leaveWalletAsk: wallets.leaveWalletAsk,
  };
}

export type Effects = ReturnType<typeof createEffects>;
