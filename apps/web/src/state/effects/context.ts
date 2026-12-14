/**
 * What every flow behind the reducer works with: the SDK, the app's settings, the state and
 * the clock. createEffects (../effects.ts) makes one of these and hands it to each module in
 * this folder.
 */
import { Horizon } from "@stellar/stellar-sdk";
import {
  acceptWalletSignature,
  buildPayment,
  checkPayerFunds,
  claimDemoNumber,
  createGuestKeys,
  explorerUrl,
  fundAccount,
  keySigner,
  prepareCheckedPayment,
  readDirectory,
  readPaymentMemo,
  recentIncomingPayments,
  resolvePhone,
  revokeDemoNumber,
  submitPayment,
  submitSigned,
  watchPayments,
} from "@mergen/sdk";
import type { Config } from "@/lib/config";
import type { Event, State } from "../machine";
import type { WalletKit } from "../wallets";

/** The SDK calls the app uses. Tests pass fakes. */
export const defaultSdk = {
  acceptWalletSignature,
  buildPayment,
  checkPayerFunds,
  claimDemoNumber,
  createGuestKeys,
  fundAccount,
  keySigner,
  prepareCheckedPayment,
  readDirectory,
  readPaymentMemo,
  recentIncomingPayments,
  resolvePhone,
  revokeDemoNumber,
  submitPayment,
  submitSigned,
  watchPayments,
};

export type Sdk = typeof defaultSdk;

export interface EffectContext {
  dispatch: (event: Event) => void;
  getState: () => State;
  config: Config;
  sdk?: Partial<Sdk>;
  fetch?: typeof fetch;
  now?: () => number;
  /**
   * Loads the code that talks to the person's wallets. The app downloads it the
   * first time the wallet list is opened; tests pass a fake.
   */
  wallets?: () => Promise<WalletKit>;
}

export interface Shared {
  dispatch: (event: Event) => void;
  getState: () => State;
  config: Config;
  sdk: Sdk;
  fetch: typeof fetch;
  now: () => number;
  loadWallets: () => Promise<WalletKit>;
  horizon: () => Horizon.Server;
  /** The page of one transaction on the public explorer. */
  txHref: (hash: string) => string;
  /** Where free test money comes from. */
  faucet: { horizonUrl: string; friendbotUrl: string; fundProxyUrl: string };
}

export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}${path}`;
}

export function createShared(ctx: EffectContext): Shared {
  const { dispatch, getState, config } = ctx;
  let horizon: Horizon.Server | null = null;
  return {
    dispatch,
    getState,
    config,
    sdk: { ...defaultSdk, ...ctx.sdk },
    fetch: ctx.fetch ?? ((input, init) => globalThis.fetch(input, init)),
    now: ctx.now ?? Date.now,
    loadWallets: ctx.wallets ?? (() => import("../wallet-kit").then((module) => module.walletKit)),
    horizon: () => (horizon ??= new Horizon.Server(config.horizonUrl)),
    txHref: (hash) => explorerUrl(config.explorerUrl, "tx", hash),
    faucet: {
      horizonUrl: config.horizonUrl,
      friendbotUrl: config.friendbotUrl,
      fundProxyUrl: joinUrl(config.attesterUrl, "/v1/dev/fund"),
    },
  };
}
