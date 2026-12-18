export {
  createPasskeyWallet,
  openPasskeyWallet,
  type Abortable,
  type CreateOptions,
  type OpenOptions,
  type PasskeyWallet,
  type WalletOptions,
} from "./wallet";

export { MAX_SESSION_MS } from "./secret";

export {
  asOwner,
  asStellarWallet,
  type PasskeyOwner,
  type SigningOptions,
  type StellarWallet,
} from "./adapters";

export { PasskeyError, type PasskeyErrorReason, type SigningPasskey } from "./errors";
export type { Assertion } from "./ceremony";
export { SealError } from "./seal";
export {
  passkeySupport,
  unlockMethod,
  type DeviceHints,
  type PasskeySupport,
  type UnlockMethod,
} from "./support";
