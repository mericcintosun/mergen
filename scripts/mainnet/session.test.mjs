// Run: pnpm test:scripts

import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { question } from "./session.mjs";

const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("a yes that was typed before the question does not answer it", async () => {
  const keyboard = new PassThrough();
  const screen = new PassThrough();
  // Typed while the step before was still working, or typed twice.
  keyboard.write("yes\n");
  let answer = null;
  const asked = question("Type yes to do this: ", keyboard, screen).then((text) => {
    answer = text;
  });
  await later(400);
  assert.equal(answer, null, "the question is still open");
  assert.match(String(screen.read()), /Type yes to do this/);
  keyboard.write("no\n");
  await asked;
  assert.equal(answer, "no");
});

test("the same after an earlier question, which leaves the input paused", async () => {
  const keyboard = new PassThrough();
  const first = question("First: ", keyboard, new PassThrough());
  await later(400);
  keyboard.write("yes\n");
  assert.equal(await first, "yes");
  assert.equal(keyboard.isPaused(), true);

  keyboard.write("yes\n"); // while the first step works
  let answer = null;
  const second = question("Second: ", keyboard, new PassThrough()).then((text) => {
    answer = text;
  });
  await later(400);
  assert.equal(answer, null, "the second question is still open");
  keyboard.write("no\n");
  await second;
  assert.equal(answer, "no");
});

test("what is typed after the question is the answer", async () => {
  const keyboard = new PassThrough();
  const asked = question("Type yes to do this: ", keyboard, new PassThrough());
  await later(400);
  keyboard.write(" yes \n");
  assert.equal(await asked, "yes");
});
