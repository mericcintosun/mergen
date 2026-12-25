/**
 * The person's number: set it up, open it again, keep it for longer, move it to another wallet,
 * turn it off.
 *
 * Steps advance only on real results from the effects. An error keeps what was already done:
 * a wallet that was made stays made, and the next try goes on from there.
 */
import type { Wallet, WalletKind } from "../wallets/types";
import type { Event } from "./events";
import { SAMPLE_E164, freshGuide, freshPay, nothingReceived } from "./initial";
import { hasTabs } from "./selectors";
import { NOT_SENT, claimOf, isChanging, isSending, isTrying, record, tick } from "./shared";
import type { AfterMove, ChangeFailure, Claim, Mine, NumberSource, State } from "./types";

type Setup = Extract<Mine, { kind: "setup" }>;

/** Where a person can ask for a number: when they have none, or cannot say which. */
const CAN_START: ReadonlySet<Mine["kind"]> = new Set(["start", "locked", "recall", "unlinked"]);

/** The wallet a new setup can start with, when there is one already. */
function readyWallet(state: State, how: WalletKind, given: Wallet | undefined): Wallet | null {
  if (given) return given;
  if (how === "passkey" && state.wallets.passkey)
    return { kind: "passkey", ...state.wallets.passkey };
  return null;
}

function startSetup(
  state: State,
  how: WalletKind,
  source: NumberSource,
  wallet: Wallet | null,
): State {
  const guest =
    how === "test" && state.guest.phase === "failed"
      ? { ...state.guest, phase: "idle" as const }
      : state.guest;
  const mine: Setup = {
    kind: "setup",
    how,
    source,
    wallet,
    stage: wallet ? "number" : "wallet",
    number: null,
    proof: null,
    tabs: hasTabs({ ...state, tab: "mine" }),
    error: null,
  };
  return { ...state, tab: "mine", guest, mine, balance: balanceWithout(state) };
}

/**
 * What the screen can say about the money when no number leads anywhere: it is about the wallet
 * made here then. What was read of another one, behind the number before, is nobody's any more.
 */
function balanceWithout(state: State): State["balance"] {
  const behind = claimOf(state.mine)?.record.owner;
  return !behind || behind === state.wallets.passkey?.address ? state.balance : null;
}

function linked(state: State, claim: Claim): State {
  return { ...state, mine: { kind: "linked", claim, problem: null } };
}

