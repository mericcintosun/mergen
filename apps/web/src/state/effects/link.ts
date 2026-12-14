/**
 * Linking a number to a wallet, and unlinking it. The wallet is our demo wallet, whose key is
 * in this tab, or the person's own, which approves each step itself.
 *
 * With config.directory set, both are the owner's own transactions on the directory contract
 * (Stellar testnet), and no service can refuse or delay an unlink. Without it, signed requests
 * go to the number service's local stand-in store, which is not on Stellar and works with the
 * demo wallet only.
 */
import type { Keypair } from "@stellar/stellar-sdk";
import { toRecordView, type ClaimResult, type RevokeResult, type WalletOwner } from "@mergen/sdk";
import type { RecordView } from "@mergen/core";
import { getOwnerKey } from "../key-vault";
import type {
  ClaimFailure,
  ReaderId,
  ReaderStatus,
  RevokeFailure,
  WalletRefusal,
} from "../machine";
import type { ConnectedWallet } from "../wallets";
import { joinUrl, type Shared } from "./context";
import type { WalletEffects } from "./wallets";

const READER_TIMEOUT_MS = 8_000;
/** What linking needs from the owner's own money, in XLM: the fee and a little held back. */
const LINK_NEEDS_XLM = "1";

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

/** The SDK's reason in the words the screen has. */
function claimFailure(error: Extract<ClaimResult, { ok: false }>["error"]): ClaimFailure {
  switch (error) {
    case "pool_exhausted":
    case "rate_limited":
    case "bad_signature":
      return error;
    case "low_reserve":
      return "low_funds";
    case "timeout":
      return "unconfirmed";
    default:
      return "unavailable";
  }
}

/** Who owns the link: a key in this tab, or a wallet that is asked. */
interface LinkOwner {
  address: string;
  signer: Keypair | WalletOwner;
  /** Why the person's wallet did not approve, when it did not. */
  refusal: () => WalletRefusal | null;
}

