// Step 5: the host that outside wallets ask for the number. It only answers lookups and never
// gets a signing key (services/hosted/src/gateway.ts, the main network's profile).

import { spawnSync } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { at } from "../../lib/contracts.mjs";
import { askAsWallet, askOnline } from "../host.mjs";
import { NUMBER } from "../profile.mjs";
import { pause, say, stop } from "../session.mjs";

/** What the host answers for in a rehearsal, where it runs in this process. */
export const REHEARSAL_HOST = "rehearsal.example";
/** A number of the test network's demo. The main network's host must not know it. */
const NOT_OURS = "+447700900100";

/** The settings the host needs. One of them is a secret: LOOKUP_SECRET. */
const settingsOf = ({ profile, state, vault }) => ({
  MERGEN_NETWORK: "mainnet",
  DIRECTORY_CONTRACT_ID: state.directory,
  ATTESTER_ADDRESS: vault.attester.publicKey(),
  LOOKUP_KEY_VERSION: String(vault.lookupKeyVersion),
  LOOKUP_SECRET: vault.lookupSecret,
  RPC_URL: profile.rpcUrls[0],
  RPC_URL_FALLBACK: profile.rpcUrls[1] ?? profile.rpcUrls[0],
});

/** Runs the host's own code here, with the same settings, and asks it as a wallet would. */
async function askHere(session, number) {
  Object.assign(process.env, settingsOf(session));
  const file = at("services/hosted/dist/vercel.mjs");
  const { default: gateway } = await import(pathToFileURL(file).href).catch(() =>
    stop("the host's code is not built. Run `pnpm --filter @mergenpay/hosted build` once."),
  );
  const headers = { "x-forwarded-host": REHEARSAL_HOST, "x-forwarded-proto": "https" };
  const fetchAt = (url) => gateway.fetch(new Request(url, { headers }));
  return askAsWallet(fetchAt, REHEARSAL_HOST, number);
}

/** What a wallet learns from this deployment's host about a number. */
export const askHost = (session, number) =>
  session.profile.host ? askOnline(session.profile.host, number) : askHere(session, number);

/** What is wrong with the host, asked the way a wallet asks it. Null when nothing is. */
async function problemWith(session) {
  const ours = await askHost(session, NUMBER);
  if (ours.problem) return ours.problem;
  if (ours.account !== session.vault.owner.publicKey()) {
    return `it answers ${ours.status} with ${ours.account ?? "no address"}`;
  }
  if (ours.memo !== null) return "it adds a memo";
  const other = await askHost(session, NOT_OURS);
  return other.status === 404 ? null : "it finds a number we did not link";
}

/** The last line of what a command said, for a message. A command that is not there says nothing. */
const lastLine = ({ error, stderr, stdout }) =>
  error?.code === "ENOENT"
    ? "the command is not on this machine. Install it (`npm install --global vercel`), log in with `vercel login`, and run this again"
    : (stderr || stdout || "").trim().split("\n").at(-1);

/**
 * Gives the Vercel project its settings and deploys the committed code to it, from a copy: the
 * build there reads vercel.json, and in the copy that is the main network's.
 */
async function deployToVercel(session, project) {
  const dir = await mkdtemp(join(tmpdir(), "mergen-host-"));
  const vercel = (args, input) =>
    // Started inside the copy: the CLI takes headers and redirects from the vercel.json of the
    // folder it runs in, whatever --cwd says, and in the copy that file is the main network's.
    spawnSync("vercel", [...args, "--cwd", dir], {
      cwd: dir,
      encoding: "utf8",
      input,
      maxBuffer: 64 << 20,
    });
  try {
    const archive = spawnSync("git", ["archive", "HEAD"], { cwd: at("."), maxBuffer: 512 << 20 });
    if (archive.status !== 0) stop("git could not pack the committed code.");
    const unpacked = spawnSync("tar", ["-x", "-C", dir], { input: archive.stdout });
    if (unpacked.status !== 0) stop("the committed code could not be unpacked.");
    await copyFile(join(dir, "vercel.mainnet.json"), join(dir, "vercel.json"));
    const linked = vercel(["link", "--yes", "--project", project]);
    if (linked.status !== 0) stop(`vercel link: ${lastLine(linked)}`);
    for (const [name, value] of Object.entries(settingsOf(session))) {
      // The value goes in through standard input, never on the command line. Only the lookup
      // secret is secret: it cannot be read back from the host either.
      const secrecy = name === "LOOKUP_SECRET" ? "--sensitive" : "--no-sensitive";
      const added = vercel(["env", "add", name, "production", "--force", "--yes", secrecy], value);
      if (added.status !== 0) stop(`setting ${name} failed: ${lastLine(added)}`);
      say(`  ${name} is set.`);
    }
    say("  Deploying…");
    const deployed = vercel(["deploy", "--prod", "--yes"]);
    if (deployed.status !== 0) stop(`vercel deploy: ${lastLine(deployed)}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function setUpHost(session) {
  const { host } = session.profile;
  if (host) {
    const project = host.split(".")[0];
    await session.agree(
      `Step 5 of 7: ${host}`,
      [
        `Gives the Vercel project "${project}" its settings, one of them secret (the lookup secret),`,
        "and deploys the committed code to it. It never gets a signing key.",
      ],
      "nothing",
    );
    await deployToVercel(session, project);
  } else {
    say("\nStep 5 of 7: the host, in this process (rehearsal)");
  }
  let problem = await problemWith(session);
  // A new deployment takes a moment until it answers everywhere.
  for (let i = 0; i < 12 && problem && host; i++) {
    await pause(5_000);
    problem = await problemWith(session);
  }
  const domain = host ?? REHEARSAL_HOST;
  if (problem) stop(`https://${domain} is not right: ${problem}.`);
  await session.save({ host: { domain, checkedAt: new Date().toISOString() } });
  say(`  Done: ${domain} finds the linked number, adds no memo and knows no other number.`);
}
