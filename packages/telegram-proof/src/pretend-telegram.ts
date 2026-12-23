/**
 * A pretend Telegram, for tests and for the sandbox. It signs answers of the same shape as the
 * real one, with a key of its own.
 *
 * THE KEY IS PUBLIC ON PURPOSE. Anybody can sign any number with it, so the sandbox proves
 * nothing about anybody. The contract of the public demo holds the key of the real Telegram,
 * and answers from here are worth nothing there.
 */

/** The two primes of the key. Everything else follows from them. */
const P = BigInt(
  "0x" +
    "f5891d60e5618cf075c64636c5614ecdd5e5429e6b6c494c8b19d52c3ebfc16d0a43876b6deac6a827bc72" +
    "7fb2632d2cbad6b7a7e841c37fab1c9672ccb9e43cf69f945f09acb3006dba075a3efe878a02c1e6094a2e" +
    "69a81ee79c413cec9e756dfa0c139930b3d131d255f6fd5948e6c3fd4bce8e4aa168b20e045836a6c519",
);
const Q = BigInt(
  "0x" +
    "beac2d0bce1117a687363881e838cabee753cdf3b027b1a92383fadf480850b3e26ce30b4bb686baaf7ac1" +
    "937a81d02467544f75912e4c4adc806e7cde421b972aa3b13b2a6718ca5c29d0f0604901210dc08db1baac" +
    "1271b1c47dc904a36071c2016922ffa5f0d5e402702c6eb8c5fa127de5e1e22585597faff1ae7b2707ff",
);
const E = 65_537n;

/** The bot that people log in to at the pretend Telegram. */
export const PRETEND_APP = "1234567890";

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

function bytesOf(value: bigint, length: number): Uint8Array<ArrayBuffer> {
  const hex = value.toString(16).padStart(2 * length, "0");
  return Uint8Array.from({ length }, (_, i) => parseInt(hex.slice(2 * i, 2 * i + 2), 16));
}

/** The number that gives 1 when it is multiplied by `a`, modulo `m`. */
function inverse(a: bigint, m: bigint): bigint {
  let [r0, r1, s0, s1] = [m, ((a % m) + m) % m, 0n, 1n];
  while (r1 > 0n) {
    const q = r0 / r1;
    [r0, r1, s0, s1] = [r1, r0 - q * r1, s1, s0 - q * s1];
  }
  return ((s0 % m) + m) % m;
}

/** The public half: the 256 bytes that the sandbox's contract holds as Telegram's key. */
export const PRETEND_KEY = bytesOf(P * Q, 256);

function privateKey(): Promise<CryptoKey> {
  const d = inverse(E, (P - 1n) * (Q - 1n));
  const text = (value: bigint, length: number) => base64Url(bytesOf(value, length));
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "RSA",
      alg: "RS256",
      e: "AQAB",
      n: base64Url(PRETEND_KEY),
      d: text(d, 256),
      p: text(P, 128),
      q: text(Q, 128),
      dp: text(d % (P - 1n), 128),
      dq: text(d % (Q - 1n), 128),
      qi: text(inverse(Q, P), 128),
    },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

/** What the pretend Telegram is asked for. */
export type PretendLogin = {
  /** With its plus. Only made-up numbers, such as +1 212 555 01xx. */
  number: string;
  nonce: string;
  app?: string;
  /** Unix seconds: when the answer is made. */
  madeAt?: number;
};

/** The payload the way Telegram writes it: no spaces, slashes escaped, the nonce last. */
export function pretendClaims({
  number,
  nonce,
  app = PRETEND_APP,
  madeAt = Math.floor(Date.now() / 1000),
}: PretendLogin): string {
  const digits = number.replace(/^\+/, "");
  return (
    `{"iss":"https:\\/\\/oauth.telegram.org","aud":"${app}","sub":"7000000000000000001",` +
    `"iat":${madeAt},"exp":${madeAt + 3600},"id":7000000001,"phone_number":"${digits}",` +
    `"nonce":"${nonce}"}`
  );
}

/** Signs any payload. */
export async function pretendToken(claims: string): Promise<string> {
  const text = (value: string) => base64Url(new TextEncoder().encode(value));
  const signed = `${text('{"alg":"RS256","kid":"oidc-1","typ":"JWT"}')}.${text(claims)}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    await privateKey(),
    new TextEncoder().encode(signed),
  );
  return `${signed}.${base64Url(new Uint8Array(signature))}`;
}

/** Somebody logs in: the answer that Telegram's window would hand to the page. */
export const pretendLogin = (login: PretendLogin): Promise<string> =>
  pretendToken(pretendClaims(login));
