/**
 * Which contracts a host on the test network works with. Each is a file that the deploy script
 * wrote, contracts/deployments/<name>.json, and MERGEN_DEPLOYMENT names one of them:
 *
 * - "demo": the public site. Its directory was created with a lookup key that only the host
 *   knows, and its contract for real numbers goes by what Telegram itself has signed. A second
 *   one, for the practice login, goes by a key that everybody knows, and counts for a hundred
 *   made-up numbers.
 * - "sandbox" (the default): for development, with the published test key, which hides
 *   nothing. Its contract for real numbers goes by a pretend Telegram, whose key is public as
 *   well: a link there proves nothing about anybody.
 *
 * The build puts both files into the function (tsdown.config.ts), so nothing is read from a
 * disk while it runs.
 */
export const DEPLOYMENT_NAMES = ["demo", "sandbox"] as const;

/** The parts of such a file that the services need. */
export type Deployment = {
  rpcUrl: string;
  /** The directory contract, and the one that keeps standing orders (C...). */
  directory: string;
  mandate: string;
  /** The contract that vouches for real numbers (C...), or null where there is none. */
  telegram: string | null;
  /** The practice contract (C...), or null where there is none. */
  practice: string | null;
  /** The lookup key the directory was created with: its version and its public half, in hex. */
  lookupKeyVersion: number;
  lookupPublicKey: string;
};

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

/** The address in an entry that stands next to its app. Null without one, undefined if malformed. */
function contractIn(entry: unknown): string | null | undefined {
  if (entry === undefined || entry === null) return null;
  const { contractId } = entry as { contractId?: unknown };
  return isText(contractId) ? contractId : undefined;
}

/**
 * The deployment in a file's content, or null when a part of it is missing or malformed. Only
 * the contracts for real numbers and for practice numbers may be missing: not every deployment
 * has them.
 */
export function deploymentFrom(content: unknown): Deployment | null {
  if (typeof content !== "object" || content === null) return null;
  const file = content as Record<string, unknown>;
  const { network, rpcUrl, directory, mandate, lookupKeyVersion, lookupPublicKey } = file;
  const [telegram, practice] = [contractIn(file.telegram), contractIn(file.practice)];
  if (network !== "testnet") return null;
  if (!isText(rpcUrl) || !isText(directory) || !isText(mandate)) return null;
  if (typeof lookupKeyVersion !== "number" || !isText(lookupPublicKey)) return null;
  if (telegram === undefined || practice === undefined) return null;
  // Everybody knows the practice contract's key. It must never stand in the other one's place.
  if (telegram !== null && telegram === practice) return null;
  return {
    rpcUrl,
    directory,
    mandate,
    telegram,
    practice,
    lookupKeyVersion,
    lookupPublicKey: lookupPublicKey.toLowerCase(),
  };
}
