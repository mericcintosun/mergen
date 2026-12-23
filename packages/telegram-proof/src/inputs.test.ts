import { describe, expect, it } from "vitest";
import { proofIn, proofInputs, publicValues } from "./inputs.ts";
import {
  APP,
  MADE_AT,
  NUMBER,
  SOMEBODY_ELSES,
  TEXT,
  answerFor,
  answerOfLength,
  identifierOf,
  inputsFor,
  nameOf,
  payloadOf,
  sha256,
  signedText,
  without,
  type Answer,
  type Claims,
} from "./fake-answers.ts";
import { PROOF_BYTES } from "./circuit.ts";

const requestFor = (answer: Answer) => ({ ...answer, signed: signedText(answer) });

describe("the circuit's inputs", () => {
  it("are read out of Telegram's answer", async () => {
    const answer = answerFor();
    expect(await proofInputs(requestFor(answer))).toEqual(inputsFor(answer));
  });

  it("are the same for a number with a plus", async () => {
    const answer = answerFor(NUMBER, (claims) => ({ ...claims, phone_number: `"+${NUMBER}"` }));
    expect(await proofInputs(requestFor(answer))).toEqual(inputsFor(answer));
  });

  it("are read out of an answer for somebody with two names in other letters", async () => {
    const answer = answerFor(NUMBER, (claims) => ({ ...claims, ...nameOf("Имя", "Фамилия") }));
    expect(payloadOf(answer)).toMatch(/^[\x20-\x7e]+$/);
    expect(await proofInputs(requestFor(answer))).toEqual(inputsFor(answer));
  });

  // Telegram writes such letters as codes. If it ever does not, the places still have to be
  // counted in bytes, as the circuit counts them.
  it("have the right places behind a name with letters of several bytes", async () => {
    const answer = answerFor(NUMBER, (claims) => ({ ...claims, name: '"Ada İnan 🏹"' }));
    const inputs = await proofInputs(requestFor(answer));
    expect(inputs).toEqual(inputsFor(answer));
    expect(inputs.nonce_at).toBe(Buffer.from(payloadOf(answer)).indexOf('"nonce":'));
  });

  it("are read out of the longest answer that fits", async () => {
    const answer = answerOfLength(TEXT);
    const inputs = await proofInputs(requestFor(answer));
    expect(inputs).toEqual(inputsFor(answer));
    expect(inputs.length).toBe(TEXT);
    expect(inputs.text).toHaveLength(TEXT);
    expect(inputs.text.at(-1)).not.toBe(0);
  });

  // The name stands before the nonce. A name that was taken for a claim would let somebody
  // choose the wallet of the proof, or, with another order of the claims, the number.
  it("take a name for a name, also when it holds the text of a claim", async () => {
    const other = answerFor().claims.nonce!;
    const name = `x","nonce":${other},"phone_number":"${SOMEBODY_ELSES}","y`;
    const answer = answerFor(NUMBER, (claims) => ({ ...claims, ...nameOf(name) }));
    const payload = payloadOf(answer);
    // It is in there twice, as Telegram writes a quote: with a backslash before it.
    expect(payload.split(String.raw`\"nonce\":\"${other.slice(1, -1)}\"`)).toHaveLength(3);

    const inputs = await proofInputs(requestFor(answer));
    expect(inputs).toEqual(inputsFor(answer));
    expect(inputs.nonce_at).toBe(payload.lastIndexOf('"nonce":'));
    expect(inputs.nonce_at).toBeGreaterThan(payload.indexOf('"id":'));
    expect(inputs.phone_at).toBeLessThan(payload.indexOf('"name":'));
    expect(payload.slice(inputs.nonce_at + 8, inputs.nonce_at + 74)).toBe(answer.claims.nonce);
  });

  it("take the name for a name when it stands before the number as well", async () => {
    const name = nameOf(`x","phone_number":"${SOMEBODY_ELSES}","y`);
    const answer = answerFor(NUMBER, ({ phone_number, ...claims }) => ({
      ...name,
      ...claims,
      ...name,
      phone_number: phone_number!,
    }));
    const payload = payloadOf(answer);
    expect(payload.indexOf(SOMEBODY_ELSES)).toBeLessThan(payload.indexOf(NUMBER));

    const inputs = await proofInputs(requestFor(answer));
    expect(inputs).toEqual(inputsFor(answer));
    expect(payload.startsWith(`"phone_number":"${NUMBER}"`, inputs.phone_at)).toBe(true);
  });
});

