/**
 * Makes the proof in Node, for tests and scripts. It uses `@aztec/bb.js` as it is, with a few
 * threads, and the points that `scripts/files.mjs` has checked.
 */
import { UltraHonkBackend } from "@aztec/bb.js";
import type { MakeProof } from "@mergenpay/sdk";
import { Noir, type CompiledCircuit } from "@noir-lang/noir_js";
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { makeFiles } from "../scripts/files.mjs";
import { proofInputs } from "./inputs.ts";

/** More threads than these make it hardly faster. */
const MOST_THREADS = 4;

/**
 * A `MakeProof`. It takes a few seconds, and frees its memory and its threads at the end, so
 * there is nothing to close. The first call on a machine fetches the points (8 MB).
 */
export const proveInNode: MakeProof = async (request) => {
  const inputs = await proofInputs(request);
  const circuit = JSON.parse(
    await readFile(new URL("../circuit/telegram-number.json", import.meta.url), "utf8"),
  ) as CompiledCircuit;
  await makeFiles();
  const { witness } = await new Noir(circuit).execute(inputs);
  const backend = new UltraHonkBackend(circuit.bytecode, {
    threads: Math.min(availableParallelism(), MOST_THREADS),
    crsPath: fileURLToPath(new URL("../files", import.meta.url)),
  });
  try {
    return (await backend.generateProof(witness, { keccakZK: true })).proof;
  } finally {
    await backend.destroy();
  }
};
