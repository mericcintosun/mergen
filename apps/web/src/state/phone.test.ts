import { describe, expect, it } from "vitest";
import { Metadata, getCountries, getCountryCallingCode } from "libphonenumber-js";
import { setCurrentLocale } from "@/i18n/locale";
import {
  COUNTRIES,
  MAX_NATIONAL_DIGITS,
  capDigits,
  checkEntry,
  cleanEntry,
  countryInSentence,
  countryName,
  deviceCountry,
  entryToE164,
  fitPattern,
  nationalPattern,
  parsePasted,
  readPattern,
  searchCountries,
  splitE164,
  suggestedCountries,
  typeKey,
  type CountryCode,
  type Entry,
  type EntryStatus,
} from "./phone";

/*
 * Every number here is fictional: the UK drama range (07700 900000 to 900999),
 * the US and Canada 555-0100 to 555-0199 range, or digits that are plainly not
 * a number (all zeros, one digit repeated).
 */
const SAMPLE = "+447700900100";

/** The status after each digit of `digits`, typed one by one. */
function statuses(country: CountryCode, digits: string): EntryStatus[] {
  return [...digits].map((_, i) => checkEntry(country, digits.slice(0, i + 1)).status);
}

/** Types the keys one by one from an empty entry. */
function type(country: CountryCode, keys: string): Entry {
  let entry: Entry = { country, national: "" };
  for (const key of keys) entry = typeKey(entry, key) ?? entry;
  return entry;
}

const first = (query: string) => searchCountries(query)?.[0]?.code;
const codes = (query: string) => (searchCountries(query) ?? []).map((c) => c.code);
const isError = (status: EntryStatus) =>
  status === "wrong" || status === "long" || status === "nocountry";

describe("countries", () => {
  it("lists every country libphonenumber knows, A to Z, each with a name", () => {
    expect(COUNTRIES.map((c) => c.code).sort()).toEqual([...getCountries()].sort());
    const names = COUNTRIES.map((c) => c.name);
    expect(names).toEqual([...names].sort(new Intl.Collator("en").compare));
    expect(COUNTRIES.filter((c) => c.name === c.code || c.name.trim() === "")).toEqual([]);
    for (const c of COUNTRIES) expect(c.calling).toBe(`+${getCountryCallingCode(c.code)}`);
  });

  it("names countries in plain English", () => {
    expect(countryName("GB")).toBe("United Kingdom");
    expect(countryName("TR")).toBe("Türkiye");
    expect(countryName("HK")).toBe("Hong Kong");
    expect(countryName("CZ")).toBe("Czechia");
  });

  it("names countries the Latin American way in Spanish", () => {
    setCurrentLocale("es");
    try {
      expect(countryName("SA")).toBe("Arabia Saudita");
      expect(countryName("CI")).toBe("Costa de Marfil");
      expect(countryName("RO")).toBe("Rumania");
      expect(first("Arabia Saudita")).toBe("SA");
    } finally {
      setCurrentLocale("en");
    }
  });

  it("adds 'the' where a sentence needs it", () => {
    expect(countryInSentence("GB")).toBe("the United Kingdom");
    expect(countryInSentence("US")).toBe("the United States");
    expect(countryInSentence("NL")).toBe("the Netherlands");
    expect(countryInSentence("PH")).toBe("the Philippines");
    expect(countryInSentence("KY")).toBe("the Cayman Islands");
    expect(countryInSentence("DO")).toBe("the Dominican Republic");
    expect(countryInSentence("IM")).toBe("the Isle of Man");
    expect(countryInSentence("TR")).toBe("Türkiye");
    expect(countryInSentence("FR")).toBe("France");
  });
});

