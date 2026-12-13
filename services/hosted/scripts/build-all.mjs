// Builds everything the hosted deployment serves, in order: the two packages the rest is
// built on, the site, and the one file that runs the three services as a function
// (dist/vercel.mjs, which api/svc.js at the repo root imports).
//
// The site's public settings come from contracts/testnet.json, the file that
// scripts/chain-deploy.mjs writes, so the site and the services always point at the same
// directory contract. A VITE_* variable that is already set wins.
//
// Records are stored per attester, and the services sign with the host's ATTESTER_SECRET.
// When the build can see that variable, the site is built for the same attester, so the two
// cannot drift apart; the attester in contracts/testnet.json is used otherwise. The key is
// only read here: it is never printed and never reaches the site's files.
//
// The site's own address (for canonical links, the sitemap and link previews) is not set
// here: the site build reads VITE_SITE_URL when the host sets it, and otherwise uses the
// default in apps/web/src/lib/seo.ts. This script passes the variable through untouched.
//
// Usage: node scripts/build-all.mjs [--skip-packages]
//   --skip-packages  keep the built @mergen/core and @mergen/sdk (a local dev server may be
//                    reading them)

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const testnet = JSON.parse(
  readFileSync(new URL("../../../contracts/testnet.json", import.meta.url), "utf8"),
);

/** The public address of the attester the services sign with, when the build can see its key. */
function hostAttester() {
  const secret = process.env.ATTESTER_SECRET;
  if (!secret) return null;
  const { Keypair } = createRequire(import.meta.url)("@stellar/stellar-sdk");
  try {
    return Keypair.fromSecret(secret.trim()).publicKey();
  } catch {
    console.error("ATTESTER_SECRET is set, but it is not a Stellar secret key.");
    process.exit(1);
  }
}

// The builds below get the public settings only: the key itself stays out of their environment.
const publicEnv = { ...process.env };
delete publicEnv.ATTESTER_SECRET;
const env = {
  ...publicEnv,
  VITE_DIRECTORY_CONTRACT_ID: process.env.VITE_DIRECTORY_CONTRACT_ID || testnet.directory,
  VITE_DIRECTORY_ATTESTER:
    process.env.VITE_DIRECTORY_ATTESTER || hostAttester() || testnet.attester,
  VITE_RPC_URL: process.env.VITE_RPC_URL || testnet.rpcUrl,
};

function pnpm(...args) {
  const done = spawnSync("pnpm", args, { cwd: root, env, stdio: "inherit" });
  if (done.status !== 0) process.exit(done.status ?? 1);
}

if (!process.argv.includes("--skip-packages")) {
  pnpm("--filter", "@mergen/core", "--filter", "@mergen/sdk", "build");
}
pnpm("--filter", "@mergen/web", "build");
pnpm("--filter", "@mergen/hosted", "build");
