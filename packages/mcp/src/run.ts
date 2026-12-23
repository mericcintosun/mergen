/** What the command line understands, and what it says when it does not. */
import { parseArgs } from "node:util";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { TESTNET_DEPLOYMENT } from "@mergenpay/sdk";
import { folderOf, readAssistant } from "./files";
import { createServer } from "./server";
import { SetupError, setup, stop, type Terminal } from "./setup";
import { VERSION } from "./version";

export const USAGE = `An assistant that can pay people by phone number, on Stellar's test network.

  npx @mergenpay/mcp setup --person "Sample=+447700900100"   make a key and a budget
  npx @mergenpay/mcp                                         serve the tools (an MCP host does this)
  npx @mergenpay/mcp stop                                    take the budget away

Options for setup
  --person <name=number>   somebody the assistant may pay; give it once for each, up to ten
  --limit <amount>         the most in each period (20)
  --period <days>          the length of a period (7)
  --days <days>            how long the budget lasts (30, at most 150)
  --asset <code>           USDC (the default) or XLM
  --from <address>         pay from a wallet of your own: it signs now, and for "stop";
                           without it, a new wallet with free test money is made

Other options
  -h, --help               this text
  -v, --version            the version

The key and the budget are kept in ~/.config/mergen-assistant, or in MERGEN_ASSISTANT_DIR.`;

/** Everything the command touches outside itself. Tests pass their own. */
export type RunDeps = {
  /** The person at the terminal, on standard error. */
  terminal: Terminal;
  /** Standard output. While the tools are served it belongs to the MCP host. */
  out: (line: string) => void;
  env: Record<string, string | undefined>;
};

/**
 * Runs one command and returns its exit code: 0 it worked, or the tools are being served, and
 * 2 the command line is wrong. Anything else that goes wrong is thrown, as a sentence.
 */
export async function run(argv: string[], { terminal, out, env }: RunDeps): Promise<number> {
  const folder = folderOf(env);
  let parsed;
  try {
    parsed = parseArgs({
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
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch {
    // An option nobody knows, or one without its value. Node's message is about its parser.
    terminal.say(USAGE);
    return 2;
  }
  const { values, positionals } = parsed;
  const [word, ...rest] = positionals;
  if (values.help || rest.length > 0) {
    terminal.say(USAGE);
    return values.help ? 0 : 2;
  }
  if (values.version) {
    out(VERSION);
    return 0;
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
