/**
 * How the page and its worker get on, with a worker that only pretends. Real proofs in real
 * browsers were made by hand (README.md), and prove.test.ts runs the browser's program in Node.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserProver, type Prover } from "./browser.ts";
import { PROOF_BYTES } from "./circuit.ts";
import { NUMBER, TEXT, answerFor, answerOfLength, signedText, without } from "./fake-answers.ts";
import { publicValues, type CircuitInputs } from "./inputs.ts";

/** Every worker that was started, in order. */
let workers: FakeWorker[] = [];

class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: object) => void) | null = null;
  asked: CircuitInputs[] = [];
  ended = false;
  readonly url: URL;
  readonly options: WorkerOptions;

  constructor(url: URL, options: WorkerOptions) {
    this.url = url;
    this.options = options;
    workers.push(this);
  }
  postMessage(inputs: CircuitInputs) {
    this.asked.push(inputs);
  }
  terminate() {
    this.ended = true;
  }

  /** The worker is done with what it was asked for last. */
  finish(proof = new Uint8Array(PROOF_BYTES).fill(workers.length)) {
    const values = publicValues(this.asked.at(-1)!);
    this.onmessage!({ data: { output: Uint8Array.from([...values, ...proof]) } });
  }
  fail(error: string, missing = false) {
    this.onmessage!({ data: { error, missing } });
  }
  /** A piece of a file has arrived. */
  arriving() {
    this.onmessage!({ data: { arriving: true } });
  }
  /** Every file is there, and the worker can begin. */
  ready() {
    this.onmessage!({ data: { ready: true } });
  }
}

const requestFor = (answer = answerFor()) => ({ ...answer, signed: signedText(answer) });

// Signing an answer and making its inputs is real work. It takes longer than the usual limits when
// a busy computer tests the whole repository at once.
vi.setConfig({ testTimeout: 60_000 });

/** Until a worker has been asked this many times. */
const asked = (times: number, worker = 0) =>
  vi.waitFor(() => expect(workers[worker]?.asked).toHaveLength(times), { timeout: 30_000 });

let prover: Prover;
beforeEach(() => {
  workers = [];
  vi.stubGlobal("Worker", FakeWorker);
  prover = browserProver();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the prover in a browser", () => {
  it("starts nothing before it is needed", () => {
    expect(workers).toHaveLength(0);
  });

  it("gets ready once, as a module", async () => {
    prover.prepare();
    prover.prepare();
    expect(workers).toHaveLength(1);
    expect(workers[0]!.url.pathname).toMatch(/worker\.ts$/);
    expect(workers[0]!.options.type).toBe("module");
    const proof = prover.prove(requestFor());
    await asked(1);
    workers[0]!.finish();
    await expect(proof).resolves.toHaveLength(PROOF_BYTES);
    expect(workers).toHaveLength(1);
  });

  it("makes one proof at a time: a second one waits, and keeps the worker", async () => {
    const first = prover.prove(requestFor());
    const second = prover.prove(requestFor());
    await asked(1);
    workers[0]!.finish(new Uint8Array(PROOF_BYTES).fill(1));
    expect((await first)[0]).toBe(1);
    await asked(2);
    workers[0]!.finish(new Uint8Array(PROOF_BYTES).fill(2));
    expect((await second)[0]).toBe(2);
    expect(workers).toHaveLength(1);
  });

  it("does not ask the worker when the answer cannot be proved", async () => {
    const answer = answerFor(NUMBER, (claims) => without(claims, "phone_number"));
    await expect(prover.prove(requestFor(answer))).rejects.toThrow('no "phone_number"');
    expect(workers).toHaveLength(0);
  });

  it("asks the worker for the longest answer that fits", async () => {
    const proof = prover.prove(requestFor(answerOfLength(TEXT)));
    await asked(1);
    expect(workers[0]!.asked[0]!.length).toBe(TEXT);
    workers[0]!.finish();
    await expect(proof).resolves.toHaveLength(PROOF_BYTES);
  });

  it("does not ask the worker when the answer is one letter too long", async () => {
    const tooLong = requestFor(answerOfLength(TEXT + 1));
    await expect(prover.prove(tooLong)).rejects.toThrow(
      "Telegram's answer is too long: 1793 letters, and 1792 fit.",
    );
    expect(workers).toHaveLength(0);
  });
});

