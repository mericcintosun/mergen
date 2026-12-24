/**
 * What the tests in this folder share: made-up people and records, states to start from, and
 * fakes for everything outside the app. With these no test reaches the network, a wallet or a
 * passkey. Every fake does the usual thing; a test replaces only what it is about.
 */
import { TEST_LOOKUP_KEY, type RecordView } from "@mergenpay/core";
import {
  DirectoryError,
  acceptWalletSignature,
  buildPayment,
  keySigner,
  type ClaimResult,
  type DirectoryErrorReason,
  type DirectoryRead,
  type DirectoryRecord,
  type Owner,
  type ProofRequest,
  type ResolveResult,
} from "@mergenpay/sdk";
import type { Prover } from "@mergenpay/telegram-proof/browser";
import {
  Account,
  Address,
  Keypair,
  Networks,
  StrKey,
  TransactionBuilder,
  xdr,
  type Horizon,
  type Transaction,
} from "@stellar/stellar-sdk";
import { vi } from "vitest";
import type { Config } from "@/lib/config";
import { createEffects, type Sdk } from "./effects";
import {
  createInitialState,
  reducer,
  type Claim,
  type Event,
  type LookupResult,
  type NumberSource,
  type RecordInfo,
  type StandingOrder,
  type State,
} from "./machine";
import { entryToE164 } from "./phone";
import { createMergenStore, type MergenStore } from "./store";
import type { PasskeyKit } from "./wallets/passkey";
import type { Wallet, WalletKind, WalletKit, WalletOption } from "./wallets/types";

/* ------------------------------------------------------------ people */

/** Numbers from the range that the UK keeps for films and books. */
export const OWN = "+447700900214";
export const FRIEND = "+447700900777";
/**
 * One that stands for a person's own. It is kept for films and books as well (+1 212 555 01xx),
 * and it is none of the numbers that this demo gives away.
 */
export const REAL = "+12125550123";
/** A number of the practice login. Where there is none (`config` below), it is like REAL. */
export const PRACTISED = "+12125550177";
/** The last digits of OWN, as they are typed after the country. */
export const OWN_TYPED = "7700900214";

export const DAY = 86_400_000;
export const NOW = Date.parse("2026-12-17T12:00:00.000Z");
export const iso = (at: number): string => new Date(at).toISOString();

export const keys = {
  /** Our two test wallets. */
  owner: Keypair.random(),
  payer: Keypair.random(),
  /** The wallet that opens with the passkey. */
  passkey: Keypair.random(),
  /** The wallet the person already has. */
  own: Keypair.random(),
  stranger: Keypair.random(),
};
export const addressOf = (who: keyof typeof keys): string => keys[who].publicKey();

/** A wallet the fake browser has. The name is made up too. */
export const OPTION: WalletOption = { id: "example", name: "Example Wallet" };
export const TEST = { kind: "test" } as const;
export const PASSKEY = { kind: "passkey", address: addressOf("passkey") } as const;
export const THEIRS = { kind: "own", ...OPTION, address: addressOf("own") } as const;
/** The same passkey on a device where it gives no secret: the wallet is a contract account. */
export const SMART = {
  kind: "passkey",
  address: StrKey.encodeContract(new Uint8Array(32).fill(5)),
} as const;

/* ------------------------------------------------------------ records */

/** A record of OWN that is a month old, for our test wallet. */
export function recordInfo(over: Partial<RecordInfo> = {}): RecordInfo {
  const since = iso(NOW - 30 * DAY);
  return {
    identifier: "c".repeat(64),
    owner: addressOf("owner"),
    source: "demo",
    claimedAt: since,
    ownerSince: since,
    expiresAt: iso(NOW + 30 * DAY),
    mark: 40_217,
    markSince: since,
    ...over,
  };
}

export function recordView(over: Partial<RecordInfo> = {}): RecordView {
  return {
    ...recordInfo(over),
    source: "demo",
    store: "stellar",
    identifierMode: "bls-test-key",
  };
}

/** Whose word counts for a person's own number. */
export const TELEGRAM = "C-TELEGRAM";
/** Where the record of a made-up number is read, also after the end of its link. */
export const demoPlace = () => ({ ...config.directory, includeEnded: true });
/** The same for a person's own number. */
export const ownPlace = () => ({ ...demoPlace(), attester: TELEGRAM });
/** Whose word counts for a practice number, in an app with a practice login (`practising`). */
export const PRACTICE = "C-PRACTICE";

