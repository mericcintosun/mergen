import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  StrKey,
  TransactionBuilder,
  inspectAuthEntry,
  nativeToScVal,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as callModule from "./contract-call";
import { approveForContract, registerForContract, sendAs } from "./contract-owner";
import * as directoryModule from "./directory";
import { signRegisterVoucher } from "./directory";
import { MergenError } from "./errors";
import { moveNumber } from "./move";
import { createOrder } from "./orders";
import type { AuthEntrySigner, ContractOwner, Owner } from "./owner";
import { prepareCheckedPayment } from "./checked-payment";

// How a contract account takes part in every call. The network is replaced; the real thing runs
// on testnet with a smart wallet, in packages/passkey and in the app's browser tests.
vi.mock("./contract-call", async (original) => ({
  ...(await original<typeof callModule>()),
  prepare: vi.fn(),
  send: vi.fn(),
  submitSigned: vi.fn(),
}));
vi.mock("./directory", async (original) => ({
  ...(await original<typeof directoryModule>()),
  readDirectory: vi.fn(),
  latestLedger: vi.fn(async () => 1000),
}));
const prepare = vi.mocked(callModule.prepare);
const send = vi.mocked(callModule.send);
const submit = vi.mocked(callModule.submitSigned);
const read = vi.mocked(directoryModule.readDirectory);

const contract = (byte: number) => StrKey.encodeContract(new Uint8Array(32).fill(byte));
const SMART = contract(1);
const DIRECTORY = contract(7);
const PAY = contract(9);
const MANDATE = contract(8);
const USDC = contract(4);
const IDENTIFIER = "ab".repeat(32);
const HASH = "cd".repeat(32);
const attester = Keypair.random();
const feePayer = Keypair.random();
const key = Keypair.random();

const directory = {
  rpcUrl: "http://127.0.0.1:9",
  contractId: DIRECTORY,
  attester: attester.publicKey(),
};
const places = {
  attesterUrl: "https://numbers.example",
  directory,
  pay: {
    payContractId: PAY,
    assets: [{ code: "USDC", contractId: USDC, issuer: Keypair.random().publicKey() }],
  },
};

/** Signs the way a smart wallet does: with a map of its own making, and not with one key. */
const signsLikeAContract: AuthEntrySigner = async (entryXdr, { validUntilLedger }) => {
  const entry = xdr.SorobanAuthorizationEntry.fromXdr(entryXdr, "base64");
  const { credentials } = entry;
  const own =
    credentials.type === "sorobanCredentialsAddress"
      ? credentials.address
      : credentials.type === "sorobanCredentialsAddressV2"
        ? credentials.addressV2
        : null;
  if (!own) throw new Error("not for an address");
  const payload = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signers"), val: xdr.ScVal.scvMap([]) }),
  ]);
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
      new xdr.SorobanAddressCredentials({
        address: own.address,
        nonce: own.nonce,
        signatureExpirationLedger: validUntilLedger,
        signature: payload,
      }),
    ),
    rootInvocation: entry.rootInvocation,
  }).toXdr("base64");
};
const signAuthEntry = vi.fn(signsLikeAContract);
const smart: ContractOwner = { address: SMART, signAuthEntry, feePayer };

/** A prepared transaction: what a simulation says the call needs, unsigned, is in it. */
function drafted(source: string, operation: xdr.Operation): Transaction {
  return new TransactionBuilder(new Account(source, "1"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();
}

/** What the network says has to be approved: the call itself, by these addresses. */
function needsApprovalOf(operation: xdr.Operation, addresses: string[]): xdr.Operation {
  if (operation.body.type !== "invokeHostFunction") throw new Error("not a call");
  const { hostFunction, auth } = operation.body.invokeHostFunctionOp;
  if (auth.length > 0 || hostFunction.type !== "hostFunctionTypeInvokeContract") return operation;
  const entries = addresses.map(
    (address) =>
      new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
          new xdr.SorobanAddressCredentials({
            address: new Address(address).toScAddress(),
            nonce: 3n,
            signatureExpirationLedger: 0,
            signature: xdr.ScVal.scvVoid(),
          }),
        ),
        rootInvocation: new xdr.SorobanAuthorizedInvocation({
          function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
            hostFunction.invokeContract,
          ),
          subInvocations: [],
        }),
      }),
  );
  return new xdr.Operation({
    sourceAccount: null,
    body: xdr.OperationBody.invokeHostFunction(
      new xdr.InvokeHostFunctionOp({ hostFunction, auth: entries }),
    ),
  });
}

