import { isIdentifier, isMark, type RecordView } from "@mergenpay/core";
import {
  Address,
  Contract,
  Keypair,
  Operation,
  StrKey,
  authorizeInvocation,
  inspectAuthEntry,
  xdr,
} from "@stellar/stellar-sdk";
import {
  addressScVal,
  approvedBySource,
  identifierScVal,
  passphraseOf,
  send,
  simulate,
  u64ScVal,
  type TransactionSigner,
} from "./contract-call";
import type { TelegramAttester } from "./deployment";
import { CODES, MergenError } from "./errors";
import { getFetch, isObject, requestJson } from "./http";

/**
 * Client for the Mergen directory contract (contracts/directory) on Stellar testnet.
 *
 * The directory holds one public record per (identifier, attester): "this attester says the
 * number behind this identifier belongs to this address". It never holds a phone number.
 *
 * Reading needs no key and no account: a read is a simulated call. Writing is done by the
 * owner: the owner's wallet sends the transaction and pays the fee, and the attester only
 * signs a voucher (a Soroban authorization entry) for one exact `register` call. Unlinking
 * needs nobody but the owner.
 *
 * Every transaction here is for the test network unless `networkPassphrase` names another.
 */

/** Where the directory lives and whose records the reader trusts. */
export type DirectoryConfig = {
  /** Soroban RPC URL. */
  rpcUrl: string;
  /** The network's passphrase. The test network's when left out. */
  networkPassphrase?: string;
  /** The directory contract (C...). */
  contractId: string;
  /** The attester whose records are read (G...), or a contract that vouches (C...). */
  attester: string;
  /**
   * The contract that vouches for real numbers. When it is set, `attester` counts for made-up
   * numbers only (see `vouchingFor`).
   */
  telegram?: TelegramAttester | null;
  /** The contract that vouches for the practice numbers, and for no other (see `vouchingFor`). */
  practice?: TelegramAttester | null;
  fetch?: typeof fetch;
};

/** The directory an app writes to and reads from: `DirectoryConfig` without the test hook. */
export type DirectoryTarget = Pick<
  DirectoryConfig,
  "rpcUrl" | "contractId" | "attester" | "telegram" | "practice" | "networkPassphrase"
>;

/** A record as the contract stores it. Times are unix seconds. */
export type DirectoryRecord = {
  /** An account (G...), or a contract account such as a smart wallet (C...). */
  owner: string;
  ownerSince: number;
  verifiedAt: number;
  expiresAt: number;
  keyVersion: number;
  discoverable: boolean;
  /**
   * The number of one customer inside a shared account, for example at an exchange, or null.
   * Mergen writes none today. Another attester's record may carry one.
   */
  muxedId: string | null;
  /**
   * What Stellar drew for the person who holds this number: the pictures of a person come from
   * it (`picturesOf` in @mergenpay/core). It stays when they change wallets themselves and is
   * another one when anybody else gets the number.
   */
  mark: number;
  /** Since when this person has held the number, whatever wallet was behind it. */
  markSince: number;
};

export type DirectoryRead =
  /** `attester` is the one that was asked for: no other answer is taken. */
  | { status: "found"; attester: string; record: DirectoryRecord }
  | { status: "none" | "conflict" }
  /** The record is still stored but stopped resolving at `expiredAt` (unix seconds). */
  | {
      status: "expired";
      expiredAt: number;
      /** That record, for a caller that asked with `includeEnded`. Nobody may be paid by it. */
      was?: DirectoryRecord;
    }
  | { status: "unavailable" };

/**
 * The attester's signed permission for one `register` call. `authEntry` is a base64
 * SorobanAuthorizationEntry signed by the attester; the other fields say what it is for, so
 * the owner can check it before using it.
 */
export type RegisterVoucher = {
  contractId: string;
  attester: string;
  /** 64 lowercase hex characters. */
  identifier: string;
  owner: string;
  /** Unix seconds. */
  expiresAt: number;
  /** Unix seconds. */
  issuedAt: number;
  authEntry: string;
};

