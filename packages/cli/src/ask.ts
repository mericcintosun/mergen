import { createInterface } from "node:readline/promises";
import type { Readable, Writable } from "node:stream";

/** How long a question waits for what was typed before it, in milliseconds. */
const TYPED_BEFORE_MS = 150;

/**
 * Asks and returns the line that is typed after the question is on the screen. What was typed
 * before it is thrown away: a "yes" typed while the number was still being looked up would
 * otherwise pay somebody the person has not seen yet.
 */
export async function askAtTerminal(
  question: string,
  input: Readable,
  output: Writable,
): Promise<string> {
  const forget = () => {};
  input.on("data", forget);
  input.resume();
  await new Promise((resolve) => setTimeout(resolve, TYPED_BEFORE_MS));
  input.off("data", forget);
  const terminal = createInterface({ input, output });
  try {
    return await terminal.question(question);
  } finally {
    terminal.close();
  }
}
