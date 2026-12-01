/**
 * The Model 33's typewheel, and what its typing unit does with each code.
 * Pure functions: no sim, no three.js.
 *
 * The typewheel is a cylinder with the 64 printing characters embossed on it
 * in 16 vertical rows of 4. Seen rolled out flat it is two fields of 8 rows,
 * clockwise and counterclockwise of the borderline that stands under the
 * printing area at rest. For each character the wheel is turned to its row
 * and lifted to its place in the row, and the hammer drives it against the
 * ribbon and paper (Bulletin 310B, 574-122-100TC §4.44–4.64):
 *
 *  - the no. 4 codebar picks the field: spacing, clockwise; marking, counterclockwise;
 *  - the no. 1, 2 and 3 codebars pick how far: row 1 + b1 + 2·b2 + 4·b3 (§4.55–4.57);
 *  - the no. 5 and 7 codebars pick the character in the row, from the top:
 *    both spacing the 1st, 7 marking the 2nd, 5 marking the 3rd, both marking the 4th (§4.61–4.64);
 *  - bit 6 plays no part in positioning; with bit 7 it decides whether a code
 *    prints at all: "the 6th and 7th pulses alike resulting in a control or
 *    nonprint character" (310B 574-100-101TC, §2.86).
 *
 * Checked against the Teletype "Model 33 Typewheel Code Chart" (321942, type
 * arrangement "PS", ASCII 66): e.g. A in the clockwise field, row 2, 2nd; H
 * counterclockwise, row 1, 2nd; 7 clockwise, row 8, 3rd; W clockwise, row 8, 4th.
 */
import { asciiEntry } from '../../codes/ascii';

export type TypewheelField = 'cw' | 'ccw';

export interface TypewheelSlot {
  /** Which way the wheel turns from its stop position. */
  field: TypewheelField;
  /** Rows of turn, 1–8, counted from the borderline between the fields. */
  row: number;
  /** The character in the row, 1–4 from the top: how far the wheel is lifted. */
  tier: number;
}

/** Where a code's character stands on the typewheel. Uses bits 1–5 and 7 (b6 is ignored, as on the machine). */
export function typewheelSlot(code: number): TypewheelSlot {
  const b = (n: number) => (code >> (n - 1)) & 1;
  return {
    field: b(4) ? 'ccw' : 'cw',
    row: 1 + b(1) + 2 * b(2) + 4 * b(3),
    tier: 1 + b(7) + 2 * b(5),
  };
}

/**
 * The wheel's turn for a slot, in rows: counterclockwise positive (seen from
 * above). The selected row is brought to the middle of the printing area,
 * half a row past the borderline.
 */
export function typewheelTurn(slot: TypewheelSlot): number {
  return (slot.field === 'ccw' ? 1 : -1) * (slot.row - 0.5);
}

/** The glyph a code prints with a typewheel for the 1963 code (↑ ←) or the 1967 one (^ _). Codes 0x20–0x5F. */
export function typewheelGlyph(code: number, ascii: 1963 | 1967 = 1963): string {
  // the wheel only knows bits 1–5 and 7: the character in column 4 or 5 if bit 7 is marking, 2 or 3 if not
  const printing = code & 0x40 ? 0x40 | (code & 0x1f) : 0x20 | (code & 0x1f);
  if (printing === 0x20) return ' ';
  return asciiEntry(printing, ascii).char ?? '?';
}

/** The whole wheel: for each field, rows 1–8, the four characters from the top. */
export function typewheelChart(ascii: 1963 | 1967 = 1963): Record<TypewheelField, string[][]> {
  const chart: Record<TypewheelField, string[][]> = {
    cw: Array.from({ length: 8 }, () => ['', '', '', '']),
    ccw: Array.from({ length: 8 }, () => ['', '', '', '']),
  };
  for (let code = 0x20; code < 0x60; code++) {
    const s = typewheelSlot(code);
    chart[s.field][s.row - 1][s.tier - 1] = code === 0x20 ? ' ' : typewheelGlyph(code, ascii);
  }
  return chart;
}

