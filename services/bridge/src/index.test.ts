import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it } from "vitest";

// Fictional demo numbers only (+44 7700 900 xxx).
const NUMBER = "+447700900214";
const DOMAIN = "sandbox.localhost";
const BASE = "http://localhost:8791";
const OWNER = Keypair.random().publicKey();

const NOT_FOUND = JSON.stringify({ detail: "not found" });

function get(path: string): Promise<Response> {
  return exports.default.fetch(`${BASE}${path}`, { redirect: "manual" });
}

function fed(q: string, type = "name"): Promise<Response> {
  return get(`/address?q=${q}&type=${type}`);
}

/** The POST form: the question as a JSON body (or `body` as sent, when it is text). */
function post(body: unknown, path = "/address"): Promise<Response> {
  return exports.default.fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
    redirect: "manual",
  });
}

async function control(path: string, body: unknown = {}): Promise<void> {
  await env.ATTESTER.fetch(`http://attester${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

function expectCommonHeaders(res: Response): void {
  expect(res.headers.get("access-control-allow-origin")).toBe("*");
  expect(res.headers.get("cache-control")).toBe("no-store");
}

async function expectUniform404(res: Response): Promise<void> {
  expect(res.status).toBe(404);
  expectCommonHeaders(res);
  expect(await res.text()).toBe(NOT_FOUND);
}

/** The POST form's answer for a number with no live record. */
async function expectNotLinked(res: Response): Promise<void> {
  expect(res.status).toBe(200);
  expectCommonHeaders(res);
  expect(res.headers.get("content-type")).toBe("application/json");
  expect(await res.text()).toBe(JSON.stringify({ linked: false }));
}

afterEach(async () => {
  await control("/__test/up");
  await control("/__test/clear", { number: NUMBER });
});

describe("stellar.toml", () => {
  it("is text/plain with CORS, no-store and the federation server", async () => {
    const res = await get("/.well-known/stellar.toml");
    expect(res.status).toBe(200);
    expectCommonHeaders(res);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    const body = await res.text();
    expect(body).toContain('FEDERATION_SERVER="http://localhost:8791/address"');
    expect(body).toContain('NETWORK_PASSPHRASE="Test SDF Network ; September 2015"');
  });
});

describe("federation", () => {
  it("returns the owner's G and the TESTNET memo for %2B", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    const res = await fed(`%2B447700900214*${DOMAIN}`);
    expect(res.status).toBe(200);
    expectCommonHeaders(res);
    expect(await res.json()).toEqual({
      stellar_address: `${NUMBER}*${DOMAIN}`,
      account_id: OWNER,
      memo_type: "text",
      memo: "TESTNET",
    });
  });

  it("reads a leading space (a literal '+') as '+'", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    const literalPlus = await fed(`+447700900214*${DOMAIN}`);
    expect(literalPlus.status).toBe(200);
    const encodedSpace = await fed(`%20447700900214*${DOMAIN}`);
    expect(encodedSpace.status).toBe(200);
    expect(((await encodedSpace.json()) as { account_id: string }).account_id).toBe(OWNER);
  });

  it("compares the domain case-insensitively", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    expect((await fed(`%2B447700900214*SANDBOX.LocalHost`)).status).toBe(200);
  });

  it("becomes the uniform 404 after a revoke", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    expect((await fed(`%2B447700900214*${DOMAIN}`)).status).toBe(200);
    await control("/__test/clear", { number: NUMBER });
    await expectUniform404(await fed(`%2B447700900214*${DOMAIN}`));
  });

  it("gives every miss the byte-identical 404 with CORS", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    const misses = [
      fed(`%2B447700900999*${DOMAIN}`), // unknown number
      fed(`%2B4477009*${DOMAIN}`), // 7 digits: under the 8-digit floor
      fed(`%2B447700900214*example.org`), // wrong domain
      fed(`%2B447700900214*${DOMAIN}`, "id"), // type=id
      fed(`%2B447700900214*${DOMAIN}`, "txid"), // another type
      get(`/address?q=%2B447700900214*${DOMAIN}`), // no type
      get(`/address?type=name`), // no q
      fed(`%2B447700900214`), // no domain
      fed(`%2B447700900214*${DOMAIN}*x`), // two stars
      fed(`447700900214*${DOMAIN}`), // no plus
      fed(`%2B4477a0900214*${DOMAIN}`), // not digits
      fed(`%2B4477009002149999*${DOMAIN}`), // 16 digits
      get("/nope"), // unknown path
    ];
    for (const res of await Promise.all(misses)) await expectUniform404(res);
  });

  it("answers '/address/' with 404, never a redirect", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    const res = await get(`/address/?q=%2B447700900214*${DOMAIN}&type=name`);
    await expectUniform404(res);
    expect(res.headers.get("location")).toBeNull();
  });

  it("refuses a non-G owner", async () => {
    await control("/__test/set", {
      number: NUMBER,
      owner: "CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR",
    });
    await expectUniform404(await fed(`%2B447700900214*${DOMAIN}`));
  });

  it("returns 503 with CORS when the record store is down", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    await control("/__test/down");
    const res = await fed(`%2B447700900214*${DOMAIN}`);
    expect(res.status).toBe(503);
    expectCommonHeaders(res);
    expect(await res.json()).toEqual({ detail: "unavailable" });
  });

  it("answers OPTIONS with 204 and CORS", async () => {
    const res = await exports.default.fetch(`${BASE}/address`, { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expectCommonHeaders(res);
  });

  it("serves no other method", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      await expectUniform404(
        await exports.default.fetch(`${BASE}/address?q=%2B447700900214*${DOMAIN}&type=name`, {
          method,
        }),
      );
    }
  });
});

// The same question in a JSON body, for callers that must keep the number out of a URL.
describe("federation over POST", () => {
  it("answers a JSON body exactly as it answers the query string", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    const viaGet = await fed(`%2B447700900214*${DOMAIN}`);
    const viaPost = await post({ q: `${NUMBER}*${DOMAIN}`, type: "name" });
    expect(viaPost.status).toBe(200);
    expectCommonHeaders(viaPost);
    expect(viaPost.headers.get("content-type")).toBe(viaGet.headers.get("content-type"));
    expect(await viaPost.text()).toBe(await viaGet.text());
  });

  it("compares the domain case-insensitively", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    expect((await post({ q: `${NUMBER}*SANDBOX.LocalHost`, type: "name" })).status).toBe(200);
  });

  it("says plainly that a number nobody has linked is not linked, where GET keeps its 404", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    await expectNotLinked(await post({ q: `+447700900999*${DOMAIN}`, type: "name" }));
    await expectUniform404(await fed(`%2B447700900999*${DOMAIN}`));
  });

  it("says so after a revoke too", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    expect((await post({ q: `${NUMBER}*${DOMAIN}`, type: "name" })).status).toBe(200);
    await control("/__test/clear", { number: NUMBER });
    await expectNotLinked(await post({ q: `${NUMBER}*${DOMAIN}`, type: "name" }));
    await expectUniform404(await fed(`%2B447700900214*${DOMAIN}`));
  });

  it("gives every other miss the byte-identical 404 with CORS", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    const good = { q: `${NUMBER}*${DOMAIN}`, type: "name" };
    const misses = [
      post({ q: `+4477009*${DOMAIN}`, type: "name" }), // 7 digits: under the 8-digit floor
      post({ q: `${NUMBER}*example.org`, type: "name" }), // wrong domain
      post({ ...good, type: "id" }), // type=id
      post({ q: good.q }), // no type
      post({ type: "name" }), // no q
      post({ q: 447700900214, type: "name" }), // q is not text
      post({ q: ` 447700900214*${DOMAIN}`, type: "name" }), // a space is not a "+" in a body
      post({ q: `${NUMBER}*${DOMAIN}*x`, type: "name" }), // two stars
      post([good]), // not an object
      post("null"), // JSON, but nothing in it
      post("q=%2B447700900214*sandbox.localhost&type=name"), // not JSON
      post(""), // no body
      post({ ...good, pad: "x".repeat(2000) }), // far larger than a lookup
      post(good, "/address/"), // never a redirect, never another path
      post(good, "/.well-known/stellar.toml"), // POST is the address lookup only
      post(good, "/health"),
    ];
    for (const res of await Promise.all(misses)) await expectUniform404(res);
  });

  it("reads the body only, never the query string", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    const query = `/address?q=%2B447700900214*${DOMAIN}&type=name`;
    // The question is in the URL and the body is empty: a miss.
    await expectUniform404(await exports.default.fetch(`${BASE}${query}`, { method: "POST" }));
    // The URL asks for a linked number and the body for an unknown one: the body decides.
    await expectNotLinked(await post({ q: `+447700900999*${DOMAIN}`, type: "name" }, query));
  });

  it("refuses a non-G owner", async () => {
    await control("/__test/set", {
      number: NUMBER,
      owner: "CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR",
    });
    await expectNotLinked(await post({ q: `${NUMBER}*${DOMAIN}`, type: "name" }));
  });

  it("returns 503 with CORS when the record store is down", async () => {
    await control("/__test/set", { number: NUMBER, owner: OWNER });
    await control("/__test/down");
    const res = await post({ q: `${NUMBER}*${DOMAIN}`, type: "name" });
    expect(res.status).toBe(503);
    expectCommonHeaders(res);
    expect(await res.json()).toEqual({ detail: "unavailable" });
  });

  it("is named in the preflight answer", async () => {
    const res = await exports.default.fetch(`${BASE}/address`, { method: "OPTIONS" });
    expect(res.headers.get("access-control-allow-methods")).toBe("GET, POST, OPTIONS");
  });
});
