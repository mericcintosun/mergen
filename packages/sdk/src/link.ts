/**
 * Linking with a voucher: somebody has vouched for a number and an owner, and now the owner
 * writes the link to the directory. For demo numbers (claim.ts) the number service vouches with
 * its key. For real ones (proof.ts) a contract does, which looks at what Telegram has signed.
 */
import type { RecordView } from "@mergenpay/core";
import { StrKey } from "@stellar/stellar-sdk";
import { linkInDirectory } from "./checked-payment";
import type { PayTarget, Places } from "./deployment";
import {
  readDirectory,
  registerInDirectory,
  toRecordView,
  type DirectoryTarget,
  type RegisterVoucher,
} from "./directory";
import { asMergenError } from "./errors";
import { isObject } from "./http";
import { ownIdentifier, type Identified } from "./identify";
import { registerForContract } from "./contract-owner";
import { addressOf, isContractOwner, signerOf, type Owner } from "./owner";

export type ClaimResult =
  | {
      ok: true;
      number: string;
      record: RecordView;
      /** The Stellar transaction that wrote the record. Set only when it is on Stellar. */
      hash?: string;
    }
  | {
      ok: false;
      /**
       * Nothing was linked. "taken": somebody has the number that was asked for. "not_proven":
       * the proof that the number is the person's was not accepted. "not_a_phone": the number
       * works in Telegram and nowhere else. "no_proof": this device could not make the proof, for
       * example because it has too little memory. "bad_voucher": the service's permission did not
       * match what was asked for, so it was not used. "declined": the wallet did not sign.
       * "low_reserve": the owner does not have the 0.5 XLM that the network holds back for the
       * dollar line.
       */
      error:
        | "bad_signature"
        | "pool_exhausted"
        | "taken"
        | "not_proven"
        | "not_a_phone"
        | "no_proof"
        | "rate_limited"
        | "bad_voucher"
        | "declined"
        | "low_reserve"
        | "unavailable";
      retryAfter?: number;
    }
  | {
      ok: false;
      /**
       * The transaction was sent and nobody could say how it ended, or it worked and the record
       * cannot be read back yet. The number may be linked: look the identifier up before asking
       * for another number.
       */
      error: "timeout";
      number: string;
      identifier: string;
      hash: string;
    };

/** Called with the number as soon as the voucher for it has been checked, before it is linked. */
export type OnNumber = (number: string) => void;

/**
 * How often to read a fresh record back. A reader can be a ledger or two behind. The record is
 * never described from memory: the mark of a new person is drawn by the ledger, so only a
 * reading can say what it is.
 */
const READ_BACK_ATTEMPTS = 12;
const READ_BACK_PAUSE_MS = 700;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function parseVoucher(value: unknown): RegisterVoucher | null {
  if (!isObject(value)) return null;
  const { contractId, attester, identifier, owner, expiresAt, issuedAt, authEntry } = value;
  if (
    typeof contractId !== "string" ||
    typeof attester !== "string" ||
    typeof identifier !== "string" ||
    typeof owner !== "string" ||
    typeof authEntry !== "string" ||
    typeof expiresAt !== "number" ||
    typeof issuedAt !== "number"
  ) {
    return null;
  }
  return { contractId, attester, identifier, owner, expiresAt, issuedAt, authEntry };
}

/**
 * The record once `owner` has it, as Stellar holds it, or null when it cannot be read yet.
 * `expiresAt` tells a new record from an old one: whoever links their own number again has one
 * already, and a reader that is behind still shows it.
 */
export async function readBack(
  identifier: string,
  owner: string,
  directory: DirectoryTarget & { fetch?: typeof fetch },
  expiresAt?: number,
): Promise<RecordView | null> {
  for (let attempt = 0; attempt < READ_BACK_ATTEMPTS; attempt++) {
    if (attempt > 0) await pause(READ_BACK_PAUSE_MS);
    const read = await readDirectory(identifier, directory);
    if (read.status !== "found" || read.record.owner !== owner) continue;
    if (expiresAt !== undefined && read.record.expiresAt !== expiresAt) continue;
    return toRecordView(identifier, read.record, directory.attester);
  }
  return null;
}

/**
 * Links `number` to `owner` with a voucher of `directory.attester`. First it finds out by the
 * caller's own means which identifier the number has: a voucher for another number, or for
 * another owner, is never used.
 */
export async function linkWithVoucher(opts: {
  number: string;
  voucher: RegisterVoucher;
  owner: Owner;
  directory: DirectoryTarget;
  pay?: PayTarget;
  /** The number's identifier, when the caller has worked it out already. */
  identifier?: string;
  /** Where to ask for it otherwise. */
  identify?: Pick<Places, "pepperUrl" | "lookupKey">;
  onNumber?: OnNumber;
  fetch?: typeof fetch;
}): Promise<ClaimResult> {
  const { number, voucher, pay } = opts;
  const { identifier } = voucher;
  const owner = addressOf(opts.owner);
  const directory = { ...opts.directory, fetch: opts.fetch };

  const own: Identified | null = opts.identifier
    ? { status: "ok", identifier: opts.identifier }
    : await ownIdentifier(number, { ...opts.identify, fetch: opts.fetch });
  if (own === null) return { ok: false, error: "bad_voucher" };
  if (own.status === "rate_limited") {
    return { ok: false, error: "rate_limited", retryAfter: own.retryAfter };
  }
  if (own.status !== "ok") return { ok: false, error: "unavailable" };
  if (voucher.owner !== owner || identifier !== own.identifier) {
    return { ok: false, error: "bad_voucher" };
  }
  opts.onNumber?.(number);

  let hash: string;
  try {
    if (isContractOwner(opts.owner)) {
      ({ hash } = await registerForContract(directory, voucher, opts.owner));
    } else {
      const link = { ...directory, voucher, signer: signerOf(opts.owner) };
      ({ hash } = pay
        ? await linkInDirectory({ ...link, ...pay })
        : await registerInDirectory(link));
    }
  } catch (err) {
    const { reason, refusedBy, hash: sent } = asMergenError(err);
    // Not the owner said no, but Stellar to the approval that came with the number. A contract
    // has looked at the proof. A key has signed something else than this link.
    if (refusedBy === voucher.attester) {
      const byContract = StrKey.isValidContract(voucher.attester);
      return { ok: false, error: byContract ? "not_proven" : "bad_voucher" };
    }
    switch (reason) {
      case "taken":
      case "bad_voucher":
      case "declined":
      case "low_reserve":
        return { ok: false, error: reason };
      case "timeout":
        if (sent) return { ok: false, error: "timeout", number, identifier, hash: sent };
    }
    return { ok: false, error: "unavailable" };
  }

  // From here on the number is linked: a ledger has taken the transaction.
  const record = await readBack(identifier, owner, directory, voucher.expiresAt);
  return record
    ? { ok: true, number, record, hash }
    : { ok: false, error: "timeout", number, identifier, hash };
}
