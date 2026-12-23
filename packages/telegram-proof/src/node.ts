/**
 * Makes the proof in Node, for tests and scripts, with `@aztec-foundation/bb.js`.
 */
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { gunzipSync } from "node:zlib";
import type { MakeProof } from "@mergenpay/sdk";
import { Noir, type CompiledCircuit } from "@noir-lang/noir_js";
import { KIND, startBarretenberg } from "./barretenberg-node.ts";
import { proofIn, proofInputs } from "./inputs.ts";

/** With more threads it is hardly faster. */
const MOST_THREADS = 4;

/** `circuits/telegram-number`, compiled by scripts/circuit.mjs, and its key in base64. */
export const circuit = JSON.parse(
  readFileSync(new URL("../circuit/telegram-number.json", import.meta.url), "utf8"),
) as CompiledCircuit & { key: string };

/** What Barretenberg takes: the steps of the circuit, unpacked. */
export const bytecode: Uint8Array = gunzipSync(Buffer.from(circuit.bytecode, "base64"));

/**
 * The circuit's key, the one that the contract has built in. Barretenberg works it out again
 * for every proof that comes without it, which takes more than a second on one thread. It
 * checks its own proof against the key it is given, so a wrong one here gives no proof at all.
 */
export const key: Uint8Array = Buffer.from(circuit.key, "base64");

/**
 * A `MakeProof`: it takes a few seconds. It ends its threads and frees its memory each time,
 * so there is nothing to close. The first call on a computer fetches the prover's points
 * (16.8 MB).
 */
export const proveInNode: MakeProof = async (request) => {
  const inputs = await proofInputs(request);
  const { witness } = await new Noir(circuit).execute(inputs);

  const prover = await startBarretenberg(Math.min(availableParallelism(), MOST_THREADS));
  try {
    const { publicInputs, proof } = await prover.circuitProve({
      circuit: { name: "telegram_number", bytecode, verificationKey: key },
      witness: gunzipSync(witness),
      settings: KIND,
    });
    return proofIn(Buffer.concat([...publicInputs, ...proof]), inputs);
  } finally {
    await prover.destroy();
  }
};
