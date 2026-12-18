/**
 * The files of the film (scripts/film writes them to public/video): one film per language, and
 * in two shapes: two phones side by side, or one at a time where the screen is a phone itself.
 */
import type { Language } from "@/i18n/languages";

export const SHAPES = {
  wide: { ending: "", width: 1920, height: 1200 },
  tall: { ending: "-tall", width: 1080, height: 1350 },
} as const;
export type Shape = keyof typeof SHAPES;

/** The film itself, the smaller file first: a browser takes the first one that it can play. */
export const KINDS = ["webm", "mp4"] as const;
/** Its first picture, which is there before the film and instead of it. */
export const PICTURE = "webp";

export const filmFile = (
  language: Language,
  shape: Shape,
  kind: (typeof KINDS)[number] | typeof PICTURE,
): string => `/video/mergen-loop-${language}${SHAPES[shape].ending}.${kind}`;
