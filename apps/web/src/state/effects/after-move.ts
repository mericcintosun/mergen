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
const VALID_SECONDS = 120;
/** How long the change waits for that payment. It is worth less than the change itself. */
const READY_MS = 8_000;
/** How long the screen waits for a ledger, which takes about five seconds. */
const ANSWER_MS = 45_000;
/**
 * Every transaction of a wallet takes the next place in its line, and a place that is taken makes
 * a kept payment worthless. Our test wallet does more in between: it can be the one that pays for
 * the change. So the kept payment has a place far behind those.
 */
const PLACES_BEHIND = 1_000n;

/** The same payment with a place further back, which it can take from now on at any time. */
function furtherBack(tx: Transaction): Transaction {
  const envelope = tx.toEnvelope();
  const ext = envelope.type === "envelopeTypeTx" ? envelope.value.tx.ext : null;
  const taken = BigInt(tx.sequence) - 1n;
  const builder = TransactionBuilder.cloneFrom(tx, {
    sorobanData: ext?.type === "sorobanData" ? ext.value : undefined,
    minAccountSequence: String(taken),
  });
  builder.source = new Account(tx.source, String(taken + PLACES_BEHIND));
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
  const { dispatch, getState, config, sdk, txHref } = shared;
  const { rpcUrl } = config.directory;
  let kept: { tx: Transaction; to: string } | null = null;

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

  async function approveForOld(claim: Claim): Promise<boolean> {
    const key = await payer();
    if (!key) return false;
    const to = claim.record.owner;
    const tx = await prepare(claim, key.publicKey(), to, KEPT_SECONDS);
    kept = { tx: await sdk.keySigner(key)(furtherBack(tx)), to };
    return true;
  }

  /**
   * Begins with the payment for the wallet that the number leads to now. The change calls what
   * comes back before it is sent: true when the payment was approved by then. A change never
   * fails because of this.
   */
  function keepOne(claim: Claim): () => Promise<boolean> {
    kept = null;
    const { hidden, done } = getState().guide;
    if (hidden || done.again) return () => Promise.resolve(false);
    const ready = approveForOld(claim).catch(() => false);
    return () => within(READY_MS, ready, false);
  }

  const trialOf = (status: Trial["status"], hash: string | null = null): Trial => ({
    status,
    href: hash && txHref(hash),
  });

  /** Sends one. Its hash, or what Stellar made of it. */
  async function send(tx: Transaction): Promise<{ paid: boolean; hash: string | null }> {
    const sent = sdk.submitSigned(rpcUrl, tx).then(
      ({ hash }) => ({ paid: true, hash }),
      (err: unknown) => {
        // Only a refusal inside a ledger counts. Anything else says nothing about the number.
        const refused = err instanceof DirectoryError && err.reason === "failed";
        return { paid: false, hash: refused ? err.hash : null };
      },
    );
    return within(ANSWER_MS, sent, { paid: false, hash: null });
  }

  /** Whether Stellar would refuse this wallet now because the number leads to another one. */
  const leadsElsewhere = (claim: Claim, from: string, to: string): Promise<boolean> =>
    prepare(claim, from, to, VALID_SECONDS).then(
      () => false,
      (err: unknown) => err instanceof DirectoryError && err.reason === "recipient_changed",
    );

  async function sendOld(claim: Claim, key: Keypair): Promise<Trial> {
    if (!kept) return trialOf("failed");
    const { paid, hash } = await send(kept.tx);
    if (paid || !hash) return trialOf("failed", hash);
    // It could have failed for want of money, and then the screen must not say why it did.
    const why = await leadsElsewhere(claim, key.publicKey(), kept.to);
    return trialOf(why ? "stopped" : "failed", hash);
  }

  async function sendFresh(claim: Claim, key: Keypair): Promise<Trial> {
    const draft = await prepare(claim, key.publicKey(), claim.record.owner, VALID_SECONDS);
    const { paid, hash } = await send(await sdk.keySigner(key)(draft));
    if (paid) deps.onPaid();
    return trialOf(paid ? "arrived" : "failed", hash);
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
      dispatch({ type: "AFTER_MOVE_RESULT", which, trial: trialOf("sending") });
      const key = await payer();
      const trial = key ? await make(claim, key).catch(() => trialOf("failed")) : trialOf("failed");
      dispatch({ type: "AFTER_MOVE_RESULT", which, trial });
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

  return { keepOne, sendAfterMove };
}

export type AfterMoveEffects = ReturnType<typeof createAfterMoveEffects>;
