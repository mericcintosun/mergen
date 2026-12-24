/**
 * Standing orders: "send 50 dollars every month, six times" to a person, not to an address.
 * The payer approves once. When a payment is due anybody may trigger it, and it can go
 * nowhere else than to that person, in the wallet they have on that day.
 */
import { addressScVal, identifierScVal, u64ScVal } from "./contract-call";
import { fromUnits, noteScVal, toUnits } from "./checked-payment";
import { settlePlaces, type Places } from "./deployment";
import { getFetch, isObject, joinUrl, requestJson } from "./http";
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
import { nativeToScVal } from "@stellar/stellar-sdk";

export type StandingOrder = {
  id: string;
  identifier: string;
  /** The mark of the person it pays. Nobody else is ever paid by it. */
  mark: number;
  /** The contract of the asset (C...). */
  assetId: string;
  /** Decimal, for each payment. */
  amount: string;
  everySeconds: number;
  /** Payments still to come. */
  left: number;
  /** Unix seconds. */
  nextAt: number;
  note: string | null;
};

/**
 * Sets up a standing order. The payer's wallet signs one transaction, which also lets the
 * mandate contract take what this order needs, and nothing more. Nothing is paid yet: the
 * first payment needs a `runOrder` too, when `firstAt` has come (0 means right away).
 *
 * Throws MergenError: "person_changed" when somebody else than the person with this `mark` has
 * the number, "bad_schedule", "too_many_rules", and the reasons of every other call.
 */
export async function createOrder(
  opts: MandatePlaces & {
    /** The payer's address. */
    from: string;
    signer: Signer;
    identifier: string;
    mark: number;
    assetId: string;
    /** Decimal, for each payment. */
    amount: string;
    /** At least 60, and at most 160 days. */
    everySeconds: number;
    times: number;
    /** Unix seconds. The last payment must be due within 160 days. */
    firstAt: number;
    note?: string;
  },
): Promise<{ id: string; hash: string }> {
  return idOf(
    await callMandate(opts, opts.from, opts.signer, "order", [
      addressScVal(opts.from),
      addressScVal(attesterOf(opts)),
      identifierScVal(opts.identifier),
      u32ScVal(opts.mark),
      addressScVal(opts.assetId),
      nativeToScVal(toUnits(opts.amount), { type: "i128" }),
      u64ScVal(opts.everySeconds),
      u32ScVal(opts.times),
      u64ScVal(opts.firstAt),
      noteScVal(opts.note),
    ]),
  );
}

/**
 * Makes the payment of an order that is due. Anybody can: `from` is whoever sends the
 * transaction and pays its fee, not the payer of the order. Throws MergenError: "not_due",
 * "stopped", "person_changed", "not_found" (they unlinked), "expired" (their link has ended: the
 * payment can go out once they have linked the number again) or "not_enough".
 */
export async function runOrder(
  opts: MandatePlaces & { id: string; from: string; signer: Signer },
): Promise<{ hash: string }> {
  const { hash } = await callMandate(opts, opts.from, opts.signer, "run", [idScVal(opts.id)]);
  return { hash };
}

/** Asks the number service to make a due payment, so that nobody has to sign for it. */
export async function askToRunOrder(
  opts: Pick<Places, "deployment" | "attesterUrl"> & { id: string; fetch?: typeof fetch },
): Promise<boolean> {
  const { attesterUrl } = settlePlaces(opts);
  const res = await requestJson(getFetch(opts.fetch), joinUrl(attesterUrl, "/v1/orders/run"), {
    method: "POST",
    body: { id: opts.id },
    timeoutMs: 30_000, // it answers when a ledger has the payment
  });
  return res !== null && res.status >= 200 && res.status < 300;
}

/** Ends an order for good. Only its payer can. Also ends a permission of `allowAssistant`. */
export async function stopOrder(
  opts: MandatePlaces & { id: string; from: string; signer: Signer },
): Promise<{ hash: string }> {
  const { hash } = await callMandate(opts, opts.from, opts.signer, "stop", [idScVal(opts.id)]);
  return { hash };
}

/** The standing orders of a payer, the next one due first. Throws MergenError("unavailable"). */
export async function readOrders(opts: MandatePlaces & { from: string }): Promise<StandingOrder[]> {
  const ids = await readMandate(opts, "orders_of", [addressScVal(opts.from)]);
  if (!Array.isArray(ids)) return [];
  const orders = await Promise.all(ids.map((id) => readOrder({ ...opts, id: String(id) })));
  return orders
    .filter((order): order is StandingOrder => order !== null)
    .sort((a, b) => a.nextAt - b.nextAt);
}

/** One standing order, or null when it has ended. Throws MergenError("unavailable"). */
export async function readOrder(
  opts: MandatePlaces & { id: string },
): Promise<StandingOrder | null> {
  const value = await readMandate(opts, "get_order", [idScVal(opts.id)]);
  const order = isObject(value) ? fieldsOf(value) : null;
  if (!order) return null;
  const { note } = order.raw;
  return {
    id: opts.id,
    identifier: order.bytes("identifier"),
    mark: order.number("mark"),
    assetId: order.text("token"),
    amount: fromUnits(order.units("amount")),
    everySeconds: order.number("every_secs"),
    left: order.number("left"),
    nextAt: order.number("next_at"),
    note: typeof note === "string" && note !== "" ? note : null,
  };
}