describe("a device that cannot make the proof", () => {
  it.each<[name: string, spoil: () => void]>([
    ["has no WebAssembly", () => vi.stubGlobal("WebAssembly", undefined)],
    ["has no workers", () => vi.stubGlobal("Worker", undefined)],
    [
      "may not start one",
      () =>
        vi.stubGlobal(
          "Worker",
          class {
            constructor() {
              throw new DOMException("Not here", "SecurityError");
            }
          },
        ),
    ],
  ])("%s: `prepare` keeps quiet, and `prove` rejects", async (_name, spoil) => {
    spoil();
    expect(() => prover.prepare()).not.toThrow();
    await expect(prover.prove(requestFor())).rejects.toThrow("cannot run the prover");
    expect(() => prover.close()).not.toThrow();
  });
});

describe("after an error", () => {
  it.each<[name: string, why: string, happens: (worker: FakeWorker) => void]>([
    [
      "a file does not arrive",
      "The prover did not arrive. A file: 404.",
      (worker) => worker.fail("A file: 404.", true),
    ],
    [
      "the memory runs out",
      "The proof could not be made. Out of memory",
      (worker) => worker.fail("Out of memory"),
    ],
    [
      "the worker cannot be loaded",
      "The prover did not arrive. Its worker could not be loaded.",
      (worker) => worker.onerror!({}),
    ],
    [
      "the worker breaks down once it has everything",
      "The prover stopped.",
      (worker) => {
        worker.ready();
        worker.onerror!({});
      },
    ],
    [
      "it gives another proof",
      "something else",
      (worker) => {
        worker.asked.push({ ...worker.asked.at(-1)!, app: "1" });
        worker.finish();
      },
    ],
    [
      "it gives half a proof",
      "something else",
      (worker) => worker.finish(new Uint8Array(PROOF_BYTES / 2)),
    ],
  ])("%s: the proof is given up, and the next one starts afresh", async (_name, why, happens) => {
    const failing = prover.prove(requestFor());
    await asked(1);
    happens(workers[0]!);
    await expect(failing).rejects.toThrow(why);
    expect(workers[0]!.ended).toBe(true);

    const next = prover.prove(requestFor());
    await asked(1, 1);
    workers[1]!.finish();
    await expect(next).resolves.toHaveLength(PROOF_BYTES);
  });

  it("that came while nobody waited, a proof starts afresh as well", async () => {
    prover.prepare();
    workers[0]!.fail("A file did not arrive: 503.", true);
    expect(workers[0]!.ended).toBe(true);
    const proof = prover.prove(requestFor());
    await asked(1, 1);
    workers[1]!.finish();
    await expect(proof).resolves.toHaveLength(PROOF_BYTES);
  });

  it("a worker that was let go is not listened to any more", async () => {
    prover.prepare();
    const old = workers[0]!;
    old.onerror!({});
    const proof = prover.prove(requestFor());
    await asked(1, 1);
    old.fail("Too late");
    workers[1]!.finish();
    await expect(proof).resolves.toHaveLength(PROOF_BYTES);
  });

  it("the ones that waited get their turn", async () => {
    const [first, second] = [prover.prove(requestFor()), prover.prove(requestFor())];
    await asked(1);
    workers[0]!.fail("Out of memory");
    await expect(first).rejects.toThrow("memory");
    await asked(1, 1);
    workers[1]!.finish();
    await expect(second).resolves.toHaveLength(PROOF_BYTES);
  });
});

const MINUTE = 60_000;

