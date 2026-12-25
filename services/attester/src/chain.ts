import type { LookupKey } from "@mergenpay/core";
import {
  MAINNET,
  latestLedger,
  readDirectory,
  signRegisterVoucher,
  type DirectoryRead,
  type RegisterVoucher,
  type TelegramAttester,
} from "@mergenpay/sdk";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { slotIdentifier, type Slot } from "./demo-numbers";
import { modeOfKey } from "./derive";
import { networkOf, passphraseOf, type Network, type Settings } from "./settings";

/**
 * The directory contract on Stellar, as this service uses it.
 *
 * Records live in the directory contract when DIRECTORY_CONTRACT_ID is set together with the
 * attester. The attester is either a key (ATTESTER_SECRET) or only its public address
 * (ATTESTER_ADDRESS):
 *
 * - With the key, the service signs a voucher that lets one owner register one made-up number,
 *   and reads records for lookups that arrive with a number.
 * - With the address alone it only reads. The main network always works this way: a key that is
 *   set there by mistake is not even looked at.
 *
 * With TELEGRAM_ATTESTER, on the test network, a contract vouches for real numbers. Then only
 * its records count for those, and this attester's for made-up ones. With PRACTICE_ATTESTER a
 * second one vouches for the practice numbers, and for no other.
 *
 * It never sends a transaction: the owner's wallet does, and pays the fee. Unlinking does not
 * pass through here at all. When the contract or the attester is missing, the local record
 * store stands in for the contract (see record-store.ts), on the test network only.
 */
export type Chain = {
  network: Network;
  networkPassphrase: string;
  contractId: string;
  rpcUrl: string;
  /** Asked when `rpcUrl` cannot answer, or null. */
  fallbackRpcUrl: string | null;
  /** The attester's G address: the name under which its records are stored. */
  attester: string;
  /**
   * The contract that vouches for real numbers, or null where there is none. An app is told the
   * same things, and `vouchingFor` of the SDK says which of them counts for a number.
   */
  telegram: TelegramAttester | null;
  /** The one that vouches for practice numbers, or null. */
  practice: TelegramAttester | null;
  /** Address-bound signatures (CAP-71, the network default from protocol 30). */
  addressBound: boolean;
  /** The key that signs vouchers, or null on a host that only reads. */
  secret: string | null;
};

/**
 * How long a voucher can be used, in ledgers (about 5 minutes at 5 s each). The contract
 * refuses an issue time older than five minutes, so a longer-lived signature would be no use.
 */
const VOUCHER_LEDGERS = 60;
const DEFAULT_TESTNET_RPC_URL = "https://soroban-testnet.stellar.org";
/**
 * How long the first RPC has for one question when there is a second one to ask. Without a
 * second one it has the SDK's usual time.
 */
const FIRST_TRY_MS = 2_500;

export function chainOf(env: Settings): Chain | null {
  const network = networkOf(env);
  const contractId = env.DIRECTORY_CONTRACT_ID;
  if (!contractId || !StrKey.isValidContract(contractId)) return null;

  const attester = attesterOf(env, network);
  if (!attester) return null;

  // The main network has none of these contracts, so one that is set there by mistake is not
  // looked at.
  const [real, pretend] =
    network === "mainnet" ? [] : [env.TELEGRAM_ATTESTER, env.PRACTICE_ATTESTER];
  // A mistake here must not bring our own word for real numbers back, so nothing is read at all.
  // The same goes for one address in both places: everybody could vouch for real numbers then.
  const wrong = [real, pretend].some((id) => id && !StrKey.isValidContract(id));
  if (wrong || (real && real === pretend)) return null;
  // Reading needs no login, so the app that people log in to stays empty.
  const vouching = (contract?: string) =>
    contract ? { contractId: contract, app: "", insteadOf: attester.attester } : null;

  const [first, second] = network === "mainnet" ? MAINNET.rpcUrls : [DEFAULT_TESTNET_RPC_URL];
  return {
    network,
    networkPassphrase: passphraseOf(env),
    contractId,
    rpcUrl: env.RPC_URL || first!,
    fallbackRpcUrl: env.RPC_URL_FALLBACK || second || null,
    addressBound: env.AUTH_V2 !== "false",
    telegram: vouching(real),
    practice: vouching(pretend),
    ...attester,
  };
}