/** The exact arguments of `register`, in the contract's order. Shared by the attester and by tests. */
export function registerArgs(v: {
  attester: string;
  identifier: string;
  owner: string;
  expiresAt: number;
  issuedAt: number;
}): xdr.ScVal[] {
  return [
    addressScVal(v.attester),
    identifierScVal(v.identifier),
    addressScVal(v.owner),
    xdr.ScVal.scvVoid(), // muxed_id: none
    xdr.ScVal.scvBool(true), // discoverable
    u64ScVal(v.expiresAt),
    u64ScVal(v.issuedAt),
  ];
}

/** The `register` call an attester signs for, as an invocation with no nested calls. */
export function registerInvocation(v: {
  contractId: string;
  attester: string;
  identifier: string;
  owner: string;
  expiresAt: number;
  issuedAt: number;
}): xdr.SorobanAuthorizedInvocation {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(v.contractId).toScAddress(),
        functionName: "register",
        args: registerArgs(v),
      }),
    ),
    subInvocations: [],
  });
}

type LedgerSource = { rpcUrl: string; fetch?: DirectoryConfig["fetch"] };

/** Asks the server for its newest closed ledger. Throws MergenError("unavailable"). */
async function askForLedger(cfg: LedgerSource): Promise<{ sequence: number; closeTime: unknown }> {
  const res = await requestJson(getFetch(cfg.fetch), cfg.rpcUrl, {
    method: "POST",
    body: { jsonrpc: "2.0", id: 1, method: "getLatestLedger" },
  });
  const result = res && res.status === 200 && isObject(res.body) ? res.body.result : null;
  const { sequence, closeTime } = isObject(result) ? result : {};
  if (typeof sequence !== "number" || !Number.isInteger(sequence) || sequence <= 0) {
    throw new MergenError("unavailable");
  }
  return { sequence, closeTime };
}

/** The number of the newest closed ledger. Throws MergenError("unavailable"). */
export const latestLedger = async (cfg: LedgerSource): Promise<number> =>
  (await askForLedger(cfg)).sequence;

/**
 * What time it is for Stellar: when the newest ledger closed, in unix seconds, and its number.
 * The contracts go by this clock, while the clock of a phone can be minutes off. Throws
 * MergenError("unavailable").
 */
export async function ledgerClock(cfg: LedgerSource): Promise<{ sequence: number; now: number }> {
  const { sequence, closeTime } = await askForLedger(cfg);
  const now = Number(closeTime);
  if (!isUnixTime(now)) throw new MergenError("unavailable");
  return { sequence, now };
}

/**
 * The attester's side of a link: signs for one exact `register` call and nothing else. Runs
 * where the attester's key lives (the attester service, or a script). The voucher carries no
 * key, so it is safe to hand to the owner, and Stellar refuses it after `validUntilLedger`.
 */
export async function signRegisterVoucher(opts: {
  attesterSecret: string;
  contractId: string;
  identifier: string;
  owner: string;
  expiresAt: number;
  issuedAt: number;
  /** The last ledger at which Stellar accepts this signature. */
  validUntilLedger: number;
  /** Bind the signature to the attester's own address (CAP-71). On unless set to false. */
  addressBound?: boolean;
  /** The network the voucher is for. The test network when left out. */
  networkPassphrase?: string;
}): Promise<RegisterVoucher> {
  const signer = Keypair.fromSecret(opts.attesterSecret);
  const fields = {
    contractId: opts.contractId,
    attester: signer.publicKey(),
    identifier: opts.identifier,
    owner: opts.owner,
    expiresAt: opts.expiresAt,
    issuedAt: opts.issuedAt,
  };
  const entry = await authorizeInvocation({
    signer,
    validUntilLedgerSeq: opts.validUntilLedger,
    invocation: registerInvocation(fields),
    networkPassphrase: passphraseOf(opts),
    authV2: opts.addressBound ?? true,
  });
  return { ...fields, authEntry: entry.toXdr("base64") };
}

const iso = (unixSeconds: number) => new Date(unixSeconds * 1000).toISOString();

/** A contract record in the shape lookups return everywhere else in the SDK. */
export function toRecordView(
  identifier: string,
  record: DirectoryRecord,
  attester?: string,
): RecordView {
  return {
    identifier,
    owner: record.owner,
    ...(attester === undefined ? {} : { attester }),
    source: "demo",
    claimedAt: iso(record.verifiedAt),
    ownerSince: iso(record.ownerSince),
    expiresAt: iso(record.expiresAt),
    mark: record.mark,
    markSince: iso(record.markSince),
    store: "stellar",
    // Version 0 is the published test key; any other was made for one deployment and is secret.
    identifierMode: record.keyVersion === 0 ? "bls-test-key" : "bls",
  };
}

