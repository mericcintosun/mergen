/**
 * Real proofs, checked by `@aztec-foundation/bb.js` with the key that the contract has built
 * in. The contract's own check of them is in contracts/telegram-attester.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { Barretenberg } from "@aztec-foundation/bb.js";
import { Noir } from "@noir-lang/noir_js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KIND, startBarretenberg as startChecker } from "./barretenberg-node.ts";
import { startBarretenberg } from "./barretenberg.ts";
import { CIRCUIT_KEY_SHA256, PROOF_BYTES } from "./circuit.ts";
import {
  SOMEBODY_ELSES,
  TEXT,
  answerFor,
  answerOfLength,
  halves,
  identifierOf,
  inputsFor,
  sha256,
  signedText,
} from "./fake-answers.ts";
import { FILES_FOLDER } from "./files.ts";
import { proofIn, publicValues, type CircuitInputs } from "./inputs.ts";
import { bytecode, circuit, key as proversKey, proveInNode } from "./node.ts";

const MINUTE = 60_000;
const key = readFileSync(
  new URL("../../../contracts/telegram-attester/circuit/vk.bin", import.meta.url),
);
const file = (name: string) => readFileSync(`${FILES_FOLDER}/${name}`);

const answer = answerFor();
const inputs = inputsFor(answer);
const request = { ...answer, signed: signedText(answer) };

let checker: Barretenberg;
beforeAll(async () => {
  checker = await startChecker(1);
}, MINUTE);
afterAll(() => checker.destroy());

/** Bytes as the numbers of 32 bytes that they are made of. */
const numbers = (bytes: Uint8Array) =>
  Array.from({ length: bytes.length / 32 }, (_, i) => bytes.subarray(32 * i, 32 * i + 32));

/** Whether the key accepts the proof for these public values. */
async function accepts(proof: Uint8Array, about: CircuitInputs): Promise<boolean> {
  const { verified } = await checker.circuitVerify({
    verificationKey: key,
    publicInputs: numbers(publicValues(about)),
    proof: numbers(proof),
    settings: KIND,
  });
  return verified;
}

describe("the key in the contract", () => {
  it("is the one that this package knows", () => {
    expect(sha256(key).toString("hex")).toBe(CIRCUIT_KEY_SHA256);
  });

  it("is the one that the prover gets with its circuit", () => {
    expect(Buffer.from(proversKey).equals(key)).toBe(true);
  });
});

describe("a proof", () => {
  let first: Uint8Array;

  it(
    "that Node makes is accepted for what it is about, and for nothing else",
    async () => {
      first = await proveInNode(request);
      expect(first).toHaveLength(PROOF_BYTES);
      expect(await accepts(first, inputs)).toBe(true);

      const elses = halves(identifierOf(SOMEBODY_ELSES, answer));
      expect(await accepts(first, { ...inputs, identifier: elses })).toBe(false);
      expect(await accepts(first, { ...inputs, tie: halves(sha256("another")) })).toBe(false);
      expect(await accepts(first, { ...inputs, app: "1" })).toBe(false);
      const damaged = Uint8Array.from(first);
      damaged[9_000]! ^= 1;
      expect(await accepts(damaged, inputs)).toBe(false);
    },
    MINUTE,
  );

  it(
    "that the browser's program makes of the longest answer is accepted, and is new each time",
    async () => {
      const longest = inputsFor(answerOfLength(TEXT));
      const { witness } = await new Noir(circuit).execute(longest);
      const points = { g1: file("bn254_g1.dat"), g2: file("bn254_g2.dat") };
      const prover = await startBarretenberg(gunzipSync(file("barretenberg.wasm.gz")), points);
      const solved = gunzipSync(witness);
      const second = proofIn(prover.prove(bytecode, solved, proversKey), longest);
      expect(second).toHaveLength(PROOF_BYTES);
      expect(await accepts(second, longest)).toBe(true);
      expect(await accepts(second, inputs)).toBe(false);
      // Chance hides what is proved. Without it, two proofs of one answer would be the same.
      const third = proofIn(prover.prove(bytecode, solved, proversKey), longest);
      expect(await accepts(third, longest)).toBe(true);
      expect(Buffer.from(third).equals(second)).toBe(false);
    },
    2 * MINUTE,
  );
});
