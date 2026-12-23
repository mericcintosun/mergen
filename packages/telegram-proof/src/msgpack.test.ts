/**
 * The messages to and from the program that makes the proofs. That program reads and writes
 * them with a library of its own, and prove.test.ts shows that the two understand each other.
 * Here are the lengths at which the form of a message changes, and what is refused.
 */
import { describe, expect, it } from "vitest";
import { read, write, type Value } from "./msgpack.ts";

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const fromHex = (text: string) => Uint8Array.from(Buffer.from(text, "hex"));
const bytes = (length: number) => Uint8Array.from({ length }, (_, i) => i % 251);

describe("a message", () => {
  // From the description of MessagePack.
  it.each<[what: string, value: Value, written: string]>([
    ["nothing", null, "c0"],
    ["no", false, "c2"],
    ["yes", true, "c3"],
    ["zero", 0, "00"],
    ["the largest number of one byte", 127, "7f"],
    ["128", 128, "cc80"],
    ["255", 255, "ccff"],
    ["256", 256, "cd0100"],
    ["65,535", 65_535, "cdffff"],
    ["65,536", 65_536, "ce00010000"],
    ["the largest number", 2 ** 32 - 1, "ceffffffff"],
    ["an empty text", "", "a0"],
    ["a text", "keccak", "a66b656363616b"],
    ["a letter of two bytes", "ü", "a2c3bc"],
    ["no bytes", new Uint8Array(), "c400"],
    ["bytes", Uint8Array.of(1, 2, 3), "c403010203"],
    ["an empty list", [], "90"],
    ["a list", [1, "a", null], "9301a161c0"],
    ["an empty map", {}, "80"],
    ["a map", { a: 1, b: [true] }, "82a16101a16291c3"],
    ["a request", [["Name", { x: Uint8Array.of(9) }]], "9192a44e616d6581a178c40109"],
  ])("with %s is written as the description says, and read again", (_what, value, written) => {
    expect(hex(write(value))).toBe(written);
    expect(read(fromHex(written))).toEqual(value);
  });

  it.each<[what: string, value: Value, begins: string]>([
    ["a text of 31 letters", "x".repeat(31), "bf"],
    ["a text of 32 letters", "x".repeat(32), "d920"],
    ["a text of 255 letters", "x".repeat(255), "d9ff"],
    ["a text of 256 letters", "x".repeat(256), "da0100"],
    ["a text of 65,536 letters", "x".repeat(65_536), "db00010000"],
    ["255 bytes", bytes(255), "c4ff"],
    ["256 bytes", bytes(256), "c50100"],
    ["65,535 bytes", bytes(65_535), "c5ffff"],
    ["65,536 bytes", bytes(65_536), "c600010000"],
    ["a list of 15", Array<Value>(15).fill(7), "9f"],
    ["a list of 16", Array<Value>(16).fill(7), "dc0010"],
    ["a list of 65,536", Array<Value>(65_536).fill(7), "dd00010000"],
    ["a map of 15", Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`k${i}`, i])), "8f"],
    [
      "a map of 16",
      Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`k${i}`, i])),
      "de0010",
    ],
  ])("with %s begins as the description says, and is read again", (_what, value, begins) => {
    const written = write(value);
    expect(hex(written.subarray(0, begins.length / 2))).toBe(begins);
    expect(read(written)).toEqual(value);
  });

  it("is read into bytes of its own, which stay when the message is given up", () => {
    const message = write({ proof: [Uint8Array.of(1, 2), Uint8Array.of(3)] });
    const value = read(message) as { proof: Uint8Array[] };
    message.fill(0);
    expect(value.proof).toEqual([Uint8Array.of(1, 2), Uint8Array.of(3)]);
  });

  it("is read where it stands in a larger memory", () => {
    const memory = new Uint8Array(64);
    const message = write(["ErrorResponse", { message: "no" }]);
    memory.set(message, 20);
    expect(read(memory.subarray(20, 20 + message.length))).toEqual([
      "ErrorResponse",
      { message: "no" },
    ]);
  });

  it("gives a map no name that stands for something else", () => {
    const value = read(write({ toString: 1, __proto__: null })) as Record<string, Value>;
    expect(Object.getPrototypeOf(value)).toBeNull();
    expect(value.toString).toBe(1);
  });
});

describe("what is not written", () => {
  it.each<[what: string, value: number]>([
    ["a part of a number", 1.5],
    ["a number below zero", -1],
    ["a number of more than four bytes", 2 ** 32],
    ["no number", NaN],
  ])("%s", (_what, value) => {
    expect(() => write(value)).toThrow("whole numbers");
  });
});

describe("what is not read", () => {
  it.each<[what: string, message: string, why: string]>([
    ["no message", "", "cut short"],
    ["a text that is cut short", "a66b6563", "cut short"],
    ["bytes whose length is cut short", "c5ff", "cut short"],
    ["a list with too few in it", "9301", "cut short"],
    ["a map without its last value", "81a161", "cut short"],
    ["something behind the message", "c0c0", "goes on"],
    ["a number below zero", "ff", "not read here"],
    ["a number with a point", "cb3ff8000000000000", "not read here"],
    ["a number of eight bytes", "cf0000000000000001", "not read here"],
    ["a form that MessagePack never uses", "c1", "not read here"],
    ["a map whose name is a number", "810102", "no text"],
  ])("%s", (_what, message, why) => {
    expect(() => read(fromHex(message))).toThrow(why);
  });

  it("a text that is not UTF-8", () => {
    expect(() => read(fromHex("a1ff"))).toThrow(TypeError);
  });
});
