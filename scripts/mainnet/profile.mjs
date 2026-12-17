// The two networks scripts/mainnet can work on: Stellar's main network, where money is real,
// and a rehearsal that runs exactly the same steps on the test network.

import { homedir } from "node:os";
import { join } from "node:path";
import { deploymentFile } from "../lib/contracts.mjs";
import { EXPLORER, FRIENDBOT_URL, PRICES, TESTNET, USDC } from "../lib/settings.mjs";
import { stellar } from "../lib/stellar.mjs";

/** Keys never live in the repository: this folder is on the maintainer's own machine. */
const PRIVATE = join(homedir(), ".mergen");

/**
 * The made-up number that stays linked, and the one the proof uses. Both are in the range
 * reserved for fiction (+44 7700 900 000-999), so nobody's real number is ever involved.
 */
export const NUMBER = "+447700900900";
export const PROOF_NUMBER = "+447700900901";

const MAINNET = {
  name: "mainnet",
  network: "mainnet",
  title: "Stellar's MAIN network. Money here is real.",
  passphrase: stellar.Networks.PUBLIC,
  // SDF runs no public RPC for the main network; these two are run by other companies.
  rpcUrls: ["https://mainnet.sorobanrpc.com", "https://rpc.lightsail.network"],
  horizonUrl: "https://horizon.stellar.org",
  explorer: "https://stellar.expert/explorer/public",
  usdc: { code: "USDC", issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" },
  /** Where prices come from: Reflector's feed for crypto assets, the same kind as on testnet. */
  prices: "CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN",
  friendbotUrl: null,
  /** Public facts only: addresses, transactions, dates. Committed once the launch is done. */
  stateFile: deploymentFile("mainnet"),
  privateDir: join(PRIVATE, "mainnet"),
  /** Where wallets look the number up, a Vercel project of its own. */
  host: "mergenpay.vercel.app",
  /** How long the main number stays linked. The contract allows at most 180 days. */
  linkDays: 90,
};

const REHEARSAL = {
  ...TESTNET,
  name: "rehearsal",
  network: "testnet",
  title: "Stellar's TEST network (a rehearsal, with test money)",
  explorer: EXPLORER,
  usdc: USDC,
  prices: PRICES,
  friendbotUrl: FRIENDBOT_URL,
  stateFile: join(PRIVATE, "rehearsal", "state.json"),
  privateDir: join(PRIVATE, "rehearsal"),
  /**
   * Normally the rehearsal runs the host's code in its own process. With REHEARSE_HOST set to
   * a Vercel address (name.vercel.app) it sets up and deploys that project for real.
   */
  host: process.env.REHEARSE_HOST || null,
  linkDays: 90,
};

export const profileFor = (rehearse) => (rehearse ? REHEARSAL : MAINNET);
