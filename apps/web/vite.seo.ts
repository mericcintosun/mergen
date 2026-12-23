/**
 * The build step behind src/lib/seo.ts.
 *
 * The app is one script that draws every page, so on its own it would send the same empty HTML
 * for every address. Link previews and many crawlers never run that script: they read the
 * HTML and stop, and a slow phone shows nothing until it has run. So this plugin writes one HTML
 * file per page and language (dist/index.html, es.html, tr.html, how-it-works.html,
 * es/how-it-works.html and so on; the app's pages and 404.html have one file each). In each file:
 *
 *   - the page itself, as it first looks (vite.prerender.ts), and its styles. The browser draws
 *     it again when the scripts are there (src/main.tsx);
 *   - the page's own title, description, canonical link, robots rule and preview tags;
 *   - hints for the scripts that page needs. Without them the browser learns about a
 *     page's scripts only after the first script has run, one round trip later. The hints
 *     are marked low priority and come last in <head>, so the stylesheet and the first
 *     script are still fetched first.
 *
 * It also writes robots.txt and sitemap.xml from the same table of pages.
 *
 * The host serves each file at its address without the extension, and 404.html with
 * status 404 for any other address (see vercel.json). `vite preview` does the first of
 * the two as well. The dev server fills the same tags in for the address it is asked for.
 */
import type { Plugin } from "vite";
import { DEFAULT_LANGUAGE, LANGUAGES, localPath, type Language } from "./src/i18n/languages.ts";
import {
  NOT_FOUND_PAGE,
  PAGES,
  fileOf,
  headTags,
  languagesOf,
  pageFor,
  pageLanguage,
  renderHead,
  robotsTxt,
  sitemapXml,
  type SitePage,
} from "./src/lib/seo.ts";

import { withPrerender, type Draw } from "./vite.prerender.ts";

/** Where index.html wants the tags. */
const PLACEHOLDER = "<!-- seo:head -->";
/** Where index.html wants the page. */
const ROOT_TAG = `<div id="root"></div>`;
/** How index.html names its language. */
const HTML_TAG = `<html lang="${DEFAULT_LANGUAGE}">`;
/**
 * The opening tag of a file. `data-first` says that the file has its first screen once for every
 * kind of visitor; until the script in index.html names one, it is the one in English.
 */
const htmlTag = (page: SitePage, language: Language) =>
  languagesOf(page).length > 1
    ? `<html lang="${language}">`
    : `<html lang="${language}" data-first="${language}">`;
/** The words of a language that is not part of the first script (src/i18n/index.ts). */
const wordsOf = (language: Language) => `src/i18n/${language}/index.ts`;

/**
 * The files of the text font that each language needs (the letters of "ışık" are in the second;
 * those of "¿mañana?" are in the first).
 * The text is in the HTML, so the browser can ask for them at once and not only when it has read
 * the stylesheet.
 */
const FONTS: Record<Language, readonly string[]> = {
  en: ["schibsted-grotesk-latin-wght-normal"],
  es: ["schibsted-grotesk-latin-wght-normal"],
  tr: ["schibsted-grotesk-latin-wght-normal", "schibsted-grotesk-latin-ext-wght-normal"],
};

/** What every page loads besides its own code: main.tsx draws nothing without it. */
const MOTION = "src/lib/motion-features.ts";
/** An address that is nobody's page. */
const NOWHERE = "/not-found";

/**
 * The first screen of a page. A page with an address per language is in one language. The others
 * (the app and 404.html) are one file for everybody, so they carry the screen in every language,
 * and /app also the one for somebody who made a wallet here before. The script in index.html says
 * which one this visitor sees, before anything is painted.
 */
async function firstScreen(draw: Draw, page: SitePage, language: Language): Promise<string> {
  const path = page.path || NOWHERE;
  if (languagesOf(page).length > 1) return draw(localPath(path, language), language);
  const screens: string[] = [];
  for (const each of LANGUAGES) {
    const address = localPath(path, each);
    const usual = await draw(address, each);
    const back = await draw(address, each, { savedWallet: true });
    const add = (names: string, html: string) =>
      screens.push(`<div data-first="${names}" lang="${each}">${html}</div>`);
    if (back === usual) add(`${each} ${each}-back`, usual);
    else {
      add(each, usual);
      add(`${each}-back`, back);
    }
  }
  return screens.join("");
}

/**
 * Puts the stylesheet into the file. The page is in there already, so one answer from the host is
 * all that a first look at it needs. (Measured on a slow phone: as a file of its own, the
 * stylesheet shared the line with the scripts and came three times later than the page.) It is
 * kept with the page: a browser that comes back asks only whether the page has changed.
 *
 * The file stays, and the page still names it, switched off so that nobody fetches it. Vite's
 * loader looks for that link before it loads a part of the app that lists the stylesheet. Without
 * the link it would fetch the styles again, and without the file it would refuse to load the part.
 */
function withStyles(html: string, bundle: Record<string, { type: string; source?: unknown }>) {
  return html.replace(
    /^ *<link rel="stylesheet"([^>]* href="([^"]+)"[^>]*)>\n/gm,
    (_link, rest: string, href: string) => {
      const fileName = Object.keys(bundle).find((name) => href.endsWith(`/${name}`));
      const css = fileName && String(bundle[fileName]!.source).trim();
      if (!css || css.includes("</")) throw new Error(`The stylesheet ${href} cannot be put in.`);
      return `    <style>${css}</style>\n    <link rel="stylesheet" disabled${rest}>\n`;
    },
  );
}

/**
 * The text and its look come first and the scripts after them, so that a slow line does not spend
 * its first second on code. Vite puts them the other way round.
 */