/** The code printed at a slot (0x20–0x5F). */
export function codeAtSlot(slot: TypewheelSlot): number {
  const low = (slot.row - 1) | (slot.field === 'ccw' ? 0x08 : 0);
  const b7 = (slot.tier - 1) & 1;
  const b5 = (slot.tier - 1) >> 1;
  return low | (b5 << 4) | (b7 ? 0x40 : 0x20);
}

export type PrinterActionKind =
  | 'print'
  | 'space'
  | 'cr'
  | 'lf'
  | 'bell'
  | 'wru'
  | 'reader-on'
  | 'reader-off'
  | 'punch-on'
  | 'punch-off'
  | 'none';

export interface PrinterAction {
  kind: PrinterActionKind;
  /** What prints (for 'print'). */
  ch?: string;
  /** Why nothing happens (for 'none'). */
  why?: string;
}

/**
 * What the typing unit does with a code. Seven bits; the eighth unit is
 * ignored. Printing characters (columns 2–5) print and space; SPACE spaces
 * without printing; every function suppresses both printing and spacing
 * (310B 574-100-101TC §4.01). The functions a standard set has: CR, LF and
 * the bell; WRU (who are you?) trips the answer-back; X-ON and X-OFF start
 * and stop the tape reader, TAPE and TAPE-off turn the punch on and off, on
 * sets with those automatic controls. Everything else with bits 6 and 7 alike
 * (the other controls, columns 6 and 7, RUB OUT) is a function the set does
 * not have: nothing prints and the head does not move.
 */
export function model33Action(code: number, ascii: 1963 | 1967 = 1963): PrinterAction {
  const c = code & 0x7f;
  const b6 = (c >> 5) & 1;
  const b7 = (c >> 6) & 1;
  if (b6 !== b7) {
    if (c === 0x20) return { kind: 'space' };
    return { kind: 'print', ch: typewheelGlyph(c, ascii) };
  }
  switch (c) {
    case 0x0d:
      return { kind: 'cr' };
    case 0x0a:
      return { kind: 'lf' };
    case 0x07:
      return { kind: 'bell' };
    case 0x05:
      return { kind: 'wru' };
    case 0x11:
      return { kind: 'reader-on' };
    case 0x13:
      return { kind: 'reader-off' };
    case 0x12:
      return { kind: 'punch-on' };
    case 0x14:
      return { kind: 'punch-off' };
    case 0x00:
      return { kind: 'none', why: 'blank (NUL): nothing prints, nothing moves' };
    case 0x7f:
      return { kind: 'none', why: 'RUB OUT: nothing prints, nothing moves' };
  }
  if (c >= 0x60) return { kind: 'none', why: 'columns 6 and 7: bits 6 and 7 alike, so no printing' };
  return { kind: 'none', why: 'a control this set has no function for' };
}

/** A code's short name as people wrote it on the Model 33: 'A', 'SP', 'CR', 'LF', 'BELL', 'RUB OUT', 'X-ON'. */
export function model33Name(code: number, ascii: 1963 | 1967 = 1963): string {
  const c = code & 0x7f;
  const special: Record<number, string> = {
    0x00: 'NUL',
    0x05: 'WRU',
    0x07: 'BELL',
    0x0a: 'LF',
    0x0d: 'CR',
    0x11: 'X-ON',
    0x12: 'TAPE',
    0x13: 'X-OFF',
    0x14: 'TAPE OFF',
    0x20: 'SP',
    0x7f: 'RUB OUT',
  };
  if (special[c] !== undefined) return special[c];
  if (ascii === 1963 && c === 0x7d) return 'ALT MODE';
  const e = asciiEntry(c, ascii);
  if (e.kind === 'graphic') return e.char ?? e.abbr;
  return e.abbr || `0x${c.toString(16).toUpperCase().padStart(2, '0')}`;
}
