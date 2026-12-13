import {
  latestLedger,
  readDirectory,
  signRegisterVoucher,
  type DirectoryRead,
  type RegisterVoucher,
} from "@mergen/sdk";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

/**
 * The directory contract on Stellar testnet, as this service uses it.
 *
 * When DIRECTORY_CONTRACT_ID and ATTESTER_SECRET are set, records live in the directory
 * contract and this service does two things for them: it signs a voucher that lets one owner
 * register one identifier, and it reads records for lookups that arrive with a number. It
 * never sends a transaction: the owner's wallet does, and pays the fee. Unlinking does not
 * pass through here at all. When they are not set, the local record store stands in for the
 * contract (see record-store.ts).
 *
 * The attester key signs vouchers only. Testnet only.
 */
export type Chain = {
  contractId: string;
  rpcUrl: string;
  /** The attester's G address: the name under which its records are stored. */
  attester: string;
  /** Address-bound signatures (CAP-71, the network default from protocol 30). */
  addressBound: boolean;
  secret: string;
};

/**
 * How long a voucher can be used, in ledgers (about 5 minutes at 5 s each). The contract
 * refuses an issue time older than five minutes, so a longer-lived signature would be no use.
 */
const VOUCHER_LEDGERS = 60;
const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";

export function chainOf(env: Env): Chain | null {
  const contractId = env.DIRECTORY_CONTRACT_ID;
  const secret = env.ATTESTER_SECRET;
  if (!contractId || !secret) return null;
  if (!StrKey.isValidContract(contractId) || !StrKey.isValidEd25519SecretSeed(secret)) return null;
  return {
    contractId,
    rpcUrl: env.RPC_URL || DEFAULT_RPC_URL,
    attester: Keypair.fromSecret(secret).publicKey(),
    addressBound: env.AUTH_V2 !== "false",
    secret,
  };
}

/** The public half of the configuration, so a client can check what it is talking to. */
export function chainInfo(chain: Chain | null) {
  return chain
    ? ({ store: "stellar", contractId: chain.contractId, attester: chain.attester } as const)
    : ({ store: "stand-in" } as const);
}

/**
 * Signs the permission for `owner` to register `identifier` under this attester: one exact
 * call, usable for about five minutes. Every signed value comes from this service; nothing a
 * client sent is signed as it arrived. Returns null when the network cannot be reached.
 */
export async function signVoucher(
  chain: Chain,
  v: { identifier: string; owner: string; issuedAt: number; expiresAt: number },
): Promise<RegisterVoucher | null> {
  try {
    const ledger = await latestLedger({ rpcUrl: chain.rpcUrl });
    return await signRegisterVoucher({
      ...v,
      attesterSecret: chain.secret,
      contractId: chain.contractId,
      validUntilLedger: ledger + VOUCHER_LEDGERS,
      addressBound: chain.addressBound,
    });
  } catch {
    return null;
  }
}

/** Reads the live record for an identifier from the contract. */
export function readChain(chain: Chain, identifier: string): Promise<DirectoryRead> {
  return readDirectory(identifier, {
    rpcUrl: chain.rpcUrl,
    contractId: chain.contractId,
    attester: chain.attester,
  });
}
