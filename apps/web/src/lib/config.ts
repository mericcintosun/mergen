/**
 * Runtime configuration from VITE_* variables, with defaults that work after `pnpm dev`.
 * The browser calls same-origin /svc/* paths (Vite proxies them to the local Workers, see
 * vite.config.ts) and, for the contracts, Stellar's public test network RPC.
 */
import { hexToBytes, type LookupPublicKey } from "@mergenpay/core";
import type { DirectoryTarget, PayTarget } from "@mergenpay/sdk";
import { deployment } from "./deployment";

const env = import.meta.env;

/** Use the variable when it is set (an empty string counts as set), else the default. */
function read(value: string | undefined, fallback: string): string {
  return value === undefined ? fallback : value;
}

/** Same as read(), but an empty string falls back to the default too. */
function readRequired(value: string | undefined, fallback: string): string {
  return value === undefined || value === "" ? fallback : value;
}

/**
 * Every blind answer is checked against this key. The sandbox uses the published test key. Plain
 * data: the curve arithmetic that checks with it comes with the effects, not with the first
 * screen (config.test.ts makes sure that the files hold real keys).
 */
const lookupKey: LookupPublicKey = {
  keyVersion: deployment.lookupKeyVersion,
  publicKey: hexToBytes(deployment.lookupPublicKey),
};

/** Who vouches for made-up numbers. A developer's machine has its own (scripts/chain-setup.mjs). */
const attester = readRequired(env.VITE_DIRECTORY_ATTESTER, deployment.attester);

/**
 * Where links between numbers and wallets are kept: the directory contract on Stellar's test
 * network. Only records of the attester named here count, and for real numbers only those of
 * the contract that checks what Telegram has signed. The practice numbers have a contract of
 * their own, whose word counts for nothing else (`vouchingFor` in @mergenpay/sdk).
 */
const directory: DirectoryTarget = {
  rpcUrl: readRequired(env.VITE_RPC_URL, deployment.rpcUrl),
  contractId: deployment.directory,
  attester,
  telegram: deployment.telegram && { ...deployment.telegram, insteadOf: attester },
  practice: deployment.practice ? { ...deployment.practice, insteadOf: attester } : null,
};

/** The contract that payments go through, and what it can move. */
const pay: PayTarget = { payContractId: deployment.pay, assets: deployment.assets };

/**
 * The domain after the "*" in a wallet address. A deployment serves the wallet address
 * service on its own domain, so there the page's host is the default. Local development
 * (localhost, or an IP address on the local network) uses the name the local service
 * answers for.
 */
function federationDomain(): string {
  const set = env.VITE_FEDERATION_DOMAIN;
  if (set !== undefined && set !== "") return set;
  const { hostname = "", host = "" } = typeof window === "undefined" ? {} : window.location;
  const local =
    hostname === "" ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.startsWith("[") ||
    /^[0-9.]+$/.test(hostname);
  return local ? "sandbox.localhost" : host;
}

export const config = {
  attesterUrl: readRequired(env.VITE_ATTESTER_URL, "/svc/attester"),
  /** An empty string switches the blind lookup off. */
  pepperUrl: read(env.VITE_PEPPER_URL, "/svc/pepper"),
  bridgeUrl: readRequired(env.VITE_BRIDGE_URL, "/svc/wallets"),
  federationDomain: federationDomain(),
  horizonUrl: readRequired(env.VITE_HORIZON_URL, "https://horizon-testnet.stellar.org"),
  friendbotUrl: readRequired(env.VITE_FRIENDBOT_URL, "https://friendbot.stellar.org"),
  explorerUrl: readRequired(env.VITE_EXPLORER_URL, "https://stellar.expert/explorer/testnet"),
  lookupKey,
  directory,
  pay,
  /** The contract that holds the permissions for payments that repeat. */
  mandateContractId: deployment.mandate,
} as const;

export type Config = typeof config;
