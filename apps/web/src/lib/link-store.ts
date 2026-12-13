import { config } from "@/lib/config";

/**
 * Where a link between a number and a wallet is kept in this build: "stellar" when the
 * directory on the Stellar test network is configured, "local" when the demo service on this
 * computer stands in for it. Copy that describes the link picks its wording by this, so the
 * page never claims more than the running code does.
 */
export const linkStore: "stellar" | "local" = config.directory ? "stellar" : "local";

/** Picks the wording for where links are kept in this build. */
export function byLinkStore<T>(wording: { stellar: T; local: T }): T {
  return wording[linkStore];
}
