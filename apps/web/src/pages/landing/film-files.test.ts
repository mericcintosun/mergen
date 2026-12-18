import { expect, it } from "vitest";
import { LANGUAGES } from "@/i18n/languages";
import { KINDS, PICTURE, SHAPES, filmFile, type Shape } from "./film-files";

/** The files in public/video, as the site addresses them. */
const there = Object.keys(import.meta.glob("/public/video/*")).map((file) =>
  file.replace("/public", ""),
);
const shapes = Object.keys(SHAPES) as Shape[];

it("is there in every language and shape, with its picture, and nothing else is", () => {
  const named = LANGUAGES.flatMap((language) =>
    shapes.flatMap((shape) =>
      [...KINDS, PICTURE].map((kind) => filmFile(language, shape, kind as typeof PICTURE)),
    ),
  );
  expect([...there].sort()).toEqual([...named].sort());
});
