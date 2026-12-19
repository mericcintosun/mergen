import { expect, it } from "vitest";
import { LANGUAGES } from "@/i18n/languages";
import { FILMED, KINDS, PICTURE, SHAPES, filmFile, filmLanguage, type Shape } from "./film-files";

/** The files in public/video, as the site addresses them. */
const there = Object.keys(import.meta.glob("/public/video/*")).map((file) =>
  file.replace("/public", ""),
);
const shapes = Object.keys(SHAPES) as Shape[];

it("is there in every filmed language and shape, with its picture, and nothing else is", () => {
  const named = FILMED.flatMap((language) =>
    shapes.flatMap((shape) =>
      [...KINDS, PICTURE].map((kind) => filmFile(language, shape, kind as typeof PICTURE)),
    ),
  );
  expect([...there].sort()).toEqual([...named].sort());
});

it("is the English one in a language that has not been filmed yet", () => {
  expect(FILMED).toContain("en");
  for (const language of LANGUAGES) {
    const shown = filmLanguage(language);
    expect(shown, language).toBe(FILMED.includes(language) ? language : "en");
    // Whatever page asks, the files it is given are there.
    for (const shape of shapes) {
      expect(there, language).toContain(filmFile(shown, shape, PICTURE));
    }
  }
});
