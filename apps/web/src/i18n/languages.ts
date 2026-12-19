/**
 * The languages of Mergen, and how one is chosen.
 *
 * - The site has an address per language: /privacy in English, /es/privacy in Spanish and
 *   /tr/privacy in Turkish, so a link keeps its language and search engines can list each.
 * - The app has one set of addresses (/app, /app/pay, /app/activity) and follows the person.
 *
 * The build reads this file too (vite.seo.ts), so it imports nothing and touches the browser
 * only inside the functions that say so.
 */
/** In the order the switch lists them: A to Z by their own names. */
export const LANGUAGES = ["en", "es", "tr"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Its pages have no prefix, and it is what everybody else gets. */
export const DEFAULT_LANGUAGE: Language = "en";

/** Each language by its own name, as the switch writes it. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  en: "English",
  es: "Español",
  tr: "Türkçe",
};

export const isLanguage = (value: unknown): value is Language =>
  LANGUAGES.includes(value as Language);

/** Where the person's own choice is kept on this device. It holds one of LANGUAGES, nothing else. */
const STORE = "language";

/** The language an address names, or null when it names none ("/" and the app's addresses). */
export function languageOfPath(pathname: string): Language | null {
  const first = pathname.split("/")[1];
  return isLanguage(first) && first !== DEFAULT_LANGUAGE ? first : null;
}

/** The address without its language: "/tr/privacy" gives "/privacy", "/tr" gives "/". */
export function withoutLanguage(pathname: string): string {
  const language = languageOfPath(pathname);
  return language ? pathname.slice(language.length + 1) || "/" : pathname;
}

const isAppPath = (path: string) => /^\/app(?:[/?#]|$)/.test(path);

/** The same page in `language`. The app's addresses are the same in every language. */
export function localPath(path: string, language: Language): string {
  const plain = withoutLanguage(path);
  if (language === DEFAULT_LANGUAGE || isAppPath(plain)) return plain;
  return plain === "/" ? `/${language}` : `/${language}${plain}`;
}

/** Browser only. The language this person chose here before, or null. */
export function savedLanguage(): Language | null {
  try {
    const saved = localStorage.getItem(STORE);
    return isLanguage(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** Browser only. Remembers the choice on this device. */
export function saveLanguage(language: Language): void {
  try {
    localStorage.setItem(STORE, language);
  } catch {
    // Storage can be blocked. The choice then lasts for this visit.
  }
}

/** The first language of the browser's list that Mergen has, else English. */
export function browserLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split("-")[0];
    if (isLanguage(base)) return base;
  }
  return DEFAULT_LANGUAGE;
}

/**
 * The language for a visit that starts at `pathname`: the one the address names, else the one
 * the person chose, else the browser's.
 */
export function firstLanguage(
  pathname: string,
  saved: Language | null,
  preferred: readonly string[],
): Language {
  return languageOfPath(pathname) ?? saved ?? browserLanguage(preferred);
}
