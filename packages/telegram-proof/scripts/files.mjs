/**
 * Makes `files/`: what the prover needs besides the circuit, and what is too large for git.
 *
 *   barretenberg.wasm.gz  the program that makes the proofs, out of the installed @aztec/bb.js
 *   bn254_g1.dat          131,073 points that proofs are made with, one for each step and one more
 *   bn254_g2.dat          the one point that belongs to them
 *
 * The points come from the ceremony that Aztec held in 2019 (176 people took part, and it is
 * enough that one of them was honest). Everybody who makes or checks such proofs has the same.
 *
 * Every file is checked against the SHA-256 below, also when it is there already, and a wrong
 * one stops the build. Run it with `node scripts/files.mjs`, or call `makeFiles()`.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const FOLDER = path.join(here, "../files");
/** Kept when `files/` goes, and by hosts that keep node_modules/.cache between two builds. */
const CACHE = path.join(here, "../../../node_modules/.cache/mergen-telegram-proof");

const POINTS_URL = "https://crs.aztec.network/g1.dat";
const POINTS_BYTES = 131_073 * 64;
const ATTEMPTS = 4;

const G2 =
  "0118c4d5b837bcc2bc89b5b398b5974e9f5944073b32078b7e231fec938883b0" +
  "260e01b251f6f1c7e7ff4e580791dee8ea51d87a358e038b4efe30fac09383c1" +
  "22febda3c0c0632a56475b4214e5615e11e6dd3f96e6cea2854a87d4dacc5e55" +
  "04fc6369f7110fe3d25156c1bb9a72859cf2a04641f99ba4ee413c80da6a5fe4";

/** The browser build of bb.js holds the program as a `data:` address in a script. */
async function program() {
  const entry = fileURLToPath(import.meta.resolve("@aztec/bb.js"));
  const script = await readFile(path.join(entry, "../../browser/barretenberg.js"), "utf8");
  const found = /"data:application\/gzip;base64,([A-Za-z0-9+/=]+)"/.exec(script);
  if (!found?.[1]) throw new Error("@aztec/bb.js holds its program in another way than 0.87.0");
  return Buffer.from(found[1], "base64");
}

async function download() {
  const response = await fetch(POINTS_URL, {
    headers: { Range: `bytes=0-${POINTS_BYTES - 1}` },
    signal: AbortSignal.timeout(120_000),
  });
  // 200 would be the whole file, which has 6 GB.
  if (response.status !== 206) throw new Error(`${POINTS_URL} answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/** @param {string} sha256 */
async function points(sha256) {
  // bb.js keeps the same points in the home folder of everybody who has used it.
  for (const file of [
    path.join(CACHE, "bn254_g1.dat"),
    path.join(homedir(), ".bb-crs/bn254_g1.dat"),
  ]) {
    const kept = (await read(file))?.subarray(0, POINTS_BYTES);
    if (kept && hashOf(kept) === sha256) return kept;
  }
  for (let attempt = 1; ; attempt++) {
    try {
      const data = await download();
      await write(path.join(CACHE, "bn254_g1.dat"), data);
      return data;
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 2_000));
    }
  }
}

/** @type {{ name: string, sha256: string, make: (sha256: string) => Promise<Buffer> | Buffer }[]} */
const FILES = [
  {
    name: "barretenberg.wasm.gz",
    sha256: "d0d35b72f3c8f678cf107773d7695df76e9548e89e49ebb49bf42d0132c83cff",
    make: program,
  },
  {
    name: "bn254_g1.dat",
    sha256: "e97e6b2621d3ce99ec3c15e6362b7aaef6bd550b83e241a905a259380ec186a9",
    make: points,
  },
  {
    name: "bn254_g2.dat",
    sha256: "01797bfc4de5a96f0e516a9ea4537d18786dc30cb991aca4274c95822b69c32f",
    make: () => Buffer.from(G2, "hex"),
  },
];

/** @param {Uint8Array} data */
const hashOf = (data) => createHash("sha256").update(data).digest("hex");

/** @param {string} file */
const read = (file) => readFile(file).catch(() => null);

/**
 * In one step, so that a program that runs at the same time never reads half a file.
 * @param {string} file @param {Uint8Array} data
 */
async function write(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  const draft = `${file}.${randomUUID()}`;
  await writeFile(draft, data);
  await rename(draft, file);
}

/** Makes what is missing. Throws when a file is not the one it should be. */
export async function makeFiles() {
  await Promise.all(
    FILES.map(async ({ name, sha256, make }) => {
      const file = path.join(FOLDER, name);
      const there = await read(file);
      if (there && hashOf(there) === sha256) return;
      const data = await make(sha256);
      if (hashOf(data) !== sha256) throw new Error(`${name} is not the file it should be`);
      await write(file, data);
    }),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await makeFiles();
