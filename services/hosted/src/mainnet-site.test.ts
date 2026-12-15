import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import mainnet from "../../../vercel.mainnet.json";
import testnet from "../../../vercel.json";

// The main network's host as a deployment: its settings file, and the one page a person sees
// who opens the address in a browser.

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url).href);
const root = at("../../..").replace(/\/$/, "");
const site = at("../mainnet-site");
const pages = readdirSync(site)
  .filter((name) => name.endsWith(".html"))
  .map((name) => ({ name, html: readFileSync(`${site}/${name}`, "utf8") }));

type Rule = { source: string; headers: Array<{ key: string; value: string }> };
const rule = (headers: Rule[], source: string) => headers.find((h) => h.source === source);

describe("vercel.mainnet.json", () => {
  it("sends the service paths to the same function as the other deployment", () => {
    expect(mainnet.rewrites).toEqual(testnet.rewrites);
    expect(mainnet.functions).toEqual(testnet.functions);
    expect(existsSync(`${root}/api/svc.js`)).toBe(true);
  });

  it("serves the small page, and builds no site", () => {
    expect(`${root}/${mainnet.outputDirectory}`).toBe(site);
    const script = /run (\S+)$/.exec(mainnet.buildCommand)![1]!;
    const { scripts } = JSON.parse(readFileSync(`${root}/services/hosted/package.json`, "utf8"));
    expect(scripts[script]).toContain("--services-only");
  });

  it("gives the service paths the same headers as the other deployment", () => {
    for (const source of ["/(api|svc)/(.*)", "/address(.*)", "/.well-known/stellar.toml"]) {
      expect(rule(mainnet.headers, source), source).toBeDefined();
      expect(rule(mainnet.headers, source)).toEqual(rule(testnet.headers, source));
    }
  });

  it("allows the page its own style sheet and icon, and nothing else", () => {
    const headers = rule(mainnet.headers, "/(.*)")!.headers;
    const policy = headers.find((h) => h.key === "Content-Security-Policy")!.value;
    expect(policy.split("; ")).toEqual([
      "default-src 'none'",
      "style-src 'self'",
      "img-src 'self'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ]);
  });
});

describe("the page", () => {
  it("works under that policy: no script, no style inside it, no file from elsewhere", () => {
    expect(pages.map((page) => page.name).sort()).toEqual(["404.html", "index.html"]);
    for (const { name, html } of pages) {
      expect(html, name).not.toMatch(/<script|<style|\sstyle=|\son[a-z]+=/i);
      const links = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]!);
      for (const link of links) {
        if (link.startsWith("/")) expect(existsSync(`${site}${link}`), link).toBe(true);
        else expect(link).toBe("https://mergen-pi.vercel.app");
      }
    }
  });

  it("uses everyday words only", () => {
    // The words the interface never uses (AGENTS.md), and nothing that looks like an address.
    const technical =
      /block ?chain|on-?chain|ledger|hash|contract|soroban|\bSEP\b|federat|protocol|identifier|blind|\bBLS\b|\bkeys?\b|secret|signature|attest|pepper|bridge|stand-in|horizon|friendbot|testnet|lookup service|\bUSDC\b|\bAPI\b|\bSDK\b|\bCLI\b|\bverified\b/i;
    for (const { name, html } of pages) {
      const text = html
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<[^>]+>/g, " ")
        .concat(...[...html.matchAll(/content="([^"]+)"/g)].map((m) => ` ${m[1]}`));
      expect(text, name).not.toMatch(technical);
      expect(text, name).not.toMatch(/[GC][A-Z2-7]{20,}|\*\w+\./);
    }
  });
});
