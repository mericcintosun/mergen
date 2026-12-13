import { describe, expect, it } from "vitest";
import { base64ToBytes, bytesToBase64, hexToBytes, u32be } from "./encoding";
import { claimMessage, isIdentifier, revokeMessage } from "./messages";

const OWNER = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const ID = "e8baaf34180ede36eeb19971fa603826cb4773ca2868a5057560fc05f6c339d7";

describe("signed messages", () => {
  it("has the exact claim format", () => {
    expect(claimMessage(OWNER, 1765480000)).toBe(`mergen-proto/v1/claim\n${OWNER}\n1765480000`);
  });

  it("has the exact revoke format", () => {
    expect(revokeMessage(ID, OWNER, 1765480000)).toBe(
      `mergen-proto/v1/revoke\n${ID}\n${OWNER}\n1765480000`,
    );
  });

  it("recognises identifiers", () => {
    expect(isIdentifier(ID)).toBe(true);
    expect(isIdentifier(ID.toUpperCase())).toBe(false);
    expect(isIdentifier(ID.slice(1))).toBe(false);
  });
});

describe("encoding", () => {
  it("round-trips base64 and refuses bad hex", () => {
    const bytes = new Uint8Array([0, 1, 254, 255, 128]);
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes));
    expect(() => hexToBytes("abc")).toThrow(TypeError);
    expect(() => hexToBytes("zz")).toThrow(TypeError);
    expect(Array.from(u32be(1))).toEqual([0, 0, 0, 1]);
  });
});
