#!/usr/bin/env node
import { askAtTerminal } from "./ask";
import { run } from "./run";

process.exitCode = await run(process.argv.slice(2), {
  out: (line) => process.stdout.write(`${line}\n`),
  note: (line) => process.stderr.write(`${line}\n`),
  env: process.env,
  ask: async (question) => {
    // Nobody is there to answer: that is a no.
    if (!process.stdin.isTTY) return "";
    return askAtTerminal(question, process.stdin, process.stderr);
  },
});

// A slow server may still be about to answer a question that another one has settled. Nobody
// waits for that any more, and it would keep the program running. Without such a question the
// program is over before this timer, which does not keep it running either.
setTimeout(() => process.exit(), 250).unref();