export function numberStep(state: State, event: Event): State {
  const { mine } = state;
  switch (event.type) {
    /* ----- set up */
    case "SETUP_STARTED": {
      if (!CAN_START.has(mine.kind) || isChanging(mine)) return state;
      const wallet = readyWallet(state, event.how, event.wallet);
      return startSetup(state, event.how, event.source ?? "demo", wallet);
    }
    case "SETUP_RETRY":
      if (mine.kind !== "setup" || !mine.error) return state;
      return startSetup(state, mine.how, mine.source, mine.wallet);
    case "SETUP_LEFT":
      if (mine.kind !== "setup" || !mine.error) return state;
      return { ...state, mine: { kind: "start" } };
    case "SETUP_STAGE":
      if (mine.kind !== "setup" || mine.error || mine.stage === event.stage) return state;
      // The person can log in only while the app waits for an answer.
      return { ...state, mine: { ...mine, stage: event.stage, proof: null } };
    case "SETUP_WALLET": {
      const { wallet } = event;
      const wallets =
        wallet.kind === "passkey"
          ? { ...state.wallets, passkey: { address: wallet.address } }
          : state.wallets;
      const next = { ...state, wallets };
      return mine.kind === "setup" ? { ...next, mine: { ...mine, wallet } } : next;
    }
    case "SETUP_NUMBER": {
      if (mine.kind !== "setup") return state;
      // The person's own number is known before the proof about it is made.
      const stage = mine.stage === "proof" ? "proof" : "linking";
      return { ...state, mine: { ...mine, number: event.number, proof: null, stage } };
    }
    case "PROOF_ASKED": {
      if (mine.kind !== "setup" && mine.kind !== "keeping") return state;
      const { clientId, nonce, practice = null } = event;
      return { ...state, mine: { ...mine, stage: "number", proof: { clientId, nonce, practice } } };
    }
    case "PRACTICE_NUMBER": {
      // The person may have answered, or left, while it was looked for.
      if (mine.kind !== "setup" || !mine.proof?.practice) return state;
      const practice = { ...mine.proof.practice, number: event.number };
      return { ...state, mine: { ...mine, proof: { ...mine.proof, practice } } };
    }
    case "PROOF_STARTED": {
      if (mine.kind !== "setup" && mine.kind !== "keeping") return state;
      const checking = { stage: "proof" as const, proof: null, checkingSince: event.at };
      return { ...state, mine: { ...mine, ...checking } };
    }
    case "MADE_UP_CHOSEN":
      if (mine.kind !== "setup") return state;
      return { ...state, mine: { ...mine, source: "demo", proof: null } };
    case "LOGIN_CHOSEN":
      // From here on the screen speaks of this login, also on the next try.
      if (mine.kind !== "setup" || mine.source === event.login) return state;
      return { ...state, mine: { ...mine, source: event.login } };
    case "SETUP_DONE": {
      if (mine.kind !== "setup" && mine.kind !== "locked" && mine.kind !== "recall") return state;
      const { number, source, record: info, wallet } = event;
      let next = linked(state, { number, source, record: info, wallet });
      next = { ...next, incoming: nothingReceived(), balance: null };
      // A person's own wallet is the one they will want to pay from.
      if (wallet.kind === "passkey")
        next = { ...next, wallets: { ...next.wallets, source: "passkey" } };
      next = tick(forAnotherNumber(next), "link");
      if (event.restored) return next;
      return record(next, event.at, { kind: "linked", number, href: event.href ?? null });
    }
    case "SETUP_FAILED": {
      if (mine.kind !== "setup") return state;
      const retryUntil = event.retryAfter != null ? event.at + event.retryAfter * 1000 : null;
      const error = { reason: event.reason, retryUntil };
      return { ...state, mine: { ...mine, number: null, proof: null, error } };
    }

    /* ----- open a wallet that was made earlier, here or on another device */
    case "SAVED_WALLET_FOUND":
      if (mine.kind !== "start") return state;
      return { ...state, mine: { kind: "locked", known: true, opening: false, error: null } };
    case "OPEN_REQUESTED":
      if (event.pick && mine.kind === "start")
        return { ...state, mine: { kind: "locked", known: false, opening: true, error: null } };
      if (mine.kind !== "locked" || mine.opening) return state;
      return { ...state, mine: { ...mine, opening: true, error: null } };
    case "OPEN_FAILED":
      if (mine.kind !== "locked") return state;
      return { ...state, mine: { ...mine, opening: false, error: event.reason } };
    case "PEOPLE_READ":
      return { ...state, people: { ...event.people, ...state.people } };
    case "OPEN_SKIPPED":
      return mine.kind === "locked" && !mine.opening
        ? { ...state, mine: { kind: "start" } }
        : state;
    case "OPENED": {
      const wallets = { ...state.wallets, passkey: { address: event.address } };
      const next = { ...state, wallets: { ...wallets, source: "passkey" as const } };
      if (mine.kind !== "locked") return next;
      if (event.lost) return { ...next, mine: { kind: "start", lost: true } };
      if (event.remembered) return { ...next, mine: { kind: "start" } };
      return { ...next, mine: { kind: "recall", checking: false, error: null } };
    }

    /* ----- which number leads to it, when only the person can say */
    case "RECALL_REQUESTED":
      if (mine.kind !== "recall" || mine.checking) return state;
      return { ...state, mine: { kind: "recall", checking: true, error: null } };
    case "RECALL_FAILED":
      if (mine.kind !== "recall") return state;
      return { ...state, mine: { kind: "recall", checking: false, error: event.reason } };

    /* ----- keep it for longer, in the same wallet */
    case "KEEP_REQUESTED":
      if (mine.kind !== "linked" || mine.claim.source === "practice") return state;
      return {
        ...state,
        mine: { kind: "keeping", claim: mine.claim, stage: "linking", proof: null },
      };
    case "KEEP_LEFT":
      return mine.kind === "keeping" ? linked(state, mine.claim) : state;
    case "KEEP_DONE": {
      if (mine.kind !== "keeping") return state;
      const claim = { ...mine.claim, record: event.record };
      const next: State = { ...state, mine: { kind: "linked", claim, problem: null, kept: true } };
      const { number } = claim;
      return record(next, event.at, { kind: "kept", number, href: event.href ?? null });
    }
    case "KEEP_FAILED": {
      if (mine.kind !== "keeping") return state;
      const { reason } = event;
      const retryUntil = event.retryAfter != null ? event.at + event.retryAfter * 1000 : null;
      const problem = { what: "keep" as const, reason, retryUntil };
      return { ...state, mine: { kind: "linked", claim: mine.claim, problem } };
    }

    /* ----- move it to another wallet */
    case "MOVE_REQUESTED":
      // The two payments of the last change get their answers first: they are about that one.
      if (mine.kind !== "linked" || isTrying(state)) return state;
      return {
        ...state,
        mine: { kind: "moving", claim: mine.claim, to: event.to, stage: "wallet", asked: null },
      };
    case "MOVE_DONE": {
      if (mine.kind !== "moving") return state;
      const { number } = mine.claim;
      let next = linked(state, { ...mine.claim, wallet: event.wallet, record: event.record });
      next = { ...tick(next, "move"), balance: null };
      next = { ...next, guide: { ...next.guide, afterMove: trialsFor(next, event.kept) } };
      // As after setting up: the wallet that was made here is the one to pay from.
      if (event.wallet.kind === "passkey")
        next = { ...next, wallets: { ...next.wallets, source: "passkey" } };
      return record(next, event.at, { kind: "moved", number, href: event.href ?? null });
    }

    /* ----- turn it off */
    case "UNLINK_REQUESTED":
      if (mine.kind !== "linked") return state;
      return { ...state, mine: { kind: "unlinking", claim: mine.claim, stage: "linking" } };
    case "UNLINK_DONE": {
      if (mine.kind !== "unlinking") return state;
      const { claim } = mine;
      let next: State = {
        ...state,
        mine: { kind: "unlinked", claim, at: event.unlinkedAt, readers: [] },
      };
      next = tick(next, "unlink");
      // Neither of the two payments can be made to a number that is off.
      next = { ...next, guide: { ...next.guide, afterMove: null } };
      const { number } = claim;
      return record(next, event.at, { kind: "unlinked", number, href: event.href ?? null });
    }

    /* ----- any of these changes */
    case "CHANGE_STAGE":
      // Telegram has been asked only while the app waits for its answer.
      if (mine.kind === "keeping")
        return { ...state, mine: { ...mine, stage: event.stage, proof: null } };
      if (mine.kind === "moving")
        return { ...state, mine: { ...mine, stage: event.stage, asked: event.asked } };
      if (mine.kind === "unlinking" && (event.stage === "approve" || event.stage === "linking"))
        return { ...state, mine: { ...mine, stage: event.stage } };
      return state;
    case "CHANGE_STOPPED":
      if (mine.kind === "setup") {
        const error = { reason: "stopped" as const, retryUntil: null };
        return { ...state, mine: { ...mine, number: null, proof: null, error } };
      }
      return changeFailed(state, "stopped");
    case "CHANGE_FAILED":
      return changeFailed(state, event.reason);

    /* ----- the checks after an unlink */
    case "READER_STARTED": {
      if (mine.kind !== "unlinked") return state;
      const readers = mine.readers.filter((r) => r.id !== event.id);
      return {
        ...state,
        mine: { ...mine, readers: [...readers, { id: event.id, status: "checking" }] },
      };
    }
    case "READER_RESULT": {
      if (mine.kind !== "unlinked") return state;
      const readers = mine.readers.map((r) =>
        r.id === event.id ? { ...r, status: event.status } : r,
      );
      return { ...state, mine: { ...mine, readers } };
    }

    /* ----- the test wallets */
    case "GUEST_STEP":
      return { ...state, guest: { ...state.guest, phase: event.step } };

    /*
     * ----- start over: back to the first screen. Wallets that were opened stay open, and so
     * does the Activity list: what happened in this visit still happened.
     */
    case "START_OVER": {
      if (isSending(state) || isChanging(mine)) return state;
      const source = state.wallets.passkey ? "passkey" : "test";
      return {
        ...state,
        tab: "mine",
        mine: { kind: "start" },
        pay: freshPay(SAMPLE_E164, "sample", state.pay.seq, state.pay.currency),
        wallets: {
          ...state.wallets,
          source,
          connected: null,
          search: { status: "idle" },
          ask: { status: "idle" },
        },
        guide: freshGuide(),
        incoming: nothingReceived(),
        balance: balanceWithout(state),
      };
    }
    default:
      return state;
  }
}