describe("a proof that never ends", () => {
  it("is given up three minutes after the worker was ready", async () => {
    vi.useFakeTimers();
    const proof = prover.prove(requestFor());
    const outcome = expect(proof).rejects.toThrow("The proof took longer than 3 minutes.");
    await asked(1); // which lets a little time go by, too
    workers[0]!.ready();
    await vi.advanceTimersByTimeAsync(3 * MINUTE - 5_000);
    expect(workers[0]!.ended).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    await outcome;
    expect(workers[0]!.ended).toBe(true);
  });

  it("is given up as soon when the worker was ready before", async () => {
    vi.useFakeTimers();
    prover.prepare();
    workers[0]!.ready();
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    const proof = prover.prove(requestFor());
    const outcome = expect(proof).rejects.toThrow("The proof took longer than 3 minutes.");
    await asked(1);
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    await outcome;
    expect(workers[0]!.ended).toBe(true);
  });

  it("does not disturb a later one: its time is over when it is", async () => {
    vi.useFakeTimers();
    const first = prover.prove(requestFor());
    await asked(1);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    workers[0]!.finish();
    await first;
    const second = prover.prove(requestFor());
    await asked(2);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    workers[0]!.finish();
    await expect(second).resolves.toHaveLength(PROOF_BYTES);
  });
});

describe("files that arrive slowly", () => {
  it("do not use up the time of the proof", async () => {
    vi.useFakeTimers();
    const proof = prover.prove(requestFor());
    await asked(1);
    // Eight minutes of fetching, with a piece every two minutes.
    for (let pieces = 0; pieces < 4; pieces++) {
      await vi.advanceTimersByTimeAsync(2 * MINUTE);
      workers[0]!.arriving();
    }
    workers[0]!.ready();
    // And the proof has its own time after that.
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(workers[0]!.ended).toBe(false);
    workers[0]!.finish();
    await expect(proof).resolves.toHaveLength(PROOF_BYTES);
    expect(workers).toHaveLength(1);
  });

  it("are given up when nothing has arrived for three minutes", async () => {
    vi.useFakeTimers();
    const proof = prover.prove(requestFor());
    const outcome = expect(proof).rejects.toThrow(
      "The prover did not arrive. Nothing came for 3 minutes.",
    );
    await asked(1);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    workers[0]!.arriving();
    await vi.advanceTimersByTimeAsync(3 * MINUTE - 5_000);
    expect(workers[0]!.ended).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    await outcome;
    expect(workers[0]!.ended).toBe(true);

    const next = prover.prove(requestFor());
    await asked(1, 1);
    workers[1]!.finish();
    await expect(next).resolves.toHaveLength(PROOF_BYTES);
  });

  it("cannot make the proof's own time longer once the worker is ready", async () => {
    vi.useFakeTimers();
    const proof = prover.prove(requestFor());
    const outcome = expect(proof).rejects.toThrow("The proof took longer than 3 minutes.");
    await asked(1);
    workers[0]!.ready();
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    workers[0]!.arriving();
    await vi.advanceTimersByTimeAsync(MINUTE);
    await outcome;
  });

  it("are not waited for by anybody while nobody wants a proof", async () => {
    vi.useFakeTimers();
    prover.prepare();
    workers[0]!.arriving();
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(workers[0]!.ended).toBe(false);
  });
});

describe("closing", () => {
  it("frees the worker", () => {
    prover.prepare();
    prover.close();
    expect(workers[0]!.ended).toBe(true);
  });

  it("ends the proof that is being made and those that wait", async () => {
    const [first, second] = [prover.prove(requestFor()), prover.prove(requestFor())];
    const outcomes = Promise.allSettled([first, second]);
    await asked(1);
    prover.close();
    for (const outcome of await outcomes) {
      expect(outcome).toMatchObject({ reason: { message: "The prover was closed." } });
    }
    expect(workers).toHaveLength(1);
  });

  it("is not the end: the next proof gets a new worker", async () => {
    prover.prepare();
    prover.close();
    const proof = prover.prove(requestFor());
    await asked(1, 1);
    workers[1]!.finish();
    await expect(proof).resolves.toHaveLength(PROOF_BYTES);
  });
});
