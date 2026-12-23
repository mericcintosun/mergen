/**
 * From Telegram's answer to what the circuit asks for (`main` in
 * circuits/telegram-number/src/main.nr), and from the prover's output to the proof.
 *
 * The answer holds a phone number, so no error in here repeats anything that stands in it.
 */
import {
  bytesToHex,
  concatBytes,
  deriveNumberIdentifier,
  hexToBytes,
  u32be,
  utf8ToBytes,
} from "@mergenpay/core";
import type { ProofRequest } from "@mergenpay/sdk";
import { PROOF_BYTES } from "./circuit.ts";

/**
 * The longest answer that fits into the circuit: header, dot and payload, as they are signed.
 * It is `TEXT` in the circuit, which says why it is this much. The payload has no limit of its
 * own: the circuit reads as many letters behind the dot as the whole text can have.
 */
const TEXT = 1792;

/** Named as in the circuit. The first five are public. A large number is "0x…" or digits. */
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

/** 32 bytes as two numbers of 16 bytes: one alone could be larger than the circuit's field. */
const halves = (bytes: Uint8Array) =>
  [bytes.subarray(0, 16), bytes.subarray(16)].map((half) => `0x${bytesToHex(half)}`);

function listOf(name: string, bytes: Uint8Array, length: number): number[] {
  if (bytes.length !== length) throw new TypeError(`The ${name} has to have ${length} bytes.`);
  return [...bytes];
}

/**
 * The inputs of the circuit. Rejects when Telegram's answer cannot be proved: it is too long,
 * or something that the circuit looks for is missing or written in another way.
 */
export async function proofInputs(request: ProofRequest): Promise<CircuitInputs> {
  const { signed, pepper, keyVersion, tie, salt } = request;
  const [header, payload, ...more] = signed.split(".");
  if (!header || !payload || more.length > 0) {
    throw new Error("Not what Telegram signed: that is two parts with a dot between them.");
  }
  if (signed.length > TEXT) {
    throw new Error(`Telegram's answer is too long: ${signed.length} letters, and ${TEXT} fit.`);
  }

  // One letter for each byte, so a place in here is a place in the circuit's list of bytes.
  const claims = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
  /** Where a claim begins, and what it says. */
  const claim = (name: string, form: RegExp): [at: number, value: string] => {
    // Inside a text of JSON every quote has a backslash before it, so this is always a name.
    const at = claims.indexOf(`"${name}":`);
    if (at < 0) throw new Error(`Telegram's answer has no "${name}".`);
    const found = form.exec(claims.slice(at + name.length + 3));
    if (!found) throw new Error(`Telegram's answer has a "${name}" that the circuit cannot read.`);
    return [at, found[1] ?? ""];
  };
  const [iss_at] = claim("iss", /^"https:\\\/\\\/oauth\.telegram\.org"/);
  const [aud_at, app] = claim("aud", /^"([0-9]{1,20})"/);
  const [iat_at, made_at] = claim("iat", /^([0-9]{1,12})[,}]/);
  const [nonce_at] = claim("nonce", /^"[0-9a-f]{64}"/);
  const [phone_at, digits] = claim("phone_number", /^"\+?([1-9][0-9]{6,14})"/);

  const text = utf8ToBytes(signed);
  return {
    signed: halves(new Uint8Array(await crypto.subtle.digest("SHA-256", text))),
    identifier: halves(hexToBytes(deriveNumberIdentifier(`+${digits}`, pepper, keyVersion))),
    tie: halves(tie),
    app,
    made_at,
    text: [...text, ...new Array<number>(TEXT - text.length).fill(0)],
    length: text.length,
    dot: header.length,
    iss_at,
    aud_at,
    iat_at,
    nonce_at,
    phone_at,
    salt: listOf("salt", salt, 16),
    tie_bytes: listOf("tie", tie, 32),
    pepper: listOf("pepper", pepper, 32),
    key_version: [...u32be(keyVersion)],
  };
}

/** The public values, 32 bytes each, in the order in which the contract puts them together. */
export function publicValues(inputs: CircuitInputs): Uint8Array<ArrayBuffer> {
  const { signed, identifier, tie, app, made_at } = inputs;
  const values = [...signed, ...identifier, ...tie, app, made_at];
  return concatBytes(...values.map((v) => hexToBytes(BigInt(v).toString(16).padStart(64, "0"))));
}

/** The proof alone. A prover puts the public values before it, and they have to be these. */
export function proofIn(output: Uint8Array, inputs: CircuitInputs): Uint8Array<ArrayBuffer> {
  const values = publicValues(inputs);
  if (
    output.length !== values.length + PROOF_BYTES ||
    values.some((byte, i) => byte !== output[i])
  ) {
    throw new Error("The prover gave something else than this proof.");
  }
  return Uint8Array.from(output.subarray(values.length));
}
