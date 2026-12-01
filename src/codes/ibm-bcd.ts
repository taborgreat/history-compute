/**
 * IBM's six-bit binary-coded decimal (BCD), as the 704 (1954), 709 and
 * 7090/7094 kept characters in core: six characters to a 36-bit word, the
 * first in the high bits (S, 1–5). One table for every station that uses it:
 * F3's 704 (src/systems/cpu/machines/ibm704-bcd.ts re-exports this file) and
 * G3's CTSS on the 7094.
 *
 * The code follows the card. A column's digit punch gives the four numeric
 * bits (8 4 2 1: 1–9; 8-3 is 11 and 8-4 is 12 octal), its zone punch the two
 * zone bits (B A): none 00, 12 01, 11 10, 0 11. So A (12-1) is 21 octal, J
 * (11-1) 41, S (0-2) 62. Two exceptions: a lone 0 punch is the digit 0 (00),
 * and a blank column is 60.
 *
 * The characters are the FORTRAN set (Dik Winter's BCD-H; the 026 keypunch's
 * FORTRAN keys): the digits, the capital letters, blank and + - * / = . , ( )
 * $ ': "47 characters and blank", as the CTSS guide counts them. The
 * commercial set printed & # @ ¤ % on the same punches (src/codes/card.ts).
 * Codes with no character here (12, 15–17, 32, 35–37, 52, 55–57, 72, 75–77)
 * print as a blank; CTSS gave some of them console functions (35 backspace,
 * 55 carriage return, 72 tab).
 *
 * These are the codes in core (and in a CTSS file). A BCD tape recorded some
 * characters differently (the 704 manual's Table III); this table does not
 * cover tape.
 *
 * Checked against: the CTSS Programmer's Guide (Corbató et al., MIT Press,
 * 1963), Figure 3.1 "Console Input-Output Mapping Table", the "7090 Octal
 * Code" and "7090 Prog. Output" columns, code by code (00–11 the digits, 13
 * =, 14 ', 20 +, 21–31 A–I, 33 ., 34 ), 40 -, 41–51 J–R, 53 $, 54 *, 60
 * blank, 61 /, 62–71 S–Z, 73 ,, 74 (); and the IBM 704 Manual of Operation
 * (1955), the chart of the 716 printer's characters by digit and zone
 * (p. 58), which has the same zones and digits (8-3 and 8-4 included) but
 * the type of before FORTRAN: + and — at 8-3 and 8-4, ⌑ at 12-8-4 and % at
 * 0-8-4 where FORTRAN's set (1957; D. W. Jones, "Punched Card Codes", the 026
 * FORTRAN keys) has = ' ) (. The two copies this replaces (F3's
 * ibm704-bcd.ts and G3's bcd.ts) agreed: G3's held the same 48 characters
 * without codes.
 */
import type { CardRow } from './card';
import type { Codec, Unit } from './common';

/** One character of the six-bit code. */
export interface IbmBcdEntry {
  /** The code, as the manuals write it in octal: 0o21 for A. */
  code: number;
  /** The FORTRAN set's character. */
  char: string;
  /** The card punches (rows by name, in card order: 12, 11, 0, 1–9). */
  punches: CardRow[];
}

const letters = (first: number, chars: string, zone: CardRow, digit1: number): IbmBcdEntry[] =>
  [...chars].map((char, i) => ({ code: first + i, char, punches: [zone, (digit1 + i) as CardRow] }));

/** The 48 characters (47 and blank), in code order. */
export const IBM_BCD: readonly IbmBcdEntry[] = [
  { code: 0o00, char: '0', punches: [0] },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d): IbmBcdEntry => ({ code: d, char: String(d), punches: [d as CardRow] })),
  { code: 0o13, char: '=', punches: [3, 8] },
  { code: 0o14, char: "'", punches: [4, 8] },
  { code: 0o20, char: '+', punches: [12] },
  ...letters(0o21, 'ABCDEFGHI', 12, 1),
  { code: 0o33, char: '.', punches: [12, 3, 8] },
  { code: 0o34, char: ')', punches: [12, 4, 8] },
  { code: 0o40, char: '-', punches: [11] },
  ...letters(0o41, 'JKLMNOPQR', 11, 1),
  { code: 0o53, char: '$', punches: [11, 3, 8] },
  { code: 0o54, char: '*', punches: [11, 4, 8] },
  { code: 0o60, char: ' ', punches: [] },
  { code: 0o61, char: '/', punches: [0, 1] },
  ...letters(0o62, 'STUVWXYZ', 0, 2),
  { code: 0o73, char: ',', punches: [0, 3, 8] },
  { code: 0o74, char: '(', punches: [0, 4, 8] },
];

/** Blank: 60 octal. */
export const BCD_BLANK = 0o60;

/** The FORTRAN set's eleven signs. */
export const BCD_SPECIALS = "+-*/=.,()$'";

const BY_CHAR = new Map<string, IbmBcdEntry>(IBM_BCD.map((e) => [e.char, e]));
const BY_CODE = new Map<number, IbmBcdEntry>(IBM_BCD.map((e) => [e.code, e]));

const ZONE: Record<number, number> = { 12: 1, 11: 2, 0: 3 };

