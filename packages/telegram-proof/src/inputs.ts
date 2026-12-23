/**
 * What the circuit asks for (`main` in circuits/telegram-number/src/main.nr), from Telegram's
 * answer. No error in here says what stands in the answer: it holds a phone number.
 */
import {
  concatBytes,
  deriveNumberIdentifier,
  hexToBytes,
  u32be,
  utf8ToBytes,
} from "@mergenpay/core";
import type { ProofRequest } from "@mergenpay/sdk";

/** The longest answer that fits: header, dot and payload, as they are signed. */
const TEXT = 768;
/** The longest payload that fits: 186 groups of four letters. */
const PAYLOAD = 744;

/** The names are the circuit's own. A number of 16 bytes is written "0x…", others in digits. */
export type CircuitInputs = {
  signed: string[];
  identifier: string[];
  tie: string[];
  app: string;
  made_at: string;
  text: number[];
  length: number;
  dot: number;
  iss_at: number;
  aud_at: number;
  iat_at: number;
  nonce_at: number;
  phone_at: number;
  salt: number[];
  tie_bytes: number[];
  pepper: number[];
  key_version: number[];
};

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** 32 bytes as two numbers of 16 bytes: one alone could be larger than the circuit's field. */
const halves = (bytes: Uint8Array) => [
  `0x${hex(bytes.subarray(0, 16))}`,
  `0x${hex(bytes.subarray(16))}`,
];

const bytesOf = (name: string, bytes: Uint8Array, length: number): number[] => {
  if (bytes.length !== length) throw new TypeError(`The ${name} must be ${length} bytes`);
  return [...bytes];
};

/**
 * The inputs of the circuit, public and private. Throws when the answer cannot be proved: it is
 * too long, or it lacks something that the circuit looks for.
 */
export async function proofInputs(request: ProofRequest): Promise<CircuitInputs> {
  const { signed, pepper, keyVersion, tie, salt } = request;
  const dot = signed.indexOf(".");
  if (dot < 1) throw new Error("This is not an answer of Telegram's: it has no dot");
  if (signed.length > TEXT || signed.length - dot - 1 > PAYLOAD) {
    throw new Error(`Telegram's answer is too long to prove: ${signed.length} letters of ${TEXT}`);
  }

  // One letter for each byte, so that a place in this text is a place in the payload.
  const payload = atob(
    signed
      .slice(dot + 1)
      .replace(/-/g, "+")
      .replace(/_/g, "/"),
  );
  // Inside a text of JSON every quote has a backslash before it. So `"name":` is always a name.
  const at = (claim: string) => {
    const place = payload.indexOf(`"${claim}":`);
    if (place < 0) throw new Error(`Telegram's answer has no "${claim}"`);
    return place;
  };
  const value = (claim: string, pattern: RegExp) => {
    const found = pattern.exec(payload.slice(at(claim) + claim.length + 3));
    if (!found) throw new Error(`Telegram's answer has a "${claim}" of another form`);
    return found[1]!;
  };

  const text = utf8ToBytes(signed);
  const digits = value("phone_number", /^"\+?([1-9][0-9]{6,14})"/);
  const identifier = hexToBytes(deriveNumberIdentifier(`+${digits}`, pepper, keyVersion));
  return {
    signed: halves(new Uint8Array(await crypto.subtle.digest("SHA-256", text))),
    identifier: halves(identifier),
    tie: halves(tie),
    app: value("aud", /^"([0-9]{1,20})"/),
    made_at: value("iat", /^([0-9]{1,12})[,}]/),
    text: [...text, ...new Array<number>(TEXT - text.length).fill(0)],
    length: text.length,
    dot,
    iss_at: at("iss"),
    aud_at: at("aud"),
    iat_at: at("iat"),
    nonce_at: at("nonce"),
    phone_at: at("phone_number"),
    salt: bytesOf("salt", salt, 16),
    tie_bytes: bytesOf("tie", tie, 32),
    pepper: bytesOf("pepper", pepper, 32),
    key_version: [...u32be(keyVersion)],
  };
}

/** The public values as the contract puts them together: 256 bytes, in the circuit's order. */
export function publicValues(inputs: CircuitInputs): Uint8Array<ArrayBuffer> {
  const { signed, identifier, tie, app, made_at } = inputs;
  const values = [...signed, ...identifier, ...tie, app, made_at];
  return concatBytes(...values.map((v) => hexToBytes(BigInt(v).toString(16).padStart(64, "0"))));
}
