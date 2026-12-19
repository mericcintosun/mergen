import { describe, expect, it } from "vitest";
import { deriveKeys } from "./derive";
import { SealError, seal, unseal } from "./seal";

const ADDRESS = "GDXQY6D2C5YQZWIAWR4Z7K4MSRAYR3GXBA5B263DHIO2D3N4FL6PB3R7";
const OTHER = "GDBH427CX2A5LLE7WKBJZ6SEB2CY7OEF6NZPTHJW4TNX3X5CK2I5X4BD";
const NUMBER = "+447700900215";

const keyFrom = async (first: number) => (await deriveKeys(new Uint8Array(32).fill(first))).sealKey;

describe("sealed local data", () => {
  it("opens again in the same wallet, also in another alphabet", async () => {
    const key = await keyFrom(1);
    for (const text of [NUMBER, "", "Ayşe’nin numarası 🍋"]) {
      expect(await unseal(await seal(text, key, ADDRESS), key, ADDRESS)).toBe(text);
    }
  });

  it("shows nothing of the text and is never the same twice", async () => {
    const key = await keyFrom(1);
    const [a, b] = [await seal(NUMBER, key, ADDRESS), await seal(NUMBER, key, ADDRESS)];
    expect(a).toMatch(/^mgs1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/);
    expect(a).not.toBe(b);
    for (const part of ["447700900215", "7700900", btoa(NUMBER).slice(0, 8)]) {
      expect(a).not.toContain(part);
    }
  });

  it("does not open with another key or for another wallet", async () => {
    const key = await keyFrom(1);
    const blob = await seal(NUMBER, key, ADDRESS);
    await expect(unseal(blob, await keyFrom(2), ADDRESS)).rejects.toThrow(SealError);
    await expect(unseal(blob, key, OTHER)).rejects.toThrow(SealError);
  });

  it("does not open when it was changed, cut or is something else", async () => {
    const key = await keyFrom(1);
    const blob = await seal(NUMBER, key, ADDRESS);
    // Another character than the one it takes the place of: the same one would change nothing.
    const other = blob.at(-2) === "A" ? "B" : "A";
    const broken = [
      blob.slice(0, -2) + other + blob.at(-1),
      blob.slice(0, -6),
      blob.replace("mgs1", "mgs2"),
      `${blob}.x`,
      "",
      "mgs1..",
      "mgs1.!!!.???",
      NUMBER,
    ];
    for (const wrong of broken) {
      await expect(unseal(wrong, key, ADDRESS), wrong).rejects.toThrow(SealError);
    }
  });
});
