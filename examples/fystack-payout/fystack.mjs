// A small client for the parts of Fystack's API that this example uses: plain fetch and
// node:crypto, no package of Fystack's. Run it on a server only: it holds the API secret.
//
// How a request is signed (https://docs.fystack.io/authentication):
//   canonical  = "method=POST&path=/api/v1/wallets&timestamp=1667836889&body={...}"
//   ACCESS-SIGN = base64( hex( HMAC-SHA256(secret, canonical) ) )
// The path is the one in the URL without its query string, and the body is the exact string
// that is sent: it is serialised once and used twice.
// Fystack takes each signature once. The same request twice in one second has the same signature,
// so the second one gets 401 "Request signature already used".

import { createHmac } from "node:crypto";

/** Fystack's sandbox. Its Stellar network is Stellar's test network. */
export const SANDBOX_API = "https://api.enterprise-sandbox.fystack.io/api/v1";

/** The string that Fystack signs, in its fixed order. */
export function canonicalString({ method, path, timestamp, body = "" }) {
  return `method=${method}&path=${path}&timestamp=${timestamp}&body=${body}`;
}

/** ACCESS-SIGN for an HMAC key: HMAC-SHA256, hex-encoded, and that hex text base64-encoded. */
export function signRequest(apiSecret, request) {
  const hex = createHmac("sha256", apiSecret).update(canonicalString(request)).digest("hex");
  return Buffer.from(hex, "utf8").toString("base64");
}

/** The three headers of a signed request to `url`. */
export function authHeaders({ apiKey, apiSecret }, { method, url, body = "", timestamp }) {
  const path = decodeURIComponent(new URL(url).pathname);
  const seconds = String(timestamp ?? Math.floor(Date.now() / 1000));
  return {
    "ACCESS-API-KEY": apiKey,
    "ACCESS-TIMESTAMP": seconds,
    "ACCESS-SIGN": signRequest(apiSecret, { method, path, timestamp: seconds, body }),
  };
}

/**
 * An answer of Fystack's that is not a success. `status` is 0 when no answer came. `maybeMade`
 * is true for a withdrawal that Fystack may have made all the same.
 */
export class FystackError extends Error {
  name = "FystackError";
  maybeMade = false;
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Answers worth asking again with the same idempotency key (Fystack's own advice). */
export const isTemporary = (status) =>
  status === 0 || status === 409 || status === 429 || status >= 500;

export function fystackClient({
  apiKey,
  apiSecret,
  baseUrl = SANDBOX_API,
  fetch: fetchImpl = fetch,
  wait = (ms) => new Promise((done) => setTimeout(done, ms)),
}) {
  // The key and the secret never appear in a message, whatever the answer contains.
  const hide = (text) =>
    [apiKey, apiSecret].reduce(
      (out, value) => (value ? out.split(value).join("[hidden]") : out),
      String(text),
    );

  async function call(method, route, { query = {}, json, idempotencyKey, signed = true } = {}) {
    const url = new URL(baseUrl + route);
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }
    const body = json === undefined ? undefined : JSON.stringify(json);
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (idempotencyKey) headers["X-Idempotency-Key"] = idempotencyKey;
    if (signed) Object.assign(headers, authHeaders({ apiKey, apiSecret }, { method, url, body }));

    let res, text;
    try {
      res = await fetchImpl(url, { method, headers, body, signal: AbortSignal.timeout(30_000) });
      // An answer that breaks off half way is no answer either.
      text = await res.text();
    } catch (err) {
      throw new FystackError(`No answer from Fystack (${err.cause?.code ?? err.name}).`, 0);
    }
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Not JSON: the status line says what happened.
    }
    if (!res.ok || parsed?.success === false) {
      const said = parsed?.message ?? parsed?.error ?? (text.slice(0, 200) || res.statusText);
      throw new FystackError(hide(`Fystack answered ${res.status}: ${said}`), res.status);
    }
    return parsed !== null && typeof parsed === "object" && "data" in parsed ? parsed.data : parsed;
  }

  return {
    /** Public: the networks of this Fystack environment. */
    networks: () => call("GET", "/networks", { signed: false }),
    /** Public: the assets, for example those of one network. */
    assets: (query) => call("GET", "/assets", { query, signed: false }),

    createWallet: (name) => call("POST", "/wallets", { json: { name, wallet_type: "mpc" } }),
    walletCreationStatus: (walletId) => call("GET", `/wallets/creation-status/${walletId}`),
    depositAddress: (walletId, query) =>
      call("GET", `/wallets/${walletId}/deposit-address`, { query }),
    addAsset: (walletId, assetId) => call("PUT", `/wallets/${walletId}/asset/${assetId}`),
    balance: (walletId, assetId) => call("GET", `/wallets/${walletId}/balance/${assetId}`),
    withdrawal: (walletId, withdrawalId) =>
      call("GET", `/wallets/${walletId}/withdrawals/${withdrawalId}`),

    /**
     * Asks for one withdrawal. A timeout, 409, 429 or 5xx is asked again with the same key,
     * so that one key never becomes two withdrawals. Any other refusal is final, unless an
     * attempt before it got no answer: that one may have made the withdrawal.
     */
    async requestWithdrawal(walletId, { assetId, amount, recipientAddress }, idempotencyKey) {
      const json = { asset_id: assetId, amount, recipient_address: recipientAddress };
      let maybeMade = false;
      for (let attempt = 1; ; attempt++) {
        try {
          const data = await call("POST", `/wallets/${walletId}/request-withdrawal`, {
            json,
            idempotencyKey,
          });
          // The documentation shows the withdrawal itself; the SDK expects { withdrawal }.
          return data?.withdrawal ?? data;
        } catch (err) {
          if (!(err instanceof FystackError)) throw err;
          maybeMade ||= isTemporary(err.status);
          err.maybeMade = maybeMade;
          if (!isTemporary(err.status) || attempt === 4) throw err;
          await wait(2000 * attempt);
        }
      }
    },
  };
}

/** Where a withdrawal stands, in the words of Fystack's statuses. */
export const FINAL_STATUSES = new Set(["SUCCESS", "FAILED", "CANCELLED", "DENIED_BY_POLICY"]);
