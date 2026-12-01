/**
 * The byte (a carried part: born at F4, the System/360 of 1964; again at J1,
 * the 8080's memory, and at H4, TCP's byte numbers): eight bits with an
 * address of their own. A word is several bytes in a row: four on the 360,
 * most significant first (big-endian); two on the 8080, least significant
 * first (little-endian).
 *
 * The rule, headless, over any store of bytes (a WordMemory of 8-bit words,
 * or anything with read(address)):
 *
 *   bytesAt(cpu.storage, 0x2f8, 4)                       // [0x61, 0x5c, 0xc4, 0xc5]
 *   wordAt(cpu.storage, 0x2f9, { size: 4, endian: 'big', align: true, charOf: ebcdicChar })
 *     // { address: 0x2f8, bytes: [{ address, value, bits, char } ×4], value: 0x615cc4c5 }
 *   wordAt(i8080.memory, 0x100, { size: 2, endian: 'little' })   // the 8080's DW
 */

/** Anything that reads a byte at an address (a WordMemory of 8-bit words). */
export interface ByteStore {
  read(address: number): number;
}

export interface ByteCell {
  address: number;
  value: number;
  /** The eight bits, most significant first: '01100001'. */
  bits: string;
  /** The character it stands for in the machine's code, or '·'. */
  char: string;
}

export interface WordOfBytes {
  /** The first byte's address. */
  address: number;
  /** In address order. */
  bytes: ByteCell[];
  /** The bytes as one unsigned number, in the machine's byte order. */
  value: number;
}

export type Endian = 'big' | 'little';

/** `n` bytes from `at`. */
export function bytesAt(mem: ByteStore, at: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(mem.read(at + i) & 0xff);
  return out;
}

/** The eight bits, most significant first. */
export function byteBits(v: number): string {
  return (v & 0xff).toString(2).padStart(8, '0');
}

/** Two hex digits: '3C'. */
export function hex2(v: number): string {
  return (v & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

/** An address in hex with a fixed number of digits (6 for the 360's 24 bits, 4 for the 8080's 16). */
export function hexAddress(a: number, digits: number): string {
  return a.toString(16).toUpperCase().padStart(digits, '0');
}

/** A byte's ASCII character if it is a printing one (7-bit, 20H–7EH), else '·'. */
export function asciiChar(v: number): string {
  const c = v & 0x7f;
  return c > 0x20 && c < 0x7f ? String.fromCharCode(c) : '·';
}

/** A character for a cell: one printing character from the code, or '·'. */
export function cellChar(v: number, charOf?: (v: number) => string | null | undefined): string {
  if (!charOf) return asciiChar(v);
  const ch = charOf(v);
  return ch && ch.length === 1 && ch >= ' ' ? ch : '·';
}

/** One byte as a cell: its address, value, bits and character. */
export function cellAt(mem: ByteStore, address: number, charOf?: (v: number) => string | null | undefined): ByteCell {
  const v = mem.read(address) & 0xff;
  return { address, value: v, bits: byteBits(v), char: cellChar(v, charOf) };
}

/**
 * The word of `size` bytes at `at` (with `align`, the word on a boundary of
 * its size that holds `at`, as the 360 required for a fullword).
 */
export function wordAt(mem: ByteStore, at: number, opts: { size?: number; endian?: Endian; align?: boolean; charOf?: (v: number) => string | null | undefined } = {}): WordOfBytes {
  const size = opts.size ?? 4;
  const start = opts.align ? at - (at % size) : at;
  const bytes = Array.from({ length: size }, (_, k) => cellAt(mem, start + k, opts.charOf));
  const order = opts.endian === 'little' ? [...bytes].reverse() : bytes;
  let value = 0;
  for (const b of order) value = value * 256 + b.value;
  return { address: start, bytes, value };
}
