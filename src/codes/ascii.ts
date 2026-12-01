/**
 * ASCII: the American Standard Code for Information Interchange, as first
 * published (ASA X3.4-1963, capitals only) and as revised with lower case
 * (USAS X3.4-1967). Seven bits; 128 positions drawn as 8 columns (b7 b6 b5)
 * by 16 rows (b4 b3 b2 b1). With parity helpers and eight-hole tape.
 *
 * Sources
 *  - ASA X3.4-1963, "American Standard Code for Information Interchange"
 *    (17 June 1963), §2 code chart and §4 legend (scanned copy in T. Jennings,
 *    "An annotated history of some character codes", sensitiveresearch.com).
 *    Columns 0–1: NULL SOM EOA EOM EOT WRU RU BELL FE0 HT/SK LF VTAB FF CR SO
 *    SI, DC0 DC1 DC2 DC3 DC4(STOP) ERR SYNC LEM S0–S7; 5/14 ↑ "Up arrow
 *    (Exponentiation)", 5/15 ← "Left arrow (Implies/Replaced by)"; columns 6
 *    and 7 "UNASSIGNED" except 7/12 ACK, 7/13 "Unassigned control", 7/14 ESC,
 *    7/15 DEL; §5.3 "Unassigned codes are reserved for future
 *    standardization." Its example: "The code for 'R' is 1010010".
 *  - USAS X3.4-1967 (lower case in columns 6–7; controls renamed and moved:
 *    SOH STX ETX ENQ ACK BEL BS … ESC at 1/11, FS GS RS US), with the control
 *    and graphic names as published in X3.4-1968 and RFC 20, "ASCII format
 *    for Network Interchange" (V. Cerf, 1969) §4.1–4.2.
 *  - Bit order on a serial line: low-order bit (b1) first (ASA X3.15-1966,
 *    "Bit Sequencing of the American National Standard Code for Information
 *    Interchange in Serial-by-Bit Data Transmission").
 *  - Teletype Model 33: "shipped from the factory with the even parity option
 *    installed in the keyboard. The customer may (a) Retain even parity, or
 *    (b) Wire the keyboard for the 8th bit always marking, or (c) ... always
 *    spacing" (Teletype Bulletin 310B, 33 Teletypewriter Sets Technical Manual,
 *    1974); 110 baud, 10 characters a second.
 *  - Eight-hole tape: tracks 1–8 carry b1–b8, the feed holes run between
 *    tracks 3 and 4 (ECMA-10, Data Interchange on Punched Tape, 1965).
 *
 * Choices and simplifications (named)
 *  - 1963 has no lower case: by default lower-case letters are sent as the
 *    capitals (lowercase: 'fold'), which is what a capitals-only machine like
 *    the Model 33 printed; lowercase: 'drop' drops them instead. ` { | } ~
 *    have no 1963 position and are dropped. ^ and _ are sent as 5/14 and
 *    5/15, which 1963 prints as ↑ and ←.
 *  - Characters outside ASCII lose their accents (é → e, or E in 1963); any
 *    that still don't fit are dropped, or replaced by `substitute` if given.
 *  - Decoding: graphics give their character; controls in columns 0–1 give
 *    the control character with the same number (their 1963 meaning is in
 *    the chart); 1963's column-7 controls (ACK, the unassigned control, ESC)
 *    print nothing; unassigned positions give U+FFFD, as does a character
 *    whose parity check fails.
 */
import type { Codec, Unit } from './common';
import { binary, bitsLsbFirst, bitsToNumber, hex, stripAccents } from './common';

export type AsciiVersion = 1963 | 1967;
export type AsciiParity = 'none' | 'even' | 'odd' | 'mark' | 'space';

export interface AsciiEntry {
  code: number;
  /** The chart's abbreviation or symbol: 'NUL', 'SOM', 'SP', 'A', '↑'. */
  abbr: string;
  /** The standard's name: 'Start of Heading', 'Up arrow (Exponentiation)'. */
  name: string;
  /** The text character it reads as, or null (unassigned, or a control with no same-number character). */
  char: string | null;
  kind: 'control' | 'space' | 'graphic' | 'delete' | 'unassigned';
}

