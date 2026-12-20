// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import manifestSource from "../../public/site.webmanifest?raw";
import brandImagesSource from "../../../../scripts/brand-images.mjs?raw";
import * as en from "@/i18n/en";
import * as es from "@/i18n/es";
import * as tr from "@/i18n/tr";
import { LANGUAGES } from "@/i18n/languages";
import { seo } from "@/i18n/seo/en";
import routesSource from "@/app/routes.tsx?raw";
import {
  DEFAULT_SITE_URL,
  NOT_FOUND_PAGE,
  PAGES,
  PREVIEW_IMAGE,
  SEO,
  applyHead,
  canonicalUrl,
  fileOf,
  headTags,
  pageFor,
  pageLanguage,
  renderHead,
  resolveSiteUrl,
  robotsTxt,
  sitemapXml,
  type HeadTag,
} from "./seo";

const SITE = "https://example.test";
/** Source files the table may name, as "src/…" paths. Nothing is loaded. */
const sourceFiles = new Set(
  Object.keys(
    import.meta.glob(["../pages/**/*.tsx", "../app/*.tsx", "../features/**/*.tsx", "./*.ts"]),
  ).map((path) => (path.startsWith("./") ? `src/lib/${path.slice(2)}` : `src/${path.slice(3)}`)),
);
/** Files in public/, as the addresses they are served at. */
const publicFiles = new Set(
  Object.keys(import.meta.glob(["../../public/*", "../../public/icons/*"])).map((path) =>
    path.replace("../../public", ""),
  ),
);
/** The preview pictures' bytes, by the address each is served at. */
const previewImages = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../../public/og*.jpg", {
      query: "?inline",
      import: "default",
      eager: true,
    }),
  ).map(([path, bytes]) => [path.replace("../../public", ""), bytes]),
);
/** The words of the site's pages, by language. */
const SITE_WORDS = { en: en.site, es: es.site, tr: tr.site };
const listed = PAGES.filter((page) => page.index);

const content = (tags: HeadTag[], key: string) =>
  tags.find((t) => t.attrs.name === key || t.attrs.property === key)?.attrs.content;
const titleOf = (tags: HeadTag[]) => tags.find((t) => t.tag === "title")?.text;

describe("the site address", () => {
  it("has one default", () => {
    expect(resolveSiteUrl(undefined)).toBe(DEFAULT_SITE_URL);
    expect(resolveSiteUrl("  ")).toBe(DEFAULT_SITE_URL);
    expect(DEFAULT_SITE_URL).toMatch(/^https:\/\/[^/]+$/);
  });

  it("keeps only the origin of what it is given", () => {
    expect(resolveSiteUrl("https://pay.example.com/")).toBe("https://pay.example.com");
    expect(resolveSiteUrl("https://pay.example.com/some/path?x=1")).toBe("https://pay.example.com");
  });

  it("refuses what is not a web address, so a build cannot publish broken links", () => {
    expect(() => resolveSiteUrl("pay.example.com")).toThrow(/VITE_SITE_URL/);
    expect(() => resolveSiteUrl("ftp://pay.example.com")).toThrow(/https/);
  });
});

