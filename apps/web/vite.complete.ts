/**
 * The last step of a build: is everything there that the site asks for, and nothing that does not
 * belong there?
 *
 * A file that one part names and another part has renamed or dropped breaks the site only when
 * somebody gets to that part, which a look at the front page does not show. So every address
 * under /assets or /video that is written in a script, a page or a stylesheet has to be a file
 * in the output folder. If one is not, the build fails and names both.
 *
 * The public site must not hold the pretend Telegram of the sandbox (vite.pretend-telegram.ts).
 * It could do no harm there, but a page that plays Telegram has no place on it.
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

/** Whether `text`, or the name of its file, has to do with the pretend Telegram. */
export const isPretend = (fileName: string, text: string): boolean =>
  /pretend[- ]telegram/i.test(fileName) || /pretend[- ]telegram/i.test(text);

/** `isPublic`: this is the site that everybody uses, and not a copy for trying things out. */
export function completeBuild({ isPublic }: { isPublic: boolean }): Plugin {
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
        if (isPublic && isPretend(file.fileName, text)) {
          this.error(`The pretend Telegram is in ${file.fileName}. It is for the sandbox only.`);
        }
        for (const name of assetsNamedIn(text)) {
          if (!existsSync(path.join(dir, name))) missing.push(`${name}, named in ${file.fileName}`);
        }
      }
      if (missing.length > 0) this.error(`Not in the build:\n  ${missing.join("\n  ")}`);
    },
  };
}
