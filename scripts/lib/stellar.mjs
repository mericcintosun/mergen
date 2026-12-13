// Loads @stellar/stellar-sdk for the scripts in this folder: the same copy, in the same module
// format, that packages/sdk uses.
//
// Why this exists: the package ships a CommonJS build and an ES module build, and Node treats
// them as two separate libraries. A key or a signature made by one is refused by the other
// ("expected string, Uint8Array, or XdrString"). packages/sdk imports the ES module build, so
// a script that hands it keys must use that build too. `require.resolve` alone would find the
// CommonJS one.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const NAME = "@stellar/stellar-sdk";
const root = fileURLToPath(new URL("../..", import.meta.url));

function readManifest(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  } catch {
    return null;
  }
}

function packageDir() {
  const require = createRequire(join(root, "packages/sdk/package.json"));
  let dir = dirname(require.resolve(NAME));
  for (;;) {
    if (readManifest(dir)?.name === NAME) return dir;
    const up = dirname(dir);
    if (up === dir) throw new Error(`cannot find the ${NAME} package; run pnpm install first`);
    dir = up;
  }
}

const dir = packageDir();
const entry = readManifest(dir).exports["."].import;

/** The Stellar SDK, as packages/sdk sees it. */
export const stellar = await import(pathToFileURL(join(dir, entry)).href);
