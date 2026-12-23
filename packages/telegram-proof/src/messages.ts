/** What the page (browser.ts) and its worker (worker.ts) say to each other. */
import type { CircuitInputs } from "./inputs.ts";

/** To the worker: make a proof of this. */
export type Asked = CircuitInputs;

/**
 * From the worker: the public values and the proof behind them, or why there is none. An error
 * also comes without being asked, when the worker could not even get ready.
 */
export type Answered = { output: Uint8Array<ArrayBuffer> } | { error: string };
