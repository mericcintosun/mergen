/**
 * Phone-entry helpers for the Pay side. Pure functions, no logging: a number
 * passed here stays in memory and is never written anywhere.
 *
 * Three parts:
 * 1. Countries: the list for the picker, its search and the suggested ones.
 * 2. Entry: what the keypad and a paste do to the number being typed. An
 *    international prefix ("+90", "0090") picks the country and is dropped.
 * 3. Check: is the entry empty, still short, too long, wrong for its country,
 *    or complete (then it has an E.164 form and a lookup can start).
 *
 * The fiction range (+44 7700 900 xxx) is "possible" but not "valid" in
 * libphonenumber, so a number counts as complete when it is possible and
 * either inside the demo range or valid for its country.
 */
import {
  AsYouType,
  Metadata,
  getCountries,
  getCountryCallingCode,
  isSupportedCountry,
  parseIncompletePhoneNumber,
  parsePhoneNumberFromString,
  validatePhoneNumberLength,
  type CountryCode,
} from "libphonenumber-js";
import { isDemoNumber } from "@mergenpay/core";
import type { Language } from "@/i18n/languages";
import { currentLocale } from "@/i18n/locale";
import "@/lib/phone-library";

export type { CountryCode };

export const DEFAULT_COUNTRY: CountryCode = "GB";
/** The longest national number any country has (libphonenumber's metadata), in digits. */
export const MAX_NATIONAL_DIGITS = 17;

/* -------------------------------------------------------------- countries */

export interface Country {
  code: CountryCode;
  /** Its name in the language of the page, as the picker shows it. */
  name: string;
  /** Calling code with the plus, e.g. "+44". */
  calling: string;
}

/** English names that read better than the browser's, or that older browsers lack. */
const NAMES: Partial<Record<CountryCode, string>> = {
  AC: "Ascension Island",
  CZ: "Czechia",
  HK: "Hong Kong",
  MM: "Myanmar",
  MO: "Macao",
  TA: "Tristan da Cunha",
  TR: "Türkiye",
  XK: "Kosovo",
};

/** Other names people type. The search matches them; the list never shows them. */
const OTHER_NAMES: Partial<Record<CountryCode, readonly string[]>> = {
  AE: ["UAE", "Emirates"],
  AT: ["Österreich"],
  BR: ["Brasil"],
  CD: ["DRC", "DR Congo", "Democratic Republic of the Congo", "Zaire"],
  CG: ["Republic of the Congo"],
  CH: ["Schweiz", "Suisse"],
  CI: ["Ivory Coast"],
  CV: ["Cabo Verde"],
  CZ: ["Czech Republic"],
  DE: ["Deutschland"],
  DK: ["Danmark"],
  ES: ["España"],
  FI: ["Suomi"],
  FK: ["Malvinas"],
  GB: ["UK", "Britain", "Great Britain", "England", "Scotland", "Wales", "Northern Ireland"],
  IT: ["Italia"],
  KP: ["DPRK"],
  KR: ["Korea", "Republic of Korea"],
  MM: ["Burma"],
  MO: ["Macau"],
  NL: ["Holland", "Nederland"],
  NO: ["Norge"],
  PL: ["Polska"],
  PS: ["Palestine"],
  RU: ["Russian Federation"],
  SE: ["Sverige"],
  SZ: ["Swaziland"],
  TL: ["East Timor"],
  TR: ["Turkey"],
  US: ["USA", "America", "United States of America"],
  VA: ["Holy See"],
  VN: ["Viet Nam"],
};

