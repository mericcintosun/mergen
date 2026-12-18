/**
 * The language that dates, amounts and country names are written in right now. It is kept
 * apart from i18next so that plain helpers (lib/format.ts, state/money.ts, state/time.ts) can
 * read it without loading any words. Only src/i18n/index.ts changes it.
 */
import { DEFAULT_LANGUAGE, type Language } from "./languages";

let current: Language = DEFAULT_LANGUAGE;

export const currentLocale = (): Language => current;

export function setCurrentLocale(language: Language): void {
  current = language;
}
