/**
 * The note on a payment. Pure helpers, no logging.
 *
 * A note travels with the payment, so it is public, and how long it may be depends
 * on how the payment is made (PayTerms in money.ts), in bytes of UTF-8. The field
 * never lets a note grow past that, and a note read back from the network is shown
 * as one line of plain text.
 */

/** The counter appears once this few bytes are left. */
export const NOTE_NEAR_BYTES = 8;

/** The longest note the app shows, in characters. No payment can carry more. */
export const NOTE_SHOWN_MAX = 64;

const encoder = new TextEncoder();

/** Line breaks, tabs and the other control characters. */
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}]/gu;
/** Invisible marks that can reverse or reorder the text around them. */
const DIRECTION_OVERRIDES = /[‪-‮⁦-⁩]/g;

/** The size of a note as it is sent. */
export function noteBytes(text: string): number {
  return encoder.encode(text).length;
}

/** Whole characters as a reader sees them, so a cut never lands inside one. */
function characters(text: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    return Array.from(segmenter.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

function oneLine(text: string): string {
  return text.replace(DIRECTION_OVERRIDES, "").replace(CONTROL, " ");
}

/**
 * What the note field may hold: one line, no leading space, at most `limit` bytes.
 * Text that is too long is cut between characters, never inside one.
 */
export function clampNote(text: string, limit: number): string {
  const line = oneLine(text).replace(/^\s+/, "");
  if (noteBytes(line) <= limit) return line;
  let kept = "";
  let used = 0;
  for (const character of characters(line)) {
    const size = noteBytes(character);
    if (used + size > limit) break;
    kept += character;
    used += size;
  }
  return kept;
}

/** Bytes still free in the field. */
export function noteRoomLeft(text: string, limit: number): number {
  return Math.max(0, limit - noteBytes(text));
}

/** The note as it is sent: trimmed, or null when there is nothing to send. */
export function noteToSend(text: string, limit: number): string | null {
  const note = clampNote(text, limit).trim();
  return note === "" ? null : note;
}

/**
 * A note read from the network, made safe to show: one line of plain text, cut
 * to a fixed length. Anyone can write a memo, so it is never trusted as markup
 * or as a link; the screens render it as a text node.
 */
export function receivedNote(memo: string | null | undefined): string | null {
  if (typeof memo !== "string") return null;
  const line = oneLine(memo).replace(/\s+/g, " ").trim();
  if (line === "") return null;
  return characters(line).slice(0, NOTE_SHOWN_MAX).join("");
}
