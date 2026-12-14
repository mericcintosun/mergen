/**
 * Async flows behind the reducer. Each one calls @mergen/sdk and reports every
 * real result as an event; nothing is simulated or padded here.
 *
 * Rules kept in this file:
 * - Guest secret keys come from and go to key-vault.ts only. Only public keys
 *   are dispatched into state. Nothing is logged: no console calls at all.
 * - The phone number is sent only where the running code says so: the lookup
 *   (blind path: only a blinded point; server path: the number in a POST body),
 *   and the after-revoke reader checks.
 * - A failed payment is never resent automatically.
 * - A payment from the person's own wallet is built here for the test network,
 *   and only that payment is ever submitted, only to config.horizonUrl. The
 *   wallet is asked to approve it; what it sends back is checked, and nothing
 *   but its signature is used. The code that talks to wallets is downloaded
 *   when the person opens the wallet list, not before.
 *
 * Where a link is kept: with config.directory set, claim and revoke are the
 * owner's own transactions on the directory contract (Stellar testnet). Without
 * it they write to the number service's local stand-in store, which is not on
 * Stellar.
 */
import { Horizon, Networks, StrKey } from "@stellar/stellar-sdk";
import {
  PaymentError,
  acceptWalletSignature,
  buildPayment,
  checkPayerFunds,
  claimDemoNumber,
  createGuestKeys,
  explorerUrl,
  keySigner,
  readDirectory,
  readPaymentMemo,
  recentIncomingPayments,
  resolvePhone,
  revokeDemoNumber,
  submitPayment,
  toRecordView,
  watchPayments,
  type ResolveResult,
  type WalletApproval,
} from "@mergen/sdk";
import { bytesToHex, type RecordView } from "@mergen/core";
import type { Config } from "@/lib/config";
import { getOwnerKey, getPayerKey, guestPublicKeys, hasGuestKeys, setGuestKeys } from "./key-vault";
import {
  claimOf,
  type ClaimFailure,
  type Event,
  type LookupResult,
  type ReaderId,
  type ReaderStatus,
  type SendFailure,
  type State,
  type Tray,
} from "./machine";
import {
  walletFailure,
  withTimeout,
  type ConnectedWallet,
  type WalletFailure,
  type WalletKit,
  type WalletOption,
} from "./wallets";

/** The SDK calls this module uses; tests pass fakes. */
export interface Sdk {
  createGuestKeys: typeof createGuestKeys;
  claimDemoNumber: typeof claimDemoNumber;
  revokeDemoNumber: typeof revokeDemoNumber;
  readDirectory: typeof readDirectory;
  resolvePhone: typeof resolvePhone;
  buildPayment: typeof buildPayment;
  submitPayment: typeof submitPayment;
  keySigner: typeof keySigner;
  watchPayments: typeof watchPayments;
  recentIncomingPayments: typeof recentIncomingPayments;
  readPaymentMemo: typeof readPaymentMemo;
  checkPayerFunds: typeof checkPayerFunds;
  acceptWalletSignature: typeof acceptWalletSignature;
}

export const defaultSdk: Sdk = {
  createGuestKeys,
  claimDemoNumber,
  revokeDemoNumber,
  readDirectory,
  resolvePhone,
  buildPayment,
  submitPayment,
  keySigner,
  watchPayments,
  recentIncomingPayments,
  readPaymentMemo,
  checkPayerFunds,
  acceptWalletSignature,
};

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

export const LOOKUP_DEBOUNCE_MS = 250;
export const POLL_INTERVAL_MS = 4_000;
const READER_TIMEOUT_MS = 8_000;
/** A note that could not be read is asked for again on this many later polls. */
const NOTE_RETRIES = 2;
/** How long a wallet has to give access before the app stops waiting. */
export const CONNECT_TIMEOUT_MS = 120_000;
/**
 * How long a wallet has to approve a payment. A payment is valid for 180 s from
 * the moment it is built (see buildPayment), so this leaves time to submit it.
 */
