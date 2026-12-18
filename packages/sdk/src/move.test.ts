import {
  Address,
  Keypair,
  StrKey,
  authorizeEntry,
  hash,
  inspectAuthEntry,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { base64ToBytes, bytesToBase64 } from "@mergenpay/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as callModule from "./contract-call";
import * as directoryModule from "./directory";
import { MergenError } from "./errors";
import { moveNumber } from "./move";
import type { AuthEntrySigner, WalletOwner } from "./owner";
import { walletEntrySigner } from "./wallet";

// Who approves what in a move, in both directions. The network is replaced; the whole thing
// runs on testnet in examples/ and in the repository's chain scripts.
vi.mock("./contract-call", async (original) => ({
  ...(await original<typeof callModule>()),
  send: vi.fn(),
}));
vi.mock("./directory", async (original) => ({
  ...(await original<typeof directoryModule>()),
  readDirectory: vi.fn(),
  latestLedger: vi.fn(async () => 1000),
}));
const send = vi.mocked(callModule.send);
const read = vi.mocked(directoryModule.readDirectory);

const contract = (byte: number) => StrKey.encodeContract(new Uint8Array(32).fill(byte));
const DIRECTORY = contract(7);
const PAY = contract(9);
const XLM = contract(3);
const USDC = contract(4);
const IDENTIFIER = "ab".repeat(32);
const HASH = "cd".repeat(32);
const attester = Keypair.random().publicKey();
const oldKey = Keypair.random();
const newKey = Keypair.random();

const places = {
  attesterUrl: "https://numbers.example",
  directory: { rpcUrl: "http://127.0.0.1:9", contractId: DIRECTORY, attester },
  pay: {
    payContractId: PAY,
    assets: [
      { code: "XLM", contractId: XLM, issuer: null },
      { code: "USDC", contractId: USDC, issuer: Keypair.random().publicKey() },
    ],
  },
};
const recordOf = (owner: string) => ({
  status: "found" as const,
  attester,
  record: {
    owner,
    ownerSince: 1_799_000_000,
    verifiedAt: 1_799_000_000,
    expiresAt: 1_800_000_000,
    keyVersion: 1,
    discoverable: true,
    muxedId: null,
    mark: 99,
    markSince: 1_798_000_000,
  },
});

/** A wallet that can sign transactions only, or entries as well. */
const wallet = (key: Keypair, signAuthEntry?: AuthEntrySigner): WalletOwner => ({
  address: key.publicKey(),
  signTransaction: (tx) => {
    tx.sign(key);
    return tx;
  },
  ...(signAuthEntry ? { signAuthEntry } : {}),
});
const entrySigner =
  (key: Keypair): AuthEntrySigner =>
  async (entryXdr, { networkPassphrase, validUntilLedger }) => {
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(entryXdr, "base64");
    return (await authorizeEntry(entry, key, validUntilLedger, networkPassphrase)).toXdr("base64");
  };

type Tree = { call: string; inside: Tree[] };
function treeOf(invocation: xdr.SorobanAuthorizedInvocation): Tree {
  const fn = invocation.function;
  if (fn.type !== "sorobanAuthorizedFunctionTypeContractFn") throw new Error("not a call");
  const { contractAddress, functionName } = fn.contractFn;
  return {
    call: `${Address.fromScAddress(contractAddress).toString()}.${functionName.toString()}`,
    inside: invocation.subInvocations.map(treeOf),
  };
}

/** What was handed to the network: who sent it, the call, and the two approvals. */
function sent() {
  const [, source, operation] = send.mock.lastCall!;
  if (operation.body.type !== "invokeHostFunction") throw new Error("not a call");
  const { hostFunction, auth } = operation.body.invokeHostFunctionOp;
  if (hostFunction.type !== "hostFunctionTypeInvokeContract") throw new Error("not a call");
  const { contractAddress, functionName, args } = hostFunction.invokeContract;
  const [bySource, byOther] = auth as [
    xdr.SorobanAuthorizationEntry,
    xdr.SorobanAuthorizationEntry,
  ];
  return {
    source,
    call: `${Address.fromScAddress(contractAddress).toString()}.${functionName.toString()}`,
    args: args.map((a) => scValToNative(a) as unknown),
    bySource: treeOf(bySource.rootInvocation),
    byOther: treeOf(byOther.rootInvocation),
    other: inspectAuthEntry(byOther),
  };
}
const TAKING: Tree = {
  call: `${PAY}.move_link`,
  inside: [
    { call: `${DIRECTORY}.move_to`, inside: [] },
    { call: `${USDC}.trust`, inside: [] },
  ],
};
const MOVING: Tree = { call: `${DIRECTORY}.move_to`, inside: [] };

const move = (from: Keypair | WalletOwner, to: Keypair | WalletOwner) =>
  moveNumber({ ...places, identifier: IDENTIFIER, from, to });

beforeEach(() => {
  send.mockReset().mockResolvedValue({ hash: HASH });
  read
    .mockReset()
    .mockResolvedValueOnce(recordOf(oldKey.publicKey()))
    .mockResolvedValue(recordOf(newKey.publicKey()));
});

describe("moving a number to another wallet", () => {
  it("is sent by the new wallet when the old one can approve on its own", async () => {
    const result = await move(oldKey, wallet(newKey));
    expect(result).toMatchObject({
      ok: true,
      hash: HASH,
      record: { owner: newKey.publicKey(), mark: 99, markSince: "2026-12-23T04:26:40.000Z" },
    });
    const { source, call, args, bySource, byOther, other } = sent();
    expect(source).toBe(newKey.publicKey());
    expect(call).toBe(`${PAY}.move_link`);
    expect(args[0]).toBe(attester);
    expect(args[2]).toBe(newKey.publicKey());
    expect(args.slice(3)).toEqual([null, [USDC]]);
    // The new wallet takes the number and opens a dollar line. The old one lets this number go
    // to this wallet, and nothing else.
    expect(bySource).toEqual(TAKING);
    expect(byOther).toEqual(MOVING);
    expect(other).toMatchObject({ address: oldKey.publicKey(), signed: true });
  });

  it("is sent by the old wallet when that one can only sign transactions", async () => {
    expect(await move(wallet(oldKey), newKey)).toMatchObject({ ok: true });
    const { source, bySource, byOther, other } = sent();
    expect(source).toBe(oldKey.publicKey());
    expect(bySource).toEqual(MOVING);
    expect(byOther).toEqual(TAKING);
    expect(other).toMatchObject({ address: newKey.publicKey(), signed: true });
  });

  it("works with a wallet that signs entries, and takes only its answer to the question", async () => {
    expect(await move(wallet(oldKey, entrySigner(oldKey)), newKey)).toMatchObject({ ok: true });
    expect(sent().other).toMatchObject({ address: oldKey.publicKey(), signed: true });

    // What the wallet signed for an earlier move, to somebody else.
    const before = (send.mock.lastCall![2].body as { invokeHostFunctionOp: { auth: unknown[] } })
      .invokeHostFunctionOp.auth[1] as xdr.SorobanAuthorizationEntry;
    const elsewhere = new xdr.SorobanAuthorizationEntry({
      credentials: before.credentials,
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: before.rootInvocation.function,
        subInvocations: [before.rootInvocation],
      }),
    });
    const answers: AuthEntrySigner[] = [
      async (entry) => entry, // gave it back unsigned
      async () => "not an entry",
      async () => elsewhere.toXdr("base64"), // another approval than it was asked for
      async () => Promise.reject(new Error("the person said no")),
    ];
    for (const answer of answers) {
      send.mockClear();
      read.mockReset().mockResolvedValue(recordOf(oldKey.publicKey()));
      expect(await move(wallet(oldKey, answer), newKey)).toEqual({ ok: false, error: "declined" });
      expect(send).not.toHaveBeenCalled();
    }
  });

  it("works with the standard signAuthEntry of a browser wallet", async () => {
    const standard =
      (key: Keypair) =>
      async (preimageXdr: string): Promise<{ signedAuthEntry: string }> => {
        const signature = key.sign(hash(base64ToBytes(preimageXdr)));
        return { signedAuthEntry: bytesToBase64(signature) };
      };
    const signer = walletEntrySigner(oldKey.publicKey(), standard(oldKey));
    expect(await move(wallet(oldKey, signer), newKey)).toMatchObject({ ok: true });
    expect(sent().other).toMatchObject({ address: oldKey.publicKey(), signed: true });

    // Another account of the same wallet answered: its signature does not fit.
    read.mockReset().mockResolvedValue(recordOf(oldKey.publicKey()));
    const wrong = walletEntrySigner(oldKey.publicKey(), standard(Keypair.random()));
    expect(await move(wallet(oldKey, wrong), newKey)).toEqual({ ok: false, error: "declined" });
  });

  it("does not start when there is nothing to move, or nobody to approve it", async () => {
    expect(await move(oldKey, oldKey)).toEqual({ ok: false, error: "same_wallet" });
    expect(await move(wallet(oldKey), wallet(newKey))).toEqual({ ok: false, error: "declined" });
    read.mockReset().mockResolvedValue({ status: "none" });
    expect(await move(oldKey, newKey)).toEqual({ ok: false, error: "not_found" });
    read.mockReset().mockResolvedValue(recordOf(Keypair.random().publicKey()));
    expect(await move(oldKey, newKey)).toEqual({ ok: false, error: "not_found" });
    expect(send).not.toHaveBeenCalled();
  });

  it("says what is known when it did not go through", async () => {
    const cases: [MergenError, object][] = [
      [new MergenError("declined"), { ok: false, error: "declined" }],
      [new MergenError("low_reserve", 14), { ok: false, error: "low_reserve" }],
      [new MergenError("not_authorized", 107), { ok: false, error: "not_found" }],
      [new MergenError("failed", null, HASH), { ok: false, error: "unavailable" }],
      [new MergenError("timeout", null, HASH), { ok: false, error: "timeout", hash: HASH }],
    ];
    for (const [error, expected] of cases) {
      send.mockReset().mockRejectedValue(error);
      read.mockReset().mockResolvedValue(recordOf(oldKey.publicKey()));
      expect(await move(oldKey, newKey)).toEqual(expected);
    }
  });
});
