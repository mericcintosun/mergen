/**
 * A budget for an assistant: "this assistant may pay these people, at most 20 dollars in any
 * seven days". The limit, the people and the end date are rules on Stellar. They hold whatever
 * the assistant is told, and whoever gets hold of its key can do no more than they allow.
 */
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { addressScVal, identifierScVal, u64ScVal } from "./contract-call";
import { fromUnits, noteScVal, toUnits } from "./checked-payment";
import { isObject } from "./http";
import {
  attesterOf,
  callMandate,
  fieldsOf,
  idOf,
  idScVal,
  readMandate,
  u32ScVal,
  type MandatePlaces,
  type Signer,
} from "./mandate";
import { stopOrder } from "./orders";

/** One person an assistant may pay: their number's identifier and their mark. */
export type AllowedPerson = { identifier: string; mark: number };

export type AssistantBudget = {
  id: string;
  /** Whose money it is (G...). */
  from: string;
  /** The assistant's own address (G...). */
  spender: string;
  people: AllowedPerson[];
  assetId: string;
  /** Decimal: the most in any `windowSeconds`. */
  limit: string;
  windowSeconds: number;
  /** Decimal: the most in all. The limit, once for each whole period that fits before the end. */
  total: string;
  /** Decimal: what has been paid so far. */
  spent: string;
  /** Unix seconds. */
  until: number;
  /** What was paid within the last window, and when. */
  recent: { at: number; amount: string }[];
};

/**
 * The contract counts the periods until the end, rounded, and the payer's signature covers the
 * sum. So an end that is half a period past a whole number of them (36 hours with 24 hour
 * periods) could be counted one way when the wallet signs and another way on the ledger, and
 * the call would be refused. Ending a minute earlier settles it.
 */
function settledEnd(until: number, windowSeconds: number, now = Date.now() / 1000): number {
  const sinceHalf = (until - now + windowSeconds / 2) % windowSeconds;
  return sinceHalf < 45 || windowSeconds - sinceHalf < 15 ? until - 60 : until;
}

/**
 * Gives an assistant a budget. The payer's wallet signs one transaction, which also lets the
 * mandate contract take what the budget needs, and nothing more. Throws MergenError.
 */
export async function allowAssistant(
  opts: MandatePlaces & {
    from: string;
    signer: Signer;
    spender: string;
    /** At most ten. */
    people: readonly AllowedPerson[];
    assetId: string;
    limit: string;
    windowSeconds: number;
    /** Unix seconds, at most 160 days ahead. */
    until: number;
  },
): Promise<{ id: string; hash: string }> {
  const people = opts.people.map(({ identifier, mark }) =>
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("identifier"),
        val: identifierScVal(identifier),
      }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("mark"), val: u32ScVal(mark) }),
    ]),
  );
  return idOf(
    await callMandate(opts, opts.from, opts.signer, "allow", [
      addressScVal(opts.from),
      addressScVal(opts.spender),
      addressScVal(attesterOf(opts)),
      xdr.ScVal.scvVec(people),
      addressScVal(opts.assetId),
      nativeToScVal(toUnits(opts.limit), { type: "i128" }),
      u64ScVal(opts.windowSeconds),
      u64ScVal(settledEnd(opts.until, opts.windowSeconds)),
    ]),
  );
}

/**
 * The assistant pays one of its people. It signs with its own key and pays the fee; the money
 * comes from the payer's wallet. Throws MergenError: "over_limit", "not_a_listed_person",
 * "person_changed", "not_found" (they unlinked), "stopped" or "not_enough".
 */
export async function spendAsAssistant(
  opts: MandatePlaces & {
    id: string;
    spender: string;
    signer: Signer;
    identifier: string;
    amount: string;
    note?: string;
  },
): Promise<{ hash: string }> {
  const { hash } = await callMandate(opts, opts.spender, opts.signer, "spend", [
    idScVal(opts.id),
    identifierScVal(opts.identifier),
    nativeToScVal(toUnits(opts.amount), { type: "i128" }),
    noteScVal(opts.note),
  ]);
  return { hash };
}

/** Takes the budget away. Only the payer can, at any moment. */
export const stopAssistant: typeof stopOrder = (opts) => stopOrder(opts);

/** A budget, or null when there is none with this id. Throws MergenError("unavailable"). */
export async function readBudget(
  opts: MandatePlaces & { id: string },
): Promise<AssistantBudget | null> {
  const budget = fieldsOf(await readMandate(opts, "get_allowance", [idScVal(opts.id)]));
  if (!budget) return null;
  const list = (name: string) => {
    const value = budget.raw[name];
    return (Array.isArray(value) ? value : []).filter(isObject);
  };
  return {
    id: opts.id,
    from: budget.text("from"),
    spender: budget.text("spender"),
    people: list("people").map((person) => {
      const fields = fieldsOf(person)!;
      return { identifier: fields.bytes("identifier"), mark: fields.number("mark") };
    }),
    assetId: budget.text("token"),
    limit: fromUnits(budget.units("limit")),
    windowSeconds: budget.number("window_secs"),
    total: fromUnits(budget.units("most")),
    spent: fromUnits(budget.units("spent")),
    until: budget.number("until"),
    recent: list("recent").map((payment) => {
      const fields = fieldsOf(payment)!;
      return { at: fields.number("at"), amount: fromUnits(fields.units("amount")) };
    }),
  };
}

/** toUnits is for amounts to pay, so it refuses zero. A budget starts with nothing spent. */
const unitsOf = (amount: string): bigint => (amount === "0" ? 0n : toUnits(amount));

/** What a budget has left right now, as a decimal string. "0" once it has ended. */
export function leftInBudget(budget: AssistantBudget, nowSeconds = Date.now() / 1000): string {
  if (nowSeconds >= budget.until) return "0";
  const lately = budget.recent
    .filter(({ at }) => nowSeconds - at < budget.windowSeconds)
    .reduce((sum, { amount }) => sum + unitsOf(amount), 0n);
  const inPeriod = unitsOf(budget.limit) - lately;
  const inAll = unitsOf(budget.total) - unitsOf(budget.spent);
  const left = inPeriod < inAll ? inPeriod : inAll;
  return left > 0n ? fromUnits(left) : "0";
}

/** The ids of the budgets a payer gave. Throws MergenError("unavailable"). */
export async function readBudgetIds(opts: MandatePlaces & { from: string }): Promise<string[]> {
  const ids = await readMandate(opts, "allowances_of", [addressScVal(opts.from)]);
  return Array.isArray(ids) ? ids.map(String) : [];
}