export function createLinkEffects(
  shared: Shared,
  deps: { ensureGuestKeys: () => Promise<boolean>; wallets: WalletEffects },
) {
  const { dispatch, getState, config, sdk, now, horizon, txHref, faucet } = shared;
  const { ensureGuestKeys, wallets } = deps;
  let inflight = false;
  /** Counts attempts, so that an answer to one the person has left is dropped. */
  let run = 0;

  function demoOwner(): LinkOwner | null {
    const key = getOwnerKey();
    return key && { address: key.publicKey(), signer: key, refusal: () => null };
  }

  /** The person's own wallet as the owner. It is asked to approve each transaction. */
  function ownWallet(wallet: ConnectedWallet, current: () => boolean): LinkOwner {
    let refusal: WalletRefusal | null = null;
    const { address } = wallet;
    const signer: WalletOwner = {
      address,
      signTransaction: async (tx) => {
        dispatch({ type: "OWNER_STAGE", stage: "approve" });
        const reason = await wallets.approve(wallet, tx);
        // The person stopped waiting: whatever the wallet sent back is dropped.
        if (!current()) throw new Error("left");
        if (reason) {
          refusal = reason;
          throw new Error(reason);
        }
        dispatch({ type: "OWNER_STAGE", stage: "writing" });
        return tx;
      },
    };
    return { address, signer, refusal: () => refusal };
  }

  /** Whether the person's wallet can pay for a link. It gets free test money when it is new. */
  async function readyToLink(wallet: ConnectedWallet): Promise<ClaimFailure | null> {
    if (await wallets.onAnotherNetwork(wallet)) return "wrong_network";
    const funds = await sdk.checkPayerFunds({
      horizon: horizon(),
      account: wallet.address,
      amount: LINK_NEEDS_XLM,
    });
    if (funds === "ok") return null;
    if (funds === "not_enough") return "low_funds";
    dispatch({ type: "OWNER_STAGE", stage: "money" });
    const funded = await sdk.fundAccount({ ...faucet, address: wallet.address });
    return funded ? null : "no_money";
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

  /** Gets a demo number and links it to the wallet the person chose. */
  async function claim(): Promise<void> {
    const mine = getState().mine;
    if (inflight || mine.kind !== "claiming") return;
    inflight = true;
    const mineRun = ++run;
    const current = () => mineRun === run;
    const fail = (reason: ClaimFailure, retryAfter: number | null = null) => {
      if (current()) dispatch({ type: "CLAIM_FAILED", reason, retryAfter, at: now() });
    };
    const linked = (number: string, record: RecordView, hash?: string) => {
      const href = hash ? txHref(hash) : undefined;
      dispatch({ type: "CLAIM_SUCCEEDED", number, record, href, at: now() });
    };
    try {
      const { wallet } = mine;
      // GUEST_FAILED has already said what went wrong.
      if (!wallet && !(await ensureGuestKeys())) return;
      const owner = wallet ? ownWallet(wallet, current) : demoOwner();
      if (!owner || !current()) return;
      dispatch({ type: "CLAIM_WRITING" });

      // An earlier try that was never confirmed comes first: that number may be ours already.
      const earlier = unconfirmedLink;
      if (earlier && earlier.owner === owner.address) {
        const answer = await linkedOnStellar(earlier.identifier, earlier.owner);
        if (!current()) return;
        if (answer.state === "unknown") return fail("unconfirmed");
        unconfirmedLink = null;
        if (answer.state === "yes") return linked(earlier.number, answer.record, earlier.hash);
      }

      if (wallet) {
        const problem = await readyToLink(wallet);
        if (problem) return fail(problem);
        if (!current()) return;
        dispatch({ type: "OWNER_STAGE", stage: "writing" });
      }

      const result = await sdk
        .claimDemoNumber({
          attesterUrl: config.attesterUrl,
          owner: owner.signer,
          directory: config.directory ?? undefined,
          // The same approval lets the wallet receive dollars.
          pay: config.pay ?? undefined,
        })
        .catch((): ClaimResult => ({ ok: false, error: "unavailable" }));
      if (!result.ok && result.error === "timeout") {
        const { number, identifier, hash } = result;
        unconfirmedLink = { owner: owner.address, number, identifier, hash };
      }
      if (!current()) return;
      if (result.ok) return linked(result.number, result.record, result.hash);
      fail(
        owner.refusal() ?? claimFailure(result.error),
        "retryAfter" in result ? (result.retryAfter ?? null) : null,
      );
    } catch {
      fail("unavailable");
    } finally {
      if (current()) inflight = false;
    }
  }

  /** Unlinks, then asks every reader whether it still finds the number. */
  async function revoke(): Promise<void> {
    const mine = getState().mine;
    if (inflight || mine.kind !== "revoking") return;
    inflight = true;
    const mineRun = ++run;
    const current = () => mineRun === run;
    const fail = (reason: RevokeFailure) => {
      if (current()) dispatch({ type: "REVOKE_FAILED", reason, at: now() });
    };
    const { wallet, number, record } = mine.claim;
    const { identifier } = record;
    try {
      const owner = wallet ? ownWallet(wallet, current) : demoOwner();
      if (!owner) return fail("failed");
      if (wallet && (await wallets.onAnotherNetwork(wallet))) return fail("wrong_network");
      if (!current()) return;

      let result = await sdk
        .revokeDemoNumber({
          attesterUrl: config.attesterUrl,
          owner: owner.signer,
          identifier,
          directory: config.directory ?? undefined,
        })
        .catch((): RevokeResult => ({ ok: false, error: "unavailable" }));
      if (!current()) return;
      const refusal = owner.refusal();
      if (refusal) return fail(refusal);

      if (!result.ok && result.error === "timeout") {
        // Sent, and the answer never came. The directory says whether it worked.
        const { hash } = result;
        const answer = await linkedOnStellar(identifier, owner.address);
        if (answer.state !== "no") return fail(answer.state === "unknown" ? "unknown" : "failed");
        result = { ok: true, revokedAt: new Date(now()).toISOString(), hash };
      } else if (!result.ok && result.error === "not_found") {
        // Nothing is linked any more: an earlier try went through, or the link had ended.
        result = { ok: true, revokedAt: new Date(now()).toISOString() };
      }
      if (!result.ok) return fail("failed");
      dispatch({
        type: "REVOKE_SUCCEEDED",
        revokedAt: result.revokedAt,
        href: result.hash ? txHref(result.hash) : undefined,
        at: now(),
      });
      await checkReaders(number);
    } catch {
      fail("failed");
    } finally {
      if (current()) inflight = false;
    }
  }

  /**
   * The person stops waiting for their wallet. Only possible while it is being asked: the
   * attempt is left behind, so a late approval is never submitted.
   */
  function stopOwner(): void {
    const { mine } = getState();
    if ((mine.kind !== "claiming" && mine.kind !== "revoking") || mine.stage !== "approve") return;
    run += 1;
    inflight = false;
    dispatch({ type: "OWNER_STOPPED", at: now() });
  }

  /**
   * Asks each reader that runs in this prototype whether it still finds the number.
   * Only readers that actually ran are put in state.
   */
  async function checkReaders(e164: string): Promise<void> {
    const ask = async (id: ReaderId, check: () => Promise<Exclude<ReaderStatus, "checking">>) => {
      dispatch({ type: "READER_STARTED", id });
      const status = await check().catch(() => "error" as const);
      dispatch({ type: "READER_RESULT", id, status, at: now() });
    };
    await Promise.all([
      // "This app": the same lookup the app uses, on the server path.
      ask("thisApp", async () => {
        const r = await sdk.resolvePhone(e164, { attesterUrl: config.attesterUrl });
        if (r.status === "found") return "found";
        if (r.status === "none" || r.status === "expired") return "not-found";
        return "error";
      }),
      // "Wallet address lookup": the address service other wallets call (SEP-0002). They
      // send the number in the query string, as the standard defines. The app asks the same
      // service the same question in a POST body, so the number never enters a URL here.
      ask("walletLookup", async () => {
        const res = await shared.fetch(joinUrl(config.bridgeUrl, "/address"), {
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

  return { claim, revoke, stopOwner, checkReaders };
}
