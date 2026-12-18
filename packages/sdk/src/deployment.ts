import { SAMPLE_NUMBER, hexToBytes, type LookupPublicKey } from "@mergenpay/core";
import { Networks } from "@stellar/stellar-sdk";
// The addresses come from the file the deploy script writes, so the two cannot drift apart.
// The build copies them in: an installed package needs no checkout of this repository.
import demo from "../../../contracts/deployments/demo.json";
import type { PayAsset } from "./checked-payment";
import type { DirectoryTarget } from "./directory";

/** Everything an app has to know about one deployment of Mergen. */
export type Deployment = Readonly<{
  network: "testnet" | "mainnet";
  networkPassphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  explorerUrl: string;
  /** The number service: it vouches for numbers and answers lookups. */
  attesterUrl: string;
  /** The blind lookup service: it helps to find a number without learning which one. */
  pepperUrl: string;
  /** What a wallet types after the star, as in "+447700900100*domain". */
  domain: string;
  /** The attester whose records count (G...). */
  attester: string;
  /** The contracts (C...). */
  directory: string;
  pay: string;
  mandate: string | null;
  /** An example contract that uses the directory: one gift for each number. */
  onePerNumber: string | null;
  /** The contract that says what an asset is worth in dollars, or null without one. */
  prices: string | null;
  assets: readonly PayAsset[];
  /** Every blind answer is checked against this key. */
  lookupKey: LookupPublicKey;
  /** A made-up number that is always linked, to try things with. */
  sampleNumber: string;
}>;

/** Where the public demo answers. */
const DEMO_HOST = "mergen-pi.vercel.app";

/**
 * The public demo on Stellar's TEST network, with made-up numbers and test money. Every
 * function uses it when it is not told where to go, so there is nothing to set up.
 */
export const TESTNET_DEPLOYMENT: Deployment = {
  network: "testnet",
  networkPassphrase: Networks.TESTNET,
  rpcUrl: demo.rpcUrl,
  horizonUrl: "https://horizon-testnet.stellar.org",
  explorerUrl: "https://stellar.expert/explorer/testnet",
  attesterUrl: `https://${DEMO_HOST}/svc/attester`,
  pepperUrl: `https://${DEMO_HOST}/svc/pepper`,
  domain: DEMO_HOST,
  attester: demo.attester,
  directory: demo.directory,
  pay: demo.pay,
  mandate: demo.mandate,
  onePerNumber: demo.onePerNumber,
  prices: demo.oracle.prices,
  assets: demo.assets,
  lookupKey: {
    keyVersion: demo.lookupKeyVersion,
    publicKey: hexToBytes(demo.lookupPublicKey),
  },
  sampleNumber: SAMPLE_NUMBER,
};

/** The pay contract, and the assets an owner should be able to receive through it. */
export type PayTarget = { payContractId: string; assets: readonly PayAsset[] };

/**
 * Where a call goes. Three ways to say it:
 *
 * - nothing at all: the public demo (TESTNET_DEPLOYMENT);
 * - `deployment`: another deployment, as one object;
 * - the single places, for an app that keeps them apart. Then nothing is filled in behind the
 *   caller's back: a service of one's own is never mixed with a contract of the demo's.
 */
export type Places = {
  deployment?: Deployment;
  /** Base URL of the number service. */
  attesterUrl?: string;
  /**
   * Base URL of the blind lookup service. When set (non-empty), a lookup takes the blind path
   * and the number never leaves this device. When unset or "", it is sent to attesterUrl. The
   * blind path never falls back to the other one.
   */
  pepperUrl?: string;
  /** The directory contract. Without it, records are the number service's own business. */
  directory?: DirectoryTarget;
  /** The pay contract and its assets. */
  pay?: PayTarget;
  /** The key blind answers are checked against. The published test key when left out. */
  lookupKey?: LookupPublicKey;
};

/** The places of a call, settled. */
export type SettledPlaces = Omit<Places, "deployment" | "attesterUrl"> & { attesterUrl: string };

export function directoryOf(deployment: Deployment): DirectoryTarget {
  const { rpcUrl, networkPassphrase, directory, attester } = deployment;
  return { rpcUrl, networkPassphrase, contractId: directory, attester };
}

/**
 * The mandate contract of a call: standing orders and permissions for an assistant. The
 * demo's, unless the caller works with another directory: then it has to be named, because a
 * mandate contract pays by the one directory it was made for.
 */
export function mandateOf(
  given: Pick<Places, "deployment"> & { mandateContractId?: string },
  directory: DirectoryTarget | undefined,
): string {
  const { mandateContractId, deployment = TESTNET_DEPLOYMENT } = given;
  if (mandateContractId) return mandateContractId;
  if (deployment.mandate && directory?.contractId === deployment.directory) {
    return deployment.mandate;
  }
  throw new TypeError("mandateContractId is missing for this directory.");
}

/** Settles where a call goes (see Places). Throws TypeError when the number service is missing. */
export function settlePlaces(given: Places): SettledPlaces {
  const { deployment, attesterUrl, pepperUrl, directory, pay, lookupKey } = given;
  const byHand = attesterUrl ?? pepperUrl ?? directory ?? pay;
  if (deployment || byHand === undefined) {
    const base = deployment ?? TESTNET_DEPLOYMENT;
    return {
      attesterUrl: attesterUrl ?? base.attesterUrl,
      pepperUrl: pepperUrl ?? base.pepperUrl,
      directory: directory ?? directoryOf(base),
      pay: pay ?? { payContractId: base.pay, assets: base.assets },
      lookupKey: lookupKey ?? base.lookupKey,
    };
  }
  if (!attesterUrl) {
    throw new TypeError(
      "attesterUrl is missing. Give the number service's address, or no address at all to use the public demo.",
    );
  }
  return { attesterUrl, pepperUrl, directory, pay, lookupKey };
}
