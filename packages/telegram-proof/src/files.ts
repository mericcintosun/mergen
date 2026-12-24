/**
 * Makes `files/`: what the prover needs besides the circuit, and what is too large for git.
 *
 *   barretenberg.wasm.gz       makes the proof: the one-thread program inside
 *                              @aztec-foundation/bb.js
 *   acvm_js_bg.wasm.gz         solves the circuit for one answer of Telegram's (@noir-lang)
 *   noirc_abi_wasm_bg.wasm.gz  reads and writes the circuit's inputs (@noir-lang)
 *   bn254_g1.dat               262,144 points that proofs are made with: one for each step that
 *                              fits into the circuit
 *   bn254_g2.dat               the one point that belongs to them
 *
 * The points come from Ignition, the public ceremony that Aztec held in 2019. Proofs are sound
 * as long as one of the many people who took part threw their secret away. Everybody who uses
 * this prover has the same points. Barretenberg takes them in whole pieces of 131,072 and
 * checks every piece against a hash that it has built in, so there are two pieces, no point
 * more.
 *
 * Everything is checked against the SHA-256 below, also when it is there already, and a wrong
 * file stops the build. The programs are packed here, because not every host packs what it
 * sends. What is checked is the program inside: packing it can differ between two computers.
 *
 * `pnpm --filter @mergenpay/telegram-proof build` does this. So do the Vite plugin (`./vite`)
 * and the prover for Node, whenever something is missing.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

const here = path.dirname(fileURLToPath(import.meta.url));

/** The prover for Node reads its points here too (barretenberg-node.ts). */
export const FILES_FOLDER = path.join(here, "../files");

const G1 = "bn254_g1.dat";
const G1_URL = "https://crs.aztec.network/g1.dat";
const G1_BYTES = 2 ** 18 * 64;
const ATTEMPTS = 4;

/** Stays when `files/` goes, and hosts keep this folder from one build to the next. */
const KEPT = path.join(here, "../../../node_modules/.cache/mergen-telegram-proof", G1);
/** Barretenberg's own tools keep their points here, for everybody on this computer. */
const KEPT_BY_BBJS = path.join(homedir(), ".bb-crs", G1);

const G2 =
  "0118c4d5b837bcc2bc89b5b398b5974e9f5944073b32078b7e231fec938883b0" +
  "260e01b251f6f1c7e7ff4e580791dee8ea51d87a358e038b4efe30fac09383c1" +
  "22febda3c0c0632a56475b4214e5615e11e6dd3f96e6cea2854a87d4dacc5e55" +
  "04fc6369f7110fe3d25156c1bb9a72859cf2a04641f99ba4ee413c80da6a5fe4";

type File = {
  name: string;
  /** Of what is inside, for the packed ones. */
  sha256: string;
  make: (file: File) => Promise<Uint8Array>;
};

const FILES: File[] = [
  {
    name: "barretenberg.wasm.gz",
    sha256: "090da11a9c2e8116216df5b8aa288afc885eb89d31cc2d0eff8f14c81a1449fb",
    make: barretenberg,
  },
  {
    name: "acvm_js_bg.wasm.gz",
    sha256: "df1ba6ef0ff22330b5c9e1da37f9bc2cf64874f69f57393692a4ab0459f2b7fc",
    make: () => packed("@noir-lang/acvm_js/web/acvm_js_bg.wasm"),
  },
  {
    name: "noirc_abi_wasm_bg.wasm.gz",
    sha256: "b009714ced0d348d5acecf0674801aae53938c6db4065c26a04d4bbf4ed489fe",
    make: () => packed("@noir-lang/noirc_abi/web/noirc_abi_wasm_bg.wasm"),
  },
  {
    name: G1,
    sha256: "75dd9d569337dc90417c5f50460bc7ac285e72139d49a1d8a3af929ec96943f0",
    make: points,
  },
  {
    name: "bn254_g2.dat",
    sha256: "01797bfc4de5a96f0e516a9ea4537d18786dc30cb991aca4274c95822b69c32f",
    make: async () => Buffer.from(G2, "hex"),
  },
];

/** Where an installed package has a file. */
const installed = (name: string) => fileURLToPath(import.meta.resolve(name));

/** Inside bb.js, from the file that Node gets when it asks for the package. */
const ONE_THREAD_PROGRAM = "../browser/barretenberg_wasm/fetch_code/browser/barretenberg.js";

/** The browser build of bb.js holds its program as text, packed already. */
async function barretenberg(): Promise<Uint8Array> {
  const folder = path.dirname(installed("@aztec-foundation/bb.js"));
  const script = await readFile(path.join(folder, ONE_THREAD_PROGRAM), "utf8");
  const found = /"data:application\/gzip;base64,([A-Za-z0-9+/=]+)"/.exec(script);
  if (!found?.[1]) throw new Error("This bb.js holds its program in another way.");
  return Buffer.from(found[1], "base64");
}

const packed = async (name: string) => gzipSync(await readFile(installed(name)), { level: 9 });

async function points(file: File): Promise<Uint8Array> {
  for (const place of [KEPT, KEPT_BY_BBJS]) {
    const data = (await read(place))?.subarray(0, G1_BYTES);
    if (data && isRight(file, data)) return data;
  }
  console.log("Fetching the points that proofs are made with (17 MB, once on this computer)…");
  for (let attempt = 1; ; attempt++) {
    try {
      const data = await download();
      if (!isRight(file, data)) throw new Error("they are not the expected ones");
      await write(KEPT, data);
      return data;
    } catch (cause) {
      if (attempt === ATTEMPTS) {
        const why = `The prover's points could not be fetched from ${G1_URL}`;
        throw new Error(`${why}: ${(cause as Error).message}.`, { cause });
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 2_000));
    }
  }
}

async function download(): Promise<Uint8Array> {
  const response = await fetch(G1_URL, {
    headers: { Range: `bytes=0-${G1_BYTES - 1}` },
    signal: AbortSignal.timeout(120_000),
  });
  // Any other answer could be the whole file, which has gigabytes.
  if (response.status !== 206) {
    await response.body?.cancel();
    throw new Error(`it answered ${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

function isRight({ name, sha256 }: File, data: Uint8Array): boolean {
  try {
    const inside = name.endsWith(".gz") ? gunzipSync(data) : data;
    return createHash("sha256").update(inside).digest("hex") === sha256;
  } catch {
    return false; // cut short: it cannot be unpacked
  }
}

const read = (place: string) => readFile(place).catch(() => null);

/** In one step, so that nobody who runs at the same time reads half a file. */
async function write(place: string, data: Uint8Array): Promise<void> {
  await mkdir(path.dirname(place), { recursive: true });
  const draft = `${place}.${randomUUID()}`;
  await writeFile(draft, data);
  await rename(draft, place);
}

/** Makes what is missing in `files/`. Throws when something is not what it should be. */
export async function makeFiles(): Promise<void> {
  await Promise.all(
    FILES.map(async (file) => {
      const place = path.join(FILES_FOLDER, file.name);
      const there = await read(place);
      if (there && isRight(file, there)) return;
      const made = await file.make(file);
      if (!isRight(file, made)) {
        throw new Error(`${file.name} is not the file it should be. See packages/telegram-proof.`);
      }
      await write(place, made);
    }),
  );
}