export const APPROVE_TIMEOUT_MS = 150_000;

/** What a wallet's failure to approve means for the payment. */
const WALLET_FAILURE: Record<WalletFailure, SendFailure> = {
  cancelled: "cancelled",
  no_answer: "no_answer",
  failed: "wallet_failed",
};

/** Why an answer that is not an approval stops the payment. */
const APPROVAL_FAILURE: Record<Exclude<WalletApproval, "approved">, SendFailure> = {
  changed: "changed",
  other_network: "wrong_network",
  other_account: "other_account",
  unsigned: "wallet_failed",
};

/** The network's way of saying the payer does not have the money. */
const UNDERFUNDED = new Set(["op_underfunded", "tx_insufficient_balance"]);

/*
 * Once per tab: the guest keys and the request that makes them are module-level,
 * like the vault, so a remounted provider never makes a second pair.
 */
let guestInflight: Promise<boolean> | null = null;
let guestFundingHash: string | null = null;

/**
 * A link that was sent and never confirmed, kept in memory only. It may have worked, so the
 * next try looks it up before it asks for another number. Otherwise the first number could
 * stay linked with nobody able to unlink it.
 */
interface UnconfirmedLink {
  owner: string;
  number: string;
  identifier: string;
  hash: string;
}
let unconfirmedLink: UnconfirmedLink | null = null;

type ClaimAnswer = Awaited<ReturnType<typeof claimDemoNumber>>;

