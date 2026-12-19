/**
 * The language that dates, amounts and country names are written in right now. It is kept
 * apart from i18next so that plain helpers (lib/format.ts, state/money.ts, state/time.ts) can
 * read it without loading any words. Only src/i18n/index.ts changes it.
 */
import { DEFAULT_LANGUAGE, type Language } from "./languages";

/**
 * Languages whose countries write numbers in different ways: "$1.50" in Mexico, "$ 1,50" in
 * Colombia, "1,50 $" in Spain. For these the device's own tag decides ("es-MX", "es-CO"). A device
 * that names no country gets the way named here: the Spanish of Mergen is that of Latin America,
 * and so are its numbers.
 */
const BY_COUNTRY: Partial<Record<Language, string>> = { es: "es-419" };

let current: Language = DEFAULT_LANGUAGE;
let formats: string = DEFAULT_LANGUAGE;

export const currentLocale = (): Language => current;

/** What numbers, amounts and dates are written by: the language, or its way in one country. */
export const formatLocale = (): string => formats;

/** `device` is what the browser says it reads (navigator.languages), its first choice first. */
export function setCurrentLocale(language: Language, device: readonly string[] = []): void {
  current = language;
  formats = formatLocaleOf(language, device);
}

/** What a page in `language` is formatted by on a device that reads `device`. */
export function formatLocaleOf(language: Language, device: readonly string[]): string {
  const usual = BY_COUNTRY[language];
  if (!usual) return language;
  for (const tag of device) {
    const [base, ...rest] = tag.toLowerCase().split(/[-_]/);
    if (base !== language || rest.length === 0) continue;
    try {
      return Intl.getCanonicalLocales(tag.replace(/_/g, "-"))[0] ?? usual;
    } catch {
      // Not a tag that Intl knows how to read. The next one may be.
    }
  }
  return usual;
}
