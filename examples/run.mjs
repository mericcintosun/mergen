#!/usr/bin/env node
// Runs an example against the packages of this checkout, installed the way npm would install
// them: packed, unpacked into a fresh folder, and with nothing of this repository around.
//
//   node examples/run.mjs <example> [arguments for the example]
//   node examples/run.mjs --check        installs every example and builds what has a build
//   node examples/run.mjs --lint         checks the packed packages the way npm users get them

import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const PACKAGES = ["core", "sdk", "passkey", "cli", "mcp"];
const EXAMPLES = [
  "quickstart",
  "web-vanilla",
  "node-payout",
  "standing-order",
  "own-numbers",
  "contract-claim",
  "mcp",
];

const [name, ...args] = process.argv.slice(2);
// No example uses the passkey package, so only the check of the packages themselves needs it.
const packages = name === "--lint" ? PACKAGES : PACKAGES.filter((pkg) => pkg !== "passkey");
if (name !== "--check" && name !== "--lint" && !EXAMPLES.includes(name)) {
  console.error(`Say which example: ${EXAMPLES.join(", ")}. Or --check for all of them.`);
  process.exit(2);
}

function run(command, commandArgs, options) {
  const done = spawnSync(command, commandArgs, { stdio: "inherit", ...options });
  if (done.status !== 0) {
    throw new Error(`${command} ${commandArgs.join(" ")} ended with ${done.status}`);
  }
}

const work = await mkdtemp(join(tmpdir(), "mergen-examples-"));
try {
  const tarballs = join(work, "packages");
  await mkdir(tarballs);
  for (const pkg of packages) {
    const filter = ["--filter", `@mergenpay/${pkg}`];
    run("pnpm", [...filter, "build"], { cwd: root, stdio: "ignore" });
    run("pnpm", [...filter, "pack", "--pack-destination", tarballs], {
      cwd: root,
      stdio: "ignore",
    });
  }
  const files = await readdir(tarballs);
  const local = Object.fromEntries(
    packages.map((pkg) => {
      const file = files.find((f) => f.startsWith(`mergenpay-${pkg}-`));
      if (!file) throw new Error(`@mergenpay/${pkg} was not packed`);
      return [`@mergenpay/${pkg}`, `file:${join(tarballs, file)}`];
    }),
  );

  /** A copy of the example whose @mergenpay packages are the packed ones. */
  async function install(example) {
    const folder = join(work, example);
    await cp(join(root, "examples", example), folder, {
      recursive: true,
      filter: (path) => !/\/(node_modules|dist)(\/|$)/.test(path),
    });
    const path = join(folder, "package.json");
    const manifest = JSON.parse(await readFile(path, "utf8"));
    for (const key of Object.keys(manifest.dependencies)) {
      if (local[key]) manifest.dependencies[key] = local[key];
    }
    // The packages ask for each other by version: give them the packed ones as well.
    manifest.overrides = local;
    await writeFile(path, JSON.stringify(manifest, null, 2));
    run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: folder });
    return { folder, scripts: manifest.scripts };
  }

  if (name === "--lint") {
    for (const pkg of packages) {
      const tarball = local[`@mergenpay/${pkg}`].slice("file:".length);
      run("npx", ["--yes", "publint@0.3.25", tarball, "--strict"], { cwd: work });
      if (["core", "sdk", "passkey"].includes(pkg)) {
        const types = ["--yes", "@arethetypeswrong/cli@0.18.6", tarball, "--profile", "esm-only"];
        run("npx", types, { cwd: work });
      }
    }
  } else if (name === "--check") {
    for (const example of EXAMPLES) {
      console.log(`\n${example}`);
      const { folder, scripts } = await install(example);
      if (scripts.check) run("npm", ["run", "--silent", "check"], { cwd: folder });
    }
    console.log("\nEvery example installs from the packed packages.");
  } else {
    const { folder } = await install(name);
    run("npm", ["start", "--silent", "--", ...args], { cwd: folder });
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await rm(work, { recursive: true, force: true });
}
