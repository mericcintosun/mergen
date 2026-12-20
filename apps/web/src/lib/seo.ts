/**
 * The head of every page: title, description, canonical address, what a link preview
 * shows and whether search engines may list the page.
 *
 * One table (PAGES) feeds three readers, so they cannot drift apart:
 *   - the build (vite.seo.ts) writes one HTML file per page with these tags already in it,
 *     because link previews and many crawlers never run scripts;
 *   - the router (src/app/router.tsx) applies the same tags when a visitor moves between pages;
 *   - robots.txt and sitemap.xml are written from it.
 *
 * Every page search engines may list has one address per language (/privacy, /es/privacy),
 * and each names the others. The words come from src/i18n/seo/. The address of the site comes
 * from one place: VITE_SITE_URL at build time, or DEFAULT_SITE_URL.
 *
 * This file is loaded by the Vite config as well as by the app, so it imports nothing
 * through the "@/" alias and touches the document only inside applyHead().
 */
// The ".ts" is for the Vite config, which loads this file with Node's own resolver.
import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  languageOfPath,
  localPath,
  withoutLanguage,
  type Language,
} from "../i18n/languages.ts";
import { seo as en, type SeoPageKey, type SeoWords } from "../i18n/seo/en.ts";
import { seo as es } from "../i18n/seo/es.ts";
import { seo as tr } from "../i18n/seo/tr.ts";

/** What each language says about the pages. */
export const SEO: Record<Language, SeoWords> = { en, es, tr };

/** How link previews write a language. Their name for the Spanish of Latin America is es_LA. */
const OG_LOCALE: Record<Language, string> = { en: "en_GB", es: "es_LA", tr: "tr_TR" };

/** Where the site is published. Set VITE_SITE_URL at build time when the domain changes. */
export const DEFAULT_SITE_URL = "https://mergen-pi.vercel.app";

/** The origin for canonical links, the sitemap and link previews, without a trailing slash. */
export function resolveSiteUrl(value: string | undefined): string {
  const given = (value ?? "").trim();
  if (!given) return DEFAULT_SITE_URL;
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    throw new Error(`VITE_SITE_URL is not an address: "${given}". Example: https://example.com`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`VITE_SITE_URL must start with https:// (got "${given}").`);
  }
  return url.origin;
}

export interface SitePage {
  /** Which entry of src/i18n/seo/ describes it. */
  key: SeoPageKey;
  /** Its English address, without a trailing slash. Empty for the not-found page. */
  path: string;
  /** The file the build writes for it in English, relative to the output folder. */
  file: string;
  /** Whether search engines may list it. */
  index: boolean;
  /**
   * The lazily loaded route modules that draw it (the same files src/app/routes.tsx imports).
   * Its HTML file hints at them, so the browser fetches them with the first script and not
   * one round trip after it.
   */
  modules: readonly string[];
}

/** What every app tab loads: the layout, and the toaster main.tsx fetches on an app address. */
const APP_SHELL = ["src/app/app-layout.tsx", "src/features/shell/app-toaster.tsx"];

/** Every page with an address of its own. The app's tabs are real pages, but not for search. */
export const PAGES: readonly SitePage[] = [
  {
    key: "home",
    path: "/",
    file: "index.html",
    index: true,
    modules: ["src/pages/landing/page.tsx"],
  },
  {
    key: "howItWorks",
    path: "/how-it-works",
    file: "how-it-works.html",
    index: true,
    modules: ["src/pages/how-it-works/page.tsx"],
  },
  {
    key: "privacy",
    path: "/privacy",
    file: "privacy.html",
    index: true,
    modules: ["src/pages/privacy/page.tsx"],
  },
  {
    key: "app",
    path: "/app",
    file: "app.html",
    index: false,
    modules: [...APP_SHELL, "src/features/number/number-screen.tsx"],
  },
  {
    key: "app",
    path: "/app/pay",
    file: "app/pay.html",
    index: false,
    modules: [...APP_SHELL, "src/features/pay/pay-screen.tsx"],
  },
  {
    key: "app",
    path: "/app/activity",
    file: "app/activity.html",
    index: false,
    modules: [...APP_SHELL, "src/features/activity/activity-screen.tsx"],
  },
];

/** What any other address gets. The host serves this file with status 404. */
export const NOT_FOUND_PAGE: SitePage = {
  key: "notFound",
  path: "",
  file: "404.html",
  index: false,
  modules: ["src/pages/not-found/page.tsx"],
};

