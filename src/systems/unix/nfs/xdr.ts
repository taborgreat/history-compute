/**
 * XDR, the External Data Representation (Sun Microsystems; RFC 1014, June
 * 1987, describes the standard Sun had published with its RPC in 1985):
 * how a call's arguments and results are laid out as bytes so that machines
 * of different makes read them alike.
 *
 *  - Everything comes in units of four bytes, most significant byte first
 *    (big-endian: the 68000's order, and the network's).
 *  - int and unsigned int: 32 bits; enum and bool are ints (FALSE 0, TRUE 1).
 *  - opaque[n] (fixed length): n bytes, then zero bytes to a multiple of four.
 *  - opaque<max> (variable length) and string<max>: the length as an
 *    unsigned int, the bytes, then the padding.
 *  - optional data ("pointers", lists): a bool "value follows", then the value.
 *
 * Strings here are byte strings (each character 0–255), as the bench's Unix
 * keeps file data. Headless.
 */

export class XdrError extends Error {}

/** Bytes needed to pad n bytes to a multiple of four. */
export const xdrPad = (n: number) => (4 - (n % 4)) % 4;

export class XdrWriter {
  private buf = new Uint8Array(256);
  private n = 0;

  private room(k: number): void {
    if (this.n + k <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.n + k) size *= 2;
    const b = new Uint8Array(size);
    b.set(this.buf.subarray(0, this.n));
    this.buf = b;
  }

  /** Bytes written so far. */
  get length(): number {
    return this.n;
  }

  uint(v: number): this {
    this.room(4);
    const x = v >>> 0;
    this.buf[this.n++] = x >>> 24;
    this.buf[this.n++] = (x >>> 16) & 0xff;
    this.buf[this.n++] = (x >>> 8) & 0xff;
    this.buf[this.n++] = x & 0xff;
    return this;
  }

  int(v: number): this {
    return this.uint(v | 0);
  }

  bool(v: boolean): this {
    return this.uint(v ? 1 : 0);
  }

  enum(v: number): this {
    return this.int(v);
  }

  /** opaque[len]: exactly `len` bytes (short data is padded with zeros), then padding. */
  fixed(data: Uint8Array, len = data.length): this {
    this.room(len + xdrPad(len));
    for (let i = 0; i < len; i++) this.buf[this.n++] = data[i] ?? 0;
    for (let i = 0; i < xdrPad(len); i++) this.buf[this.n++] = 0;
    return this;
  }

  /** opaque<>: the length, the bytes, the padding. */
  opaque(data: Uint8Array): this {
    this.uint(data.length);
    return this.fixed(data);
  }

  /** string<>: as opaque<>, from a byte string. */
  string(s: string): this {
    return this.opaque(bytesOf(s));
  }

  /** Bytes already encoded, as they are (a nested structure). */
  raw(data: Uint8Array): this {
    this.room(data.length);
    this.buf.set(data, this.n);
    this.n += data.length;
    return this;
  }

  bytes(): Uint8Array {
    return this.buf.slice(0, this.n);
  }
}

export class XdrReader {
  private at = 0;

  constructor(readonly b: Uint8Array) {}

  get pos(): number {
    return this.at;
  }

  get remaining(): number {
    return this.b.length - this.at;
  }

  private need(k: number): void {
    if (this.at + k > this.b.length) throw new XdrError(`XDR: ${k} bytes wanted at ${this.at}, ${this.b.length - this.at} left`);
  }

  uint(): number {
    this.need(4);
    const b = this.b;
    const v = ((b[this.at] << 24) | (b[this.at + 1] << 16) | (b[this.at + 2] << 8) | b[this.at + 3]) >>> 0;
    this.at += 4;
    return v;
  }

  int(): number {
    return this.uint() | 0;
  }

  bool(): boolean {
    return this.uint() !== 0;
  }

  enum(): number {
    return this.int();
  }

  fixed(len: number): Uint8Array {
    this.need(len + xdrPad(len));
    const out = this.b.slice(this.at, this.at + len);
    this.at += len + xdrPad(len);
    return out;
  }

  opaque(max = Infinity): Uint8Array {
    const len = this.uint();
    if (len > max) throw new XdrError(`XDR: ${len} bytes is more than ${max}`);
    return this.fixed(len);
  }

  string(max = Infinity): string {
    return textOf(this.opaque(max));
  }

  /** The rest, as it is. */
  rest(): Uint8Array {
    const out = this.b.slice(this.at);
    this.at = this.b.length;
    return out;
  }
}

/** A byte string's bytes. */
export function bytesOf(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

/** Bytes as a byte string. */
export function textOf(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode(...b.subarray(i, Math.min(b.length, i + 4096)));
  return s;
}

/** Bytes as hex, a space between each group of four ('0000 0002 6a1c'), for the Paper lens. */
export function hexOf(b: Uint8Array, max = 64): string {
  const parts: string[] = [];
  for (let i = 0; i < Math.min(b.length, max); i += 4) parts.push(Array.from(b.subarray(i, Math.min(b.length, i + 4)), (x) => x.toString(16).padStart(2, '0')).join(''));
  return parts.join(' ') + (b.length > max ? ' …' : '');
}
