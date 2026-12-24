/**
 * Makes proofs beside the page, so that the page can be used meanwhile (see browser.ts).
 *
 * It fetches what it needs as soon as it is started, from the site itself. A content security
 * policy has to allow `'wasm-unsafe-eval'` for scripts, and nothing more than `'self'` for the
 * rest. Nothing in here is logged or stored.
 */
import initSolver from "@noir-lang/acvm_js";
import { Noir, type CompiledCircuit } from "@noir-lang/noir_js";
import initReader from "@noir-lang/noirc_abi";
import circuitUrl from "../circuit/telegram-number.json?url";
import solverUrl from "../files/acvm_js_bg.wasm.gz?url";
import barretenbergUrl from "../files/barretenberg.wasm.gz?url";
import g1Url from "../files/bn254_g1.dat?url";
// Inside the script it would be a `data:` address, which the policy does not allow.
import g2Url from "../files/bn254_g2.dat?url&no-inline";
import readerUrl from "../files/noirc_abi_wasm_bg.wasm.gz?url";
import { startBarretenberg } from "./barretenberg.ts";
import { NotArrived, fetched } from "./fetched.ts";
import type { Answered, Asked } from "./messages.ts";

declare const self: DedicatedWorkerGlobalScope;

/** circuit/telegram-number.json: its bytecode is packed, and both are written in base64. */
type Circuit = CompiledCircuit & { key: string };

const bytesOf = async (response: Response) => new Uint8Array(await response.arrayBuffer());
const bytesIn = (base64: string) => Uint8Array.from(atob(base64), (l) => l.charCodeAt(0));

/** Unpacks what is packed. Some servers have done it already when a file ends in ".gz". */
function unpack(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const isPacked = data[0] === 0x1f && data[1] === 0x8b;
  if (!isPacked) return Promise.resolve(data);
  const unpacked = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
  return bytesOf(new Response(unpacked));
}

const say = (answer: Answered) => self.postMessage(answer);
const sayError = (error: unknown) =>
  say({
    error: error instanceof Error ? error.message : String(error),
    missing: error instanceof NotArrived,
  });

/** Tells the page that files still arrive, once a second at most. */
let told = 0;
function arriving(): void {
  const now = Date.now();
  if (now - told < 1_000) return;
  told = now;
  say({ arriving: true });
}

const get = async (url: string) => unpack(await fetched(url, arriving));

async function getReady() {
  const [circuitText, barretenberg, g1, g2] = await Promise.all([
    get(circuitUrl),
    get(barretenbergUrl),
    get(g1Url),
    get(g2Url),
    // Noir would look for these two by itself, under names that the finished site does not have.
    get(solverUrl).then((module_or_path) => initSolver({ module_or_path })),
    get(readerUrl).then((module_or_path) => initReader({ module_or_path })),
  ]);
  // The circuit comes with its key, so that the prover does not work it out for every proof.
  const circuit = JSON.parse(new TextDecoder().decode(circuitText)) as Circuit;
  return {
    noir: new Noir(circuit),
    bytecode: await unpack(bytesIn(circuit.bytecode)),
    key: bytesIn(circuit.key),
    prover: await startBarretenberg(barretenberg, { g1, g2 }),
  };
}

const ready = getReady();
// The page gives the proof its time from here on, and not from when it was asked for.
ready.then(() => say({ ready: true }), sayError);

self.onmessage = async ({ data: inputs }: MessageEvent<Asked>) => {
  const tools = await ready.catch(() => null);
  if (!tools) return; // it has been said
  try {
    const { witness } = await tools.noir.execute(inputs);
    const solved = await unpack(Uint8Array.from(witness));
    say({ output: tools.prover.prove(tools.bytecode, solved, tools.key) });
  } catch (error) {
    sayError(error);
  }
};
