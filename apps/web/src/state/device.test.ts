// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseNote, readSaved, writeSaved } from "./device";

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("what is kept on this device", () => {
  it("is the passkey's name and a sealed note, under one key", () => {
    expect(readSaved()).toBeNull();
    expect(writeSaved("passkey-1", "sealed")).toBe(true);
    expect(readSaved()).toEqual({ v: 1, passkey: "passkey-1", sealed: "sealed" });
    expect(localStorage).toHaveLength(1);
    writeSaved("passkey-1", null);
    expect(readSaved()).toEqual({ v: 1, passkey: "passkey-1", sealed: null });
  });

  it("says when the wallet is of the kind that only approves", () => {
    writeSaved("passkey-1", "sealed", true);
    expect(readSaved()).toEqual({ v: 1, passkey: "passkey-1", sealed: "sealed", smart: true });
    const key = localStorage.key(0)!;
    localStorage.setItem(key, '{"v":1,"passkey":"passkey-1","sealed":null,"smart":"yes"}');
    expect(readSaved()).toEqual({ v: 1, passkey: "passkey-1", sealed: null });
  });

  it("is ignored when it is not ours, damaged or from another version", () => {
    writeSaved("passkey-1", null);
    const key = localStorage.key(0)!;
    for (const text of [
      "not json",
      "null",
      "7",
      '"passkey-1"',
      "{}",
      '{"v":2,"passkey":"passkey-1","sealed":null}',
      '{"v":1,"passkey":"","sealed":null}',
      '{"v":1,"passkey":7,"sealed":null}',
    ]) {
      localStorage.setItem(key, text);
      expect(readSaved(), text).toBeNull();
    }
    // A wallet without a readable note is still a wallet.
    localStorage.setItem(key, '{"v":1,"passkey":"passkey-1","sealed":{"number":"x"}}');
    expect(readSaved()).toEqual({ v: 1, passkey: "passkey-1", sealed: null });
  });

  it("may not be there at all: some browsers do not let a page keep anything", () => {
    const denied = () => {
      throw new DOMException("denied", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: denied, setItem: denied });
    expect(readSaved()).toBeNull();
    expect(writeSaved("passkey-1", null)).toBe(false);
  });
});

describe("a note that has been opened", () => {
  const number = { e164: "+447700900214", identifier: "a".repeat(64), source: "telegram" };
  const people = { ["b".repeat(64)]: { mark: 3, owner: "G" } };

  it("comes back as it was sealed", () => {
    expect(parseNote(JSON.stringify({ number, people }))).toEqual({ number, people });
    expect(parseNote(JSON.stringify({ number: null, people }))).toEqual({ number: null, people });
  });

  it("is empty when it does not make sense", () => {
    const empty = { number: null, people: {} };
    for (const text of ["", "not json", "null", "[]", "7", '{"number":7,"people":"x"}', "{}"]) {
      expect(parseNote(text), text).toEqual(empty);
    }
    expect(parseNote('{"number":{"e164":"+447700900214"}}').number).toBeNull();
  });

  it("calls a number made up unless it says that it was proven", () => {
    const source = (value: unknown) =>
      parseNote(JSON.stringify({ number: { ...number, source: value }, people })).number?.source;
    expect(source("telegram")).toBe("telegram");
    expect(source("demo")).toBe("demo");
    expect(source("something else")).toBe("demo");
    expect(source(undefined)).toBe("demo");
  });
});
