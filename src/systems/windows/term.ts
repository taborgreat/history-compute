/**
 * The Sun's terminal emulator: what a shell window and the console showed.
 * It "emulates a standard ANSI X3.64 terminal ... The Sun terminal emulator
 * and the VT100 are not compatible in any true sense" (console(4S), SunOS
 * 3.2, 1986), so it has its own short list, all of it here:
 *
 *   BEL BS TAB LF CR, and FF (^L) to clear the screen (the termcap's cl)
 *   ESC [ # @  ICH  insert blanks        ESC [ # A/B/C/D  cursor up, down, right, left
 *   ESC [ # E  CNL  down to column 1     ESC [ # ; # H or f  CUP/HVP: to line #, column #
 *   ESC [ J    ED   erase to the end of the screen   ESC [ K  EL  to the end of the line
 *   ESC [ # L  IL   insert lines         ESC [ # M  DL  delete lines     ESC [ # P  DCH
 *   ESC [ # m  SGR  0 normal, 7 reversed (the only two renditions)
 *   ESC [ p / q    black on white / white on black;  ESC [ # r  lines to scroll (0: wrap to the top);  ESC [ s  reset
 *
 * The characters are kept in a character memory (I1's GlassScreen: codes and
 * attributes), and every change is drawn as rasterops: a run of letters one
 * pr_text into the bit map, a scroll one rop moving the lines up and one
 * clearing the new line, the cursor a block inverted in place. A terminal
 * draws either straight into the screen (the console, before the window
 * system starts) or into a window's picture, which the window system then
 * copies to the screen.
 */
import { Emitter } from '../../core/emitter';
import type { Bitmap, Rect } from '../../parts/glyphs/bitmap';
import { GlassScreen } from '../terminal/glass/screen';
import { cellRop, type FixedFont } from './fonts';
import { PIX_CLR, PIX_DST, PIX_NOT, PIX_SET, PIX_SRC, type RasterQueue, type RopPurpose } from './raster';

const ESC = 0x1b;
const REVERSE = 8;

/** Where a terminal draws, and who to tell. */
export interface TermTarget {
  /** The bit map its cells are in, and where the first cell's top left is. */
  bitmap: Bitmap;
  x: number;
  y: number;
  /** The bit map's name, for the rop log. */
  name: string;
  /** Something in the bit map changed (copy it to the screen); not called while the terminal is hidden. */
  changed?(r: Rect, purpose: RopPurpose): void;
}

/** What it did with a character or a whole sequence (for the Wire lens and the Inside card). */
export interface TermAct {
  bytes: string;
  name: string;
  meaning: string;
  row: number;
  col: number;
}

export class SunTerm {
  readonly grid: GlassScreen;
  row = 0;
  col = 0;
  /** The next character goes on a new line (it was put in the last column). */
  private wrapNext = false;
  attr = 0;
  /** White on black (ESC [ q). */
  inverse = false;
  /** Lines a scroll moves (ESC [ # r; 0: the cursor wraps to the top instead). */
  scrollBy = 1;
  /** Drawing: off while the screen belongs to something else (the console under the window system). */
  visible = true;
  readonly acted = new Emitter<TermAct>();
  readonly bell = new Emitter<void>();
  readonly changed = new Emitter<void>();
  /** Bytes taken in. */
  received = 0;
  private st: 'ground' | 'esc' | 'csi' = 'ground';
  private params = '';
  private run: { row: number; col: number; text: string; attr: number } | null = null;
  private cursorAt: { row: number; col: number } | null = null;
  /** Show the cursor (off for a window without the keyboard, as the bench draws it). */
  cursorOn = true;

  constructor(
    readonly queue: RasterQueue,
    readonly font: FixedFont,
    readonly rows: number,
    readonly cols: number,
    public target: TermTarget,
  ) {
    this.grid = new GlassScreen(rows, cols);
  }

  /** The area of the cells, in the target's bit map. */
  get area(): Rect {
    return { x: this.target.x, y: this.target.y, w: this.cols * this.font.cellW, h: this.rows * this.font.cellH };
  }

  /** The text on the screen (for tests and the mission). */
  text(): string {
    return this.grid.text();
  }

  // ---- input ---------------------------------------------------------------------------------------------------------------------
  /** Take bytes from the computer. */
  write(data: string): void {
    this.hideCursor();
    for (let i = 0; i < data.length; i++) this.feed(data.charCodeAt(i) & 0x7f);
    this.flushRun();
    this.received += data.length;
    this.showCursor();
    this.changed.emit();
  }

