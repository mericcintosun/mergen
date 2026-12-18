import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { askAtTerminal } from "./ask";

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the question before a payment", () => {
  it("does not take a yes that was typed before it was asked", async () => {
    const keyboard = new PassThrough();
    // Typed while the number was still being looked up, before anybody was shown.
    keyboard.write("yes\n");
    let answer: string | null = null;
    const asked = askAtTerminal("Pay? (yes/no) ", keyboard, new PassThrough()).then((text) => {
      answer = text;
    });
    await later(400);
    expect(answer).toBeNull();
    keyboard.write("no\n");
    await asked;
    expect(answer).toBe("no");
  });

  it("takes what is typed after it", async () => {
    const keyboard = new PassThrough();
    const asked = askAtTerminal("Pay? (yes/no) ", keyboard, new PassThrough());
    await later(400);
    keyboard.write("yes\n");
    expect(await asked).toBe("yes");
  });
});
