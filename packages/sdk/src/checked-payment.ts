import { utf8ToBytes } from "@mergenpay/core";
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
  addressScVal,
  approvedBySource,
  identifierScVal,
  prepare,
  send,
  u64ScVal,
  type TransactionSigner,
} from "./contract-call";
import { openVoucher, registerArgs, type RegisterVoucher } from "./directory";
import { MergenError } from "./errors";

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

/** "1.5" in the asset's smallest unit, which is 7 places down. Throws MergenError("rejected"). */
export function toUnits(amount: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount.trim());
  if (!match) throw new MergenError("rejected");
  const units = BigInt(match[1]!) * 10_000_000n + BigInt((match[2] ?? "").padEnd(7, "0"));
  if (units <= 0n) throw new MergenError("rejected");
  return units;
}

/**
 * What the payer was told a payment is worth. The pay contract works it out again from the
 * price feed at the moment the payment runs, and refuses it when it is further off than this,
 * in either direction: "rate_moved", or "no_rate" when the feed has no fresh price.
 */
export type Worth = {
  /** Decimal, for example "5" or "4.99". */
  dollars: string;
  /** How far off it may be, in percent: 1 is one percent. At most 5. */
  maxOffPercent: number;
};

const MAX_OFF_PERCENT = 5;

function worthScVal(worth: Worth | undefined): xdr.ScVal {
  if (!worth) return xdr.ScVal.scvVoid();
  const { maxOffPercent } = worth;
  if (!(maxOffPercent >= 0 && maxOffPercent <= MAX_OFF_PERCENT)) throw new MergenError("rejected");
  return nativeToScVal(
    { dollars: toUnits(worth.dollars), max_off_bps: Math.round(maxOffPercent * 100) },
    { type: { dollars: ["symbol", "i128"], max_off_bps: ["symbol", "u32"] } },
  );
}

/** Units as the contracts count them, as a decimal: 15000000n is "1.5". */
export function fromUnits(units: bigint): string {
  const text = units.toString().padStart(8, "0");
  const rest = text.slice(-7).replace(/0+$/, "");
  return `${text.slice(0, -7)}${rest ? `.${rest}` : ""}`;
}

/** A note as the contracts take it: none, or text of at most 64 bytes. */
export function noteScVal(note: string | undefined): xdr.ScVal {
  if (!note) return xdr.ScVal.scvVoid();
  if (!noteFits(note)) throw new MergenError("rejected");
  return nativeToScVal(note, { type: "string" });
}

/** One payment through the pay contract. */
export type CheckedPaymentOptions = {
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
  /** The payer accepts a number that came to this wallet less than 7 days ago. */
  acceptNewOwner: boolean;
  /** Have Stellar check what the payment is worth as well. */
  worth?: Worth;
};

/** The `pay` call for one payment. Throws MergenError("rejected") for a bad amount or note. */
export function buildPayOperation(payment: CheckedPaymentOptions): xdr.Operation {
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
    noteScVal(payment.note),
    worthScVal(payment.worth),
  );
}

/**
 * Builds a payment that goes through the pay contract: Stellar checks the record again in the
 * same transaction and moves the money only if the number still points to `to`.
 *
 * Returns the transaction ready to sign; send it with `submitSigned`. Throws MergenError
 * when the contract already refuses the payment, for example "not_found", "recipient_changed",
 * "new_owner", "rate_moved", "no_line" (one of the wallets cannot hold this asset) or "not_enough".
 */
export async function prepareCheckedPayment(
  opts: CheckedPaymentOptions & {
    rpcUrl: string;
    /** The network the payment is for. The test network when left out. */
    networkPassphrase?: string;
    /** How long the signed payment stays valid, in seconds. */
    validForSeconds?: number;
    /**
     * The account that sends the payment and pays its fee: `from` itself when left out. A
     * contract account cannot, so it needs somebody else here, and then `approveForContract`.
     */
    source?: string;
  },
): Promise<Transaction> {
  return prepare(opts, opts.source ?? opts.from, buildPayOperation(opts), {
    timeoutSeconds: opts.validForSeconds,
  });
}

/** One call in an approval, with the calls it makes underneath. */
export function invocationOf(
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
 * the transaction. Throws MergenError("bad_voucher").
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
 * nothing is kept: neither the link nor a line. Throws MergenError.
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
