import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

export type { CountryCode };

/**
 * E.164 shape accepted everywhere in Mergen: "+", a non-zero first digit,
 * then 6 to 14 more digits (7 to 15 digits in total).
 */
export const E164_PATTERN = /^\+[1-9][0-9]{6,14}$/;

/**
 * Demo numbers come only from the UK range Ofcom reserves for drama and
 * fiction: +44 7700 900 000 to +44 7700 900 999. No real person can hold one.
 */
export const DEMO_RANGE = {
  prefix: "+447700900",
  first: "+447700900000",
  last: "+447700900999",
  size: 1000,
} as const;

/** The seeded sample payee. Fictional, inside DEMO_RANGE. */
export const SAMPLE_NUMBER = "+447700900100";

const DEMO_PATTERN = /^\+447700900[0-9]{3}$/;

/**
 * Practice numbers: the hundred that North America keeps for fiction, 555-0100 to 555-0199, in
 * one area code. No real person can hold one either. They stand in for a real number, in the
 * tests, in the sandbox and in the practice login of the public site.
 */
export const PRACTICE_RANGE = {
  prefix: "+121255501",
  first: "+12125550100",
  last: "+12125550199",
  size: 100,
} as const;

const PRACTICE_PATTERN = /^\+121255501[0-9]{2}$/;

/** Thrown by toE164 when the input cannot be a phone number. */
export class InvalidPhoneNumberError extends Error {
  override readonly name = "InvalidPhoneNumberError";
  constructor() {
    // The input is deliberately not part of the message, so it never lands in a log.
    super("Not a possible phone number");
  }
}

/**
 * Normalise user input to E.164 ("+447700900214").
 *
 * Uses libphonenumber's isPossible(), not isValid(): the fiction range above is
 * possible but not valid, and validity is a policy for whoever verifies the number.
 * Throws InvalidPhoneNumberError if the input cannot be a phone number.
 */
export function toE164(input: string, defaultCountry?: CountryCode): string {
  const parsed = parsePhoneNumberFromString(input.trim(), defaultCountry);
  if (!parsed || !parsed.isPossible()) throw new InvalidPhoneNumberError();
  const e164 = parsed.number;
  if (!E164_PATTERN.test(e164)) throw new InvalidPhoneNumberError();
  return e164;
}

/** Like toE164, but returns null instead of throwing. */
export function tryToE164(input: string, defaultCountry?: CountryCode): string | null {
  try {
    return toE164(input, defaultCountry);
  } catch {
    return null;
  }
}

/** True for an E.164 string inside DEMO_RANGE. */
export function isDemoNumber(e164: string): boolean {
  return DEMO_PATTERN.test(e164);
}

/** True for an E.164 string inside PRACTICE_RANGE. */
export function isPracticeNumber(e164: string): boolean {
  return PRACTICE_PATTERN.test(e164);
}

/**
 * Display grouping. Demo numbers read "+44 7700 900 214"; any other number
 * uses libphonenumber's international format. Unparseable input comes back unchanged.
 */
export function formatGrouped(e164: string): string {
  if (isDemoNumber(e164)) {
    return `+44 7700 900 ${e164.slice(-3)}`;
  }
  const parsed = parsePhoneNumberFromString(e164);
  return parsed ? parsed.formatInternational() : e164;
}
