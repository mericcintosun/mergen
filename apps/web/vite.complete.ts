/**
 * The last step of a build: is everything there that the site asks for, and nothing that does not
 * belong there?
 *
 * A file that one part names and another part has renamed or dropped breaks the site only when
 * somebody gets to that part, which a look at the front page does not show. So every address
 * under /assets or /video that is written in a script, a page or a stylesheet has to be a file
 * in the output folder. If one is not, the build fails and names both.
 *
 * Two pages can be logged in at without a Telegram account, and each build has the one that is
 * meant for it. Both sign with a key that everybody knows.
 *
 * - The sandbox has the pretend Telegram (vite.pretend-telegram.ts). The public site must not
 *   hold it: a page that plays Telegram has no place there.
 * - The public site has the practice login (vite.practice-login.ts), which says in every language
 *   that it is not Telegram. Search engines leave it out, its policy lets no fetch and no form
 *   through, and the key is in its script and in no part of the app.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { practice as en } from "./src/i18n/en/practice.ts";
import { practice as es } from "./src/i18n/es/practice.ts";
import { practice as tr } from "./src/i18n/tr/practice.ts";
import { PRACTICE_PATH, PRACTICE_POLICY, PRACTICE_SCRIPT } from "./vite.practice-login.ts";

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

/** One file of a finished build, with the source files that went into it. */
export interface BuiltFile {
  fileName: string;
  text: string;
  /** Empty for a page or a stylesheet. */
  modules: readonly string[];
}

/** The key that everybody knows, and what signs with it. */
const KNOWN_KEY = "/telegram-proof/src/pretend-telegram.ts";
const PRACTICE_PAGE = `${PRACTICE_PATH.slice(1)}.html`;

/** What is wrong with the pages to log in at, one sentence each. */
export function loginPageProblems(files: readonly BuiltFile[], isPublic: boolean): string[] {
  const has = ({ modules }: BuiltFile, module: string) => modules.some((id) => id.endsWith(module));
  const page = files.find(({ fileName }) => fileName === PRACTICE_PAGE);
  const script = files.find((file) => has(file, `/${PRACTICE_SCRIPT}`));
  if (!isPublic) {
    return page || script
      ? ["The practice login is for the public site. The sandbox has a pretend Telegram."]
      : [];
  }

  const problems = files
    .filter(({ fileName, text }) => isPretend(fileName, text))
    .map(({ fileName }) => `The pretend Telegram is in ${fileName}. It is for the sandbox only.`);
  if (!page || !script) return [...problems, "The practice login that the app offers is missing."];

  const pageNeeds = [`<meta name="robots" content="noindex" />`, PRACTICE_POLICY, script.fileName];
  for (const needed of pageNeeds) {
    if (!page.text.includes(needed)) problems.push(`${PRACTICE_PAGE} has lost "${needed}".`);
  }
  for (const { notTelegram } of [en, es, tr]) {
    if (!script.text.includes(notTelegram)) {
      problems.push(`The practice login does not say "${notTelegram}".`);
    }
  }
  for (const file of files) {
    if (file === script || file === page) continue;
    if (has(file, KNOWN_KEY) || file.text.includes(path.basename(script.fileName))) {
      problems.push(`${file.fileName} can sign like the practice login. Only its page may.`);
    }
  }
  return problems;
}

/** `isPublic`: this is the site that everybody uses, and not a copy for trying things out. */
export function completeBuild({ isPublic }: { isPublic: boolean }): Plugin {
  return {
    name: "mergen:complete-build",
    enforce: "post",
    apply: (_config, env) => env.command === "build" && !env.isSsrBuild,
    // The files are written by now, those of public/ too.
    writeBundle({ dir = "" }, bundle) {
      const files = Object.values(bundle).flatMap((file): BuiltFile[] => {
        const { fileName } = file;
        if (file.type === "chunk") return [{ fileName, text: file.code, modules: file.moduleIds }];
        return typeof file.source === "string"
          ? [{ fileName, text: file.source, modules: [] }]
          : [];
      });
      const problems = loginPageProblems(files, isPublic);
      if (problems.length > 0) this.error(problems.join("\n"));

      const missing = files.flatMap(({ fileName, text }) =>
        assetsNamedIn(text)
          .filter((name) => !existsSync(path.join(dir, name)))
          .map((name) => `${name}, named in ${fileName}`),
      );
      if (missing.length > 0) this.error(`Not in the build:\n  ${missing.join("\n  ")}`);
    },
  };
}
