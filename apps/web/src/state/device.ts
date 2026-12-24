/**
 * What the app keeps on this device: which passkey opens the wallet that was made here, and a
 * sealed note with the number it has. Only that passkey can open the note, so the number cannot
 * be read from the browser's storage, by another site or by somebody who copies the files.
 * No number and no secret key is stored, and no address is written down.
 *
 * The passkey's name is not a secret, but it is not nothing either. For a smart wallet (`smart`)
 * the wallet's address follows from that name by a public rule, so somebody who copies the files
 * can work out which wallet it is, and see on Stellar what it was paid. For the ordinary kind
 * the name says nothing: its address comes from the passkey's secret.
 *
 * One more thing, for a short time: a passkey that was made and whose wallet is not there yet
 * (`unfinished`), so that loading the page again goes on with it and makes no second one.
 */
import type { Known, NumberSource } from "./machine";

const STORE = "wallet";
const UNFINISHED = "unfinished";

/**
 * A passkey that was made and has no wallet yet. `key` is its public key (65 bytes), which a
 * browser tells only once, when the passkey is made, and which a smart wallet is created with.
 * Both are public. Nothing that could open or seal anything is kept here.
 */
export interface Unfinished {
  passkey: string;
  key: Uint8Array<ArrayBuffer> | null;
}

const toText = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** The 65 bytes of a public key, or null for anything else. */
function toKey(text: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return bytes.length === 65 && bytes[0] === 4 ? bytes : null;
  } catch {
    return null;
  }
}

export function readUnfinished(): Unfinished | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(UNFINISHED) ?? "null");
    if (!value || typeof value !== "object") return null;
    const { v, passkey, key } = value as { v?: unknown; passkey?: unknown; key?: unknown };
    if (v !== 1 || typeof passkey !== "string" || passkey === "") return null;
    return { passkey, key: toKey(key) };
  } catch {
    return null;
  }
}

/** Keeps the unfinished passkey, or forgets it with `null`. Never a reason to fail. */
export function writeUnfinished(unfinished: Unfinished | null): void {
  try {
    if (!unfinished) return localStorage.removeItem(UNFINISHED);
    const { passkey, key } = unfinished;
    localStorage.setItem(UNFINISHED, JSON.stringify({ v: 1, passkey, key: key && toText(key) }));
  } catch {
    // The browser keeps nothing: after a reload a new passkey is made, as before.
  }
}

interface Saved {
  v: 1;
  /** The passkey's name for itself. Not a secret. */
  passkey: string;
  /** What `Note` says, sealed. Null when there is nothing to remember. */
  sealed: string | null;
  /**
   * The wallet is a smart wallet: its passkey gave no secret when it was made. Said here so that
   * it stays so, also if the app that keeps the passkey learns to give one later.
   */
  smart?: true;
}

/** What is inside the sealed note. */
export interface Note {
  number: { e164: string; identifier: string; source: NumberSource } | null;
  /** Who held the numbers this wallet has paid, so that a change of hands can be told. */
  people: Readonly<Record<string, Known>>;
}

export function readSaved(): Saved | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORE) ?? "null");
    if (!value || typeof value !== "object") return null;
    const { v, passkey, sealed, smart } = value as Partial<Saved>;
    if (v !== 1 || typeof passkey !== "string" || passkey === "") return null;
    return {
      v,
      passkey,
      sealed: typeof sealed === "string" ? sealed : null,
      ...(smart === true ? { smart } : {}),
    };
  } catch {
    return null;
  }
}

/** Remembers the wallet on this device. False when the browser does not let it. */
export function writeSaved(passkey: string, sealed: string | null, smart = false): boolean {
  const saved: Saved = { v: 1, passkey, sealed, ...(smart ? { smart } : {}) };
  try {
    localStorage.setItem(STORE, JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

const SOURCES: ReadonlySet<NumberSource> = new Set(["demo", "telegram", "practice"]);

/** Reads a note that has been opened. A note that does not make sense is an empty one. */
export function parseNote(text: string): Note {
  const empty: Note = { number: null, people: {} };
  try {
    const value = JSON.parse(text) as Partial<Note>;
    const number = value.number;
    return {
      number:
        number && typeof number.e164 === "string" && typeof number.identifier === "string"
          ? { ...number, source: SOURCES.has(number.source) ? number.source : "demo" }
          : null,
      people: value.people && typeof value.people === "object" ? value.people : {},
    };
  } catch {
    return empty;
  }
}
