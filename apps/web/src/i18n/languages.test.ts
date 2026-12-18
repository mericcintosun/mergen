import { describe, expect, it } from "vitest";
import {
  browserLanguage,
  firstLanguage,
  languageOfPath,
  localPath,
  withoutLanguage,
} from "./languages";
import { localTo } from "./local-link";

describe("addresses per language", () => {
  it("reads the language from the first part of an address only", () => {
    expect(languageOfPath("/tr")).toBe("tr");
    expect(languageOfPath("/tr/privacy")).toBe("tr");
    for (const path of ["/", "/privacy", "/app", "/trail", "/how-it-works/tr", "/en"]) {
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

  it("leaves the app's addresses alone", () => {
    for (const path of ["/app", "/app/pay", "/app/activity"]) {
      expect(localPath(path, "tr")).toBe(path);
    }
    expect(localPath("/apples", "tr")).toBe("/tr/apples");
  });

  it("keeps the query and the fragment of a link", () => {
    expect(localTo("/how-it-works#questions", "tr")).toBe("/tr/how-it-works#questions");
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
  });

  it("is the person's own choice before the browser's", () => {
    expect(firstLanguage("/", "en", ["tr-TR"])).toBe("en");
    expect(firstLanguage("/app", "tr", ["en-US"])).toBe("tr");
  });

  it("is the first language of the browser that Mergen has, else English", () => {
    expect(firstLanguage("/", null, ["tr-TR", "en-US"])).toBe("tr");
    expect(browserLanguage(["de-DE", "tr", "en"])).toBe("tr");
    expect(browserLanguage(["en-GB", "tr"])).toBe("en");
    expect(browserLanguage(["fr-FR"])).toBe("en");
    expect(browserLanguage([])).toBe("en");
  });
});
