import { Networks, StrKey } from "@stellar/stellar-sdk";

/**
 * Wallet address lookup for the Mergen prototype: a SEP-0002 federation server.
 *
 * Serves /.well-known/stellar.toml and /address?q=+<number>*<domain>&type=name, so a wallet
 * that takes federation addresses can turn "+447700900214*sandbox.localhost" into a G address.
 * POST /address takes the same question as a JSON body, { "q": "+<number>*<domain>",
 * "type": "name" }, and gives the same answer, except for a number that nobody has linked:
 * that is a 200 with { "linked": false }, an expected answer that a browser would otherwise
 * list as an error. It is for callers that must keep the number out of a URL (this app's own
 * check after an unlink); wallets use GET, as SEP-0002 defines, and get its 404.
 * Records come from the number service (attester): through ATTESTER when the host provides
 * it (a Workers service binding, or the same app in-process), with ATTESTER_ORIGIN as an HTTP
 * fallback. Where the records are kept is the number service's business; this service only
 * asks it.
 *
 * It answers for the test network unless MERGEN_NETWORK is "mainnet". The standard cannot say
 * which network an address belongs to, so an answer for the test network carries the memo
 * "TESTNET": a warning for someone whose wallet is on the main network. An answer for the main
 * network carries no memo, so a payment goes out as the wallet's owner wrote it.
 *
 * A number can also lead to one customer inside a shared account, such as an exchange's. Then
 * the answer carries that customer's number as an id memo, on either network, and the payer's
 * wallet fills it in: nobody has to know about it, and nobody can forget it.
 *
 * Serving rules (wallets and the Stellar SDK depend on them):
 * - Access-Control-Allow-Origin: * and Cache-Control: no-store on every response, 404s included.
 * - Never a redirect: "/address/" is a 404, not a 3xx.
 * - A leading space in a query-string q is read as "+" (a literal "+" arrives as a space);
 *   %2B works as sent. A JSON body carries q as written.
 * - The name must be "+" and 8-15 digits; the domain must equal FEDERATION_DOMAIN (any case).
 * - One byte-identical 404 for every miss: unknown, revoked, expired, short name, wrong
 *   domain, type=id or any other type, missing q, a body that is not that JSON object, an
 *   unknown path, any other method. On POST, a well-formed question about a number with no
 *   live record (unknown, revoked, expired, not a G owner) is one byte-identical 200 instead.
 * - Only G owners are served; 503 when the record store cannot be reached.
 *
 * The federation URL carries the phone number in its query string. This service never logs a
 * request URL, a body or a number, and on Workers its observability (request logging) is off
 * in wrangler.jsonc.
 *
 * Nothing here depends on one host: index.ts is the Cloudflare Workers entry, and
 * services/hosted runs the same handler as a function next to the site.
 */

/** What the service needs from its host. */
export type BridgeEnv = {
  /** "mainnet" for Stellar's main network. Anything else is the test network. */
  MERGEN_NETWORK?: string;
  /** The domain after the "*" in the addresses this service answers for. */
  FEDERATION_DOMAIN: string;
  /** This service's public origin: stellar.toml sends wallets to `${PUBLIC_ORIGIN}/address`. */
  PUBLIC_ORIGIN: string;
  /** The number service, reached without a network hop when the host can offer that. */
  ATTESTER?: { fetch(input: string, init?: RequestInit): Promise<Response> };
  /** The number service's origin, for the HTTP fallback. */
  ATTESTER_ORIGIN?: string;
};

const COMMON_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
};
const NAME = /^\+[0-9]{8,15}$/;
/** A customer's number inside a shared account: a whole number, written in digits. */
const UNSIGNED = /^[0-9]{1,20}$/;
const NOT_FOUND_BODY = JSON.stringify({ detail: "not found" });
/** The POST form's answer for a number that nobody has linked. */
const NOT_LINKED_BODY = JSON.stringify({ linked: false });
const UNAVAILABLE_BODY = JSON.stringify({ detail: "unavailable" });
/**
 * How long the number service has to answer. On the main network it may ask a second Stellar
 * server when the first one stays silent, and that takes longer.
 */
const LOOKUP_TIMEOUT_MS = { testnet: 2_500, mainnet: 6_000 };
/** Room for a name, the longest domain and the type; a larger body is not a lookup. */
const MAX_BODY_LENGTH = 1024;

const onMainnet = (env: BridgeEnv) => env.MERGEN_NETWORK === "mainnet";

function json(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: { ...COMMON_HEADERS, "Content-Type": "application/json" },
  });
}

const notFound = () => json(NOT_FOUND_BODY, 404);
const notLinked = () => json(NOT_LINKED_BODY, 200);
const unavailable = () => json(UNAVAILABLE_BODY, 503);

type Found = { kind: "found"; owner: string; muxedId: string | null };
type Lookup = Found | { kind: "miss" } | { kind: "unavailable" };

