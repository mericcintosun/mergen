#!/usr/bin/env node
// Copies the country flags the phone field needs into apps/web/public/flags/.
//
// Source: the `country-flag-icons` package (MIT), a devDependency of @mergenpay/web. Its 3x2 SVG
// files are copied unchanged, one per country that libphonenumber-js knows a calling code for,
// so the app serves every flag from its own origin and fetches nothing from anyone else.
// The copied files are kept in the repository; run this again only after updating either
// package.
//
// Run:   node scripts/copy-flags.mjs
// Check: node scripts/copy-flags.mjs --check   (changes nothing; fails if a flag is missing
//        or differs from the package)
//
// A country without a flag file is reported and the script exits with an error. The app
// itself shows a quiet globe for such a country (see components/mergen/flag.tsx).

import { copyFile, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const checkOnly = process.argv.includes("--check");

// Both packages are dependencies of the web workspace, not of the root.
const require = createRequire(new URL("../apps/web/package.json", import.meta.url));
const { getCountries } = require("libphonenumber-js");
const sourceDir = join(dirname(require.resolve("country-flag-icons/package.json")), "3x2");
const targetDir = fileURLToPath(new URL("../apps/web/public/flags/", import.meta.url));

async function read(path) {
  try {
    return await readFile(path);
  } catch {
    return null;
  }
}

const countries = [...getCountries()].sort();
const missing = [];
const stale = [];
let copied = 0;

if (!checkOnly) await mkdir(targetDir, { recursive: true });

for (const code of countries) {
  const file = `${code}.svg`;
  const source = await read(join(sourceDir, file));
  if (!source) {
    missing.push(code);
    continue;
  }
  const current = await read(join(targetDir, file));
  if (current && current.equals(source)) continue;
  if (checkOnly) {
    stale.push(code);
  } else {
    await copyFile(join(sourceDir, file), join(targetDir, file));
    copied += 1;
  }
}

// Flags of countries that are no longer in the list are removed, so the folder holds
// exactly what the picker can show.
const wanted = new Set(countries.map((code) => `${code}.svg`));
const extra = (await readdir(targetDir).catch(() => [])).filter(
  (name) => name.endsWith(".svg") && !wanted.has(name),
);
if (!checkOnly) for (const name of extra) await rm(join(targetDir, name));

const problems = [];
if (missing.length > 0) problems.push(`No flag in country-flag-icons for: ${missing.join(", ")}`);
if (checkOnly && stale.length > 0)
  problems.push(`Not copied yet or out of date: ${stale.join(", ")}`);
if (checkOnly && extra.length > 0) problems.push(`Not needed any more: ${extra.join(", ")}`);

if (problems.length > 0) {
  for (const line of problems) console.error(line);
  process.exitCode = 1;
} else if (checkOnly) {
  console.log(`${countries.length} flags are in place.`);
} else {
  console.log(
    `${countries.length} countries: ${copied} flags copied, ${extra.length} removed, ` +
      `${countries.length - copied} already up to date.`,
  );
}
