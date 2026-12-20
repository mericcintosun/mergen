import { describe, expect, it } from "vitest";
import { clampNote, noteBytes, noteRoomLeft, noteToSend, receivedNote } from "./note";

/** The room in a plain payment. Through the pay contract there is more (see money.ts). */
const LIMIT = 28;

describe("the note field", () => {
  it("keeps a short note as typed, trailing space included", () => {
    expect(clampNote("Lunch ", LIMIT)).toBe("Lunch ");
    expect(clampNote("", LIMIT)).toBe("");
  });

  it("never grows past 28 bytes", () => {
    const long = "a".repeat(40);
    expect(clampNote(long, LIMIT)).toBe("a".repeat(28));
    expect(noteBytes(clampNote(long, LIMIT))).toBe(LIMIT);
  });

  it("counts bytes, not letters, and cuts between characters", () => {
    // "ş" is two bytes: 14 of them fill the note, a 15th does not fit.
    expect(clampNote("ş".repeat(20), LIMIT)).toBe("ş".repeat(14));
    // 27 bytes, then a two-byte letter: it is left out whole, not cut in half.
    const cut = clampNote("a".repeat(27) + "é", LIMIT);
    expect(cut).toBe("a".repeat(27));
    expect(noteBytes(cut)).toBeLessThanOrEqual(LIMIT);
  });

  it("never cuts inside an emoji made of several parts", () => {
    const family = "👨‍👩‍👧"; // 18 bytes, one character to a reader
    expect(noteBytes(family)).toBe(18);
    expect(clampNote(family + family, LIMIT)).toBe(family);
    const flag = "🇬🇧"; // 8 bytes
    expect(clampNote("a".repeat(22) + flag, LIMIT)).toBe("a".repeat(22));
    expect(clampNote("a".repeat(20) + flag, LIMIT)).toBe("a".repeat(20) + flag);
  });

  it("is one line with no leading space", () => {
    expect(clampNote("  rent", LIMIT)).toBe("rent");
    expect(clampNote("rent\nMay\tflat", LIMIT)).toBe("rent May flat");
    expect(clampNote("\u202Eevil", LIMIT)).toBe("evil");
  });

  it("says how much room is left", () => {
    expect(noteRoomLeft("", LIMIT)).toBe(28);
    expect(noteRoomLeft("a".repeat(25), LIMIT)).toBe(3);
    expect(noteRoomLeft("ş".repeat(14), LIMIT)).toBe(0);
  });
});

describe("the note as sent", () => {
  it("is trimmed, and nothing at all when empty", () => {
    expect(noteToSend("  Lunch  ", LIMIT)).toBe("Lunch");
    expect(noteToSend("", LIMIT)).toBeNull();
    expect(noteToSend("   ", LIMIT)).toBeNull();
  });

  it("always fits a text memo", () => {
    expect(noteBytes(noteToSend("x".repeat(100), LIMIT) ?? "")).toBe(LIMIT);
  });
});

describe("a note read from the network", () => {
  it("is plain text on one line", () => {
    expect(receivedNote("Lunch")).toBe("Lunch");
    expect(receivedNote("  two\nlines\r\nhere ")).toBe("two lines here");
    expect(receivedNote("a\u0000b\u0007c")).toBe("a b c");
  });

  it("drops marks that reorder the text", () => {
    expect(receivedNote("pay \u202Eeno on")).toBe("pay eno on");
    expect(receivedNote("\u2066x\u2069")).toBe("x");
  });

  it("is capped, and empty means no note", () => {
    expect(receivedNote("x".repeat(500))).toBe("x".repeat(64));
    expect(receivedNote("")).toBeNull();
    expect(receivedNote(" \n ")).toBeNull();
    expect(receivedNote(null)).toBeNull();
    expect(receivedNote(undefined)).toBeNull();
  });

  it("keeps a web address as text: the screens never make it a link", () => {
    expect(receivedNote("https://example.org/x")).toBe("https://example.org/x");
  });
});
