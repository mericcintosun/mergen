import attester from "@mergenpay/attester/app";
import { chainOf } from "@mergenpay/attester/chain";
import { isLookupKey, lookupKeyOf, type Settings } from "@mergenpay/attester/settings";
import { handle as wallets, type BridgeEnv } from "@mergenpay/bridge/app";
import pepper, { type PepperEnv } from "@mergenpay/pepper/app";
import { DEPLOYMENT_NAMES, deploymentFrom, type Deployment } from "./deployments";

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
 * Two deployments run this file, and MERGEN_NETWORK says which one a host is:
 *
 * - The test network (the setting is missing or "testnet"): next to the site and its demo.
 *   MERGEN_DEPLOYMENT says which of our contracts it works with (see deployments.ts), and
 *   ATTESTER_SECRET signs vouchers, for made-up numbers only. The lookup key has to be the one
 *   that the directory was created with: with another one every number would be looked for in
 *   the wrong place, so then every service answers 503.
 * - The main network ("mainnet"): a host of its own that only answers lookups. It has no
 *   defaults, holds no signing key and needs a lookup key of its own. While any setting is
 *   missing or malformed, every service on it answers 503. It never falls back to the test
 *   network or to the test key.
 *
 * Records are on Stellar here, always. This host has no stand-in record store, so without the
 * directory contract and an attester the number service answers 503.
 *
 * The wallet address service asks the number service in-process, with no network hop, and
 * answers for the domain the request came to: every domain of the deployment works.
 *
 * Nothing is logged: a wallet's address lookup carries a phone number in its query string.
 */

/**
 * Settings as the host gives them (process.env). Two are secrets: ATTESTER_SECRET, which is
 * read on the test network only, and LOOKUP_SECRET.
 */
export type HostedVars = Readonly<Record<string, string | undefined>>;
/** The contents of the deployment files by name, as the build found them. */
export type DeploymentFiles = Readonly<Record<string, unknown>>;

/** What the services are given on this host. */
type Profile = {
  attester: Settings;
  pepper: PepperEnv;
  wallets: Pick<BridgeEnv, "MERGEN_NETWORK">;
};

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
/** The wallet address service's. */
const walletsUnavailable = () => json({ detail: "unavailable" }, 503);
const notFound = () => json({ error: "not_found" }, 404);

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