  private feed(b: number): void {
    if (this.st === 'esc') {
      if (b === 0x5b) {
        this.st = 'csi';
        this.params = '';
      } else {
        this.st = 'ground';
        this.act(`ESC ${String.fromCharCode(b)}`, 'ignored', 'not a sequence the Sun knows');
      }
      return;
    }
    if (this.st === 'csi') {
      if ((b >= 0x30 && b <= 0x39) || b === 0x3b) {
        this.params += String.fromCharCode(b);
        return;
      }
      this.st = 'ground';
      this.flushRun();
      this.csi(String.fromCharCode(b));
      return;
    }
    if (b >= 0x20 && b < 0x7f) {
      this.print(b);
      return;
    }
    this.flushRun();
    switch (b) {
      case 0x07:
        this.bell.emit();
        return this.act('BEL', 'BEL', 'the bell');
      case 0x08:
        this.wrapNext = false;
        if (this.col > 0) this.col--;
        return this.act('BS', 'BS', 'back one column');
      case 0x09: {
        this.wrapNext = false;
        this.col = Math.min(this.cols - 1, (Math.floor(this.col / 8) + 1) * 8);
        return this.act('TAB', 'TAB', `to column ${this.col + 1}`);
      }
      case 0x0a:
        this.lineFeed();
        return this.act('LF', 'LF', 'down a line');
      case 0x0c:
        this.clearAll();
        return this.act('FF', 'FF', 'clear the screen');
      case 0x0d:
        this.wrapNext = false;
        this.col = 0;
        return this.act('CR', 'CR', 'to column 1');
      case ESC:
        this.st = 'esc';
        return;
      default:
        return;
    }
  }

  private act(bytes: string, name: string, meaning: string): void {
    this.acted.emit({ bytes, name, meaning, row: this.row, col: this.col });
  }

  private print(b: number): void {
    if (this.wrapNext) {
      this.flushRun();
      this.wrapNext = false;
      this.col = 0;
      this.lineFeed();
    }
    const a = this.attr ^ (this.inverse ? REVERSE : 0);
    this.grid.put(this.row, this.col, b, a);
    if (!this.run || this.run.row !== this.row || this.run.col + this.run.text.length !== this.col || this.run.attr !== a) {
      this.flushRun();
      this.run = { row: this.row, col: this.col, text: '', attr: a };
    }
    this.run.text += String.fromCharCode(b);
    if (this.col === this.cols - 1) this.wrapNext = true;
    else this.col++;
  }

  private num(i: number, def: number): number {
    const v = this.params.split(';')[i];
    const n = v === undefined || v === '' ? def : Number(v);
    return Number.isFinite(n) ? n : def;
  }

  private csi(f: string): void {
    const seq = `ESC [ ${this.params ? this.params.split('').join(' ') + ' ' : ''}${f}`;
    const n = Math.max(1, this.num(0, 1));
    this.wrapNext = false;
    switch (f) {
      case '@': {
        const k = Math.min(n, this.cols - this.col);
        const row = this.rowCodes(this.row);
        row.splice(this.col, 0, ...Array.from({ length: k }, () => ({ code: 0x20, attr: 0 })));
        this.setRow(this.row, row.slice(0, this.cols));
        this.drawCells(this.row, this.col, this.cols);
        return this.act(seq, 'ICH', `insert ${k} blank${k === 1 ? '' : 's'}`);
      }
      case 'A':
        this.row = Math.max(0, this.row - n);
        return this.act(seq, 'CUU', `up ${n}`);
      case 'B':
        this.row = Math.min(this.rows - 1, this.row + n);
        return this.act(seq, 'CUD', `down ${n}`);
      case 'C':
        this.col = Math.min(this.cols - 1, this.col + n);
        return this.act(seq, 'CUF', `right ${n}`);
      case 'D':
        this.col = Math.max(0, this.col - n);
        return this.act(seq, 'CUB', `left ${n}`);
      case 'E':
        this.row = Math.min(this.rows - 1, this.row + n);
        this.col = 0;
        return this.act(seq, 'CNL', `down ${n}, to column 1`);
      case 'H':
      case 'f':
        this.row = Math.max(0, Math.min(this.rows - 1, this.num(0, 1) - 1));
        this.col = Math.max(0, Math.min(this.cols - 1, this.num(1, 1) - 1));
        return this.act(seq, f === 'H' ? 'CUP' : 'HVP', `to line ${this.row + 1}, column ${this.col + 1}`);
      case 'J':
        this.grid.erase(this.row, this.col, this.cols);
        for (let r = this.row + 1; r < this.rows; r++) this.grid.eraseRow(r);
        this.clearCells(this.row, this.col, this.cols);
        if (this.row + 1 < this.rows) this.clearRows(this.row + 1, this.rows);
        return this.act(seq, 'ED', 'erase to the end of the screen');
      case 'K':
        this.grid.erase(this.row, this.col, this.cols);
        this.clearCells(this.row, this.col, this.cols);
        return this.act(seq, 'EL', 'erase to the end of the line');
      case 'L':
        this.insertLines(this.row, Math.min(n, this.rows - this.row));
        return this.act(seq, 'IL', `insert ${n} line${n === 1 ? '' : 's'}`);
      case 'M':
        this.deleteLines(this.row, Math.min(n, this.rows - this.row));
        return this.act(seq, 'DL', `delete ${n} line${n === 1 ? '' : 's'}`);
      case 'P': {
        const row = this.rowCodes(this.row);
        row.splice(this.col, Math.min(n, this.cols - this.col));
        while (row.length < this.cols) row.push({ code: 0x20, attr: 0 });
        this.setRow(this.row, row);
        this.drawCells(this.row, this.col, this.cols);
        return this.act(seq, 'DCH', `delete ${n} character${n === 1 ? '' : 's'}`);
      }
      case 'm': {
        const v = this.num(0, 0);
        if (v === 7) this.attr = REVERSE;
        else if (v === 0) this.attr = 0;
        return this.act(seq, 'SGR', v === 7 ? 'reversed' : v === 0 ? 'normal' : `rendition ${v} (not on a Sun)`);
      }
      case 'p':
        this.inverse = false;
        this.redraw();
        return this.act(seq, 'black on white', 'black letters on white');
      case 'q':
        this.inverse = true;
        this.redraw();
        return this.act(seq, 'white on black', 'white letters on black');
      case 'r':
        this.scrollBy = Math.max(0, this.num(0, 1));
        return this.act(seq, 'scroll', this.scrollBy ? `scroll ${this.scrollBy} line${this.scrollBy === 1 ? '' : 's'} at a time` : 'wrap to the top instead of scrolling');
      case 's':
        this.reset();
        return this.act(seq, 'reset', 'reset the terminal');
      default:
        return this.act(seq, 'ignored', 'not a sequence the Sun knows');
    }
  }

