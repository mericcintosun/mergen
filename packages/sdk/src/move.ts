/**
 * Moving a number to another wallet. The number and the person stay the same: the record keeps
 * its mark, so payers see the same pictures, and standing orders follow. Both wallets approve,
 * the number service takes no part, and one transaction does it all.
 */
import { isIdentifier, type RecordView } from "@mergenpay/core";
import { Address, Operation, xdr } from "@stellar/stellar-sdk";
import { invocationOf } from "./checked-payment";
import { addressScVal, approvedBySource, identifierScVal, send } from "./contract-call";
import { settlePlaces, withOwnAttester, type PayTarget, type Places } from "./deployment";
import { latestLedger, readDirectory, toRecordView, type DirectoryTarget } from "./directory";
import { asMergenError } from "./errors";
import { readBack } from "./link";
import {
  addressOf,
  approveTree,
  canSignEntry,
  isContractOwner,
  signerOf,
  type ContractOwner,
  type Owner,
} from "./owner";

export type MoveResult =
  | { ok: true; hash: string; record: RecordView }
  | {
      ok: false;
      /**
       * Nothing was changed. "not_found": the number does not lead to `from` any more.
       * "low_reserve": the new wallet does not have the 0.5 XLM that the network holds back
       * for the dollar line.
       */
      error: "declined" | "not_found" | "same_wallet" | "low_reserve" | "unavailable";
    }
  /** Sent, and not known yet how it ended: the number may lead to the new wallet already. */
  | { ok: false; error: "timeout"; hash: string };

/** How long the side that does not send the transaction gives its approval for, in ledgers. */
const APPROVAL_LEDGERS = 120;

/**
 * The calls of one move. `moving` is what the old wallet approves: this number, to this
 * wallet. `taking` is what the new one approves: the same, and a line for each dollar asset, so
 * that it can be paid in them.
 */
function callsOf(
  identifier: string,
  to: string,
  directory: DirectoryTarget,
  pay: PayTarget | undefined,
) {
  const none = xdr.ScVal.scvVoid(); // new_muxed_id: an account of its own
  const args = [
    addressScVal(directory.attester),
    identifierScVal(identifier),
    addressScVal(to),
    none,
  ];
  const moving = invocationOf(directory.contractId, "move_to", args);
  if (!pay)
    return { contractId: directory.contractId, name: "move_to", args, moving, taking: moving };
  // XLM needs no line, and the network refuses a request to open one.
  const lines = pay.assets.filter((a) => a.issuer !== null).map((a) => a.contractId);
  const linkArgs = [...args, xdr.ScVal.scvVec(lines.map(addressScVal))];
  const taking = invocationOf(pay.payContractId, "move_link", linkArgs, [
    moving,
    ...lines.map((line) => invocationOf(line, "trust", [addressScVal(to)])),
  ]);
  return { contractId: pay.payContractId, name: "move_link", args: linkArgs, moving, taking };
}

/**
 * Who sends the move. One side can, when it is an account and the other can sign an entry: the
 * new wallet if possible, else the old one. Null when neither can.
 */
function senderOf(from: Owner, to: Owner): Exclude<Owner, ContractOwner> | null {
  if (!isContractOwner(to) && canSignEntry(from)) return to;
  if (!isContractOwner(from) && canSignEntry(to)) return from;
  return null;
}

/**
 * Moves the number behind `identifier` from one wallet to another.
 *
 * One side sends the transaction and pays its fee; the other signs an authorization entry.
 * `to` sends it when `from` can sign an entry (a key in memory and a passkey wallet can), and
 * otherwise `from` does. Between two contract accounts the new one's fee payer sends it. The new
 * wallet must exist on the network, and an account needs a little XLM.
 */
export async function moveNumber(
  opts: Places & {
    identifier: string;
    /**
     * Who vouches for the number: `attester` of its record. That of the places if left out. One
     * that the places do not name is "unavailable", and nothing is signed.
     */
    attester?: string;
    from: Owner;
    to: Owner;
    fetch?: typeof fetch;
  },
): Promise<MoveResult> {
  const { directory: named, pay } = settlePlaces(opts);
  const directory = named && withOwnAttester(named, opts.attester);
  if (!directory || !isIdentifier(opts.identifier)) return { ok: false, error: "unavailable" };
  const { identifier, from, to } = opts;
  const oldWallet = addressOf(from);
  const newWallet = addressOf(to);
  if (oldWallet === newWallet) return { ok: false, error: "same_wallet" };

  const sender = senderOf(from, to);
  const payer = sender ?? (isContractOwner(to) ? to.feePayer : null);
  if (!payer || (!sender && !isContractOwner(from))) return { ok: false, error: "declined" };
  const reader = { ...directory, fetch: opts.fetch };

  let hash: string;
  let before: RecordView;
  try {
    const [read, ledger] = await Promise.all([
      readDirectory(identifier, reader),
      latestLedger(reader),
    ]);
    if (read.status === "unavailable") return { ok: false, error: "unavailable" };
    if (read.status !== "found" || read.record.owner !== oldWallet) {
      return { ok: false, error: "not_found" };
    }
    before = toRecordView(identifier, read.record, directory.attester);

    // A contract account needs no line for dollars, and cannot have one.
    const lines = isContractOwner(to) ? undefined : pay;
    const calls = callsOf(identifier, newWallet, directory, lines);
    const { contractId, name, args, moving, taking } = calls;
    const auth: xdr.SorobanAuthorizationEntry[] = [];
    for (const [side, tree] of [
      [to, taking],
      [from, moving],
    ] as const) {
      if (side === sender) auth.unshift(approvedBySource(tree));
      else auth.push(await approveTree(side, tree, directory, ledger + APPROVAL_LEDGERS));
    }
    const operation = Operation.invokeHostFunction({
      func: xdr.HostFunction.hostFunctionTypeInvokeContract(
        new xdr.InvokeContractArgs({
          contractAddress: new Address(contractId).toScAddress(),
          functionName: name,
          args,
        }),
      ),
      auth,
    });
    ({ hash } = await send(directory, addressOf(payer), operation, signerOf(payer)));
  } catch (err) {
    const { reason, hash: sent } = asMergenError(err);
    switch (reason) {
      case "declined":
      case "same_wallet":
      case "low_reserve":
        return { ok: false, error: reason };
      case "not_found":
      case "expired":
      case "not_authorized":
        return { ok: false, error: "not_found" };
      case "timeout":
        if (sent) return { ok: false, error: "timeout", hash: sent };
    }
    return { ok: false, error: "unavailable" };
  }

  // A ledger took it. If no reader shows it yet, the record is the old one in the new wallet:
  // a move changes nothing else.
  const after = await readBack(identifier, newWallet, reader);
  const record = after ?? { ...before, owner: newWallet, ownerSince: new Date().toISOString() };
  return { ok: true, hash, record };
}
