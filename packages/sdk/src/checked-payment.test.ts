import {
  Address,
  Keypair,
  Networks,
  StrKey,
  authorizeInvocation,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  MAX_NOTE_BYTES,
  buildLinkOperation,
  buildPayOperation,
  noteFits,
  prepareCheckedPayment,
} from "./checked-payment";
import { registerArgs, registerInvocation, type RegisterVoucher } from "./directory";

const DIRECTORY = StrKey.encodeContract(new Uint8Array(32).fill(7));
const PAY = StrKey.encodeContract(new Uint8Array(32).fill(9));
const XLM = StrKey.encodeContract(new Uint8Array(32).fill(3));
const USDC = StrKey.encodeContract(new Uint8Array(32).fill(4));
const IDENTIFIER = "ab".repeat(32);

const attester = Keypair.random();
const owner = Keypair.random();
const payer = Keypair.random();

const FIELDS = {
  contractId: DIRECTORY,
  attester: attester.publicKey(),
  identifier: IDENTIFIER,
  owner: owner.publicKey(),
  expiresAt: 1_800_000_000,
  issuedAt: 1_799_990_000,
};
const EXPECT = {
  contractId: DIRECTORY,
  attester: attester.publicKey(),
  owner: owner.publicKey(),
};

async function voucherFor(over: Partial<typeof FIELDS> = {}): Promise<RegisterVoucher> {
  const entry = await authorizeInvocation({
    signer: attester,
    validUntilLedgerSeq: 1000,
    invocation: registerInvocation({ ...FIELDS, ...over }),
    networkPassphrase: Networks.TESTNET,
  });
  return { ...FIELDS, authEntry: entry.toXdr("base64") };
}

/** The contract call inside an operation, in plain values. */
function callOf(operation: xdr.Operation) {
  const { body } = operation;
  if (body.type !== "invokeHostFunction") throw new Error("not a contract call");
  const { hostFunction, auth } = body.invokeHostFunctionOp;
  if (hostFunction.type !== "hostFunctionTypeInvokeContract") throw new Error("not a call");
  const { contractAddress, functionName, args } = hostFunction.invokeContract;
  return {
    contract: Address.fromScAddress(contractAddress).toString(),
    name: functionName.toString(),
    args,
    auth,
  };
}

/** An approval as "contract.function", with what it allows underneath. */
type Tree = { call: string; args: xdr.ScVal[]; inside: Tree[] };
function treeOf(invocation: xdr.SorobanAuthorizedInvocation): Tree {
  const fn = invocation.function;
  if (fn.type !== "sorobanAuthorizedFunctionTypeContractFn") throw new Error("not a call");
  const { contractAddress, functionName, args } = fn.contractFn;
  return {
    call: `${Address.fromScAddress(contractAddress).toString()}.${functionName.toString()}`,
    args,
    inside: invocation.subInvocations.map(treeOf),
  };
}

describe("linking through the pay contract", () => {
  it("asks the owner for one approval that covers the link and the dollar line", async () => {
    const voucher = await voucherFor();
    const op = callOf(buildLinkOperation(voucher, EXPECT, { payContractId: PAY, lines: [USDC] }));
    expect(op.contract).toBe(PAY);
    expect(op.name).toBe("link");
    // The directory's own arguments first, in its order, and then the lines to open.
    const lines = xdr.ScVal.scvVec([new Address(USDC).toScVal()]);
    expect(op.args.map((a) => a.toXdr("base64"))).toEqual(
      [...registerArgs(FIELDS), lines].map((a) => a.toXdr("base64")),
    );

    expect(op.auth).toHaveLength(2);
    const [bySource, byAttester] = op.auth;
    expect(bySource!.credentials.type).toBe("sorobanCredentialsSourceAccount");
    const tree = treeOf(bySource!.rootInvocation);
    expect(tree.call).toBe(`${PAY}.link`);
    expect(tree.inside.map((t) => t.call)).toEqual([`${DIRECTORY}.register`, `${USDC}.trust`]);
    expect(tree.inside[1]!.args.map((a) => scValToNative(a) as unknown)).toEqual([
      owner.publicKey(),
    ]);
    // The attester's part is the voucher as it came: one `register` call and nothing else.
    expect(byAttester!.toXdr("base64")).toBe(voucher.authEntry);
  });

  it("links without a line when there is nothing to open", async () => {
    const op = callOf(
      buildLinkOperation(await voucherFor(), EXPECT, { payContractId: PAY, lines: [] }),
    );
    expect(scValToNative(op.args.at(-1)!)).toEqual([]);
    expect(treeOf(op.auth[0]!.rootInvocation).inside.map((t) => t.call)).toEqual([
      `${DIRECTORY}.register`,
    ]);
  });

  it("refuses a voucher that was signed for another call", async () => {
    const link = { payContractId: PAY, lines: [USDC] };
    const longer = await voucherFor({ expiresAt: FIELDS.expiresAt + 1 });
    expect(() => buildLinkOperation(longer, EXPECT, link)).toThrow("bad_voucher");
    const elsewhere = { ...EXPECT, contractId: PAY };
    const voucher = await voucherFor();
    expect(() => buildLinkOperation(voucher, elsewhere, link)).toThrow("bad_voucher");
  });
});

