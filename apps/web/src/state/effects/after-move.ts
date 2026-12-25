/**
 * What the guide shows after a change of wallets: two payments to the same number. Our test
 * wallet approves the first one for the old wallet, while the change is being prepared, and
 * keeps it. After the change it sends that one, and then a new one. Stellar reads the link again
 * inside each payment, so it stops the first, and the second arrives in the new wallet.
 *
 * Nothing is staged: both are ordinary payments through the pay contract, in test money, and
 * both are on the public ledger afterwards.
 */
import { Account, TransactionBuilder, type Keypair, type Transaction } from "@stellar/stellar-sdk";
import { DirectoryError, vouchingFor } from "@mergenpay/sdk";
import { DEFAULT_AMOUNT, isTrying, type AfterMove, type Claim, type Trial } from "../machine";
import { MAX_OFF_PERCENT, amountFor, type Currency } from "../money";
import { getPayerKey } from "../wallets/key-vault";
import type { Shared } from "./context";

/** How long the first one can be sent: a day, because people look around before they go on. */
const KEPT_SECONDS = 86_400;
/** How long a ledger can take the new one. */
const VALID_SECONDS = 120;
/** How long the change waits for that payment: two questions, on a slow line. It can do without. */
const READY_MS = 15_000;
/** How long the screen waits for the first one. Sent again after that, it is the same payment. */
const ANSWER_MS = 45_000;
/**
 * Every transaction of a wallet takes the next place in its line, and a place that is taken makes
 * a kept payment worthless. Our test wallet does more in between: it can be the one that pays for
 * the change. So the kept payment has a place far behind those.
 */
const PLACES_BEHIND = 1_000n;

/** A payment that was approved for the wallet that the number is about to leave. */
export interface Kept {
  tx: Transaction;
  to: string;
}

/** The same payment with a place that far back, which it can take from now on at any time. */
function furtherBack(tx: Transaction, places: bigint): Transaction {
  const envelope = tx.toEnvelope();
  const ext = envelope.type === "envelopeTypeTx" ? envelope.value.tx.ext : null;
  const taken = BigInt(tx.sequence) - 1n;
  const builder = TransactionBuilder.cloneFrom(tx, {
    sorobanData: ext?.type === "sorobanData" ? ext.value : undefined,
    minAccountSequence: String(taken),
  });
  builder.source = new Account(tx.source, String(taken + places));
  return builder.build();
}

/** The answer, or `late` when there is none in time. */
async function within<T>(ms: number, work: Promise<T>, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const enough = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(late), ms);
  });
  try {
    return await Promise.race([work, enough]);
  } finally {
    clearTimeout(timer);
  }
}