describe("country search", () => {
  it("returns null when there is nothing to search for", () => {
    expect(searchCountries("")).toBeNull();
    expect(searchCountries("   ")).toBeNull();
    expect(searchCountries("+")).toBeNull();
    expect(searchCountries("00")).toBeNull();
  });

  it("finds a country by its name, in any case and without accents", () => {
    expect(first("united kingdom")).toBe("GB");
    expect(first("GERMANY")).toBe("DE");
    expect(first("turkiye")).toBe("TR");
    expect(first("TÜRKİYE")).toBe("TR");
    expect(first("cote d'ivoire")).toBe("CI");
    expect(first("curacao")).toBe("CW");
    expect(first("trinidad and tobago")).toBe("TT");
    expect(first("saint lucia")).toBe("LC");
    expect(first("south korea")).toBe("KR");
    expect(first("russia")).toBe("RU");
  });

  it.each([
    ["UK", "GB"],
    ["Britain", "GB"],
    ["England", "GB"],
    ["USA", "US"],
    ["America", "US"],
    ["UAE", "AE"],
    ["Turkey", "TR"],
    ["Holland", "NL"],
    ["Czech Republic", "CZ"],
    ["Korea", "KR"],
    ["Ivory Coast", "CI"],
    ["Burma", "MM"],
    ["Deutschland", "DE"],
  ])("finds %s under its other name", (query, code) => {
    expect(first(query)).toBe(code);
    expect(first(query.toLowerCase())).toBe(code);
  });

  it("finds a country by its two-letter code, ahead of names that start the same", () => {
    expect(first("tr")).toBe("TR");
    expect(first("GB")).toBe("GB");
    expect(codes("in").slice(0, 2)).toEqual(["IN", "ID"]);
    expect(codes("uk").slice(0, 2)).toEqual(["GB", "UA"]);
  });

  it("ranks whole names, then starts of names, then words inside names", () => {
    expect(codes("guinea").slice(0, 4)).toEqual(["GN", "GW", "GQ", "PG"]);
    expect(codes("korea")).toEqual(["KR", "KP"]);
    expect(codes("america").slice(0, 2)).toEqual(["US", "AS"]);
  });

  it("finds a country by its calling code, with or without the plus", () => {
    expect(codes("+90")).toEqual(["TR"]);
    expect(codes("90")).toEqual(["TR"]);
    expect(codes("0090")).toEqual(["TR"]);
    expect(codes("+ 9 0")).toEqual(["TR"]);
    expect(codes("+44")).toEqual(["GB", "GG", "IM", "JE"]);
    expect(first("+1")).toBe("US");
    expect(codes("+1")).toContain("CA");
  });

  it("lists the calling codes that start with the digits typed so far", () => {
    const list = searchCountries("+4") ?? [];
    expect(list.map((c) => c.calling)).toEqual(
      [...list.map((c) => c.calling)].sort((a, b) => a.length - b.length || Number(a) - Number(b)),
    );
    expect(list[0]?.calling).toBe("+40");
    expect(list.map((c) => c.code)).toEqual(expect.arrayContaining(["GB", "DE", "CZ"]));
    expect(list.every((c) => c.calling.startsWith("+4"))).toBe(true);
  });

  it("puts the country that owns a range of a shared code first", () => {
    expect(first("+1242")).toBe("BS");
    expect(codes("+1 242")).toContain("US");
  });

  it("returns an empty list when nothing matches", () => {
    expect(searchCountries("zzzz")).toEqual([]);
    expect(searchCountries("0")).toEqual([]);
    expect(searchCountries("+999")).toEqual([]);
  });

  it("puts one main country first for every calling code that several share", () => {
    const main: Record<string, CountryCode> = {
      "1": "US",
      "7": "RU",
      "39": "IT",
      "44": "GB",
      "47": "NO",
      "61": "AU",
      "212": "MA",
      "262": "RE",
      "290": "SH",
      "358": "FI",
      "590": "GP",
      "599": "CW",
    };
    const sharers = new Map<string, number>();
    for (const c of getCountries()) {
      const calling = getCountryCallingCode(c);
      sharers.set(calling, (sharers.get(calling) ?? 0) + 1);
    }
    const shared = [...sharers].filter(([, count]) => count > 1).map(([calling]) => calling);
    expect(shared.sort()).toEqual(Object.keys(main).sort());
    for (const [calling, code] of Object.entries(main)) {
      expect(first(`+${calling}`)).toBe(code);
      expect(type("ZW", `+${calling}`)).toEqual({ country: code, national: "" });
    }
  });
});

