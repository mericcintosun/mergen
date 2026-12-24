/**
 * Makes the proof on the person's own device, in a browser. It takes 5 to 15 seconds, one
 * thread and about 310 MB of memory, in a worker beside the page (worker.ts).
 *
 * The site needs the Vite plugin in `./vite`, which makes the large files.
 */
import type { MakeProof } from "@mergenpay/sdk";
import { proofIn, proofInputs, type CircuitInputs } from "./inputs.ts";
import type { Answered, Asked } from "./messages.ts";

/**
 * By then something is wrong. A proof that somebody waits for ends in one way or another.
 *
 * The proof itself gets this long, counted from when the worker has its files. Before that,
 * this is how long nothing may arrive: a slow connection is not a dead one, and to start again
 * would fetch the unfinished file from its beginning.
 */
const MOST_MS = 3 * 60_000;

/**
 * How the error begins when the files of the prover did not come. The device may well be able to
 * make the proof, so what helps is to try again and not another device.
 */
const NOT_HERE = "The prover did not arrive.";

export type Prover = {
  /**
   * Begins to fetch what the prover needs, about 23 MB. Call it when somebody is likely to
   * need a proof soon. It never throws: `prove` tells what is wrong, and tries again.
   */
  prepare(): void;
  /**
   * Rejects when this device cannot make the proof, or when the connection dropped while the
   * files still came: then the error begins with "The prover did not arrive." After that, the
   * next call starts afresh.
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
  /** Whether that worker has every file, so that the next thing it does is the proof. */
  let ready = false;
  /** The proof that the worker is making now. */
  let job: Job | null = null;
  /** Ends the wait for that proof. */
  let limit: ReturnType<typeof setTimeout> | undefined;
  /** Settles when the proofs that were asked for until now are over. It never rejects. */
  let queue: Promise<unknown> = Promise.resolve();
  let closed = 0;

  /** Without a worker, and without the proof that it was making. */
  function drop(reason: string, cause?: unknown): void {
    worker?.terminate();
    worker = null;
    ready = false;
    job?.reject(new Error(reason, { cause }));
    job = null;
  }

  /** From now on: for the next piece of a file while they arrive, and then for the proof. */
  function wait(): void {
    clearTimeout(limit);
    limit = setTimeout(() => {
      if (ready) drop("The proof took longer than 3 minutes.");
      else drop(`${NOT_HERE} Nothing came for 3 minutes.`);
    }, MOST_MS);
  }

  function start(): Worker {
    if (worker) return worker;
    if (typeof WebAssembly === "undefined") throw new Error("There is no WebAssembly.");
    const started = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    // An error can come while nobody waits for a proof. The next one gets a new worker then.
    const lost = (reason: string) => {
      if (worker === started) drop(reason);
    };
    started.onerror = () =>
      lost(ready ? "The prover stopped." : `${NOT_HERE} Its worker could not be loaded.`);
    started.onmessageerror = () => lost("The prover's answer could not be read.");
    started.onmessage = ({ data }: MessageEvent<Answered>) => {
      if ("error" in data)
        return lost(`${data.missing ? NOT_HERE : "The proof could not be made."} ${data.error}`);
      if (worker !== started) return;
      if (!("output" in data)) {
        // Once it is ready, the time is the proof's own, and nothing makes it longer.
        if (ready) return;
        ready = "ready" in data;
        if (job) wait();
        return;
      }
      if (!job) return;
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
    wait();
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
      clearTimeout(limit);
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
