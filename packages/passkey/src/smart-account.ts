/**
 * The contract behind a smart wallet: which code it is, where it lives, the call that creates
 * it, and what it says about itself. The code is OpenZeppelin's smart account for Stellar, as
 * published with smart-account-kit, and a wallet made here is one that the kit can open too.
 */
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  authorizeInvocation,
  hash,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { KNOWN_AUTH_DIGEST_SCHEMES, createWebAuthnSigner, signerToScVal } from "smart-account-kit";
import { fromBase64Url, type Bytes } from "./bytes";
import { PasskeyError } from "./errors";
import { soonest } from "./soonest";

/** The published parts that a smart wallet is made of, on one network. */
export interface SmartParts {
  /** The SHA-256 of the account's code, as hex. */
  accountCode: string;
  /** The contract that checks a passkey's signature (C...). */
  verifier: string;
}

/** stellar-accounts 0.8.0 on the test network, from the kit's list of 2026-10-25. */
const TESTNET: SmartParts = {
  accountCode: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  verifier: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
};

/** Where a smart wallet lives, and what it is made of there. */
export interface Place {
  rpcUrl: string;
  networkPassphrase: string;
  parts: SmartParts;
}

/**
 * The parts to use on a network. Throws TypeError for parts that would make a wallet which
 * this package cannot sign for: money would go in and never come out.
 */
export function partsOn(networkPassphrase: string, given?: SmartParts): SmartParts {
  if (!given) {
    if (networkPassphrase === Networks.TESTNET) return TESTNET;
    throw new TypeError(
      "Name the code and the verifier of smart wallets on this network (`parts`).",
    );
  }
  // Stellar writes a hash in small letters, and that is what it is compared with.
  const accountCode = given.accountCode.toLowerCase();
  if (!Object.hasOwn(KNOWN_AUTH_DIGEST_SCHEMES, accountCode)) {
    throw new TypeError(
      "No way is known to sign for a wallet with this code (`parts.accountCode`).",
    );
  }
  if (!StrKey.isValidContract(given.verifier)) {
    throw new TypeError("The verifier is not the address of a contract (`parts.verifier`).");
  }
  return { accountCode, verifier: given.verifier };
}

/**
 * The name under which every smart wallet of the kit is created. Its key is public on purpose:
 * it signs nothing but "create this one", it owns nothing, and because everybody uses the same
 * one, the address of a wallet can be worked out from its passkey's id alone.
 */
const creator = Keypair.fromRawEd25519Seed(hash("openzeppelin-smart-account-kit"));

const nameOf = (credentialId: string) =>
  xdr.ContractIdPreimage.contractIdPreimageFromAddress(
    new xdr.ContractIdPreimageFromAddress({
      address: new Address(creator.publicKey()).toScAddress(),
      salt: hash(fromBase64Url(credentialId)),
    }),
  );

/** Where the smart wallet of a passkey lives, whether it is there yet or not (C...). */
export function addressOfPasskey(credentialId: string, networkPassphrase: string): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(networkPassphrase),
      contractIdPreimage: nameOf(credentialId),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

type Passkey = { credentialId: string; publicKey: Bytes };

/** A passkey in the words of the account's code: who checks it, its public key and its id. */
export const signerOf = ({ credentialId, publicKey }: Passkey, parts: SmartParts) =>
  createWebAuthnSigner(parts.verifier, publicKey, credentialId);

/** How long the creation can be sent, in ledgers: about ten minutes. */
const CREATION_LEDGERS = 120;

/**
 * The call that creates the wallet of a passkey, signed by the creator and ready for anybody to
 * send. The wallet obeys this passkey and nothing else. `ledger` is the newest one.
 */
export async function creationOf(
  passkey: Passkey,
  { networkPassphrase, parts }: Place,
  ledger: number,
): Promise<xdr.Operation> {
  const create = new xdr.CreateContractArgsV2({
    contractIdPreimage: nameOf(passkey.credentialId),
    executable: xdr.ContractExecutable.contractExecutableWasm(
      xdr.decodeBytes(parts.accountCode, "hex"),
    ),
    // Its signers, and its policies: none.
    constructorArgs: [
      xdr.ScVal.scvVec([signerToScVal(signerOf(passkey, parts))]),
      xdr.ScVal.scvMap([]),
    ],
  });
  const approval = await authorizeInvocation({
    signer: creator,
    validUntilLedgerSeq: ledger + CREATION_LEDGERS,
    invocation: new xdr.SorobanAuthorizedInvocation({
      function:
        xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(create),
      subInvocations: [],
    }),
    networkPassphrase,
  });
  return Operation.invokeHostFunction({
    func: xdr.HostFunction.hostFunctionTypeCreateContractV2(create),
    auth: [approval],
  });
}