function toNumber(value: unknown): number | null {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

function parseRecord(value: unknown): DirectoryRecord | null {
  if (!isObject(value)) return null;
  const owner = value.owner;
  const ownerSince = toNumber(value.owner_since);
  const verifiedAt = toNumber(value.verified_at);
  const expiresAt = toNumber(value.expires_at);
  const keyVersion = toNumber(value.key_version);
  const mark = value.mark;
  const markSince = toNumber(value.mark_since);
  if (typeof owner !== "string" || !isWalletAddress(owner)) return null;
  if (
    ownerSince === null ||
    verifiedAt === null ||
    expiresAt === null ||
    keyVersion === null ||
    markSince === null ||
    !isMark(mark)
  ) {
    return null;
  }
  const muxed = value.muxed_id;
  return {
    owner,
    ownerSince,
    verifiedAt,
    expiresAt,
    keyVersion,
    discoverable: value.discoverable === true,
    muxedId: typeof muxed === "bigint" || typeof muxed === "number" ? String(muxed) : null,
    mark,
    markSince,
  };
}

/** An account (G...) or a contract account (C...): the two that can hold a number. */
export function isWalletAddress(address: string): boolean {
  return StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address);
}

/**
 * Whether money for the owner's address does what the record says. Not when the owner asked
 * not to be found, and not when the money belongs to one customer of a shared account: paid
 * without that customer's number, it would reach the account and nobody in it.
 */
function canBePaid(record: DirectoryRecord): boolean {
  return record.discoverable && record.muxedId === null;
}

/**
 * Reads the live record for an identifier. One simulated `resolve` call: no key, no fee, and
 * nothing is written. Never throws for network or service errors ("unavailable").
 *
 * Only records that a payment to the owner's address can serve are returned: the record may be
 * shown, and it names no customer inside a shared account. Every other record reads as "none".
 * The owner can be a contract account (C...). The pay contract reaches it like any other; a
 * classic payment operation cannot.
 *
 * The record is that of `cfg.attester` and of nobody else. An answer that names another one is
 * "unavailable": anybody may be an attester, so a server could name one of its own.
 *
 * With `includeEnded` the answer "expired" has the record too (`was`). Whoever had the number
 * can be shown it then, and link it again. A payment has no use for it.
 */
export async function readDirectory(
  identifier: string,
  cfg: DirectoryConfig & { includeEnded?: boolean },
): Promise<DirectoryRead> {
  if (!isIdentifier(identifier)) return { status: "none" };
  const answer = await simulate(cfg, "resolve", [
    identifierScVal(identifier),
    xdr.ScVal.scvVec([addressScVal(cfg.attester)]),
    u64ScVal(0),
  ]);
  if (answer.kind === "unavailable") return { status: "unavailable" };

  if (answer.kind === "refused") {
    switch (answer.code) {
      case CODES.NOT_FOUND:
        return { status: "none" };
      case CODES.CONFLICT:
        return { status: "conflict" };
      case CODES.EXPIRED: {
        // `resolve` only says "expired". `get` returns the stored record with its end time.
        const stored = await simulate(cfg, "get", [
          identifierScVal(identifier),
          addressScVal(cfg.attester),
        ]);
        const record = stored.kind === "value" ? parseRecord(stored.value) : null;
        if (!record) return { status: "unavailable" };
        const ended = { status: "expired" as const, expiredAt: record.expiresAt };
        return cfg.includeEnded && canBePaid(record) ? { ...ended, was: record } : ended;
      }
      default:
        return { status: "unavailable" };
    }
  }

  const native = answer.value;
  if (!isObject(native) || native.attester !== cfg.attester) return { status: "unavailable" };
  const record = parseRecord(native.record);
  if (!record || !canBePaid(record)) return { status: "none" };
  return { status: "found", attester: cfg.attester, record };
}

const isUnixTime = (value: number) => Number.isSafeInteger(value) && value > 0;

/** The longest life the contract gives a record (MAX_VALIDITY_SECS in contracts/directory). */
const MAX_RECORD_SECONDS = 180 * 86_400;