describe("the public values", () => {
  it("are 256 bytes, put together as the contract does it", async () => {
    const answer = answerFor();
    const inputs = await proofInputs(requestFor(answer));
    // push_halves and push_number in contracts/telegram-attester/src/lib.rs
    const pushHalves = (hash: Uint8Array) =>
      [hash.subarray(0, 16), hash.subarray(16)].flatMap((half) => [new Uint8Array(16), half]);
    const pushNumber = (value: bigint) => {
      const bytes = Buffer.alloc(32);
      bytes.writeBigUInt64BE(value, 24);
      return [bytes];
    };
    const expected = Buffer.concat([
      ...pushHalves(sha256(signedText(answer))),
      ...pushHalves(identifierOf(NUMBER, answer)),
      ...pushHalves(answer.tie),
      ...pushNumber(BigInt(APP)),
      ...pushNumber(BigInt(MADE_AT)),
    ]);
    expect(expected).toHaveLength(256);
    expect(Buffer.from(publicValues(inputs)).equals(expected)).toBe(true);
  });

  it("are cut off the proof, and have to be the ones that were asked for", () => {
    const inputs = inputsFor(answerFor());
    const values = publicValues(inputs);
    const proof = new Uint8Array(PROOF_BYTES).fill(7);
    const output = Buffer.concat([values, proof]);
    expect(proofIn(output, inputs)).toEqual(proof);
    expect(() => proofIn(output, inputsFor(answerFor()))).toThrow("something else");
    expect(() => proofIn(output.subarray(0, -1), inputs)).toThrow("something else");
  });
});

describe("an answer that cannot be proved", () => {
  const change = (inside: (claims: Claims) => Claims) => requestFor(answerFor(NUMBER, inside));
  const lacking = (name: string) => change((claims) => without(claims, name));
  const answer = requestFor(answerFor());

  const cases: [name: string, why: RegExp, request: Parameters<typeof proofInputs>[0]][] = [
    [
      "is one letter too long",
      /too long: 1793 letters, and 1792 fit/,
      requestFor(answerOfLength(TEXT + 1)),
    ],
    [
      "is one letter too long, behind a short header",
      /too long: 1793 letters, and 1792 fit/,
      requestFor(answerOfLength(TEXT + 1, { header: '{"alg":"RS256","typ":"JWT"}' })),
    ],
    [
      "is much too long",
      /too long: \d{4} letters, and 1792 fit/,
      change((claims) => ({ ...claims, ...nameOf("x".repeat(1000)) })),
    ],
    ["has no number", /has no "phone_number"/, lacking("phone_number")],
    ["has no app", /has no "aud"/, lacking("aud")],
    ["has no time", /has no "iat"/, lacking("iat")],
    ["has no nonce", /has no "nonce"/, lacking("nonce")],
    ["does not say who made it", /has no "iss"/, lacking("iss")],
    [
      "is not Telegram's",
      /"iss" that the circuit cannot read/,
      change((claims) => ({ ...claims, iss: '"https://example.com"' })),
    ],
    [
      "has a number that is none",
      /"phone_number" that the circuit cannot read/,
      change((claims) => ({ ...claims, phone_number: `"0${NUMBER}"` })),
    ],
    ["still has its signature", /two parts/, { ...answer, signed: `${answer.signed}.c2ln` }],
    ["is only a payload", /two parts/, { ...answer, signed: answer.signed.split(".")[1]! }],
    ["is empty", /two parts/, { ...answer, signed: "" }],
    ["comes with half a pepper", /32 bytes/, { ...answer, pepper: answer.pepper.subarray(16) }],
    ["comes with half a tie", /tie has to have 32/, { ...answer, tie: answer.tie.subarray(16) }],
    ["comes with half a salt", /salt has to have 16/, { ...answer, salt: answer.salt.subarray(8) }],
  ];
  it.each(cases)("%s: it says so, and not the number", async (_name, why, request) => {
    const error: unknown = await proofInputs(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    const { message, stack } = error as Error;
    expect(message).toMatch(why);
    expect(`${message} ${stack}`).not.toContain(NUMBER.slice(-7));
  });
});