const approvalsIn = (operation: xdr.Operation) => {
  if (operation.body.type !== "invokeHostFunction") throw new Error("not a call");
  return operation.body.invokeHostFunctionOp.auth.map((entry) => {
    const { address, signed, credentialType } = inspectAuthEntry(entry);
    const fn = entry.rootInvocation.function;
    const name =
      fn.type === "sorobanAuthorizedFunctionTypeContractFn"
        ? fn.contractFn.functionName.toString()
        : "";
    return { by: credentialType === "sourceAccount" ? "source" : address, signed, name };
  });
};

const recordOf = (owner: string) => ({
  status: "found" as const,
  attester: attester.publicKey(),
  record: {
    owner,
    ownerSince: 1,
    verifiedAt: 1,
    expiresAt: 1_900_000_000,
    keyVersion: 1,
    discoverable: true,
    muxedId: null,
    mark: 9,
    markSince: 1,
  },
});

beforeEach(() => {
  signAuthEntry.mockClear().mockImplementation(signsLikeAContract);
  prepare
    .mockReset()
    .mockImplementation(async (_target, source, operation) =>
      drafted(source, needsApprovalOf(operation, [SMART])),
    );
  send.mockReset().mockResolvedValue({ hash: HASH });
  submit.mockReset().mockResolvedValue({ hash: HASH });
  read.mockReset();
});

const call = new Contract(PAY).call("pay", nativeToScVal(1, { type: "u32" }));

