/**
 * The last step of a build: is everything there that the site asks for?
 *
 * A file that one part names and another part has renamed or dropped breaks the site only when
 * somebody gets to that part, which a look at the front page does not show. So every address
 * under /assets or /video that is written in a script, a page or a stylesheet has to be a file
 * in the output folder. If one is not, the build fails and names both.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/** "assets/index-Ab1.css" in quotes, brackets or an attribute; with or without a slash before it. */
const NAMED =
  /(?:["'`(=]|\.\/)\/?((?:assets|video)\/[\w@./-]+\.[a-z][a-z0-9]{1,10})(?=["'`)?#\s])/g;

/** Every file under assets/ or video/ that `text` names. */
export const assetsNamedIn = (text: string): string[] => [
  ...new Set([...text.matchAll(NAMED)].map((match) => match[1]!)),
];

export function completeBuild(): Plugin {
  return {
    name: "mergen:complete-build",
    enforce: "post",
    apply: (_config, env) => env.command === "build" && !env.isSsrBuild,
    // The files are written by now, those of public/ too.
    writeBundle({ dir = "" }, bundle) {
      const missing: string[] = [];
      for (const file of Object.values(bundle)) {
        const text = file.type === "chunk" ? file.code : file.source;
        if (typeof text !== "string") continue;
        for (const name of assetsNamedIn(text)) {
          if (!existsSync(path.join(dir, name))) missing.push(`${name}, named in ${file.fileName}`);
        }
      }
      if (missing.length > 0) this.error(`Not in the build:\n  ${missing.join("\n  ")}`);
    },
  };
}
