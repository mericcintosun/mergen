/**
 * i18next start-up. Mergen is English only: one language, no detection and
 * no language switch. All copy lives in ./locales/en.ts.
 */
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "./locales/en";

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en } },
  lng: "en",
  fallbackLng: "en",
  defaultNS: "translation",
  interpolation: { escapeValue: false },
  initAsync: false,
  returnNull: false,
});

export { i18n };
export default i18n;
