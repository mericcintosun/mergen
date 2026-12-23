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
export const TEXT = 1792;

/** Telegram's header, letter for letter. */
export const HEADER = '{"alg":"RS256","typ":"JWT","kid":"oidc-1"}';

/** The text of each claim, by its name. They stand in the answer in this order. */
export type Claims = Record<string, string>;

/** The same claims without one of them. */
export const without = (claims: Claims, name: string): Claims =>
  Object.fromEntries(Object.entries(claims).filter(([other]) => other !== name));

/**
 * A text as Telegram writes it: as JSON, with a backslash before each slash, and each letter
 * outside ASCII as a backslash, a "u" and four small hexadecimal letters.
 */
export const written = (text: string): string =>
  JSON.stringify(text)
    .replaceAll("/", String.raw`\/`)
    .replace(/[^\0-\x7f]/gu, (letter) =>
      Array.from(
        { length: letter.length },
        (_, i) => String.raw`\u${letter.charCodeAt(i).toString(16).padStart(4, "0")}`,
      ).join(""),
    );

/** The three claims of somebody's name, as Telegram makes them of the two names it knows. */
export const nameOf = (given: string, family = ""): Claims => ({
  name: written(family ? `${given} ${family}` : given),
  given_name: written(given),
  family_name: written(family),
});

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

/**
 * What Telegram signs when the person behind `digits` logs in. The claims, their order and the
 * way they are written are Telegram's. The person is made up: one short name with a letter
 * outside ASCII, a picture and a user name.
 */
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
    // Telegram gives its answer 30 seconds.
    exp: `${MADE_AT + 30}`,
    iat: `${MADE_AT}`,
    iss: String.raw`"https:\/\/oauth.telegram.org"`,
    phone_number: `"${digits}"`,
    phone_number_verified: "true",
    ...nameOf("Bengü"),
    picture: written("https://t.me/i/userpic/320/ThisIsNotARealPictureOfAnybody0123456789abc.jpg"),
    preferred_username: '"bengu_pretend"',
    id: '"7123456789"',
    nonce: `"${nonce}"`,
  };
  return {
    header: HEADER,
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

/**
 * An answer whose signed text has exactly so many letters: for somebody whose name is one
 * letter many times over, with a user name as long as it takes. Every letter of the name
 * stands in the answer twice, so the user name fills what is left.
 */
export function answerOfLength(
  letters: number,
  {
    letter = "x",
    header = HEADER,
    change = (claims) => claims,
  }: { letter?: string; header?: string; change?: (claims: Claims) => Claims } = {},
): Answer {
  const called = (count: number, user: number) =>
    answerFor(
      NUMBER,
      (claims) => ({
        ...change(claims),
        ...nameOf(letter.repeat(count)),
        preferred_username: `"${"u".repeat(user)}"`,
      }),
      { header },
    );
  const bytes = (answer: Answer) => Buffer.byteLength(payloadOf(answer));
  // Three bytes are four letters. One or two bytes at the end are two or three letters more,
  // so no payload has one letter more than a multiple of four.
  const behind = letters - base64Url(header).length - 1;
  const wanted = Math.floor(behind / 4) * 3 + [0, NaN, 1, 2][behind % 4]!;
  const more = wanted - bytes(called(1, 5));
  const each = bytes(called(2, 5)) - bytes(called(1, 5));
  for (let user = 5; user <= 32; user++) {
    const count = 1 + (more - (user - 5)) / each;
    if (Number.isInteger(count) && count >= 1) return called(count, user);
  }
  throw new Error("No answer has this length.");
}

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
