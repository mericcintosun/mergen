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
import { Barretenberg } from "@aztec/bb.js";
import { compile_program, createFileManager } from "@noir-lang/noir_wasm";
import { CIRCUIT_KEY_SHA256 } from "../src/circuit.ts";
import { FILES_FOLDER, makeFiles } from "../src/files.ts";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const SOURCE = path.join(root, "circuits/telegram-number");
const PROGRAM = path.join(root, "packages/telegram-proof/circuit/telegram-number.json");
const KEY = path.join(root, "contracts/telegram-attester/circuit/vk.bin");

/** The circuit as the prover needs it: without what only a debugger would read. */
async function compile() {
  const quiet = () => {};
  const { program, warnings } = await compile_program(
    createFileManager(SOURCE),
    undefined,
    quiet,
    quiet,
  );
  // Four are known, all about vendor/sha256. circuits/README.md says why they are harmless.
  console.log(`The compiler has ${warnings.length} warnings.`);
  const { noir_version, abi, bytecode } = program;
  return { bytecode, text: `${JSON.stringify({ noir_version, abi, bytecode })}\n` };
}

/** @param {string} bytecode */
async function keyAndSteps(bytecode) {
  await makeFiles();
  const code = gunzipSync(Buffer.from(bytecode, "base64"));
  const prover = await Barretenberg.new({ threads: 4, crsPath: FILES_FOLDER });
  try {
    const [steps, room] = await prover.acirGetCircuitSizes(code, false, true);
    await prover.initSRSForCircuitSize(room);
    return { steps, room, key: Buffer.from(await prover.acirWriteVkUltraKeccakZKHonk(code)) };
  } finally {
    await prover.destroy();
  }
}

const { text, bytecode } = await compile();
const { key, steps, room } = await keyAndSteps(bytecode);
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
