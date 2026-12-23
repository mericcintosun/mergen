/**
 * Makes the proof on the person's own device, in a browser. It takes 5 to 15 seconds and about
 * 375 MB of memory, in a worker of its own.
 */
import type { MakeProof } from "@mergenpay/sdk";
import { PROOF_BYTES, PUBLIC_BYTES } from "./circuit.ts";
import { proofInputs, publicValues, type CircuitInputs } from "./inputs.ts";
import type { Answered, Asked } from "./messages.ts";

/** Longer than any device needs that can do it at all. */
const PATIENCE_MS = 3 * 60_000;

export type Prover = {
  /** Fetches what the prover needs, about 12 MB. Call it early. It never throws. */
  prepare(): void;
  /** Rejects when this device cannot make the proof. The next call starts afresh. */
  prove: MakeProof;
  /** Frees the memory. A proof that is being made is given up. */
  close(): void;
};

export function browserProver(): Prover {
  let worker: Worker | null = null;
  let giveUp: ((reason: Error) => void) | null = null;
  // One proof at a time: the next one waits for the one before.
  let last: Promise<unknown> = Promise.resolve();

  const start = () =>
    (worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }));
  const stop = () => {
    worker?.terminate();
    worker = null;
  };

  const run = (inputs: CircuitInputs) =>
    new Promise<Uint8Array>((resolve, reject) => {
      const fail = (reason: Error) => {
        clearTimeout(timer);
        giveUp = null;
        stop();
        reject(reason);
      };
      const timer = setTimeout(() => fail(new Error("The proof took too long")), PATIENCE_MS);
      giveUp = fail;
      let used: Worker;
      try {
        used = start();
      } catch (cause) {
        return fail(new Error("This browser cannot start the prover", { cause }));
      }
      used.onerror = () => fail(new Error("The prover could not be started"));
      used.onmessageerror = () => fail(new Error("The prover's answer could not be read"));
      used.onmessage = ({ data }: MessageEvent<Answered>) => {
        if ("error" in data) return fail(new Error(`The proof could not be made: ${data.error}`));
        const [values, proof] = [data.proof.slice(0, PUBLIC_BYTES), data.proof.slice(PUBLIC_BYTES)];
        const expected = publicValues(inputs);
        if (proof.length !== PROOF_BYTES || values.some((byte, i) => byte !== expected[i])) {
          return fail(new Error("The prover gave something else than a proof"));
        }
        clearTimeout(timer);
        giveUp = null;
        resolve(proof);
      };
      used.postMessage(inputs satisfies Asked);
    });

  return {
    prepare() {
      try {
        start();
      } catch {
        // `prove` says so.
      }
    },
    async prove(request) {
      const inputs = await proofInputs(request);
      const proof = last.then(() => run(inputs));
      last = proof.catch(() => {});
      return proof;
    },
    close() {
      if (giveUp) giveUp(new Error("The prover was closed"));
      stop();
    },
  };
}
