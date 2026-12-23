/**
 * Barretenberg in Node, for tests and scripts: the program inside `@aztec-foundation/bb.js`,
 * through that package. A browser runs the same program without the package (barretenberg.ts).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { BackendType, Barretenberg } from "@aztec-foundation/bb.js";
import { FILES_FOLDER, makeFiles } from "./files.ts";

/**
 * The kind of proof that the contract checks: UltraHonk with Keccak, and hiding what is proved
 * (zero knowledge). bb.js has the name "evm" for it (`verifierTarget`), which stands for these
 * four settings. barretenberg.ts asks for the same.
 */
export const KIND = {
  ipaAccumulation: false,
  oracleHashType: "keccak",
  disableZk: false,
  optimizedSolidityVerifier: false,
};

/** One of the points in `bn254_g1.dat`. */
const POINT_BYTES = 64;

/**
 * Starts the program and gives it the points in `files/`. `destroy()` ends it.
 *
 * It is asked for as WebAssembly, and without points. Left to itself, bb.js would rather start
 * the `bb` program for this computer that comes inside it, and would fetch points from Aztec:
 * then Node would not prove with what the browser proves with.
 */
export async function startBarretenberg(threads: number): Promise<Barretenberg> {
  await makeFiles();
  const file = (name: string) => readFile(path.join(FILES_FOLDER, name));
  const [g1, g2] = await Promise.all([file("bn254_g1.dat"), file("bn254_g2.dat")]);
  const program = await Barretenberg.new({ backend: BackendType.Wasm, threads, skipSrsInit: true });
  try {
    await program.srsInitSrs({ pointsBuf: g1, numPoints: g1.length / POINT_BYTES, g2Point: g2 });
  } catch (error) {
    await program.destroy();
    throw error;
  }
  return program;
}