/**
 * The picture a link preview shows, with its words in the language of the page:
 * apps/web/public/og.jpg, og-es.jpg and og-tr.jpg. scripts/brand-images.mjs draws the three
 * alike, and `imageAlt` in src/i18n/seo/ says what each one says.
 */
export const PREVIEW_IMAGE = {
  paths: { en: "/og.jpg", es: "/og-es.jpg", tr: "/og-tr.jpg" } satisfies Record<Language, string>,
  type: "image/jpeg",
  width: 1200,
  height: 630,
} as const;

/** The page behind an address, in any language. Query, fragment and a trailing slash do not matter. */
export function pageFor(pathname: string): SitePage {
  const clean = (pathname.split(/[?#]/)[0] ?? "").replace(/\/+$/, "") || "/";
  const plain = withoutLanguage(clean);
  const page = PAGES.find(({ path }) => path === plain);
  // The app has no address per language: /tr/app is nobody's page.
  return page && (page.index || plain === clean) ? page : NOT_FOUND_PAGE;
}

/** The language an address is written in. The app's addresses are written in none. */
export const pageLanguage = (pathname: string): Language =>
  languageOfPath(pathname) ?? DEFAULT_LANGUAGE;

/** The languages a page has an address in. */
export const languagesOf = (page: SitePage): readonly Language[] =>
  page.index ? LANGUAGES : [DEFAULT_LANGUAGE];

/** The file the build writes for a page in a language: how-it-works.html, tr/how-it-works.html. */
export function fileOf(page: SitePage, language: Language): string {
  if (language === DEFAULT_LANGUAGE) return page.file;
  return page.path === "/" ? `${language}.html` : `${language}/${page.file}`;
}

/** The full address of a page, as search engines should know it. */
export function canonicalUrl(page: SitePage, siteUrl: string, language: Language = "en"): string {
  return `${siteUrl}${localPath(page.path, language)}`;
}

export interface HeadTag {
  tag: "title" | "meta" | "link" | "script";
  attrs: Record<string, string>;
  /** The text inside <title> or <script>. */
  text?: string;
}

/** Structured data, with nothing in it that is not on the page: no ratings, counts or prices. */
function structuredData(
  page: SitePage,
  siteUrl: string,
  language: Language,
): Record<string, unknown> | null {
  if (!page.index) return null;
  const seo = SEO[language];
  const home = canonicalUrl(PAGES[0]!, siteUrl, language);
  if (page.key === "home") {
    return {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "@id": `${siteUrl}/#website`,
      url: home,
      name: seo.siteName,
      description: seo.tagline,
      inLanguage: language,
    };
  }
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: seo.siteName, item: home },
      {
        "@type": "ListItem",
        position: 2,
        name: seo.pages[page.key].title.replace(/ · .*$/, ""),
        item: canonicalUrl(page, siteUrl, language),
      },
    ],
  };
}

/** Every tag this module owns in <head>, for one page, in the order they are written. */
export function headTags(page: SitePage, siteUrl: string, language: Language = "en"): HeadTag[] {
  const seo = SEO[language];
  const { title, description } = seo.pages[page.key];
  const image = `${siteUrl}${PREVIEW_IMAGE.paths[language]}`;
  const tags: HeadTag[] = [
    { tag: "title", attrs: {}, text: title },
    { tag: "meta", attrs: { name: "description", content: description } },
    {
      tag: "meta",
      attrs: {
        name: "robots",
        content: page.index ? "index, follow, max-image-preview:large" : "noindex",
      },
    },
  ];
  if (page.index) {
    const href = canonicalUrl(page, siteUrl, language);
    tags.push({ tag: "link", attrs: { rel: "canonical", href } });
    for (const other of languagesOf(page)) {
      const address = canonicalUrl(page, siteUrl, other);
      tags.push({ tag: "link", attrs: { rel: "alternate", hreflang: other, href: address } });
    }
    tags.push({
      tag: "link",
      attrs: { rel: "alternate", hreflang: "x-default", href: canonicalUrl(page, siteUrl) },
    });
  }
  tags.push(
    { tag: "meta", attrs: { property: "og:type", content: "website" } },
    { tag: "meta", attrs: { property: "og:site_name", content: seo.siteName } },
    { tag: "meta", attrs: { property: "og:locale", content: OG_LOCALE[language] } },
    { tag: "meta", attrs: { property: "og:title", content: title } },
    { tag: "meta", attrs: { property: "og:description", content: description } },
  );
  if (page.path) {
    tags.push({
      tag: "meta",
      attrs: { property: "og:url", content: canonicalUrl(page, siteUrl, language) },
    });
  }
  tags.push(
    { tag: "meta", attrs: { property: "og:image", content: image } },
    { tag: "meta", attrs: { property: "og:image:type", content: PREVIEW_IMAGE.type } },
    { tag: "meta", attrs: { property: "og:image:width", content: String(PREVIEW_IMAGE.width) } },
    { tag: "meta", attrs: { property: "og:image:height", content: String(PREVIEW_IMAGE.height) } },
    { tag: "meta", attrs: { property: "og:image:alt", content: seo.imageAlt } },
    { tag: "meta", attrs: { name: "twitter:card", content: "summary_large_image" } },
    { tag: "meta", attrs: { name: "twitter:site", content: "@GetMergen" } },
  );
  const data = structuredData(page, siteUrl, language);
  if (data) {
    tags.push({
      tag: "script",
      attrs: { type: "application/ld+json" },
      // "<" is escaped so the data can never close the script element.
      text: JSON.stringify(data).replace(/</g, "\\u003c"),
    });
  }
  return tags;
}

