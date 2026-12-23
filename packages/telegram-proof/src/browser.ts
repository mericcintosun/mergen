/**
 * Makes the proof on the person's own device, in a browser. It takes 5 to 15 seconds, one
 * thread and about 375 MB of memory, in a worker beside the page (worker.ts).
 *
 * The site needs the Vite plugin in `./vite`, which makes the large files.
 */
import type { MakeProof } from "@mergenpay/sdk";
import { proofIn, proofInputs, type CircuitInputs } from "./inputs.ts";
import type { Answered, Asked } from "./messages.ts";

/** By then something is wrong. A proof that somebody waits for ends in one way or another. */
const MOST_MS = 3 * 60_000;

export type Prover = {
  /**
   * Begins to fetch what the prover needs, about 13 MB. Call it when somebody is likely to
   * need a proof soon. It never throws: `prove` tells what is wrong, and tries again.
   */
  prepare(): void;
  /**
   * Rejects when this device cannot make the proof. After that, the next call starts afresh.
   * There is one proof at a time: a second call waits for the first one.
   */
  prove: MakeProof;
  /** Frees the memory. Whoever still waits for a proof gets none. */
  close(): void;
};

type Job = {
  inputs: CircuitInputs;
  resolve(proof: Uint8Array): void;
  reject(reason: Error): void;
};

export function browserProver(): Prover {
  let worker: Worker | null = null;
  /** The proof that the worker is making now. */
  let job: Job | null = null;
  /** Settles when the proofs that were asked for until now are over. It never rejects. */
  let queue: Promise<unknown> = Promise.resolve();
  let closed = 0;

  /** Without a worker, and without the proof that it was making. */
  function drop(reason: string, cause?: unknown): void {
    worker?.terminate();
    worker = null;
    job?.reject(new Error(reason, { cause }));
    job = null;
  }

  function start(): Worker {
    if (worker) return worker;
    if (typeof WebAssembly === "undefined") throw new Error("There is no WebAssembly.");
    const started = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    // An error can come while nobody waits for a proof. The next one gets a new worker then.
    const lost = (reason: string) => {
      if (worker === started) drop(reason);
    };
    started.onerror = () => lost("The prover could not be loaded.");
    started.onmessageerror = () => lost("The prover's answer could not be read.");
    started.onmessage = ({ data }: MessageEvent<Answered>) => {
      if ("error" in data) return lost(`The proof could not be made. ${data.error}`);
      if (worker !== started || !job) return;
      const { inputs, resolve } = job;
      try {
        resolve(proofIn(data.output, inputs));
        job = null;
      } catch (error) {
        drop((error as Error).message);
      }
    };
    return (worker = started);
  }

  async function make(inputs: CircuitInputs): Promise<Uint8Array> {
    const timer = setTimeout(() => drop("The proof took longer than 3 minutes."), MOST_MS);
    try {
      return await new Promise<Uint8Array>((resolve, reject) => {
        job = { inputs, resolve, reject };
        try {
          start().postMessage(inputs satisfies Asked);
        } catch (cause) {
          drop("This browser cannot run the prover.", cause);
        }
      });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    prepare() {
      try {
        start();
      } catch {
        // `prove` says it.
      }
    },
    async prove(request) {
      const round = closed;
      const inputs = await proofInputs(request);
      const proof = queue.then(() => {
        if (round !== closed) throw new Error("The prover was closed.");
        return make(inputs);
      });
      queue = proof.catch(() => {});
      return proof;
    },
    close() {
      closed++;
      drop("The prover was closed.");
    },
  };
}
