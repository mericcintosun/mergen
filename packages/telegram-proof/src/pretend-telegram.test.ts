/**
 * The pretend Telegram has to write what the real one writes, or the tests and the sandbox
 * would run on answers that nobody ever gets. The claims, their order and the way they are
 * written are Telegram's. The person and every length are made up.
 */
import { createPublicKey, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { APP, MADE_AT, NUMBER, answerFor, payloadOf, signedText } from "./fake-answers.ts";
import { PRETEND_KEY, pretendClaims, pretendLogin } from "./pretend-telegram.ts";

const NONCE = "0123456789abcdef".repeat(4);
const login = { number: `+${NUMBER}`, nonce: NONCE, app: APP, madeAt: MADE_AT };

const SHAPE = new RegExp(
  String.raw`^\{"sub":"\d+","aud":"\d+","exp":\d{10},"iat":\d{10},` +
    String.raw`"iss":"https:\\/\\/oauth\.telegram\.org","phone_number":"\d+",` +
    String.raw`"phone_number_verified":true,"name":"(?:[a-z ]|\\u[0-9a-f]{4})+",` +
    String.raw`"given_name":"(?:[a-z ]|\\u[0-9a-f]{4})+","family_name":"(?:[a-z ]|\\u[0-9a-f]{4})*",` +
    String.raw`"picture":"https:\\/\\/t\.me\\/i\\/userpic\\/\d+\\/[\w.-]+",` +
    String.raw`"preferred_username":"\w+","id":"\d+","nonce":"[0-9a-f]{64}"\}$`,
  "i",
);

const textOf = (part: string) => Buffer.from(part, "base64url").toString();
const claimsOf = (payload: string) => JSON.parse(payload) as Record<string, unknown>;

describe("the pretend Telegram", () => {
  it("writes its answer as the real one does, letter for letter", async () => {
    const [header, payload, signature, ...more] = (await pretendLogin(login)).split(".");
    expect(more).toHaveLength(0);
    expect(textOf(header!)).toBe('{"alg":"RS256","typ":"JWT","kid":"oidc-1"}');
    expect(textOf(payload!)).toMatch(SHAPE);
    expect(textOf(payload!)).toBe(pretendClaims(login));
    expect([header!.length, payload!.length, signature!.length]).toEqual([56, 618, 342]);
  });

  it("says what was asked of it, and gives its answer 30 seconds", () => {
    const claims = claimsOf(pretendClaims(login));
    expect(claims).toMatchObject({
      aud: APP,
      iat: MADE_AT,
      exp: MADE_AT + 30,
      iss: "https://oauth.telegram.org",
      phone_number: NUMBER,
      phone_number_verified: true,
      nonce: NONCE,
    });
    expect(Object.keys(claims).at(-1)).toBe("nonce");
    expect(claims.id).toMatch(/^\d{10}$/);
    expect(claims.sub).toMatch(/^\d{19}$/);
    expect(claims.picture).toHaveLength(74);
  });

  it("writes the same as the tests' own answers, which are made by hand", () => {
    const answer = answerFor(NUMBER, (claims) => ({ ...claims, nonce: `"${NONCE}"` }));
    // Only the made-up identifiers of the two people differ.
    const shapeOf = (payload: string) => payload.replace(/"(sub|id)":"\d+"/g, '"$1":"9"');
    expect(shapeOf(pretendClaims(login))).toBe(shapeOf(payloadOf(answer)));
    expect(signedText(answer)).toHaveLength(675);
  });

  it("signs with the key that the sandbox's contract holds", async () => {
    const token = await pretendLogin(login);
    const signed = token.slice(0, token.lastIndexOf("."));
    const key = createPublicKey({
      key: { kty: "RSA", e: "AQAB", n: Buffer.from(PRETEND_KEY).toString("base64url") },
      format: "jwk",
    });
    const signature = Buffer.from(token.slice(signed.length + 1), "base64url");
    expect(verify("sha256", Buffer.from(signed), key, signature)).toBe(true);
    expect(verify("sha256", Buffer.from(`${signed}A`), key, signature)).toBe(false);
  });
});

describe("somebody at the pretend Telegram", () => {
  it("with two names is called by both, and by each", () => {
    const payload = pretendClaims({ ...login, givenName: "Ada", familyName: "İnan" });
    expect(payload).toContain(
      String.raw`"name":"Ada \u0130nan","given_name":"Ada","family_name":"\u0130nan",`,
    );
    expect(claimsOf(payload)).toMatchObject({
      name: "Ada İnan",
      given_name: "Ada",
      family_name: "İnan",
    });
  });

  it.each([
    ["letters of other alphabets", "Имя Фамилия", 6 * 10 + 1],
    ["signs", "名字", 6 * 2],
    ["an emoji, which is two codes", "🏹", 12],
    ["a quote, a backslash and a slash", String.raw`"\/`, 6],
  ])(
    "with %s in their name gets every one of them as Telegram writes it",
    (_what, name, length) => {
      const payload = pretendClaims({ ...login, givenName: name });
      expect(payload).toMatch(/^[\x20-\x7e]+$/);
      expect(payload).not.toMatch(/[^\\]\//);
      expect(payload).not.toMatch(/\\u[0-9a-f]{0,3}[A-F]/);
      expect(claimsOf(payload)).toMatchObject({ name, given_name: name, family_name: "" });
      const written = /"given_name":"(.*)","family_name"/.exec(payload)![1];
      expect(written).toHaveLength(length);
    },
  );

  it("with a long name gets all of it, each letter twice", () => {
    const [givenName, familyName] = ["x".repeat(200), "y".repeat(200)];
    const payload = pretendClaims({ ...login, givenName, familyName });
    expect(claimsOf(payload).name).toBe(`${givenName} ${familyName}`);
    expect(payload.length - pretendClaims({ ...login, givenName: "", familyName: "" }).length).toBe(
      2 * 400 + 1,
    );
  });

  it("without a picture or without a user name has no such claim", () => {
    const all = Object.keys(claimsOf(pretendClaims(login)));
    const lacking = (person: object) => {
      const claims = Object.keys(claimsOf(pretendClaims({ ...login, ...person })));
      return all.filter((name) => !claims.includes(name));
    };
    expect(lacking({ picture: null })).toEqual(["picture"]);
    expect(lacking({ userName: null })).toEqual(["preferred_username"]);
    expect(lacking({ picture: null, userName: null })).toEqual(["picture", "preferred_username"]);
  });
});