/** The BCD code for a column's punches (rows by name: 12, 11, 0, 1…9), or null for a combination the machines do not read as a character. */
export function bcdFromPunches(punches: readonly number[]): number | null {
  if (!punches.length) return BCD_BLANK;
  const zones = punches.filter((p) => p === 12 || p === 11 || p === 0);
  const digits = punches.filter((p) => p >= 1 && p <= 9).sort((a, b) => a - b);
  // a lone 0 punch is the digit zero
  if (zones.length === 1 && zones[0] === 0 && !digits.length) return 0;
  if (zones.length > 1) return null;
  const zone = zones.length ? ZONE[zones[0]] : 0;
  let num: number;
  if (!digits.length) num = 0;
  else if (digits.length === 1) num = digits[0];
  else if (digits.length === 2 && digits[1] === 8 && (digits[0] === 3 || digits[0] === 4)) num = 8 + digits[0];
  else return null;
  if (zone === 0 && num === 0) return BCD_BLANK;
  return zone * 16 + num;
}

/** Every character of the code, in code order. */
export const BCD_CHARS: readonly string[] = IBM_BCD.map((e) => e.char);

/** The BCD code for a character (lower case is folded to capitals), or null if the FORTRAN set has none. */
export function bcdOf(ch: string): number | null {
  return (BY_CHAR.get(ch) ?? BY_CHAR.get(ch.toUpperCase()))?.code ?? null;
}

/** The character for a BCD code; codes outside the FORTRAN set read as a blank (a printer has no type for them, so the position stays blank). */
export function bcdChar(code: number): string {
  return BY_CODE.get(code & 0o77)?.char ?? ' ';
}

/** True if the code is one the FORTRAN character set prints. */
export function bcdPrintable(code: number): boolean {
  return BY_CODE.has(code & 0o77);
}

/** The punches for a BCD code (rows by name), or null. */
export function punchesForBcd(code: number): CardRow[] | null {
  const e = BY_CODE.get(code & 0o77);
  return e ? [...e.punches] : null;
}

/** Six characters in one 36-bit word (first character in the high six bits); short text is padded with blanks. */
export function packBcd(six: string): number {
  let w = 0;
  const chars = Array.from(six);
  for (let i = 0; i < 6; i++) {
    const c = i < chars.length ? (bcdOf(chars[i]) ?? BCD_BLANK) : BCD_BLANK;
    w = w * 64 + c;
  }
  return w;
}

/** A word's six BCD characters. */
export function unpackBcd(word: number): string {
  let s = '';
  for (let i = 5; i >= 0; i--) s += bcdChar(Math.floor(word / 64 ** i) % 64);
  return s;
}

/** The i-th BCD code (0–5, from the left) of a word. */
export function bcdAt(word: number, i: number): number {
  return Math.floor(word / 64 ** (5 - i)) % 64;
}

/** The word with its i-th character (0–5, from the left) replaced. */
export function withBcdAt(word: number, i: number, code: number): number {
  const p = 64 ** (5 - i);
  const old = Math.floor(word / p) % 64;
  return word + (code - old) * p;
}

/** Text folded to what the FORTRAN keypunch can punch: capitals; characters with no key are dropped (a new line or a tab becomes a blank). */
export function fortranText(text: string): string {
  let s = '';
  for (const ch of text) {
    const up = ch.toUpperCase();
    if (BY_CHAR.has(up)) s += up;
    else if (ch === '\n' || ch === '\t') s += ' ';
  }
  return s;
}

/** The octal of a BCD code, two digits. */
export function bcdOctal(code: number): string {
  return (code & 0o77).toString(8).padStart(2, '0');
}

/** Is this character in the code (exactly: capitals, digits, blank and the eleven signs)? */
export function inBcd(ch: string): boolean {
  return BY_CHAR.has(ch);
}

/** A line as CTSS keeps it in six-bit mode: capitals, and anything without a BCD code dropped ("ignored on input", CTSS guide p. 18). */
export function toBcd(text: string): string {
  let out = '';
  for (const ch of text.toUpperCase()) if (BY_CHAR.has(ch)) out += ch;
  return out;
}

/** The characters of `text` that BCD drops (new lines aside). */
export function droppedByBcd(text: string): string {
  let out = '';
  for (const ch of text.toUpperCase()) if (ch !== '\n' && !BY_CHAR.has(ch)) out += ch;
  return out;
}

/** The six bits of a code, as the manuals draw them: B A 8 4 2 1 (most significant first). */
export function bcdBits(code: number): number[] {
  return [5, 4, 3, 2, 1, 0].map((b) => (code >> b) & 1);
}

/**
 * Text into BCD units: `code` the octal ('21' for A), `bits` B A 8 4 2 1.
 * Lower case goes as capitals; a character the set lacks is dropped.
 */
export function encodeIbmBcd(text: string): Unit[] {
  const out: Unit[] = [];
  for (const ch of text) {
    const code = bcdOf(ch);
    if (code === null) continue;
    out.push({ char: ch, code: bcdOctal(code), bits: bcdBits(code), kind: 'char' });
  }
  return out;
}

/** BCD units (or codes) back to text; a code with no character reads as a blank. */
export function decodeIbmBcd(input: Iterable<Unit | number>): string {
  let s = '';
  for (const u of input) {
    if (typeof u === 'number') s += bcdChar(u);
    else if (u.bits && u.bits.length === 6) s += bcdChar(u.bits.reduce((v, b) => v * 2 + b, 0));
    else s += bcdChar(parseInt(u.code, 8));
  }
  return s;
}

export const ibmBcdCodec: Codec = {
  name: 'IBM BCD (704, 7090/7094)',
  encode: encodeIbmBcd,
  decode: decodeIbmBcd,
};
