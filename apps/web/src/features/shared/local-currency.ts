/**
 * The money a person thinks in, from the country their device is set to. It is only ever shown
 * next to the dollars, as "about". Countries whose rate is not known show no second amount.
 */
import { useMemo } from "react";
import { useLanguage } from "@/i18n";

/** The money of some countries. Dollars need no second line. */
const CURRENCY_OF: Readonly<Record<string, string>> = {
  TR: "TRY",
  BR: "BRL",
  MX: "MXN",
  AR: "ARS",
  CL: "CLP",
  CO: "COP",
  PE: "PEN",
  GB: "GBP",
  CH: "CHF",
  CA: "CAD",
  JP: "JPY",
  KR: "KRW",
  IN: "INR",
  PH: "PHP",
  TH: "THB",
  ZA: "ZAR",
  KE: "KES",
  NG: "NGN",
  HK: "HKD",
};
const EURO = new Set("AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" "));

/** The currency for a list of browser languages, or null when there is none to show. */
export function localCurrency(tags: readonly string[], language: string): string | null {
  for (const tag of tags) {
    const region = /[-_]([A-Za-z]{2})\b/.exec(tag)?.[1]?.toUpperCase();
    if (!region) continue;
    if (EURO.has(region)) return "EUR";
    return CURRENCY_OF[region] ?? null;
  }
  // No country was named. Turkish is the language of one, so a browser that only says "tr" still
  // says enough. Spanish is read in twenty countries with money of their own: a bare "es" (or
  // "es-419", Latin America as a whole) shows no second amount, because a guess would be wrong.
  return language === "tr" ? "TRY" : null;
}

export function useLocalCurrency(): string | null {
  const language = useLanguage();
  return useMemo(() => localCurrency(navigator.languages ?? [], language), [language]);
}
