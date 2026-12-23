/**
 * Makes proofs beside the page, so that the page can be used meanwhile. `browser.ts` starts it
 * and talks to it: it is given the circuit's inputs and answers with the proof or with an error.
 *
 * It needs `'wasm-unsafe-eval'` and `connect-src 'self'` of a content security policy, and no
 * shared memory. Nothing in here is logged or stored.
 */
import initSolver from "@noir-lang/acvm_js";
import solverUrl from "@noir-lang/acvm_js/web/acvm_js_bg.wasm?url";
import { Noir, type CompiledCircuit } from "@noir-lang/noir_js";
import initReader from "@noir-lang/noirc_abi";
import readerUrl from "@noir-lang/noirc_abi/web/noirc_abi_wasm_bg.wasm?url";
import circuitUrl from "../circuit/telegram-number.json?url";
import programUrl from "../files/barretenberg.wasm.gz?url";
import g1Url from "../files/bn254_g1.dat?url";
// Never inside the script: the policy does not allow a `data:` address.
import g2Url from "../files/bn254_g2.dat?url&no-inline";
import { startBarretenberg } from "./barretenberg.ts";
import type { Answered, Asked } from "./messages.ts";

declare const self: DedicatedWorkerGlobalScope;

async function get(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`A file of the prover did not arrive (${response.status})`);
  return response;
}

const bytesOf = async (response: Response) => new Uint8Array(await response.arrayBuffer());

/** Some servers unpack a file on the way, because its name ends in ".gz". */
async function unpack(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (data[0] !== 0x1f || data[1] !== 0x8b) return data;
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
  return bytesOf(new Response(stream));
}

async function load() {
  const [circuit, program, g1, g2] = await Promise.all([
    get(circuitUrl).then((response) => response.json() as Promise<CompiledCircuit>),
    get(programUrl).then(bytesOf).then(unpack),
    get(g1Url).then(bytesOf),
    get(g2Url).then(bytesOf),
    initSolver({ module_or_path: get(solverUrl) }),
    initReader({ module_or_path: get(readerUrl) }),
  ]);
  const packed = Uint8Array.from(atob(circuit.bytecode), (letter) => letter.charCodeAt(0));
  return {
    noir: new Noir(circuit),
    bytecode: await unpack(packed),
    prover: await startBarretenberg(program, { g1, g2 }),
  };
}

const loaded = load();
// Whoever asks for a proof hears about it.
loaded.catch(() => {});

self.onmessage = async ({ data }: MessageEvent<Asked>) => {
  let answer: Answered;
  try {
    const { noir, bytecode, prover } = await loaded;
    const { witness } = await noir.execute(data);
    answer = { proof: prover.prove(bytecode, await unpack(Uint8Array.from(witness))) };
  } catch (error) {
    answer = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(answer);
};
