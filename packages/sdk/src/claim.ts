import {
  TEST_KEY,
  base64ToBytes,
  bytesToBase64,
  claimMessage,
  identifierForNumber,
  isDemoNumber,
  isIdentifier,
  revokeMessage,
  utf8ToBytes,
  type RecordView,
} from "@mergen/core";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { linkInDirectory, type PayAsset } from "./checked-payment";
import { DirectoryError, type TransactionSigner } from "./contract-call";
import {
  readDirectory,
  registerInDirectory,
  revokeInDirectory,
  toRecordView,
  type DirectoryTarget,
  type RegisterVoucher,
} from "./directory";
import { errorCodeOf, getFetch, isObject, joinUrl, requestJson, retryAfterOf } from "./http";

/**
 * An owner whose key lives in a wallet: the wallet approves each transaction. Used only
 * with the directory on Stellar, where the owner's approval is the transaction itself.
 */
export type WalletOwner = { address: string; signTransaction: TransactionSigner };

/** The owner of a record: a key in memory, or a wallet that signs. */
export type Owner = Keypair | WalletOwner;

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
       * Nothing was linked. "bad_voucher": the service's permission did not match what was
       * asked for, so it was not used. "declined": the wallet did not sign. "low_reserve": the
       * owner does not have the 0.5 XLM that the network holds back for the dollar line.
       */
      error:
        | "bad_signature"
        | "pool_exhausted"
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
       * The transaction was sent and the network could not be asked how it ended, so the
       * number may be linked. Look the identifier up before asking for another number.
       */
      error: "timeout";
      number: string;
      identifier: string;
      hash: string;
    };

export type RevokeResult =
  | {
      ok: true;
      revokedAt: string;
      /** The Stellar transaction that deleted the record. Set only when it was on Stellar. */
      hash?: string;
    }
  | { ok: false; error: "not_found" | "not_owner" | "bad_signature" | "declined" | "unavailable" }
  /** Sent, and not known yet how it ended: the record may be gone already. Look it up. */
  | { ok: false; error: "timeout"; hash: string };

/** ed25519 signature over the UTF-8 message, base64. Signs in memory; nothing is stored. */
export function signMessage(kp: Keypair, message: string): string {
  return bytesToBase64(kp.sign(utf8ToBytes(message)));
}

