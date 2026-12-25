/**
 * The person's number: set it up, open it again, keep it for longer, move it to another wallet,
 * turn it off.
 *
 * Every change is the owner's own transaction on Stellar's test network. Somebody has to vouch
 * for a number each time it is linked, so also when the link is to last longer; nobody but the
 * owner takes part in a move or an unlink.
 *
 * - A made-up number: our number service vouches for it with its key.
 * - The person's own number: a contract on Stellar does. The person logs in with Telegram, this
 *   device makes a proof about the answer that Telegram has signed, and the contract checks
 *   both. No service of ours is told the number or can vouch for one, so when this device
 *   cannot make the proof, nothing else can do it for the person.
 * - A practice number: the same as one's own from the login on, with a login that signs with a
 *   key everybody knows, and a contract of its own whose word counts for those numbers alone.
 */
import {
  toRecordView,
  vouchingFor,
  type ClaimResult,
  type MakeProof,
  type RevokeResult,
} from "@mergenpay/sdk";
import { isDemoNumber, type RecordView } from "@mergenpay/core";
import {
  claimOf,
  type ChangeFailure,
  type KeepFailure,
  type Login,
  type NumberSource,
  type ReaderId,
  type ReaderStatus,
  type SetupFailure,
  type SetupStage,
} from "../machine";
import {
  isSmartAddress,
  type ApprovingWallet,
  type Wallet,
  type WalletKind,
} from "../wallets/types";
import type { AfterMoveEffects, Kept } from "./after-move";
import { joinUrl, LINK_NEEDS_XLM, type Shared } from "./context";
import type { Holder, HolderOf } from "./holder";
import type { LookupEffects } from "./lookup";
import type { SmartEffects } from "./smart";
import type { WalletEffects } from "./wallets";

const READER_TIMEOUT_MS = 8_000;
/** How long the first figure of a new wallet waits for its test dollars. */
export const SETTLE_TIMEOUT_MS = 30_000;

/**
 * A link that was sent and never confirmed, kept in memory only. It may have worked, so the
 * next try looks it up before it asks for another number. Otherwise the first number could
 * stay linked with nobody able to unlink it.
 */
interface Unconfirmed {
  owner: string;
  number: string;
  source: NumberSource;
  identifier: string;
  hash: string;
}
let unconfirmed: Unconfirmed | null = null;

/** What linking came to: the SDK's answer, or a failure that this file tells apart from it. */
type Linked = ClaimResult | { ok: false; error: "name_too_long" | "no_prover" };

/** The SDK's reason in the words the screen has. */
function setupFailure(error: Extract<Linked, { ok: false }>["error"]): SetupFailure {
  switch (error) {
    case "pool_exhausted":
    case "rate_limited":
    case "bad_signature":
    case "taken":
    case "not_proven":
    case "not_a_phone":
    case "no_proof":
    case "no_prover":
    case "name_too_long":
      return error;
    case "low_reserve":
      return "low_funds";
    case "timeout":
      return "unconfirmed";
    default:
      return "unavailable";
  }
}

/** What the person's login has answered, and which login that was. */
interface LoginAnswer {
  idToken: string;
  login: Login;
}

/**
 * Why there is no proof. The SDK reports every failed one as "no_proof", which the screen reads
 * as "this device cannot do it". Two of the reasons are others, and packages/telegram-proof says
 * them in these words: Telegram's answer does not fit (`proofInputs`, before anything starts), and
 * no other device gets further with it. Or the prover never came, and trying again is what helps.
 */
export function noProof(error: unknown): "name_too_long" | "no_prover" | "no_proof" {
  const says = error instanceof Error ? error.message : "";
  if (says.startsWith("Telegram's answer is too long")) return "name_too_long";
  return says.startsWith("The prover did not arrive") ? "no_prover" : "no_proof";
}

const noAnswer = (): ClaimResult => ({ ok: false, error: "unavailable" });
const waitOf = (result: Extract<Linked, { ok: false }>): number | null =>
  "retryAfter" in result ? (result.retryAfter ?? null) : null;

/** The same, with the secret that belongs to the question. */
interface Answer extends LoginAnswer {
  salt: Uint8Array;
}

/**
 * What the directory on Stellar says about a number and one wallet. "ended": it led there, and
 * nobody can pay it until the owner links it again.
 */
type Found =
  | { state: "yes" | "ended"; record: RecordView }
  | { state: "no" }
  /** Stellar could not be asked. */
  | { state: "unknown" };

/** Who links a number, and whether the person is still here. */
interface Linking {
  holder: Holder;
  wallet: Wallet;
  current: () => boolean;
  onStage: (stage: SetupStage) => void;
}