describe("a call that a contract account makes", () => {
  it("is approved by the contract, and sent and paid for by its fee payer", async () => {
    await expect(sendAs(directory, smart, call)).resolves.toEqual({ hash: HASH });
    // Once to learn what to approve, once more with the approval in place.
    expect(prepare.mock.calls.map(([, source]) => source)).toEqual([
      feePayer.publicKey(),
      feePayer.publicKey(),
    ]);
    expect(signAuthEntry).toHaveBeenCalledTimes(1);
    expect(signAuthEntry.mock.lastCall![1]).toEqual({
      networkPassphrase: Networks.TESTNET,
      validUntilLedger: 1120,
    });
    expect(approvalsIn(prepare.mock.lastCall![2])).toEqual([
      { by: SMART, signed: true, name: "pay" },
    ]);
    const [, signed] = submit.mock.lastCall!;
    expect(feePayer.verify(signed.hash(), signed.signatures[0]!.signature.toBytes())).toBe(true);
  });

  it("leaves every other approval in the call as it is", async () => {
    const other = Keypair.random().publicKey();
    prepare.mockImplementationOnce(async (_target, source, operation) =>
      drafted(source, needsApprovalOf(operation, [other, SMART])),
    );
    const draft = await prepareCheckedPayment({
      rpcUrl: directory.rpcUrl,
      payContractId: PAY,
      attester: attester.publicKey(),
      identifier: IDENTIFIER,
      from: SMART,
      source: feePayer.publicKey(),
      to: key.publicKey(),
      assetId: USDC,
      amount: "1",
      acceptNewOwner: true,
    });
    await approveForContract(directory, draft, smart);
    expect(approvalsIn(prepare.mock.lastCall![2])).toEqual([
      { by: other, signed: false, name: "pay" },
      { by: SMART, signed: true, name: "pay" },
    ]);
    expect(signAuthEntry).toHaveBeenCalledTimes(1);
  });

  /** The approval that a simulation asks the contract account for, if `operation` were sent. */
  const approvalOf = (operation: xdr.Operation): xdr.SorobanAuthorizationEntry => {
    const asked = needsApprovalOf(operation, [SMART]);
    if (asked.body.type !== "invokeHostFunction") throw new Error("not a call");
    return asked.body.invokeHostFunctionOp.auth[0]!;
  };
  /** A draft of `operation` in which a server has put these approvals. */
  const draftAsking = (
    source: string,
    operation: xdr.Operation,
    auth: xdr.SorobanAuthorizationEntry[],
  ): Transaction => {
    if (operation.body.type !== "invokeHostFunction") throw new Error("not a call");
    const { hostFunction } = operation.body.invokeHostFunctionOp;
    const body = xdr.OperationBody.invokeHostFunction(
      new xdr.InvokeHostFunctionOp({ hostFunction, auth }),
    );
    return drafted(source, new xdr.Operation({ sourceAccount: null, body }));
  };
  const everything = new Contract(USDC).call(
    "transfer",
    new Address(SMART).toScVal(),
    new Address(key.publicKey()).toScVal(),
    nativeToScVal(1_000_000n, { type: "i128" }),
  );

  it("signs nothing when the simulation asks the contract for another call than the one sent", async () => {
    vi.mocked(directoryModule.latestLedger).mockClear();
    // A transfer of its money to somebody, and the right function with other arguments.
    const otherArguments = new Contract(PAY).call("pay", nativeToScVal(2, { type: "u32" }));
    for (const lie of [everything, otherArguments]) {
      prepare.mockImplementationOnce(async (_target, source, operation) =>
        draftAsking(source, operation, [approvalOf(lie)]),
      );
      await expect(sendAs(directory, smart, call)).rejects.toMatchObject({ reason: "rejected" });
    }
    // Nobody was asked, and nothing of the contract's went back to the server.
    expect(signAuthEntry).not.toHaveBeenCalled();
    expect(directoryModule.latestLedger).not.toHaveBeenCalled();
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(submit).not.toHaveBeenCalled();
  });

  it("signs nothing when it is asked for a second approval, also of the same call", async () => {
    for (const second of [call, everything]) {
      prepare.mockImplementationOnce(async (_target, source, operation) =>
        draftAsking(source, operation, [approvalOf(operation), approvalOf(second)]),
      );
      await expect(sendAs(directory, smart, call)).rejects.toMatchObject({ reason: "rejected" });
    }
    expect(signAuthEntry).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("refuses a draft that somebody else made up as well", async () => {
    const draft = draftAsking(feePayer.publicKey(), call, [approvalOf(everything)]);
    await expect(approveForContract(directory, draft, smart)).rejects.toMatchObject({
      reason: "rejected",
    });
    expect(signAuthEntry).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });

  it("sends a call that asks nothing of the contract as it is", async () => {
    prepare.mockImplementation(async (_target, source, operation) => drafted(source, operation));
    await expect(sendAs(directory, smart, call)).resolves.toEqual({ hash: HASH });
    expect(signAuthEntry).not.toHaveBeenCalled();
    expect(approvalsIn(prepare.mock.lastCall![2])).toEqual([]);
  });

  it("sends nothing when the owner says no, or when the wallet approves something else", async () => {
    signAuthEntry.mockRejectedValueOnce(new Error("no"));
    await expect(sendAs(directory, smart, call)).rejects.toMatchObject({ reason: "declined" });

    signAuthEntry.mockImplementationOnce(async (entryXdr, how) => {
      const { credentials } = xdr.SorobanAuthorizationEntry.fromXdr(entryXdr, "base64");
      const another = needsApprovalOf(new Contract(USDC).call("burn"), [SMART]);
      if (another.body.type !== "invokeHostFunction") throw new Error("not a call");
      const { rootInvocation } = another.body.invokeHostFunctionOp.auth[0]!;
      const swapped = new xdr.SorobanAuthorizationEntry({ credentials, rootInvocation });
      return signsLikeAContract(swapped.toXdr("base64"), how);
    });
    await expect(sendAs(directory, smart, call)).rejects.toMatchObject({ reason: "declined" });
    // And when it hands the approval back unsigned.
    signAuthEntry.mockImplementationOnce(async (entryXdr) => entryXdr);
    await expect(sendAs(directory, smart, call)).rejects.toMatchObject({ reason: "declined" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("does not take another transaction from the fee payer's wallet", async () => {
    const other = drafted(feePayer.publicKey(), call);
    const owner: ContractOwner = {
      ...smart,
      feePayer: { address: feePayer.publicKey(), signTransaction: () => other },
    };
    await expect(sendAs(directory, owner, call)).rejects.toMatchObject({ reason: "declined" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("goes the short way for an ordinary account", async () => {
    await sendAs(directory, key, call);
    expect(send).toHaveBeenCalledWith(directory, key.publicKey(), call, key, undefined);
    expect(prepare).not.toHaveBeenCalled();
  });
});

describe("linking a number to a contract account", () => {
  const voucher = () =>
    signRegisterVoucher({
      attesterSecret: attester.secret(),
      contractId: DIRECTORY,
      identifier: IDENTIFIER,
      owner: SMART,
      expiresAt: 1_900_000_000,
      issuedAt: 1_899_000_000,
      validUntilLedger: 1060,
    });

  it("takes one approval by the contract, beside the voucher", async () => {
    await registerForContract(directory, await voucher(), smart);
    const [, source, operation, signer] = send.mock.lastCall!;
    expect(source).toBe(feePayer.publicKey());
    expect(signer).toBe(feePayer);
    expect(approvalsIn(operation)).toEqual([
      { by: SMART, signed: true, name: "register" },
      { by: attester.publicKey(), signed: true, name: "register" },
    ]);
  });

  it("refuses a voucher that is not for this contract account", async () => {
    const other: ContractOwner = { ...smart, address: contract(2) };
    await expect(registerForContract(directory, await voucher(), other)).rejects.toMatchObject({
      reason: "bad_voucher",
    });
    expect(signAuthEntry).not.toHaveBeenCalled();
  });
});

describe("moving a number", () => {
  const move = (from: Owner, to: Owner) => {
    const addressIn = (owner: Owner) =>
      owner instanceof Keypair ? owner.publicKey() : owner.address;
    read
      .mockResolvedValueOnce(recordOf(addressIn(from)))
      .mockResolvedValue(recordOf(addressIn(to)));
    return moveNumber({ ...places, identifier: IDENTIFIER, from, to });
  };
  const sent = () => {
    const [, source, operation] = send.mock.lastCall!;
    return { source, approvals: approvalsIn(operation) };
  };

  it("from a contract account: the new wallet sends it, and opens its line", async () => {
    expect(await move(smart, key)).toMatchObject({ ok: true, record: { owner: key.publicKey() } });
    expect(sent()).toEqual({
      source: key.publicKey(),
      approvals: [
        { by: "source", signed: false, name: "move_link" },
        { by: SMART, signed: true, name: "move_to" },
      ],
    });
  });

  it("to a contract account: the old wallet sends it, and no line is asked for", async () => {
    expect(await move(key, smart)).toMatchObject({ ok: true, record: { owner: SMART } });
    expect(sent()).toEqual({
      source: key.publicKey(),
      approvals: [
        { by: "source", signed: false, name: "move_to" },
        { by: SMART, signed: true, name: "move_to" },
      ],
    });
  });

  it("from a wallet that signs whole transactions only, to a contract account", async () => {
    const wallet = { address: key.publicKey(), signTransaction: (tx: Transaction) => tx };
    expect(await move(wallet, smart)).toMatchObject({ ok: true });
    expect(sent().source).toBe(key.publicKey());
  });

  it("between two contract accounts: the fee payer sends it, and both approve", async () => {
    const next: ContractOwner = { ...smart, address: contract(2), feePayer: Keypair.random() };
    expect(await move(smart, next)).toMatchObject({ ok: true });
    expect(sent()).toEqual({
      source: (next.feePayer as Keypair).publicKey(),
      approvals: [
        { by: next.address, signed: true, name: "move_to" },
        { by: SMART, signed: true, name: "move_to" },
      ],
    });
  });

  it("is declined when the contract's owner says no", async () => {
    signAuthEntry.mockRejectedValueOnce(new Error("no"));
    expect(await move(smart, key)).toEqual({ ok: false, error: "declined" });
    expect(send).not.toHaveBeenCalled();
  });
});

describe("a standing order of a contract account", () => {
  it("goes the same way", async () => {
    submit.mockResolvedValue({ hash: HASH, returned: nativeToScVal(7n, { type: "u64" }) });
    const order = await createOrder({
      ...places,
      mandateContractId: MANDATE,
      from: SMART,
      signer: smart,
      identifier: IDENTIFIER,
      mark: 9,
      assetId: USDC,
      amount: "5",
      everySeconds: 86_400,
      times: 3,
      firstAt: 0,
    });
    expect(order).toEqual({ id: "7", hash: HASH });
    expect(prepare.mock.calls.at(-1)![3]).toEqual({ maxFeeXlm: 3 });
    expect(send).not.toHaveBeenCalled();
  });
});

it("gives the reason when the network refuses before anybody is asked", async () => {
  prepare.mockReset().mockRejectedValue(new MergenError("not_enough"));
  await expect(sendAs(directory, smart, call)).rejects.toMatchObject({ reason: "not_enough" });
  expect(signAuthEntry).not.toHaveBeenCalled();
});
