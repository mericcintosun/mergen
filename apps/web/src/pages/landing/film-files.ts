/**
 * The files of the film (scripts/film writes them to public/video): one film per language that
 * has been filmed, and in two shapes: two phones side by side, or one at a time where the screen
 * is a phone itself.
 */
import { DEFAULT_LANGUAGE, type Language } from "@/i18n/languages";

/**
 * The languages that have a film of their own. Add one here when its files are in public/video
 * (`node scripts/film/record-loop.mjs <language>`, then loop.mjs): film-files.test.ts holds this
 * list and that folder together.
 */
export const FILMED: readonly Language[] = ["en", "es", "tr"];

/** The language of the film that a page in `language` shows: its own, else the English one. */
export const filmLanguage = (language: Language): Language =>
  FILMED.includes(language) ? language : DEFAULT_LANGUAGE;

export const SHAPES = {
  wide: { ending: "", width: 1920, height: 1200 },
  tall: { ending: "-tall", width: 1080, height: 1350 },
} as const;
export type Shape = keyof typeof SHAPES;

/** The film itself, the smaller file first: a browser takes the first one that it can play. */
export const KINDS = ["webm", "mp4"] as const;
/** Its first picture, which is there before the film and instead of it. */
export const PICTURE = "webp";

/** The longer film with the whole story, on a video site. It is in English, with subtitles. */
export const LONG_FILM = "https://youtu.be/zUP_XEoZHAQ";

export const filmFile = (
  language: Language,
  shape: Shape,
  kind: (typeof KINDS)[number] | typeof PICTURE,
): string => `/video/mergen-loop-${language}${SHAPES[shape].ending}.${kind}`;
