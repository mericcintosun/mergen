/**
 * What can be known about passkeys before asking for one. It decides which button comes first
 * and what the button says. It never replaces handling PasskeyError: whether a passkey can open
 * a wallet depends on the app that keeps it, and no browser tells which one that will be.
 *
 * This file imports nothing, so that `@mergenpay/passkey/support` stays small enough for the first
 * script of a page. support.test.ts checks it.
 */

/**
 * - "yes": this device can ask for the person, and the browser knows how to get a secret from a
 *   passkey. Most of these work; the others end in the error "no_prf".
 * - "no": passkeys cannot open a wallet here. Offer something else.
 * - "unknown": the browser does not say. Trying costs the person one prompt.
 *
 * With `orSmart` a browser that gives no secret is not a "no": its passkeys can still sign for a
 * smart wallet (@mergenpay/passkey/smart).
 */
export type PasskeySupport = "yes" | "no" | "unknown";

export async function passkeySupport({ orSmart = false } = {}): Promise<PasskeySupport> {
  const passkeys = globalThis.PublicKeyCredential;
  if (!passkeys || globalThis.isSecureContext === false) return "no";
  if (!globalThis.navigator?.credentials?.create) return "no";

  const [device, capabilities] = await Promise.all([
    passkeys.isUserVerifyingPlatformAuthenticatorAvailable?.().catch(() => undefined),
    passkeys.getClientCapabilities?.().catch(() => undefined),
  ]);
  const prf = capabilities?.["extension:prf"];
  if (prf === false && !orSmart) return "no";
  // Without one on the device there may still be a phone or a security key.
  return prf === true && device === true ? "yes" : "unknown";
}

/**
 * How the device asks for the person, for a button such as "Open with Face ID". "face-id",
 * "touch-id" and "windows-hello" are names people know from their device and are the same in
 * every language. "screen-lock" is what Android calls it (a fingerprint, a face or a code).
 * "passkey" is the answer whenever the device cannot be told for sure: say "passkey", or
 * nothing about how.
 */
export type UnlockMethod = "face-id" | "touch-id" | "windows-hello" | "screen-lock" | "passkey";

/** What the browser says about itself. Only the parts read here. */
export interface DeviceHints {
  userAgent: string;
  /** The screen in CSS pixels, in any orientation. */
  screen?: { width: number; height: number };
}

export function unlockMethod(device: DeviceHints = thisDevice()): UnlockMethod {
  const { userAgent } = device;
  if (/\bAndroid\b/.test(userAgent)) return "screen-lock";
  if (/\bWindows NT 1\d/.test(userAgent)) return "windows-hello";
  if (/\biPhone\b/.test(userAgent)) {
    const { width = 0, height = 0 } = device.screen ?? {};
    const [short, long] = [Math.min(width, height), Math.max(width, height)];
    if (short === 0) return "passkey";
    // Every iPhone with a home button has a 16:9 screen, every one with Face ID a longer one.
    return long / short < 1.9 ? "touch-id" : "face-id";
  }
  // iPads have one or the other, and a Mac may ask for a password: neither can be told.
  return "passkey";
}

function thisDevice(): DeviceHints {
  const { navigator, screen } = globalThis;
  return { userAgent: navigator?.userAgent ?? "", screen };
}
