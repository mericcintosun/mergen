/**
 * The languages at work: which one a visit starts in, how it changes, and the words in it.
 *
 * English is part of the first script. Any other language is a file of its own that loads
 * before the first paint, and only for the people who read it. Words of the app go through
 * t("…"); words of the site pages come from useSite().
 *
 * Importing this file settles the address: somebody who reads Turkish and opens "/" gets
 * "/tr" before the router looks at it. The language a link names always wins.
 */
import { useSyncExternalStore } from "react";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import * as en from "./en";
import {
  browserLanguage,
  firstLanguage,
  languageOfPath,
  localPath,
  savedLanguage,
  saveLanguage,
  type Language,
} from "./languages";
import { formatLocale, setCurrentLocale } from "./locale";
import type { Dictionary, SiteWords } from "./words";

/** The languages that are not part of the first script. A language without words does not compile. */
const LOADERS: Record<Exclude<Language, "en">, () => Promise<Dictionary>> = {
  es: () => import("./es"),
  tr: () => import("./tr"),
};

const dictionaries: Partial<Record<Language, Dictionary>> = { en };

const inBrowser = typeof window !== "undefined" && typeof navigator !== "undefined";
const start: Language = inBrowser
  ? firstLanguage(window.location.pathname, savedLanguage(), navigator.languages ?? [])
  : "en";

/** Moves a fresh visit to the address of its language, unless the address already names one. */
function settleAddress(): void {
  const { pathname, search, hash } = window.location;
  if (languageOfPath(pathname)) return;
  const local = localPath(pathname, start);
  if (local !== pathname) window.history.replaceState(null, "", `${local}${search}${hash}`);
}
if (inBrowser) settleAddress();

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en.app } },
  lng: "en",
  fallbackLng: "en",
  defaultNS: "translation",
  interpolation: { escapeValue: false },
  initAsync: false,
  returnNull: false,
});

/** Puts the page in `language`, once its words are there. The choice is not remembered. */
export async function showLanguage(language: Language): Promise<void> {
  if (language !== "en" && !dictionaries[language]) {
    const words = await LOADERS[language]();
    dictionaries[language] = words;
    i18n.addResourceBundle(language, "translation", words.app);
  }
  // Numbers and dates follow the device where a language is written differently by country.
  setCurrentLocale(language, inBrowser ? (navigator.languages ?? []) : []);
  if (inBrowser) document.documentElement.lang = language;
  await i18n.changeLanguage(language);
}

/** Loads the words of this visit. The first paint waits for it. */
export async function startLanguage(): Promise<void> {
  // A language that cannot be loaded (offline, blocked) leaves the page in English.
  if (start !== "en") await showLanguage(start).catch(() => showLanguage("en"));
  else await showLanguage("en");
}

/** Changes the language and remembers it on this device. */
export async function changeLanguage(language: Language): Promise<void> {
  await showLanguage(language);
  saveLanguage(language);
}

const subscribe = (changed: () => void) => {
  i18n.on("languageChanged", changed);
  return () => i18n.off("languageChanged", changed);
};
const language = () => (i18n.language as Language) ?? "en";

/** The language of the page. The component draws again when it changes. */
export const useLanguage = (): Language => useSyncExternalStore(subscribe, language, language);

/** What numbers and dates are written by on this page. It follows the language. */
export const useFormatLocale = (): string => {
  useLanguage();
  return formatLocale();
};

/** The words of the site pages in the language of the page. */
export const useSite = (): SiteWords => (dictionaries[useLanguage()] ?? en).site;

export { i18n, browserLanguage };
export default i18n;