describe("the table of pages", () => {
  it("finds a page whatever the query, the fragment or a trailing slash", () => {
    expect(pageFor("/").key).toBe("home");
    expect(pageFor("").key).toBe("home");
    expect(pageFor("/how-it-works/").key).toBe("howItWorks");
    expect(pageFor("/privacy?x=1#top").key).toBe("privacy");
    expect(pageFor("/app/pay").path).toBe("/app/pay");
  });

  it("treats every other address as not found", () => {
    for (const path of ["/nope", "/app/nope", "/how-it-works/more", "/index.html"]) {
      expect(pageFor(path)).toBe(NOT_FOUND_PAGE);
    }
  });

  it("lists the public pages and keeps the app and the not-found page out of search", () => {
    expect(listed.map((page) => page.path)).toEqual(["/", "/how-it-works", "/privacy"]);
    expect(PAGES.filter((page) => page.path.startsWith("/app")).every((p) => !p.index)).toBe(true);
    expect(NOT_FOUND_PAGE.index).toBe(false);
  });

  it("writes each page to its own file, at the address without the extension", () => {
    const files = [...PAGES, NOT_FOUND_PAGE].map((page) => page.file);
    expect(new Set(files).size).toBe(files.length);
    for (const page of PAGES.filter((p) => p.path !== "/")) {
      expect(page.file).toBe(`${page.path.slice(1)}.html`);
    }
    expect(NOT_FOUND_PAGE.file).toBe("404.html");
  });

  it("names route files that exist", () => {
    const modules = [...PAGES, NOT_FOUND_PAGE].flatMap((p) => p.modules);
    for (const module of modules) expect(sourceFiles.has(module), module).toBe(true);
  });

  it("covers every page the router can show", () => {
    // Each lazy route in src/app/routes.tsx has to be preloaded by some page's file.
    const lazy = [...routesSource.matchAll(/import\("@\/([^"]+)"\)/g)].map((m) => `src/${m[1]}`);
    expect(lazy.length).toBeGreaterThanOrEqual(7);
    const named = new Set([...PAGES, NOT_FOUND_PAGE].flatMap((page) => page.modules));
    for (const module of lazy) {
      expect(
        [...named].some((file) => file.replace(/\.tsx?$/, "") === module),
        module,
      ).toBe(true);
    }
    // And the router and this table name the same path segments, so a route cannot be
    // added without the HTML file the host needs to serve it ("app" is the tabs' parent).
    const routed = [...routesSource.matchAll(/\bpath: "([^"]+)"/g)]
      .map((m) => m[1] ?? "")
      .filter((path) => path !== "*");
    const tabled = new Set(PAGES.flatMap((page) => page.path.split("/").filter(Boolean)));
    expect([...new Set(routed)].sort()).toEqual([...tabled].sort());
  });
});

describe("the tags of a page", () => {
  it("gives every listed page its own title and description, at a length results show whole", () => {
    for (const language of LANGUAGES) {
      const titles = listed.map((page) => titleOf(headTags(page, SITE, language)));
      const descriptions = listed.map((page) =>
        content(headTags(page, SITE, language), "description"),
      );
      expect(new Set(titles).size, language).toBe(listed.length);
      expect(new Set(descriptions).size, language).toBe(listed.length);
      for (const title of titles) expect(title?.length, title).toBeLessThanOrEqual(60);
      for (const description of descriptions) {
        expect(description?.length, description).toBeGreaterThanOrEqual(70);
        expect(description?.length, description).toBeLessThanOrEqual(160);
      }
    }
  });

  it("invites people to the demo in words that say it is one", () => {
    expect(seo.pages.home.description).toMatch(/demo with test money/);
    expect(seo.pages.app.description).toMatch(/made-up demo number and test money/);
  });

  it("gives a listed page a canonical address and lets it be indexed", () => {
    for (const page of listed) {
      const tags = headTags(page, SITE);
      const canonical = tags.find((t) => t.attrs.rel === "canonical")?.attrs.href;
      expect(canonical).toBe(canonicalUrl(page, SITE));
      expect(canonical?.endsWith("/") && page.path !== "/").toBe(false);
      expect(content(tags, "robots")).toMatch(/^index, follow/);
      expect(content(tags, "og:url")).toBe(canonical);
    }
    expect(canonicalUrl(pageFor("/"), SITE)).toBe(`${SITE}/`);
  });

  it("marks the app and the not-found page noindex, with no canonical address", () => {
    for (const page of [...PAGES.filter((p) => !p.index), NOT_FOUND_PAGE]) {
      const tags = headTags(page, SITE);
      expect(content(tags, "robots")).toBe("noindex");
      expect(tags.some((t) => t.attrs.rel === "canonical")).toBe(false);
      expect(tags.some((t) => t.tag === "script")).toBe(false);
    }
    expect(content(headTags(NOT_FOUND_PAGE, SITE), "og:url")).toBeUndefined();
  });

  it("points link previews at the picture in the page's language, by its full address", () => {
    expect(PREVIEW_IMAGE.paths).toEqual({ en: "/og.jpg", es: "/og-es.jpg", tr: "/og-tr.jpg" });
    for (const language of LANGUAGES) {
      for (const page of [...PAGES, NOT_FOUND_PAGE]) {
        const tags = headTags(page, SITE, language);
        expect(content(tags, "og:image")).toBe(`${SITE}${PREVIEW_IMAGE.paths[language]}`);
        expect(content(tags, "og:image:type")).toBe(PREVIEW_IMAGE.type);
        expect(content(tags, "og:image:width")).toBe(String(PREVIEW_IMAGE.width));
        expect(content(tags, "og:image:height")).toBe(String(PREVIEW_IMAGE.height));
        expect(content(tags, "og:image:alt")).toBe(SEO[language].imageAlt);
        expect(content(tags, "twitter:card")).toBe("summary_large_image");
        expect(content(tags, "og:title")).toBe(titleOf(tags));
        expect(content(tags, "og:description")).toBe(content(tags, "description"));
      }
    }
    // A file that is written once for everybody (the app, not found) names the English one.
    expect(content(headTags(NOT_FOUND_PAGE, SITE), "og:image")).toBe(`${SITE}/og.jpg`);
  });

  it("ships every preview picture at the size the tags state", () => {
    for (const language of LANGUAGES) {
      const path = PREVIEW_IMAGE.paths[language];
      expect(publicFiles.has(path), path).toBe(true);
      const bytes = Uint8Array.from(atob((previewImages[path] ?? "").split(",")[1] ?? ""), (c) =>
        c.charCodeAt(0),
      );
      // Previews are skipped by some apps when the picture is heavier than about 300 kB.
      expect(bytes.length, path).toBeGreaterThan(10_000);
      expect(bytes.length, path).toBeLessThan(300_000);
      // A JPEG states its size in the first start-of-frame segment (marker FFC0 to FFC2).
      const view = new DataView(bytes.buffer);
      let at = 2;
      while (
        at < bytes.length - 9 &&
        !(
          view.getUint8(at) === 0xff &&
          view.getUint8(at + 1) >= 0xc0 &&
          view.getUint8(at + 1) <= 0xc2
        )
      ) {
        at += 2 + view.getUint16(at + 2);
      }
      expect(view.getUint16(at + 5), path).toBe(PREVIEW_IMAGE.height);
      expect(view.getUint16(at + 7), path).toBe(PREVIEW_IMAGE.width);
    }
  });

  it("draws each preview picture with the words of its language", () => {
    // scripts/brand-images.mjs writes the pictures. Its lines are the hero's title and the
    // footer's line, and the alt text of the picture ends with the first of the two.
    for (const language of LANGUAGES) {
      const { landing, shell } = SITE_WORDS[language];
      expect(brandImagesSource, language).toContain(`"${landing.hero.title}"`);
      expect(brandImagesSource, language).toContain(`"${shell.footer.line}"`);
      expect(brandImagesSource, language).toContain(`"${landing.heroDemo.wallet}"`);
      expect(
        SEO[language].imageAlt.toLowerCase().endsWith(landing.hero.title.toLowerCase()),
        SEO[language].imageAlt,
      ).toBe(true);
    }
  });

  it("states only what is on the page in its structured data", () => {
    for (const page of listed) {
      const script = headTags(page, SITE).find((t) => t.tag === "script");
      const data = JSON.parse(script?.text ?? "null") as Record<string, unknown>;
      expect(data["@context"]).toBe("https://schema.org");
      expect(data["@type"]).toBe(page.key === "home" ? "WebSite" : "BreadcrumbList");
      expect(script?.text).not.toMatch(/rating|review|price|offer|userInteraction|"author"/i);
    }
  });

  it("writes HTML that cannot be broken by a quote or an angle bracket", () => {
    const html = renderHead([
      { tag: "title", attrs: {}, text: 'A & B <script>"' },
      { tag: "meta", attrs: { name: "description", content: 'say "hi" <b> & go' } },
      { tag: "script", attrs: { type: "application/ld+json" }, text: '{"a":"\\u003c/script>"}' },
    ]);
    expect(html).toContain('<title>A &amp; B &lt;script>"</title>');
    expect(html).toContain('content="say &quot;hi&quot; &lt;b&gt; &amp; go"');
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    const data = headTags(pageFor("/"), "https://x.test/</script>").find((t) => t.tag === "script");
    expect(data?.text).not.toContain("</script>");
  });
});

describe("keeping a live page's head in step", () => {
  const head = () => document.head;
  const fresh = (path: string) => {
    document.head.innerHTML =
      '<meta charset="UTF-8" />' + renderHead(headTags(pageFor(path), SITE));
  };

  it("changes nothing when the server already sent the right tags", () => {
    fresh("/how-it-works");
    const before = head().innerHTML;
    applyHead(document, headTags(pageFor("/how-it-works"), SITE));
    expect(head().innerHTML).toBe(before);
    expect(document.title).toBe(seo.pages.howItWorks.title);
  });

  it("follows a move from a listed page to another", () => {
    fresh("/");
    applyHead(document, headTags(pageFor("/privacy"), SITE));
    expect(document.title).toBe(seo.pages.privacy.title);
    expect(head().querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      `${SITE}/privacy`,
    );
    expect(head().querySelector('meta[name="description"]')?.getAttribute("content")).toBe(
      seo.pages.privacy.description,
    );
    expect(head().querySelector('script[type="application/ld+json"]')?.textContent).toContain(
      "BreadcrumbList",
    );
    expect(head().querySelectorAll('link[rel="canonical"], meta[name="robots"]')).toHaveLength(2);
  });

  it("drops the canonical link and the structured data on the way into the app, and restores them", () => {
    fresh("/");
    applyHead(document, headTags(pageFor("/app"), SITE));
    expect(head().querySelector('link[rel="canonical"]')).toBeNull();
    expect(head().querySelector('script[type="application/ld+json"]')).toBeNull();
    expect(head().querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex");
    expect(head().querySelector('meta[property="og:url"]')?.getAttribute("content")).toBe(
      `${SITE}/app`,
    );
    applyHead(document, headTags(NOT_FOUND_PAGE, SITE));
    expect(head().querySelector('meta[property="og:url"]')).toBeNull();
    applyHead(document, headTags(pageFor("/"), SITE));
    expect(head().querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(`${SITE}/`);
    expect(head().querySelector('meta[name="robots"]')?.getAttribute("content")).toMatch(/^index/);
    // Nothing was added twice on the way.
    for (const selector of ["title", 'meta[name="description"]', 'meta[property="og:title"]']) {
      expect(head().querySelectorAll(selector), selector).toHaveLength(1);
    }
    expect(head().querySelector('meta[charset="UTF-8"]')).not.toBeNull();
  });

  it("has the last word over a title a page set for itself", () => {
    fresh("/");
    document.title = "Mergen";
    applyHead(document, headTags(pageFor("/"), SITE));
    expect(document.title).toBe(seo.pages.home.title);
  });
});

describe("a page in every language", () => {
  const alternates = (tags: HeadTag[]) =>
    Object.fromEntries(
      tags.filter((t) => t.attrs.rel === "alternate").map((t) => [t.attrs.hreflang, t.attrs.href]),
    );

  it("is one page with an address, a file and words per language", () => {
    const page = pageFor("/tr/privacy");
    expect(page).toBe(pageFor("/privacy"));
    expect(pageLanguage("/tr/privacy")).toBe("tr");
    expect(pageFor("/es/privacy")).toBe(page);
    expect(pageLanguage("/es/privacy")).toBe("es");
    expect(LANGUAGES.map((language) => fileOf(page, language))).toEqual([
      "privacy.html",
      "es/privacy.html",
      "tr/privacy.html",
    ]);
    expect(fileOf(pageFor("/"), "tr")).toBe("tr.html");
    expect(fileOf(pageFor("/"), "es")).toBe("es.html");
    const titles = LANGUAGES.map((language) => titleOf(headTags(page, SITE, language)));
    expect(new Set(titles).size).toBe(LANGUAGES.length);
  });

  it("tells link previews which language a page is in", () => {
    const locales = LANGUAGES.map((language) =>
      content(headTags(pageFor("/"), SITE, language), "og:locale"),
    );
    expect(locales).toEqual(["en_GB", "es_LA", "tr_TR"]);
  });

  it("names its address in every language, and English for everybody else", () => {
    for (const language of LANGUAGES) {
      expect(alternates(headTags(pageFor("/privacy"), SITE, language))).toEqual({
        en: `${SITE}/privacy`,
        es: `${SITE}/es/privacy`,
        tr: `${SITE}/tr/privacy`,
        "x-default": `${SITE}/privacy`,
      });
    }
    for (const language of ["es", "tr"] as const) {
      const canonical = headTags(pageFor("/"), SITE, language).find(
        (t) => t.attrs.rel === "canonical",
      );
      expect(canonical?.attrs.href).toBe(`${SITE}/${language}`);
    }
  });

  it("has no second address for the app or for a page that does not exist", () => {
    expect(pageFor("/tr/app")).toBe(NOT_FOUND_PAGE);
    expect(pageFor("/tr/nope")).toBe(NOT_FOUND_PAGE);
    expect(pageFor("/es/app/pay")).toBe(NOT_FOUND_PAGE);
    expect(pageFor("/es/tr")).toBe(NOT_FOUND_PAGE);
    expect(alternates(headTags(pageFor("/app"), SITE))).toEqual({});
  });

  it("changes every tag when the language of an open page changes", () => {
    document.head.innerHTML = renderHead(headTags(pageFor("/privacy"), SITE, "en"));
    applyHead(document, headTags(pageFor("/tr/privacy"), SITE, "tr"));
    const fresh = document.createElement("head");
    fresh.innerHTML = renderHead(headTags(pageFor("/tr/privacy"), SITE, "tr"));
    // One for each language, and one for everybody else.
    expect(document.head.querySelectorAll('link[rel="alternate"]')).toHaveLength(
      LANGUAGES.length + 1,
    );
    expect(document.title).toBe(fresh.querySelector("title")?.textContent);
    expect(document.head.querySelector('meta[property="og:locale"]')?.outerHTML).toBe(
      fresh.querySelector('meta[property="og:locale"]')?.outerHTML,
    );
  });
});

describe("robots.txt, the sitemap and the web manifest", () => {
  it("lists exactly the public pages in the sitemap, by canonical address", () => {
    const xml = sitemapXml(SITE);
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual([
      `${SITE}/`,
      `${SITE}/es`,
      `${SITE}/tr`,
      `${SITE}/how-it-works`,
      `${SITE}/es/how-it-works`,
      `${SITE}/tr/how-it-works`,
      `${SITE}/privacy`,
      `${SITE}/es/privacy`,
      `${SITE}/tr/privacy`,
    ]);
    // Every address names all of its languages, itself included.
    for (const language of LANGUAGES) {
      const named = [...xml.matchAll(new RegExp(`hreflang="${language}" href="([^"]+)"`, "g"))];
      expect(named, language).toHaveLength(locs.length);
    }
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });

  it("lets crawlers read every page, so the app's noindex tag can be seen", () => {
    const robots = robotsTxt(SITE);
    expect(robots).toContain("User-agent: *\nAllow: /\n");
    expect(robots).not.toMatch(/Disallow: \/app/);
    expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  });

  it("describes the site in the manifest with the same line", () => {
    const manifest = JSON.parse(manifestSource) as {
      name: string;
      description: string;
      start_url: string;
      icons: { src: string }[];
    };
    expect(manifest.name).toBe(seo.siteName);
    expect(manifest.description).toBe(seo.tagline);
    expect(pageFor(manifest.start_url).key).toBe("app");
    for (const icon of manifest.icons) expect(publicFiles.has(icon.src), icon.src).toBe(true);
  });
});
