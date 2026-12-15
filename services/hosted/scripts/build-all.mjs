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
// Usage: node scripts/build-all.mjs [--services-only] [--skip-packages]
//   --services-only  build the function without the site. This is the host on the main network
//                    (vercel.mainnet.json), which serves the one page in mainnet-site/ instead.
//   --skip-packages  keep the built @mergen/core and @mergen/sdk (a local dev server may be
//                    reading them)

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const servicesOnly = process.argv.includes("--services-only");

// The site is the test network's demo. The main network's host never serves it, so a build
// that was started there with the wrong settings file stops here.
if (process.env.MERGEN_NETWORK === "mainnet" && !servicesOnly) {
  console.error(
    "This host is on the main network, and the site is the test network's demo.\n" +
      "Deploy a copy in which vercel.mainnet.json has taken the place of vercel.json.",
  );
  process.exit(1);
}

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

/** The site's public settings, from the test network's deployment. */
function siteSettings() {
  const testnet = JSON.parse(
    readFileSync(new URL("../../../contracts/testnet.json", import.meta.url), "utf8"),
  );
  return {
    VITE_DIRECTORY_CONTRACT_ID: process.env.VITE_DIRECTORY_CONTRACT_ID || testnet.directory,
    VITE_DIRECTORY_ATTESTER:
      process.env.VITE_DIRECTORY_ATTESTER || hostAttester() || testnet.attester,
    VITE_RPC_URL: process.env.VITE_RPC_URL || testnet.rpcUrl,
  };
}

// The builds below get the public settings only: the secrets stay out of their environment.
const env = { ...process.env, ...(servicesOnly ? {} : siteSettings()) };
delete env.ATTESTER_SECRET;
delete env.LOOKUP_SECRET;

function pnpm(...args) {
  const done = spawnSync("pnpm", args, { cwd: root, env, stdio: "inherit" });
  if (done.status !== 0) process.exit(done.status ?? 1);
}

if (!process.argv.includes("--skip-packages")) {
  pnpm("--filter", "@mergen/core", "--filter", "@mergen/sdk", "build");
}
if (!servicesOnly) pnpm("--filter", "@mergen/web", "build");
pnpm("--filter", "@mergen/hosted", "build");
