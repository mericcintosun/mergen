/**
 * Which contracts a host on the test network works with. Each is a file that the deploy script
 * wrote, contracts/deployments/<name>.json, and MERGEN_DEPLOYMENT names one of them:
 *
 * - "demo": the public site. Its directory was created with a lookup key that only the host
 *   knows, so real numbers can be linked there.
 * - "sandbox" (the default): for development, with the published test key, which hides
 *   nothing. Made-up numbers only.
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
  /** The lookup key the directory was created with: its version and its public half, in hex. */
  lookupKeyVersion: number;
  lookupPublicKey: string;
};

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

/** The deployment in a file's content, or null when a part of it is missing or malformed. */
export function deploymentFrom(content: unknown): Deployment | null {
  if (typeof content !== "object" || content === null) return null;
  const file = content as Record<string, unknown>;
  const { network, rpcUrl, directory, mandate, lookupKeyVersion, lookupPublicKey } = file;
  if (network !== "testnet") return null;
  if (!isText(rpcUrl) || !isText(directory) || !isText(mandate)) return null;
  if (typeof lookupKeyVersion !== "number" || !isText(lookupPublicKey)) return null;
  return {
    rpcUrl,
    directory,
    mandate,
    lookupKeyVersion,
    lookupPublicKey: lookupPublicKey.toLowerCase(),
  };
}
