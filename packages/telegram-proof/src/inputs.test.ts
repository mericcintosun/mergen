import { describe, expect, it } from "vitest";
import { proofIn, proofInputs, publicValues } from "./inputs.ts";
import {
  APP,
  MADE_AT,
  NUMBER,
  answerFor,
  identifierOf,
  inputsFor,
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

  it("have the right places when a name has letters of several bytes", async () => {
    const answer = answerFor(NUMBER, (claims) => ({ name: '"Ada İnan 🏹"', ...claims }));
    expect(await proofInputs(requestFor(answer))).toEqual(inputsFor(answer));
  });

  it("take a name for a name, also when it looks like a claim", async () => {
    const name = JSON.stringify('x","phone_number":"12125550199","y');
    const answer = answerFor(NUMBER, (claims) => ({ name, ...claims }));
    expect(await proofInputs(requestFor(answer))).toEqual(inputsFor(answer));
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

/** 768 letters or fewer, of which more than 744 are the payload. */
function longPayload() {
  for (let n = 1; ; n++) {
    const name = `"${"x".repeat(n)}"`;
    const short = { header: '{"alg":"RS256"}' };
    const request = requestFor(answerFor(NUMBER, (claims) => ({ name, ...claims }), short));
    if (request.signed.split(".")[1]!.length > 744) return request;
  }
}

describe("an answer that cannot be proved", () => {
  const change = (inside: (claims: Claims) => Claims) => requestFor(answerFor(NUMBER, inside));
  const lacking = (name: string) => change((claims) => without(claims, name));
  const answer = requestFor(answerFor());

  const cases: [name: string, why: RegExp, request: Parameters<typeof proofInputs>[0]][] = [
    [
      "is too long",
      /too long: 9\d\d letters, and 768 fit/,
      change((claims) => ({ ...claims, name: `"${"x".repeat(400)}"` })),
    ],
    ["has a payload that is too long, behind a short header", /too long/, longPayload()],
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
