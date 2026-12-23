/**
 * The few forms of MessagePack that Barretenberg and this package write to each other
 * (barretenberg.ts): lists, maps with names, texts, bytes, yes or no, nothing, and whole
 * numbers from 0 to 2^32 - 1. It is not a library for anything else: bb.js has `msgpackr`
 * for this, which the worker would have to carry whole for these few forms.
 */

export type Value =
  null | boolean | number | string | Uint8Array | Value[] | { [name: string]: Value };

const LETTERS = new TextEncoder();
const TEXT = new TextDecoder("utf-8", { fatal: true });

/** A first byte, and behind it a length in as few bytes as it needs: one, two or four. */
function withLength(codes: [one: number | null, two: number, four: number], length: number) {
  const [one, two, four] = codes;
  if (one !== null && length < 0x100) return [one, length];
  if (length < 0x1_0000) return [two, length >>> 8, length & 0xff];
  return [four, length >>> 24, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff];
}

function parts(value: Value, out: Uint8Array[]): void {
  const push = (...head: number[]) => out.push(Uint8Array.from(head));
  if (value === null) {
    push(0xc0);
  } else if (typeof value === "boolean") {
    push(value ? 0xc3 : 0xc2);
  } else if (typeof value === "number") {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
      throw new RangeError("Only whole numbers from 0 to 2^32 - 1 can be written.");
    }
    if (value < 0x80) push(value);
    else push(...withLength([0xcc, 0xcd, 0xce], value));
  } else if (typeof value === "string") {
    const text = LETTERS.encode(value);
    if (text.length < 32) push(0xa0 | text.length);
    else push(...withLength([0xd9, 0xda, 0xdb], text.length));
    out.push(text);
  } else if (value instanceof Uint8Array) {
    push(...withLength([0xc4, 0xc5, 0xc6], value.length));
    out.push(value);
  } else if (Array.isArray(value)) {
    if (value.length < 16) push(0x90 | value.length);
    else push(...withLength([null, 0xdc, 0xdd], value.length));
    for (const item of value) parts(item, out);
  } else {
    const entries = Object.entries(value);
    if (entries.length < 16) push(0x80 | entries.length);
    else push(...withLength([null, 0xde, 0xdf], entries.length));
    for (const [name, item] of entries) {
      parts(name, out);
      parts(item, out);
    }
  }
}

/** A value as MessagePack. */
export function write(value: Value): Uint8Array<ArrayBuffer> {
  const out: Uint8Array[] = [];
  parts(value, out);
  const message = new Uint8Array(out.reduce((sum, part) => sum + part.length, 0));
  let next = 0;
  for (const part of out) {
    message.set(part, next);
    next += part.length;
  }
  return message;
}

/**
 * The value in a message. Its bytes are copies, so the message may be given up afterwards.
 * Throws when the message has a form that is not among ours, is cut short, or goes on.
 */
export function read(message: Uint8Array): Value {
  const view = new DataView(message.buffer, message.byteOffset, message.byteLength);
  let at = 0;

  /** The next `length` bytes, which have to be there. */
  const take = (length: number) => {
    if (at + length > message.length) throw new RangeError("The message is cut short.");
    at += length;
    return at - length;
  };
  const number = (bytes: 1 | 2 | 4) => {
    const from = take(bytes);
    if (bytes === 1) return view.getUint8(from);
    return bytes === 2 ? view.getUint16(from) : view.getUint32(from);
  };
  const bytes = (length: number) => message.slice(take(length), at);
  const list = (length: number) => Array.from({ length }, next);
  const map = (length: number) => {
    // Without a prototype, so that no name in a message can stand for something else.
    const entries: { [name: string]: Value } = Object.create(null);
    for (let i = 0; i < length; i++) {
      const name = next();
      if (typeof name !== "string") throw new TypeError("A map has a name that is no text.");
      entries[name] = next();
    }
    return entries;
  };

  function next(): Value {
    const first = number(1);
    if (first < 0x80) return first;
    if (first < 0x90) return map(first & 0x0f);
    if (first < 0xa0) return list(first & 0x0f);
    if (first < 0xc0) return TEXT.decode(bytes(first & 0x1f));
    switch (first) {
      case 0xc0:
        return null;
      case 0xc2:
        return false;
      case 0xc3:
        return true;
      case 0xc4:
        return bytes(number(1));
      case 0xc5:
        return bytes(number(2));
      case 0xc6:
        return bytes(number(4));
      case 0xcc:
        return number(1);
      case 0xcd:
        return number(2);
      case 0xce:
        return number(4);
      case 0xd9:
        return TEXT.decode(bytes(number(1)));
      case 0xda:
        return TEXT.decode(bytes(number(2)));
      case 0xdb:
        return TEXT.decode(bytes(number(4)));
      case 0xdc:
        return list(number(2));
      case 0xdd:
        return list(number(4));
      case 0xde:
        return map(number(2));
      case 0xdf:
        return map(number(4));
      default:
        throw new TypeError("The message has a form that is not read here.");
    }
  }

  const value = next();
  if (at !== message.length) throw new RangeError("The message goes on behind its value.");
  return value;
}
