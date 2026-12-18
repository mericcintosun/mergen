/**
 * Small pieces of text that stay on the device, readable only after the passkey has answered:
 * for example the phone number that a wallet is linked to.
 *
 * A sealed text is "mgs1.<iv>.<ciphertext>", both parts in base64url: AES-256-GCM with a
 * fresh random iv, bound to the wallet's address. It is safe to keep in localStorage. Someone
 * who copies it learns how long the text is and nothing else, and it opens in no other wallet.
 */
import { fromBase64Url, randomBytes, toBase64Url, utf8 } from "./bytes";

const VERSION = "mgs1";
const IV_BYTES = 12;

/** The text was not sealed by this wallet, or it was changed or cut on the way. */
export class SealError extends Error {
  override readonly name = "SealError";
  constructor(options?: { cause?: unknown }) {
    super("This was not sealed by this wallet, or it is damaged.", options);
  }
}

/** What a sealed text belongs to. Opening it for another wallet or another version fails. */
const boundTo = (address: string) => utf8(`${VERSION}:${address}`);

export async function seal(text: string, key: CryptoKey, address: string): Promise<string> {
  const iv = randomBytes(IV_BYTES);
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: boundTo(address) },
    key,
    utf8(text),
  );
  return [VERSION, toBase64Url(iv), toBase64Url(new Uint8Array(sealed))].join(".");
}

/** Throws SealError. */
export async function unseal(blob: string, key: CryptoKey, address: string): Promise<string> {
  const [version, iv, sealed, ...rest] = blob.split(".");
  if (version !== VERSION || !iv || !sealed || rest.length > 0) throw new SealError();
  try {
    const opened = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64Url(iv), additionalData: boundTo(address) },
      key,
      fromBase64Url(sealed),
    );
    return new TextDecoder("utf-8", { fatal: true }).decode(opened);
  } catch (cause) {
    throw new SealError({ cause });
  }
}