/** The SDK's reason in the words the screen has. */
function claimFailure(error: Extract<ClaimAnswer, { ok: false }>["error"]): ClaimFailure {
  switch (error) {
    case "pool_exhausted":
    case "rate_limited":
    case "bad_signature":
      return error;
    case "timeout":
      return "unconfirmed";
    default:
      return "unavailable";
  }
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}${path}`;
}

export function createEffects(ctx: EffectContext) {
  const sdk: Sdk = { ...defaultSdk, ...ctx.sdk };
  const { dispatch, getState, config } = ctx;
  const now = ctx.now ?? Date.now;
  const fetchImpl: typeof fetch = ctx.fetch ?? ((input, init) => globalThis.fetch(input, init));
  let horizon: Horizon.Server | null = null;
  const getHorizon = () => (horizon ??= new Horizon.Server(config.horizonUrl));
  const txHref = (hash: string) => explorerUrl(config.explorerUrl, "tx", hash);

  const loadWallets =
    ctx.wallets ?? (() => import("./wallet-kit").then((module) => module.walletKit));

  let claimInflight = false;
  let sendInflight = false;
  /** Counts payments from the person's wallet, so an answer to an old one is dropped. */
  let sendRun = 0;
  let searchRun = 0;
  let askRun = 0;
  let revokeInflight = false;
  let pollInflight = false;
  /** Payments whose note could not be read yet, with the number of tries so far. */
  const noteMisses = new Map<string, number>();

  /** Makes and funds the two guest keys, once per tab. Resolves false on failure. */
  async function ensureGuestKeys(): Promise<boolean> {
    if (hasGuestKeys()) {
      const pub = guestPublicKeys();
      if (pub && getState().guest.phase !== "ready" && guestFundingHash) {
        dispatch({
          type: "GUEST_READY",
          owner: pub.owner,
          payer: pub.payer,
          fundingHash: guestFundingHash,
          fundingHref: txHref(guestFundingHash),
          at: now(),
        });
      }
      return true;
    }
    if (guestInflight) return guestInflight;
    guestInflight = (async () => {
      try {
        const keys = await sdk.createGuestKeys({
          horizonUrl: config.horizonUrl,
          friendbotUrl: config.friendbotUrl,
          fundProxyUrl: joinUrl(config.attesterUrl, "/v1/dev/fund"),
          onStep: (step) => dispatch({ type: "GUEST_STEP", step, at: now() }),
        });
        setGuestKeys({ owner: keys.owner, payer: keys.payer });
        guestFundingHash = keys.fundingHash;
        dispatch({
          type: "GUEST_READY",
          owner: keys.owner.publicKey(),
          payer: keys.payer.publicKey(),
          fundingHash: keys.fundingHash,
          fundingHref: txHref(keys.fundingHash),
          at: now(),
        });
        return true;
      } catch {
        dispatch({ type: "GUEST_FAILED", at: now() });
        return false;
      } finally {
        guestInflight = null;
      }
    })();
    return guestInflight;
  }

  /** Whether the directory on Stellar has this owner's record right now. */
  async function linkedOnStellar(
    identifier: string,
    owner: string,
  ): Promise<{ state: "yes"; record: RecordView } | { state: "no" | "unknown" }> {
    if (!config.directory) return { state: "unknown" };
    try {
      const read = await sdk.readDirectory(identifier, config.directory);
      if (read.status === "unavailable") return { state: "unknown" };
      return read.status === "found" && read.record.owner === owner
        ? { state: "yes", record: toRecordView(identifier, read.record) }
        : { state: "no" };
    } catch {
      return { state: "unknown" };
    }
  }

  /**
   * Take a demo number: guest keys, then the link. With config.directory set the guest's own
   * key registers the number in the directory contract on Stellar testnet; without it, a
   * signed claim goes to the local stand-in store.
   */
  async function claim(): Promise<void> {
    if (claimInflight || getState().mine.kind !== "claiming") return;
    claimInflight = true;
    try {
      if (!(await ensureGuestKeys())) return;
      const owner = getOwnerKey();
      if (!owner) return;
      dispatch({ type: "CLAIM_WRITING" });

      // An earlier try that was never confirmed comes first: that number may be ours already.
      const earlier = unconfirmedLink;
      if (earlier && earlier.owner === owner.publicKey()) {
        const linked = await linkedOnStellar(earlier.identifier, earlier.owner);
        if (linked.state === "unknown") {
          dispatch({ type: "CLAIM_FAILED", reason: "unconfirmed", retryAfter: null, at: now() });
          return;
        }
        unconfirmedLink = null;
        if (linked.state === "yes") {
          dispatch({
            type: "CLAIM_SUCCEEDED",
            number: earlier.number,
            record: linked.record,
            href: txHref(earlier.hash),
            at: now(),
          });
          return;
        }
      }

      let result: ClaimAnswer;
      try {
        result = await sdk.claimDemoNumber({
          attesterUrl: config.attesterUrl,
          owner,
          directory: config.directory ?? undefined,
        });
      } catch {
        result = { ok: false, error: "unavailable" };
      }
      if (result.ok) {
        dispatch({
          type: "CLAIM_SUCCEEDED",
          number: result.number,
          record: result.record,
          href: result.hash ? txHref(result.hash) : undefined,
          at: now(),
        });
      } else {
        if (result.error === "timeout") {
          const { number, identifier, hash } = result;
          unconfirmedLink = { owner: owner.publicKey(), number, identifier, hash };
        }
        dispatch({
          type: "CLAIM_FAILED",
          reason: claimFailure(result.error),
          retryAfter: "retryAfter" in result ? (result.retryAfter ?? null) : null,
          at: now(),
        });
      }
    } finally {
      claimInflight = false;
    }
  }

  /** One look-up, the way this app is set up to make them. */
  const resolve = (e164: string) =>
    sdk.resolvePhone(e164, {
      attesterUrl: config.attesterUrl,
      pepperUrl: config.pepperUrl || undefined,
      directory: config.directory ?? undefined,
    });

  /**
   * Looks a number up. With config.pepperUrl set the SDK takes the blind path
   * (only a blinded point leaves the tab); with it empty, the server path sends
   * the number. The path comes back in the result and is kept in state.
   */
  async function lookup(seq: number, e164: string): Promise<void> {
    let result: ResolveResult;
    try {
      result = await resolve(e164);
    } catch {
      result = { status: "unavailable" };
    }
    dispatch({ type: "LOOKUP_RESULT", seq, result: toLookupResult(result), at: now() });
  }

  /**
   * Looks the number up once more, right before money moves. The person may have had the
   * confirm step open for minutes, and the owner may have unlinked the number, or moved it to
   * another wallet, in the meantime. True when it still leads to the wallet they confirmed;
   * otherwise the tray says what changed, and nothing is sent.
   */
  async function stillTheRecipient(tray: Extract<Tray, { kind: "sending" }>): Promise<boolean> {
    let result: ResolveResult;
    try {
      result = await resolve(tray.recipient.e164);
    } catch {
      result = { status: "unavailable" };
    }
    if (result.status === "found" && result.destination === tray.recipient.destination) return true;
    dispatch({ type: "RECIPIENT_LOST", result: toLookupResult(result), at: now() });
    return false;
  }

  /** Builds, signs in this tab and submits the payment in the open tray. Never retries by itself. */
  async function send(): Promise<void> {
    const tray = getState().pay.tray;
    if (sendInflight || tray.kind !== "sending") return;
    if (tray.wallet) return sendFromOwnWallet(tray, tray.wallet);
    sendInflight = true;
    let submittedHash: string | null = null;
    try {
      if (!(await ensureGuestKeys())) return; // GUEST_FAILED closes the attempt: nothing was built.
      const payer = getPayerKey();
      if (!payer) throw new Error("no payer");
      dispatch({ type: "SEND_STAGE", stage: "signing" });
      if (!(await stillTheRecipient(tray))) return;
      const server = getHorizon();
      const tx = await sdk.buildPayment({
        horizon: server,
        from: payer.publicKey(),
        to: tray.recipient.destination,
        amountXlm: String(tray.amount),
        // The note travels as the payment's public text memo. No note, no memo.
        ...(tray.note ? { memoText: tray.note } : {}),
      });
      sdk.keySigner(payer)(tx);
      submittedHash = bytesToHex(tx.hash());
      const { hash, ledger } = await sdk.submitPayment(server, tx);
      dispatch({ type: "SEND_SUCCEEDED", hash, ledger, href: txHref(hash), at: now() });
    } catch (err) {
      reportSendError(err, submittedHash);
    } finally {
      sendInflight = false;
    }
  }

  /** A payment that threw: before it was submitted nothing left this tab; after, ask the codes. */
  function reportSendError(err: unknown, submittedHash: string | null): void {
    if (submittedHash === null) {
      dispatch({ type: "SEND_FAILED", code: "not_built", unknown: false, at: now() });
      return;
    }
    const codes = err instanceof PaymentError ? err.codes : ["network"];
    const definite = isDefiniteFailure(codes);
    dispatch({
      type: "SEND_FAILED",
      code: codes.join(", ") || "unknown",
      unknown: !definite,
      at: now(),
      href: txHref(submittedHash),
      ...(definite && codes.some((code) => UNDERFUNDED.has(code))
        ? { reason: "not_enough" as const }
        : {}),
    });
  }

  /**
   * The same payment, paid from the person's own wallet. This tab builds it for the
   * test network and asks the wallet to approve it. Before anything is submitted the
   * answer is checked: it must be the very payment that was built, signed by the
   * wallet's account for the test network. Only the signature is taken from the
   * wallet, so the wallet cannot change where the money goes, how much, or the network.
   */
  async function sendFromOwnWallet(
    tray: Extract<Tray, { kind: "sending" }>,
    wallet: ConnectedWallet,
  ): Promise<void> {
    const run = ++sendRun;
    /** False once the person stopped waiting: from then on this attempt does nothing. */
    const current = () => run === sendRun;
    const stop = (reason: SendFailure) =>
      dispatch({ type: "SEND_FAILED", code: reason, reason, unknown: false, at: now() });
    sendInflight = true;
    let submittedHash: string | null = null;
    try {
      const kit = await loadWallets();
      // A wallet on another network cannot approve this payment. Not every wallet can say
      // which network it is on; the check of its answer below does not depend on this.
      const network = await kit.network(wallet.id);
      if (!current()) return;
      if (network !== null && network !== Networks.TESTNET) return stop("wrong_network");

      const server = getHorizon();
      const amountXlm = String(tray.amount);
      const funds = await sdk.checkPayerFunds({
        horizon: server,
        account: wallet.address,
        amount: amountXlm,
      });
      if (!current()) return;
      if (funds === "no_account") return stop("no_funds");
      if (funds === "not_enough") return stop("not_enough");
      // Before the wallet is asked for anything.
      if (!(await stillTheRecipient(tray)) || !current()) return;

      const tx = await sdk.buildPayment({
        horizon: server,
        from: wallet.address,
        to: tray.recipient.destination,
        amountXlm,
        ...(tray.note ? { memoText: tray.note } : {}),
      });
      if (!current()) return;

      let answer: string;
      try {
        answer = await withTimeout(
          kit.sign(wallet.id, tx.toXdr(), wallet.address),
          APPROVE_TIMEOUT_MS,
        );
      } catch (err) {
        if (current()) stop(WALLET_FAILURE[walletFailure(err)]);
        return;
      }
      // The person stopped waiting: whatever the wallet sent back is dropped.
      if (!current()) return;

      const approval = sdk.acceptWalletSignature(tx, answer, wallet.address);
      if (approval !== "approved") return stop(APPROVAL_FAILURE[approval]);

      // From here the person can no longer stop it: the payment built above is submitted.
      dispatch({ type: "SEND_STAGE", stage: "signing" });
      // And once more: an approval in a wallet can take minutes.
      if (!(await stillTheRecipient(tray))) return;
      submittedHash = bytesToHex(tx.hash());
      const { hash, ledger } = await sdk.submitPayment(server, tx);
      dispatch({ type: "SEND_SUCCEEDED", hash, ledger, href: txHref(hash), at: now() });
    } catch (err) {
      if (current()) reportSendError(err, submittedHash);
    } finally {
      if (current()) sendInflight = false;
    }
  }

  /**
   * The person stops waiting for their wallet. Only possible until the wallet's answer
   * has been accepted; the attempt is left behind, so a late answer is never submitted.
   */
  function stopWaiting(): void {
    const tray = getState().pay.tray;
    if (tray.kind !== "sending" || tray.stage !== "approve") return;
    sendRun += 1;
    sendInflight = false;
    dispatch({ type: "SEND_STOPPED", at: now() });
  }

  /** Looks for Stellar wallets in this browser. The first call downloads the wallet code. */
  async function findWallets(): Promise<void> {
    const run = ++searchRun;
    dispatch({ type: "WALLET_SEARCH_STARTED" });
    try {
      const kit = await loadWallets();
      const wallets = await kit.findWallets();
      if (run === searchRun) dispatch({ type: "WALLET_SEARCH_DONE", wallets });
    } catch {
      if (run === searchRun) dispatch({ type: "WALLET_SEARCH_FAILED" });
    }
  }

  /**
   * Asks one wallet for access. The address it gives is kept in the in-memory state
   * for building payments; it is never shown, stored or logged.
   */
  async function connectWallet(wallet: WalletOption): Promise<void> {
    const run = ++askRun;
    dispatch({ type: "WALLET_ASK_STARTED", wallet });
    try {
      const kit = await loadWallets();
      const { address } = await withTimeout(kit.connect(wallet.id), CONNECT_TIMEOUT_MS);
      if (run !== askRun) return;
      if (!StrKey.isValidEd25519PublicKey(address)) throw new Error("no usable address");
      dispatch({ type: "WALLET_CONNECTED", wallet, address });
    } catch (err) {
      if (run === askRun)
        dispatch({ type: "WALLET_ASK_FAILED", wallet, reason: walletFailure(err) });
    }
  }

  /** The person left while a wallet was being asked: its late answer is dropped. */
  function leaveWalletAsk(): void {
    askRun += 1;
    dispatch({ type: "WALLET_ASK_LEFT" });
  }

  /**
   * Unlink, then the reader checks. With config.directory set this is the owner's own
   * transaction on Stellar testnet and no service takes part; without it, a signed request
   * to the local stand-in store.
   */
  async function revoke(): Promise<void> {
    const mine = getState().mine;
    if (revokeInflight || mine.kind !== "revoking") return;
    revokeInflight = true;
    try {
      const owner = getOwnerKey();
      if (!owner) {
        dispatch({ type: "REVOKE_FAILED", at: now() });
        return;
      }
      let result: Awaited<ReturnType<Sdk["revokeDemoNumber"]>>;
      try {
        result = await sdk.revokeDemoNumber({
          attesterUrl: config.attesterUrl,
          owner,
          identifier: mine.claim.record.identifier,
          directory: config.directory ?? undefined,
        });
      } catch {
        result = { ok: false, error: "unavailable" };
      }
      if (!result.ok && result.error === "timeout") {
        // Sent, and the answer never came. The directory says whether it worked.
        const linked = await linkedOnStellar(mine.claim.record.identifier, owner.publicKey());
        if (linked.state === "no") {
          result = { ok: true, revokedAt: new Date(now()).toISOString(), hash: result.hash };
        } else {
          dispatch({ type: "REVOKE_FAILED", at: now(), unknown: linked.state === "unknown" });
          return;
        }
      } else if (!result.ok && result.error === "not_found") {
        // Nothing is linked any more: an earlier try went through, or the link had ended.
        result = { ok: true, revokedAt: new Date(now()).toISOString() };
      }
      if (!result.ok) {
        dispatch({ type: "REVOKE_FAILED", at: now() });
        return;
      }
      dispatch({
        type: "REVOKE_SUCCEEDED",
        revokedAt: result.revokedAt,
        href: result.hash ? txHref(result.hash) : undefined,
        at: now(),
      });
      await checkReaders(mine.claim.number);
    } finally {
      revokeInflight = false;
    }
  }

  /**
   * Asks each reader that runs in this prototype whether it still finds the number.
   * Only readers that actually ran are put in state.
   */
  async function checkReaders(e164: string): Promise<void> {
    const run = async (id: ReaderId, check: () => Promise<Exclude<ReaderStatus, "checking">>) => {
      dispatch({ type: "READER_STARTED", id });
      let status: Exclude<ReaderStatus, "checking">;
      try {
        status = await check();
      } catch {
        status = "error";
      }
      dispatch({ type: "READER_RESULT", id, status, at: now() });
    };
    await Promise.all([
      // "This app": the same lookup the app uses, on the server path.
      run("thisApp", async () => {
        const r = await sdk.resolvePhone(e164, { attesterUrl: config.attesterUrl });
        if (r.status === "found") return "found";
        if (r.status === "none" || r.status === "expired") return "not-found";
        return "error";
      }),
      // "Wallet address lookup": the address service other wallets call (SEP-0002). They
      // send the number in the query string, as the standard defines. The app asks the same
      // service the same question in a POST body, so the number never enters a URL here.
      run("walletLookup", async () => {
        const res = await fetchImpl(joinUrl(config.bridgeUrl, "/address"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ q: `${e164}*${config.federationDomain}`, type: "name" }),
          cache: "no-store",
          signal: AbortSignal.timeout(READER_TIMEOUT_MS),
        });
        if (res.status === 404) return "not-found";
        if (res.status === 200) return "found";
        return "error";
      }),
    ]);
  }

  /**
   * Watches incoming payments for the owner account (Horizon stream through the SDK).
   * Returns stop(). The store also calls pollOnce() every 4 s while a claim exists,
   * because the stream alone does not always deliver in the browser build.
   */
  function startWatcher(account: string): () => void {
    dispatch({ type: "WATCHER_STATUS", status: "live" });
    let stopped = false;
    const stop = sdk.watchPayments({
      horizon: getHorizon(),
      account,
      onPayment: (p) => {
        if (stopped) return;
        dispatch({
          type: "PAYMENT_ARRIVED",
          payment: {
            id: p.id,
            hash: p.hash,
            from: p.from,
            amount: p.amount,
            at: p.at,
            memo: p.memo,
          },
          via: "stream",
          href: txHref(p.hash),
          at: now(),
        });
      },
      onError: () => {
        if (stopped) return;
        if (getState().incoming.watcher === "live")
          dispatch({ type: "WATCHER_STATUS", status: "polling" });
      },
    });
    return () => {
      stopped = true;
      stop();
    };
  }

  /**
   * One poll of the owner's recent payments since the claim. Sets polling or offline.
   * The list itself carries no notes, which keeps it small; the note of a payment
   * this tab has not seen yet is read with one more request.
   */
  async function pollOnce(account: string, sinceIso: string): Promise<void> {
    if (pollInflight) return;
    pollInflight = true;
    const since = Date.parse(sinceIso);
    try {
      const server = getHorizon();
      const payments = await sdk.recentIncomingPayments({ horizon: server, account });
      for (const p of payments) {
        if (!Number.isNaN(since) && Date.parse(p.at) < since) continue;
        if (getState().incoming.items.some((item) => item.id === p.id)) continue;
        let memo: string | null = null;
        try {
          memo = await sdk.readPaymentMemo(server, p.hash);
          noteMisses.delete(p.id);
        } catch {
          // The payment is real either way. Ask for its note again on the next polls
          // (later payments wait, so the order holds), then show it without one.
          const misses = (noteMisses.get(p.id) ?? 0) + 1;
          if (misses <= NOTE_RETRIES) {
            noteMisses.set(p.id, misses);
            break;
          }
          noteMisses.delete(p.id);
        }
        // The claim may have ended while the note was being read.
        if (claimOf(getState().mine)?.record.claimedAt !== sinceIso) return;
        dispatch({
          type: "PAYMENT_ARRIVED",
          payment: { id: p.id, hash: p.hash, from: p.from, amount: p.amount, at: p.at, memo },
          via: "poll",
          href: txHref(p.hash),
          at: now(),
        });
      }
      if (getState().incoming.watcher !== "live")
        dispatch({ type: "WATCHER_STATUS", status: "polling" });
    } catch {
      if (getState().incoming.watcher !== "live")
        dispatch({ type: "WATCHER_STATUS", status: "offline" });
    } finally {
      pollInflight = false;
    }
  }

  return {
    ensureGuestKeys,
    claim,
    lookup,
    send,
    stopWaiting,
    findWallets,
    connectWallet,
    leaveWalletAsk,
    revoke,
    checkReaders,
    startWatcher,
    pollOnce,
  };
}

export type Effects = ReturnType<typeof createEffects>;

/** Horizon result codes mean the network refused the transaction: nothing was sent. */
export function isDefiniteFailure(codes: string[]): boolean {
  if (codes.length === 0) return false;
  return codes.every((c) => c !== "network" && !/^http_5\d\d$/.test(c));
}

function toLookupResult(r: ResolveResult): LookupResult {
  switch (r.status) {
    case "found":
      return {
        status: "found",
        path: r.path,
        e164: r.e164,
        record: {
          identifier: r.record.identifier,
          owner: r.record.owner,
          source: r.record.source,
          claimedAt: r.record.claimedAt,
          ownerSince: r.record.ownerSince,
          expiresAt: r.record.expiresAt,
        },
        destination: r.destination,
      };
    case "none":
    case "conflict":
    case "invalid":
      return { status: r.status, path: r.path };
    case "expired":
      return { status: "expired", path: r.path, expiredAt: r.expiredAt };
    case "rate_limited":
      return { status: "rate_limited", retryAfter: r.retryAfter };
    case "unavailable":
      return { status: "unavailable" };
  }
}