describe("suggested countries", () => {
  it("reads the country from the device language", () => {
    expect(deviceCountry(["tr-TR", "tr", "en-US", "en"])).toBe("TR");
    expect(deviceCountry(["en-US", "en"])).toBe("US");
    expect(deviceCountry(["de-CH", "de"])).toBe("CH");
  });

  it("uses another entry of the same language when the first has no region", () => {
    expect(deviceCountry(["en", "en-GB"])).toBe("GB");
    expect(deviceCountry(["tr", "en-US"])).toBe("TR");
  });

  it("returns null when the language names no country", () => {
    expect(deviceCountry([])).toBeNull();
    expect(deviceCountry([""])).toBeNull();
    expect(deviceCountry(["x"])).toBeNull();
    expect(deviceCountry(["es-419"])).toBeNull();
  });

  it("suggests the device country, then the United Kingdom, then the current one", () => {
    expect(suggestedCountries(["tr-TR"])).toEqual(["TR", "GB"]);
    expect(suggestedCountries(["en-GB"])).toEqual(["GB"]);
    expect(suggestedCountries([])).toEqual(["GB"]);
    expect(suggestedCountries(["tr-TR"], "DE")).toEqual(["TR", "GB", "DE"]);
    expect(suggestedCountries(["tr-TR"], "TR")).toEqual(["TR", "GB"]);
  });
});

describe("typing", () => {
  it("adds digits and ignores everything else", () => {
    expect(type("GB", "7700")).toEqual({ country: "GB", national: "7700" });
    expect(typeKey({ country: "GB", national: "77" }, "a")).toBeNull();
    expect(typeKey({ country: "GB", national: "77" }, "12")).toBeNull();
    expect(typeKey({ country: "GB", national: "77" }, " ")).toBeNull();
  });

  it("keeps the national leading zero", () => {
    expect(type("GB", "07700900100")).toEqual({ country: "GB", national: "07700900100" });
  });

  it("takes a plus only at the very start", () => {
    expect(typeKey({ country: "GB", national: "" }, "+")).toEqual({ country: "GB", national: "+" });
    expect(typeKey({ country: "GB", national: "7" }, "+")).toBeNull();
    expect(typeKey({ country: "GB", national: "+" }, "+")).toBeNull();
  });

  it("stops at the longest number there is", () => {
    const full = "0".repeat(MAX_NATIONAL_DIGITS);
    expect(typeKey({ country: "GB", national: full }, "0")).toBeNull();
    expect(type("GB", "0".repeat(MAX_NATIONAL_DIGITS + 5)).national).toHaveLength(
      MAX_NATIONAL_DIGITS,
    );
  });

  it("cuts a cleaned entry to that length, keeping a leading plus", () => {
    expect(capDigits("7700900100")).toBe("7700900100");
    expect(capDigits("0".repeat(30))).toBe("0".repeat(MAX_NATIONAL_DIGITS));
    expect(capDigits(`+${"9".repeat(30)}`)).toBe(`+${"9".repeat(MAX_NATIONAL_DIGITS)}`);
    expect(capDigits("")).toBe("");
  });

  it("picks the country as soon as an international prefix is complete", () => {
    expect(type("GB", "+")).toEqual({ country: "GB", national: "+" });
    expect(type("GB", "+9")).toEqual({ country: "GB", national: "+9" });
    expect(type("GB", "+90")).toEqual({ country: "TR", national: "" });
    expect(type("GB", "+905")).toEqual({ country: "TR", national: "5" });
    expect(type("TR", "+447700900100")).toEqual({ country: "GB", national: "7700900100" });
  });

  it("reads 00 and the country's own exit code like a plus", () => {
    expect(type("GB", "00")).toEqual({ country: "GB", national: "00" });
    expect(type("GB", "0090")).toEqual({ country: "TR", national: "" });
    expect(type("US", "01144")).toEqual({ country: "GB", national: "" });
    expect(type("US", "0044")).toEqual({ country: "GB", national: "" });
    // No calling code starts with 0, so three zeros are not an exit code and a code.
    expect(type("GB", "000")).toEqual({ country: "GB", national: "000" });
  });

  it("keeps the current country when the prefix is its own calling code", () => {
    expect(type("CA", "+1")).toEqual({ country: "CA", national: "" });
    expect(type("JE", "+44")).toEqual({ country: "JE", national: "" });
    expect(type("GB", "+1")).toEqual({ country: "US", national: "" });
  });

  it("leaves a prefix that no country uses as typed", () => {
    expect(type("GB", "+0")).toEqual({ country: "GB", national: "+0" });
    expect(type("GB", "+999")).toEqual({ country: "GB", national: "+999" });
  });
});

