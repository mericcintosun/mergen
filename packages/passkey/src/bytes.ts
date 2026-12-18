/** Small helpers for bytes. Nothing here knows what the bytes mean. */

/** A byte array of its own, which is what the browser's crypto functions ask for. */
export type Bytes = Uint8Array<ArrayBuffer>;

export const utf8 = (text: string): Bytes => new TextEncoder().encode(text);

export const randomBytes = (length: number): Bytes =>
  crypto.getRandomValues(new Uint8Array(length));

/**
 * Overwrites a secret. Best effort: JavaScript cannot promise that the engine kept no copy,
 * but what is wiped here is the copy that would otherwise stay until the memory is reused.
 */
export function wipe(bytes: Uint8Array | null | undefined): void {
  bytes?.fill(0);
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Throws when the text is not base64. */
export function fromBase64(text: string): Bytes {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

/** Base64 without padding and with "-" and "_", the way passkeys write their ids. */
export function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Throws when the text is not base64url. */
export function fromBase64Url(text: string): Bytes {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new TypeError("not base64url");
  return fromBase64(text.replace(/-/g, "+").replace(/_/g, "/"));
}