  // ---- the character memory's rows ------------------------------------------------------------------------------------------
  private rowCodes(r: number): { code: number; attr: number }[] {
    return Array.from({ length: this.cols }, (_, c) => ({ code: this.grid.code(r, c), attr: this.grid.attr(r, c) }));
  }

  private setRow(r: number, cells: { code: number; attr: number }[]): void {
    for (let c = 0; c < this.cols; c++) this.grid.put(r, c, cells[c]?.code ?? 0x20, cells[c]?.attr ?? 0);
  }

  private lineFeed(): void {
    if (this.row < this.rows - 1) {
      this.row++;
      return;
    }
    if (this.scrollBy === 0) {
      // wrap mode: back to the top line, which is cleared
      this.row = 0;
      this.grid.eraseRow(0);
      this.clearRows(0, 1);
      return;
    }
    this.scroll(Math.min(this.scrollBy, this.rows));
  }

  /** Every line up `n`: one rop moves them, one clears the lines that come in. */
  private scroll(n: number): void {
    for (let k = 0; k < n; k++) this.grid.scrollUp(0, this.rows - 1);
    // the cursor stays on the last line, now blank
    this.row = this.rows - 1;
    if (!this.visible) return;
    const f = this.font;
    const t = this.target;
    const a = this.area;
    const keep = (this.rows - n) * f.cellH;
    if (keep > 0) this.queue.rop({ op: PIX_SRC, source: t.bitmap, sx: a.x, sy: a.y + n * f.cellH, dest: t.bitmap, dx: a.x, dy: a.y, w: a.w, h: keep, purpose: 'scroll', label: `scroll up ${n} line${n === 1 ? '' : 's'}`, from: t.name, to: t.name });
    this.queue.rop({ op: this.inverse ? PIX_SET : PIX_CLR, dest: t.bitmap, dx: a.x, dy: a.y + keep, w: a.w, h: n * f.cellH, purpose: 'clear', label: 'the new line, cleared', from: 'none', to: t.name });
    t.changed?.(a, 'scroll');
  }

  private insertLines(at: number, n: number): void {
    for (let k = 0; k < n; k++) this.grid.scrollDown(at, this.rows - 1);
    this.redrawRows(at, this.rows);
  }

  private deleteLines(at: number, n: number): void {
    for (let k = 0; k < n; k++) this.grid.scrollUp(at, this.rows - 1);
    this.redrawRows(at, this.rows);
  }

  // ---- drawing ---------------------------------------------------------------------------------------------------------------------
  private flushRun(): void {
    const r = this.run;
    this.run = null;
    if (!r || !r.text.length || !this.visible) return;
    this.drawText(r.row, r.col, r.text, r.attr);
  }

