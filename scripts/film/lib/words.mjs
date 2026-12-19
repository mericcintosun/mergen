// The words of the app that the steps look for, per language. They are read from the app's own
// word lists, so a changed sentence cannot leave the film looking for an old one.

const APP = new URL("../../../apps/web/src/i18n/", import.meta.url);

/** `t("pay.review")` answers the sentence; `{{names}}` are filled in from the second argument. */
export async function wordsOf(language) {
  const file = await import(new URL(`${language}/app.ts`, APP).href);
  const words = file.app ?? file.en;
  return (path, fill = {}) => {
    const text = path.split(".").reduce((node, key) => node?.[key], words);
    if (typeof text !== "string") throw new Error(`No such words: ${path}`);
    return text.replace(/\{\{(\w+)\}\}/g, (_, name) => fill[name] ?? "");
  };
}

/**
 * What the phones of a film are set to. The Spanish ones are in Colombia: Dani, the person of
 * the story, lives in Medellín.
 */
export const LOCALE = { en: "en-GB", tr: "tr-TR", es: "es-CO" };

/** The languages a film can be made in: the ones above. */
export const LANGUAGES = Object.keys(LOCALE);