/** Checks a base64 ed25519 signature by a G address over the UTF-8 message. Never throws. */
export function verifyOwnerSignature(owner: string, message: string, sig: string): boolean {
  try {
    if (!StrKey.isValidEd25519PublicKey(owner)) return false;
    return Keypair.fromPublicKey(owner).verify(utf8ToBytes(message), base64ToBytes(sig));
  } catch {
    return false;
  }
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

function isWalletOwner(owner: Owner): owner is WalletOwner {
  return !(owner instanceof Keypair);
}

function addressOf(owner: Owner): string {
  return isWalletOwner(owner) ? owner.address : owner.publicKey();
}

function signerOf(owner: Owner): Keypair | TransactionSigner {
  return isWalletOwner(owner) ? owner.signTransaction : owner;
}

/** The pay contract, and the assets an owner should be able to receive through it. */
export type PayTarget = { payContractId: string; assets: readonly PayAsset[] };

/**
 * Link a fictional demo number to the owner. The demo service picks the number.
 *
 * With `directory` set, the record is written to the directory contract on Stellar: the
 * service only signs a voucher, and the owner sends the transaction and pays its fee. The
 * owner's account must already exist on testnet with a little XLM. With `pay` set as well, the
 * same approval opens the owner's line for each issued asset, so the number can be paid in
 * dollars from the start. Without `directory`, the local stand-in store keeps the record and
 * nothing is written to Stellar.
 */
export async function claimDemoNumber(opts: {
  attesterUrl: string;
  owner: Owner;
  directory?: DirectoryTarget;
  pay?: PayTarget;
  fetch?: typeof fetch;
}): Promise<ClaimResult> {
  if (opts.directory) return claimOnStellar({ ...opts, directory: opts.directory });
  // The stand-in store checks a signed message, which only a key in memory can make here.
  if (isWalletOwner(opts.owner)) return { ok: false, error: "unavailable" };

  const owner = opts.owner.publicKey();
  const ts = nowSeconds();
  const res = await requestJson(getFetch(opts.fetch), joinUrl(opts.attesterUrl, "/v1/demo/claim"), {
    method: "POST",
    body: { owner, ts, sig: signMessage(opts.owner, claimMessage(owner, ts)) },
  });
  if (!res) return { ok: false, error: "unavailable" };
  if ((res.status === 200 || res.status === 201) && isObject(res.body)) {
    const { number, record } = res.body;
    if (typeof number === "string" && isObject(record)) {
      return { ok: true, number, record: record as RecordView };
    }
    return { ok: false, error: "unavailable" };
  }
  if (res.status === 401) return { ok: false, error: "bad_signature" };
  if (res.status === 409) return { ok: false, error: "pool_exhausted" };
  if (res.status === 429)
    return { ok: false, error: "rate_limited", retryAfter: retryAfterOf(res) };
  return { ok: false, error: "unavailable" };
}

/** How many numbers to try when someone else links the offered one first. */
const CLAIM_ATTEMPTS = 3;
/** How often to read a fresh record back: a reader can be a ledger or two behind. */
const READ_BACK_ATTEMPTS = 4;
const READ_BACK_PAUSE_MS = 700;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function parseVoucher(value: unknown): RegisterVoucher | null {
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

/** The identifier of a demo number under the published test key, or null if it has none. */
function demoIdentifier(number: string): string | null {
  try {
    return identifierForNumber(number, TEST_KEY.secretKey, TEST_KEY.keyVersion, "bls-test-key");
  } catch {
    return null;
  }
}

async function claimOnStellar(opts: {
  attesterUrl: string;
  owner: Owner;
  directory: DirectoryTarget;
  pay?: PayTarget;
  fetch?: typeof fetch;
}): Promise<ClaimResult> {
  const owner = addressOf(opts.owner);
  const directory = { ...opts.directory, fetch: opts.fetch };

  for (let attempt = 0; attempt < CLAIM_ATTEMPTS; attempt++) {
    const res = await requestJson(
      getFetch(opts.fetch),
      joinUrl(opts.attesterUrl, "/v1/demo/voucher"),
      { method: "POST", body: { owner } },
    );
    if (!res) return { ok: false, error: "unavailable" };
    if (res.status === 409) return { ok: false, error: "pool_exhausted" };
    if (res.status === 429) {
      return { ok: false, error: "rate_limited", retryAfter: retryAfterOf(res) };
    }
    if (res.status !== 201 || !isObject(res.body)) return { ok: false, error: "unavailable" };

    const number = res.body.number;
    const voucher = parseVoucher(res.body.voucher);
    if (typeof number !== "string" || !voucher) return { ok: false, error: "unavailable" };
    // Only a made-up demo number, only the number the service named, and only for this owner.
    if (
      !isDemoNumber(number) ||
      voucher.owner !== owner ||
      voucher.identifier !== demoIdentifier(number)
    ) {
      return { ok: false, error: "bad_voucher" };
    }

    let hash: string;
    try {
      const link = { ...opts.directory, voucher, signer: signerOf(opts.owner) };
      ({ hash } = opts.pay
        ? await linkInDirectory({ ...link, ...opts.pay })
        : await registerInDirectory(link));
    } catch (err) {
      const reason = err instanceof DirectoryError ? err.reason : "unavailable";
      // Someone linked this number between the offer and our transaction: ask for another.
      if (reason === "taken") continue;
      if (reason === "bad_voucher" || reason === "declined" || reason === "low_reserve") {
        return { ok: false, error: reason };
      }
      if (reason === "timeout" && err instanceof DirectoryError && err.hash) {
        const { identifier } = voucher;
        return { ok: false, error: "timeout", number, identifier, hash: err.hash };
      }
      return { ok: false, error: "unavailable" };
    }

    // From here on the number is linked: a ledger has taken the transaction.
    return { ok: true, number, record: await readBack(voucher, directory), hash };
  }
  return { ok: false, error: "pool_exhausted" };
}

/**
 * The record as Stellar holds it. When it cannot be read back (a reader that is behind, a
 * short drop in the connection) the record is described from the voucher, which is what the
 * ledger has just accepted: the link is there either way.
 */
async function readBack(
  voucher: RegisterVoucher,
  directory: DirectoryTarget & { fetch?: typeof fetch },
): Promise<RecordView> {
  for (let attempt = 0; attempt < READ_BACK_ATTEMPTS; attempt++) {
    if (attempt > 0) await pause(READ_BACK_PAUSE_MS);
    const read = await readDirectory(voucher.identifier, directory);
    if (read.status === "found" && read.record.owner === voucher.owner) {
      return toRecordView(voucher.identifier, read.record);
    }
  }
  return toRecordView(voucher.identifier, {
    owner: voucher.owner,
    ownerSince: voucher.issuedAt,
    verifiedAt: voucher.issuedAt,
    expiresAt: voucher.expiresAt,
    keyVersion: TEST_KEY.keyVersion,
    discoverable: true,
    muxedId: null,
  });
}

/**
 * Unlink a record owned by the key. After this, lookups stop finding it.
 *
 * With `directory` set, the owner deletes the record on Stellar directly: no service takes
 * part, so no service can refuse or delay an unlink.
 */
export async function revokeDemoNumber(opts: {
  attesterUrl: string;
  owner: Owner;
  identifier: string;
  directory?: DirectoryTarget;
  fetch?: typeof fetch;
}): Promise<RevokeResult> {
  if (!isIdentifier(opts.identifier)) return { ok: false, error: "not_found" };

  if (opts.directory) {
    try {
      const { hash } = await revokeInDirectory({
        ...opts.directory,
        identifier: opts.identifier,
        owner: addressOf(opts.owner),
        signer: signerOf(opts.owner),
      });
      return { ok: true, revokedAt: new Date().toISOString(), hash };
    } catch (err) {
      const reason = err instanceof DirectoryError ? err.reason : "unavailable";
      if (reason === "not_found" || reason === "declined") return { ok: false, error: reason };
      if (reason === "not_authorized") return { ok: false, error: "not_owner" };
      if (reason === "timeout" && err instanceof DirectoryError && err.hash) {
        return { ok: false, error: "timeout", hash: err.hash };
      }
      return { ok: false, error: "unavailable" };
    }
  }
  if (isWalletOwner(opts.owner)) return { ok: false, error: "unavailable" };

  const owner = opts.owner.publicKey();
  const ts = nowSeconds();
  const res = await requestJson(
    getFetch(opts.fetch),
    joinUrl(opts.attesterUrl, "/v1/demo/revoke"),
    {
      method: "POST",
      body: {
        identifier: opts.identifier,
        owner,
        ts,
        sig: signMessage(opts.owner, revokeMessage(opts.identifier, owner, ts)),
      },
    },
  );
  if (!res) return { ok: false, error: "unavailable" };
  if (res.status === 200 && isObject(res.body) && typeof res.body.revokedAt === "string") {
    return { ok: true, revokedAt: res.body.revokedAt };
  }
  if (res.status === 401) return { ok: false, error: "bad_signature" };
  if (res.status === 403) return { ok: false, error: "not_owner" };
  if (res.status === 404 || errorCodeOf(res) === "not_found")
    return { ok: false, error: "not_found" };
  return { ok: false, error: "unavailable" };
}
