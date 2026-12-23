/**
 * The prover for Node gives up on an answer that cannot be proved before it starts anything:
 * neither the program that solves the circuit nor the one that makes the proof. Both are only
 * pretended here, so this file makes no proof (prove.test.ts does).
 */
import { beforeEach, expect, it, vi } from "vitest";
import { PROOF_BYTES } from "./circuit.ts";
import { TEXT, answerFor, answerOfLength, signedText, type Answer } from "./fake-answers.ts";
import { publicValues, type CircuitInputs } from "./inputs.ts";
import { proveInNode } from "./node.ts";

const tools = vi.hoisted(() => ({ solve: vi.fn(), prove: vi.fn(), end: vi.fn() }));
vi.mock("@noir-lang/noir_js", () => ({
  Noir: class {
    execute = tools.solve;
  },
}));
vi.mock("./barretenberg-node.ts", () => ({
  KIND: {},
  startBarretenberg: () => Promise.resolve({ circuitProve: tools.prove, destroy: tools.end }),
}));

/** An empty packed file, which stands for the solved circuit. */
const SOLVED = Uint8Array.from(Buffer.from("H4sIAAAAAAAAAwMAAAAAAAAAAAA=", "base64"));

const requestFor = (answer: Answer) => ({ ...answer, signed: signedText(answer) });

beforeEach(() => {
  vi.clearAllMocks();
  tools.solve.mockResolvedValue({ witness: SOLVED });
  tools.prove.mockImplementation(() => {
    const [inputs] = tools.solve.mock.lastCall as [CircuitInputs];
    return { publicInputs: [publicValues(inputs)], proof: [new Uint8Array(PROOF_BYTES)] };
  });
});

it.each([
  ["an answer as Telegram writes it", () => answerFor()],
  ["the longest answer that fits", () => answerOfLength(TEXT)],
])("solves and proves %s, and ends the prover", async (_name, answer) => {
  await expect(proveInNode(requestFor(answer()))).resolves.toHaveLength(PROOF_BYTES);
  expect(tools.solve).toHaveBeenCalledTimes(1);
  expect(tools.prove).toHaveBeenCalledTimes(1);
  expect(tools.end).toHaveBeenCalledTimes(1);
});

it("tries nothing for an answer that is one letter too long", async () => {
  await expect(proveInNode(requestFor(answerOfLength(TEXT + 1)))).rejects.toThrow(
    "Telegram's answer is too long: 1793 letters, and 1792 fit.",
  );
  expect(tools.solve).not.toHaveBeenCalled();
  expect(tools.prove).not.toHaveBeenCalled();
});
