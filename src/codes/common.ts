/**
 * Small helpers shared by the code families in src/codes/. Pure functions: no
 * DOM, no three.js, no state.
 *
 * Conventions used by every file in this folder:
 *  - `Unit.char` is the source character a unit carries ('' for shifts and
 *    other units that carry no character of the text); `Unit.code` is the
 *    code as people wrote it ('.-', '11000', '0x41', '12-1'); `Unit.bits`,
 *    where present, are the bits in the order the medium carries them (each
 *    file says which order that is).
 *  - Characters a code cannot carry are dropped by its encoder, so
 *    `decode(encode(text))` is exactly what the far end could receive. Each
 *    encoder documents the foldings it does on the way (capitals only, accents
 *    stripped, and so on).
 */
import type { Unit } from '../contracts/thread';

export type { Unit };

/** One code as a pair of functions; a station's adapter can be built straight from it. */
export interface Codec {
  /** The code both ends share, as the Bench names it: 'Morse (American)', 'ITA2', 'ASCII (1967)'. */
  readonly name: string;
  encode(text: string): Unit[];
  decode(units: readonly Unit[]): string;
}

/** The low `width` bits of `code`, least significant first (bit 0 first). */
export function bitsLsbFirst(code: number, width: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < width; i++) out.push((code >> i) & 1);
  return out;
}

/** The low `width` bits of `code`, most significant first. */
export function bitsMsbFirst(code: number, width: number): number[] {
  return bitsLsbFirst(code, width).reverse();
}

/** A bit list (in the given order) back to a number; `lsbFirst` says which end comes first. */
export function bitsToNumber(bits: readonly number[], lsbFirst: boolean): number {
  let n = 0;
  bits.forEach((b, i) => {
    if (b) n |= 1 << (lsbFirst ? i : bits.length - 1 - i);
  });
  return n;
}

/** '1000001': `width` bits, most significant first, as people write binary. */
export function binary(code: number, width: number): string {
  return code.toString(2).padStart(width, '0').slice(-width);
}

/** '0x41': a byte (or any small number) in hex, upper case, at least two digits. */
export function hex(n: number, digits = 2): string {
  return '0x' + n.toString(16).toUpperCase().padStart(digits, '0');
}

/** 'U+00E9' */
export function codePointLabel(cp: number): string {
  return 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
}

/** The text as an array of whole characters (code points), so astral characters stay in one piece. */
export function codePoints(text: string): string[] {
  return Array.from(text);
}

/** 'é' → 'e', 'Ç' → 'C': canonical decomposition, then drop the combining marks. */
export function stripAccents(ch: string): string {
  return ch.normalize('NFD').replace(/[\u0300-\u036F]/g, '');
}

/** True for the whitespace that separates words in running text. */
export function isSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\u00A0';
}

/**
 * Split text into the symbols of a code whose symbols may be longer than one
 * character (Baudot's 'N°', Murray's '⁷⁄'): at each position take the longest
 * symbol in `symbols` that matches; otherwise take one code point.
 */
export function tokenize(text: string, symbols: Iterable<string>): string[] {
  const multi = [...new Set(symbols)].filter((s) => s.length > 1).sort((a, b) => b.length - a.length);
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const hit = multi.find((s) => text.startsWith(s, i));
    if (hit) {
      out.push(hit);
      i += hit.length;
      continue;
    }
    const cp = text.codePointAt(i) ?? 0;
    const ch = String.fromCodePoint(cp);
    out.push(ch);
    i += ch.length;
  }
  return out;
}
