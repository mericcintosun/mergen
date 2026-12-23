/**
 * What a contract account holds and receives. Horizon knows only ordinary accounts, so this asks
 * the RPC server: the token contracts for the balances, and the events of the last days for the
 * payments. An app that never meets a contract account does not need this file.
 */
import {
  Address,
  Contract,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  type Transaction,
} from "@stellar/stellar-sdk";
import { fromUnits, toUnits, type PayAsset } from "./checked-payment";
import {
  addressScVal,
  passphraseOf,
  RPC_TIMEOUT_MS,
  send,
  simulate,
  type NetworkTarget,
} from "./contract-call";
import { MergenError } from "./errors";
import { isObject } from "./http";
import { addressOf, signerOf, type FeePayer } from "./owner";
import type { IncomingPayment } from "./payments";

/**
 * How much of each asset in `assets` a contract account holds, by code, as decimal strings.
 * Throws MergenError("unavailable").
 */
export async function readContractBalances(
  opts: NetworkTarget & {
    account: string;
    assets: readonly Pick<PayAsset, "code" | "contractId">[];
    /** @deprecated Not needed any more, and not looked at. A read asks as nobody. */
    attester?: string;
  },
): Promise<Record<string, string>> {
  const { account, assets } = opts;
  const held = assets.map(async ({ code, contractId }) => {
    const answer = await simulate({ ...opts, contractId }, "balance", [addressScVal(account)]);
    if (answer.kind !== "value") throw new MergenError("unavailable");
    return [code, fromUnits(BigInt(answer.value as bigint))] as const;
  });
  return Object.fromEntries(await Promise.all(held));
}

/**
 * Puts money into a contract account, which a classic payment cannot reach. `payer` sends it
 * and pays the fee. The address need not be in use yet. Throws MergenError.
 */
export async function sendToContract(
  target: NetworkTarget,
  payer: FeePayer,
  transfer: { to: string; asset: Pick<PayAsset, "contractId">; amount: string },
): Promise<{ hash: string }> {
  const operation = new Contract(transfer.asset.contractId).call(
    "transfer",
    addressScVal(addressOf(payer)),
    addressScVal(transfer.to),
    nativeToScVal(toUnits(transfer.amount), { type: "i128" }),
  );
  const { hash } = await send(target, addressOf(payer), operation, signerOf(payer));
  return { hash };
}

export type ContractPayments = {
  /** Oldest first. */
  payments: IncomingPayment[];
  /** Where to go on reading next time. */
  cursor: string;
};

const PAGE = 100;
/** A server looks through 10,000 ledgers at a time, so reading a week takes 13 pages. */
const MOST_PAGES = 20;
const symbol = (name: string) => nativeToScVal(name, { type: "symbol" }).toXdr("base64");

type Asked = NetworkTarget & {
  account: string;
  assets: readonly Pick<PayAsset, "code" | "contractId">[];
  /** The pay contract (C...). */
  payContractId: string;
  /** The mandate contract (C...), to see standing orders and what an assistant paid as well. */
  mandateContractId?: string;
  /** ISO time of the earliest payment that matters. Used when there is no cursor. */
  since: string;
  cursor?: string;
};

/**
 * The payments into a contract account that were made by phone number, whether once, by a
 * standing order or by an assistant. The first call reads from `since` (a server keeps about
 * seven days), and every later one goes on from the `cursor` it gave.
 *
 * Money that somebody sent straight to the address is in the balance and not in this list: to
 * find it, a server would have to look through every payment in that asset there was. Throws
 * MergenError("unavailable").
 */
