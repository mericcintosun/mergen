import {
  Address,
  Keypair,
  StrKey,
  inspectAuthEntry,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  addressOf,
  approveTree,
  canSignEntry,
  isContractOwner,
  isKeypair,
  signerOf,
} from "./owner";

// A program that uses require() and this package get two builds of Stellar's SDK in one process.
// The key below comes from the other build, as such a program would hand it over.

type Sdk = typeof import("@stellar/stellar-sdk");
// This package is typed without Node, so the built-in is asked for by a plain string.
const { createRequire } = (await import("node:module" as string)) as {
  createRequire: (from: string) => (id: string) => Sdk;
};
const required = createRequire(import.meta.url)("@stellar/stellar-sdk");

const tree = new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
    new xdr.InvokeContractArgs({
      contractAddress: Address.fromString(
        StrKey.encodeContract(new Uint8Array(32).fill(7)),
      ).toScAddress(),
      functionName: "register",
      args: [],
    }),
  ),
  subInvocations: [],
});

describe("a key from require()", () => {
  const key = required.Keypair.random();

  it("is of another class, and still a key", () => {
    expect(key).not.toBeInstanceOf(Keypair);
    expect(isKeypair(key)).toBe(true);
    expect(isContractOwner(key)).toBe(false);
    expect(addressOf(key)).toBe(key.publicKey());
    expect(signerOf(key)).toBe(key);
    expect(canSignEntry(key)).toBe(true);
  });

  it("approves one call tree", async () => {
    const entry = await approveTree(key, tree, {}, 1000);
    expect(inspectAuthEntry(entry)).toMatchObject({ address: key.publicKey(), signed: true });
  });
});

it("does not take a wallet for a key", () => {
  const address = Keypair.random().publicKey();
  const signTransaction = (tx: Transaction) => tx;
  const wallet = { address, signTransaction };
  expect(isKeypair(wallet)).toBe(false);
  expect(addressOf(wallet)).toBe(address);
  expect(signerOf(wallet)).toBe(signTransaction);
  expect(canSignEntry(wallet)).toBe(false);
});
