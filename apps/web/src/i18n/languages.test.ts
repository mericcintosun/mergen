import { describe, expect, it } from "vitest";
import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  LANGUAGE_NAMES,
  browserLanguage,
  firstLanguage,
  isLanguage,
  languageOfPath,
  localPath,
  withoutLanguage,
} from "./languages";
import { localTo } from "./local-link";
import { formatLocaleOf } from "./locale";

const OTHERS = LANGUAGES.filter((language) => language !== DEFAULT_LANGUAGE);

describe("the languages", () => {
  it("are English, Spanish and Turkish, each with its own name", () => {
    expect([...LANGUAGES].sort()).toEqual(["en", "es", "tr"]);
    expect(LANGUAGES.map((language) => LANGUAGE_NAMES[language])).toEqual([
      "English",
      "Español",
      "Türkçe",
    ]);
    expect(isLanguage("es")).toBe(true);
    for (const value of ["ES", "es-MX", "de", "", null, undefined]) {
      expect(isLanguage(value)).toBe(false);
    }
  });
});

describe("addresses per language", () => {
  it("reads the language from the first part of an address only", () => {
    expect(languageOfPath("/tr")).toBe("tr");
    expect(languageOfPath("/tr/privacy")).toBe("tr");
    expect(languageOfPath("/es")).toBe("es");
    expect(languageOfPath("/es/how-it-works")).toBe("es");
    for (const path of ["/", "/privacy", "/app", "/trail", "/how-it-works/tr", "/en"]) {
      expect(languageOfPath(path)).toBeNull();
    }
    // A word that starts like a language is not one.
    for (const path of ["/essay", "/es-MX", "/español", "/privacy/es"]) {
      expect(languageOfPath(path)).toBeNull();
    }
  });

  it("gives the same page in another language and back", () => {
    for (const path of ["/", "/how-it-works", "/privacy", "/no-such-page"]) {
      expect(withoutLanguage(localPath(path, "tr"))).toBe(path);
      expect(localPath(localPath(path, "tr"), "en")).toBe(path);
    }
    expect(localPath("/", "tr")).toBe("/tr");
    expect(localPath("/privacy", "tr")).toBe("/tr/privacy");
    expect(localPath("/tr/privacy", "tr")).toBe("/tr/privacy");
  });

  it("does so for every language, also from one to another", () => {
    for (const language of OTHERS) {
      for (const path of ["/", "/how-it-works", "/privacy", "/no-such-page"]) {
        const local = localPath(path, language);
        expect(local).toBe(path === "/" ? `/${language}` : `/${language}${path}`);
        expect(languageOfPath(local)).toBe(language);
        expect(withoutLanguage(local)).toBe(path);
        for (const other of LANGUAGES) expect(localPath(local, other)).toBe(localPath(path, other));
      }
    }
    expect(localPath("/tr/privacy", "es")).toBe("/es/privacy");
    expect(localPath("/es", "tr")).toBe("/tr");
    expect(localPath("/es", "en")).toBe("/");
  });

  it("leaves the app's addresses alone", () => {
    for (const path of ["/app", "/app/pay", "/app/activity"]) {
      for (const language of LANGUAGES) expect(localPath(path, language)).toBe(path);
    }
    expect(localPath("/apples", "tr")).toBe("/tr/apples");
  });

  it("keeps the query and the fragment of a link", () => {
    expect(localTo("/how-it-works#questions", "tr")).toBe("/tr/how-it-works#questions");
    expect(localTo("/privacy?from=app#top", "es")).toBe("/es/privacy?from=app#top");
    expect(localTo("#main", "tr")).toBe("#main");
    expect(localTo({ pathname: "/privacy", hash: "#top" }, "tr")).toEqual({
      pathname: "/tr/privacy",
      hash: "#top",
    });
  });
});

describe("the language of a first visit", () => {
  it("is the one the address names, whatever was chosen before", () => {
    expect(firstLanguage("/tr/privacy", "en", ["en-US"])).toBe("tr");
    expect(firstLanguage("/es", "tr", ["tr-TR"])).toBe("es");
  });

  it("is the person's own choice before the browser's", () => {
    expect(firstLanguage("/", "en", ["tr-TR"])).toBe("en");
    expect(firstLanguage("/app", "tr", ["en-US"])).toBe("tr");
    expect(firstLanguage("/app", "es", ["tr-TR"])).toBe("es");
  });

  it("is the first language of the browser that Mergen has, else English", () => {
    expect(firstLanguage("/", null, ["tr-TR", "en-US"])).toBe("tr");
    expect(browserLanguage(["de-DE", "tr", "en"])).toBe("tr");
    expect(browserLanguage(["en-GB", "tr"])).toBe("en");
    expect(browserLanguage(["fr-FR"])).toBe("en");
    expect(browserLanguage([])).toBe("en");
  });

  it("is Spanish for a browser of any country that reads it", () => {
    for (const tag of ["es", "es-MX", "es-CO", "es-AR", "es-419", "es-ES", "ES-us"]) {
      expect(firstLanguage("/", null, [tag, "en-US"]), tag).toBe("es");
    }
    expect(browserLanguage(["pt-BR", "es-419", "tr"])).toBe("es");
    expect(browserLanguage(["en-US", "es-MX"])).toBe("en");
  });
});

describe("what numbers and dates are written by", () => {
  it("is the language itself where one way of writing goes with it", () => {
    expect(formatLocaleOf("en", ["en-GB", "en"])).toBe("en");
    expect(formatLocaleOf("tr", ["tr-TR"])).toBe("tr");
  });

  it("is the device's own country for Spanish, which is written differently in each", () => {
    expect(formatLocaleOf("es", ["es-MX", "es"])).toBe("es-MX");
    expect(formatLocaleOf("es", ["en-US", "es_co"])).toBe("es-CO");
    expect(formatLocaleOf("es", ["es-ES"])).toBe("es-ES");
    expect(formatLocaleOf("es", ["es-419"])).toBe("es-419");
    expect(formatLocaleOf("es", ["es-!!", "es-AR"])).toBe("es-AR");
  });

  it("is that of Latin America for Spanish on a device that names no country", () => {
    expect(formatLocaleOf("es", [])).toBe("es-419");
    expect(formatLocaleOf("es", ["es"])).toBe("es-419");
    expect(formatLocaleOf("es", ["en-US", "tr-TR"])).toBe("es-419");
  });
});
