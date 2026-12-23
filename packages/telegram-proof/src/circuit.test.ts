/**
 * What the circuit accepts and what it refuses, with the compiled circuit that people prove
 * with. Solving it is enough to know: no proof is made here (prove.test.ts makes some).
 *
 * This shows that nobody can cheat with false inputs. It cannot show that the circuit has no
 * gap for somebody who bends the program that solves it: see circuits/README.md.
 */
import { Noir } from "@noir-lang/noir_js";
import { describe, expect, it } from "vitest";
import {
  APP,
  LONGEST,
  MADE_AT,
  NUMBER,
  SHORTEST,
  SOMEBODY_ELSES,
  TEXT,
  answerFor,
  halves,
  identifierOf,
  inputsFor,
  padded,
  payloadOf,
  sha256,
  signedText,
  without,
  type Answer,
  type Claims,
} from "./fake-answers.ts";
import type { CircuitInputs } from "./inputs.ts";
import { circuit } from "./node.ts";

const noir = new Noir(circuit);
const solve = (inputs: CircuitInputs) => noir.execute(inputs);

/** An answer with a longer and longer `sub`, until its text has the length that is wanted. */
function answerOfLength(isWanted: (letters: number) => boolean): Answer {
  for (let n = 1; n < TEXT; n++) {
    // Three bytes are four letters. A longer name of the key reaches the lengths in between.
    for (const kid of ["oidc-1", "oidc-10"]) {
      const answer = answerFor(NUMBER, (claims) => ({ ...claims, sub: `"${"7".repeat(n)}"` }), {
        header: `{"alg":"RS256","kid":"${kid}","typ":"JWT"}`,
      });
      if (isWanted(signedText(answer).length)) return answer;
    }
  }
  throw new Error("No answer has this length.");
}

describe("the circuit accepts", () => {
  const answers: [name: string, answer: () => Answer][] = [
    ["an answer as Telegram writes it", () => answerFor()],
    [
      "a header in another order",
      () => answerFor(NUMBER, undefined, { header: '{"alg":"RS256","typ":"JWT","kid":"oidc-1"}' }),
    ],
    [
      "a number with a plus",
      () => answerFor(NUMBER, (claims) => ({ ...claims, phone_number: `"+${NUMBER}"` })),
    ],
    [
      "a person with a name, a user name and a picture",
      () =>
        answerFor(NUMBER, (claims) => ({
          name: String.raw`"Ada \u0130nan"`,
          given_name: '"Ada"',
          picture: String.raw`"https:\/\/t.me\/i\/userpic\/320\/abcdefghijklmnop.jpg"`,
          preferred_username: '"ada"',
          ...claims,
        })),
    ],
    ["the shortest number there can be", () => answerFor(SHORTEST)],
    ["the longest number there can be", () => answerFor(LONGEST)],
    [
      "a number that is called verified",
      () => answerFor(NUMBER, (claims) => ({ ...claims, phone_number_verified: "true" })),
    ],
    [
      "the time as the last claim, with no comma behind it",
      () => answerFor(NUMBER, ({ iat, ...claims }) => ({ ...claims, iat: iat! })),
    ],
    ["another version of the lookup key", () => answerFor(NUMBER, undefined, { keyVersion: 7 })],
    ["an answer as long as it may be", () => answerOfLength((letters) => letters === TEXT)],
  ];
  it.each(answers)("%s", async (_name, answer) => {
    await expect(solve(inputsFor(answer()))).resolves.toBeDefined();
  });

  // SHA-256 reads blocks of 64 letters. From 56 on, the length does not fit into the last one any
  // more and gets a block of its own. So these are the places where a mistake would show.
  it.each([0, 1, 55, 56, 57, 63])("a text with %i letters in its last block", async (rest) => {
    const answer = answerOfLength((letters) => letters % 64 === rest);
    await expect(solve(inputsFor(answer))).resolves.toBeDefined();
  });
});