/** Where a calling code that several countries share points first. */
const MAIN_COUNTRY: Readonly<Record<string, CountryCode>> = {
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

/** Countries whose name takes "the" in a sentence, beyond the ones the pattern below finds. */
const TAKES_THE = new Set<CountryCode>(["BS", "GM", "KM", "MV", "PH", "SC"]);
const TAKES_THE_PATTERN =
  /^(United |Isle of )|( Islands| Republic| Territories| Territory|Netherlands)$/;

function buildCountries(language: Language): Country[] {
  // The Spanish is that of Latin America: "Arabia Saudita" and "Costa de Marfil", not Spain's forms.
  const tag = language === "es" ? "es-419" : language;
  const names = new Intl.DisplayNames([tag], { type: "region" });
  const order = new Intl.Collator(tag);
  const better = language === "en" ? NAMES : {};
  return getCountries()
    .map((code) => ({
      code,
      name: better[code] ?? names.of(code) ?? code,
      calling: `+${getCountryCallingCode(code)}`,
    }))
    .sort((a, b) => order.compare(a.name, b.name));
}

/** Every country with a calling code, A to Z by English name. */
export const COUNTRIES: readonly Country[] = buildCountries("en");

interface CountryBook {
  list: readonly Country[];
  byCode: ReadonlyMap<CountryCode, Country>;
  searchable: readonly Searchable[];
}

/** One list per language, made the first time it is needed. */
const books = new Map<Language, CountryBook>();

function book(language: Language = currentLocale()): CountryBook {
  let found = books.get(language);
  if (!found) {
    const list = language === "en" ? COUNTRIES : buildCountries(language);
    const byCode = new Map(list.map((c) => [c.code, c]));
    found = { list, byCode, searchable: list.map(toSearchable) };
    books.set(language, found);
  }
  return found;
}

/** Every country, A to Z in the language of the page. */
export const countries = (): readonly Country[] => book().list;

const ENGLISH_NAME = new Map(COUNTRIES.map((c) => [c.code, c.name]));
const POSITION = new Map(COUNTRIES.map((c, i) => [c.code, i]));
/** Calling codes without the plus. No calling code is the start of another one. */
const CALLING_CODES = new Set(COUNTRIES.map((c) => c.calling.slice(1)));

/** The list entry of one country. */
export function countryOf(code: CountryCode): Country {
  return (
    book().byCode.get(code) ?? { code, name: code, calling: `+${getCountryCallingCode(code)}` }
  );
}

/** "United Kingdom" for "GB". */
export function countryName(code: CountryCode): string {
  return countryOf(code).name;
}

/** The name as it reads inside a sentence. English needs "the" for some: "the United Kingdom". */
export function countryInSentence(code: CountryCode): string {
  const name = countryName(code);
  if (currentLocale() !== "en") return name;
  return TAKES_THE.has(code) || TAKES_THE_PATTERN.test(name) ? `the ${name}` : name;
}

/** Lower case, no accents, "&" read as "and", punctuation read as spaces. */
function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/&/g, " and ")
    .replace(/[.'’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

interface Searchable {
  country: Country;
  code: string;
  name: string;
  nameWords: string[];
  others: string[];
  otherWords: string[];
}

/** What a country is found by: its name on the page, its English name and other names people type. */
function toSearchable(country: Country): Searchable {
  const name = fold(country.name);
  const english = fold(ENGLISH_NAME.get(country.code) ?? "");
  const others = (OTHER_NAMES[country.code] ?? []).map(fold);
  if (english && english !== name) others.push(english);
  // "St. Lucia" is also found as "Saint Lucia".
  if (name.startsWith("st ")) others.push(`saint ${name.slice(3)}`);
  return {
    country,
    code: country.code.toLowerCase(),
    name,
    nameWords: name.split(" ").slice(1),
    others,
    otherWords: others.flatMap((other) => other.split(" ").slice(1)),
  };
}

/** How well a country answers a text query: 0 is best, -1 is no match. */
function rank(entry: Searchable, query: string): number {
  if (entry.name === query || entry.code === query || entry.others.includes(query)) return 0;
  if (entry.name.startsWith(query)) return 1;
  if (entry.others.some((other) => other.startsWith(query))) return 2;
  if (entry.nameWords.some((word) => word.startsWith(query))) return 3;
  if (entry.otherWords.some((word) => word.startsWith(query))) return 4;
  if (query.length < 2) return -1;
  if (entry.name.includes(query)) return 5;
  if (entry.others.some((other) => other.includes(query))) return 6;
  return -1;
}

/**
 * libphonenumber's reader for a number that is still being typed, or null on
 * the few inputs it fails on (an exit code followed by a calling code that does
 * not exist).
 */
function readTyped(country: CountryCode | undefined, typed: string): AsYouType | null {
  try {
    const reader = new AsYouType(country);
    reader.input(typed);
    return reader;
  } catch {
    return null;
  }
}

/** The calling code that starts these digits and what follows it, or null. */
function splitCallingCode(digits: string): { calling: string; rest: string } | null {
  for (let length = 1; length <= 3 && length <= digits.length; length += 1) {
    const calling = digits.slice(0, length);
    if (CALLING_CODES.has(calling)) return { calling, rest: digits.slice(length) };
  }
  return null;
}

/** The countries of one calling code: the main one first, then A to Z. */
function countriesOf(calling: string): Country[] {
  const main = MAIN_COUNTRY[calling];
  const all = countries().filter((c) => c.calling === `+${calling}`);
  return [...all.filter((c) => c.code === main), ...all.filter((c) => c.code !== main)];
}

/** The country a calling code stands for: the current one when it fits, else the main one. */
function countryForCallingCode(calling: string, preferred: CountryCode): CountryCode {
  if (getCountryCallingCode(preferred) === calling) return preferred;
  return countriesOf(calling)[0]?.code ?? preferred;
}

function searchByDigits(digits: string): Country[] {
  const found = splitCallingCode(digits);
  if (found) {
    const group = countriesOf(found.calling);
    if (found.rest === "") return group;
    // More digits than the code: some countries own a range of it (+1 242 is the Bahamas).
    const exact = readTyped(undefined, `+${digits}`)?.getCountry();
    return [...group.filter((c) => c.code === exact), ...group.filter((c) => c.code !== exact)];
  }
  // Part of a code so far: "+4" lists +40, +41, +43 and so on.
  return countries()
    .filter((c) => c.calling.slice(1).startsWith(digits))
    .sort(
      (a, b) =>
        a.calling.length - b.calling.length ||
        Number(a.calling) - Number(b.calling) ||
        Number(MAIN_COUNTRY[b.calling.slice(1)] === b.code) -
          Number(MAIN_COUNTRY[a.calling.slice(1)] === a.code),
    );
}

/**
 * Countries for a search, best match first. Matches the name, other common
 * names ("UK", "Holland"), the two-letter code and the calling code typed with
 * or without the plus ("+90", "90", "0090"). Returns null when there is nothing
 * to search for, so the caller shows the whole list.
 */
export function searchCountries(query: string): Country[] | null {
  const typed = query.trim();
  if (typed === "") return null;
  if (/^[+\d\s().-]+$/.test(typed)) {
    const digits = typed.replace(/\D/g, "");
    const code = !typed.startsWith("+") && digits.startsWith("00") ? digits.slice(2) : digits;
    return code === "" ? null : searchByDigits(code);
  }
  const folded = fold(typed);
  if (folded === "") return [];
  return book()
    .searchable.map((entry) => ({ country: entry.country, rank: rank(entry, folded) }))
    .filter((hit) => hit.rank >= 0)
    .sort((a, b) => a.rank - b.rank || position(a.country.code) - position(b.country.code))
    .map((hit) => hit.country);
}

function position(code: CountryCode): number {
  return POSITION.get(code) ?? 0;
}

function localeOf(tag: string): Intl.Locale | null {
  try {
    return new Intl.Locale(tag);
  } catch {
    return null;
  }
}

/**
 * The country of the device language, or null when it names none.
 * "tr-TR" is Türkiye; a bare "tr" takes the region of another entry for the
 * same language (["en", "en-GB"]) or, failing that, the language's usual one.
 */
export function deviceCountry(languages: readonly string[]): CountryCode | null {
  const first = languages[0] ? localeOf(languages[0]) : null;
  if (!first) return null;
  for (const tag of languages) {
    const locale = localeOf(tag);
    if (locale?.language !== first.language || !locale.region) continue;
    if (isSupportedCountry(locale.region)) return locale.region;
  }
  let likely: string | undefined;
  try {
    likely = first.maximize().region;
  } catch {
    likely = undefined;
  }
  return likely && isSupportedCountry(likely) ? likely : null;
}

/**
 * The short list above the full one: the device country, the United Kingdom
 * (the demo numbers are UK numbers) and the country picked now, without repeats.
 */
export function suggestedCountries(
  languages: readonly string[],
  current?: CountryCode,
): CountryCode[] {
  const device = deviceCountry(languages);
  const list: CountryCode[] = [];
  for (const code of [device, DEFAULT_COUNTRY, current]) {
    if (code && !list.includes(code)) list.push(code);
  }
  return list;
}

/* ------------------------------------------------------------------ entry */

/**
 * What is typed so far. `national` holds the digits as typed, without the
 * calling code; it may keep the national leading zero ("07700…"). Only while an
 * international prefix is still unfinished does it start with "+" or an exit
 * code ("+9", "00").
 */
export interface Entry {
  country: CountryCode;
  national: string;
}

/** Digits, and one leading "+" when the text has a plus before its first digit. */
export function cleanEntry(text: string): string {
  return parseIncompletePhoneNumber(text);
}

/** Cuts a cleaned entry down to the most digits the keypad accepts. */
export function capDigits(typed: string): string {
  const plus = typed.startsWith("+") ? "+" : "";
  return plus + typed.slice(plus.length).slice(0, MAX_NATIONAL_DIGITS);
}

/**
 * The digits dialled after "+" or after an exit code, or null for a national
 * entry. The exit code is the country's own (00 in most of the world, 011 in
 * the United States) and "00" everywhere, because people write it that way.
 */
function dialledAbroad(country: CountryCode, typed: string): string | null {
  if (typed.startsWith("+")) return typed.slice(1);
  const metadata = new Metadata();
  metadata.selectNumberingPlan(country);
  const exit = metadata.numberingPlan?.IDDPrefix();
  const own = exit ? new RegExp(`^(?:${exit})`).exec(typed) : null;
  const rest = own ? typed.slice(own[0].length) : typed.startsWith("00") ? typed.slice(2) : null;
  // No calling code starts with 0, so "000…" is not an exit code followed by one.
  return rest === null || rest.startsWith("0") ? null : rest;
}

/** Turns a finished international prefix into the country it names. */
function absorbPrefix(entry: Entry): Entry {
  const abroad = dialledAbroad(entry.country, entry.national);
  if (abroad === null) return entry;
  const found = splitCallingCode(abroad);
  if (!found) return entry;
  return {
    country: countryForCallingCode(found.calling, entry.country),
    national: found.rest,
  };
}

/**
 * One key on the keypad: a digit, or "+" at the very start. Returns the new
 * entry, or null when the key changes nothing (not a digit, a "+" after the
 * start, or the number is full).
 */
export function typeKey(entry: Entry, key: string): Entry | null {
  if (key === "+") return entry.national === "" ? { ...entry, national: "+" } : null;
  if (!/^[0-9]$/.test(key)) return null;
  if (entry.national.replace(/\D/g, "").length >= MAX_NATIONAL_DIGITS) return null;
  return absorbPrefix({ country: entry.country, national: entry.national + key });
}

/**
 * Reads pasted text. "+44 7700 900 214" or "0044…" sets the country too
 * (exactly: "+1 416…" is Canada); anything else is read as national digits for
 * the current country. Returns null when the text holds no digit.
 */
export function parsePasted(text: string, current: CountryCode): Entry | null {
  const typed = cleanEntry(text);
  const digits = typed.replace(/\D/g, "");
  if (digits === "") return null;

  const abroad = dialledAbroad(current, typed);
  if (abroad !== null) {
    const parsed = parsePhoneNumberFromString(`+${abroad}`);
    if (parsed?.country) return { country: parsed.country, national: parsed.nationalNumber };
    const entry = absorbPrefix({ country: current, national: `+${abroad}` });
    return { country: entry.country, national: capDigits(entry.national) };
  }

  // The whole number without its plus ("44 7700 900 214"): drop the calling code.
  const calling = getCountryCallingCode(current);
  if (digits.startsWith(calling) && checkEntry(current, digits).e164 === `+${digits}`) {
    return { country: current, national: digits.slice(calling.length) };
  }
  return { country: current, national: capDigits(digits) };
}

/** Splits an E.164 number into a country and national digits for the keypad. */
export function splitE164(e164: string, fallback: CountryCode = DEFAULT_COUNTRY): Entry {
  const parsed = parsePhoneNumberFromString(e164);
  if (!parsed) return { country: fallback, national: capDigits(e164.replace(/\D/g, "")) };
  return {
    country: parsed.country ?? countryForCallingCode(parsed.countryCallingCode, fallback),
    national: String(parsed.nationalNumber),
  };
}

/* ------------------------------------------------------------------ check */

/**
 * empty: nothing typed. short: still typing. long: too many digits.
 * wrong: no number of this country looks like this. nocountry: an
 * international prefix no country uses. ok: complete, with an E.164 form.
 */
export type EntryStatus = "empty" | "short" | "long" | "wrong" | "nocountry" | "ok";

export interface EntryCheck {
  status: EntryStatus;
  /** Set only when the status is "ok". */
  e164: string | null;
}

/*
 * libphonenumber says whether a finished number is valid, not whether a number
 * that is not valid yet could still become valid. That second answer is what
 * keeps the line under the field calm: "Keep typing." while more digits can
 * help, an error only once none can. It comes from the country's general
 * pattern for national numbers (a regular expression of digits, classes, groups,
 * "|", "?" and "{n,m}"), read here into a small tree and walked with the typed
 * digits; past the last typed digit any digit fits.
 */
export type Pattern =
  | { kind: "digit"; allowed: ReadonlySet<string> }
  | { kind: "sequence"; parts: Pattern[] }
  | { kind: "choice"; options: Pattern[] }
  | { kind: "repeat"; part: Pattern; min: number; max: number };

const ANY_DIGIT: ReadonlySet<string> = new Set("0123456789");
/** No walk goes past this many digits. */
const WALK_LIMIT = MAX_NATIONAL_DIGITS + 3;

/** Reads a pattern, or returns null when it uses anything this reader does not know. */
export function readPattern(source: string): Pattern | null {
  let at = 0;

  function choice(): Pattern {
    const options = [sequence()];
    while (source[at] === "|") {
      at += 1;
      options.push(sequence());
    }
    return options.length === 1 && options[0] ? options[0] : { kind: "choice", options };
  }

  function sequence(): Pattern {
    const parts: Pattern[] = [];
    while (at < source.length && source[at] !== "|" && source[at] !== ")") {
      parts.push(repeated(single()));
    }
    return { kind: "sequence", parts };
  }

  function single(): Pattern {
    const char = source[at];
    if (char === "(") {
      at += source.startsWith("(?:", at) ? 3 : 1;
      const inner = choice();
      if (source[at] !== ")") throw new Error("group");
      at += 1;
      return inner;
    }
    if (char === "[") {
      at += 1;
      const allowed = new Set<string>();
      while (source[at] !== "]") {
        const from = source[at];
        if (from === "\\" && source[at + 1] === "d") {
          for (const digit of ANY_DIGIT) allowed.add(digit);
          at += 2;
        } else if (from !== undefined && /[0-9]/.test(from)) {
          const ranged = source[at + 1] === "-";
          const to = ranged ? source[at + 2] : from;
          if (to === undefined || !/[0-9]/.test(to) || to < from) throw new Error("class");
          for (let d = Number(from); d <= Number(to); d += 1) allowed.add(String(d));
          at += ranged ? 3 : 1;
        } else {
          throw new Error("class");
        }
      }
      at += 1;
      return { kind: "digit", allowed };
    }
    if (char === "\\" && source[at + 1] === "d") {
      at += 2;
      return { kind: "digit", allowed: ANY_DIGIT };
    }
    if (char !== undefined && /[0-9]/.test(char)) {
      at += 1;
      return { kind: "digit", allowed: new Set([char]) };
    }
    throw new Error("character");
  }

  function repeated(part: Pattern): Pattern {
    if (source[at] === "?") {
      at += 1;
      return { kind: "repeat", part, min: 0, max: 1 };
    }
    if (source[at] === "{") {
      const count = /^\{(\d+)(?:,(\d+))?\}/.exec(source.slice(at));
      if (!count) throw new Error("count");
      at += count[0].length;
      const min = Number(count[1]);
      const max = count[2] === undefined ? min : Number(count[2]);
      if (max < min) throw new Error("count");
      return { kind: "repeat", part, min, max };
    }
    return part;
  }

  try {
    const pattern = choice();
    return at === source.length ? pattern : null;
  } catch {
    return null;
  }
}

/** Every place the pattern can stop when it starts at one of `starts`. */
function stops(pattern: Pattern, digits: string, starts: ReadonlySet<number>): Set<number> {
  switch (pattern.kind) {
    case "digit": {
      const out = new Set<number>();
      for (const start of starts) {
        const digit = digits[start];
        // Past the typed digits any digit can still come.
        if (start < WALK_LIMIT && (digit === undefined || pattern.allowed.has(digit))) {
          out.add(start + 1);
        }
      }
      return out;
    }
    case "sequence": {
      let here = new Set(starts);
      for (const part of pattern.parts) {
        if (here.size === 0) break;
        here = stops(part, digits, here);
      }
      return here;
    }
    case "choice": {
      const out = new Set<number>();
      for (const option of pattern.options) {
        for (const stop of stops(option, digits, starts)) out.add(stop);
      }
      return out;
    }
    case "repeat": {
      let here = new Set(starts);
      for (let n = 0; n < pattern.min && here.size > 0; n += 1) {
        here = stops(pattern.part, digits, here);
      }
      const out = new Set(here);
      for (let n = pattern.min; n < pattern.max && here.size > 0; n += 1) {
        here = stops(pattern.part, digits, here);
        for (const stop of here) out.add(stop);
      }
      return out;
    }
  }
}

/**
 * complete: the digits are one whole match of the pattern.
 * canGrow: adding one or more digits can make them a whole match.
 */
export function fitPattern(
  pattern: Pattern,
  digits: string,
): { complete: boolean; canGrow: boolean } {
  const reached = stops(pattern, digits, new Set([0]));
  let canGrow = false;
  for (const stop of reached) if (stop > digits.length) canGrow = true;
  return { complete: reached.has(digits.length), canGrow };
}

const PATTERNS = new Map<CountryCode, Pattern | null>();

/** The general pattern of a country's national numbers, or null when it cannot be read. */
export function nationalPattern(country: CountryCode): Pattern | null {
  const known = PATTERNS.get(country);
  if (known !== undefined) return known;
  const metadata = new Metadata();
  metadata.selectNumberingPlan(country);
  // The pattern is in libphonenumber's metadata but not in its typings.
  const plan = metadata.numberingPlan as { nationalNumberPattern?: () => unknown } | undefined;
  const source =
    typeof plan?.nationalNumberPattern === "function" ? plan.nationalNumberPattern() : null;
  const pattern = typeof source === "string" ? readPattern(source) : null;
  PATTERNS.set(country, pattern);
  return pattern;
}

/** What is known about the numbers of one calling code. */
interface Plan {
  /** The patterns a number may match, or null when one of them cannot be read. */
  patterns: Pattern[] | null;
  /** The fewest digits a number can have. */
  shortest: number;
}

const PLANS = new Map<string, Plan>();

/**
 * A number typed under one country may belong to another that shares its
 * calling code (typed under "United States", it may be Canadian), so the plan
 * covers every country of the calling code.
 */
function planFor(country: CountryCode): Plan {
  const calling = getCountryCallingCode(country);
  const known = PLANS.get(calling);
  if (known) return known;
  let patterns: Pattern[] | null = [];
  let shortest = MAX_NATIONAL_DIGITS;
  for (const { code } of countriesOf(calling)) {
    const pattern = nationalPattern(code);
    patterns = pattern && patterns ? [...patterns, pattern] : null;
    const metadata = new Metadata();
    metadata.selectNumberingPlan(code);
    for (const length of metadata.numberingPlan?.possibleLengths() ?? []) {
      shortest = Math.min(shortest, length);
    }
  }
  const plan = { patterns, shortest };
  PLANS.set(calling, plan);
  return plan;
}

/** Could these digits become a number with more digits typed? */
function canGrow(plan: Plan, country: CountryCode, digits: string): boolean {
  if (plan.patterns) return plan.patterns.some((pattern) => fitPattern(pattern, digits).canGrow);
  // Without the patterns only the length is known: longer may still be fine.
  return validatePhoneNumberLength(`${digits}0`, country) !== "TOO_LONG";
}

/**
 * Do these digits begin with a whole number, followed by extra digits? Asked of
 * libphonenumber, which knows more than the general pattern where countries
 * share a calling code ("111 111 1111" is ten digits, the usual UK length, and
 * no UK number at any length: wrong, not long).
 */
function hasWholeStart(country: CountryCode, digits: string): boolean {
  for (let length = digits.length - 1; length > 0; length -= 1) {
    const start = parsePhoneNumberFromString(digits.slice(0, length), country);
    if (start?.isPossible() && (isDemoNumber(start.number) || start.isValid())) return true;
  }
  return false;
}

/** The digits as typed, without the national prefix the country dials first ("0", "1", "8"). */
function withoutNationalPrefix(country: CountryCode, digits: string): string {
  return readTyped(country, digits)?.getNationalNumber() ?? digits;
}

/**
 * The same digits read every way they can be meant: as typed, as libphonenumber
 * reads them, without the national prefix, and without a calling code typed with
 * no plus ("44 7700…").
 */
function readingsOf(country: CountryCode, national: string, parsedNational: string): string[] {
  const readings = new Set([national, parsedNational, withoutNationalPrefix(country, national)]);
  const calling = getCountryCallingCode(country);
  if (national.startsWith(calling)) {
    const rest = national.slice(calling.length);
    readings.add(rest);
    readings.add(withoutNationalPrefix(country, rest));
  }
  readings.delete("");
  return [...readings];
}

/**
 * Does typing one digit a few more times make a valid number? Some countries
 * accept short local forms (a number without its area code) that their general
 * pattern does not show; libphonenumber itself knows them.
 */
function validWithMoreDigits(country: CountryCode, national: string): boolean {
  for (const digit of "0123456789") {
    let longer = national;
    while (longer.length < MAX_NATIONAL_DIGITS) {
      longer += digit;
      if (parsePhoneNumberFromString(longer, country)?.isValid()) return true;
    }
  }
  return false;
}

const none = (status: Exclude<EntryStatus, "ok">): EntryCheck => ({ status, e164: null });

/**
 * Checks the entry as typed so far. It says "wrong" or "long" only when no
 * further digit could turn the entry into a number, so an error stays an error
 * and "Keep typing." never follows one.
 */
export function checkEntry(country: CountryCode, national: string): EntryCheck {
  if (national === "") return none("empty");

  const abroad = dialledAbroad(country, national);
  if (abroad !== null) {
    const found = splitCallingCode(abroad);
    if (found) return checkEntry(countryForCallingCode(found.calling, country), found.rest);
    const stillACode = [...CALLING_CODES].some((code) => code.startsWith(abroad));
    return none(stillACode ? "short" : "nocountry");
  }

  const parsed = parsePhoneNumberFromString(national, country);
  if (parsed?.isPossible() && (isDemoNumber(parsed.number) || parsed.isValid())) {
    return { status: "ok", e164: parsed.number };
  }

  const plan = planFor(country);
  // Fewer digits than any number of this country has: no verdict yet.
  if (national.length < plan.shortest) return none("short");

  const readings = readingsOf(country, national, parsed ? String(parsed.nationalNumber) : "");
  if (readings.some((digits) => canGrow(plan, country, digits))) return none("short");
  if (validWithMoreDigits(country, national)) return none("short");
  if (validatePhoneNumberLength(national, country) === "TOO_LONG") return none("long");
  if (readings.some((digits) => hasWholeStart(country, digits))) return none("long");
  return none("wrong");
}

/** E.164 for a complete entry, or null while the number is incomplete. */
export function entryToE164(country: CountryCode, national: string): string | null {
  return checkEntry(country, national).e164;
}
