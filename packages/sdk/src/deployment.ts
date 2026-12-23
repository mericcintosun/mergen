import {
  SAMPLE_NUMBER,
  hexToBytes,
  isDemoNumber,
  type IdentifierVersion,
  type LookupPublicKey,
} from "@mergenpay/core";
import { Networks } from "@stellar/stellar-sdk";
// The addresses come from the file the deploy script writes, so the two cannot drift apart.
// The build copies them in: an installed package needs no checkout of this repository.
import demo from "../../../contracts/deployments/demo.json";
import type { PayAsset } from "./checked-payment";
import type { DirectoryTarget } from "./directory";

/**
 * The contract that vouches for real phone numbers (contracts/telegram-attester). It checks
 * Telegram's own signature and a proof that the person's device made, so nobody has a key to
 * it, and no service can link a real number or change one.
 */
export type TelegramAttester = Readonly<{
  /** The contract (C...). It stands where an attester's account would. */
  contractId: string;
  /** The Telegram bot that people log in to: digits. */
  app: string;
  /**
   * The attester (G...) that it takes the real numbers from. Whoever names another `attester`
   * goes by that one alone, for every number.
   */
  insteadOf: string;
}>;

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
  /**
   * The attester whose records count (G...). Put your own here to go by your own word. The
   * demo's counts for made-up numbers only: see `telegram`. With `telegram.contractId` here,
   * nothing counts but the numbers that Telegram has signed for.
   */
  attester: string;
  /** The contract whose records count for every real number, or null without one. */
  telegram: TelegramAttester | null;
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

const telegram = demo.telegram as Pick<TelegramAttester, "contractId" | "app"> | null;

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
  telegram: telegram && { ...telegram, insteadOf: demo.attester },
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
   * and the number never leaves this device. When unset or "", it is sent to attesterUrl, whose
   * answer is then taken on trust. The blind path never falls back to the other one. A real
   * number that a contract vouches for is found on the blind path only.
   */
  pepperUrl?: string;
  /** The directory contract. Without it, records are the number service's own business. */
  directory?: DirectoryTarget;
  /** The pay contract and its assets. */
  pay?: PayTarget;
  /**
   * The key blind answers are checked against. The published test key when left out, which
   * hides nothing. So a real number is not linked without it (`claimProvenNumber`).
   */
  lookupKey?: LookupPublicKey;
};

/** The places of a call, settled. */
export type SettledPlaces = Omit<Places, "deployment" | "attesterUrl"> & { attesterUrl: string };

export function directoryOf(deployment: Deployment): DirectoryTarget {
  const { rpcUrl, networkPassphrase, directory, attester, telegram } = deployment;
  return { rpcUrl, networkPassphrase, contractId: directory, attester, telegram };
}

type Vouching = Pick<DirectoryTarget, "attester" | "telegram">;

/**
 * The contract that vouches for real numbers here, or null when `attester` vouches for every
 * number. It counts beside the attester that it was set up for, and where it is named as the
 * attester itself: an app can do that to take nothing but what Telegram has signed.
 */
export function telegramOf({ attester, telegram }: Vouching): TelegramAttester | null {
  return telegram && (attester === telegram.insteadOf || attester === telegram.contractId)
    ? telegram
    : null;
}

/**
 * Whose word counts for a number, and under which of its two identifiers it is stored. Where a
 * Telegram contract is named, it alone vouches for real numbers, and the attester it stands
 * beside keeps the made-up ones: nobody has a Telegram account with those.
 */
export function vouchingFor(
  e164: string,
  directory: Vouching,
): { attester: string; version: IdentifierVersion } {
  const { attester } = directory;
  const telegram = telegramOf(directory);
  return telegram && (attester === telegram.contractId || !isDemoNumber(e164))
    ? { attester: telegram.contractId, version: 2 }
    : { attester, version: 1 };
}

/**
 * The same directory for one record, whose attester the caller names (`RecordView.attester`).
 * Only two can be named: the attester of these places, and the contract for real numbers beside
 * it. Null for any other. So an attester that came out of a server's answer, and that these
 * places know nothing of, never gets into a transaction.
 */
export function withAttester(
  directory: DirectoryTarget,
  attester?: string,
): DirectoryTarget | null {
  if (!attester || attester === directory.attester) return directory;
  return attester === telegramOf(directory)?.contractId ? { ...directory, attester } : null;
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
