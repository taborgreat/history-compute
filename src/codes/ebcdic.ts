/**
 * EBCDIC, the Extended Binary-Coded-Decimal Interchange Code of the IBM
 * System/360 (announced April 1964): one 8-bit byte per character.
 *
 * Sources
 *  - IBM System/360 Principles of Operation (A22-6821-0, 1964), Appendix F,
 *    "Extended Binary-Coded-Decimal Interchange Code (EBCDIC)" chart: blank at
 *    X'40', & X'50', - X'60', / X'61'; the control rows PF RES BYP PN / HT NL
 *    LF RS / LC BS EOB UC / DEL IL PRE EOT (columns X'0_' to X'3_'); lower
 *    case a–z and capitals A–Z; digits X'F0'–X'F9'.
 *  - The full table of graphics, cross-checked against D. W. Jones, "Punched
 *    Card Codes" (EBCDIC table after A. Thomas, System 360 Programming, 1977,
 *    App. C): ¢ . < ( + | at X'4A'–X'4F', ! $ * ) ; ¬ at X'5A'–X'5F', , % _ > ?
 *    at X'6B'–X'6F', : # @ ' = " at X'7A'–X'7F'; a–i X'81'–X'89', j–r
 *    X'91'–X'99', s–z X'A2'–X'A9', A–I X'C1'–X'C9', J–R X'D1'–X'D9', S–Z
 *    X'E2'–X'E9'. These are the same characters as the IBM 029 card code (see
 *    card.ts): EBCDIC was built so the card punches map to the byte.
 *  - Bit numbering: System/360 numbers the bits of a byte 0–7 from the left
 *    (bit 0 most significant). Channels moved whole bytes in parallel.
 *
 * Choices and simplifications (named)
 *  - Only the 1964 assignments listed above are included; later EBCDIC code
 *    pages (CR at X'0D', [ ] and so on) are not. Characters with no byte are
 *    dropped by the encoder; accents are dropped first.
 *  - Text newline is sent as NL (X'15', "new line"); NL and LF (X'25') both
 *    read back as '\n'. HT, BS, DEL, NUL and EOT read as their ASCII
 *    counterparts; the device controls (PF, PN, LC, UC, RES, BYP, RS, EOB,
 *    PRE, IL) print nothing. Unassigned bytes read as U+FFFD.
 */
import type { Codec, Unit } from './common';
import { binary, bitsMsbFirst, bitsToNumber, hex, stripAccents } from './common';

export interface EbcdicEntry {
  byte: number;
  /** The character it reads as ('' for a device control that prints nothing). */
  char: string;
  /** For controls: the chart's abbreviation. */
  abbr?: string;
  name: string;
  kind: 'char' | 'control';
}

const CONTROLS: [number, string, string, string][] = [
  [0x00, 'NUL', 'Null', '\u0000'],
  [0x04, 'PF', 'Punch Off', ''],
  [0x05, 'HT', 'Horizontal Tab', '\t'],
  [0x06, 'LC', 'Lower Case', ''],
  [0x07, 'DEL', 'Delete', '\u007f'],
  [0x14, 'RES', 'Restore', ''],
  [0x15, 'NL', 'New Line', '\n'],
  [0x16, 'BS', 'Backspace', '\b'],
  [0x17, 'IL', 'Idle', ''],
  [0x24, 'BYP', 'Bypass', ''],
  [0x25, 'LF', 'Line Feed', '\n'],
  [0x26, 'EOB', 'End of Block', ''],
  [0x27, 'PRE', 'Prefix', ''],
  [0x34, 'PN', 'Punch On', ''],
  [0x35, 'RS', 'Reader Stop', ''],
  [0x36, 'UC', 'Upper Case', ''],
  [0x37, 'EOT', 'End of Transmission', '\u0004'],
];

