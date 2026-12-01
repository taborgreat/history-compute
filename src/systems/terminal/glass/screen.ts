/**
 * A glass terminal's screen memory: what it holds is character CODES (and,
 * on a VT100 with the Advanced Video Option, four attribute bits each), not
 * dots. The video circuit reads them sixty times a second and the character
 * ROM (the glyphs part) turns each code into its dots as the beam crosses the
 * cell. Headless.
 *
 * The codes stored are ROM codes: printable ASCII as itself, and the VT100's
 * line-drawing pieces at 0–31 (where the special graphics set puts them: the
 * character 0x6C, 'l', arrives in that set as ROM code 0x0D, ┌).
 */
import { ROM_SPECIAL_GRAPHICS, VT52_GRAPHICS, type LineSize, type RomTextRow } from '../../../parts/glyphs/rom';

/** Character attributes (VT100 with the AVO): SGR 1, 4, 5, 7. */
export const ATTR = { bold: 1, underline: 2, blink: 4, reverse: 8 } as const;

export const SPACE = 0x20;

const SPECIAL_BY_CODE = new Map<number, string>([...ROM_SPECIAL_GRAPHICS].map(([ch, code]) => [code, ch]));
const VT52_BY_CODE = new Map<number, string>([...VT52_GRAPHICS].map(([ch, code]) => [code, ch]));

/** The text a ROM code reads as (the special graphics as their characters: ┌ ─ ° ≤ £ …; ROM codes with no picture as a space). */
export function romCodeText(code: number): string {
  if (code >= 0x20 && code < 0x7f) return String.fromCharCode(code);
  return SPECIAL_BY_CODE.get(code) ?? ' ';
}

/** The same in the VT52's ROM, whose codes 0–31 are its own graphics set (█ ¹ ° → ↓, the bars, the subscripts, ¶). */
export function vt52CodeText(code: number): string {
  if (code >= 0x20 && code < 0x7f) return String.fromCharCode(code);
  return VT52_BY_CODE.get(code) ?? ' ';
}

export function attrNames(a: number): string {
  const out: string[] = [];
  if (a & ATTR.bold) out.push('bold');
  if (a & ATTR.underline) out.push('underline');
  if (a & ATTR.blink) out.push('blink');
  if (a & ATTR.reverse) out.push('reverse');
  return out.length ? out.join(', ') : 'none';
}

export class GlassScreen {
  readonly codes: Uint8Array;
  readonly attrs: Uint8Array;
  readonly sizes: LineSize[];
  /** Bumped on every change: views redraw when it moves. */
  version = 0;
  /** How a ROM code reads as text: the VT100 ROM's (romCodeText), or the VT52's (vt52CodeText), set by the terminal. */
  textOf: (code: number) => string = romCodeText;

  constructor(
    readonly rows: number,
    readonly columns: number,
  ) {
    this.codes = new Uint8Array(rows * columns).fill(SPACE);
    this.attrs = new Uint8Array(rows * columns);
    this.sizes = Array.from({ length: rows }, () => 'normal' as LineSize);
  }

  /** Columns a row can show (half on a double-width or double-height line). */
  width(r: number): number {
    return this.sizes[r] === 'normal' ? this.columns : this.columns >> 1;
  }

  code(r: number, c: number): number {
    return this.codes[r * this.columns + c];
  }

  attr(r: number, c: number): number {
    return this.attrs[r * this.columns + c];
  }

  put(r: number, c: number, code: number, attr = 0): void {
    if (r < 0 || r >= this.rows || c < 0 || c >= this.columns) return;
    const i = r * this.columns + c;
    this.codes[i] = code & 0x7f;
    this.attrs[i] = attr;
    this.version++;
  }

  /** Blank cells c0..c1-1 of row r (erased cells lose their attributes). */
  erase(r: number, c0: number, c1: number): void {
    if (r < 0 || r >= this.rows) return;
    const a = Math.max(0, c0);
    const b = Math.min(this.columns, c1);
    if (b <= a) return;
    this.codes.fill(SPACE, r * this.columns + a, r * this.columns + b);
    this.attrs.fill(0, r * this.columns + a, r * this.columns + b);
    this.version++;
  }

  /** Blank a whole row and make it single width. */
  eraseRow(r: number): void {
    this.erase(r, 0, this.columns);
    if (r >= 0 && r < this.rows) this.sizes[r] = 'normal';
  }

  clear(): void {
    this.codes.fill(SPACE);
    this.attrs.fill(0);
    this.sizes.fill('normal');
    this.version++;
  }

  /** Rows top..bottom (inclusive) move up one; the bottom one comes in blank. */
  scrollUp(top: number, bottom: number): void {
    const w = this.columns;
    this.codes.copyWithin(top * w, (top + 1) * w, (bottom + 1) * w);
    this.attrs.copyWithin(top * w, (top + 1) * w, (bottom + 1) * w);
    for (let r = top; r < bottom; r++) this.sizes[r] = this.sizes[r + 1];
    this.codes.fill(SPACE, bottom * w, (bottom + 1) * w);
    this.attrs.fill(0, bottom * w, (bottom + 1) * w);
    this.sizes[bottom] = 'normal';
    this.version++;
  }

  /** Rows top..bottom move down one; the top one comes in blank. */
  scrollDown(top: number, bottom: number): void {
    const w = this.columns;
    this.codes.copyWithin((top + 1) * w, top * w, bottom * w);
    this.attrs.copyWithin((top + 1) * w, top * w, bottom * w);
    for (let r = bottom; r > top; r--) this.sizes[r] = this.sizes[r - 1];
    this.codes.fill(SPACE, top * w, (top + 1) * w);
    this.attrs.fill(0, top * w, (top + 1) * w);
    this.sizes[top] = 'normal';
    this.version++;
  }

  setSize(r: number, size: LineSize): void {
    if (r < 0 || r >= this.rows || this.sizes[r] === size) return;
    this.sizes[r] = size;
    // a line made double loses whatever was in its right half
    if (size !== 'normal') this.erase(r, this.columns >> 1, this.columns);
    this.version++;
  }

  /** The text of a row as shown (trailing spaces trimmed; a double row has half the cells). */
  rowText(r: number): string {
    let s = '';
    const n = this.width(r);
    for (let c = 0; c < n; c++) s += this.textOf(this.code(r, c));
    return s.replace(/\s+$/, '');
  }

  /** The whole screen as text, one line per row. */
  text(): string {
    return Array.from({ length: this.rows }, (_, r) => this.rowText(r)).join('\n');
  }

  /** Where `text` is on the screen (first match, row and column), or null. */
  find(text: string): { row: number; col: number } | null {
    for (let r = 0; r < this.rows; r++) {
      const line = this.rowText(r);
      const i = line.indexOf(text);
      // a column is a character, however many UTF-16 units it takes (the VT52's bars at scans 1–6 take two)
      if (i >= 0) return { row: r, col: [...line.slice(0, i)].length };
    }
    return null;
  }

  /** The rows as the character ROM reads them (codes and line sizes). */
  romRows(): RomTextRow[] {
    return Array.from({ length: this.rows }, (_, r) => ({
      codes: Array.from(this.codes.subarray(r * this.columns, (r + 1) * this.columns)),
      size: this.sizes[r],
    }));
  }
}