/**
 * Opens a voucher, after checking that what the attester signed is exactly what the voucher
 * says it is.
 *
 * The check builds the one call the owner expects (this contract, this attester, this owner,
 * the voucher's identifier and its two times, no muxed id, no nested call) and requires the
 * signed call to equal it byte for byte. So a voucher cannot say one thing and make the owner
 * sign another, in any argument. Throws MergenError("bad_voucher").
 *
 * Returns the `register` call and the attester's signed entry for it.
 */
export function openVoucher(
  voucher: RegisterVoucher,
  expect: { contractId: string; attester: string; owner: string },
): {
  call: xdr.InvokeContractArgs;
  invocation: xdr.SorobanAuthorizedInvocation;
  entry: xdr.SorobanAuthorizationEntry;
} {
  let entry: xdr.SorobanAuthorizationEntry;
  try {
    entry = xdr.SorobanAuthorizationEntry.fromXDR(voucher.authEntry, "base64");
  } catch {
    throw new MergenError("bad_voucher");
  }
  const { issuedAt, expiresAt } = voucher;
  if (
    voucher.contractId !== expect.contractId ||
    voucher.attester !== expect.attester ||
    voucher.owner !== expect.owner ||
    !isUnixTime(issuedAt) ||
    !isUnixTime(expiresAt) ||
    expiresAt <= issuedAt ||
    expiresAt - issuedAt > MAX_RECORD_SECONDS
  ) {
    throw new MergenError("bad_voucher");
  }
  const invocation = entry.rootInvocation;
  const wanted = registerInvocation({
    ...expect,
    identifier: voucher.identifier,
    expiresAt,
    issuedAt,
  });
  if (invocation.toXdr("base64") !== wanted.toXdr("base64")) {
    throw new MergenError("bad_voucher");
  }
  // The signature has to be the attester's own, on an authorization of its own address.
  const signed = inspectAuthEntry(entry);
  if (signed.address !== expect.attester || signed.signed !== true) {
    throw new MergenError("bad_voucher");
  }
  const fn = invocation.function;
  if (fn.type !== "sorobanAuthorizedFunctionTypeContractFn") throw new MergenError("bad_voucher");
  return { call: fn.contractFn, invocation, entry };
}

/** Turns a voucher into the `register` operation. Throws MergenError("bad_voucher"). */
export function buildRegisterOperation(
  voucher: RegisterVoucher,
  expect: { contractId: string; attester: string; owner: string },
): xdr.Operation {
  const { call, invocation, entry } = openVoucher(voucher, expect);
  return Operation.invokeHostFunction({
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(call),
    auth: [approvedBySource(invocation), entry],
  });
}

/**
 * Writes the owner's record to the directory. The owner's wallet sends the transaction and
 * pays the fee; the attester's part is the voucher. Throws MergenError.
 */
export async function registerInDirectory(opts: {
  rpcUrl: string;
  networkPassphrase?: string;
  /** The contract and attester this app trusts; the voucher must match both. */
  contractId: string;
  attester: string;
  voucher: RegisterVoucher;
  /** The owner's key in memory, or a function that asks the owner's wallet to sign. */
  signer: Keypair | TransactionSigner;
}): Promise<{ hash: string }> {
  const operation = buildRegisterOperation(opts.voucher, {
    contractId: opts.contractId,
    attester: opts.attester,
    owner: opts.voucher.owner,
  });
  return send(opts, opts.voucher.owner, operation, opts.signer);
}

/**
 * Deletes the owner's record. Only the owner signs; no service takes part, so nobody can
 * stop an owner from unlinking. Throws MergenError.
 */
export async function revokeInDirectory(opts: {
  rpcUrl: string;
  networkPassphrase?: string;
  contractId: string;
  attester: string;
  identifier: string;
  owner: string;
  signer: Keypair | TransactionSigner;
}): Promise<{ hash: string }> {
  return send(opts, opts.owner, buildRevokeOperation(opts), opts.signer);
}

/** The call that deletes an owner's record. */
export function buildRevokeOperation(record: {
  contractId: string;
  attester: string;
  identifier: string;
  owner: string;
}): xdr.Operation {
  return new Contract(record.contractId).call(
    "revoke",
    addressScVal(record.owner),
    addressScVal(record.attester),
    identifierScVal(record.identifier),
  );
}