const GRAPHICS: [number, string][] = [
  [0x40, ' '],
  [0x4a, '¢'],
  [0x4b, '.'],
  [0x4c, '<'],
  [0x4d, '('],
  [0x4e, '+'],
  [0x4f, '|'],
  [0x50, '&'],
  [0x5a, '!'],
  [0x5b, '$'],
  [0x5c, '*'],
  [0x5d, ')'],
  [0x5e, ';'],
  [0x5f, '¬'],
  [0x60, '-'],
  [0x61, '/'],
  [0x6b, ','],
  [0x6c, '%'],
  [0x6d, '_'],
  [0x6e, '>'],
  [0x6f, '?'],
  [0x7a, ':'],
  [0x7b, '#'],
  [0x7c, '@'],
  [0x7d, "'"],
  [0x7e, '='],
  [0x7f, '"'],
];

function letters(start: number, chars: string): [number, string][] {
  return [...chars].map((c, i) => [start + i, c]);
}

const ALL_GRAPHICS: [number, string][] = [
  ...GRAPHICS,
  ...letters(0x81, 'abcdefghi'),
  ...letters(0x91, 'jklmnopqr'),
  ...letters(0xa2, 'stuvwxyz'),
  ...letters(0xc1, 'ABCDEFGHI'),
  ...letters(0xd1, 'JKLMNOPQR'),
  ...letters(0xe2, 'STUVWXYZ'),
  ...letters(0xf0, '0123456789'),
];

/** Every assigned byte, in byte order. */
export const EBCDIC: readonly EbcdicEntry[] = [
  ...CONTROLS.map(([byte, abbr, name, char]): EbcdicEntry => ({ byte, char, abbr, name, kind: 'control' })),
  ...ALL_GRAPHICS.map(([byte, char]): EbcdicEntry => ({ byte, char, name: char === ' ' ? 'Space (blank)' : char, kind: 'char' })),
].sort((a, b) => a.byte - b.byte);

const BY_BYTE = new Map(EBCDIC.map((e) => [e.byte, e]));
const BY_CHAR = new Map<string, number>();
for (const e of EBCDIC) if (e.char && !BY_CHAR.has(e.char)) BY_CHAR.set(e.char, e.byte);

/** The entry for a byte, or null if the 1964 code doesn't assign it. */
export function ebcdicEntry(byte: number): EbcdicEntry | null {
  return BY_BYTE.get(byte & 0xff) ?? null;
}

/** The byte for a character ('A' → 0xC1), or null. Accents are dropped first. */
export function ebcdicByte(ch: string): number | null {
  return BY_CHAR.get(ch) ?? BY_CHAR.get(stripAccents(ch)) ?? null;
}

/** What a byte reads as, or null if unassigned. */
export function ebcdicChar(byte: number): string | null {
  const e = ebcdicEntry(byte);
  return e ? e.char : null;
}

/** The bytes for text; characters with no byte are dropped. */
export function ebcdicBytes(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const b = ebcdicByte(ch);
    if (b !== null) out.push(b);
  }
  return out;
}

/** Text into EBCDIC units: `code` '0xC1', `bits` bit 0 … bit 7 (most significant first, IBM's numbering). */
export function encodeEbcdic(text: string): Unit[] {
  const out: Unit[] = [];
  for (const ch of text) {
    const b = ebcdicByte(ch);
    if (b === null) continue;
    out.push({ char: ch, code: hex(b), bits: bitsMsbFirst(b, 8), kind: BY_BYTE.get(b)!.kind });
  }
  return out;
}

/** Bytes (or units) back to text. */
export function decodeEbcdic(input: Iterable<number | Unit>): string {
  let s = '';
  for (const u of input) {
    const b = typeof u === 'number' ? u : u.bits && u.bits.length === 8 ? bitsToNumber(u.bits, false) : parseInt(u.code, 16);
    const ch = ebcdicChar(b);
    s += ch === null ? '\uFFFD' : ch;
  }
  return s;
}

/** '11000001': a byte's bits as IBM drew them, bit 0 first. */
export function ebcdicBinary(byte: number): string {
  return binary(byte & 0xff, 8);
}

export const ebcdicCodec: Codec = {
  name: 'EBCDIC',
  encode: (text) => encodeEbcdic(text),
  decode: (units) => decodeEbcdic(units),
};
