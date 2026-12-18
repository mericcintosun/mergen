#!/usr/bin/env node
/**
 * `mergen-mcp` with no argument serves the assistant's tools over standard input and output: an
 * MCP host (Claude Desktop, Claude Code, an editor) starts it that way. The other words set the
 * assistant up and take it down, for a person at a terminal.
 */
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { TESTNET_DEPLOYMENT } from "@mergenpay/sdk";
import { folderOf, readAssistant } from "./files";
import { createServer } from "./server";
import { SetupError, setup, stop, type Terminal } from "./setup";

const USAGE = `An assistant that can pay people by phone number, on Stellar's test network.

  mergen-mcp setup --person "Sample=+447700900100"   make a key and a budget
  mergen-mcp                                         serve the tools (an MCP host does this)
  mergen-mcp stop                                    take the budget away

Options for setup
  --person <name=number>   somebody the assistant may pay; give it once for each, up to ten
  --limit <amount>         the most in each period (20)
  --period <days>          the length of a period (7)
  --days <days>            how long the budget lasts (30, at most 150)
  --asset <code>           USDC (the default) or XLM
  --from <address>         pay from a wallet of your own, which signs once;
                           without it, a new wallet with free test money is made

The key and the budget are kept in ~/.config/mergen-assistant, or in MERGEN_ASSISTANT_DIR.`;

const terminal: Terminal = {
  say: (line) => process.stderr.write(`${line}\n`),
  ask: async (question) => {
    const lines = createInterface({ input: process.stdin, output: process.stderr });
    try {
      return await lines.question(question);
    } finally {
      lines.close();
    }
  },
};

async function main(argv: string[]): Promise<number> {
  const folder = folderOf(process.env);
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      person: { type: "string", multiple: true, default: [] },
      limit: { type: "string", default: "20" },
      period: { type: "string", default: "7" },
      days: { type: "string", default: "30" },
      asset: { type: "string", default: "USDC" },
      from: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const [word, ...rest] = positionals;
  if (values.help || rest.length > 0) {
    terminal.say(USAGE);
    return values.help ? 0 : 2;
  }
  switch (word) {
    case undefined:
      // It also starts before anything is set up, and the tools then say what to do: most
      // hosts show a server that ends at once as "failed", without its reason.
      serveStdio(() => createServer(() => readAssistant(folder), TESTNET_DEPLOYMENT), {
        onerror: (error) => terminal.say(error.message),
      });
      return 0;
    case "setup": {
      if (values.person.length === 0) throw new SetupError("Name at least one --person.");
      const { person: people, limit, asset, from } = values;
      const [periodDays, days] = [Number(values.period), Number(values.days)];
      if (!(periodDays > 0) || !(days > 0) || !(Number(limit) > 0)) {
        throw new SetupError("--limit, --period and --days have to be above zero.");
      }
      await setup({ folder, people, limit, periodDays, days, asset, from }, terminal);
      terminal.say(
        '\nNow add it to your assistant as a server with the command "npx @mergenpay/mcp".',
      );
      return 0;
    }
    case "stop":
      await stop(folder, terminal);
      return 0;
    default:
      terminal.say(USAGE);
      return 2;
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (err) {
  // A sentence for the person, and never a key or a stack.
  terminal.say(err instanceof Error ? err.message : "It did not work.");
  process.exitCode = 1;
}