export function createAfterMoveEffects(
  shared: Shared,
  deps: {
    ensureGuestKeys: () => Promise<boolean>;
    /** Told after the new payment has arrived. */
    onPaid: () => void;
  },
) {
  const { dispatch, getState, config, sdk, now, txHref } = shared;
  const { rpcUrl } = config.directory;
  /** The one of the last change that worked. */
  let kept: Kept | null = null;
  /** How far back the last one is. The next goes behind it: it may still be on its way. */
  let places = 0n;
  /** The new one, when nobody could say how it ended. */
  let unsure: Kept | null = null;

  /** A payment of one dollar to the number, for the wallet `to`. */
  function prepare(
    { number, record }: Claim,
    from: string,
    to: string,
    validForSeconds: number,
  ): Promise<Transaction> {
    const currency: Currency = getState().guest.dollars ? "USDC" : "XLM";
    const amount = amountFor(DEFAULT_AMOUNT, currency, getState().rates?.dollarsPer);
    const asset = config.pay.assets.find(({ code }) => code === currency);
    if (!amount || !asset) return Promise.reject(new Error("no money"));
    return sdk.prepareCheckedPayment({
      rpcUrl,
      attester: vouchingFor(number, config.directory).attester,
      payContractId: config.pay.payContractId,
      identifier: record.identifier,
      from,
      to,
      assetId: asset.contractId,
      amount,
      ...(currency === "XLM"
        ? { worth: { dollars: String(DEFAULT_AMOUNT), maxOffPercent: MAX_OFF_PERCENT } }
        : {}),
      // The number came to its wallet a moment ago, and it is the person's own.
      acceptNewOwner: true,
      validForSeconds,
    });
  }

  async function payer(): Promise<Keypair | null> {
    return (await deps.ensureGuestKeys()) ? getPayerKey() : null;
  }

  async function approveForOld(claim: Claim): Promise<Kept | null> {
    const key = await payer();
    if (!key) return null;
    const to = claim.record.owner;
    const tx = await prepare(claim, key.publicKey(), to, KEPT_SECONDS);
    places += PLACES_BEHIND;
    return { tx: await sdk.keySigner(key)(furtherBack(tx, places)), to };
  }

  /**
   * Begins with the payment for the wallet that the number leads to now. The change asks for it
   * before it is sent: the payment, or null when it was not approved by then. A change never
   * fails because of this.
   */
  function keepOne(claim: Claim): () => Promise<Kept | null> {
    const { hidden, done } = getState().guide;
    if (hidden || done.again) return () => Promise.resolve(null);
    const ready = approveForOld(claim).catch(() => null);
    return () => within(READY_MS, ready, null);
  }

  /**
   * The change has worked, so this payment is the one for the old wallet. Before that the one of
   * an earlier change stays: the person may still want to see what becomes of it.
   */
  function take(one: Kept | null): void {
    kept = one;
    unsure = null;
  }

  const trialOf = (status: Trial["status"], hash: string | null = null): Trial => ({
    status,
    href: hash && txHref(hash),
  });

  /** Sends one: its hash, or what Stellar made of it. `unknown` when nobody could say that. */
  const send = (tx: Transaction): Promise<{ paid: boolean; hash: string | null; unknown?: true }> =>
    sdk.submitSigned(rpcUrl, tx).then(
      ({ hash }) => ({ paid: true, hash }),
      (err: unknown) => {
        const reason = err instanceof DirectoryError ? err.reason : null;
        if (reason === "timeout") return { paid: false, hash: null, unknown: true };
        // Only a refusal inside a ledger counts. Anything else says nothing about the number.
        return { paid: false, hash: reason === "failed" ? (err as DirectoryError).hash : null };
      },
    );

  /** Whether Stellar would refuse this wallet now because the number leads to another one. */
  const leadsElsewhere = (claim: Claim, from: string, to: string): Promise<boolean> =>
    prepare(claim, from, to, VALID_SECONDS).then(
      () => false,
      (err: unknown) => err instanceof DirectoryError && err.reason === "recipient_changed",
    );

  async function sendOld(claim: Claim, key: Keypair): Promise<Trial> {
    if (!kept) return trialOf("failed");
    const { paid, hash } = await within(ANSWER_MS, send(kept.tx), { paid: false, hash: null });
    if (paid || !hash) return trialOf("failed", hash);
    // It could have failed for want of money, and then the screen must not say why it did.
    const why = await leadsElsewhere(claim, key.publicKey(), kept.to);
    return trialOf(why ? "stopped" : "failed", hash);
  }

  /** Follows a new one to its end, which is minutes away at most. */
  async function follow(one: Kept) {
    const end = await send(one.tx);
    unsure = end.unknown ? one : null;
    return end;
  }

  async function sendFresh(claim: Claim, key: Keypair): Promise<Trial> {
    const to = claim.record.owner;
    // One that may have arrived goes first: a ledger takes it once, and a second one would pay twice.
    let end = unsure?.to === to ? await follow(unsure) : null;
    if (!end || !(end.paid || end.unknown)) {
      const draft = await prepare(claim, key.publicKey(), to, VALID_SECONDS);
      end = await follow({ tx: await sdk.keySigner(key)(draft), to });
    }
    if (end.paid) deps.onPaid();
    return trialOf(end.paid ? "arrived" : "failed", end.hash);
  }

  /** Sends what is still open of the two, one after the other: they come from one wallet. */
  async function sendAfterMove(): Promise<void> {
    const { mine, guide } = getState();
    if (mine.kind !== "linked" || !isTrying(getState())) return;
    const { claim } = mine;
    const attempt = async (
      which: keyof AfterMove,
      make: (claim: Claim, key: Keypair) => Promise<Trial>,
    ): Promise<boolean> => {
      dispatch({ type: "AFTER_MOVE_RESULT", which, trial: trialOf("sending"), at: now() });
      const key = await payer();
      const trial = key ? await make(claim, key).catch(() => trialOf("failed")) : trialOf("failed");
      dispatch({ type: "AFTER_MOVE_RESULT", which, trial, at: now() });
      return trial.status !== "failed";
    };
    const both = async () => {
      const { old } = guide.afterMove!;
      const goOn = !old || old.status === "stopped" || (await attempt("old", sendOld));
      if (goOn) await attempt("fresh", sendFresh);
    };
    // A wallet that was made for the change may still be getting its first dollars from ours.
    await shared.turn.wait();
    const work = both();
    shared.turn.take(() => work);
    await work;
  }

  return { keepOne, take, sendAfterMove };
}

export type AfterMoveEffects = ReturnType<typeof createAfterMoveEffects>;
