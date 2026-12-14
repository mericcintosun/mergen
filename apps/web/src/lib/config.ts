/**
 * Runtime configuration from VITE_* variables, with the prototype's defaults.
 * The browser calls same-origin /svc/* paths (Vite proxies them to the local
 * Workers, see vite.config.ts) and, for the directory, Stellar's public RPC.
 */
import type { DirectoryTarget, PayTarget } from "@mergen/sdk";
import {
  assets,
  directory as deployedDirectory,
  pay as payContractId,
} from "../../../../contracts/testnet.json";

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
 * Where links between numbers and wallets are kept. With a contract and its attester set
 * (scripts/chain-deploy.mjs writes both to .env.local), that is the directory contract on
 * Stellar testnet. With neither, the local stand-in store of the number service.
 */
function directoryTarget(): DirectoryTarget | null {
  const contractId = read(env.VITE_DIRECTORY_CONTRACT_ID, "");
  const attester = read(env.VITE_DIRECTORY_ATTESTER, "");
  if (!contractId || !attester) return null;
  return {
    rpcUrl: readRequired(env.VITE_RPC_URL, "https://soroban-testnet.stellar.org"),
    contractId,
    attester,
  };
}

/**
 * The pay contract that belongs to the directory, with the assets it moves: payments go
 * through it, so Stellar checks the link again inside each one. Null without a directory, or
 * with a directory that contracts/testnet.json does not describe; then payments are plain.
 */
function payTarget(directory: DirectoryTarget | null): PayTarget | null {
  return directory?.contractId === deployedDirectory ? { payContractId, assets } : null;
}

const directory = directoryTarget();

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
  /** The directory contract on Stellar testnet, or null for the local stand-in store. */
  directory,
  /** The contract payments go through, or null for plain payments. */
  pay: payTarget(directory),
  /** Public source repository. Empty until the repository is published. */
  sourceUrl: read(env.VITE_SOURCE_URL, ""),
} as const;

export type Config = typeof config;
