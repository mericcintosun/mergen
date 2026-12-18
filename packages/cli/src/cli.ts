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
