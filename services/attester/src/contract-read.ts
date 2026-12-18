import { contractErrorCode } from "@mergenpay/sdk";
import {
  Account,
  BASE_FEE,
  Contract,
  scValToNative,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

/** A contract on one network, and the servers that can be asked about it, in order. */
export type ContractAt = {
  contractId: string;
  networkPassphrase: string;
  rpcUrls: readonly string[];
};

/** Nobody answered, or not in a way that can be read. */
export class NoAnswer extends Error {
  override readonly name = "NoAnswer";
}

/** The contract itself said no. */
export class Refused extends Error {
  override readonly name = "Refused";
  constructor(readonly code: number | null) {
    super("the contract refused the call");
  }
}

/** The account a read is made as. It has no key and does not exist: a read needs neither. */
const NOBODY = StrKey.encodeEd25519PublicKey(new Uint8Array(32));

/**
 * Asks a contract something by simulating the call: no key, no fee, and nothing is written.
 * The next server is asked only when one does not answer. Throws NoAnswer or Refused.
 */
export async function readContract(
  at: ContractAt,
  method: string,
  args: xdr.ScVal[],
  timeoutMs: number,
): Promise<unknown> {
  const transaction = new TransactionBuilder(new Account(NOBODY, "0"), {
    fee: BASE_FEE,
    networkPassphrase: at.networkPassphrase,
  })
    .addOperation(new Contract(at.contractId).call(method, ...args))
    .setTimeout(30)
    .build()
    .toXDR();
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "simulateTransaction",
    params: { transaction },
  });
  for (const url of at.rpcUrls) {
    const result = await ask(url, body, timeoutMs);
    if (!result) continue;
    if (typeof result.error === "string") throw new Refused(contractErrorCode(result.error));
    const returned = Array.isArray(result.results) ? (result.results[0] as unknown) : null;
    const value = (returned as { xdr?: unknown } | null)?.xdr;
    if (typeof value === "string") return scValToNative(xdr.ScVal.fromXDR(value, "base64"));
  }
  throw new NoAnswer();
}

async function ask(
  url: string,
  body: string,
  timeoutMs: number,
): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const { result } = (await res.json()) as { result?: unknown };
    return typeof result === "object" && result !== null
      ? (result as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
