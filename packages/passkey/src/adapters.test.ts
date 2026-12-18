import type { TransactionSigner, WalletOwner } from "@mergenpay/sdk";
import {
  Account,
  Address,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  authorizeEntry,
  hash,
  xdr,
  type Transaction,
  type contract,
} from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asOwner, asStellarWallet } from "./adapters";
import { fromBase64 } from "./bytes";
import { FakeAuthenticator } from "./fake-authenticator";
import { createPasskeyWallet, type PasskeyWallet } from "./wallet";

const CONTRACT = "CCGRXVOIROKMTYUKYB36DX4LJCLNAZWRT7PAONT3PS2DLUBM5QVK6UAT";
let device: FakeAuthenticator;
let wallet: PasskeyWallet;

beforeEach(async () => {
  device = new FakeAuthenticator();
  vi.stubGlobal("navigator", { credentials: device.credentials });
  vi.stubGlobal("isSecureContext", true);
  wallet = await createPasskeyWallet({ name: "Example wallet", sessionMs: 60_000 });
});
afterEach(() => vi.unstubAllGlobals());

function transaction(networkPassphrase: string = Networks.TESTNET): Transaction {
  return new TransactionBuilder(new Account(wallet.address, "1"), { fee: "100", networkPassphrase })
    .addOperation(Operation.bumpSequence({ bumpTo: "5" }))
    .setTimeout(60)
    .build();
}

/** What a contract asks this wallet to approve, before anybody has signed it. */
function unsignedEntry(): xdr.SorobanAuthorizationEntry {
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(CONTRACT).toScAddress(),
        functionName: "move_to",
        args: [new Address(wallet.address).toScVal()],
      }),
    ),
    subInvocations: [],
  });
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(wallet.address).toScAddress(),
        nonce: 42n,
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: invocation,
  });
}

/** The preimage that a contract client hands to a wallet for an entry. */
async function preimageOf(
  entry: xdr.SorobanAuthorizationEntry,
  networkPassphrase: string,
): Promise<string> {
  let preimage = "";
  const signer = Keypair.random();
  await authorizeEntry(
    entry,
    async (asked, digest) => {
      preimage = asked.toXdr("base64");
      return { signature: signer.sign(digest), publicKey: signer.publicKey() };
    },
    1_000,
    networkPassphrase,
  );
  return preimage;
}

describe("as the owner of a number", () => {
  it("fits @mergenpay/sdk", async () => {
    const owner: WalletOwner = asOwner(wallet);
    const signer: TransactionSigner = wallet.sign;
    expect(owner.address).toBe(wallet.address);
    const tx = transaction();
    expect(await owner.signTransaction(tx)).toBe(tx);
    await signer(tx);
    expect(tx.signatures).toHaveLength(2);
  });
});

describe("as an ordinary Stellar wallet", () => {
  it("fits the contract client of the Stellar SDK", () => {
    const shape = asStellarWallet(wallet);
    const signTransaction: contract.SignTransaction = shape.signTransaction;
    const signAuthEntry: contract.SignAuthEntry = shape.signAuthEntry;
    expect([typeof signTransaction, typeof signAuthEntry]).toEqual(["function", "function"]);
  });

  it("says which account and network it is for", async () => {
    const shape = asStellarWallet(wallet);
    expect(await shape.getAddress()).toEqual({ address: wallet.address });
    expect(await shape.getNetwork()).toEqual({
      network: "TESTNET",
      networkPassphrase: Networks.TESTNET,
    });
  });

  it("signs a transaction given as text", async () => {
    const given = transaction();
    const { signedTxXdr, signerAddress } = await asStellarWallet(wallet).signTransaction(
      given.toXdr(),
      { networkPassphrase: Networks.TESTNET, address: wallet.address },
    );
    const signed = TransactionBuilder.fromXdr(signedTxXdr, Networks.TESTNET);
    expect(signerAddress).toBe(wallet.address);
    expect(signed.hash()).toEqual(given.hash());
    expect(
      Keypair.fromPublicKey(wallet.address).verify(
        given.hash(),
        signed.signatures[0]!.signature.toBytes(),
      ),
    ).toBe(true);
  });

  it("refuses another account and another network without a prompt", async () => {
    wallet.forget();
    const shape = asStellarWallet(wallet);
    const given = transaction().toXdr();
    const other = { address: Keypair.random().publicKey() };
    await expect(shape.signTransaction(given, other)).rejects.toThrow(/another address/);
    await expect(
      shape.signTransaction(given, { networkPassphrase: Networks.PUBLIC }),
    ).rejects.toThrow(/another network/);
    expect(device.prompts).toEqual(["create", "get"]);
  });

  it("signs the preimage of a contract approval", async () => {
    const preimage = await preimageOf(unsignedEntry(), Networks.TESTNET);
    const { signedAuthEntry } = await asStellarWallet(wallet).signAuthEntry(preimage);
    expect(
      Keypair.fromPublicKey(wallet.address).verify(
        hash(fromBase64(preimage)),
        fromBase64(signedAuthEntry),
      ),
    ).toBe(true);
  });

  it("signs no approval for another network, and nothing that is not an approval", async () => {
    const shape = asStellarWallet(wallet);
    const elsewhere = await preimageOf(unsignedEntry(), Networks.PUBLIC);
    const somethingElse = xdr.HashIdPreimage.envelopeTypeContractId(
      new xdr.HashIdPreimageContractId({
        networkId: hash(Networks.TESTNET),
        contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAsset(
          xdr.Asset.assetTypeNative(),
        ),
      }),
    ).toXdr("base64");
    for (const wrong of [elsewhere, somethingElse, transaction().toXdr(), btoa("hello"), ""]) {
      await expect(shape.signAuthEntry(wrong)).rejects.toThrow();
    }
  });
});

describe("approving a call inside somebody else's transaction", () => {
  it("returns a signed copy that the SDK accepts", async () => {
    const entry = unsignedEntry();
    const signed = await wallet.signAuthEntry(entry, { validUntilLedger: 1_000 });
    const { credentials } = signed;
    if (credentials.type !== "sorobanCredentialsAddress") throw new Error("wrong credentials");
    expect(credentials.address.signatureExpirationLedger).toBe(1_000);
    expect(credentials.address.signature.type).toBe("scvVec");
    // The one that was passed in is as it was.
    if (entry.credentials.type !== "sorobanCredentialsAddress") throw new Error("changed");
    expect(entry.credentials.address.signature.type).toBe("scvVoid");
  });
});
