/**
 * The phone numbers of every country, from libphonenumber and its rules. It is larger than any
 * page of the site, so only the app loads it, by importing this file (state/phone.ts does).
 * lib/format.ts asks it for whatever is not a made-up British number.
 */
import {
  AsYouType,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js";
import { learnPhones } from "./format";

/** The digit runs of a formatted number: "(212) 555-0100" gives 212, 555, 0100. */
function runs(formatted: string): string[] {
  return formatted.split(/\D+/).filter(Boolean);
}

const callingCode = (country: CountryCode): string => `+${getCountryCallingCode(country)}`;

/**
 * libphonenumber groups national digits well only when they start with the
 * national prefix (0…, 8…, 1…). Typed without it, the same digits group well
 * as an international number, so that form is used with its calling code dropped.
 */
function groups(country: CountryCode, digits: string): string[] | null {
  try {
    const typed = new AsYouType(country);
    const candidates = [runs(typed.input(digits))];
    if (!typed.isInternational() && typed.getNationalNumber() === digits) {
      const abroad = runs(new AsYouType().input(`${callingCode(country)}${digits}`));
      candidates.unshift(abroad.slice(1));
    }
    return candidates.find((each) => each.length > 0 && each.join("") === digits) ?? null;
  } catch {
    // The formatter fails on a few inputs (an exit code followed by a calling
    // code that does not exist). The digits are then shown as typed.
    return null;
  }
}

learnPhones({
  callingCode,
  groups,
  parts(e164) {
    const parsed = parsePhoneNumberFromString(e164);
    if (!parsed) return null;
    return {
      code: `+${parsed.countryCallingCode}`,
      // A number that is possible but not in use (as for the fiction ranges) names no country,
      // so the first possible one stands in.
      country: parsed.country ?? parsed.getPossibleCountries()[0],
      national: parsed.nationalNumber,
    };
  },
});