/** The attester, with its key or without. On the main network the key is never read. */
function attesterOf(env: Settings, network: Network): Pick<Chain, "attester" | "secret"> | null {
  const secret = network === "mainnet" ? "" : env.ATTESTER_SECRET;
  if (secret) {
    if (!StrKey.isValidEd25519SecretSeed(secret)) return null;
    return { attester: Keypair.fromSecret(secret).publicKey(), secret };
  }
  const address = env.ATTESTER_ADDRESS;
  return address && StrKey.isValidEd25519PublicKey(address)
    ? { attester: address, secret: null }
    : null;
}

/** The public half of the configuration, so a client can check what it is talking to. */
export function chainInfo(chain: Chain | null) {
  if (!chain) return { store: "stand-in" } as const;
  const { contractId, attester, telegram, practice } = chain;
  return {
    store: "stellar",
    contractId,
    attester,
    ...(telegram ? { telegram: telegram.contractId } : {}),
    ...(practice ? { practice: practice.contractId } : {}),
  } as const;
}

/**
 * Signs the permission for `owner` to register ONE DEMO NUMBER under this attester: one exact
 * call, usable for about five minutes. Every signed value but the owner's address comes from
 * this service. Returns null when the network cannot be reached.
 *
 * This is the only place where the attester's key signs a voucher. It takes neither a number
 * nor an identifier, only the slot of a demo number, and makes the identifier itself. So no
 * request, and no mistake in a route, can make it vouch for a real number.
 */
export async function signVoucher(
  chain: Chain & { secret: string },
  key: LookupKey,
  v: { slot: Slot; owner: string; issuedAt: number; expiresAt: number },
): Promise<RegisterVoucher | null> {
  const { slot, owner, issuedAt, expiresAt } = v;
  const identifier = slotIdentifier(slot, modeOfKey(key), key);
  try {
    const ledger = await newestLedger(chain);
    return await signRegisterVoucher({
      identifier,
      owner,
      issuedAt,
      expiresAt,
      attesterSecret: chain.secret,
      contractId: chain.contractId,
      validUntilLedger: ledger + VOUCHER_LEDGERS,
      addressBound: chain.addressBound,
      networkPassphrase: chain.networkPassphrase,
    });
  } catch {
    return null;
  }
}

/** Whether this host can sign vouchers. */
export function canSign(chain: Chain | null): chain is Chain & { secret: string } {
  return chain !== null && chain.secret !== null;
}

/** The global fetch with a shorter limit of its own. */
function hurried(ms: number): typeof fetch {
  return (input, init) => globalThis.fetch(input, { ...init, signal: AbortSignal.timeout(ms) });
}

/** The newest ledger, asked of the second RPC when there is one and the first cannot answer. */
async function newestLedger({ rpcUrl, fallbackRpcUrl }: Chain): Promise<number> {
  if (!fallbackRpcUrl) return latestLedger({ rpcUrl });
  try {
    return await latestLedger({ rpcUrl, fetch: hurried(FIRST_TRY_MS) });
  } catch {
    return latestLedger({ rpcUrl: fallbackRpcUrl });
  }
}

/**
 * Reads the live record that `attester` has for an identifier: this host's own attester, or
 * one of the two contracts. When the first RPC cannot answer and there is a second one,
 * that one is asked. "Not linked" is an answer, so no other server is asked after it.
 */
export async function readChain(
  chain: Chain,
  identifier: string,
  attester = chain.attester,
): Promise<DirectoryRead> {
  const { rpcUrl, fallbackRpcUrl, contractId, networkPassphrase } = chain;
  const target = { contractId, attester, networkPassphrase };
  if (!fallbackRpcUrl) return readDirectory(identifier, { ...target, rpcUrl });

  const first = await readDirectory(identifier, {
    ...target,
    rpcUrl,
    fetch: hurried(FIRST_TRY_MS),
  });
  return first.status === "unavailable"
    ? readDirectory(identifier, { ...target, rpcUrl: fallbackRpcUrl })
    : first;
}