export async function readContractPayments(opts: Asked): Promise<ContractPayments> {
  const { rpcUrl, account, payContractId, mandateContractId } = opts;
  const server = new rpc.Server(rpcUrl, {
    allowHttp: rpcUrl.startsWith("http://"),
    timeout: RPC_TIMEOUT_MS,
  });
  const to = addressScVal(account).toXdr("base64");
  /** The events that end in the payee: the name, what it was for, the payer, the payee. */
  const paidBy = (contractId: string, ...names: string[]): rpc.Api.EventFilter => ({
    type: "contract",
    contractIds: [contractId],
    topics: names.map((name) => [symbol(name), "*", "*", to]),
  });
  const filters = [
    paidBy(payContractId, "paid"),
    ...(mandateContractId ? [paidBy(mandateContractId, "ran", "spent")] : []),
  ];

  const events: rpc.Api.EventResponse[] = [];
  let { cursor } = opts;
  try {
    for (let page = 0; page < MOST_PAGES; page++) {
      const answer = await server.getEvents(
        cursor
          ? { filters, cursor, limit: PAGE }
          : { filters, startLedger: await ledgerAt(server, opts.since), limit: PAGE },
      );
      events.push(...answer.events);
      const before = cursor;
      cursor = answer.cursor;
      // The end: there was nothing more to look through.
      if (cursor === before || ledgerOf(cursor) >= answer.latestLedger) break;
    }
  } catch (cause) {
    throw new MergenError("unavailable", null, null, { cause });
  }
  const recent = events.filter((e) => Date.parse(e.ledgerClosedAt) >= Date.parse(opts.since));
  const payments = await Promise.all(recent.map((event) => paymentIn(event, server, opts)));
  return { payments: payments.filter((payment) => payment !== null), cursor: cursor! };
}

/** A cursor begins with the ledger it stands at, in the upper half of its first number. */
const ledgerOf = (cursor: string): number => Number(BigInt(cursor.split("-")[0]!) >> 32n);

/** A ledger no later than this moment. Ledgers take five seconds or a little more. */
async function ledgerAt(server: rpc.Server, time: string): Promise<number> {
  const { latestLedger, oldestLedger } = await server.getHealth();
  const seconds = Math.max(0, (Date.now() - Date.parse(time)) / 1000);
  return Math.max(oldestLedger + 1, latestLedger - Math.ceil(seconds / 5) - 12);
}

async function paymentIn(
  event: rpc.Api.EventResponse,
  server: rpc.Server,
  opts: Asked,
): Promise<IncomingPayment | null> {
  const paid: unknown = scValToNative(event.value);
  if (!isObject(paid) || typeof paid.amount !== "bigint") return null;
  const asset = opts.assets.find((a) => a.contractId === paid.token);
  if (!asset) return null;
  // A standing order says its note. A single payment has it only in the call that was sent.
  const note = "note" in paid ? paid.note : await noteOf(event.txHash, server, opts);
  return {
    id: event.id,
    hash: event.txHash,
    from: scValToNative(event.topic[2]!) as string,
    amount: fromUnits(paid.amount),
    asset: asset.code,
    at: event.ledgerClosedAt,
    memo: typeof note === "string" && note !== "" ? note : null,
  };
}

/** Where the note is among the arguments of `pay`. */
const NOTE_ARGUMENT = 8;

/** The note of a payment. The payment is real without it: one that cannot be read is none. */
async function noteOf(hash: string, server: rpc.Server, opts: Asked): Promise<unknown> {
  try {
    const found = await server.getTransaction(hash);
    if (found.status !== rpc.Api.GetTransactionStatus.SUCCESS) return null;
    const sent = TransactionBuilder.fromXdr(found.envelopeXdr, passphraseOf(opts));
    const tx = "innerTransaction" in sent ? sent.innerTransaction : (sent as Transaction);
    const [operation] = tx.operations;
    if (operation?.type !== "invokeHostFunction") return null;
    if (operation.func.type !== "hostFunctionTypeInvokeContract") return null;
    const { contractAddress, functionName, args } = operation.func.invokeContract;
    const called = Address.fromScAddress(contractAddress).toString();
    if (called !== opts.payContractId || functionName.toString() !== "pay") return null;
    return args[NOTE_ARGUMENT] ? scValToNative(args[NOTE_ARGUMENT]) : null;
  } catch {
    return null;
  }
}