/** Asks the number service for a live record. The number goes in a POST body, never a URL. */
async function lookup(env: BridgeEnv, number: string, clientIp: string | null): Promise<Lookup> {
  const timeoutMs = LOOKUP_TIMEOUT_MS[onMainnet(env) ? "mainnet" : "testnet"];
  const init = (): RequestInit => ({
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(clientIp ? { "CF-Connecting-IP": clientIp } : {}),
    },
    // A wallet fills in the memo it is given, so it can pay into a shared account as well.
    body: JSON.stringify({ number, shared: true }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  let res: Response | null = null;
  try {
    if (env.ATTESTER) res = await env.ATTESTER.fetch("http://attester/v1/lookup", init());
  } catch {
    res = null;
  }
  // The binding can be missing locally (the dev registry did not connect): use plain HTTP.
  if (!res || !res.headers.get("content-type")?.includes("application/json")) {
    if (!env.ATTESTER_ORIGIN) return { kind: "unavailable" };
    try {
      res = await fetch(new URL("/v1/lookup", env.ATTESTER_ORIGIN), init());
    } catch {
      return { kind: "unavailable" };
    }
  }

  let body: { status?: unknown; record?: { owner?: unknown; muxedId?: unknown } };
  try {
    body = await res.json();
  } catch {
    return { kind: "unavailable" };
  }
  if (res.status === 400) return { kind: "miss" };
  if (!res.ok) return { kind: "unavailable" };
  if (body.status !== "found") return { kind: "miss" };
  const { owner, muxedId = null } = body.record ?? {};
  // Wallets accept only G addresses from federation; anything else is a miss.
  if (typeof owner !== "string" || !StrKey.isValidEd25519PublicKey(owner)) return { kind: "miss" };
  if (muxedId === null) return { kind: "found", owner, muxedId };
  // Without its customer the money would reach the shared account and nobody in it, so a
  // customer number that cannot be read is a miss too.
  if (typeof muxedId !== "string" || !UNSIGNED.test(muxedId)) return { kind: "miss" };
  return { kind: "found", owner, muxedId };
}

/** The memo that belongs to an answer, in the fields the standard has for it. */
function memoFor(found: Found, env: BridgeEnv): { memo_type?: string; memo?: string } {
  if (found.muxedId !== null) return { memo_type: "id", memo: found.muxedId };
  return onMainnet(env) ? {} : { memo_type: "text", memo: "TESTNET" };
}

type Question = { q: string; type: string | null };

const NO_QUESTION: Question = { q: "", type: null };

/** What the request asks: from the query string (GET, HEAD) or from a JSON body (POST). */
async function question(req: Request): Promise<Question> {
  if (req.method !== "POST") {
    const params = new URL(req.url).searchParams;
    return { q: (params.get("q") ?? "").replace(/^ /, "+"), type: params.get("type") };
  }

  // A POST is read from its body only: a query string on it is ignored.
  if (Number(req.headers.get("content-length")) > MAX_BODY_LENGTH) return NO_QUESTION;
  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_LENGTH) return NO_QUESTION;
    body = JSON.parse(text);
  } catch {
    return NO_QUESTION;
  }
  if (typeof body !== "object" || body === null) return NO_QUESTION;
  const { q, type } = body as { q?: unknown; type?: unknown };
  return {
    q: typeof q === "string" ? q : "",
    type: typeof type === "string" ? type : null,
  };
}

async function federation(req: Request, env: BridgeEnv): Promise<Response> {
  const { q, type } = await question(req);
  if (type !== "name") return notFound();

  const parts = q.split("*");
  if (parts.length !== 2) return notFound();
  const [name, domain] = parts as [string, string];
  if (!NAME.test(name)) return notFound();
  if (domain.toLowerCase() !== env.FEDERATION_DOMAIN.toLowerCase()) return notFound();

  // The connecting IP: Cloudflare's header first, then the one other hosts set.
  const clientIp = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip");
  const result = await lookup(env, name, clientIp);
  if (result.kind === "unavailable") return unavailable();
  // GET keeps the standard's 404, which wallets depend on.
  if (result.kind === "miss") return req.method === "POST" ? notLinked() : notFound();

  return new Response(
    JSON.stringify({
      stellar_address: `${name}*${env.FEDERATION_DOMAIN}`,
      account_id: result.owner,
      ...memoFor(result, env),
    }),
    { status: 200, headers: { ...COMMON_HEADERS, "Content-Type": "application/json" } },
  );
}

function stellarToml(env: BridgeEnv): Response {
  const body =
    `FEDERATION_SERVER="${env.PUBLIC_ORIGIN.replace(/\/$/, "")}/address"\n` +
    `NETWORK_PASSPHRASE="${onMainnet(env) ? Networks.PUBLIC : Networks.TESTNET}"\n`;
  return new Response(body, {
    status: 200,
    headers: { ...COMMON_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function handle(req: Request, env: BridgeEnv): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...COMMON_HEADERS,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Max-Age": "600",
      },
    });
  }
  const { pathname } = new URL(req.url);
  // GET (and HEAD, answered like GET without a body) is served everywhere; POST only as the
  // other form of the address lookup.
  const reads = req.method === "GET" || req.method === "HEAD";
  if (!reads && !(req.method === "POST" && pathname === "/address")) return notFound();

  try {
    switch (pathname) {
      case "/.well-known/stellar.toml":
        return stellarToml(env);
      case "/address":
        return await federation(req, env);
      case "/health":
        return json(JSON.stringify({ ok: true, service: "bridge" }), 200);
      default:
        return notFound();
    }
  } catch {
    // Never logs: the URL holds a phone number.
    return unavailable();
  }
}
