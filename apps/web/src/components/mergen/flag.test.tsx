// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { getCountries } from "libphonenumber-js";
import { afterEach, describe, expect, it } from "vitest";
import { Flag, flagSrc } from "./flag";

// React's act() asks for this flag when no test library sets it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The flag files in apps/web/public/flags, by name. Nothing is loaded: only the names count. */
const files = Object.keys(import.meta.glob("../../../public/flags/*.svg")).map((path) =>
  path.slice(path.lastIndexOf("/") + 1),
);

describe("flag files", () => {
  it("there is one for every country a number can have", () => {
    const missing = getCountries().filter((code) => !files.includes(`${code}.svg`));
    // If this fails after a libphonenumber update, run: node scripts/copy-flags.mjs
    expect(missing).toEqual([]);
  });

  it("and none that no country uses", () => {
    const wanted = new Set(getCountries().map((code) => `${code}.svg`));
    expect(files.filter((file) => !wanted.has(file))).toEqual([]);
    expect(files.length).toBeGreaterThan(200);
  });

  it("are served from this site, under the app's base path", () => {
    expect(flagSrc("GB")).toBe("/flags/GB.svg");
    expect(flagSrc("TR")).toBe("/flags/TR.svg");
  });
});

describe("Flag", () => {
  let root: Root | undefined;
  const host = () => document.body.firstElementChild as HTMLElement;

  function show(country: Parameters<typeof Flag>[0]["country"]) {
    if (!root) {
      const box = document.createElement("div");
      document.body.append(box);
      root = createRoot(box);
    }
    act(() => root?.render(<Flag country={country} />));
  }

  afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = "";
  });

  it("is a small decorative image with a fixed size, loaded lazily", () => {
    show("GB");
    const image = host().querySelector("img");
    expect(image?.getAttribute("src")).toBe("/flags/GB.svg");
    expect(image?.getAttribute("alt")).toBe("");
    expect(image?.getAttribute("width")).toBe("24");
    expect(image?.getAttribute("height")).toBe("16");
    expect(image?.getAttribute("loading")).toBe("lazy");
    expect(image?.getAttribute("decoding")).toBe("async");
  });

  it("falls back to a quiet globe when the file does not load", () => {
    show("GB");
    act(() => {
      host().querySelector("img")?.dispatchEvent(new Event("error"));
    });
    expect(host().querySelector("img")).toBeNull();
    const globe = host().querySelector("[data-slot=flag]");
    expect(globe?.getAttribute("aria-hidden")).toBe("true");
    expect(globe?.querySelector("svg")).not.toBeNull();

    // Another country gets a fresh try.
    show("TR");
    expect(host().querySelector("img")?.getAttribute("src")).toBe("/flags/TR.svg");
  });
});
