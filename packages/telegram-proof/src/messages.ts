/** What the page and its worker say to each other. */
import type { CircuitInputs } from "./inputs.ts";

/** One proof, please. */
export type Asked = CircuitInputs;

/** The public values with the proof behind them, or why there is none. */
export type Answered = { proof: Uint8Array<ArrayBuffer> } | { error: string };