const CONTROLS_1967: readonly [string, string][] = [
  ['NUL', 'Null'],
  ['SOH', 'Start of Heading'],
  ['STX', 'Start of Text'],
  ['ETX', 'End of Text'],
  ['EOT', 'End of Transmission'],
  ['ENQ', 'Enquiry'],
  ['ACK', 'Acknowledge'],
  ['BEL', 'Bell (audible or attention signal)'],
  ['BS', 'Backspace'],
  ['HT', 'Horizontal Tabulation (punched card skip)'],
  ['LF', 'Line Feed'],
  ['VT', 'Vertical Tabulation'],
  ['FF', 'Form Feed'],
  ['CR', 'Carriage Return'],
  ['SO', 'Shift Out'],
  ['SI', 'Shift In'],
  ['DLE', 'Data Link Escape'],
  ['DC1', 'Device Control 1'],
  ['DC2', 'Device Control 2'],
  ['DC3', 'Device Control 3'],
  ['DC4', 'Device Control 4 (Stop)'],
  ['NAK', 'Negative Acknowledge'],
  ['SYN', 'Synchronous Idle'],
  ['ETB', 'End of Transmission Block'],
  ['CAN', 'Cancel'],
  ['EM', 'End of Medium'],
  ['SUB', 'Substitute'],
  ['ESC', 'Escape'],
  ['FS', 'File Separator'],
  ['GS', 'Group Separator'],
  ['RS', 'Record Separator'],
  ['US', 'Unit Separator'],
];

const CONTROLS_1963: readonly [string, string][] = [
  ['NULL', 'Null/Idle'],
  ['SOM', 'Start of message'],
  ['EOA', 'End of address'],
  ['EOM', 'End of message'],
  ['EOT', 'End of transmission'],
  ['WRU', '"Who are you?"'],
  ['RU', '"Are you . . .?"'],
  ['BELL', 'Audible signal'],
  ['FE0', 'Format effector'],
  ['HT/SK', 'Horizontal tabulation / Skip (punched card)'],
  ['LF', 'Line feed'],
  ['VTAB', 'Vertical tabulation'],
  ['FF', 'Form feed'],
  ['CR', 'Carriage return'],
  ['SO', 'Shift out'],
  ['SI', 'Shift in'],
  ['DC0', 'Device control reserved for data link escape'],
  ['DC1', 'Device control'],
  ['DC2', 'Device control'],
  ['DC3', 'Device control'],
  ['DC4', 'Device control (stop)'],
  ['ERR', 'Error'],
  ['SYNC', 'Synchronous idle'],
  ['LEM', 'Logical end of media'],
  ['S0', 'Separator (information)'],
  ['S1', 'Separator (information)'],
  ['S2', 'Separator (information)'],
  ['S3', 'Separator (information)'],
  ['S4', 'Separator (information)'],
  ['S5', 'Separator (information)'],
  ['S6', 'Separator (information)'],
  ['S7', 'Separator (information)'],
];

/** RFC 20 §4.2 names (X3.4-1968 wording) for the graphics. */
const GRAPHIC_NAMES: Readonly<Record<string, string>> = {
  '!': 'Exclamation Point',
  '"': 'Quotation Marks',
  '#': 'Number Sign',
  $: 'Dollar Sign',
  '%': 'Percent',
  '&': 'Ampersand',
  "'": 'Apostrophe',
  '(': 'Opening Parenthesis',
  ')': 'Closing Parenthesis',
  '*': 'Asterisk',
  '+': 'Plus',
  ',': 'Comma',
  '-': 'Hyphen (Minus)',
  '.': 'Period (Decimal Point)',
  '/': 'Slant',
  ':': 'Colon',
  ';': 'Semicolon',
  '<': 'Less Than',
  '=': 'Equals',
  '>': 'Greater Than',
  '?': 'Question Mark',
  '@': 'Commercial At',
  '[': 'Opening Bracket',
  '\\': 'Reverse Slant',
  ']': 'Closing Bracket',
  '^': 'Circumflex',
  _: 'Underline',
  '`': 'Grave Accent',
  '{': 'Opening Brace',
  '|': 'Vertical Line',
  '}': 'Closing Brace',
  '~': 'Overline (Tilde)',
};

function graphicName(ch: string): string {
  if (/[A-Z]/.test(ch)) return `Capital ${ch}`;
  if (/[a-z]/.test(ch)) return `Small ${ch}`;
  if (/[0-9]/.test(ch)) return `Digit ${ch}`;
  return GRAPHIC_NAMES[ch] ?? ch;
}

