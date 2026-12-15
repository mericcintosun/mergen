// Asks a Mergen host the way a Stellar wallet does, in the wallet's two steps: first the file
// that says where addresses are looked up (SEP-0001), then the lookup itself (SEP-0002).
// Reads only.

import { stellar } from "../lib/stellar.mjs";

/** What a wallet types after the star, and the number before it. */
export const addressOf = (number, host) => `${number}*${host}`;

/**
 * What a wallet learns when somebody types `number*host` into it: `{ status, account, memo }`,
 * or `{ problem }` when it would not even get to the lookup. `fetchAt` is fetch, or anything
 * that answers like the host.
 *
 * The host is always in its main-network mode here, in a rehearsal too.
 */
export async function askAsWallet(fetchAt, host, number) {
  const file = await fetchAt(new URL(`https://${host}/.well-known/stellar.toml`));
  if (file.status !== 200) return { problem: `its stellar.toml answers ${file.status}` };
  // A wallet in a browser may read the file only with this header.
  if (file.headers.get("access-control-allow-origin") !== "*")
    return { problem: "its stellar.toml cannot be read from a browser" };
  const text = await file.text();
  const entry = (name) => new RegExp(`^${name}="([^"]*)"$`, "m").exec(text)?.[1];
  if (entry("NETWORK_PASSPHRASE") !== stellar.Networks.PUBLIC)
    return { problem: "its stellar.toml does not name the main network" };
  const server = entry("FEDERATION_SERVER");
  if (server !== `https://${host}/address`)
    return { problem: `its stellar.toml sends wallets to ${server ?? "nowhere"}` };

  const url = new URL(server);
  url.searchParams.set("q", addressOf(number, host));
  url.searchParams.set("type", "name");
  const answer = await fetchAt(url);
  const body = await answer.json().catch(() => null);
  return { status: answer.status, account: body?.account_id ?? null, memo: body?.memo ?? null };
}

/** The same over the internet. A host that does not answer is a problem, not an exception. */
export const askOnline = (host, number) =>
  askAsWallet((url) => fetch(url, { signal: AbortSignal.timeout(15_000) }), host, number).catch(
    (err) => ({ problem: `it does not answer (${err?.name ?? "error"})` }),
  );
