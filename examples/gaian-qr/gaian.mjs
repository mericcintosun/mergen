// A small client for Gaian's v2 API, with nothing but node:crypto and fetch. Every request is
// signed as https://developer.gaian.network/v2/authentication says.

import { createHmac, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseEnv } from "node:util";

/**
 * Gaian's sandbox, and nothing else: it settles Stellar orders on the TEST network with test
 * dollars, and only pretends to pay the owner of the QR code. Production would be real money.
 */
export const SANDBOX_URL = "https://sandbox.gaian.network";

/** The body that is signed and sent: top-level keys in alphabetical order, no spaces. */
export function canonicalBody(payload) {
  if (payload === undefined || payload === null) return "";
  const sorted = {};
  for (const key of Object.keys(payload).sort()) sorted[key] = payload[key];
  return JSON.stringify(sorted);
}

/**
 * HMAC-SHA256 over key, method, path, query, body and timestamp, in base64url that keeps the
 * "=" at the end. Node's digest("base64url") drops it, and Gaian answers 401 to that.
 */
export function signRequest({ apiKey, secret, method, path, query = "", body = "", timestamp }) {
  return createHmac("sha256", secret)
    .update(apiKey + method + path + query + body + timestamp)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

/** Gaian said no. `message` is Gaian's own answer, without anything that was sent. */
export class GaianError extends Error {
  constructor(status, answer, what) {
    const error = answer?.error ?? answer;
    const said = [error?.code, error?.message].filter(Boolean).join(": ");
    super(`Gaian answered ${status} to ${what}${said ? `: ${said}` : ""}`);
    this.name = "GaianError";
    this.status = status;
    this.code = error?.code;
  }
}

/** JSON, or the start of whatever else came back, such as a firewall's plain text. */
function parseAnswer(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text ? { message: text.slice(0, 200) } : null;
  }
}

export function gaianClient({ apiKey, secret, fetch: fetchImpl = fetch, now = Date.now }) {
  async function call(method, path, payload) {
    const body = canonicalBody(payload);
    const timestamp = String(Math.floor(now() / 1000));
    const headers = {
      "X-Gaian-Key": apiKey,
      "X-Gaian-Signature": signRequest({ apiKey, secret, method, path, body, timestamp }),
      "X-Gaian-Timestamp": timestamp,
      // A new one for every request. It is not signed.
      "X-Request-ID": randomUUID(),
      "Content-Type": "application/json",
      "User-Agent": "mergen-example-gaian-qr",
    };
    const res = await fetchImpl(SANDBOX_URL + path, {
      method,
      headers,
      // Exactly the bytes that were signed.
      body: body || undefined,
      signal: AbortSignal.timeout(30_000),
    });
    const answer = parseAnswer(await res.text());
    if (!res.ok || answer?.success === false) {
      throw new GaianError(res.status, answer, `${method} ${path}`);
    }
    return answer?.data ?? answer;
  }

  const user = (id) => `/api/v2/users/${encodeURIComponent(id)}`;
  const order = (id) => `/api/v2/orders/${encodeURIComponent(id)}`;
  return {
    createUser: () => call("POST", "/api/v2/users"),
    submitKyc: (userId, kyc) => call("POST", `${user(userId)}/kyc`, kyc),
    markets: (userId) => call("GET", `${user(userId)}/markets`),
    quote: (request) => call("POST", "/api/v2/quote", request),
    placeOrder: (quoteId) => call("POST", "/api/v2/orders", { quoteId }),
    verifyOrder: (orderId, transactionHash) =>
      call("POST", `${order(orderId)}/verify`, { transactionHash }),
    order: (orderId) => call("GET", order(orderId)),
  };
}

const NEEDED = ["GAIAN_API_KEY", "GAIAN_API_SECRET"];

/**
 * The sandbox key and secret, from the .env file in `folder`. Never from the command line, and
 * never printed. Says what is missing instead of throwing.
 */
export async function readConfig(folder) {
  let text;
  try {
    text = await readFile(new URL(".env", folder), "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return { missing: [".env", ...NEEDED] };
    throw err;
  }
  const env = parseEnv(text);
  // A key pasted with a line break or the dashboard's "…" in it cannot be sent, and the error of
  // that would show the key.
  const missing = NEEDED.filter((name) => !/^[\x21-\x7e]+$/.test(env[name]?.trim() ?? ""));
  if (missing.length > 0) return { missing };
  return { apiKey: env.GAIAN_API_KEY.trim(), secret: env.GAIAN_API_SECRET.trim() };
}

/** What a person has to do when the key is not there. */
export function explainMissing(missing) {
  const keys = missing.filter((name) => name !== ".env").join(" and ");
  return missing.includes(".env")
    ? `There is no .env next to this program. Copy .env.example to .env, and write the ${keys} of a Gaian sandbox key into it. Nothing was sent.`
    : `.env has no ${keys}, or not in one piece. Write them in from your Gaian sandbox key. Nothing was sent.`;
}

/** The sandbox user that setup.mjs made. Its id is not secret, and git ignores the file. */
const USER_FILE = "gaian-user.json";

export async function readUser(folder) {
  try {
    const saved = JSON.parse(await readFile(new URL(USER_FILE, folder), "utf8"));
    return typeof saved.userId === "string" ? saved : null;
  } catch {
    return null;
  }
}

export async function saveUser(folder, saved) {
  await writeFile(new URL(USER_FILE, folder), `${JSON.stringify(saved, null, 2)}\n`);
}