/** What the directory on Stellar answers when a number leads to `owner`. */
export function linkedTo(
  owner: string,
  over: Partial<DirectoryRecord> = {},
): Extract<DirectoryRead, { status: "found" }> {
  const since = (NOW - DAY) / 1000;
  const record: DirectoryRecord = {
    owner,
    ownerSince: since,
    verifiedAt: since,
    expiresAt: (NOW + 30 * DAY) / 1000,
    keyVersion: 0,
    discoverable: true,
    muxedId: null,
    mark: 40_217,
    markSince: since,
    ...over,
  };
  return { status: "found", attester: config.directory.attester, record };
}

/** What it answers when the number led to `owner` until a minute ago. */
export function endedFor(
  owner: string,
  over: Partial<DirectoryRecord> = {},
): Extract<DirectoryRead, { status: "expired" }> {
  const { record } = linkedTo(owner, { expiresAt: NOW / 1000 - 60, ...over });
  return { status: "expired", expiredAt: record.expiresAt, was: record };
}

/** A payment that repeats: five more, a month apart, the next one a month from now. */
export function standingOrder(over: Partial<StandingOrder> = {}): StandingOrder {
  return {
    id: "7",
    identifier: recordInfo().identifier,
    number: OWN,
    mark: 40_217,
    amount: "5.0000000",
    currency: "USDC",
    everySeconds: 30 * 86_400,
    left: 5,
    nextAt: iso(NOW + 30 * DAY),
    link: null,
    stopping: false,
    notStopped: false,
    ...over,
  };
}

/** A look-up that found somebody, as the SDK answers it. */
export function found(
  over: Partial<RecordInfo> = {},
  e164 = OWN,
): Extract<ResolveResult, { status: "found" }> {
  const record = recordView(over);
  return { status: "found", path: "blind", e164, record, destination: record.owner };
}

/** The same, as the state keeps it. */
export function foundInfo(over: Partial<RecordInfo> = {}, e164 = OWN): LookupResult {
  const record = recordInfo(over);
  return { status: "found", path: "blind", e164, record, destination: record.owner };
}

/** A refusal of one of the contracts. */
export const refusal = (reason: DirectoryErrorReason, hash: string | null = null) =>
  new DirectoryError(reason, null, hash);

/* ------------------------------------------------------------ states */

/** The state after these events, one by one. */
export const run = (state: State, ...events: Event[]): State => events.reduce(reducer, state);

/** The number OWN, held by `wallet`. */
export function claimBy(wallet: Wallet, over: Partial<RecordInfo> = {}): Claim {
  const owner = wallet.kind === "test" ? addressOf("owner") : wallet.address;
  return { number: OWN, source: "demo", record: recordInfo({ owner, ...over }), wallet };
}

/** A visit in which this number was linked. */
function visit(claim: Claim): State {
  const { wallet, source } = claim;
  return run(
    createInitialState(),
    { type: "GUEST_READY", owner: addressOf("owner"), payer: addressOf("payer"), dollars: true },
    { type: "SETUP_STARTED", how: wallet.kind, source, wallet },
    { type: "SETUP_WALLET", wallet },
    { type: "SETUP_DONE", ...claim, at: NOW },
  );
}

/** A visit in which OWN was linked to `wallet`. */
export const linkedState = (wallet: Wallet = TEST, over: Partial<RecordInfo> = {}): State =>
  visit(claimBy(wallet, over));

/** The same with REAL, a number of the person's own: Telegram has confirmed it. */
export function ownLinkedState(wallet: Wallet = PASSKEY, over: Partial<RecordInfo> = {}): State {
  const claim = claimBy(wallet, { attester: TELEGRAM, ...over });
  return { ...visit({ ...claim, number: REAL, source: "telegram" }), telegram: TELEGRAM };
}

/** The same visit after the number was turned off. */
export function unlinkedState(wallet: Wallet = TEST): State {
  return run(
    linkedState(wallet),
    { type: "UNLINK_REQUESTED" },
    { type: "UNLINK_DONE", unlinkedAt: iso(NOW), at: NOW },
  );
}

/** The same visit, paying from a wallet that the person already had. */
export function payingFromTheirs(state: State): State {
  const wallet = { ...OPTION, address: addressOf("own") };
  return run(
    state,
    { type: "WALLET_ASK_STARTED", wallet: OPTION },
    { type: "WALLET_CONNECTED", wallet, purpose: "pay" },
  );
}

