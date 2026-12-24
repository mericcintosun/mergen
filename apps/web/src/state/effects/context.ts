/**
 * What every flow behind the reducer works with: the SDK, the app's settings, the state and
 * the clock. createEffects (../effects.ts) makes one of these and hands it to each module in
 * this folder.
 */
import { Horizon } from "@stellar/stellar-sdk";
import {
  acceptWalletSignature,
  approveForContract,
  askToRunOrder,
  checkPayerFunds,
  claimDemoNumber,
  claimProvenNumber,
  createGuestKeys,
  createOrder,
  explorerUrl,
  fetchRates,
  fundAccount,
  keySigner,
  moveNumber,
  numberInToken,
  prepareCheckedPayment,
  prepareTestDollars,
  readBalances,
  readContractBalances,
  readContractPayments,
  readDirectory,
  readOrders,
  readPaymentMemo,
  recentIncomingPayments,
  resolvePhone,
  revokeDemoNumber,
  sendAs,
  sendToContract,
  startNumberProof,
  stopOrder,
  submitPayment,
  submitSigned,
  watchPayments,
} from "@mergenpay/sdk";
import type { Prover } from "@mergenpay/telegram-proof/browser";
import type { Config } from "@/lib/config";
import type { Event, State } from "../machine";
import { createTurn, type Turn } from "./turn";
import { passkeyKit, type PasskeyKit } from "../wallets/passkey";
import type { WalletKit } from "../wallets/types";

/** The SDK calls the app uses. Tests pass fakes. */
export const defaultSdk = {
  acceptWalletSignature,
  approveForContract,
  askToRunOrder,
  checkPayerFunds,
  claimDemoNumber,
  claimProvenNumber,
  createGuestKeys,
  createOrder,
  fetchRates,
  fundAccount,
  keySigner,
  moveNumber,
  numberInToken,
  prepareCheckedPayment,
  prepareTestDollars,
  readBalances,
  readContractBalances,
  readContractPayments,
  readDirectory,
  readOrders,
  readPaymentMemo,
  recentIncomingPayments,
  resolvePhone,
  revokeDemoNumber,
  sendAs,
  sendToContract,
  startNumberProof,
  stopOrder,
  submitPayment,
  submitSigned,
  watchPayments,
};

export type Sdk = typeof defaultSdk;

/** What linking needs from the owner's own money, in XLM: the fee and a little held back. */
export const LINK_NEEDS_XLM = "1";

export interface EffectContext {
  dispatch: (event: Event) => void;
  getState: () => State;
  config: Config;
  sdk?: Partial<Sdk>;
  fetch?: typeof fetch;
  now?: () => number;
  /**
   * Loads the code that talks to the wallets in this browser. The app downloads it the first
   * time the wallet list is opened; tests pass a fake.
   */
  wallets?: () => Promise<WalletKit>;
  passkeys?: PasskeyKit;
  /**
   * Loads what makes the proof about Telegram's answer. It is by far the largest thing in the
   * app, so it is downloaded only for somebody who has chosen a number of their own; tests pass
   * a fake.
   */
  prover?: () => Promise<Prover>;
}

export interface Shared {
  dispatch: (event: Event) => void;
  getState: () => State;
  config: Config;
  sdk: Sdk;
  fetch: typeof fetch;
  now: () => number;
  loadWallets: () => Promise<WalletKit>;
  loadProver: () => Promise<Prover>;
  passkeys: PasskeyKit;
  horizon: () => Horizon.Server;
  /** The page of one transaction on the public explorer. */
  txHref: (hash: string) => string;
  /** Where free test money comes from. */
  faucet: { horizonUrl: string; friendbotUrl: string; fundProxyUrl: string };
  /** Where numbers are vouched for, looked up and linked: what most SDK calls ask for. */
  place: Pick<Config, "attesterUrl" | "pepperUrl" | "lookupKey" | "directory" | "pay">;
  /** Whose turn it is in the wallet made here. */
  turn: Turn;
}

export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}${path}`;
}

export function createShared(ctx: EffectContext): Shared {
  const { dispatch, getState, config } = ctx;
  const { attesterUrl, pepperUrl, lookupKey, directory, pay } = config;
  let horizon: Horizon.Server | null = null;
  return {
    dispatch,
    getState,
    config,
    sdk: { ...defaultSdk, ...ctx.sdk },
    fetch: ctx.fetch ?? ((input, init) => globalThis.fetch(input, init)),
    now: ctx.now ?? Date.now,
    loadWallets: ctx.wallets ?? (() => import("../wallets/kit").then((module) => module.walletKit)),
    loadProver:
      ctx.prover ??
      (() => import("@mergenpay/telegram-proof/browser").then((module) => module.browserProver())),
    passkeys: ctx.passkeys ?? passkeyKit,
    horizon: () => (horizon ??= new Horizon.Server(config.horizonUrl)),
    txHref: (hash) => explorerUrl(config.explorerUrl, "tx", hash),
    faucet: {
      horizonUrl: config.horizonUrl,
      friendbotUrl: config.friendbotUrl,
      fundProxyUrl: joinUrl(attesterUrl, "/v1/dev/fund"),
    },
    place: { attesterUrl, pepperUrl, lookupKey, directory, pay },
    turn: createTurn(),
  };
}
