import { utf8ToBytes } from "@mergen/core";
import {
  Address,
  Asset,
  Contract,
  Keypair,
  Operation,
  nativeToScVal,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import {
  DirectoryError,
  addressScVal,
  approvedBySource,
  identifierScVal,
  prepare,
  send,
  u64ScVal,
  type TransactionSigner,
} from "./contract-call";
import { openVoucher, registerArgs, type RegisterVoucher } from "./directory";

/**
 * Client for the Mergen pay contract (contracts/pay) on Stellar testnet.
 *
 * - `prepareCheckedPayment` pays the owner of a number. Stellar reads the record again inside
 *   the payment itself, so a payment signed before an unlink fails after it instead of paying.
 * - `linkInDirectory` links a number and, in the same approval, opens the owner's line for a
 *   dollar asset, so whoever links a number can be paid in dollars as well.
 */

/** Something the pay contract can move: XLM, or an issued asset such as USDC. */
export type PayAsset = {
  code: string;
  /** The asset's own contract on this network (C...). */
  contractId: string;
  /** The account that issues the asset (G...), or null for XLM. */
  issuer: string | null;
};

/** The asset the way Horizon and classic operations name it. */
export function classicAsset(asset: Pick<PayAsset, "code" | "issuer">): Asset {
  return asset.issuer === null ? Asset.native() : new Asset(asset.code, asset.issuer);
}

/** The longest note a payment can carry (MAX_NOTE_BYTES in contracts/pay). */
export const MAX_NOTE_BYTES = 64;

/** Whether a payment can carry the note: it is counted in bytes, so "ğ" takes two. */
export function noteFits(note: string): boolean {
  return utf8ToBytes(note).length <= MAX_NOTE_BYTES;
}

/** "1.5" in the asset's smallest unit, which is 7 places down. Throws DirectoryError("rejected"). */
function toUnits(amount: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount.trim());
  if (!match) throw new DirectoryError("rejected");
  const units = BigInt(match[1]!) * 10_000_000n + BigInt((match[2] ?? "").padEnd(7, "0"));
  if (units <= 0n) throw new DirectoryError("rejected");
  return units;
}

/** One payment through the pay contract. */
export type CheckedPayment = {
  /** The pay contract (C...). */
  payContractId: string;
  attester: string;
  identifier: string;
  from: string;
  /** The recipient the payer confirmed. */
  to: string;
  /** The contract of the asset to pay in (C...): one of those the pay contract was built for. */
  assetId: string;
  /** Decimal, up to 7 places, for example "1.5". */
  amount: string;
  /** Up to 64 bytes. It is part of the transaction, so it is public. */
  note?: string;
  /** The payer accepts a number that changed hands less than 7 days ago. */
  acceptNewOwner: boolean;
};

/** The `pay` call for one payment. Throws DirectoryError("rejected") for a bad amount or note. */
export function buildPayOperation(payment: CheckedPayment): xdr.Operation {
  if (payment.note !== undefined && !noteFits(payment.note)) throw new DirectoryError("rejected");
  return new Contract(payment.payContractId).call(
    "pay",
    addressScVal(payment.from),
    identifierScVal(payment.identifier),
    xdr.ScVal.scvVec([addressScVal(payment.attester)]),
    u64ScVal(0), // max_age: any record that is live
    addressScVal(payment.assetId),
    nativeToScVal(toUnits(payment.amount), { type: "i128" }),
    addressScVal(payment.to),
    xdr.ScVal.scvBool(payment.acceptNewOwner),
    payment.note ? nativeToScVal(payment.note, { type: "string" }) : xdr.ScVal.scvVoid(),
  );
}

/**
 * Builds a payment that goes through the pay contract: Stellar checks the record again in the
 * same transaction and moves the money only if the number still points to `to`.
 *
 * Returns the transaction ready to sign; send it with `submitSigned`. Throws DirectoryError
 * when the contract already refuses the payment, for example "not_found", "recipient_changed",
 * "new_owner", "no_line" (the recipient cannot receive this asset) or "not_enough".
 */
export async function prepareCheckedPayment(
  opts: CheckedPayment & {
    rpcUrl: string;
    /** The network the payment is for. The test network when left out. */
    networkPassphrase?: string;
    /** How long the signed payment stays valid, in seconds. */
    validForSeconds?: number;
  },
): Promise<Transaction> {
  return prepare(opts, opts.from, buildPayOperation(opts), opts.validForSeconds);
}

function invocationOf(
  contractId: string,
  functionName: string,
  args: xdr.ScVal[],
  subInvocations: xdr.SorobanAuthorizedInvocation[] = [],
): xdr.SorobanAuthorizedInvocation {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(contractId).toScAddress(),
        functionName,
        args,
      }),
    ),
    subInvocations,
  });
}

/**
 * Turns a voucher into the pay contract's `link` operation: the directory's `register`, then
 * one `trust` for each asset in `lines`. The owner approves the whole tree at once, by signing
 * the transaction. Throws DirectoryError("bad_voucher").
 */
export function buildLinkOperation(
  voucher: RegisterVoucher,
  expect: { contractId: string; attester: string; owner: string },
  pay: { payContractId: string; lines: readonly string[] },
): xdr.Operation {
  const { invocation: register, entry } = openVoucher(voucher, expect);
  const { payContractId, lines } = pay;
  const args = [...registerArgs(voucher), xdr.ScVal.scvVec(lines.map(addressScVal))];
  const trust = lines.map((line) => invocationOf(line, "trust", [addressScVal(expect.owner)]));
  return Operation.invokeHostFunction({
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(payContractId).toScAddress(),
        functionName: "link",
        args,
      }),
    ),
    auth: [
      approvedBySource(invocationOf(payContractId, "link", args, [register, ...trust])),
      entry,
    ],
  });
}

/**
 * Links a number through the pay contract, so that the owner can be paid in every asset of
 * `assets` from then on. The owner's wallet sends the transaction and pays the fee, and the
 * network holds back 0.5 XLM of the owner's own for each line it opens. If any part fails,
 * nothing is kept: neither the link nor a line. Throws DirectoryError.
 */
export async function linkInDirectory(opts: {
  rpcUrl: string;
  /** The network the link is for. The test network when left out. */
  networkPassphrase?: string;
  /** The directory and the attester this app trusts; the voucher must match both. */
  contractId: string;
  attester: string;
  payContractId: string;
  assets: readonly PayAsset[];
  voucher: RegisterVoucher;
  /** The owner's key in memory, or a function that asks the owner's wallet to sign. */
  signer: Keypair | TransactionSigner;
}): Promise<{ hash: string }> {
  const { contractId, attester, payContractId, voucher } = opts;
  // XLM needs no line, and the network refuses a request to open one.
  const lines = opts.assets.filter((a) => a.issuer !== null).map((a) => a.contractId);
  const operation = buildLinkOperation(
    voucher,
    { contractId, attester, owner: voucher.owner },
    { payContractId, lines },
  );
  return send(opts, voucher.owner, operation, opts.signer);
}