/** Pay, with a number typed in and its look-up answered. */
export function lookedUp(state: State, result: LookupResult = foundInfo(), typed = OWN_TYPED) {
  const entered = run(
    state,
    { type: "TAB_CHANGED", tab: "pay" },
    { type: "ENTRY_PASTED", country: "GB", national: typed },
  );
  const { seq } = entered.pay;
  return run(entered, { type: "LOOKUP_RESULT", seq, result, at: NOW });
}

/** The number that is typed into Pay, or null while it is not complete. */
export const entryE164 = ({ pay }: State): string | null => entryToE164(pay.country, pay.national);

/* ------------------------------------------------------------ the world */

export const config: Config = {
  attesterUrl: "/svc/attester",
  pepperUrl: "/svc/pepper",
  bridgeUrl: "/svc/wallets",
  federationDomain: "sandbox.localhost",
  horizonUrl: "https://horizon.example",
  friendbotUrl: "https://friendbot.example",
  explorerUrl: "https://explorer.example/testnet",
  lookupKey: TEST_LOOKUP_KEY,
  directory: {
    rpcUrl: "https://rpc.example",
    contractId: "C-DIRECTORY",
    attester: "G-ATTESTER",
    telegram: { contractId: "C-TELEGRAM", app: "42", insteadOf: "G-ATTESTER" },
  },
  pay: {
    payContractId: "C-PAY",
    assets: [
      { code: "XLM", contractId: "C-XLM", issuer: null },
      { code: "USDC", contractId: "C-USDC", issuer: "G-ISSUER" },
    ],
  },
  mandateContractId: "C-MANDATE",
};

/** What the public site has besides: a practice login, with a contract of its own. */
export const practising: Partial<Config> = {
  directory: {
    ...config.directory,
    practice: { contractId: PRACTICE, app: "43", insteadOf: "G-ATTESTER" },
  },
};

export const txHref = (hash: string): string => `${config.explorerUrl}/tx/${hash}`;
/** A transaction hash that a test can recognise: "a" is "aaaa…". */
export const hashOf = (letter: string): string => letter.repeat(64);

/** A real transaction for the test network, not signed yet. Nothing is asked for it. */
export function transactionOf(from: string): Promise<Transaction> {
  const horizon = { loadAccount: async (id: string) => new Account(id, "100") };
  return buildPayment({
    horizon: horizon as unknown as Horizon.Server,
    from,
    to: addressOf("stranger"),
    amountXlm: "1",
  });
}

/** An approval inside somebody else's transaction, the way a smart wallet is asked for one. */
export function approvalOf(address: string): string {
  const call = new xdr.InvokeContractArgs({
    contractAddress: new Address(SMART.address).toScAddress(),
    functionName: "example",
    args: [],
  });
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(address).toScAddress(),
        nonce: 1n,
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
      subInvocations: [],
    }),
  }).toXdr("base64");
}

/** Asks an owner to approve, the way the SDK does. False when their wallet did not. */
export async function approvedBy(owner: Owner): Promise<boolean> {
  if (owner instanceof Keypair) return true;
  try {
    if ("feePayer" in owner) {
      const how = { networkPassphrase: Networks.TESTNET, validUntilLedger: 9 };
      await owner.signAuthEntry(approvalOf(owner.address), how);
    } else {
      await owner.signTransaction(await transactionOf(owner.address));
    }
    return true;
  } catch {
    return false;
  }
}

const ownerAddress = (owner: Owner) =>
  owner instanceof Keypair ? owner.publicKey() : owner.address;

/** What a test puts in place of a fake can be asked about its calls as well. */
function spied<T extends object>(over: T): T {
  const entries = Object.entries(over).map(([name, value]) => [
    name,
    typeof value === "function" && !vi.isMockFunction(value) ? vi.fn(value) : value,
  ]);
  return Object.fromEntries(entries) as T;
}

/** Links a number the way the SDK does: says which one it is, then asks the owner. */
async function linkTo(
  number: string,
  hash: string,
  { owner, onNumber }: { owner: Owner; onNumber?: (number: string) => void },
): Promise<ClaimResult> {
  onNumber?.(number);
  if (!(await approvedBy(owner))) return { ok: false, error: "declined" };
  const record = recordView({ owner: ownerAddress(owner) });
  return { ok: true, number, record, hash: hashOf(hash) };
}

const SALT = new Uint8Array(16).fill(7);
export const PRACTICE_SALT = new Uint8Array(16).fill(8);
/** What the SDK has a proof made of. The words in it stand for the real ones. */
export const PROOF_REQUEST: ProofRequest = {
  signed: "header.payload",
  pepper: new Uint8Array(32).fill(1),
  keyVersion: 0,
  tie: new Uint8Array(32).fill(2),
  salt: SALT,
};

