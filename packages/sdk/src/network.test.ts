import {
  Account,
  Keypair,
  Networks,
  SorobanDataBuilder,
  StrKey,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import { bytesToHex } from "@mergenpay/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as stellar from "@stellar/stellar-sdk";
import { prepareCheckedPayment } from "./checked-payment";
import { signRegisterVoucher } from "./directory";

// The main network is used only when a caller names it. Everything else stays on testnet.
vi.mock("@stellar/stellar-sdk", async (original) => {
  const real = await original<typeof import("@stellar/stellar-sdk")>();
  return { ...real, authorizeInvocation: vi.fn(real.authorizeInvocation) };
});

const attester = Keypair.random();
const payer = Keypair.random();
const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const VOUCHER = {
  attesterSecret: attester.secret(),
  contractId: CONTRACT,
  identifier: "ab".repeat(32),
  owner: Keypair.random().publicKey(),
  expiresAt: 1_800_000_000,
  issuedAt: 1_799_990_000,
  validUntilLedger: 1000,
};
const PAYMENT = {
  rpcUrl: "https://rpc.example",
  payContractId: CONTRACT,
  attester: attester.publicKey(),
  identifier: "ab".repeat(32),
  from: payer.publicKey(),
  to: Keypair.random().publicKey(),
  assetId: CONTRACT,
  amount: "1",
  acceptNewOwner: false,
};

afterEach(() => vi.restoreAllMocks());

describe("the network a transaction is for", () => {
  it("is the test network unless the main network is named", async () => {
    const signed = vi.mocked(stellar.authorizeInvocation);
    await signRegisterVoucher(VOUCHER);
    expect(signed.mock.lastCall?.[0]).toMatchObject({ networkPassphrase: Networks.TESTNET });
    await signRegisterVoucher({ ...VOUCHER, networkPassphrase: Networks.PUBLIC });
    expect(signed.mock.lastCall?.[0]).toMatchObject({ networkPassphrase: Networks.PUBLIC });
  });

  it("is the one a payment is built for, so a signature is good on that network only", async () => {
    vi.spyOn(rpc.Server.prototype, "getAccount").mockImplementation(
      async (id) => new Account(id, "7"),
    );
    vi.spyOn(rpc.Server.prototype, "simulateTransaction").mockResolvedValue({
      _parsed: true,
      id: "1",
      latestLedger: 1000,
      events: [],
      transactionData: new SorobanDataBuilder(),
      minResourceFee: "100",
      result: { auth: [], retval: xdr.ScVal.scvVoid() },
    });
    const test = await prepareCheckedPayment(PAYMENT);
    const main = await prepareCheckedPayment({ ...PAYMENT, networkPassphrase: Networks.PUBLIC });
    expect(test.networkPassphrase).toBe(Networks.TESTNET);
    expect(main.networkPassphrase).toBe(Networks.PUBLIC);
    // The same payment signed for one network has another hash than for the other.
    expect(bytesToHex(main.hash())).not.toBe(bytesToHex(test.hash()));
  });
});
