import "./phone-library";
import { describe, expect, it } from "vitest";
import { getCountries } from "libphonenumber-js";
import {
  callingCode,
  formatNational,
  formatPhone,
  nationalGroups,
  phoneForSpeech,
  phoneParts,
} from "./format";

/*
 * Only fictional numbers: the UK drama range, the US 555-01xx range, and
 * digits that are plainly not a number (a first digit and zeros).
 */

/** The groups after each digit, typed one by one. */
function typing(country: Parameters<typeof nationalGroups>[0], digits: string): string[] {
  return [...digits].map((_, i) => nationalGroups(country, digits.slice(0, i + 1)).join(" "));
}

describe("nationalGroups", () => {
  it("returns nothing for nothing typed", () => {
    expect(nationalGroups("GB", "")).toEqual([]);
  });

  it("groups a UK mobile 4-3-3 while it is typed", () => {
    expect(typing("GB", "7700900100")).toEqual([
      "7",
      "77",
      "770",
      "7700",
      "7700 9",
      "7700 90",
      "7700 900",
      "7700 900 1",
      "7700 900 10",
      "7700 900 100",
    ]);
  });

  it("groups a UK mobile typed with the leading zero 5-3-3", () => {
    expect(nationalGroups("GB", "07700900100")).toEqual(["07700", "900", "100"]);
    expect(nationalGroups("GB", "077009")).toEqual(["07700", "9"]);
  });

  it("groups other countries the way they write their numbers", () => {
    expect(formatNational("US", "2125550100")).toBe("212 555 0100");
    expect(formatNational("US", "12125550100")).toBe("1 212 555 0100");
    expect(formatNational("TR", "5000000000")).toBe("500 000 00 00");
    expect(formatNational("TR", "05000000000")).toBe("0500 000 00 00");
    expect(formatNational("FR", "600000000")).toBe("6 00 00 00 00");
    expect(formatNational("FR", "0600000000")).toBe("06 00 00 00 00");
    expect(formatNational("RU", "89000000000")).toBe("8 900 000 00 00");
  });

  it("groups step by step, not only at the end", () => {
    expect(typing("US", "2125550100").slice(2, 7)).toEqual([
      "212",
      "212 5",
      "212 55",
      "212 555",
      "212 555 0",
    ]);
  });

  it("shows an unfinished international prefix as typed", () => {
    expect(nationalGroups("GB", "+")).toEqual(["+"]);
    expect(nationalGroups("GB", "+9")).toEqual(["+9"]);
    expect(nationalGroups("GB", "00")).toEqual(["00"]);
    expect(nationalGroups("GB", "004")).toEqual(["00", "4"]);
  });

  it("never drops, adds or reorders a digit, in any country", () => {
    const typed = ["0000000000000", "1111111111111", "5000000000000", "0500000000000"];
    const broken: string[] = [];
    for (const country of getCountries()) {
      for (const digits of typed) {
        for (let length = 1; length <= digits.length; length += 1) {
          const part = digits.slice(0, length);
          const groups = nationalGroups(country, part);
          if (groups.join("") !== part || groups.some((g) => !/^\d+$/.test(g))) {
            broken.push(`${country} ${part}`);
          }
        }
      }
    }
    expect(broken).toEqual([]);
  });
});

describe("whole numbers", () => {
  it("gives the calling code of a country", () => {
    expect(callingCode("GB")).toBe("+44");
    expect(callingCode("TR")).toBe("+90");
    expect(callingCode("US")).toBe("+1");
  });

  it("splits a demo number into its calling code and groups", () => {
    expect(phoneParts("+447700900100")).toEqual({ code: "+44", groups: ["7700", "900", "100"] });
    expect(phoneParts("+12125550100")).toEqual({ code: "+1", groups: ["212", "555", "0100"] });
  });

  it("writes a number with spaces that do not break", () => {
    expect(formatPhone("+447700900100")).toBe("+44 7700 900 100");
  });

  it("spells a number out for a screen reader", () => {
    expect(phoneForSpeech("+447700900100")).toBe("+ 4 4, 7 7 0 0, 9 0 0, 1 0 0");
  });
});