/** Links the number in a login's answer the way the SDK does: with a proof, before the link. */
const linkProven: Sdk["claimProvenNumber"] = async (asked) => {
  const [number, attester] = asked.practice ? [PRACTISED, PRACTICE] : [REAL, TELEGRAM];
  asked.onNumber?.(number);
  try {
    await asked.makeProof(PROOF_REQUEST);
  } catch {
    return { ok: false, error: "no_proof" };
  }
  const linked = await linkTo(number, "2", { owner: asked.owner });
  return linked.ok ? { ...linked, record: { ...linked.record, attester } } : linked;
};

/** The questions for both logins. There is none for a contract that the app does not name. */
const startProof: Sdk["startNumberProof"] = ({ directory, practice }) => {
  if (!practice) return { clientId: "42", nonce: "nonce-1", salt: SALT };
  return directory?.practice ? { clientId: "43", nonce: "nonce-2", salt: PRACTICE_SALT } : null;
};

/** The SDK, as it answers when everything works. Only its two pure functions are the real ones. */
export function fakeSdk(over: Partial<Sdk> = {}): Sdk {
  return {
    acceptWalletSignature,
    keySigner,
    approveForContract: vi.fn(async (_target, draft, owner) => {
      if (!(await approvedBy(owner))) throw refusal("declined");
      return draft;
    }),
    askToRunOrder: vi.fn(async () => true),
    checkPayerFunds: vi.fn(async () => "ok" as const),
    claimDemoNumber: vi.fn((asked) => linkTo(OWN, "1", asked)),
    claimProvenNumber: vi.fn(linkProven),
    createGuestKeys: vi.fn(async ({ onStep }) => {
      onStep?.("keys");
      onStep?.("funding");
      const { owner, payer } = keys;
      return { owner, payer, fundingHash: hashOf("0"), dollars: true };
    }),
    createOrder: vi.fn(async () => ({ id: "7", hash: hashOf("7") })),
    fetchRates: vi.fn(async () => null),
    fundAccount: vi.fn(async () => true),
    moveNumber: vi.fn(async ({ from, to }) => {
      if (!(await approvedBy(from)) || !(await approvedBy(to)))
        return { ok: false as const, error: "declined" as const };
      return {
        ok: true as const,
        hash: hashOf("3"),
        record: recordView({ owner: ownerAddress(to) }),
      };
    }),
    prepareCheckedPayment: vi.fn(({ from, source }) => transactionOf(source ?? from)),
    prepareTestDollars: vi.fn(({ account }) => transactionOf(account)),
    readBalances: vi.fn(async () => ({ XLM: "100.0000000", USDC: "20.0000000" })),
    readContractBalances: vi.fn(async () => ({ XLM: "5000", USDC: "100" })),
    readContractPayments: vi.fn(async () => ({ payments: [], cursor: "1" })),
    readDirectory: vi.fn(async () => ({ status: "none" as const })),
    readOrders: vi.fn(async () => []),
    readPaymentMemo: vi.fn(async () => null),
    recentIncomingPayments: vi.fn(async () => []),
    resolvePhone: vi.fn(async () => found()),
    revokeDemoNumber: vi.fn(async ({ owner }) =>
      (await approvedBy(owner))
        ? { ok: true as const, revokedAt: iso(NOW), hash: hashOf("4") }
        : { ok: false as const, error: "declined" as const },
    ),
    sendAs: vi.fn(async () => ({ hash: hashOf("9") })),
    sendToContract: vi.fn(async () => ({ hash: hashOf("9") })),
    numberInToken: vi.fn(() => REAL),
    startNumberProof: vi.fn(startProof),
    stopOrder: vi.fn(async () => ({ hash: hashOf("8") })),
    submitPayment: vi.fn(async () => ({ hash: hashOf("5"), ledger: 1 })),
    submitSigned: vi.fn(async () => ({ hash: hashOf("6") })),
    watchPayments: vi.fn(() => () => {}),
    ...spied(over),
  };
}

/** A device with a passkey whose owner says yes to everything. */
export function fakePasskeys(over: Partial<PasskeyKit> = {}): PasskeyKit {
  const address = addressOf("passkey");
  return {
    make: vi.fn(async () => ({ ok: true as const, value: { address } })),
    open: vi.fn(async () => ({
      ok: true as const,
      value: { address, note: { number: null, people: {} } },
    })),
    remember: vi.fn(async () => undefined),
    sign: vi.fn(async (tx: Transaction) => {
      tx.sign(keys.passkey);
      return null;
    }),
    signAuthEntry: vi.fn(async (entry) => entry),
    asks: vi.fn(() => false),
    unlock: vi.fn(async () => null),
    ...spied(over),
  };
}

