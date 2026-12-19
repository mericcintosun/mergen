import { describe, expect, it } from "vitest";
import asData from "../pictures.json";
import { PICTURES, isMark, picturesInWords, picturesOf, samePictures } from "./pictures";

const unique = (values: string[]) => new Set(values).size === values.length;

describe("the list of pictures", () => {
  it("has 128 entries, each with its own id, emoji and names", () => {
    expect(PICTURES).toHaveLength(128);
    for (const field of ["id", "emoji", "en", "tr", "es"] as const) {
      const values = PICTURES.map((picture) => picture[field]);
      expect(values.every((value) => value.trim() === value && value !== "")).toBe(true);
      expect(unique(values), `two pictures share ${field}`).toBe(true);
    }
    expect(PICTURES.every(({ id }) => /^[a-z]+(-[a-z]+)*$/.test(id))).toBe(true);
  });

  it("never changes its order: two people on different versions must see the same pictures", () => {
    // A change here breaks every mark that is already on the network. Do not update the hash.
    const order = PICTURES.map(({ id, emoji }) => `${id}${emoji}`).join("|");
    let hash = 5381;
    for (const char of order) hash = ((hash * 33) ^ char.codePointAt(0)!) >>> 0;
    expect(hash).toBe(2322274824);
  });

  it("is the same in pictures.json, which apps in other languages read", () => {
    expect(asData).toEqual(PICTURES);
  });
});

describe("picturesOf", () => {
  const index = (mark: number) => picturesOf(mark).map((picture) => PICTURES.indexOf(picture));

  it("reads 7 bits for each picture, the lowest first", () => {
    expect(index(0)).toEqual([0, 0, 0]);
    expect(index(1)).toEqual([1, 0, 0]);
    expect(index(1 << 7)).toEqual([0, 1, 0]);
    expect(index(1 << 14)).toEqual([0, 0, 1]);
    expect(index(5 + (46 << 7) + (61 << 14))).toEqual([5, 46, 61]);
  });

  it("ignores the eleven bits above, and takes the whole range of the contract", () => {
    expect(index(0xffff_ffff)).toEqual([127, 127, 127]);
    expect(index(0x8000_0000)).toEqual([0, 0, 0]);
    expect(samePictures(7, (7 + 2 ** 21) >>> 0)).toBe(true);
    expect(samePictures(7, 8)).toBe(false);
  });

  it("refuses what is not a mark, instead of showing wrong pictures", () => {
    for (const value of [-1, 1.5, 2 ** 32, Number.NaN, "7", null, undefined]) {
      expect(isMark(value)).toBe(false);
      expect(() => picturesOf(value as number)).toThrow(TypeError);
    }
  });

  it("says the pictures in every language", () => {
    const mark = 0 + (46 << 7) + (61 << 14);
    expect(picturesInWords(mark)).toBe("fox, moon, lemon");
    expect(picturesInWords(mark, "tr")).toBe("tilki, ay, limon");
    expect(picturesInWords(mark, "es")).toBe("zorro, luna, limón");
  });
});
