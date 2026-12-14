/**
 * The person's own Stellar wallet, to pay from or to link a number to: the shapes
 * the state uses and the few pure rules around them. The code that talks to wallets is in wallet-kit.ts,
 * which is loaded only when the person opens the wallet list.
 *
 * Privacy: a connected wallet lives in memory only, like everything else in the
 * state. Its address is used to build transactions and is never shown or stored.
 */

/** A wallet found in this browser, by the name its maker gave it. */
export interface WalletOption {
  id: string;
  name: string;
}

/** A wallet that has given this page access. The address is never shown. */
export interface ConnectedWallet extends WalletOption {
  address: string;
}

/** What a wallet is asked for access for: to pay from it, or to link a number to it. */
export type WalletPurpose = "pay" | "link";

/** What the app needs from wallets. wallet-kit.ts provides it; tests pass a fake. */
export interface WalletKit {
  /** The wallets that are in this browser right now. Empty when there is none. */
  findWallets(): Promise<WalletOption[]>;
  /** Asks the wallet for access. Resolves with its address once the person allows it. */
  connect(id: string): Promise<{ address: string }>;
  /** The passphrase of the network the wallet is on, or null when it cannot tell. */
  network(id: string): Promise<string | null>;
  /**
   * Asks the wallet to approve one test network transaction for `address`.
   * Resolves with what the wallet sent back, which the caller must check.
   */
  sign(id: string, xdr: string, address: string): Promise<string>;
}

/** Why a wallet did not do what it was asked. */
export type WalletFailure = "cancelled" | "no_answer" | "failed";

/** The wallet took longer than the app waits. */
export class WalletTimeout extends Error {
  override readonly name = "WalletTimeout";
}

/** `work`, or a WalletTimeout after `ms`. A late answer is then ignored by the caller. */
export function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new WalletTimeout("the wallet did not answer")), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/** Wallets answer "the person said no" with this code (the Stellar wallet standard). */
const USER_REJECTED = -4;

function errorParts(err: unknown): { code: number | null; message: string } {
  if (typeof err === "string") return { code: null, message: err };
  if (!err || typeof err !== "object") return { code: null, message: "" };
  const e = err as { code?: unknown; message?: unknown; error?: unknown };
  const inner = e.error && typeof e.error === "object" ? errorParts(e.error) : null;
  const code = typeof e.code === "number" ? e.code : (inner?.code ?? null);
  const message =
    typeof e.message === "string"
      ? e.message
      : typeof e.error === "string"
        ? e.error
        : (inner?.message ?? "");
  return { code, message };
}

/**
 * Sorts what a wallet threw into three plain cases: the person said no, the wallet
 * did not answer (it is closed, gone or too slow), or anything else.
 */
export function walletFailure(err: unknown): WalletFailure {
  if (err instanceof WalletTimeout) return "no_answer";
  const { code, message } = errorParts(err);
  if (code === USER_REJECTED) return "cancelled";
  if (/\b(reject|declin|den(y|ied)|cancel|refus)/i.test(message)) return "cancelled";
  if (/\b(not (connected|installed|available|found)|unavailable|timed? ?out)\b/i.test(message))
    return "no_answer";
  return "failed";
}