/** Another answer than Telegram's, or none at all: what Telegram did not say. */
describe("the circuit refuses an answer", () => {
  const phone = (text: string) => (claims: Claims) => ({ ...claims, phone_number: text });
  const issuer = (text: string) => (claims: Claims) => ({ ...claims, iss: text });
  const time = (text: string) => (claims: Claims) => ({ ...claims, iat: text });

  const answers: [name: string, why: string, answer: () => Answer][] = [
    [
      "without a number",
      "a claim is not where it is said to be",
      () => answerFor(NUMBER, (claims) => without(claims, "phone_number")),
    ],
    [
      "whose number is called unverified",
      "Telegram has not verified the number",
      () => answerFor(NUMBER, (claims) => ({ ...claims, phone_number_verified: "false" })),
    ],
    [
      "that says so in its first claim",
      "Telegram has not verified the number",
      () => answerFor(NUMBER, (claims) => ({ phone_number_verified: "false", ...claims })),
    ],
    ["with too few digits", "too short for a phone number", () => answerFor("999010")],
    ["with too many digits", "too many digits", () => answerFor(`${LONGEST}0`)],
    [
      "with a zero before the number",
      "a phone number does not begin with a zero",
      () => answerFor(`0${NUMBER}`),
    ],
    [
      "with a zero between the plus and the number",
      "a phone number does not begin with a zero",
      () => answerFor(NUMBER, phone(`"+0${NUMBER}"`)),
    ],
    ["with two pluses", "too short for a phone number", () => answerFor(NUMBER, phone(`"++1"`))],
    [
      "with a letter in the number",
      "not a phone number",
      () => answerFor("12125550", phone('"12125550a23"')),
    ],
    [
      "with a space in the number",
      "not a phone number",
      () => answerFor("12125550", phone('"12125550 123"')),
    ],
    [
      "with the number outside of quotes",
      "a claim is not where it is said to be",
      () => answerFor(NUMBER, phone(NUMBER)),
    ],
    [
      "of somebody else",
      "a claim is not where it is said to be",
      () => answerFor(NUMBER, issuer(String.raw`"https:\/\/oauth.telegram.example"`)),
    ],
    [
      "of somebody whose name begins like Telegram's",
      "a claim is not where it is said to be",
      () => answerFor(NUMBER, issuer(String.raw`"https:\/\/oauth.telegram.org.example"`)),
    ],
    [
      "that does not say who made it",
      "a claim is not where it is said to be",
      () => answerFor(NUMBER, (claims) => without(claims, "iss")),
    ],
    [
      "with the time in quotes",
      "the time is not a number",
      () => answerFor(NUMBER, time(`"${MADE_AT}"`)),
    ],
    [
      "with a part of a second",
      "the time is not a number",
      () => answerFor(NUMBER, time(`${MADE_AT}.5`)),
    ],
    [
      "for an app that is not a number",
      "the app is not a number",
      () => answerFor(NUMBER, (claims) => ({ ...claims, aud: `"${APP}x"` })),
    ],
    [
      "for several apps",
      "a claim is not where it is said to be",
      () => answerFor(NUMBER, (claims) => ({ ...claims, aud: `["${APP}"]` })),
    ],
    [
      "for an app whose number only begins like ours",
      "made for another app",
      () => answerFor(NUMBER, (claims) => ({ ...claims, aud: `"${APP}0"` })),
    ],
    [
      "with a longer nonce",
      "the nonce is longer",
      () =>
        answerFor(NUMBER, (claims) => ({ ...claims, nonce: `${claims.nonce!.slice(0, -1)}0"` })),
    ],
    [
      "with a nonce in capitals",
      "made for another wallet",
      () => answerFor(NUMBER, (claims) => ({ ...claims, nonce: claims.nonce!.toUpperCase() })),
    ],
  ];
  it.each(answers)("%s", async (_name, why, answer) => {
    await expect(solve(inputsFor(answer()))).rejects.toThrow(why);
  });
});

