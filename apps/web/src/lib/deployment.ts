/**
 * Which contracts this build talks to. Two sets are on Stellar's test network, with the same
 * code (contracts/deployments):
 *
 * - `sandbox`, for `pnpm dev`, the tests and contributors. Its lookup key is the published
 *   test key, which hides nothing.
 * - `demo`, for the public site (VITE_MERGEN_DEPLOYMENT=demo). Its lookup key is a secret of ours.
 */
import type { PayAsset } from "@mergenpay/sdk";
import demo from "../../../../contracts/deployments/demo.json";
import sandbox from "../../../../contracts/deployments/sandbox.json";

export interface Deployment {
  rpcUrl: string;
  directory: string;
  pay: string;
  mandate: string;
  assets: PayAsset[];
  attester: string;
  /** The contract that vouches for real numbers, and the Telegram bot people log in to. */
  telegram: { contractId: string; app: string } | null;
  /**
   * The one that vouches for the practice numbers, and only for them: it goes by a key that
   * everybody knows. The sandbox needs none, because its `telegram` is of that kind already.
   */
  practice?: { contractId: string; app: string };
  lookupKeyVersion: number;
  /** BLS12-381 G2, compressed, as hex. */
  lookupPublicKey: string;
}

export const deployment: Deployment =
  import.meta.env.VITE_MERGEN_DEPLOYMENT === "demo" ? demo : sandbox;

/**
 * Where people log in with Telegram. The sandbox has a pretend one, which is a page of this site
 * (vite.pretend-telegram.ts) and not part of the public one.
 */
export const telegramLogin =
  import.meta.env.VITE_MERGEN_DEPLOYMENT === "demo"
    ? "https://oauth.telegram.org/auth"
    : "/pretend-telegram";

/**
 * The practice login of the public site: a page of ours that says what it is, for the practice
 * numbers alone (vite.practice-login.ts). Offered only where a practice contract is named above.
 */
export const practiceLogin = "/practice-login";
