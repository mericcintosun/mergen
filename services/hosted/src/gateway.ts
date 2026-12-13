import attester from "@mergen/attester/app";
import { chainOf } from "@mergen/attester/chain";
import { handle as wallets, type BridgeEnv } from "@mergen/bridge/app";
import pepper, { type PepperEnv } from "@mergen/pepper/app";
import testnet from "../../../contracts/testnet.json";

/**
 * The three Mergen services behind one handler, for a deployment that serves them from the
 * site's own origin. The browser calls the same /svc/... paths as in local development:
 *
 *   /svc/attester/...          the number service
 *   /svc/pepper/...            the blind lookup service
 *   /svc/wallets/...           the wallet address service
 *   /address                   the same service, at the path wallets ask (SEP-0002)
 *   /.well-known/stellar.toml  where wallets learn that path
 *
 * Records are on Stellar testnet here, always. This host has no stand-in record store, so
 * without the directory contract and the attester key the number service answers 503.
 *
 * The wallet address service asks the number service in-process, with no network hop, and
 * answers for the domain the request came to: every domain of the deployment works.
 *
 * Nothing is logged: a wallet's address lookup carries a phone number in its query string.
 */

/** Settings as the host gives them (process.env). ATTESTER_SECRET is the only secret. */
export type HostedVars = Readonly<Record<string, string | undefined>>;

/**
 * The host may hand a request over under another path (a rewrite to the function). The
 * rewrite then names the public path in this query field.
 */
const PATH_HINT = "__path";

const HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

/** The number service's own "cannot answer" body. */
const unavailable = () => json({ error: "unavailable", status: "unavailable" }, 503);

function isWalletPath(path: string): boolean {
  return (
    path === "/address" || path.startsWith("/address/") || path === "/.well-known/stellar.toml"
  );
}

function isPublicPath(path: string): boolean {
  return path === "/svc" || path.startsWith("/svc/") || isWalletPath(path);
}

/** The path the client asked for. */
function publicPath(url: URL): string {
  if (isPublicPath(url.pathname)) return url.pathname;
  const hint = url.searchParams.get(PATH_HINT);
  return hint !== null && isPublicPath(hint) ? hint : url.pathname;
}

/**
 * The connecting IP as the host reports it. Vercel sets both headers itself and overwrites
 * whatever a client sent in them.
 */
function connectingIp(headers: Headers): string | null {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

/** The same request under `path`, as the service behind it expects it. */
async function forwarded(request: Request, url: URL, path: string): Promise<Request> {
  const target = new URL(url);
  target.pathname = path;
  if (target.searchParams.has(PATH_HINT)) target.searchParams.delete(PATH_HINT);

  // The services key their limits on CF-Connecting-IP first. Here that header would be the
  // client's own words, so it is replaced with the IP the host vouches for.
  const headers = new Headers(request.headers);
  const ip = connectingIp(request.headers);
  if (ip) headers.set("cf-connecting-ip", ip);
  else headers.delete("cf-connecting-ip");

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  return new Request(target, {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : undefined,
  });
}

/** The number service's settings. Everything but the key is public and has a default. */
function attesterSettings(vars: HostedVars): Env {
  const settings: Omit<Env, "RECORDS"> = {
    DEMO_TTL_HOURS: vars.DEMO_TTL_HOURS || "24",
    IDENTIFIER_MODE: "bls-test-key",
    FRIENDBOT_URL: vars.FRIENDBOT_URL || "https://friendbot.stellar.org",
    RPC_URL: vars.RPC_URL || testnet.rpcUrl,
    AUTH_V2: vars.AUTH_V2 || "true",
    ATTESTER_SECRET: vars.ATTESTER_SECRET ?? "",
    DIRECTORY_CONTRACT_ID: vars.DIRECTORY_CONTRACT_ID || testnet.directory,
    SEED_OWNER: "",
    SEED_AT: "",
  };
  // RECORDS is the stand-in store, a Durable Object: it does not exist on this host, and with
  // records on Stellar the service never reaches for it.
  return settings as Env;
}

/** Rejects when `signal` aborts, so a caller's timeout holds for work that ignores it. */
function aborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

export function createGateway(vars: HostedVars): (request: Request) => Promise<Response> {
  const attesterEnv = attesterSettings(vars);
  const onStellar = chainOf(attesterEnv) !== null;
  const pepperEnv: PepperEnv = { IDENTIFIER_MODE: "bls-test-key" };

  const askAttester = async (request: Request): Promise<Response> =>
    onStellar ? attester.fetch(request, attesterEnv) : unavailable();

  /** The number service for the wallet address service: the same app, in this process. */
  const numbers: NonNullable<BridgeEnv["ATTESTER"]> = {
    fetch(input, init) {
      const answer = askAttester(new Request(input, init));
      const signal = init?.signal;
      return signal ? Promise.race([answer, aborted(signal)]) : answer;
    },
  };

  /** Wallet addresses belong to the domain the request came to, unless one is pinned. */
  function walletSettings(request: Request, url: URL): BridgeEnv {
    const host = (request.headers.get("x-forwarded-host") ?? url.host).toLowerCase();
    const scheme = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
    return {
      FEDERATION_DOMAIN: vars.FEDERATION_DOMAIN || host,
      PUBLIC_ORIGIN: vars.PUBLIC_ORIGIN || `${scheme}://${host}`,
      ATTESTER: numbers,
    };
  }

  return async function gateway(request) {
    try {
      const url = new URL(request.url);
      const path = publicPath(url);

      if (isWalletPath(path)) {
        return await wallets(await forwarded(request, url, path), walletSettings(request, url));
      }

      const [, service, rest] = /^\/svc\/([a-z]+)(\/.*)?$/.exec(path) ?? [];
      const inner = rest ?? "/";
      switch (service) {
        case "attester":
          return await askAttester(await forwarded(request, url, inner));
        case "pepper":
          return await pepper.fetch(await forwarded(request, url, inner), pepperEnv);
        case "wallets":
          return await wallets(await forwarded(request, url, inner), walletSettings(request, url));
        default:
          return json({ error: "not_found" }, 404);
      }
    } catch {
      // Never logs: the URL may hold a phone number.
      return json({ error: "unavailable" }, 503);
    }
  };
}
