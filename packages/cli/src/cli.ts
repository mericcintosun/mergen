#!/usr/bin/env node
import { run } from "./run";

process.exitCode = await run(process.argv.slice(2), {
  out: (line) => process.stdout.write(`${line}\n`),
});
