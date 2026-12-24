/**
 * What standing orders (orders.ts) and permissions for an assistant (assistant.ts) share: both
 * are rules in the mandate contract. The money stays in the payer's own wallet until it is
 * paid. A rule names a person, by their number and their mark, so it follows them to another
 * wallet, and pays nobody once they have unlinked or somebody else has the number.
 */
import { Contract, Keypair, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import { bytesToHex } from "@mergenpay/core";
import { send, simulate, type Simulated, type TransactionSigner } from "./contract-call";
import { sendAs } from "./contract-owner";
import { mandateOf, settlePlaces, withAttester, type Places } from "./deployment";
import type { DirectoryTarget } from "./directory";
import { MergenError } from "./errors";
import { isObject } from "./http";
import type { ContractOwner } from "./owner";

/** Where the rules live. The public demo when nothing is given. */
export type MandatePlaces = Places & {
  /** The mandate contract (C...) that belongs to `directory`. */
  mandateContractId?: string;
  /**
   * Who vouches for the numbers of a new rule: `attester` of their records. That of the places
   * if left out. A rule has one, so real and made-up numbers do not go into the same budget.
   * One that the places do not name is refused as "unavailable", before anything is signed. So
   * is the practice contract: a rule pays for months, and a practice number is linked for a day.
   */
  attester?: string;
  fetch?: typeof fetch;
};

/** A key in memory, the function of a wallet that signs a transaction, or a contract account. */
export type Signer = Keypair | TransactionSigner | ContractOwner;

function target(opts: MandatePlaces): { mandate: string; directory: DirectoryTarget } {
  const { directory } = settlePlaces(opts);
  if (!directory) throw new TypeError("directory is missing: rules pay by the directory.");
  return { mandate: mandateOf(opts, directory), directory };
}

/**
 * The attester that a new rule names. A rule pays by it for months, so one that came out of a
 * server's answer, and that the places know nothing of, must not get into it. Throws
 * MergenError("unavailable").
 */
export function attesterOf(opts: MandatePlaces): string {
  const record = withAttester(target(opts).directory, opts.attester);
  if (!record) {
    const cause = new TypeError("attester is none that these places name for a rule.");
    throw new MergenError("unavailable", null, null, { cause });
  }
  return record.attester;
}

/**
 * Stellar keeps a rule until its last payment and charges for that in advance: 0.2 XLM for
 * four weeks, about 1 XLM for five months. Everything else costs next to nothing.
 */
const MAX_FEE_XLM = 3;

/** Calls the mandate contract from `source`, and waits for the ledger. Throws MergenError. */
export async function callMandate(
  opts: MandatePlaces,
  source: string,
  signer: Signer,
  method: string,
  args: xdr.ScVal[],
): Promise<{ hash: string; returned?: xdr.ScVal }> {
  const { mandate, directory } = target(opts);
  const operation = new Contract(mandate).call(method, ...args);
  const options = { maxFeeXlm: MAX_FEE_XLM };
  return typeof signer === "object" && "feePayer" in signer
    ? sendAs({ ...directory, fetch: opts.fetch }, signer, operation, options)
    : send(directory, source, operation, signer, options);
}

/** Reads from the mandate contract. Throws MergenError("unavailable"). */
export async function readMandate(
  opts: MandatePlaces,
  method: string,
  args: xdr.ScVal[],
): Promise<unknown> {
  const { mandate, directory } = target(opts);
  const answer: Simulated = await simulate(
    { ...directory, contractId: mandate, fetch: opts.fetch },
    method,
    args,
  );
  if (answer.kind !== "value") throw new MergenError("unavailable");
  return answer.value;
}

/**
 * The id of a rule that was just made. It is a 64-bit number, which a JavaScript number cannot
 * hold, so ids are decimal strings everywhere.
 */
export function idOf(done: { hash: string; returned?: xdr.ScVal }): { id: string; hash: string } {
  const id: unknown = done.returned ? scValToNative(done.returned) : null;
  // The rule is there either way; only its name is missing. Say where to look.
  if (typeof id !== "bigint") throw new MergenError("timeout", null, done.hash);
  return { id: id.toString(), hash: done.hash };
}

export function idScVal(id: string): xdr.ScVal {
  if (!/^\d{1,20}$/.test(id)) throw new MergenError("stopped");
  return nativeToScVal(BigInt(id), { type: "u64" });
}

export const u32ScVal = (value: number): xdr.ScVal => nativeToScVal(value, { type: "u32" });

/** The fields of a rule as the contract stores it, with bytes and big numbers made handy. */
export function fieldsOf(value: unknown): {
  text: (name: string) => string;
  bytes: (name: string) => string;
  number: (name: string) => number;
  units: (name: string) => bigint;
  raw: Record<string, unknown>;
} | null {
  if (!isObject(value)) return null;
  const field = (name: string) => value[name];
  return {
    raw: value,
    text: (name) => String(field(name)),
    bytes: (name) => bytesToHex(field(name) as Uint8Array),
    number: (name) => Number(field(name)),
    units: (name) => BigInt(field(name) as bigint),
  };
}