describe("pasting", () => {
  it("keeps digits and one leading plus", () => {
    expect(cleanEntry(" +44 (0) 7700-900 100 ")).toBe("+4407700900100");
    expect(cleanEntry("tel:+447700900100")).toBe("+447700900100");
    expect(cleanEntry("07700 900100")).toBe("07700900100");
    expect(cleanEntry("44+7700")).toBe("447700");
    expect(cleanEntry("call me")).toBe("");
  });

  it("reads an international number and sets its country", () => {
    expect(parsePasted("+44 7700 900 214", "TR")).toEqual({
      country: "GB",
      national: "7700900214",
    });
    expect(parsePasted("0044 7700 900214", "TR")).toEqual({
      country: "GB",
      national: "7700900214",
    });
    expect(parsePasted("011 44 7700 900214", "US")).toEqual({
      country: "GB",
      national: "7700900214",
    });
    expect(parsePasted("+1 212 555 0100", "GB")).toEqual({ country: "US", national: "2125550100" });
  });

  it("names the exact country of a shared calling code", () => {
    expect(parsePasted("+1 416 555 0100", "GB")).toEqual({ country: "CA", national: "4165550100" });
  });

  it("reads anything else as national digits for the current country", () => {
    expect(parsePasted("(07700) 900-214", "GB")).toEqual({
      country: "GB",
      national: "07700900214",
    });
    expect(parsePasted("212 555 0100", "US")).toEqual({ country: "US", national: "2125550100" });
  });

  it("drops a calling code pasted without its plus", () => {
    expect(parsePasted("44 7700 900 214", "GB")).toEqual({ country: "GB", national: "7700900214" });
  });

  it("keeps a national leading zero written after the calling code", () => {
    const entry = parsePasted("+44 (0)7700 900100", "TR");
    expect(entry).toEqual({ country: "GB", national: "07700900100" });
    expect(entry && entryToE164(entry.country, entry.national)).toBe(SAMPLE);
  });

  it("selects the country of a bare prefix", () => {
    expect(parsePasted("+90", "GB")).toEqual({ country: "TR", national: "" });
  });

  it("keeps an unknown prefix as typed, so the line under the field can say so", () => {
    expect(parsePasted("+999 123", "GB")).toEqual({ country: "GB", national: "+999123" });
  });

  it("returns null for text with no digit", () => {
    expect(parsePasted("hello", "GB")).toBeNull();
    expect(parsePasted("+", "GB")).toBeNull();
  });

  it("never returns more digits than a number can have", () => {
    const entry = parsePasted("1".repeat(40), "GB");
    expect(entry?.national).toHaveLength(MAX_NATIONAL_DIGITS);
  });
});

describe("splitE164", () => {
  it("splits a number into its country and national digits", () => {
    expect(splitE164(SAMPLE)).toEqual({ country: "GB", national: "7700900100" });
    expect(splitE164("+12125550100")).toEqual({ country: "US", national: "2125550100" });
    expect(splitE164("+14165550100")).toEqual({ country: "CA", national: "4165550100" });
  });

  it("falls back to the given country for text that is not a number", () => {
    expect(splitE164("12", "TR")).toEqual({ country: "TR", national: "12" });
  });
});

