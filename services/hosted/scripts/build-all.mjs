// Builds everything the hosted deployment serves, in order: the packages the rest is built on
// (`pnpm build:packages`), the site, and the one file that runs the three services as a function
// (dist/vercel.mjs, which api/svc.js at the repo root imports).
//
// The site's public settings come from contracts/deployments/<name>.json, the files that
// scripts/chain-deploy.mjs writes. MERGEN_DEPLOYMENT names the file, for this build and for
// the services when they run, so the site and the services always work with the same
// contracts: "demo" for the public site, "sandbox" (the default) for everything else. The
// site learns the name as VITE_MERGEN_DEPLOYMENT. A VITE_* variable that is already set wins.
//
// Records are stored per attester, and the services sign with the host's ATTESTER_SECRET.
// When the build can see that variable, the site is built for the same attester, so the two
// cannot drift apart; the attester in the deployment file is used otherwise. The key is only
// read here: it is never printed and never reaches the site's files.
//
// The site's own address (for canonical links, the sitemap and link previews) is not set
// here: the site build reads VITE_SITE_URL when the host sets it, and otherwise uses the
// default in apps/web/src/lib/seo.ts. This script passes the variable through untouched.
//
// Usage: node scripts/build-all.mjs [--services-only] [--skip-packages]
//   --services-only  build the function without the site. This is the host on the main network
//                    (vercel.mainnet.json), which serves the one page in mainnet-site/ instead.
//   --skip-packages  keep the packages as they are built (a local dev server may be reading
//                    them)

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const servicesOnly = process.argv.includes("--services-only");

// Read as the services read it (src/gateway.ts): a space or a line end around it is ignored.
const onMainnet = process.env.MERGEN_NETWORK?.trim() === "mainnet";

// The site is the test network's demo. The main network's host never serves it, so a build
// that was started there with the wrong settings file stops here.
if (onMainnet && !servicesOnly) {
  console.error(
    "This host is on the main network, and the site is the test network's demo.\n" +
      "Deploy a copy in which vercel.mainnet.json has taken the place of vercel.json.",
  );
  process.exit(1);
}

// The other way round: the build without the site is the main network's host. Where the
// setting is missing, its services would answer as the test network's, with the published key.
if (servicesOnly && !onMainnet) {
  console.error(
    'This build is for the host on the main network, and MERGEN_NETWORK is not "mainnet" here.\n' +
      "Set it for this environment before building: without it the services answer as the\n" +
      "test network's.",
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

/** The deployment that the site is built for. There is no site without one. */
function deployment(name) {
  const file = `contracts/deployments/${name}.json`;
  try {
    return JSON.parse(readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8"));
  } catch {
    console.error(
      `${file} is missing or is not JSON, so there are no contracts to build the site for.\n` +
        "MERGEN_DEPLOYMENT is the name of that file: demo, or sandbox when it is not set.\n" +
        "`pnpm chain:deploy` writes the files.",
    );
    process.exit(1);
  }
}

/** The site's public settings, from the deployment that MERGEN_DEPLOYMENT names. */
function siteSettings() {
  const name = process.env.MERGEN_DEPLOYMENT?.trim() || "sandbox";
  const { attester, rpcUrl } = deployment(name);
  return {
    VITE_MERGEN_DEPLOYMENT: process.env.VITE_MERGEN_DEPLOYMENT || name,
    VITE_DIRECTORY_ATTESTER: process.env.VITE_DIRECTORY_ATTESTER || hostAttester() || attester,
    VITE_RPC_URL: process.env.VITE_RPC_URL || rpcUrl,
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

if (!process.argv.includes("--skip-packages")) pnpm("run", "build:packages");
if (!servicesOnly) pnpm("--filter", "@mergenpay/web", "build");
pnpm("--filter", "@mergenpay/hosted", "build");
