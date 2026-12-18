/**
 * The one thing the app keeps on this device: which passkey opens the wallet that was made
 * here, and a sealed note with the number it has. Only that passkey can open the note, so the
 * number cannot be read from the browser's storage, by another site or by somebody who copies
 * the files. Nothing else is stored: no address, no number, no key.
 */
import type { Known, NumberSource } from "./machine";

const STORE = "wallet";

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

/** Reads a note that has been opened. A note that does not make sense is an empty one. */
export function parseNote(text: string): Note {
  const empty: Note = { number: null, people: {} };
  try {
    const value = JSON.parse(text) as Partial<Note>;
    const number = value.number;
    return {
      number:
        number && typeof number.e164 === "string" && typeof number.identifier === "string"
          ? { ...number, source: number.source === "telegram" ? "telegram" : "demo" }
          : null,
      people: value.people && typeof value.people === "object" ? value.people : {},
    };
  } catch {
    return empty;
  }
}