function build(version: AsciiVersion): AsciiEntry[] {
  const out: AsciiEntry[] = [];
  for (let code = 0; code < 128; code++) {
    if (code < 32) {
      const [abbr, name] = (version === 1963 ? CONTROLS_1963 : CONTROLS_1967)[code];
      out.push({ code, abbr, name, char: String.fromCharCode(code), kind: 'control' });
    } else if (code === 32) {
      out.push({ code, abbr: 'SP', name: version === 1963 ? 'Word separator (space, normally non-printing)' : 'Space', char: ' ', kind: 'space' });
    } else if (code === 127) {
      out.push({ code, abbr: 'DEL', name: version === 1963 ? 'Delete/Idle' : 'Delete', char: '\u007f', kind: 'delete' });
    } else if (version === 1963 && code === 0x5e) {
      out.push({ code, abbr: '↑', name: 'Up arrow (Exponentiation)', char: '↑', kind: 'graphic' });
    } else if (version === 1963 && code === 0x5f) {
      out.push({ code, abbr: '←', name: 'Left arrow (Implies/Replaced by)', char: '←', kind: 'graphic' });
    } else if (version === 1963 && code >= 0x60) {
      if (code === 0x7c) out.push({ code, abbr: 'ACK', name: 'Acknowledge', char: null, kind: 'control' });
      else if (code === 0x7d) out.push({ code, abbr: '', name: 'Unassigned control', char: null, kind: 'unassigned' });
      else if (code === 0x7e) out.push({ code, abbr: 'ESC', name: 'Escape', char: null, kind: 'control' });
      else out.push({ code, abbr: '', name: 'Unassigned', char: null, kind: 'unassigned' });
    } else {
      const ch = String.fromCharCode(code);
      out.push({ code, abbr: ch, name: graphicName(ch), char: ch, kind: 'graphic' });
    }
  }
  return out;
}

export const ASCII_1963: readonly AsciiEntry[] = build(1963);
export const ASCII_1967: readonly AsciiEntry[] = build(1967);

export function asciiTable(version: AsciiVersion = 1967): readonly AsciiEntry[] {
  return version === 1963 ? ASCII_1963 : ASCII_1967;
}

/** The chart entry for a code (0–127). */
export function asciiEntry(code: number, version: AsciiVersion = 1967): AsciiEntry {
  return asciiTable(version)[code & 0x7f];
}

/** Where a code sits on the 8 × 16 chart: column = b7 b6 b5, row = b4 b3 b2 b1; 'A' is 4/1. */
export function asciiCell(code: number): { column: number; row: number; label: string } {
  const column = (code >> 4) & 7;
  const row = code & 15;
  return { column, row, label: `${column}/${row}` };
}

/** The chart as printed: 16 rows (b4…b1 = 0…15) of 8 columns (b7 b6 b5 = 0…7). */
export function asciiChartRows(version: AsciiVersion = 1967): AsciiEntry[][] {
  const t = asciiTable(version);
  return Array.from({ length: 16 }, (_, row) => Array.from({ length: 8 }, (_, column) => t[column * 16 + row]));
}

/** The seven bits b1…b7, in the order a serial line sends them (b1 first). */
export function asciiBits(code: number): number[] {
  return bitsLsbFirst(code & 0x7f, 7);
}

/** The seven bits as the standard writes them, b7 first: 'R' → '1010010'. */
export function asciiBinary(code: number): string {
  return binary(code & 0x7f, 7);
}

/** The eighth (parity) bit for a 7-bit code. Even parity makes the count of ones even. */
export function asciiParityBit(code: number, parity: Exclude<AsciiParity, 'none'>): number {
  let ones = 0;
  for (let i = 0; i < 7; i++) ones += (code >> i) & 1;
  switch (parity) {
    case 'even':
      return ones % 2;
    case 'odd':
      return 1 - (ones % 2);
    case 'mark':
      return 1;
    case 'space':
      return 0;
  }
}

/** The 8-bit character with its parity bit in b8: 'C' (0x43) with even parity is 0xC3. */
export function withAsciiParity(code: number, parity: AsciiParity): number {
  const c = code & 0x7f;
  return parity === 'none' ? c : c | (asciiParityBit(c, parity) << 7);
}

/** True when an 8-bit character's b8 is right for the parity. */
export function checkAsciiParity(byte: number, parity: AsciiParity): boolean {
  if (parity === 'none') return true;
  return ((byte >> 7) & 1) === asciiParityBit(byte & 0x7f, parity);
}

const BY_CHAR = new Map<AsciiVersion, Map<string, number>>();

/** The code for one character in a version, or null; no folding (see encodeAscii for that). */
export function asciiCode(ch: string, version: AsciiVersion = 1967): number | null {
  let m = BY_CHAR.get(version);
  if (!m) {
    m = new Map();
    for (const e of asciiTable(version)) if (e.char !== null) m.set(e.char, e.code);
    BY_CHAR.set(version, m);
  }
  return m.get(ch) ?? null;
}

export interface AsciiOptions {
  version?: AsciiVersion;
  /** Add a parity bit as b8 (Model 33: 'even'). Default 'none'. */
  parity?: AsciiParity;
  /** 1963 only: send lower case as capitals ('fold', the default) or drop it. */
  lowercase?: 'fold' | 'drop';
  /** Sent in place of a character with no code (for example '?' or '\x1A', SUB). Default: drop it. */
  substitute?: string;
}

