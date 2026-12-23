/**
 * Calls for a contract account, such as a smart wallet. It approves its part of a call with an
 * authorization entry; its fee payer sends the transaction. Two simulations are needed: the
 * first says what has to be approved, and the second, with the approval in place, what the
 * whole thing costs, because a contract's own check of its approval is part of the bill.
 */
import { bytesToHex } from "@mergenpay/core";
import { Operation, inspectAuthEntry, xdr, type Transaction } from "@stellar/stellar-sdk";
import {
  passphraseOf,
  prepare,
  send,
  submitSigned,
  type CallOptions,
  type NetworkTarget,
} from "./contract-call";
import { latestLedger, openVoucher, type DirectoryTarget, type RegisterVoucher } from "./directory";
import { MergenError } from "./errors";
import {
  addressOf,
  approveTree,
  askToSign,
  isContractOwner,
  signerOf,
  type ContractOwner,
  type Owner,
} from "./owner";

/** How long a contract's approval is good for, in ledgers: about ten minutes. */
const APPROVAL_LEDGERS = 120;

/**
 * Whether an approval is for exactly the call that is being sent: the same contract, the same
 * function and the same arguments, byte for byte. Every call a contract account makes through
 * this file asks for its approval in that very function (`pay`, `revoke`, `order`, `allow`,
 * `stop`, `spend`), so its approval never starts anywhere else.
 */
function approvesTheCall(entry: xdr.SorobanAuthorizationEntry, func: xdr.HostFunction): boolean {
  const root = entry.rootInvocation.function;
  if (func.type !== "hostFunctionTypeInvokeContract") return false;
  if (root.type !== "sorobanAuthorizedFunctionTypeContractFn") return false;
  return root.contractFn.toXdr("base64") === func.invokeContract.toXdr("base64");
}

/**
 * Takes a transaction that `prepareCheckedPayment` built with the fee payer as its `source`,
 * has the contract account approve its part, and returns the transaction signed by the fee payer
 * and ready for `submitSigned`. It is another transaction than the one given: the approval and
 * its cost are in it. Throws MergenError, "declined" when the contract's owner said no.
 *
 * What the contract account has to approve is in the draft, and a server wrote it there (the
 * simulation). An account's signature on a transaction is good for that transaction alone; a
 * contract account's approval is good for whoever holds it. So it is asked for one thing only,
 * the call that is being sent. A draft that asks it for another call, or for more than one
 * approval, is "rejected": nothing is signed and nobody is asked.
 */
export async function approveForContract(
  target: NetworkTarget,
  draft: Transaction,
  owner: ContractOwner,
  options?: CallOptions,
): Promise<Transaction> {
  const [operation] = draft.operations;
  if (draft.operations.length !== 1 || operation?.type !== "invokeHostFunction") {
    throw new MergenError("rejected");
  }
  const asked = (operation.auth ?? []).filter(
    (entry) => inspectAuthEntry(entry).address === owner.address,
  );
  if (asked.length > 1 || asked.some((entry) => !approvesTheCall(entry, operation.func))) {
    throw new MergenError("rejected");
  }
  const how = {
    networkPassphrase: passphraseOf(target),
    validUntilLedger: (await latestLedger(target)) + APPROVAL_LEDGERS,
  };
  const auth: xdr.SorobanAuthorizationEntry[] = [];
  // One after the other: a wallet can have one prompt open at a time.
  for (const entry of operation.auth ?? []) {
    const own = inspectAuthEntry(entry).address === owner.address;
    auth.push(own ? await askToSign(owner, entry, how) : entry);
  }
  const approved = Operation.invokeHostFunction({ func: operation.func, auth });
  const { feePayer } = owner;
  const prepared = await prepare(target, addressOf(feePayer), approved, options);
  return signAs(feePayer, prepared);
}

async function signAs(
  feePayer: ContractOwner["feePayer"],
  prepared: Transaction,
): Promise<Transaction> {
  const signer = signerOf(feePayer);
  const hash = bytesToHex(prepared.hash());
  let signed = prepared;
  try {
    if (typeof signer === "function") signed = await signer(prepared);
    else prepared.sign(signer);
  } catch (err) {
    throw new MergenError("declined", null, null, { cause: err });
  }
  // The signer must return the transaction it was given, never another one.
  if (bytesToHex(signed.hash()) !== hash) throw new MergenError("declined");
  return signed;
}

/**
 * Sends one call of an owner's and waits for the ledger: from their own account, or, for a
 * contract account, from the one that pays for it. Throws MergenError.
 */
export async function sendAs(
  target: NetworkTarget,
  owner: Owner,
  operation: xdr.Operation,
  options?: CallOptions,
): Promise<{ hash: string; returned?: xdr.ScVal }> {
  if (!isContractOwner(owner)) {
    return send(target, addressOf(owner), operation, signerOf(owner), options);
  }
  const draft = await prepare(target, addressOf(owner.feePayer), operation, options);
  return submitSigned(target.rpcUrl, await approveForContract(target, draft, owner, options));
}

/**
 * Writes the record of a contract account to the directory. It needs no line for dollars, so
 * this is the directory's own `register`, and one approval. Throws MergenError.
 */
export async function registerForContract(
  directory: DirectoryTarget & { fetch?: typeof fetch },
  voucher: RegisterVoucher,
  owner: ContractOwner,
): Promise<{ hash: string }> {
  const { contractId, attester } = directory;
  const { call, invocation, entry } = openVoucher(voucher, {
    contractId,
    attester,
    owner: owner.address,
  });
  const until = (await latestLedger(directory)) + APPROVAL_LEDGERS;
  const own = await approveTree(owner, invocation, directory, until);
  const operation = Operation.invokeHostFunction({
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(call),
    auth: [own, entry],
  });
  return send(directory, addressOf(owner.feePayer), operation, signerOf(owner.feePayer));
}