const serverOf = ({ rpcUrl }: Place) =>
  new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });

/**
 * The public key of the one passkey that a smart wallet obeys, or null when there is no wallet
 * at this address, and the newest ledger. Throws PasskeyError: "offline" when Stellar could not
 * be asked, and "not_found" for a contract that is not the plain kind of wallet made here.
 *
 * Everybody can create something at an address before its owner does. So this insists on what
 * makes it theirs: the published code, a single rule, and in it this passkey's id and nothing
 * else. Whose key stands beside that id is for the caller to check: it is the answer. What the
 * contract did before it looked like this is not checked here (see the README).
 */
export async function ownerOf(
  address: string,
  credentialId: string,
  place: Place,
): Promise<{ publicKey: Bytes | null; ledger: number }> {
  const { networkPassphrase, parts } = place;
  const server = serverOf(place);
  /**
   * Asks the contract a question. Nothing is signed, sent or paid for. Undefined when the
   * contract has no answer to it, which is an answer too: it is not a wallet of this kind.
   * Throws only when the server could not be asked.
   */
  const read = async (question: string, ...args: xdr.ScVal[]): Promise<unknown> => {
    const tx = new TransactionBuilder(new Account(creator.publicKey(), "0"), {
      fee: BASE_FEE,
      networkPassphrase,
    })
      .addOperation(new Contract(address).call(question, ...args))
      .setTimeout(30)
      .build();
    const answer = await soonest(() => server.simulateTransaction(tx));
    if (rpc.Api.isSimulationError(answer) || !answer.result) return undefined;
    return scValToNative(answer.result.retval);
  };
  const another = () => {
    const cause = new Error("The contract at this address is not a wallet with this one passkey.");
    return new PasskeyError("not_found", { cause });
  };

  let code: string | null;
  let ledger: number;
  try {
    ({ code, ledger } = await codeAt(server, address));
  } catch (cause) {
    throw new PasskeyError("offline", { cause });
  }
  if (code === null) return { publicKey: null, ledger };
  // The code first: a contract with other code is asked nothing, whatever it would say.
  if (code !== parts.accountCode) throw another();

  let rules: unknown;
  let rule: unknown;
  try {
    [rules, rule] = await Promise.all([
      read("get_context_rules_count"),
      read("get_context_rule", nativeToScVal(0, { type: "u32" })),
    ]);
  } catch (cause) {
    throw new PasskeyError("offline", { cause });
  }
  const publicKey = onlyPasskeyOf(rule, parts.verifier, fromBase64Url(credentialId));
  if (Number(rules) !== 1 || !publicKey) throw another();
  return { publicKey, ledger };
}

/** The hash of the code a contract runs, "" for one without code of its own, null for none. */
async function codeAt(
  server: rpc.Server,
  address: string,
): Promise<{ code: string | null; ledger: number }> {
  const footprint = new Contract(address).getFootprint();
  const { entries, latestLedger: ledger } = await soonest(() => server.getLedgerEntries(footprint));
  const data = entries[0]?.val;
  if (!data) return { code: null, ledger };
  const value = data.type === "contractData" ? data.contractData.val : null;
  const executable = value?.type === "scvContractInstance" ? value.instance.executable : null;
  const code =
    executable?.type === "contractExecutableWasm"
      ? xdr.encodeBytes(executable.wasmHash.toBytes(), "hex")
      : "";
  return { code, ledger };
}

/** The public key in a rule that names this passkey and nothing else, or null. */
function onlyPasskeyOf(rule: unknown, verifier: string, id: Bytes): Bytes | null {
  const { signers, policies, valid_until } = (rule ?? {}) as Record<string, unknown>;
  if (!Array.isArray(signers) || signers.length !== 1) return null;
  if (!Array.isArray(policies) || policies.length !== 0 || valid_until != null) return null;
  const [kind, checkedBy, data] = signers[0] as [string, string, Uint8Array];
  if (kind !== "External" || checkedBy !== verifier || !(data instanceof Uint8Array)) return null;
  // The passkey's public key (65 bytes), and after it the passkey's id.
  const same = data.length === 65 + id.length && id.every((byte, i) => data[65 + i] === byte);
  return same ? new Uint8Array(data.subarray(0, 65)) : null;
}
