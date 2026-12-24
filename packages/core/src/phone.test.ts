import { describe, expect, it } from "vitest";
import {
  DEMO_RANGE,
  InvalidPhoneNumberError,
  PRACTICE_RANGE,
  SAMPLE_NUMBER,
  formatGrouped,
  isDemoNumber,
  isPracticeNumber,
  toE164,
  tryToE164,
} from "./phone";

// Only fictional numbers appear here, from the two ranges that this file is about, and the
// number just before and just after each.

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

describe("practice range", () => {
  it("covers exactly +1 212 555 0100 to 0199", () => {
    expect(isPracticeNumber(PRACTICE_RANGE.first)).toBe(true);
    expect(isPracticeNumber(PRACTICE_RANGE.last)).toBe(true);
    expect(isPracticeNumber("+12125550123")).toBe(true);
    for (const other of [
      // The number before the range and the one after it. They are worked out and not written
      // down, because nobody has kept those two for fiction.
      `+${Number(PRACTICE_RANGE.first) - 1}`,
      `+${Number(PRACTICE_RANGE.last) + 1}`,
      "+1212555010",
      "+121255501000",
      "+1 212 555 0100",
      "12125550100",
      "+12125550100\n",
      " +12125550100",
      // The same digits after another country's code, or before another's.
      "+4412125550100",
      "",
    ]) {
      expect(isPracticeNumber(other), JSON.stringify(other)).toBe(false);
    }
  });

  it("is as long as it says, and has no number in common with the demo's range", () => {
    const [first, last] = [PRACTICE_RANGE.first, PRACTICE_RANGE.last].map(Number);
    expect(last! - first! + 1).toBe(PRACTICE_RANGE.size);
    for (let n = first!; n <= last!; n++) {
      expect(isPracticeNumber(`+${n}`)).toBe(true);
      expect(isDemoNumber(`+${n}`)).toBe(false);
    }
    expect(PRACTICE_RANGE.first.startsWith(PRACTICE_RANGE.prefix)).toBe(true);
    expect(isPracticeNumber(DEMO_RANGE.first)).toBe(false);
    expect(isPracticeNumber(DEMO_RANGE.last)).toBe(false);
  });
});

describe("formatGrouped", () => {
  it("groups demo numbers as +44 7700 900 214", () => {
    expect(formatGrouped("+447700900214")).toBe("+44 7700 900 214");
    expect(formatGrouped(SAMPLE_NUMBER)).toBe("+44 7700 900 100");
  });

  it("groups practice numbers the way their country does", () => {
    expect(formatGrouped(PRACTICE_RANGE.first)).toBe("+1 212 555 0100");
    expect(toE164("+1 212 555 0100")).toBe(PRACTICE_RANGE.first);
  });

  it("returns unparseable input unchanged", () => {
    expect(formatGrouped("abc")).toBe("abc");
  });
});
