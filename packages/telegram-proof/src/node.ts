/**
 * Makes the proof in Node, for tests and scripts, with `@aztec/bb.js` as it is.
 */
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { gunzipSync } from "node:zlib";
import { Barretenberg } from "@aztec/bb.js";
import type { MakeProof } from "@mergenpay/sdk";
import { Noir, type CompiledCircuit } from "@noir-lang/noir_js";
import { FILES_FOLDER, makeFiles } from "./files.ts";
import { proofIn, proofInputs } from "./inputs.ts";

/** With more threads it is hardly faster. */
const MOST_THREADS = 4;

/** `circuits/telegram-number`, compiled by scripts/circuit.mjs. */
export const circuit = JSON.parse(
  readFileSync(new URL("../circuit/telegram-number.json", import.meta.url), "utf8"),
) as CompiledCircuit;

/** What Barretenberg takes: the steps of the circuit, unpacked. */
export const bytecode: Uint8Array = gunzipSync(Buffer.from(circuit.bytecode, "base64"));

/**
 * A `MakeProof`: it takes a few seconds. It ends its threads and frees its memory each time,
 * so there is nothing to close. The first call on a computer fetches the prover's points (8 MB).
 */
export const proveInNode: MakeProof = async (request) => {
  const inputs = await proofInputs(request);
  const { witness } = await new Noir(circuit).execute(inputs);

  await makeFiles();
  const threads = Math.min(availableParallelism(), MOST_THREADS);
  const prover = await Barretenberg.new({ threads, crsPath: FILES_FOLDER });
  try {
    await prover.acirInitSRS(bytecode, false, true);
    return proofIn(await prover.acirProveUltraKeccakZKHonk(bytecode, gunzipSync(witness)), inputs);
  } finally {
    await prover.destroy();
  }
};
