#!/usr/bin/env node
/**
 * `mergen-mcp` with no argument serves the assistant's tools over standard input and output: an
 * MCP host (Claude Desktop, Claude Code, an editor) starts it that way. The other words set the
 * assistant up and take it down, for a person at a terminal.
 */
import { createInterface } from "node:readline/promises";
import { run } from "./run";
import type { Terminal } from "./setup";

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

try {
  process.exitCode = await run(process.argv.slice(2), {
    terminal,
    out: (line) => process.stdout.write(`${line}\n`),
    env: process.env,
  });
} catch (err) {
  // A sentence for the person, and never a key or a stack.
  terminal.say(err instanceof Error ? err.message : "It did not work.");
  process.exitCode = 1;
}
