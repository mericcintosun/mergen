/**
 * The content security policy in vercel.json, checked against what the site really needs.
 * A policy that is too loose protects nothing, and one that is too tight breaks the app only
 * after a deployment, so both directions are tested here. e2e/pages.spec.ts then opens every
 * page of the production build with the policy switched on.
 */
import { describe, expect, it } from "vitest";
import { config } from "@/lib/config";
import indexHtml from "../index.html?raw";
import vercel from "../../../vercel.json";

const everyPage = vercel.headers.find((rule) => rule.source === "/(.*)")!.headers;
const policy = new Map(
  everyPage
    .find((header) => header.key === "Content-Security-Policy")!
    .value.split(";")
    .map((part) => part.trim().split(/\s+/))
    .map(([name, ...values]) => [name!, values]),
);

/** WebAssembly that comes from the site itself, and nothing that is made from text. */
const WASM = "'wasm-unsafe-eval'";

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

describe("the content security policy", () => {
  it("allows the one inline script of index.html by its hash, and no other", async () => {
    const inline = [...indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    expect(inline).toHaveLength(1);
    const scripts = policy.get("script-src")!.filter((value) => value !== WASM);
    expect(scripts).toEqual(["'self'", `'sha256-${await sha256(inline[0]!)}'`]);
  });

  it("lets the device run WebAssembly, and no text as a script", () => {
    // Checking Telegram's answer on the person's own device needs it (packages/telegram-proof).
    expect(policy.get("script-src")).toContain(WASM);
    expect([...policy.values()].flat()).not.toContain("'unsafe-eval'");
  });

  it("lets the app reach its own origin and the test network, and nothing else", () => {
    const { horizonUrl, friendbotUrl, directory } = config;
    const rpcUrl = directory?.rpcUrl ?? "https://soroban-testnet.stellar.org";
    const needed = [horizonUrl, rpcUrl, friendbotUrl].map((url) => new URL(url).origin);
    expect(policy.get("connect-src")).toEqual(["'self'", ...needed]);
  });

  it("closes what the site does not use", () => {
    expect(policy.get("default-src")).toEqual(["'self'"]);
    for (const name of ["object-src", "frame-src", "frame-ancestors"]) {
      expect(policy.get(name), name).toEqual(["'none'"]);
    }
    for (const name of ["base-uri", "form-action", "font-src"]) {
      expect(policy.get(name), name).toEqual(["'self'"]);
    }
  });
});
