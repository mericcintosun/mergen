import { parseArgs } from "node:util";
import { resolvePhone, type ResolveResult } from "@mergen/sdk";

export const USAGE = `Usage: mergen resolve <number> [--attester <url>] [--pepper <url>] [--json]

Finds the wallet linked to a phone number.

  --attester <url>  Number service base URL (default http://localhost:8792, the one \`pnpm dev\` starts)
  --pepper <url>    Blind evaluation base URL. When set, only a blinded point is sent, not the number.
  --json            Print the result as JSON.

The number service reads the directory contract on Stellar testnet. Started without a
contract, it answers from its local stand-in store; the last line of the output says which.`;

export type RunDeps = { fetch?: typeof fetch; out: (line: string) => void };

function describe(r: ResolveResult): string[] {
  switch (r.status) {
    case "found":
      return [
        `Found: ${r.destination}`,
        `Lookup path: ${r.path === "blind" ? "blind (the number was not sent)" : "server (the number was sent to the lookup service)"}`,
        `Identifier: ${r.record.identifier} (${r.record.identifierMode === "bls-test-key" ? "published test key" : "hmac-dev fallback"})`,
        `Claimed: ${r.record.claimedAt}  Expires: ${r.record.expiresAt}`,
        r.record.store === "stellar"
          ? "Record store: the directory contract on Stellar testnet"
          : "Record store: local stand-in (not on Stellar)",
      ];
    case "none":
      return ["No one has claimed this number."];
    case "expired":
      return [`This number's record expired at ${r.expiredAt}.`];
    case "conflict":
      return ["Records disagree about this number. Nothing to pay."];
    case "invalid":
      return ["That is not a possible phone number."];
    case "rate_limited":
      return [`Too many lookups. Try again in ${r.retryAfter} s.`];
    case "unavailable":
      return ["The lookup service is not reachable right now."];
  }
}

/** Runs the CLI. Returns the exit code. Never prints the number itself. */
export async function run(argv: string[], deps: RunDeps): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        attester: { type: "string", default: "http://localhost:8792" },
        pepper: { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch {
    deps.out(USAGE);
    return 2;
  }
  const [command, input, ...rest] = parsed.positionals;
  if (parsed.values.help || command !== "resolve" || !input || rest.length > 0) {
    deps.out(USAGE);
    return parsed.values.help ? 0 : 2;
  }

  const result = await resolvePhone(input, {
    attesterUrl: parsed.values.attester,
    ...(parsed.values.pepper ? { pepperUrl: parsed.values.pepper } : {}),
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  });

  if (parsed.values.json) {
    // e164 is left out so the number is not echoed into terminal logs.
    deps.out(
      JSON.stringify(result, (key, value: unknown) => (key === "e164" ? undefined : value), 2),
    );
  } else {
    for (const line of describe(result)) deps.out(line);
  }
  if (result.status === "found") return 0;
  if (result.status === "none" || result.status === "expired" || result.status === "conflict")
    return 1;
  return result.status === "invalid" ? 2 : 3;
}
