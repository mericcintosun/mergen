import { USAGE, parseCommand } from "./args";
import { find } from "./find";
import { pay } from "./pay";
import { VERSION } from "./version";

/** Everything the command touches outside itself. Tests pass their own. */
export type RunDeps = {
  fetch?: typeof fetch;
  /** The result, on standard output. */
  out: (line: string) => void;
  /** What happens meanwhile, on standard error, so that --json stays clean. */
  note: (line: string) => void;
  ask: (question: string) => Promise<string>;
  env: Record<string, string | undefined>;
};

/**
 * Runs one command and returns its exit code: 0 it worked, 1 nobody to pay or nothing was
 * sent, 2 the command line is wrong, 3 nobody could be asked or the outcome is not known.
 */
export async function run(argv: string[], deps: RunDeps): Promise<number> {
  const command = parseCommand(argv);
  if (command === "version") {
    deps.out(VERSION);
    return 0;
  }
  if (command === null || command === "help") {
    deps.out(USAGE);
    return command === null ? 2 : 0;
  }
  return command.name === "find" ? find(command, deps) : pay(command, deps);
}