/** Telegram did sign the answer, and the person says something else about it. */
describe("the circuit refuses, for a real answer,", () => {
  const answer = answerFor();
  const honest = inputsFor(answer);
  const change = (inputs: Partial<CircuitInputs>) => () => ({ ...honest, ...inputs });
  const elses = halves(identifierOf(SOMEBODY_ELSES, answer));

  /** The same text with something behind it, where a place in the payload begins. */
  function appended(payload: string) {
    const text = signedText(answer);
    const start = text.length + ((4 - ((text.length - honest.dot - 1) % 4)) % 4);
    const added = text.padEnd(start, "A") + Buffer.from(payload).toString("base64url");
    const letters = padded(added);
    letters.fill(0, text.length, start);
    const shift = ((start - honest.dot - 1) / 4) * 3;
    return { letters, at: (claim: string) => shift + payload.indexOf(`"${claim}":`) };
  }
  const forged = payloadOf(
    answerFor(SOMEBODY_ELSES, (claims) => ({
      ...without(claims, "sub"),
      nonce: answer.claims.nonce!,
    })),
  );

  /** A person can call themselves anything, also something that looks like a claim. */
  function namedLike(name: string, inside: (text: string) => string) {
    const injected = answerFor(NUMBER, (claims) => ({ name: inside(name), ...claims }));
    const at = payloadOf(injected).indexOf("phone_number") - 1;
    return {
      ...inputsFor(injected),
      phone_at: at,
      identifier: halves(identifierOf(SOMEBODY_ELSES, injected)),
    };
  }
  const NAME = `x","phone_number":"${SOMEBODY_ELSES}","y`;

  const attacks: [name: string, why: string, inputs: () => CircuitInputs][] = [
    [
      "a number that is added behind the signed letters",
      "letters behind the signed text",
      () => {
        const { letters, at } = appended(forged);
        return { ...honest, text: letters, phone_at: at("phone_number"), identifier: elses };
      },
    ],
    [
      "a whole answer that is added behind the signed letters",
      "letters behind the signed text",
      () => {
        const { letters, at } = appended(forged);
        const places = {
          iss_at: at("iss"),
          aud_at: at("aud"),
          iat_at: at("iat"),
          nonce_at: at("nonce"),
          phone_at: at("phone_number"),
        };
        return { ...honest, text: letters, ...places, identifier: elses };
      },
    ],
    [
      "a number inside the person's name",
      "a claim is not where it is said to be",
      () => namedLike(NAME, JSON.stringify),
    ],
    [
      "a number inside a name whose quotes are written as codes",
      "a claim is not where it is said to be",
      () => namedLike(NAME, (text) => `"${text.replaceAll('"', String.raw`\u0022`)}"`),
    ],
    [
      "one letter behind the signed text",
      "letters behind the signed text",
      change({ text: honest.text.with(TEXT - 1, 65) }),
    ],
    [
      "one changed letter",
      "not what was signed",
      change({ text: honest.text.with(100, honest.text[100]! ^ 1) }),
    ],
    ["a shorter text", "not what was signed", change({ length: honest.length - 1 })],
    ["a longer text", "not what was signed", change({ length: honest.length + 1 })],
    [
      "a text longer than there is room for",
      "Cannot satisfy constraint",
      change({ length: TEXT + 1 }),
    ],
    ["no text at all", "not what was signed", change({ length: 0 })],
    [
      "the hash of another answer",
      "not what was signed",
      change({ signed: halves(sha256(signedText(answerFor()))) }),
    ],
    [
      "a hash with its halves changed over",
      "not what was signed",
      change({ signed: honest.signed.toReversed() }),
    ],
    ["another place for the dot", "no dot there", change({ dot: honest.dot + 1 })],
    ["a dot outside of the text", "Index out of bounds", change({ dot: TEXT })],
    [
      "the identifier of another number",
      "the identifier of another number",
      change({ identifier: elses }),
    ],
    [
      "an identifier with its halves changed over",
      "the identifier of another number",
      change({ identifier: honest.identifier.toReversed() }),
    ],
    [
      "another pepper than the identifier's",
      "the identifier of another number",
      change({ pepper: Array<number>(32).fill(9) }),
    ],
    [
      "another key version than the identifier's",
      "the identifier of another number",
      change({ key_version: [0, 0, 0, 2] }),
    ],
    ["another app", "made for another app", change({ app: "9181814318" })],
    ["another time", "made at another time", change({ made_at: String(MADE_AT + 1) })],
    [
      "another wallet",
      "made for another wallet",
      change({ tie: halves(sha256("another")), tie_bytes: [...sha256("another")] }),
    ],
    [
      "another secret than the one in the nonce",
      "made for another wallet",
      change({ salt: Array<number>(16).fill(1) }),
    ],
    [
      "a tie that is not made of its bytes",
      "not the bytes of the tie",
      change({ tie: halves(sha256("another")) }),
    ],
    [
      "a claim that stands somewhere else",
      "a claim is not where it is said to be",
      change({ phone_at: honest.aud_at }),
    ],
    [
      "a claim that begins one letter later",
      "a claim is not where it is said to be",
      change({ phone_at: honest.phone_at + 1 }),
    ],
    ["a claim outside of the answer", "Index out of bounds", change({ phone_at: 100_000 })],
    [
      "a claim at the largest place there is",
      "Index out of bounds",
      change({ phone_at: 2 ** 32 - 1 }),
    ],
  ];
  it.each(attacks)("%s", async (_name, why, inputs) => {
    await expect(solve(inputs())).rejects.toThrow(why);
  });
});