describe("a payment through the pay contract", () => {
  const PAYMENT = {
    payContractId: PAY,
    attester: attester.publicKey(),
    identifier: IDENTIFIER,
    from: payer.publicKey(),
    to: owner.publicKey(),
    assetId: USDC,
    amount: "1.5",
    acceptNewOwner: true,
  };

  it("names the asset, the amount, the recipient and the note", () => {
    const op = callOf(buildPayOperation({ ...PAYMENT, note: "Lunch, thanks" }));
    expect(op.contract).toBe(PAY);
    expect(op.name).toBe("pay");
    const values = op.args.map((a) => scValToNative(a) as unknown);
    expect(values[0]).toBe(payer.publicKey());
    expect(values[2]).toEqual([attester.publicKey()]);
    expect(values.slice(3)).toEqual([
      0n,
      USDC,
      15_000_000n,
      owner.publicKey(),
      true,
      "Lunch, thanks",
      null,
    ]);
  });

  it("says what the payment is worth, when the payer wants Stellar to check that too", () => {
    const worth = { dollars: "5", maxOffPercent: 1.5 };
    const op = callOf(buildPayOperation({ ...PAYMENT, assetId: XLM, worth }));
    expect(scValToNative(op.args.at(-1)!)).toEqual({ dollars: 50_000_000n, max_off_bps: 150 });
    // The contract allows 5% and not more, and something has to be worth something.
    for (const bad of [
      { dollars: "5", maxOffPercent: 5.1 },
      { dollars: "5", maxOffPercent: -1 },
      { dollars: "5", maxOffPercent: Number.NaN },
      { dollars: "0", maxOffPercent: 1 },
    ]) {
      expect(() => buildPayOperation({ ...PAYMENT, worth: bad })).toThrow(/rejected/);
    }
  });

  it("sends no note at all when there is none", () => {
    for (const note of [undefined, ""]) {
      const op = callOf(buildPayOperation({ ...PAYMENT, assetId: XLM, note }));
      expect(op.args.at(-2)!.toXdr("base64")).toBe(xdr.ScVal.scvVoid().toXdr("base64"));
    }
  });

  it("counts a note in bytes, and refuses one that is too long", () => {
    const full = "x".repeat(MAX_NOTE_BYTES);
    expect(noteFits(full)).toBe(true);
    expect(noteFits(`${full}x`)).toBe(false);
    expect(noteFits("ğ".repeat(MAX_NOTE_BYTES / 2))).toBe(true);
    expect(noteFits("ğ".repeat(MAX_NOTE_BYTES / 2 + 1))).toBe(false);
    expect(() => buildPayOperation({ ...PAYMENT, note: full })).not.toThrow();
    expect(() => buildPayOperation({ ...PAYMENT, note: `${full}x` })).toThrow("rejected");
  });

  it("refuses what is not an amount, before anything is asked of the network", async () => {
    for (const amount of ["0", "0.0000000", "-1", "", "1,5", "1.12345678", "1e3", "abc"]) {
      await expect(
        prepareCheckedPayment({ ...PAYMENT, amount, rpcUrl: "http://127.0.0.1:9" }),
      ).rejects.toMatchObject({ reason: "rejected" });
    }
    const smallest = callOf(buildPayOperation({ ...PAYMENT, amount: "0.0000001" }));
    expect(smallest.args[5]!.toXdr("base64")).toBe(
      nativeToScVal(1n, { type: "i128" }).toXdr("base64"),
    );
  });
});
