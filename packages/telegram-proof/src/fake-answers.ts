/**
 * Answers like Telegram's for the tests, and the circuit's inputs as somebody who cheats would
 * make them. `proofInputs` stops at an answer that cannot be proved. Nothing here does: it is
 * the circuit that has to refuse. The hashes are made here once more, by hand, so that the
 * tests do not take the package's own word for them.
 */
import { createHash, randomBytes } from "node:crypto";
import type { CircuitInputs } from "./inputs.ts";

/** Nobody has these: +1 212 555 01xx is for fiction, and no country has the code 999. */
export const NUMBER = "12125550123";
export const SOMEBODY_ELSES = "12125550199";
export const SHORTEST = "9990100";
export const LONGEST = "999000000000100";

export const APP = "9181814317";
export const MADE_AT = 1_766_463_000;

/** How many letters fit into the circuit. */
export const TEXT = 768;

/** The text of each claim, by its name. They stand in the answer in this order. */
export type Claims = Record<string, string>;

/** The same claims without one of them. */
export const without = (claims: Claims, name: string): Claims =>
  Object.fromEntries(Object.entries(claims).filter(([other]) => other !== name));

export type Answer = {
  header: string;
  claims: Claims;
  /** The digits that the identifier is made of. */
  digits: string;
  app: string;
  madeAt: number;
  tie: Uint8Array;
  salt: Uint8Array;
  pepper: Uint8Array;
  keyVersion: number;
};

export const sha256 = (...parts: (string | Uint8Array)[]): Buffer => {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest();
};

const base64Url = (text: string) => Buffer.from(text).toString("base64url");

/** 32 bytes as the two numbers of 16 bytes that the circuit takes. */
export const halves = (bytes: Uint8Array): string[] =>
  [bytes.subarray(0, 16), bytes.subarray(16)].map((b) => `0x${Buffer.from(b).toString("hex")}`);

/** What Telegram signs when the person behind `digits` logs in, with the claims in its order. */
export function answerFor(
  digits = NUMBER,
  change: (claims: Claims) => Claims = (claims) => claims,
  others: Partial<Answer> = {},
): Answer {
  const [tie, salt, pepper] = [randomBytes(32), randomBytes(16), randomBytes(32)];
  const nonce = sha256(others.tie ?? tie, others.salt ?? salt).toString("hex");
  const claims = {
    sub: '"7712345678901234567"',
    aud: `"${APP}"`,
    exp: `${MADE_AT + 3600}`,
    iat: `${MADE_AT}`,
    // Telegram writes a backslash before each slash.
    iss: String.raw`"https:\/\/oauth.telegram.org"`,
    id: '"712345678"',
    phone_number: `"${digits}"`,
    nonce: `"${nonce}"`,
  };
  return {
    header: '{"alg":"RS256","kid":"oidc-1","typ":"JWT"}',
    claims: change(claims),
    digits,
    app: APP,
    madeAt: MADE_AT,
    tie,
    salt,
    pepper,
    keyVersion: 1,
    ...others,
  };
}

export const payloadOf = ({ claims }: Answer): string =>
  `{${Object.entries(claims)
    .map(([name, value]) => `"${name}":${value}`)
    .join(",")}}`;

/** The part of the answer that Telegram signs. */
export const signedText = (answer: Answer): string =>
  `${base64Url(answer.header)}.${base64Url(payloadOf(answer))}`;

/** The identifier that a number is stored under: "v2" in packages/core/src/identifier.ts. */
export function identifierOf(
  digits: string,
  { pepper, keyVersion }: Pick<Answer, "pepper" | "keyVersion">,
): Buffer {
  const numbers = Buffer.alloc(4);
  numbers.writeUInt32BE(keyVersion);
  const value = Buffer.from(BigInt(digits).toString(16).padStart(14, "0"), "hex");
  return sha256("mergen/v2/id", numbers, pepper, value);
}

/** The letters of a text, with zeros behind them until it is as long as the circuit's. */
export const padded = (text: string): number[] => [
  ...Buffer.alloc(TEXT, 0).fill(text, 0, text.length),
];

/** The circuit's inputs for an answer, as they are. A claim that is missing "stands" at 0. */
export function inputsFor(answer: Answer): CircuitInputs {
  const text = signedText(answer);
  const payload = Buffer.from(payloadOf(answer));
  const at = (claim: string) => Math.max(0, payload.indexOf(`"${claim}":`));
  return {
    signed: halves(sha256(text)),
    identifier: halves(identifierOf(answer.digits, answer)),
    tie: halves(answer.tie),
    app: answer.app,
    made_at: String(answer.madeAt),
    text: padded(text),
    length: text.length,
    dot: text.indexOf("."),
    iss_at: at("iss"),
    aud_at: at("aud"),
    iat_at: at("iat"),
    nonce_at: at("nonce"),
    phone_at: at("phone_number"),
    salt: [...answer.salt],
    tie_bytes: [...answer.tie],
    pepper: [...answer.pepper],
    key_version: [0, 0, 0, answer.keyVersion],
  };
}