/** A device that can make the proof. What it gives back stands for one. */
export function fakeProver(over: Partial<Prover> = {}): Prover {
  return {
    prepare: vi.fn(),
    prove: vi.fn(async () => new Uint8Array(4)),
    close: vi.fn(),
    ...spied(over),
  };
}

/** What an honest wallet sends back: the same transaction with its signature on it. */
export async function signedBy(who: Keypair, xdr: string): Promise<string> {
  const tx = TransactionBuilder.fromXdr(xdr, Networks.TESTNET) as Transaction;
  tx.sign(who);
  return tx.toXdr();
}

/** A browser with one wallet in it, whose owner says yes to everything. */
export function fakeWallets(over: Partial<WalletKit> = {}): WalletKit {
  return {
    findWallets: vi.fn(async () => [OPTION]),
    connect: vi.fn(async () => ({ address: addressOf("own") })),
    network: vi.fn(async () => Networks.TESTNET as string),
    sign: vi.fn((_id: string, xdr: string) => signedBy(keys.own, xdr)),
    ...spied(over),
  };
}

export interface World {
  state?: State;
  sdk?: Partial<Sdk>;
  passkeys?: Partial<PasskeyKit>;
  prover?: Partial<Prover>;
  wallets?: Partial<WalletKit>;
  fetch?: typeof fetch;
  config?: Partial<Config>;
  now?: () => number;
}

/** The app without its screens: a store and the effects, with fakes all around them. */
export function setup(world: World = {}) {
  const practice = world.config?.directory?.practice?.contractId ?? null;
  const store = createMergenStore({
    ...(world.state ?? createInitialState()),
    telegram: TELEGRAM,
    practice,
  });
  const sdk = fakeSdk(world.sdk);
  const passkeys = fakePasskeys(world.passkeys);
  const kit = fakeWallets(world.wallets);
  /** Counts how often the code that talks to wallets would have been downloaded. */
  const loadWallets = vi.fn(async () => kit);
  const prover = fakeProver(world.prover);
  /** The same for what makes the proof. */
  const loadProver = vi.fn(async () => prover);
  const request = vi.fn(world.fetch ?? (async () => new Response("{}", { status: 404 })));
  const { dispatch, getState } = store;
  const effects = createEffects({
    dispatch,
    getState,
    config: { ...config, ...world.config },
    sdk,
    fetch: request,
    now: world.now ?? (() => NOW),
    wallets: loadWallets,
    passkeys,
    prover: loadProver,
  });
  return {
    store,
    dispatch,
    state: getState,
    effects,
    sdk,
    passkeys,
    kit,
    loadWallets,
    prover,
    loadProver,
    request,
  };
}

export type App = ReturnType<typeof setup>;

/** Presses Start and waits for the answer. */
export async function start(app: App, how: WalletKind, source?: NumberSource, wallet?: Wallet) {
  app.dispatch({ type: "SETUP_STARTED", how, source, wallet });
  await app.effects.setUp();
}

/** Where setting up is, in one word: its stage, or what went wrong, or what came after it. */
export const setupAt = ({ mine }: State): string =>
  mine.kind === "setup" ? (mine.error?.reason ?? mine.stage) : mine.kind;

/* ------------------------------------------------------------ watching */

/** Every value `pick` takes from now on, once each time it changes: the order of a screen. */
export function watch<T>(store: MergenStore, pick: (state: State) => T): T[] {
  const seen: T[] = [];
  store.subscribe(() => {
    const value = pick(store.getState());
    if (seen.length === 0 || seen.at(-1) !== value) seen.push(value);
  });
  return seen;
}

/** A promise that a test settles when it wants to. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** The tray, when it is of this kind. Anything else fails the test with what it is. */
export function trayOf<K extends State["pay"]["tray"]["kind"]>(state: State, kind: K) {
  const { tray } = state.pay;
  if (tray.kind !== kind) throw new Error(`the tray is "${tray.kind}", not "${kind}"`);
  return tray as Extract<State["pay"]["tray"], { kind: K }>;
}

/** The person's number, when it is at this point. */
export function mineOf<K extends State["mine"]["kind"]>(state: State, kind: K) {
  const { mine } = state;
  if (mine.kind !== kind) throw new Error(`the number is "${mine.kind}", not "${kind}"`);
  return mine as Extract<State["mine"], { kind: K }>;
}
