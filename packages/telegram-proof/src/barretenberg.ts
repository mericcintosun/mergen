/**
 * Runs the program that makes the proofs in a browser: Barretenberg, by Aztec, in its form for
 * one thread. It is the program inside `@aztec-foundation/bb.js`, which Node uses through that
 * package (barretenberg-node.ts).
 *
 * The browser build of that package is left out. It holds two copies of the program as text
 * (5.4 MB each) and fetches one from a `data:` address, which a content security policy that
 * lets a page fetch from itself only does not allow. It starts workers of its own, and left
 * to itself it takes its points from Aztec's servers and keeps them in the browser's storage.
 * The program itself wants six things from outside and takes every request as one message
 * (msgpack.ts), and those are here.
 */
import { read, write, type Value } from "./msgpack.ts";

/** What is called in the program. Every argument is a place in its memory. */
type Program = {
  _initialize(): void;
  bbmalloc(length: number): number;
  bbfree(place: number): void;
  /** One request. At `answer` it leaves where its answer is, and behind that how long it is. */
  bbapi(request: number, length: number, answer: number, answerLength: number): void;
};

/** One of the points in `bn254_g1.dat`. */
const POINT_BYTES = 64;
/** Memory in pages of 64 KiB: it begins with 2.5 MB and grows as far as a program can reach. */
const [FIRST_PAGES, MOST_PAGES] = [40, 65_536];
/** `crypto.getRandomValues` gives no more at once. */
const RANDOM_BYTES = 65_536;

/**
 * The kind of proof that the contract checks: UltraHonk with Keccak, and hiding what is proved
 * (zero knowledge). bb.js calls it the target "evm", and node.ts asks for the same.
 */
const KIND = {
  ipa_accumulation: false,
  oracle_hash_type: "keccak",
  disable_zk: false,
  optimized_solidity_verifier: false,
};

export type Barretenberg = {
  /**
   * The public values and the proof behind them. It takes the circuit's bytecode and the
   * witness that solves it, both unpacked, and the circuit's key. With the key the program
   * does not have to work it out again, and it checks its own proof against it before it
   * answers.
   */
  prove(bytecode: Uint8Array, witness: Uint8Array, key: Uint8Array): Uint8Array<ArrayBuffer>;
};

/** Starts the program and gives it its points. It is of no use any more after an error. */
export async function startBarretenberg(
  code: BufferSource,
  points: { g1: Uint8Array; g2: Uint8Array },
): Promise<Barretenberg> {
  const memory = new WebAssembly.Memory({ initial: FIRST_PAGES, maximum: MOST_PAGES });
  // Asked for anew every time: when the memory grows, what was there before is gone.
  const bytes = () => new Uint8Array(memory.buffer);
  const view = () => new DataView(memory.buffer);

  const { instance } = await WebAssembly.instantiate(code, {
    env: {
      memory,
      // Neither is written down or passed on: what the program says could tell what is
      // being proved.
      logstr() {},
      throw_or_abort_impl() {
        throw new Error("The prover has given up.");
      },
    },
    wasi_snapshot_preview1: {
      // These hide what the proof is about, so they have to be good ones.
      random_get(place: number, length: number) {
        const random = new Uint8Array(length);
        for (let i = 0; i < length; i += RANDOM_BYTES) {
          crypto.getRandomValues(random.subarray(i, i + RANDOM_BYTES));
        }
        bytes().set(random, place >>> 0);
        return 0;
      },
      clock_time_get(_clock: number, _precision: bigint, place: number) {
        view().setBigUint64(place >>> 0, BigInt(Date.now()) * 1_000_000n, true);
        return 0;
      },
      proc_exit() {
        throw new Error("The prover has given up.");
      },
    },
  });
  const program = instance.exports as unknown as Program;
  program._initialize();

  /**
   * Asks the program for one thing and gives back what it answers. A request is a list of
   * one: the name of what is asked for, and what goes with it.
   */
  function ask(name: string, request: Value, answerName: string): Record<string, Value> {
    const message = write([[name, request]]);
    const place = program.bbmalloc(message.length) >>> 0;
    bytes().set(message, place);
    // Two numbers of four bytes: where the answer is, and how long. Zeros going in mean
    // that we have no room of our own for it, so the program makes some.
    const answer = program.bbmalloc(8) >>> 0;
    bytes().fill(0, answer, answer + 8);
    program.bbapi(place, message.length, answer, answer + 4);
    const [from, length] = [view().getUint32(answer, true), view().getUint32(answer + 4, true)];
    const answered = read(bytes().subarray(from, from + length));
    for (const used of [place, answer, from]) program.bbfree(used);

    // The program's own words for what went wrong stay here, as its log does.
    if (!Array.isArray(answered) || answered[0] !== answerName) {
      throw new Error("The prover has given up.");
    }
    return answered[1] as Record<string, Value>;
  }

  ask(
    "SrsInitSrs",
    { points_buf: points.g1, num_points: points.g1.length / POINT_BYTES, g2_point: points.g2 },
    "SrsInitSrsResponse",
  );

  return {
    prove(bytecode, witness, key) {
      const circuit = { name: "telegram_number", bytecode, verification_key: key };
      const { public_inputs, proof } = ask(
        "CircuitProve",
        { circuit, witness, settings: KIND },
        "CircuitProveResponse",
      ) as { public_inputs: Uint8Array[]; proof: Uint8Array[] };
      const parts = [...public_inputs, ...proof];
      const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
      let next = 0;
      for (const part of parts) {
        output.set(part, next);
        next += part.length;
      }
      return output;
    },
  };
}
