// @vitest-environment happy-dom
/**
 * The inline script of index.html decides a few things before the first paint: the look, the
 * language, and whether somebody made a wallet here before. The app decides the same things again
 * when it starts, from its own code. These tests run the script and hold the two together.
 */
import { beforeEach, describe, expect, it } from "vitest";
import indexHtml from "../index.html?raw";
import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  firstLanguage,
  localPath,
  saveLanguage,
  savedLanguage,
  type Language,
} from "./i18n/languages";
import { NOT_FOUND_PAGE, PAGES, languagesOf, pageFor } from "./lib/seo";
import { writeSaved } from "./state/device";

const script = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)![1]!;

interface Visit {
  path: string;
  /** What the browser says it reads, in order. */
  reads?: string[];
  /** The device prefers the dark look. */
  darkDevice?: boolean;
}

/** Opens a page as the host serves it, and says what the script made of it. */
function open({ path, reads = ["en-GB"], darkDevice = false }: Visit) {
  const url = new URL(path, "https://example.test");
  const html = document.createElement("html");
  html.lang = "en";
  if (languagesOf(pageFor(url.pathname)).length === 1) html.dataset.first = "en";
  const sentTo: string[] = [];
  const run = new Function("document", "location", "navigator", "matchMedia", script);
  run(
    { documentElement: html, querySelector: () => null, addEventListener: () => undefined },
    {
      pathname: url.pathname,
      search: url.search,
      hash: url.hash,
      replace: (to: string) => sentTo.push(to),
    },
    { languages: reads },
    () => ({ matches: darkDevice }),
  );
  return { html, sentTo: sentTo[0] ?? null };
}

beforeEach(() => localStorage.clear());

const OTHERS = LANGUAGES.filter((language) => language !== DEFAULT_LANGUAGE);
const PATHS = [
  ...PAGES.map((page) => page.path),
  ...OTHERS.flatMap((language) => [`/${language}`, `/${language}/privacy`, `/${language}/no-such`]),
  "/no-such",
  // Words that start like a language are not one.
  "/essay",
  "/trail",
];
const READERS = [
  ["en-GB"],
  ["tr-TR", "en"],
  ["de-DE", "tr"],
  ["de-DE", "en-US", "tr"],
  ["es-MX", "en"],
  ["es"],
  ["pt-BR", "es-419", "tr"],
  ["fr"],
  [],
];
const CHOICES: (Language | "de" | null)[] = [null, ...LANGUAGES, "de"];

describe("the language before the first paint", () => {
  it("is the one the app starts in, for every page, browser and earlier choice", () => {
    for (const path of PATHS) {
      for (const reads of READERS) {
        for (const choice of CHOICES) {
          localStorage.clear();
          if (choice === "de") localStorage.setItem("language", choice);
          else if (choice) saveLanguage(choice);
          const wanted = firstLanguage(path, savedLanguage(), reads);
          const { html, sentTo } = open({ path, reads });
          const what = `${path} for ${reads.join()} who chose ${choice}`;
          if (languagesOf(pageFor(path)).length === 1) {
            // One file for every language: it is shown in the right one, where it is.
            expect(html.lang, what).toBe(wanted);
            expect(html.dataset.first, what).toBe(wanted);
            expect(sentTo, what).toBeNull();
          } else {
            const address = localPath(path, wanted);
            expect(sentTo, what).toBe(address === path ? null : address);
            // Nobody sees the page in a language that is not theirs.
            expect(html.style.visibility, what).toBe(address === path ? "" : "hidden");
          }
        }
      }
    }
  });

  it("keeps what comes after the address", () => {
    expect(open({ path: "/how-it-works?a=1#questions", reads: ["tr"] }).sentTo).toBe(
      "/tr/how-it-works?a=1#questions",
    );
    expect(open({ path: "/privacy?a=1#top", reads: ["es-CO", "es"] }).sentTo).toBe(
      "/es/privacy?a=1#top",
    );
  });

  it("knows every language that has pages of its own", () => {
    const others = /var others = (\[[^\]]*\]);/.exec(script)?.[1] ?? "[]";
    expect(JSON.parse(others)).toEqual(OTHERS);
  });
});

describe("somebody who made a wallet here before", () => {
  it("is recognised by what the app keeps on the device", () => {
    expect(open({ path: "/app" }).html.dataset.first).toBe("en");
    writeSaved("a passkey", null);
    expect(open({ path: "/app" }).html.dataset.first).toBe("en-back");
    expect(open({ path: "/app", reads: ["tr"] }).html.dataset.first).toBe("tr-back");
    expect(open({ path: "/app", reads: ["es-AR"] }).html.dataset.first).toBe("es-back");
  });
});

describe("the look before the first paint", () => {
  it("is paper, unless this person chose another", () => {
    const dark = (visit: Partial<Visit> = {}) =>
      open({ path: "/", ...visit }).html.classList.contains("dark");
    expect(dark({ darkDevice: true })).toBe(false);
    localStorage.setItem("theme", "system");
    expect(dark({ darkDevice: true })).toBe(true);
    expect(dark()).toBe(false);
    localStorage.setItem("theme", "dark");
    expect(dark()).toBe(true);
  });
});

it("has a style that shows every first screen the build writes", () => {
  const shown = [
    ...indexHtml.matchAll(/html\[data-first="([^"]+)"\] #root > \[data-first~="\1"\]/g),
  ];
  expect(shown.map((match) => match[1]).sort()).toEqual(
    LANGUAGES.flatMap((language) => [language, `${language}-back`]).sort(),
  );
  // The pages this is about: the app's, and the one for an address that is nobody's.
  const shared = [...PAGES, NOT_FOUND_PAGE].filter((page) => languagesOf(page).length === 1);
  expect(shared.map((page) => page.key)).toEqual(["app", "app", "app", "notFound"]);
});