  private drawText(row: number, col: number, text: string, attr: number): void {
    const f = this.font;
    const t = this.target;
    const x = t.x + col * f.cellW;
    const y = t.y + row * f.cellH;
    const glyphs = Array.from(text, (ch, i) => cellRop(f, ch.charCodeAt(0), x + i * f.cellW, y));
    const area = { x, y, w: text.length * f.cellW, h: f.cellH };
    this.queue.text({ op: attr & REVERSE ? PIX_NOT(PIX_SRC) : PIX_SRC, dest: t.bitmap, font: f.strike, glyphs, area, label: `the text "${text.length > 40 ? text.slice(0, 39) + '…' : text}"`, to: t.name });
    t.changed?.(area, 'show');
  }

  /** Redraw cells c0..c1-1 of a row from the character memory. */
  private drawCells(row: number, c0: number, c1: number): void {
    if (!this.visible) return;
    let c = c0;
    while (c < c1) {
      const a = this.grid.attr(row, c);
      let s = '';
      const start = c;
      while (c < c1 && this.grid.attr(row, c) === a) s += String.fromCharCode(this.grid.code(row, c++) || 0x20);
      this.drawText(row, start, s, a);
    }
  }

  private clearCells(row: number, c0: number, c1: number): void {
    if (!this.visible || c1 <= c0) return;
    const f = this.font;
    const t = this.target;
    const r = { x: t.x + c0 * f.cellW, y: t.y + row * f.cellH, w: (c1 - c0) * f.cellW, h: f.cellH };
    this.queue.rop({ op: this.inverse ? PIX_SET : PIX_CLR, dest: t.bitmap, dx: r.x, dy: r.y, w: r.w, h: r.h, purpose: 'clear', label: 'erase', from: 'none', to: t.name });
    t.changed?.(r, 'show');
  }

  private clearRows(r0: number, r1: number): void {
    if (!this.visible || r1 <= r0) return;
    const f = this.font;
    const t = this.target;
    const a = this.area;
    const r = { x: a.x, y: t.y + r0 * f.cellH, w: a.w, h: (r1 - r0) * f.cellH };
    this.queue.rop({ op: this.inverse ? PIX_SET : PIX_CLR, dest: t.bitmap, dx: r.x, dy: r.y, w: r.w, h: r.h, purpose: 'clear', label: 'erase lines', from: 'none', to: t.name });
    t.changed?.(r, 'show');
  }

  private redrawRows(r0: number, r1: number): void {
    for (let r = r0; r < r1; r++) {
      const text = this.grid.rowText(r);
      this.clearRows(r, r + 1);
      if (text.length) this.drawCells(r, 0, text.length);
    }
  }

  /** Clear everything and go home (FF). */
  clearAll(): void {
    this.grid.clear();
    this.row = 0;
    this.col = 0;
    this.wrapNext = false;
    this.clearRows(0, this.rows);
  }

  /** Draw everything again from the character memory (the console coming back after the window system). */
  redraw(): void {
    if (!this.visible) return;
    this.hideCursor();
    this.cursorAt = null;
    this.redrawRows(0, this.rows);
    this.showCursor();
  }

  reset(): void {
    this.attr = 0;
    this.inverse = false;
    this.scrollBy = 1;
    this.clearAll();
  }

  // ---- the cursor: a block, inverted in place -------------------------------------------------------------------------------
  private invertCell(row: number, col: number): void {
    const f = this.font;
    const t = this.target;
    const r = { x: t.x + col * f.cellW, y: t.y + row * f.cellH, w: f.cellW, h: f.cellH };
    this.queue.rop({ op: PIX_NOT(PIX_DST), dest: t.bitmap, dx: r.x, dy: r.y, w: r.w, h: r.h, purpose: 'cursor', label: 'the cursor', from: 'none', to: t.name });
    t.changed?.(r, 'show');
  }

  hideCursor(): void {
    if (!this.cursorAt) return;
    if (this.visible) this.invertCell(this.cursorAt.row, this.cursorAt.col);
    this.cursorAt = null;
  }

  showCursor(): void {
    if (this.cursorAt || !this.visible || !this.cursorOn) return;
    this.cursorAt = { row: this.row, col: Math.min(this.col, this.cols - 1) };
    this.invertCell(this.cursorAt.row, this.cursorAt.col);
  }

  /** Turn the cursor on or off (a window that has, or loses, the keyboard). */
  setCursor(on: boolean): void {
    if (on === this.cursorOn) return;
    this.cursorOn = on;
    if (on) this.showCursor();
    else this.hideCursor();
  }

  /** Stop drawing (the screen is someone else's) or start again, drawing everything. */
  setVisible(on: boolean): void {
    if (on === this.visible) return;
    if (!on) {
      this.cursorAt = null;
      this.visible = false;
      return;
    }
    this.visible = true;
    this.clearRows(0, this.rows);
    this.redraw();
  }
}