const escapeAttr = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeText = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** The tags as HTML, one per line, for the files the build writes. */
export function renderHead(tags: readonly HeadTag[], indent = "    "): string {
  return tags
    .map(({ tag, attrs, text }) => {
      const attrText = Object.entries(attrs)
        .map(([name, value]) => ` ${name}="${escapeAttr(value)}"`)
        .join("");
      if (tag === "title") return `${indent}<title>${escapeText(text ?? "")}</title>`;
      if (tag === "script") return `${indent}<script${attrText}>${text ?? ""}</script>`;
      return `${indent}<${tag}${attrText} />`;
    })
    .join("\n");
}

/** How to find a tag this module owns in a live document. */
function selectorOf({ tag, attrs }: HeadTag): string {
  if (tag === "title") return "title";
  if (tag === "script") return 'script[type="application/ld+json"]';
  if (tag === "link") {
    const language = attrs.hreflang ? `[hreflang="${attrs.hreflang}"]` : "";
    return `link[rel="${attrs.rel}"]${language}`;
  }
  return attrs.property ? `meta[property="${attrs.property}"]` : `meta[name="${attrs.name}"]`;
}

/** Tags a page may lack. They are removed when the next page does not have them. */
const OPTIONAL = [
  'link[rel="canonical"]',
  ...[...LANGUAGES, "x-default"].map((name) => `link[rel="alternate"][hreflang="${name}"]`),
  'meta[property="og:url"]',
  'script[type="application/ld+json"]',
];

/**
 * Makes a live document's head match a page: updates the tags that are there, adds the
 * missing ones and removes the ones the page does not have. Other tags are left alone.
 */
export function applyHead(doc: Document, tags: readonly HeadTag[]): void {
  const wanted = new Set(tags.map(selectorOf));
  for (const selector of OPTIONAL) {
    if (!wanted.has(selector)) doc.head.querySelector(selector)?.remove();
  }
  for (const item of tags) {
    if (item.tag === "title") {
      if (doc.title !== item.text) doc.title = item.text ?? "";
      continue;
    }
    let element = doc.head.querySelector(selectorOf(item));
    if (!element) {
      element = doc.createElement(item.tag);
      doc.head.appendChild(element);
    }
    for (const [name, value] of Object.entries(item.attrs)) {
      if (element.getAttribute(name) !== value) element.setAttribute(name, value);
    }
    if (item.tag === "script" && element.textContent !== item.text) {
      element.textContent = item.text ?? "";
    }
  }
}

/** robots.txt: every page may be read (the app's pages say "noindex" themselves). */
export function robotsTxt(siteUrl: string): string {
  return [
    "# Mergen: a demo with test money.",
    "# The app's pages may be read, and ask not to be listed with a robots tag of their own.",
    "User-agent: *",
    "Allow: /",
    "Disallow: /svc/",
    "Disallow: /address",
    "",
    `Sitemap: ${siteUrl}/sitemap.xml`,
    "",
  ].join("\n");
}

/** sitemap.xml: the pages search engines may list, by their canonical address in each language. */
export function sitemapXml(siteUrl: string): string {
  const urls = PAGES.filter((page) => page.index)
    .flatMap((page) =>
      languagesOf(page).map((language) => {
        const others = languagesOf(page)
          .map((other) => {
            const href = escapeAttr(canonicalUrl(page, siteUrl, other));
            return `<xhtml:link rel="alternate" hreflang="${other}" href="${href}"/>`;
          })
          .join("");
        return `  <url><loc>${escapeText(canonicalUrl(page, siteUrl, language))}</loc>${others}</url>`;
      }),
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`;
}