describe("checkEntry", () => {
  it("says empty for nothing typed", () => {
    expect(checkEntry("GB", "")).toEqual({ status: "empty", e164: null });
  });

  it("says short for every digit of a demo number until the last, then ok", () => {
    expect(statuses("GB", "7700900100")).toEqual([...Array<EntryStatus>(9).fill("short"), "ok"]);
    expect(checkEntry("GB", "7700900100")).toEqual({ status: "ok", e164: SAMPLE });
  });

  it("accepts the national leading zero", () => {
    expect(statuses("GB", "07700900100")).toEqual([...Array<EntryStatus>(10).fill("short"), "ok"]);
    expect(checkEntry("GB", "07700900100").e164).toBe(SAMPLE);
  });

  it("accepts both ends of the demo range", () => {
    expect(checkEntry("GB", "7700900000")).toEqual({ status: "ok", e164: "+447700900000" });
    expect(checkEntry("GB", "7700900999")).toEqual({ status: "ok", e164: "+447700900999" });
  });

  it("says long for one digit too many", () => {
    expect(checkEntry("GB", "77009001000")).toEqual({ status: "long", e164: null });
    expect(checkEntry("GB", "077009001000").status).toBe("long");
    expect(checkEntry("US", "21255501000").status).toBe("long");
  });

  it("says wrong, not long, for the usual number of digits that make no number", () => {
    // Ten digits is what a UK number has; these ten are no UK number at any length.
    expect(statuses("GB", "1111111111")).toEqual([...Array<EntryStatus>(9).fill("short"), "wrong"]);
    // One more digit is more than any UK number has.
    expect(checkEntry("GB", "11111111111").status).toBe("long");
    // A whole number with digits after it is long, whatever the digits are.
    expect(checkEntry("GB", "77009001001").status).toBe("long");
  });

  it("answers for entries that libphonenumber's own formatter cannot read", () => {
    // Its as-you-type formatter throws for these two countries after "0" and a digit
    // ("0" is their exit code, so "05" is the start of a call abroad).
    for (const country of ["CV", "WS"] as const) {
      for (const typed of ["03", "04", "05", "09"]) {
        expect(checkEntry(country, typed)).toEqual({ status: "short", e164: null });
        expect(type(country, typed)).toEqual({ country, national: typed });
      }
      // "0" then 500 is a call to the Falkland Islands.
      expect(type(country, "0500")).toEqual({ country: "FK", national: "" });
      expect(() => checkEntry(country, "05000000000000000")).not.toThrow();
    }
  });

  it("says wrong for digits no number of the country starts with", () => {
    // UK numbers never start with 4; the verdict waits for the shortest UK length.
    expect(statuses("GB", "4000000000")).toEqual([
      ...Array<EntryStatus>(6).fill("short"),
      ...Array<EntryStatus>(4).fill("wrong"),
    ]);
    expect(checkEntry("US", "0000000000").status).toBe("wrong");
    expect(checkEntry("FR", "000000000").status).toBe("wrong");
  });

  it("says wrong for a UK number typed under another country", () => {
    const walk = statuses("TR", "7700900100");
    expect(walk.slice(0, 6)).toEqual(Array<EntryStatus>(6).fill("short"));
    expect(walk.slice(6)).toEqual(Array<EntryStatus>(4).fill("wrong"));
  });

  it("checks United States and Canada numbers from the fictional 555 range", () => {
    expect(statuses("US", "2125550100")).toEqual([...Array<EntryStatus>(9).fill("short"), "ok"]);
    expect(checkEntry("US", "2125550100").e164).toBe("+12125550100");
    // With the 1 that is dialled first inside the country.
    expect(statuses("US", "12125550199").at(-1)).toBe("ok");
    expect(statuses("US", "12125550199").slice(0, -1)).toEqual(
      Array<EntryStatus>(10).fill("short"),
    );
    expect(checkEntry("CA", "4165550100").e164).toBe("+14165550100");
  });

  it("accepts a number of another country that shares the calling code", () => {
    // Typed under "United States", the number is Canadian: the calling code is the same.
    expect(statuses("US", "4165550100")).toEqual([...Array<EntryStatus>(9).fill("short"), "ok"]);
    expect(checkEntry("JE", "7700900100").e164).toBe(SAMPLE);
  });

  it("reads a calling code typed without its plus", () => {
    const walk = statuses("GB", "447700900100");
    expect(walk.at(-1)).toBe("ok");
    expect(walk.slice(0, -1)).toEqual(Array<EntryStatus>(11).fill("short"));
    expect(checkEntry("GB", "447700900100").e164).toBe(SAMPLE);
  });

  it("waits for the rest of an international prefix", () => {
    expect(checkEntry("GB", "+").status).toBe("short");
    expect(checkEntry("GB", "+9").status).toBe("short");
    expect(checkEntry("GB", "00").status).toBe("short");
    expect(checkEntry("US", "011").status).toBe("short");
  });

  it("says nocountry for a prefix that no country uses", () => {
    expect(checkEntry("GB", "+0")).toEqual({ status: "nocountry", e164: null });
    expect(checkEntry("GB", "+999").status).toBe("nocountry");
    expect(checkEntry("GB", "+9991234567").status).toBe("nocountry");
    expect(checkEntry("GB", "+800").status).toBe("nocountry");
  });

  it("reads a whole international entry as the number it is", () => {
    expect(checkEntry("TR", "+447700900100")).toEqual({ status: "ok", e164: SAMPLE });
    expect(checkEntry("TR", "00447700900100").e164).toBe(SAMPLE);
    expect(checkEntry("TR", "+44").status).toBe("empty");
  });

  it("gives an E.164 form exactly when the entry is ok", () => {
    expect(entryToE164("GB", "7700900214")).toBe("+447700900214");
    expect(entryToE164("GB", "770090021")).toBeNull();
    expect(entryToE164("GB", "77009002140")).toBeNull();
    expect(entryToE164("TR", "7700900214")).toBeNull();
    expect(entryToE164("GB", "")).toBeNull();
  });

  // Every country, four entries, every prefix: about 17 000 checks. That is under two
  // seconds on a laptop and has taken more than eight on a shared CI runner, so this
  // test carries its own time limit instead of the default five seconds.
  it("never follows an error with 'keep typing', in any country", { timeout: 60_000 }, () => {
    const typed = ["0".repeat(17), "1".repeat(17), "5".repeat(17), "0123456789012345"];
    const broken: string[] = [];
    for (const { code } of COUNTRIES) {
      for (const digits of typed) {
        const walk = statuses(code, digits);
        const firstError = walk.findIndex(isError);
        if (firstError !== -1 && !walk.slice(firstError).every(isError)) {
          broken.push(`${code} ${digits}: ${walk.join(" ")}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });
});

describe("number patterns", () => {
  /** The pattern text libphonenumber holds for a country (not in its typings). */
  function source(country: CountryCode): string {
    const metadata = new Metadata();
    metadata.selectNumberingPlan(country);
    const plan = metadata.numberingPlan as unknown as { nationalNumberPattern: () => string };
    return plan.nationalNumberPattern();
  }

  it("reads the pattern of every country", () => {
    expect(COUNTRIES.filter((c) => nationalPattern(c.code) === null).map((c) => c.code)).toEqual(
      [],
    );
  });

  it("refuses syntax it does not know instead of guessing", () => {
    for (const text of [
      "1\\d+",
      "1\\d*",
      "a",
      "1.",
      "(?=1)2",
      "[^1]",
      "1{2,}",
      "(12",
      "[12",
      "^1",
    ]) {
      expect(readPattern(text), text).toBeNull();
    }
  });

  it("agrees with the regular expression on what a whole number is", () => {
    const disagreements: string[] = [];
    for (const { code } of COUNTRIES) {
      const pattern = nationalPattern(code);
      const whole = new RegExp(`^(?:${source(code)})$`);
      if (!pattern) continue;
      for (const digit of "0123456789") {
        for (let length = 1; length <= MAX_NATIONAL_DIGITS; length += 1) {
          // One digit repeated, and the same with a different first digit.
          for (const text of [
            digit.repeat(length),
            `${(Number(digit) + 3) % 10}${digit.repeat(length - 1)}`,
          ]) {
            if (fitPattern(pattern, text).complete !== whole.test(text)) {
              disagreements.push(`${code} ${text}`);
            }
          }
        }
      }
    }
    expect(disagreements).toEqual([]);
  });

  it("knows whether more digits can still complete a number", () => {
    // Small patterns over the digits 0 to 4, checked against every string there is.
    const patterns = [
      "1\\d{2}|2[3-4]?0",
      "(?:12|3)\\d{1,2}4?",
      "[1-3]\\d{4}|4\\d{2}|40\\d{4}",
      "0(?:1[0-2]|2)\\d?3{2}",
      "\\d{3}(?:1|22)?",
      "1(?:2(?:3(?:4)?)?)?",
    ];
    const alphabet = "01234";
    const all: string[] = [""];
    for (let start = 0, length = 0; length < 7; length += 1) {
      const end = all.length;
      for (let i = start; i < end; i += 1) for (const d of alphabet) all.push(`${all[i]}${d}`);
      start = end;
    }
    for (const text of patterns) {
      const pattern = readPattern(text);
      expect(pattern, text).not.toBeNull();
      if (!pattern) continue;
      const whole = new RegExp(`^(?:${text})$`);
      const matches = new Set(all.filter((s) => whole.test(s)));
      const starts = new Set<string>();
      for (const match of matches) {
        for (let length = 0; length < match.length; length += 1) starts.add(match.slice(0, length));
      }
      const wrong: string[] = [];
      for (const typed of all) {
        if (typed.length > 5) continue;
        const fit = fitPattern(pattern, typed);
        if (fit.complete !== matches.has(typed) || fit.canGrow !== starts.has(typed)) {
          wrong.push(typed);
        }
      }
      expect(wrong, text).toEqual([]);
    }
  });

  it("lets the demo range grow under the UK pattern", () => {
    const pattern = nationalPattern("GB");
    expect(pattern).not.toBeNull();
    if (!pattern) return;
    expect(fitPattern(pattern, "7700900")).toEqual({ complete: false, canGrow: true });
    expect(fitPattern(pattern, "7700900100")).toEqual({ complete: true, canGrow: false });
    expect(fitPattern(pattern, "4")).toEqual({ complete: false, canGrow: false });
  });
});
