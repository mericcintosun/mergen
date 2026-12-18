/** What Stellar and the browser need to know about a passkey's signature (ECDSA on P-256). */
import type { Bytes } from "./bytes";
import type { Assertion } from "./ceremony";

/** How many points the curve has. Of the two halves for `s`, Stellar takes the lower one only. */
const ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

/**
 * The two numbers of a signature as 32 bytes each, out of the DER in which browsers give them.
 * `s` is brought to its lower half, which is the same signature to everybody who checks it.
 * Throws TypeError for anything else than one signature.
 */
export function compactSignature(der: Uint8Array): Bytes {
  if (der[0] !== 0x30 || der[1] !== der.length - 2) throw notOne();
  const r = integerAt(der, 2);
  const s = integerAt(der, r.end);
  if (s.end !== der.length) throw notOne();
  const compact = new Uint8Array(64);
  compact.set(toBytes(r.value), 0);
  compact.set(toBytes(s.value > ORDER / 2n ? ORDER - s.value : s.value), 32);
  return compact;
}

const notOne = () => new TypeError("This is not an ECDSA signature.");

function integerAt(der: Uint8Array, at: number): { value: bigint; end: number } {
  const length = der[at + 1] ?? 0;
  const end = at + 2 + length;
  if (der[at] !== 0x02 || length < 1 || length > 33 || end > der.length) throw notOne();
  let value = 0n;
  for (const byte of der.subarray(at + 2, end)) value = (value << 8n) | BigInt(byte);
  if (value === 0n || value >= ORDER) throw notOne();
  return { value, end };
}

function toBytes(value: bigint): Bytes {
  const hex = value.toString(16).padStart(64, "0");
  return Uint8Array.from({ length: 32 }, (_, i) =>
    Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16),
  );
}

/** Whether a passkey's answer was signed by the key with this public point. Never throws. */
export async function isSignedBy(
  publicKey: Bytes,
  { authenticatorData, clientData, signature }: Assertion,
): Promise<boolean> {
  try {
    const curve = { name: "ECDSA", namedCurve: "P-256" };
    const key = await crypto.subtle.importKey("raw", publicKey, curve, false, ["verify"]);
    const note = new Uint8Array(await crypto.subtle.digest("SHA-256", clientData));
    const signed = new Uint8Array([...authenticatorData, ...note]);
    const compact = compactSignature(signature);
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, compact, signed);
  } catch {
    return false;
  }
}