function codeForText(ch: string, o: Required<Omit<AsciiOptions, 'substitute'>>): number | null {
  const v = o.version;
  let c = ch;
  if (v === 1963) {
    if (c === '^') c = '↑';
    else if (c === '_') c = '←';
  }
  let code = asciiCode(c, v);
  if (code === null && v === 1963 && /[a-z]/.test(c) && o.lowercase === 'fold') code = asciiCode(c.toUpperCase(), v);
  if (code === null) {
    const plain = stripAccents(c);
    if (plain !== c && plain.length === 1) return codeForText(plain, o);
  }
  return code;
}

/**
 * Text into ASCII units: `code` '0x41', `bits` b1…b7 in sending order (and
 * the parity bit b8 last when parity is on), kind 'char' for graphics and
 * space, 'control' for controls and DEL.
 */
export function encodeAscii(text: string, opts: AsciiOptions = {}): Unit[] {
  const o = { version: opts.version ?? 1967, parity: opts.parity ?? 'none', lowercase: opts.lowercase ?? 'fold' } as const;
  const out: Unit[] = [];
  for (const ch of text) {
    let code = codeForText(ch, o);
    if (code === null && opts.substitute !== undefined) code = codeForText(opts.substitute, o);
    if (code === null) continue;
    const e = asciiEntry(code, o.version);
    const bits = asciiBits(code);
    if (o.parity !== 'none') bits.push(asciiParityBit(code, o.parity));
    out.push({ char: ch, code: hex(code), bits, kind: e.kind === 'graphic' || e.kind === 'space' ? 'char' : 'control' });
  }
  return out;
}

/** The bytes for text (7-bit codes, or 8-bit with parity in b8). */
export function asciiBytes(text: string, opts: AsciiOptions = {}): number[] {
  const parity = opts.parity ?? 'none';
  return encodeAscii(text, { ...opts, parity: 'none' }).map((u) => withAsciiParity(parseInt(u.code, 16), parity));
}

/**
 * Codes back to text. Numbers are 7-bit codes, or 8-bit characters when a
 * parity is given (checked; a failure reads as U+FFFD). Units are read from
 * their bits (b1 first) or their hex code.
 */
export function decodeAscii(input: Iterable<number | Unit>, opts: Pick<AsciiOptions, 'version' | 'parity'> = {}): string {
  const version = opts.version ?? 1967;
  const parity = opts.parity ?? 'none';
  let s = '';
  for (const u of input) {
    let byte: number;
    if (typeof u === 'number') byte = u;
    else if (u.bits && u.bits.length >= 7) byte = bitsToNumber(u.bits.slice(0, 8), true);
    else byte = parseInt(u.code, 16);
    if (parity !== 'none' && !checkAsciiParity(byte, parity)) {
      s += '\uFFFD';
      continue;
    }
    const e = asciiEntry(byte & 0x7f, version);
    if (e.kind === 'unassigned') s += e.code === 0x7d ? '' : '\uFFFD'; // 1963's unassigned control prints nothing
    else s += e.char ?? '';
  }
  return s;
}

// --- Eight-hole tape -----------------------------------------------------------------

/**
 * Eight-hole tape (ECMA-10, 1965, §2–3): "Track number one shall be the track
 * closest to the reference edge, so that the feed hole track lies between
 * tracks three and four"; "A 1 bit ... shall correspond to a hole"; tracks
 * 1–8 carry b1–b8 (b8 the parity bit); 25.4 mm wide, 2.54 mm pitch, code
 * holes 1.83 mm, feed holes 1.17 mm.
 */
export const TAPE8 = {
  channels: 8,
  /** The feed hole lies after this many code tracks. */
  feedAfter: 3,
  pitchMm: 2.54,
  widthMm: 25.4,
  codeHoleMm: 1.83,
  feedHoleMm: 1.17,
} as const;

/** The holes punched for an 8-bit character: index 0 is track 1 (b1). */
export function tapeHoles8(byte: number): boolean[] {
  return bitsLsbFirst(byte & 0xff, 8).map((b) => b === 1);
}

/** One row of eight-hole tape as text, track 1 on the left: 'A' (0x41, no parity) → 'o  ·   o '. */
export function tapeRow8(byte: number, glyphs: { hole?: string; blank?: string; feed?: string } = {}): string {
  const { hole = 'o', blank = ' ', feed = '·' } = glyphs;
  const h = tapeHoles8(byte).map((x) => (x ? hole : blank));
  return h.slice(0, TAPE8.feedAfter).join('') + feed + h.slice(TAPE8.feedAfter).join('');
}

// --- Codecs ---------------------------------------------------------------------------

export const ascii1963Codec: Codec = {
  name: 'ASCII (1963)',
  encode: (text) => encodeAscii(text, { version: 1963 }),
  decode: (units) => decodeAscii(units, { version: 1963 }),
};

export const ascii1967Codec: Codec = {
  name: 'ASCII (1967)',
  encode: (text) => encodeAscii(text, { version: 1967 }),
  decode: (units) => decodeAscii(units, { version: 1967 }),
};