/** Which service a public path belongs to, and the path as that service knows it. */
function serviceAt(path: string): { service: string | undefined; inner: string } {
  if (isWalletPath(path)) return { service: "wallets", inner: path };
  const [, service, rest] = /^\/svc\/([a-z]+)(\/.*)?$/.exec(path) ?? [];
  return { service, inner: rest ?? "/" };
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

/**
 * The settings of a number service without RECORDS. That is the stand-in store, a Durable
 * Object: it does not exist on this host, and with records on Stellar the service never
 * reaches for it.
 */
const hostedSettings = (settings: Omit<Settings, "RECORDS">) => settings as Settings;

/** Reads a setting. The host may hand it over with a space or a line end around it. */
const reader = (vars: HostedVars) => (name: string) => vars[name]?.trim() ?? "";

/** The deployment file that MERGEN_DEPLOYMENT names, or null when it names none of ours. */
function deploymentOf(vars: HostedVars, files: DeploymentFiles): Deployment | null {
  const asked = reader(vars)("MERGEN_DEPLOYMENT") || "sandbox";
  const name = DEPLOYMENT_NAMES.find((known) => known === asked);
  return name ? deploymentFrom(files[name]) : null;
}

/**
 * The test network, or null while something does not fit together. Everything but the two
 * secrets is public and comes from the deployment file. A host may name a directory of its own
 * instead (DIRECTORY_CONTRACT_ID): then its lookup key is its own business as well, and so are
 * the other contracts, because ours belong to our directory.
 */
function testnetProfile(vars: HostedVars, files: DeploymentFiles): Profile | null {
  const given = reader(vars);
  const deployment = deploymentOf(vars, files);
  const ownDirectory = given("DIRECTORY_CONTRACT_ID");
  const key = {
    LOOKUP_SECRET: given("LOOKUP_SECRET"),
    LOOKUP_KEY_VERSION: given("LOOKUP_KEY_VERSION"),
  };
  if (!ownDirectory) {
    if (!deployment) return null;
    const { lookupKeyVersion, lookupPublicKey } = deployment;
    if (!isLookupKey(lookupKeyOf(key), lookupKeyVersion, lookupPublicKey)) return null;
  }
  return {
    attester: hostedSettings({
      ...key,
      DEMO_TTL_HOURS: given("DEMO_TTL_HOURS") || "168",
      DEMO_NUMBERS_PER_HOUR: "30",
      IDENTIFIER_MODE: "bls-test-key",
      FRIENDBOT_URL: given("FRIENDBOT_URL") || "https://friendbot.stellar.org",
      RPC_URL: given("RPC_URL") || deployment?.rpcUrl || "",
      RPC_URL_FALLBACK: given("RPC_URL_FALLBACK"),
      AUTH_V2: given("AUTH_V2") || "true",
      ATTESTER_SECRET: given("ATTESTER_SECRET"),
      ATTESTER_ADDRESS: given("ATTESTER_ADDRESS"),
      DIRECTORY_CONTRACT_ID: ownDirectory || deployment!.directory,
      MANDATE_CONTRACT_ID:
        given("MANDATE_CONTRACT_ID") || (ownDirectory ? "" : deployment!.mandate),
      TELEGRAM_ATTESTER:
        given("TELEGRAM_ATTESTER") || (ownDirectory ? "" : (deployment!.telegram ?? "")),
      PRACTICE_ATTESTER:
        given("PRACTICE_ATTESTER") || (ownDirectory ? "" : (deployment!.practice ?? "")),
      SEED_OWNER: "",
      SEED_AT: "",
    }),
    pepper: { ...key, IDENTIFIER_MODE: "bls-test-key" },
    wallets: {},
  };
}

/**
 * The main network, or null while a setting is missing or malformed. ATTESTER_SECRET is not
 * even read: a host that only answers lookups has no use for a key that signs.
 */
function mainnetProfile(vars: HostedVars): Profile | null {
  const given = reader(vars);
  const key = {
    MERGEN_NETWORK: "mainnet",
    LOOKUP_SECRET: given("LOOKUP_SECRET"),
    LOOKUP_KEY_VERSION: given("LOOKUP_KEY_VERSION"),
  };
  const attester = hostedSettings({
    ...key,
    DIRECTORY_CONTRACT_ID: given("DIRECTORY_CONTRACT_ID"),
    ATTESTER_ADDRESS: given("ATTESTER_ADDRESS"),
    // Empty means the main network's own defaults (MAINNET.rpcUrls in @mergenpay/sdk).
    RPC_URL: given("RPC_URL"),
    RPC_URL_FALLBACK: given("RPC_URL_FALLBACK"),
    // Nothing on this host signs, hands out demo numbers, runs orders or gives money away, and
    // the contracts that check a login are for the test network only.
    ATTESTER_SECRET: "",
    MANDATE_CONTRACT_ID: "",
    TELEGRAM_ATTESTER: "",
    PRACTICE_ATTESTER: "",
    AUTH_V2: "",
    DEMO_TTL_HOURS: "",
    DEMO_NUMBERS_PER_HOUR: "",
    FRIENDBOT_URL: "",
    IDENTIFIER_MODE: "",
    SEED_OWNER: "",
    SEED_AT: "",
  });
  if (!chainOf(attester) || !lookupKeyOf(attester)) return null;
  return { attester, pepper: key, wallets: { MERGEN_NETWORK: "mainnet" } };
}

/** The profile MERGEN_NETWORK names. A name that is neither network is a mistake: no profile. */
function profileOf(vars: HostedVars, files: DeploymentFiles): Profile | null {
  switch (reader(vars)("MERGEN_NETWORK") || "testnet") {
    case "testnet":
      return testnetProfile(vars, files);
    case "mainnet":
      return mainnetProfile(vars);
    default:
      return null;
  }
}

/** Rejects when `signal` aborts, so a caller's timeout holds for work that ignores it. */
function aborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

export function createGateway(
  vars: HostedVars,
  files: DeploymentFiles = {},
): (request: Request) => Promise<Response> {
  const profile = profileOf(vars, files);
  return profile ? gatewayFor(profile, vars) : notReady;
}

/** A host that is not set up: every service path answers 503, in its service's own words. */
async function notReady(request: Request): Promise<Response> {
  switch (serviceAt(publicPath(new URL(request.url))).service) {
    case "wallets":
      return walletsUnavailable();
    case "attester":
    case "pepper":
      return unavailable();
    default:
      return notFound();
  }
}

function gatewayFor(profile: Profile, vars: HostedVars): (request: Request) => Promise<Response> {
  const attesterEnv = profile.attester;
  const onStellar = chainOf(attesterEnv) !== null;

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

  const pinned = reader(vars);

  /** Wallet addresses belong to the domain the request came to, unless one is pinned. */
  function walletSettings(request: Request, url: URL): BridgeEnv {
    const host = (request.headers.get("x-forwarded-host") ?? url.host).toLowerCase();
    const scheme = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
    return {
      ...profile.wallets,
      FEDERATION_DOMAIN: pinned("FEDERATION_DOMAIN") || host,
      PUBLIC_ORIGIN: pinned("PUBLIC_ORIGIN") || `${scheme}://${host}`,
      ATTESTER: numbers,
    };
  }

  return async function gateway(request) {
    try {
      const url = new URL(request.url);
      const { service, inner } = serviceAt(publicPath(url));
      switch (service) {
        case "attester":
          return await askAttester(await forwarded(request, url, inner));
        case "pepper":
          return await pepper.fetch(await forwarded(request, url, inner), profile.pepper);
        case "wallets":
          return await wallets(await forwarded(request, url, inner), walletSettings(request, url));
        default:
          return notFound();
      }
    } catch {
      // Never logs: the URL may hold a phone number.
      return json({ error: "unavailable" }, 503);
    }
  };
}
