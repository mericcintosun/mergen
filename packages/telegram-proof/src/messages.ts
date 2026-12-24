/** What the page (browser.ts) and its worker (worker.ts) say to each other. */
import type { CircuitInputs } from "./inputs.ts";

/** To the worker: make a proof of this. */
export type Asked = CircuitInputs;

/**
 * From the worker: the public values and the proof behind them, or why there is none. An error
 * also comes without being asked, when the worker could not even get ready. `missing` says that
 * the reason is a file that did not come.
 *
 * Before any of that it says how it gets ready: `arriving` whenever a piece of a file has come,
 * and `ready` once, when it has every file and can begin. The page counts its time from these.
 */
export type Answered =
  | { output: Uint8Array<ArrayBuffer> }
  | { error: string; missing?: boolean }
  | { arriving: true }
  | { ready: true };
