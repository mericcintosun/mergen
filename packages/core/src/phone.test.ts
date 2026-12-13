import { describe, expect, it } from "vitest";
import {
  DEMO_RANGE,
  InvalidPhoneNumberError,
  SAMPLE_NUMBER,
  formatGrouped,
  isDemoNumber,
  toE164,
  tryToE164,
} from "./phone";

// Only fictional numbers from the Ofcom drama range (+44 7700 900 000-999) appear here.

describe("toE164", () => {
  it("accepts a demo number that libphonenumber calls possible but not valid", () => {
    expect(toE164("+447700900214")).toBe("+447700900214");
  });

  it("normalises spaced and national input", () => {
    expect(toE164("+44 7700 900 214")).toBe("+447700900214");
    expect(toE164("07700 900214", "GB")).toBe("+447700900214");
  });

  it("refuses a number that is too short", () => {
    expect(() => toE164("+4477009")).toThrow(InvalidPhoneNumberError);
    expect(tryToE164("+4477009")).toBeNull();
  });

  it("refuses junk without echoing the input", () => {
    expect(tryToE164("not a number")).toBeNull();
    expect(tryToE164("")).toBeNull();
    try {
      toE164("+4477009");
    } catch (e) {
      expect((e as Error).message).not.toContain("77009");
    }
  });
});

describe("demo range", () => {
  it("covers exactly +44 7700 900 000 to 999", () => {
    expect(isDemoNumber(DEMO_RANGE.first)).toBe(true);
    expect(isDemoNumber(DEMO_RANGE.last)).toBe(true);
    expect(isDemoNumber("+447700900214")).toBe(true);
    expect(isDemoNumber(SAMPLE_NUMBER)).toBe(true);
    expect(isDemoNumber("+44770090021")).toBe(false);
    expect(isDemoNumber("+4477009002140")).toBe(false);
    expect(isDemoNumber("+44 7700 900 214")).toBe(false);
  });
});

describe("formatGrouped", () => {
  it("groups demo numbers as +44 7700 900 214", () => {
    expect(formatGrouped("+447700900214")).toBe("+44 7700 900 214");
    expect(formatGrouped(SAMPLE_NUMBER)).toBe("+44 7700 900 100");
  });

  it("returns unparseable input unchanged", () => {
    expect(formatGrouped("abc")).toBe("abc");
  });
});
