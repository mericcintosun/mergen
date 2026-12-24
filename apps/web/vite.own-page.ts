/**
 * A page beside the site: HTML that names a script and says nothing itself, because the script
 * draws the page. The pages of the site come from index.html (vite.seo.ts). A window that answers
 * like a login needs none of what they all load.
 *
 * A build has one of the two that there are: the sandbox its pretend Telegram
 * (vite.pretend-telegram.ts), and the public site its practice login (vite.practice-login.ts).
 */
import type { Plugin } from "vite";

export interface OwnPage {
  /** Its address, such as "/practice-login". Its files have the same name. */
  path: string;
  /** Its script, seen from this folder. */
  script: string;
  /** What the tab says until the script knows better. */
  title: string;
  /** More for its head, such as a policy. `built`: this is for a build, and not for `vite dev`. */
  head?: (built: boolean) => string[];
}

export function ownPage({ path, script, title, head = () => [] }: OwnPage): Plugin {
  const name = path.slice(1);
  /** The page. The host has its headers (vercel.json), and this says what is its own. */
  const page = (built: boolean, source: string, styles: Iterable<string> = []) => {
    const lines = [
      `<meta charset="UTF-8" />`,
      `<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />`,
      // Somebody who looks for Telegram, or for Mergen, has to find something else.
      `<meta name="robots" content="noindex" />`,
      ...head(built),
      `<title>${title}</title>`,
      ...Array.from(styles, (file) => `<link rel="stylesheet" href="/${file}" />`),
      // There is nothing to see before it has run. Where a browser knows "blocking", it waits
      // with the first picture, so nobody sees the light look flash up before the dark one.
      `<script type="module" blocking="render" src="/${source}"></script>`,
    ];
    return `<!doctype html>
<html lang="en">
  <head>
    ${lines.join("\n    ")}
  </head>
  <body></body>
</html>
`;
  };

  let isBuild = false;
  let chunk = "";
  return {
    name: `mergen:${name}`,
    // The pages of the site are drawn by a build of their own (vite.prerender.ts).
    apply: (_config, env) => !env.isSsrBuild,
    configResolved(config) {
      isBuild = config.command === "build";
    },
    configureServer(server) {
      server.middlewares.use(path, (_req, res) => {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(page(false, script));
      });
    },
    buildStart() {
      if (isBuild) chunk = this.emitFile({ type: "chunk", id: script, name });
    },
    generateBundle(_options, bundle) {
      const fileName = this.getFileName(chunk);
      const built = bundle[fileName];
      const styles = built?.type === "chunk" ? built.viteMetadata?.importedCss : undefined;
      const source = page(true, fileName, styles);
      this.emitFile({ type: "asset", fileName: `${name}.html`, source });
    },
  };
}
