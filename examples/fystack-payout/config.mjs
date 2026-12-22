// The settings of this example. Two files next to the programs, both ignored by git:
//   .env         written by you: the API key and secret from Fystack's sandbox dashboard
//   .env.wallet  written by setup.mjs: the wallet it made, its Stellar address, the XLM asset
// A value in .env wins, so FYSTACK_WALLET_ID there picks a wallet of your own. What setup.mjs
// wrote for another wallet does not count then, and setup.mjs has to run again.

import { readFile, writeFile } from "node:fs/promises";
import { parseEnv } from "node:util";

export const REQUIRED = ["FYSTACK_API_KEY", "FYSTACK_API_SECRET"];
export const WALLET_FILE = ".env.wallet";

/** The settings in one file. An empty line such as `FYSTACK_WALLET_ID=` sets nothing. */
async function readEnvFile(url) {
  const text = await readFile(url, "utf8").catch(() => "");
  const values = Object.entries(parseEnv(text)).map(([name, value]) => [name, value.trim()]);
  return Object.fromEntries(values.filter(([, value]) => value !== ""));
}

/**
 * Whether a key can be sent as it is. One that was pasted with a line break or the dashboard's
 * "…" in it cannot, and the error of that would show the key.
 */
const isWhole = (key) => /^[\x21-\x7e]+$/.test(key ?? "");

/** The settings found in `folder` (a file URL ending in /), and the required ones missing. */
export async function readConfig(folder) {
  const found = await readEnvFile(new URL(WALLET_FILE, folder));
  const own = await readEnvFile(new URL(".env", folder));
  const wallet = own.FYSTACK_WALLET_ID;
  const values = !wallet || wallet === found.FYSTACK_WALLET_ID ? { ...found, ...own } : own;
  const missing = REQUIRED.filter((name) => !isWhole(values[name]));
  return { values, missing };
}

/** What a program says, before it stops with exit code 2, when the key is not there. */
export function notConfigured(missing) {
  return [
    `Not configured: ${missing.join(" and ")} missing from .env next to this program,`,
    "or not pasted in one piece.",
    "Make an API key in Fystack's sandbox (https://enterprise-sandbox.fystack.io/),",
    "copy .env.example to .env and put the key and its secret there. Nothing was sent.",
  ].join("\n");
}

/** Writes what setup found. None of it is secret, but it is yours, so git leaves it out. */
export async function saveWallet(folder, wallet) {
  const lines = [
    "# Written by setup.mjs. Not secret. Delete this file to make a new wallet.",
    ...Object.entries(wallet).map(([name, value]) => `${name}=${value}`),
  ];
  await writeFile(new URL(WALLET_FILE, folder), `${lines.join("\n")}\n`);
}
