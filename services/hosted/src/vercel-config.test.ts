import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import mainnet from "../../../vercel.mainnet.json";
import testnet from "../../../vercel.json";
import { createGateway } from "./gateway";
import { deploymentFiles } from "./test-deployments";

// What the host does around the function: redirects and caching. The content security policy
// has tests of its own next to the site (apps/web/src/security-policy.test.ts).

const cacheOf = (headers: typeof testnet.headers, source: string) =>
  headers.find((rule) => rule.source === source)?.headers.find(({ key }) => key === "Cache-Control")
    ?.value;

describe("vercel.json", () => {
  it("gives every page one address, in every language", () => {
    const pages = ["/how-it-works", "/privacy", "/app", "/app/pay", "/app/activity"];
    const local = ["es", "tr"].flatMap((language) => [
      `/${language}`,
      `/${language}/how-it-works`,
      `/${language}/privacy`,
    ]);
    for (const page of [...pages, ...local]) {
      expect(testnet.redirects).toContainEqual({
        source: `${page}/`,
        destination: page,
        permanent: true,
      });
    }
  });

  it("leaves the caching of the services to the services", async () => {
    for (const { headers } of [testnet, mainnet]) {
      expect(headers.some((rule) => rule.source === "/(api|svc)/(.*)")).toBe(true);
      expect(cacheOf(headers, "/(api|svc)/(.*)")).toBeUndefined();
    }
    // They say so themselves: nothing is kept, on any path and in any state.
    const vars = { ATTESTER_SECRET: Keypair.random().secret() };
    for (const gateway of [createGateway(vars, deploymentFiles), createGateway({}, {})]) {
      for (const path of [
        "/svc/attester/health",
        "/svc/attester/nope",
        "/svc/pepper/v1/key",
        "/svc/wallets/health",
        "/svc/nope",
        "/api/svc",
      ]) {
        const res = await gateway(new Request(`https://mergen.test${path}`));
        expect(res.headers.get("cache-control"), path).toBe("no-store");
      }
    }
  });

  it("lets browsers keep the pictures and the film for a day", () => {
    expect(cacheOf(testnet.headers, "/marks/(.*)")).toBe("public, max-age=86400, immutable");
    expect(cacheOf(testnet.headers, "/(flags|icons|video)/(.*)")).toMatch(/max-age=86400/);
  });
});
