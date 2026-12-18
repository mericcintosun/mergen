#!/usr/bin/env node
// Keeps docs/INTEGRATE.md true. The programs on that page are copies of files that CI runs or
// checks, and a comment above each one names its file:
//
//   <!-- from: examples/quickstart/pay.mjs -->
//
// This script fails when the page and the file say different things, when the page names a
// contract that the demo does not use, or when a link inside the repository leads nowhere. The
// first program is also in llms.txt, for coding tools, and has to be the same there.

import { access, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const PAGE = "docs/INTEGRATE.md";
const read = (path) => readFile(join(root, path), "utf8");
const page = await read(PAGE);
const problems = [];

/** Without indentation, so that a few lines from the middle of a file can stand on their own. */
const plain = (text) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");

const copies = [...page.matchAll(/<!-- from: (\S+) -->\n+```\w+\n([\s\S]*?)\n```/g)];
for (const [, path, code] of copies) {
  if (!plain(await read(path)).includes(plain(code))) {
    problems.push(`The program from ${path} is not what that file says now.`);
  }
}
const named = page.match(/<!-- from:/g)?.length ?? 0;
if (named !== copies.length) problems.push("A <!-- from: … --> has no program under it.");

const demo = await read("contracts/deployments/demo.json");
for (const address of new Set(page.match(/\b[CG][A-Z2-7]{55}\b/g))) {
  if (!demo.includes(address))
    problems.push(`${address} is not in contracts/deployments/demo.json.`);
}
// The Python example has no package of ours to take the addresses from: it holds them by hand.
const PYTHON = "examples/python/pay.py";
for (const address of new Set((await read(PYTHON)).match(/\b[CG][A-Z2-7]{55}\b/g))) {
  if (!demo.includes(address))
    problems.push(`${address} in ${PYTHON} is not in contracts/deployments/demo.json.`);
}

for (const [, target] of page.matchAll(/\]\((?!https?:|#)([^)#\s]+)[^)]*\)/g)) {
  const path = join(root, dirname(PAGE), target);
  await access(path).catch(() => problems.push(`The link to ${target} leads nowhere.`));
}

// The file that coding tools read from the site. Without it there is nothing to compare, and
// that is a problem too: this check once looked in the wrong folder and passed for that reason.
const FOR_TOOLS = "apps/web/public/llms.txt";
const forTools = await read(FOR_TOOLS).catch(() => null);
if (forTools === null) {
  problems.push(`${FOR_TOOLS} is missing.`);
} else if (!forTools.includes(await read("examples/quickstart/pay.mjs"))) {
  problems.push(`The program in ${FOR_TOOLS} is not examples/quickstart/pay.mjs.`);
}

for (const problem of problems) console.error(problem);
console.log(
  problems.length ? `\n${PAGE} needs a look.` : `${PAGE}: ${copies.length} programs match.`,
);
process.exitCode = problems.length ? 1 : 0;
