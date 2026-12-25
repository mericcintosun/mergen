/** What the command line understands, and what it says when it does not. */
import { parseArgs } from "node:util";

export const USAGE = `Pay a phone number on Stellar. Everything here uses the test network.

  npx @mergenpay/cli find <number>            who is behind a number
  npx @mergenpay/cli pay <number> <amount>    pay the number

Options for pay
  --asset <code>    USDC (dollars, the default) or XLM
  --dollars         the amount is in dollars, whatever the asset
  --note <text>     up to 64 bytes; everybody can read it
  --test-wallet     pay from a new wallet with free test money, and forget it afterwards
  --yes             do not ask before paying
                    Without --test-wallet, the payer's secret key (S...) is read from the
                    environment variable MERGEN_SECRET. Never type a key into a command.

Options for find
  --local           use the services that \`pnpm dev\` starts in a checkout of Mergen
  --attester <url>  another number service; then also --pepper <url>, its blind lookup service

Options for both
  --json            print the result as JSON, for scripts
  -h, --help        this text
  -v, --version     the version

Try it with the sample number, linked until 18 March 2027:  npx @mergenpay/cli find +447700900100`;

export type Command = {
  name: "find" | "pay";
  number: string;
  amount?: string;
  asset: string;
  dollars: boolean;
  note?: string;
  testWallet: boolean;
  yes: boolean;
  json: boolean;
  /** The services to ask, or null for the public demo. */
  services: { attesterUrl: string; pepperUrl?: string } | null;
};

const LOCAL = { attesterUrl: "http://localhost:8792", pepperUrl: "http://localhost:8793" };

/** The command, "help" or "version" when that was asked for, or null when the line makes no sense. */
export function parseCommand(argv: string[]): Command | "help" | "version" | null {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        asset: { type: "string", default: "USDC" },
        dollars: { type: "boolean", default: false },
        note: { type: "string" },
        "test-wallet": { type: "boolean", default: false },
        yes: { type: "boolean", short: "y", default: false },
        json: { type: "boolean", default: false },
        local: { type: "boolean", default: false },
        attester: { type: "string" },
        pepper: { type: "string" },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch {
    return null;
  }
  const { values, positionals } = parsed;
  if (values.help) return "help";
  if (values.version) return "version";
  const [name, number, amount, ...rest] = positionals;
  if ((name !== "find" && name !== "pay") || !number || rest.length > 0) return null;
  if ((name === "pay") !== (amount !== undefined)) return null;
  const { attester, pepper } = values;
  if (pepper && !attester) return null;
  return {
    name,
    number,
    amount,
    asset: values.asset.toUpperCase(),
    dollars: values.dollars,
    note: values.note,
    testWallet: values["test-wallet"],
    yes: values.yes,
    json: values.json,
    services: attester ? { attesterUrl: attester, pepperUrl: pepper } : values.local ? LOCAL : null,
  };
}