/**
 * The two payments after a change of wallets belong to the number that was moved. With another
 * number, somebody who has not seen them yet needs a change of wallets first. In the same way the
 * last step needs a number that is off.
 */
function forAnotherNumber(state: State): State {
  const { guide } = state;
  const done = {
    ...guide.done,
    move: guide.done.move && guide.done.again,
    unlink: guide.done.unlink && guide.done.blocked,
  };
  return { ...state, guide: { ...guide, done, afterMove: null } };
}

/** What the next step of the guide can show now. Nothing when the person has seen it. */
function trialsFor({ guide }: State, kept = false): AfterMove | null {
  if (guide.done.again) return null;
  return { old: kept ? NOT_SENT : null, fresh: NOT_SENT };
}

/** A change that did not happen: the number is as it was, and the screen says why. */
function changeFailed(state: State, reason: ChangeFailure): State {
  const { mine } = state;
  switch (mine.kind) {
    case "keeping": {
      const problem = { what: "keep" as const, reason, retryUntil: null };
      return { ...state, mine: { kind: "linked", claim: mine.claim, problem } };
    }
    case "moving":
    case "unlinking": {
      const what = mine.kind === "moving" ? "move" : "unlink";
      return { ...state, mine: { kind: "linked", claim: mine.claim, problem: { what, reason } } };
    }
    default:
      return state;
  }
}
