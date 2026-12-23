/**
 * Runs the program that makes the proofs in a browser: Barretenberg, by Aztec, in its form for
 * one thread. It is the program inside `@aztec/bb.js`, which Node uses as it is (node.ts).
 *
 * The browser build of that package is left out. It holds two copies of the program as text
 * (3.4 MB each), tries out `new Function`, which a strict content security policy forbids and
 * reports, and asks for another program where the page has shared memory. The program itself
 * wants six things from outside and gets two calls, and those are here.
 */

/** What is called in the program. Every argument is a place in its memory. */
type Program = {
  _initialize(): void;
  bbmalloc(length: number): number;
  bbfree(place: number): void;
  srs_init_srs(points: number, count: number, g2: number): void;
  acir_prove_ultra_keccak_zk_honk(circuit: number, witness: number, output: number): void;
};

/** One of the points in `bn254_g1.dat`. */
const POINT_BYTES = 64;
/** Memory in pages of 64 KiB: it begins with 2 MB and grows as far as a program can reach. */
const [FIRST_PAGES, MOST_PAGES] = [32, 65_536];
/** `crypto.getRandomValues` gives no more at once. */
const RANDOM_BYTES = 65_536;

export type Barretenberg = {
  /**
   * The public values and the proof behind them, as `keccakZK` in bb.js makes it. It takes the
   * circuit's bytecode and the witness that solves it, both unpacked.
   */
  prove(bytecode: Uint8Array, witness: Uint8Array): Uint8Array<ArrayBuffer>;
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
      env_hardware_concurrency: () => 1,
      // It is not written down: a log could tell what is being proved.
      logstr() {},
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

  /** Puts something into the memory for one call, and tells where. */
  const put = (...parts: Uint8Array[]): number => {
    const place = program.bbmalloc(parts.reduce((sum, part) => sum + part.length, 0)) >>> 0;
    let next = place;
    for (const part of parts) {
      bytes().set(part, next);
      next += part.length;
    }
    return place;
  };
  const uint32 = (value: number) => {
    const out = new Uint8Array(4);
    new DataView(out.buffer).setUint32(0, value);
    return out;
  };
  const free = (...places: number[]) => places.forEach((place) => program.bbfree(place));

  const g1 = put(points.g1);
  const count = put(uint32(points.g1.length / POINT_BYTES));
  const g2 = put(points.g2);
  program.srs_init_srs(g1, count, g2);
  free(g1, count, g2);

  return {
    prove(bytecode, witness) {
      const circuit = put(uint32(bytecode.length), bytecode);
      const solution = put(uint32(witness.length), witness);
      const answer = put(uint32(0));
      program.acir_prove_ultra_keccak_zk_honk(circuit, solution, answer);
      // At `answer` stands where the output is. Its length stands before it, and once more
      // before that, with the four bytes of the first one counted in.
      const place = view().getUint32(answer, true);
      const length = view().getUint32(place + 4);
      const output = bytes().slice(place + 8, place + 8 + length);
      free(circuit, solution, answer, place);
      return output;
    },
  };
}