function scriptsLast(head: string): string {
  const scripts: string[] = [];
  const rest = head.replace(
    /^ *<(?:script type="module"[^>]*><\/script>|link rel="modulepreload"[^>]*>)\n/gm,
    (line) => {
      scripts.push(line.replace(/ (crossorigin)/, ' fetchpriority="low" $1'));
      return "";
    },
  );
  return rest.replace(/^ *<\/head>/m, (end) => scripts.join("") + end);
}

/** The part of a bundled chunk this plugin reads. */
interface Chunk {
  type: "chunk";
  fileName: string;
  isEntry: boolean;
  facadeModuleId: string | null;
  moduleIds: string[];
  imports: string[];
}

export function seoPages(siteUrl: string): Plugin {
  let building = false;
  let base = "/";
  let root = "";
  let mode = "production";

  return {
    name: "mergen:seo-pages",
    enforce: "post",
    // The pages are drawn by a build of their own, for Node (vite.prerender.ts). It has no HTML.
    apply: (_config, env) => !env.isSsrBuild,

    configResolved(config) {
      building = config.command === "build";
      ({ base, root, mode } = config);
    },

    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        if (!html.includes(PLACEHOLDER)) {
          throw new Error(`index.html has lost its "${PLACEHOLDER}" line: the page has no title.`);
        }
        // A build fills the line in once per page, in generateBundle below.
        if (building) return html;
        const url = ctx.originalUrl ?? "/";
        const page = pageFor(url);
        const language = pageLanguage(url.split(/[?#]/)[0] ?? "/");
        const head = renderHead(headTags(page, siteUrl, language)).trimStart();
        return html.replace(PLACEHOLDER, () => head).replace(HTML_TAG, htmlTag(page, language));
      },
    },

    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").split("?")[0];
        if (path === "/robots.txt") {
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.end(robotsTxt(siteUrl));
        } else if (path === "/sitemap.xml") {
          res.setHeader("Content-Type", "application/xml; charset=utf-8");
          res.end(sitemapXml(siteUrl));
        } else {
          next();
        }
      });
    },

    async generateBundle(_options, bundle) {
      const shell = bundle["index.html"];
      if (!shell || shell.type !== "asset") return this.error("The build produced no index.html.");
      const template = scriptsLast(withStyles(String(shell.source), bundle));
      for (const part of [PLACEHOLDER, HTML_TAG, ROOT_TAG]) {
        if (!template.includes(part)) return this.error(`The built index.html has no "${part}".`);
      }

      const chunks = Object.values(bundle).filter((file) => file.type === "chunk") as Chunk[];
      const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));

      /** A chunk and everything it imports, and so on down. */
      const withImports = (fileNames: Iterable<string>, seen = new Set<string>()) => {
        for (const fileName of fileNames) {
          if (seen.has(fileName)) continue;
          seen.add(fileName);
          withImports(byName.get(fileName)?.imports ?? [], seen);
        }
        return seen;
      };

      /** The chunk a source file ended up in. */
      const chunkOf = (module: string): string => {
        const ends = (id: string | null) => id !== null && id.endsWith(`/${module}`);
        const chunk =
          chunks.find((c) => ends(c.facadeModuleId)) ?? chunks.find((c) => c.moduleIds.some(ends));
        if (!chunk) return this.error(`src/lib/seo.ts names ${module}, which is not in the build.`);
        return chunk.fileName;
      };

      const fontOf = (name: string): string => {
        const file = Object.keys(bundle).find(
          (fileName) => fileName.includes(name) && fileName.endsWith(".woff2"),
        );
        return file ?? this.error(`The build has no font file called ${name}.`);
      };
      const fonts = (language: Language) =>
        FONTS[language].map(
          (name) =>
            `    <link rel="preload" as="font" type="font/woff2" crossorigin href="${base}${fontOf(name)}" />\n`,
        );

      // index.html already loads its entry and asks for what the entry imports. (The sandbox has
      // a second page with an entry of its own: vite.pretend-telegram.ts.)
      const entry = chunks.filter((c) => c.isEntry && c.facadeModuleId?.endsWith("/index.html"));
      const loadedAnyway = withImports(entry.map((c) => c.fileName));

      const write = (page: SitePage, language: Language, screen: string) => {
        const hint = (fileName: string, priority = "") =>
          `    <link rel="modulepreload"${priority} crossorigin href="${base}${fileName}" />\n`;
        // Nothing is drawn before the words are there, so they are fetched with the first script.
        const words = language === DEFAULT_LANGUAGE ? [] : [hint(chunkOf(wordsOf(language)))];
        const hints = [...withImports([MOTION, ...page.modules].map(chunkOf))]
          .filter((fileName) => !loadedAnyway.has(fileName))
          .map((fileName) => hint(fileName, ' fetchpriority="low"'));
        const source = template
          .replace(HTML_TAG, htmlTag(page, language))
          .replace(PLACEHOLDER, () => renderHead(headTags(page, siteUrl, language)).trimStart())
          .replace(/^ *<(?:script type="module"|\/head>)/m, (at) => fonts(language).join("") + at)
          .replace(/^ *<\/head>/m, (end) => [...words, ...hints].join("") + end)
          .replace(ROOT_TAG, () => ROOT_TAG.replace("></", ` data-still>${screen}</`));
        const fileName = fileOf(page, language);
        if (fileName === "index.html") shell.source = source;
        else this.emitFile({ type: "asset", fileName, source });
      };
      await withPrerender(root, mode, async (draw) => {
        for (const page of [...PAGES, NOT_FOUND_PAGE]) {
          for (const language of languagesOf(page)) {
            write(page, language, await firstScreen(draw, page, language));
          }
        }
      });

      this.emitFile({ type: "asset", fileName: "robots.txt", source: robotsTxt(siteUrl) });
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: sitemapXml(siteUrl) });
    },
  };
}
