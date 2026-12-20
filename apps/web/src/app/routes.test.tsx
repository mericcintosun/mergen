// @vitest-environment happy-dom
/**
 * Which page the router draws at an address. The host serves a page only at its address as it
 * is written (vercel.json), and anything else gets 404.html, so the router has to agree with it.
 */
import { matchRoutes } from "react-router";
import { describe, expect, it } from "vitest";
import HowItWorksPage from "@/pages/how-it-works/page";
import LandingPage from "@/pages/landing/page";
import NotFoundPage from "@/pages/not-found/page";
import PrivacyPage from "@/pages/privacy/page";
import { routes } from "./routes";

/** The page at an address, and the routes with a path that lead to it. */
async function at(pathname: string) {
  const matches = matchRoutes(routes, pathname) ?? [];
  const lazy = matches.at(-1)?.route.lazy;
  if (typeof lazy !== "function") throw new Error(`${pathname} has no page.`);
  const { Component } = (await lazy()) as { Component: unknown };
  return { page: Component, under: matches.flatMap(({ route }) => route.path ?? []) };
}

describe("the route table", () => {
  it("draws each site page at its address, in every language", async () => {
    expect(await at("/")).toEqual({ page: LandingPage, under: [] });
    expect(await at("/privacy")).toEqual({ page: PrivacyPage, under: ["privacy"] });
    expect(await at("/how-it-works")).toEqual({ page: HowItWorksPage, under: ["how-it-works"] });
    for (const language of ["es", "tr"]) {
      expect(await at(`/${language}`)).toEqual({ page: LandingPage, under: [language] });
      expect(await at(`/${language}/privacy`)).toEqual({
        page: PrivacyPage,
        under: [language, "privacy"],
      });
    }
  });

  it("draws not found at an address with capital letters, as the host answers 404 for it", async () => {
    // Not in a language either: /ES is not a Spanish page.
    for (const path of ["/Privacy", "/ES", "/TR/privacy", "/How-It-Works", "/APP", "/app/Pay"]) {
      expect(await at(path), path).toEqual({ page: NotFoundPage, under: ["*"] });
    }
    // The language is written as it should be, the page is not: not found, in that language.
    expect(await at("/es/Privacy")).toEqual({ page: NotFoundPage, under: ["es", "*"] });
    expect(await at("/no-such-page")).toEqual({ page: NotFoundPage, under: ["*"] });
  });

  it("keeps the app at its three addresses", () => {
    const under = (pathname: string) =>
      (matchRoutes(routes, pathname) ?? []).flatMap(({ route }) => route.path ?? []);
    expect(under("/app")).toEqual(["app"]);
    expect(under("/app/pay")).toEqual(["app", "pay"]);
    expect(under("/app/activity")).toEqual(["app", "activity"]);
  });
});
