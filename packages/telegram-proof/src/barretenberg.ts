/**
 * Runs the program that makes the proofs: Barretenberg, by Aztec, in its one-thread form.
 *
 * `@aztec/bb.js` has classes for this, and Node uses them. Their browser build is not used,
 * because it holds two copies of the program as text (3.4 MB each), tries out `new Function`,
 * which a strict content security policy forbids, and wants another program on a page with
 * shared memory. The program itself asks for six things and gets two calls, which are here.
 */

type Exports = {
  _initialize(): void;
  bbmalloc(length: number): number;
  bbfree(place: number): void;
  srs_init_srs(points: number, count: number, g2: number): void;
  acir_prove_ultra_keccak_zk_honk(circuit: number, witness: number, out: number): void;
};

/** One point of the curve, as the points file has it. */
const POINT_BYTES = 64;
/** Pages of 64 KiB. The program begins with 2 MB and takes more when it needs more. */
const [FIRST_PAGES, MOST_PAGES] = [32, 65_536];
/** The most that `crypto.getRandomValues` fills at once. */
const RANDOM_BYTES = 65_536;

export type Points = { g1: Uint8Array; g2: Uint8Array };

export type Barretenberg = {
  /**
   * The public values and the proof behind them (`keccakZK` in bb.js). Both arguments are
   * unpacked: the circuit's bytecode, and the witness that solves it.
   */
  prove(circuit: Uint8Array, witness: Uint8Array): Uint8Array<ArrayBuffer>;
};

export async function startBarretenberg(
  program: BufferSource,
  points: Points,
): Promise<Barretenberg> {
  const memory = new WebAssembly.Memory({ initial: FIRST_PAGES, maximum: MOST_PAGES });
  // Made anew every time: the buffer is another one after the memory has grown.
  const bytes = () => new Uint8Array(memory.buffer);
  const view = () => new DataView(memory.buffer);

  const { instance } = await WebAssembly.instantiate(program, {
    env: {
      memory,
      // What it has to say goes nowhere: a log could hold what is being proved.
      logstr: () => {},
      env_hardware_concurrency: () => 1,
    },
    wasi_snapshot_preview1: {
      // The proof hides what it is about only because of these. They have to be real ones.
      random_get(place: number, length: number) {
        const target = new Uint8Array(length);
        for (let i = 0; i < length; i += RANDOM_BYTES) {
          crypto.getRandomValues(target.subarray(i, i + RANDOM_BYTES));
        }
        bytes().set(target, place >>> 0);
        return 0;
      },
      clock_time_get(_clock: number, _precision: bigint, place: number) {
        view().setBigUint64(place >>> 0, BigInt(Date.now()) * 1_000_000n, true);
        return 0;
      },
      proc_exit() {
        throw new Error("The prover has stopped");
      },
    },
  });
  const run = instance.exports as unknown as Exports;
  run._initialize();

  const given: number[] = [];
  const give = (...parts: Uint8Array[]): number => {
    const place = run.bbmalloc(parts.reduce((sum, part) => sum + part.length, 0)) >>> 0;
    given.push(place);
    let next = place;
    for (const part of parts) {
      bytes().set(part, next);
      next += part.length;
    }
    return place;
  };
  const takeBack = () => {
    for (const place of given.splice(0)) run.bbfree(place);
  };
  const number = (value: number) => {
    const out = new Uint8Array(4);
    new DataView(out.buffer).setUint32(0, value);
    return out;
  };
  /** Bytes with their length before them. */
  const list = (value: Uint8Array) => give(number(value.length), value);

  run.srs_init_srs(give(points.g1), give(number(points.g1.length / POINT_BYTES)), give(points.g2));
  takeBack();

  return {
    prove(circuit, witness) {
      const out = give(new Uint8Array(4));
      run.acir_prove_ultra_keccak_zk_honk(list(circuit), list(witness), out);
      const place = view().getUint32(out, true);
      given.push(place);
      // The length of what follows, twice: it is a list that is handed over as a list.
      const proof = bytes().slice(place + 8, place + 4 + view().getUint32(place));
      takeBack();
      return proof;
    },
  };
}
