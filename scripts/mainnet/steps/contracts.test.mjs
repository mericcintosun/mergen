// Run: pnpm test:scripts

import assert from "node:assert/strict";
import { test } from "node:test";
import { uploadsToDo } from "./contracts.mjs";

const code = {
  directory: { wasm: Buffer.from("directory"), hash: "aa".repeat(32) },
  pay: { wasm: Buffer.from("pay"), hash: "bb".repeat(32) },
};
/** A network that asks this much for storing each contract's code. */
const ledgerAsking = (xlm, there = []) => ({
  hasCode: async (hash) => there.includes(hash),
  cost: async () => xlm,
});

test("code that costs more than the tool allows stops before any money is asked for", async () => {
  await assert.rejects(
    uploadsToDo({ ledger: ledgerAsking(31.4) }, code),
    /the directory code on the ledger costs 31\.4 XLM now, more than the 25 XLM.*Nothing was spent/,
  );
});

test("what is to upload, and what it costs", async () => {
  const todo = await uploadsToDo({ ledger: ledgerAsking(17.3) }, code);
  assert.deepEqual(
    todo.map(({ name, cost }) => [name, cost]),
    [
      ["directory", 17.3],
      ["pay", 17.3],
    ],
  );
  // Code that is on the ledger already is not paid for again.
  const rest = await uploadsToDo({ ledger: ledgerAsking(17.3, [code.directory.hash]) }, code);
  assert.deepEqual(
    rest.map(({ name }) => name),
    ["pay"],
  );
});
