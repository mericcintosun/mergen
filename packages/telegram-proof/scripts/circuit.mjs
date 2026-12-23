/**
 * Compiles circuits/telegram-number and makes its key.
 *
 *   pnpm circuit:build   writes both: circuit/telegram-number.json, which the prover runs, and
 *                        contracts/telegram-attester/circuit/vk.bin, which the contract has built in
 *   pnpm circuit:check   writes nothing. It ends with an error when one of them is not what the
 *                        circuit gives.
 *
 * Both have to come from the same circuit and the same versions of Noir and Barretenberg: the
 * contract refuses every proof that was made for another key. So a changed circuit needs a new
 * contract, and `CIRCUIT_KEY_SHA256` in src/circuit.ts has to be changed by hand.
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { compile_program, createFileManager } from "@noir-lang/noir_wasm";
import { KIND, startBarretenberg } from "../src/barretenberg-node.ts";
import { CIRCUIT_KEY_SHA256 } from "../src/circuit.ts";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const SOURCE = path.join(root, "circuits/telegram-number");
const PROGRAM = path.join(root, "packages/telegram-proof/circuit/telegram-number.json");
const KEY = path.join(root, "contracts/telegram-attester/circuit/vk.bin");

/** The prover has points for this many steps (src/files.ts), and the proof's size follows it. */
const ROOM = 2 ** 18;

/** The circuit as the prover needs it: without what only a debugger would read. */
async function compile() {
  const quiet = () => {};
  const { program, warnings } = await compile_program(
    createFileManager(SOURCE),
    undefined,
    quiet,
    quiet,
  );
  // There are none. One that appears is something new to read: see circuits/README.md.
  console.log(`The compiler has ${warnings.length} warnings.`);
  const { noir_version, abi, bytecode } = program;
  return { noir_version, abi, bytecode };
}

/** @param {string} bytecode */
async function keyAndSteps(bytecode) {
  const circuit = {
    name: "telegram_number",
    bytecode: gunzipSync(Buffer.from(bytecode, "base64")),
  };
  const prover = await startBarretenberg(4);
  try {
    const { numGates: steps, numGatesDyadic: room } = await prover.circuitStats({
      circuit: { ...circuit, verificationKey: new Uint8Array() },
      includeGatesPerOpcode: false,
      settings: KIND,
    });
    if (room !== ROOM) {
      const count = `${steps.toLocaleString("en-US")} steps, which need room for ${room}`;
      throw new Error(
        `The circuit has ${count}. The prover and the contract are made for ${ROOM}.`,
      );
    }
    const { bytes } = await prover.circuitComputeVk({ circuit, settings: KIND });
    return { steps, room, key: Buffer.from(bytes) };
  } finally {
    await prover.destroy();
  }
}

const compiled = await compile();
const { key, steps, room } = await keyAndSteps(compiled.bytecode);
// The prover gets the key with the circuit, so that it does not work it out for every proof.
const text = `${JSON.stringify({ ...compiled, key: key.toString("base64") })}\n`;
const sha256 = createHash("sha256").update(key).digest("hex");
const count = (/** @type {number} */ n) => n.toLocaleString("en-US");
console.log(`The circuit has ${count(steps)} steps, and ${count(room)} fit. Its key: ${sha256}`);

if (process.argv.includes("--check")) {
  const wrong = [
    (await readFile(PROGRAM, "utf8")) !== text && path.relative(root, PROGRAM),
    !(await readFile(KEY)).equals(key) && path.relative(root, KEY),
    CIRCUIT_KEY_SHA256 !== sha256 && "CIRCUIT_KEY_SHA256 in packages/telegram-proof/src/circuit.ts",
  ].filter(Boolean);
  if (wrong.length > 0) {
    console.error(`Not what circuits/telegram-number gives:\n  ${wrong.join("\n  ")}`);
    process.exitCode = 1;
  } else {
    console.log("The compiled circuit and the key in the contract are the ones it gives.");
  }
} else {
  await writeFile(PROGRAM, text);
  await writeFile(KEY, key);
  console.log(`Written: ${[PROGRAM, KEY].map((file) => path.relative(root, file)).join(", ")}`);
  if (CIRCUIT_KEY_SHA256 !== sha256) {
    console.log("It is another key. Change CIRCUIT_KEY_SHA256 in src/circuit.ts as well.");
  }
}
