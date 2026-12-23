/**
 * Real proofs, checked by `@aztec/bb.js` with the key that the contract has built in. The
 * contract's own check of them is in contracts/telegram-attester.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Barretenberg, RawBuffer } from "@aztec/bb.js";
import { Noir } from "@noir-lang/noir_js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBarretenberg } from "./barretenberg.ts";
import { CIRCUIT_KEY_SHA256, PROOF_BYTES } from "./circuit.ts";
import {
  SOMEBODY_ELSES,
  answerFor,
  halves,
  identifierOf,
  inputsFor,
  sha256,
  signedText,
} from "./fake-answers.ts";
import { FILES_FOLDER, makeFiles } from "./files.ts";
import { proofIn, publicValues, type CircuitInputs } from "./inputs.ts";
import { bytecode, circuit, proveInNode } from "./node.ts";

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
  await makeFiles();
  checker = await Barretenberg.new({ threads: 1, crsPath: FILES_FOLDER });
  await checker.initSRSForCircuitSize(0);
}, MINUTE);
afterAll(() => checker.destroy());

/** Whether the key accepts the proof for these public values. */
const accepts = (proof: Uint8Array, about: CircuitInputs) =>
  checker.acirVerifyUltraKeccakZKHonk(
    Buffer.concat([publicValues(about), proof]),
    new RawBuffer(key),
  );

describe("the key in the contract", () => {
  it("is the one that this package knows", () => {
    expect(sha256(key).toString("hex")).toBe(CIRCUIT_KEY_SHA256);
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
    "that the browser's program makes is accepted, and is another one each time",
    async () => {
      const { witness } = await new Noir(circuit).execute(inputs);
      const points = { g1: file("bn254_g1.dat"), g2: file("bn254_g2.dat") };
      const prover = await startBarretenberg(gunzipSync(file("barretenberg.wasm.gz")), points);
      const second = proofIn(prover.prove(bytecode, gunzipSync(witness)), inputs);
      expect(await accepts(second, inputs)).toBe(true);
      // Chance hides what is proved. Without it, two proofs of one answer would be the same.
      expect(Buffer.from(second).equals(first)).toBe(false);
    },
    MINUTE,
  );
});
