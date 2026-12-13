/**
 * The build step behind src/lib/seo.ts.
 *
 * The app is one script that draws every page, so on its own it would send the same HTML
 * for every address. Link previews and many crawlers never run that script: they read the
 * HTML and stop. So this plugin writes one HTML file per page (dist/index.html,
 * how-it-works.html, privacy.html, app.html, app/pay.html, app/activity.html and 404.html).
 * The files differ only in <head>:
 *
 *   - the page's own title, description, canonical link, robots rule and preview tags;
 *   - hints for the scripts that page needs. Without them the browser learns about a
 *     page's scripts only after the first script has run, one round trip later. The hints
 *     are marked low priority and come last in <head>, so the stylesheet and the first
 *     script are still fetched first. (Measured: a hint for the text font or for the
 *     motion code made the page's main text appear later, so there is none.)
 *
 * It also writes robots.txt and sitemap.xml from the same table of pages.
 *
 * The host serves each file at its address without the extension, and 404.html with
 * status 404 for any other address (see vercel.json). `vite preview` does the first of
 * the two as well. The dev server fills the same tags in for the address it is asked for.
 */
import type { Plugin } from "vite";
import {
  NOT_FOUND_PAGE,
  PAGES,
  headTags,
  pageFor,
  renderHead,
  robotsTxt,
  sitemapXml,
} from "./src/lib/seo.ts";

/** Where index.html wants the tags. */
const PLACEHOLDER = "<!-- seo:head -->";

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

  return {
    name: "mergen:seo-pages",
    enforce: "post",

    configResolved(config) {
      building = config.command === "build";
      base = config.base;
    },

    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        if (!html.includes(PLACEHOLDER)) {
          throw new Error(`index.html has lost its "${PLACEHOLDER}" line: the page has no title.`);
        }
        // A build fills the line in once per page, in generateBundle below.
        if (building) return html;
        const page = pageFor(ctx.originalUrl ?? "/");
        return html.replace(PLACEHOLDER, renderHead(headTags(page, siteUrl)).trimStart());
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

    generateBundle(_options, bundle) {
      const shell = bundle["index.html"];
      if (!shell || shell.type !== "asset") return this.error("The build produced no index.html.");
      const template = String(shell.source);
      if (!template.includes(PLACEHOLDER)) {
        return this.error(`The built index.html has no "${PLACEHOLDER}" line.`);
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

      // index.html already loads the entry and asks for what the entry imports.
      const loadedAnyway = withImports(chunks.filter((c) => c.isEntry).map((c) => c.fileName));

      for (const page of [...PAGES, NOT_FOUND_PAGE]) {
        const hints = [...withImports(page.modules.map(chunkOf))]
          .filter((fileName) => !loadedAnyway.has(fileName))
          .map(
            (fileName) =>
              `    <link rel="modulepreload" fetchpriority="low" crossorigin href="${base}${fileName}" />\n`,
          );
        const source = template
          .replace(PLACEHOLDER, renderHead(headTags(page, siteUrl)).trimStart())
          .replace(/^ *<\/head>/m, (end) => hints.join("") + end);
        if (page.file === "index.html") shell.source = source;
        else this.emitFile({ type: "asset", fileName: page.file, source });
      }

      this.emitFile({ type: "asset", fileName: "robots.txt", source: robotsTxt(siteUrl) });
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: sitemapXml(siteUrl) });
    },
  };
}