export function createNumberEffects(
  shared: Shared,
  deps: {
    ensureGuestKeys: () => Promise<boolean>;
    ensureSecondOwner: () => Promise<boolean>;
    wallets: WalletEffects;
    smart: SmartEffects;
    holderOf: HolderOf;
    lookup: LookupEffects;
    /** Has our test wallet approve a payment for the wallet that the number is about to leave. */
    keepOne: AfterMoveEffects["keepOne"];
    /** The change has worked, with this payment for the wallet before it. */
    take: AfterMoveEffects["take"];
  },
) {
  const { dispatch, getState, config, sdk, now, horizon, txHref, faucet, passkeys, place } = shared;
  const { ensureGuestKeys, ensureSecondOwner, wallets, smart, holderOf, lookup, keepOne, take } =
    deps;
  /** Whose word counts for this number. */
  const attesterOf = (number: string) => vouchingFor(number, config.directory).attester;
  /** Where a number comes from, when only the number is known. */
  const sourceOf = (number: string): NumberSource => {
    if (attesterOf(number) === config.directory.practice?.contractId) return "practice";
    return isDemoNumber(number) ? "demo" : "telegram";
  };
  let inflight = false;
  /** Counts attempts, so that an answer to one the person has left is dropped. */
  let run = 0;
  /** A wallet that was made in this visit and has had no test dollars yet. */
  let fresh: string | null = null;
  /**
   * That wallet, until its test dollars are settled. Its balance is not shown before: the
   * figure would move a moment later, for a reason the person did not cause.
   */
  let unsettled: string | null = null;
  /**
   * That wallet, until the faucet has said that its account is there. Stellar has no account
   * for it before, so asking for one would only answer "not found".
   */
  let unfunded: string | null = null;
  /** Waits for the person to show that a number is theirs. */
  let onProof: ((answer: LoginAnswer | null) => void) | null = null;
  /** Waits for the press after which the wallet can be asked. */
  let onPress: (() => void) | null = null;
  /** What makes the proof, while somebody links a number of their own. */
  let proving: { make: MakeProof; close: () => void } | null = null;

  /** Runs one change at a time. `work` gets a way to ask whether the person is still here. */
  async function alone(work: (current: () => boolean) => Promise<void>): Promise<void> {
    if (inflight) return;
    inflight = true;
    const mine = ++run;
    try {
      await work(() => mine === run);
    } finally {
      if (mine === run) inflight = false;
    }
  }

  /* ---------------------------------------------------------------- wallets */

  /**
   * Makes sure there is a wallet of this kind, and not the one that the number is `leaving`. The
   * reason when there is none.
   */
  async function provide(
    how: WalletKind,
    given: Wallet | null,
    onStage: (stage: SetupStage) => void,
    leaving?: Wallet,
  ): Promise<{ wallet: Wallet } | { reason: SetupFailure }> {
    if (given) return { wallet: given };
    if (how === "test") {
      const second = leaving?.kind === "test" && !leaving.second;
      const wallet: Wallet = second ? { kind: "test", second } : { kind: "test" };
      const ready = await (second ? ensureSecondOwner() : ensureGuestKeys());
      return ready ? { wallet } : { reason: "no_money" };
    }
    if (how === "own") return { reason: "no_answer" };
    const known = getState().wallets.passkey;
    if (known) return { wallet: { kind: "passkey", ...known } };
    const made = await passkeys.make((creation) => {
      // The passkey has said its part. From here on the person only waits, for longer than with
      // the other kind of wallet.
      onStage("making");
      return smart.create(creation);
    });
    if (!made.ok) return { reason: `passkey_${made.reason}` };
    const wallet: Wallet = { kind: "passkey", address: made.value.address };
    fresh = wallet.address;
    unsettled = wallet.address;
    unfunded = wallet.address;
    dispatch({ type: "SETUP_WALLET", wallet });
    // Test money for a smart wallet, now that it is there and known to be this person's: also
    // when it was created by an earlier try whose answer was lost.
    if (isSmartAddress(wallet.address)) {
      onStage("making");
      await smart.giveMoney(wallet.address);
    }
    return { wallet };
  }

  /** Whether the wallet can pay for a link. It gets free test money when it is new. */
  async function withMoney(
    wallet: ApprovingWallet,
    onStage: (stage: SetupStage) => void,
  ): Promise<"wrong_network" | "low_funds" | "no_money" | null> {
    // Our test wallet pays for what a smart wallet does.
    if (isSmartAddress(wallet.address)) return null;
    if (await wallets.onAnotherNetwork(wallet)) return "wrong_network";
    const account = wallet.address;
    // A wallet made here goes to the faucet first: before that there is nothing to ask about.
    if (account !== unfunded) {
      const funds = await sdk.checkPayerFunds({
        horizon: horizon(),
        account,
        amount: LINK_NEEDS_XLM,
      });
      if (funds === "ok") return null;
      if (funds === "not_enough") return "low_funds";
    }
    onStage("money");
    if (!(await sdk.fundAccount({ ...faucet, address: account }))) return "no_money";
    if (unfunded === account) unfunded = null;
    return null;
  }

  /* ----------------------------------------------------------------- set up */

  /**
   * Whether the directory on Stellar has this owner's record of the number right now. Only the
   * word that counts today is asked for, whatever was remembered: we used to vouch for people's
   * own numbers ourselves, and a link from then does not count any more.
   */
  async function linkedOnStellar(
    { number, identifier }: { number: string; identifier: string },
    owner: string,
  ): Promise<Found> {
    try {
      const attester = attesterOf(number);
      const asked = { ...config.directory, attester, includeEnded: true };
      const read = await sdk.readDirectory(identifier, asked);
      if (read.status === "unavailable") return { state: "unknown" };
      const ended = read.status === "expired";
      const record = ended ? read.was : read.status === "found" ? read.record : undefined;
      if (record?.owner !== owner) return { state: "no" };
      const view = toRecordView(identifier, record, attester);
      return { state: ended ? "ended" : "yes", record: view };
    } catch {
      return { state: "unknown" };
    }
  }

  /**
   * Fetches what makes the proof, as soon as the person has chosen their own number: it is
   * large, and should be there when they come back from Telegram.
   */
  function startProver(): { make: MakeProof; close: () => void } {
    // When it does not arrive, the proof says so, in the words of the prover itself.
    const coming = shared.loadProver().catch((cause: unknown) => {
      throw new Error("The prover did not arrive.", { cause });
    });
    coming.then((prover) => prover.prepare()).catch(() => undefined);
    return {
      make: async (request) => (await coming).prove(request),
      close: () => void coming.then((prover) => prover.close()).catch(() => undefined),
    };
  }

  /**
   * Waits for the person to log in with Telegram, or with the practice login where they may take
   * it. Null when they would rather not, and "unavailable" where no contract vouches for real
   * numbers: then nobody offers this either.
   *
   * The question is there at once, with nothing awaited before it. "Keep it longer" opens
   * Telegram's window with it, and a browser allows that only within the press itself.
   */
  async function proven(
    owner: string,
    { practising = false } = {},
  ): Promise<Answer | null | "unavailable"> {
    const asked = { ...place, owner };
    const telegram = sdk.startNumberProof(asked);
    if (!telegram) return "unavailable";
    // Each contract takes only what was signed for it, so each login has a question of its own.
    const practice = practising ? sdk.startNumberProof({ ...asked, practice: true }) : null;
    const answer = await new Promise<LoginAnswer | null>((resolve) => {
      onProof = resolve;
      // The salts never enter the state: with one, the number could be guessed from what is
      // public.
      const { clientId, nonce } = telegram;
      dispatch({
        type: "PROOF_ASKED",
        clientId,
        nonce,
        practice: practice && { clientId: practice.clientId, nonce: practice.nonce },
      });
      // Looked for while the person reads, so that nothing waits for it.
      if (practice) void suggestPracticeNumber();
    });
    onProof = null;
    if (!answer) return null;
    const started = answer.login === "practice" ? practice : telegram;
    return started ? { ...answer, salt: started.salt } : "unavailable";
  }

  /** Has the practice login start with a number that nobody uses. */
  async function suggestPracticeNumber(): Promise<void> {
    const number = await lookup.freePracticeNumber();
    if (number) dispatch({ type: "PRACTICE_NUMBER", number });
  }

  /**
   * A wallet that is made here closes again after a short while, and logging in with Telegram
   * takes longer. Then it asks for the passkey once more. Some browsers show that prompt only
   * right after a press, so this waits for one. False once the person has left.
   */
  async function pressed({ wallet, current, onStage }: Linking): Promise<boolean> {
    if (wallet.kind !== "passkey" || !passkeys.asks()) return true;
    await new Promise<void>((resolve) => {
      onPress = resolve;
      onStage("confirm");
    });
    onPress = null;
    return current();
  }

  /** Links the number that the login has named. This device makes the proof of it. */
  async function linkProven(
    answer: Answer,
    prover: { make: MakeProof },
    linking: Linking,
    onNumber?: (number: string) => void,
  ): Promise<Linked> {
    const { holder, current, onStage } = linking;
    let why: ReturnType<typeof noProof> = "no_proof";
    if (current()) dispatch({ type: "PROOF_STARTED", at: now() });
    const makeProof: MakeProof = async (request) => {
      // Whoever has left needs no proof, and asking for one would start the prover again.
      if (!current()) throw new Error("left");
      const made = await prover.make(request).catch((error: unknown) => {
        why = noProof(error);
        throw error;
      });
      if (!current() || !(await pressed(linking))) throw new Error("left");
      onStage("linking");
      return made;
    };
    const { idToken, login, salt } = answer;
    const practice = login === "practice";
    // Until a link ends, only its wallet can turn the number off. A test wallet is gone with this
    // page, so a day is all it gets: then the person can link their number again.
    const days = linking.wallet.kind === "test" ? 1 : undefined;
    const result = await sdk
      .claimProvenNumber({
        ...place,
        owner: holder.owner,
        idToken,
        salt,
        practice,
        days,
        makeProof,
        onNumber,
      })
      .catch(noAnswer);
    return !result.ok && result.error === "no_proof" && why !== "no_proof"
      ? { ok: false, error: why }
      : result;
  }

  /** Makes or takes a wallet, gets a number and links the two. */
  const setUp = () =>
    alone(async (current) => {
      const { mine } = getState();
      if (mine.kind !== "setup") return;
      const fail = (reason: SetupFailure, retryAfter: number | null = null) => {
        if (!current()) return;
        dispatch({ type: "SETUP_FAILED", reason, retryAfter, at: now() });
        showAsItIs();
      };
      const onStage = (stage: SetupStage) => {
        if (current()) dispatch({ type: "SETUP_STAGE", stage });
      };
      const prover = mine.source === "demo" ? null : startProver();
      proving = prover;
      try {
        const provided = await provide(mine.how, mine.wallet, onStage);
        if (!current()) return;
        if ("reason" in provided) return fail(provided.reason);
        const { wallet } = provided;
        dispatch({ type: "SETUP_WALLET", wallet });
        if (wallet.kind !== "test") {
          const problem = await withMoney(wallet, onStage);
          if (problem) return fail(problem);
          if (!current()) return;
        }
        onStage("number");
        const holder = await holderOf(wallet, { current, onStage });
        if (!current()) return;
        if (!holder) return fail("no_money");

        const finish = (
          number: string,
          source: NumberSource,
          record: RecordView,
          hash?: string,
        ) => {
          if (!current()) return;
          const href = hash ? txHref(hash) : undefined;
          dispatch({ type: "SETUP_DONE", number, source, record, wallet, href, at: now() });
          remember();
          shared.turn.take(() => addDollars(wallet));
        };

        // An earlier try that was never confirmed comes first: that number may be ours already.
        const earlier = unconfirmed;
        if (earlier && earlier.owner === holder.address) {
          const answer = await linkedOnStellar(earlier, earlier.owner);
          if (!current()) return;
          if (answer.state === "unknown") return fail("unconfirmed");
          unconfirmed = null;
          if (answer.state === "yes")
            return finish(earlier.number, earlier.source, answer.record, earlier.hash);
        }

        const answer = prover ? await proven(holder.address, { practising: true }) : null;
        if (!current()) return;
        if (answer === "unavailable") return fail("unavailable");
        const source: NumberSource = answer?.login ?? "demo";
        const onNumber = (number: string) => {
          if (current()) dispatch({ type: "SETUP_NUMBER", number });
        };
        let result: Linked;
        if (prover && answer) {
          dispatch({ type: "LOGIN_CHOSEN", login: answer.login });
          result = await linkProven(answer, prover, { holder, wallet, current, onStage }, onNumber);
        } else {
          // Asked for their own number, they took a made-up one after all.
          if (prover) dispatch({ type: "MADE_UP_CHOSEN" });
          prover?.close();
          const { owner } = holder;
          result = await sdk.claimDemoNumber({ ...place, owner, onNumber }).catch(noAnswer);
        }
        if (!result.ok && result.error === "timeout") {
          const { number, identifier, hash } = result;
          unconfirmed = { owner: holder.address, number, source, identifier, hash };
        }
        if (!current()) return;
        if (result.ok) return finish(result.number, source, result.record, result.hash);
        fail(holder.refusal() ?? setupFailure(result.error), waitOf(result));
      } catch {
        fail("unavailable");
      } finally {
        prover?.close();
        if (proving === prover) proving = null;
      }
    });

  /** What the login said about the number, or null to go on without its answer. */
  function answerProof(idToken: string | null, login: Login = "telegram"): void {
    onProof?.(idToken === null ? null : { idToken, login });
  }

  /**
   * The person pressed, so the wallet can ask for the passkey now. False when it did not open:
   * nothing is lost by that, and they can press again.
   */
  async function confirmLink(): Promise<boolean> {
    if (!onPress) return true;
    if ((await passkeys.unlock()) !== null) return false;
    onPress?.();
    return true;
  }

  /**
   * A new wallet starts with test XLM only. Some of it is changed into test dollars, right
   * after the link or the move, while the wallet is still open and no second fingerprint is
   * needed. Once for each wallet. When it does not work the wallet simply has no dollars.
   */
  async function addDollars(wallet: Wallet): Promise<void> {
    if (wallet.kind !== "passkey" || wallet.address !== fresh) return;
    fresh = null;
    const account = wallet.address;
    unsettled = account;
    // A trade that never answers must not leave the card empty: then it shows what is there.
    const patience = setTimeout(() => {
      if (unsettled !== account) return;
      unsettled = null;
      void readBalance();
    }, SETTLE_TIMEOUT_MS);
    const dollars = config.pay.assets.find((asset) => asset.code === "USDC");
    try {
      if (!dollars) {
        // There are no test dollars here: the wallet keeps its XLM.
      } else if (isSmartAddress(account)) {
        // It would have to ask for the fingerprint to trade, so it gets some of ours.
        if (getState().guest.dollars) await smart.giveDollars(account);
      } else {
        const tx = await sdk.prepareTestDollars({ horizon: horizon(), account, dollars });
        if (tx && (await passkeys.sign(tx)) === null) await sdk.submitPayment(horizon(), tx);
      }
    } catch {
      // Nobody is selling test dollars right now.
    } finally {
      // Settled, whether it worked or not: what is read from here on is shown.
      clearTimeout(patience);
      if (unsettled === account) unsettled = null;
    }
    void readBalance();
  }

  /* ------------------------------------------------------------- come back */

  /** Seals what the wallet made here should still know the next time it is opened. */
  function remember(): void {
    const { mine, wallets: ours, people } = getState();
    // Asked which number is theirs, the person has not said yet. A note would say "none", and
    // then nothing asks them again.
    if (!ours.passkey || mine.kind === "recall") return;
    // People pay from the other tab while their number is being changed. Until that is done it
    // is the number they have, and it stays in the note.
    const claim = mine.kind === "unlinked" ? null : claimOf(mine);
    const number =
      claim?.wallet.kind === "passkey"
        ? { e164: claim.number, identifier: claim.record.identifier, source: claim.source }
        : null;
    // Losing this note costs the person one look-up of their own number, not the wallet.
    void passkeys.remember({ number, people }).catch(() => undefined);
  }

  /** The number is there again, with the wallet that has just been opened. */
  function foundAgain(
    address: string,
    { number, source, record }: { number: string; source: NumberSource; record: RecordView },
  ): void {
    const wallet: Wallet = { kind: "passkey", address };
    // Opened by hand before it had its test dollars: none are on their way, so nothing waits.
    if (fresh === address) unsettled = null;
    dispatch({ type: "SETUP_WALLET", wallet });
    const restored = { number, source, record, wallet, restored: true, at: now() };
    dispatch({ type: "SETUP_DONE", ...restored });
  }

  /**
   * Opens the wallet that was made on this device, or one that the person picks, and reads its
   * number back from Stellar.
   */
  const open = () =>
    alone(async (current) => {
      const { mine } = getState();
      if (mine.kind !== "locked") return;
      const opened = await passkeys.open({ pick: !mine.known });
      if (!current()) return;
      if (!opened.ok) return dispatch({ type: "OPEN_FAILED", reason: opened.reason });
      const { address, note } = opened.value;
      // Another device, or a browser that has cleared its storage: the person has to say.
      if (!note) return dispatch({ type: "OPENED", address, remembered: false });
      dispatch({ type: "PEOPLE_READ", people: note.people });
      const nothing = { type: "OPENED", address, remembered: true } as const;
      if (!note.number) return dispatch(nothing);
      const { identifier, e164, source } = note.number;
      const answer = await linkedOnStellar({ number: e164, identifier }, address);
      if (!current()) return;
      if (answer.state === "unknown") return dispatch({ type: "OPEN_FAILED", reason: "failed" });
      // It was turned off or moved from somewhere else, somebody else has it by now, or the word
      // for it does not count any more: the wallet is there, and the person can link a number.
      if (answer.state === "no") return dispatch({ ...nothing, lost: true });
      // Also after the end of the link: the number is shown then, with a way to link it again.
      foundAgain(address, { number: e164, source, record: answer.record });
    });

  /**
   * The person types the number that leads to the wallet they have opened. It counts only when
   * the directory on Stellar says that it does, or that it did until the link ended.
   */
  const recall = (number: string) =>
    alone(async (current) => {
      const { mine, wallets: ours } = getState();
      if (mine.kind !== "recall" || !ours.passkey) return;
      const { address } = ours.passkey;
      const answer = await sdk
        .resolvePhone(number, { ...place, includeEnded: true })
        .catch(() => null);
      if (!current()) return;
      const ended = answer?.status === "expired";
      const record = ended ? answer.was : answer?.status === "found" ? answer.record : undefined;
      if (record?.owner === address) {
        foundAgain(address, { number, source: sourceOf(number), record });
        return remember();
      }
      const asked = answer && answer.status !== "unavailable" && answer.status !== "rate_limited";
      dispatch({ type: "RECALL_FAILED", reason: asked ? "elsewhere" : "failed" });
    });

  /* --------------------------------------------------------- keep it longer */

  /**
   * Links the number once more to the wallet it leads to, so that the link lasts longer. For the
   * same wallet the directory keeps the person's mark: the pictures stay, and so does every
   * payment that repeats. It also works after the link has ended, while nobody else has the
   * number.
   *
   * A person's own number is shown to be theirs again, because numbers change hands.
   */
  const keep = () =>
    alone(async (current) => {
      const { mine } = getState();
      if (mine.kind !== "keeping") return;
      const { number, source, wallet, record } = mine.claim;
      const fail = (reason: KeepFailure, retryAfter: number | null = null) => {
        if (current()) dispatch({ type: "KEEP_FAILED", reason, retryAfter, at: now() });
      };
      const onStage = (stage: SetupStage) => {
        if (current()) dispatch({ type: "CHANGE_STAGE", stage, asked: wallet });
      };
      const done = (longer: RecordView, hash?: string) =>
        dispatch({
          type: "KEEP_DONE",
          record: longer,
          href: hash ? txHref(hash) : undefined,
          at: now(),
        });
      const prover = source === "telegram" ? startProver() : null;
      proving = prover;
      try {
        // Nothing is awaited before this: Telegram's window opens in the same press (proven).
        const answer = prover ? await proven(record.owner) : null;
        if (!current()) return;
        if (answer === "unavailable") return fail("failed");
        if (prover && !answer) return dispatch({ type: "KEEP_LEFT" });
        // Somebody with two accounts at Telegram may have used the other one. This is about the
        // number on the card, so nothing is linked then.
        const named = answer && sdk.numberInToken(answer.idToken);
        if (named && named !== number) return fail("other_number");

        onStage("linking");
        if (wallet.kind !== "test") {
          const problem = await withMoney(wallet, onStage);
          if (problem) return fail(problem);
          if (!current()) return;
        }
        const holder = await holderOf(wallet, { current, onStage });
        if (!current()) return;
        if (!holder) return fail("failed");
        await shared.turn.wait();
        if (!current()) return;
        const { owner } = holder;
        const result: Linked =
          prover && answer
            ? await linkProven(answer, prover, { holder, wallet, current, onStage })
            : await sdk.claimDemoNumber({ ...place, owner, number }).catch(noAnswer);
        if (!current()) return;
        if (result.ok) return done(result.record, result.hash);
        if (result.error === "timeout") {
          // Sent, and the answer never came. The end of the link says whether it worked.
          const read = await linkedOnStellar(result, holder.address);
          if (!current()) return;
          const longer =
            read.state === "yes" &&
            Date.parse(read.record.expiresAt) > Date.parse(record.expiresAt);
          return longer ? done(read.record, result.hash) : fail("unknown");
        }
        fail(holder.refusal() ?? keepFailure(result.error), waitOf(result));
      } catch {
        fail("failed");
      } finally {
        prover?.close();
        if (proving === prover) proving = null;
      }
    });

  /* ------------------------------------------------------------------ move */

  /** Moves the number to another of the person's wallets. Both wallets approve it. */
  const move = (how: WalletKind) =>
    alone(async (current) => {
      const { mine } = getState();
      if (mine.kind !== "moving") return;
      const { claim, to } = mine;
      const fail = (reason: ChangeFailure) => {
        if (!current()) return;
        dispatch({ type: "CHANGE_FAILED", reason });
        showAsItIs();
      };
      /** Both wallets approve a move, so the screen has to say which one is being asked. */
      const stageOf = (asked: Wallet | null) => (stage: SetupStage) => {
        if (current()) dispatch({ type: "CHANGE_STAGE", stage, asked });
      };
      const onStage = stageOf(null);
      // Nothing waits for it here: a wallet can be made only right after the press.
      const approved = keepOne(claim);
      try {
        const provided = await provide(how, to, onStage, claim.wallet);
        if (!current()) return;
        if ("reason" in provided) return fail(changeReason(provided.reason));
        const { wallet } = provided;
        if (wallet.kind !== "test") {
          const problem = await withMoney(wallet, onStage);
          if (problem) return fail(problem);
          if (!current()) return;
        }
        onStage("linking");
        const from = await holderOf(claim.wallet, { current, onStage: stageOf(claim.wallet) });
        const target = await holderOf(wallet, { current, onStage: stageOf(wallet) });
        if (!current()) return;
        if (!from || !target) return fail("failed");
        const { number, record } = claim;
        const { identifier, attester } = record;
        await shared.turn.wait();
        // Approved before the change is sent, or it does not count.
        const kept = await approved();
        if (!current()) return;
        const moved = await sdk
          .moveNumber({ ...place, identifier, attester, from: from.owner, to: target.owner })
          .catch(() => ({ ok: false as const, error: "unavailable" as const }));
        if (!current()) return;
        if (moved.ok) return done(wallet, moved.record, kept, moved.hash);
        const refusal = from.refusal() ?? target.refusal();
        if (refusal) return fail(refusal);
        if (moved.error === "timeout" || moved.error === "not_found") {
          // Sent, and the answer never came; or an earlier try did work after all, so that the
          // number is not where it was. The directory says which.
          const answer = await linkedOnStellar({ number, identifier }, target.address);
          if (!current()) return;
          if (answer.state === "yes")
            return done(wallet, answer.record, kept, "hash" in moved ? moved.hash : undefined);
          return fail(answer.state === "unknown" ? "unknown" : "failed");
        }
        fail(moved.error === "low_reserve" ? "low_funds" : "failed");
      } catch {
        fail("failed");
      }

      function done(wallet: Wallet, record: RecordView, kept: Kept | null, hash?: string): void {
        const href = hash ? txHref(hash) : undefined;
        take(kept);
        dispatch({ type: "MOVE_DONE", wallet, record, href, kept: kept !== null, at: now() });
        remember();
        shared.turn.take(() => addDollars(wallet));
      }
    });

  /* -------------------------------------------------------------- turn off */

  /** Unlinks, then asks every reader whether it still finds the number. */
  async function unlink(): Promise<void> {
    const { mine } = getState();
    await turnOff();
    // After the change itself: a new number can be asked for while the readers still answer.
    if (mine.kind === "unlinking" && getState().mine.kind === "unlinked")
      await checkReaders(mine.claim.number);
  }

  const turnOff = () =>
    alone(async (current) => {
      const { mine } = getState();
      if (mine.kind !== "unlinking") return;
      const { number, wallet, record } = mine.claim;
      const { identifier, attester } = record;
      const fail = (reason: ChangeFailure) => {
        if (current()) dispatch({ type: "CHANGE_FAILED", reason });
      };
      try {
        const onStage = (stage: SetupStage) => {
          if (current()) dispatch({ type: "CHANGE_STAGE", stage, asked: wallet });
        };
        const holder = await holderOf(wallet, { current, onStage });
        if (!holder) return fail("failed");
        if (wallet.kind === "own" && (await wallets.onAnotherNetwork(wallet)))
          return fail("wrong_network");
        if (!current()) return;

        await shared.turn.wait();
        if (!current()) return;
        let result = await sdk
          .revokeDemoNumber({ ...place, owner: holder.owner, identifier, attester })
          .catch((): RevokeResult => ({ ok: false, error: "unavailable" }));
        if (!current()) return;
        const refusal = holder.refusal();
        if (refusal) return fail(refusal);

        if (!result.ok && result.error === "timeout") {
          const { hash } = result;
          const answer = await linkedOnStellar({ number, identifier }, holder.address);
          if (answer.state === "unknown") return fail("unknown");
          if (answer.state === "yes") return fail("failed");
          result = { ok: true, revokedAt: new Date(now()).toISOString(), hash };
        } else if (!result.ok && result.error === "not_found") {
          // Nothing is linked any more: an earlier try went through, or the link had ended.
          result = { ok: true, revokedAt: new Date(now()).toISOString() };
        }
        if (!result.ok) return fail("failed");
        dispatch({
          type: "UNLINK_DONE",
          unlinkedAt: result.revokedAt,
          href: result.hash ? txHref(result.hash) : undefined,
          at: now(),
        });
        remember();
      } catch {
        fail("failed");
      }
    });

  /**
   * The person stops waiting: for their wallet, while it is being asked, or for the proof. The
   * attempt is left behind, so a late approval is never submitted.
   */
  function stopChange(): void {
    const { mine } = getState();
    if (!("stage" in mine) || !STOPPABLE.has(mine.stage)) return;
    run += 1;
    inflight = false;
    proving?.close();
    onPress?.();
    dispatch({ type: "CHANGE_STOPPED" });
    showAsItIs();
  }

  /**
   * Asks each reader that runs in this app whether it still finds the number.
   * Only readers that actually ran are put in state.
   *
   * Both of them are told the number. That is fine for a made-up one. A person's own number is
   * looked up the way everybody else's is, so that no service of ours learns it here either.
   */
  async function checkReaders(e164: string): Promise<void> {
    const madeUp = isDemoNumber(e164);
    const ask = async (id: ReaderId, check: () => Promise<Exclude<ReaderStatus, "checking">>) => {
      dispatch({ type: "READER_STARTED", id });
      const status = await check().catch(() => "error" as const);
      dispatch({ type: "READER_RESULT", id, status });
    };
    // "This app": the same lookup the app uses. For a made-up number on the server path.
    const thisApp = ask("thisApp", async () => {
      const r = await sdk.resolvePhone(e164, madeUp ? { attesterUrl: config.attesterUrl } : place);
      if (r.status === "found") return "found";
      if (r.status === "none" || r.status === "expired") return "not-found";
      return "error";
    });
    if (!madeUp) return thisApp;
    await Promise.all([
      thisApp,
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
        // A number nobody has linked: { "linked": false } with a 200, or a 404 from older hosts.
        if (res.status === 404) return "not-found";
        if (res.status === 200) {
          const body: unknown = await res.json().catch(() => null);
          const answer =
            typeof body === "object" && body !== null ? (body as { linked?: unknown }) : {};
          return answer.linked === false ? "not-found" : "found";
        }
        return "error";
      }),
    ]);
  }

  /* --------------------------------------------------------------- balance */

  /**
   * The wallet whose money the screen shows: the one the number leads to, or the one opened here.
   * While the number is off it is the wallet it led to last: the one that the screen names. Null
   * for a wallet made here until its test dollars are settled (addDollars).
   */
  function shownWallet(): string | null {
    const { mine, wallets: ours } = getState();
    const account = claimOf(mine)?.record.owner ?? ours.passkey?.address ?? null;
    return account === unsettled ? null : account;
  }

  /** Reads what is in it. */
  async function readBalance(): Promise<void> {
    const account = shownWallet();
    if (!account) return;
    // The number may have gone to another wallet meanwhile, and that one is read by itself.
    const isStillShown = () => shownWallet() === account;
    if (isSmartAddress(account)) {
      const balance = await smart.balance(account).catch(() => null);
      if (balance && isStillShown()) dispatch({ type: "BALANCE_READ", balance });
      return;
    }
    const read = await sdk
      .readBalances({ horizon: horizon(), account, assets: config.pay.assets })
      .catch(() => undefined);
    if (read === undefined || !isStillShown()) return;
    // Stellar does not know the account. For one that got no test money yet that is no surprise,
    // and there is nothing in it. For any other a server may be a moment behind.
    const none = account === unfunded ? { USDC: 0, XLM: 0 } : null;
    const balance = read ? { USDC: Number(read.USDC ?? 0), XLM: Number(read.XLM ?? 0) } : none;
    dispatch({ type: "BALANCE_READ", balance });
  }

  /**
   * A wallet was made and nothing was linked to it, so no test dollars are on their way. What is
   * in it is shown as it is, until a later try works. It is read after every try: test money may
   * have come to it since the last one.
   */
  function showAsItIs(): void {
    if (!fresh) return;
    unsettled = null;
    if (shownWallet() === fresh) void readBalance();
  }

  return {
    setUp,
    answerProof,
    confirmLink,
    open,
    recall,
    keep,
    move,
    unlink,
    stopChange,
    checkReaders,
    remember,
    readBalance,
  };
}

/** Where the person can stop waiting. Anywhere else a change is on its way, or needs a second. */
const STOPPABLE: ReadonlySet<SetupStage> = new Set(["proof", "confirm", "approve"]);

/** The reasons that only linking has. Everything else is said in one sentence. */
function keepFailure(error: Extract<Linked, { ok: false }>["error"]): KeepFailure {
  const reason = setupFailure(error);
  switch (reason) {
    case "taken":
    case "not_proven":
    case "no_proof":
    case "no_prover":
    case "name_too_long":
    case "rate_limited":
    case "low_funds":
      return reason;
    default:
      return "failed";
  }
}

/** A move says less about a wallet that could not be made: it has one sentence for it. */
function changeReason(reason: SetupFailure): ChangeFailure {
  if (reason === "no_money") return "no_money";
  // The prompt was closed, before or after the passkey was made: nothing was moved either way.
  const closed = reason === "passkey_cancelled" || reason === "passkey_unfinished";
  return closed ? "cancelled" : "wallet_failed";
}

export type NumberEffects = ReturnType<typeof createNumberEffects>;
