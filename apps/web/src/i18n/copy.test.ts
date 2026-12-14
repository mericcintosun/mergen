import { describe, expect, it } from "vitest";
import { en } from "./locales/en";

/**
 * The word test. Every string a visitor can read lives in the locale (the app)
 * or in src/content/** (the site pages), and every one of them is checked
 * here against the frontend word list: an ordinary person must never meet a
 * technical word. Technical depth belongs in the repository docs.
 */

/** Every string in a value, with its dotted path. Functions and numbers are skipped. */
function entries(node: unknown, prefix = ""): [string, string][] {
  if (typeof node === "string") return [[prefix, node]];
  if (Array.isArray(node)) return node.flatMap((v, i) => entries(v, `${prefix}[${i}]`));
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([k, v]) => entries(v, prefix ? `${prefix}.${k}` : k));
  }
  return [];
}

const contentModules = import.meta.glob<Record<string, unknown>>(
  ["../content/**/*.ts", "!../content/**/*.test.ts"],
  { eager: true },
);

const locale = entries(en);
const content = Object.entries(contentModules).flatMap(([file, mod]) =>
  entries(mod, file.replace("../content/", "content/")),
);
const all = [...locale, ...content.map(([k, v]) => [k, v] as [string, string])];

/** The frontend word list from the art direction: never in UI copy. */
const FORBIDDEN: [string, RegExp][] = [
  ["blockchain", /\bblock ?chains?\b/i],
  ["on-chain", /\bon[- ]?chain\b/i],
  ["ledger", /\bledgers?\b/i],
  ["hash", /\bhash(es|ed)?\b/i],
  ["transaction ID", /\btransaction ids?\b/i],
  ["contract", /\bcontracts?\b/i],
  ["Soroban", /\bsoroban\b/i],
  ["SEP", /\bSEP(-?\d+)?\b/],
  ["federation", /\bfederat(ion|ed)\b/i],
  ["protocol", /\bprotocols?\b/i],
  ["identifier", /\bidentifiers?\b/i],
  ["blind", /\bblind(ed|ing)?\b/i],
  ["BLS", /\bBLS\b/i],
  ["key", /\bkeys?\b/i],
  ["keypair", /\bkey ?pairs?\b/i],
  ["secret", /\bsecrets?\b/i],
  ["signature", /\bsignatures?\b/i],
  ["attester or attested", /\battest(er|ers|ed|ation)?\b/i],
  ["pepper", /\bpepper\b/i],
  ["bridge", /\bbridges?\b/i],
  ["record store", /\brecord stores?\b/i],
  ["stand-in", /\bstand-?ins?\b/i],
  ["Horizon", /\bhorizon\b/i],
  ["Friendbot", /\bfriendbot\b/i],
  ["testnet", /\btest-?net\b/i],
  ["lookup service", /\blookup services?\b/i],
  ["USDC", /\bUSDC\b/i],
  ["API", /\bAPIs?\b/],
  ["SDK", /\bSDKs?\b/i],
  ["CLI", /\bCLI\b/i],
];

/** Words that make copy read like a generated landing page. */
const CLICHES: [string, RegExp][] = [
  ["revolutionary", /\brevolutionary\b/i],
  ["seamless", /\bseamless(ly)?\b/i],
  ["unlock", /\bunlock(s|ed|ing)?\b/i],
  ["empower", /\bempower(s|ed|ing)?\b/i],
  ["supercharge", /\bsupercharge[sd]?\b/i],
  ["next-gen", /\bnext[- ]gen\b/i],
  ["web3", /\bweb ?3\b/i],
  ["cutting-edge", /\bcutting[- ]edge\b/i],
  ["effortless", /\beffortless(ly)?\b/i],
  ["magic", /\bmagic(al)?\b/i],
];

describe("UI copy", () => {
  it("has strings in the locale", () => {
    expect(locale.length).toBeGreaterThan(50);
  });

  it("finds the site content files", () => {
    expect(Object.keys(contentModules)).toContain("../content/site.ts");
  });

  it.each(FORBIDDEN)("never says '%s'", (_word, pattern) => {
    const hits = all.filter(([, v]) => pattern.test(v));
    expect(hits).toEqual([]);
  });

  it("uses 'verified' only in 'verified by Telegram'", () => {
    const hits = all.filter(([, v]) =>
      /\bverified\b/i.test(v.replace(/verified by telegram/gi, "")),
    );
    expect(hits).toEqual([]);
  });

  it.each(CLICHES)("never says '%s'", (_word, pattern) => {
    const hits = all.filter(([, v]) => pattern.test(v));
    expect(hits).toEqual([]);
  });

  it("calls nothing open source", () => {
    expect(all.filter(([, v]) => /\bopen[- ]source\b/i.test(v))).toEqual([]);
  });

  it("says 'Nothing was sent' on every payment outcome", () => {
    const bodies = locale.filter(([k]) => /^tray\.outcome\.\w+\.body$/.test(k));
    expect(bodies.length).toBeGreaterThan(0);
    for (const [, v] of bodies) expect(v).toContain("Nothing was sent.");
  });

  it("has no exclamation marks", () => {
    expect(all.filter(([, v]) => v.includes("!"))).toEqual([]);
  });

  it("is English only: no language keys", () => {
    expect(all.some(([k]) => /(^|\.)(language|lang|es|spanish|english|espanol)$/i.test(k))).toBe(
      false,
    );
    expect(all.filter(([, v]) => /español|english/i.test(v))).toEqual([]);
  });

  it("contains no phone number outside the fiction range", () => {
    for (const [, v] of all) {
      const digits = v.match(/\+?\d[\d ]{7,}\d/g) ?? [];
      for (const d of digits) expect(d.replace(/\D/g, "")).toMatch(/^447700900\d{0,3}$/);
    }
  });

  it("interpolates with {{name}} placeholders only", () => {
    const bad = locale.filter(([, v]) => /\{[^{}]*\}/.test(v.replace(/\{\{\w+\}\}/g, "")));
    expect(bad).toEqual([]);
  });
});
