/**
 * The Alto's BITBLT instruction, as its table describes it (Xerox PARC; Dan
 * Ingalls's design of October–November 1975, "grew out of discussions among
 * Larry Tesler, Bob Sproull, Diana Merry and me"; microcoded in the Alto's
 * emulator, opcode 61024B: Alto Hardware Manual, May 1979, §3).
 *
 * A program fills in a sixteen-word BBTable and executes BITBLT:
 *
 *   word 0  FUNCTION   bits 12–13 the source type, bits 14–15 the operation
 *                      (Alto bits are numbered from 0 at the top, so these are
 *                      the low four: function = 4 × source type + operation)
 *   word 1  unused
 *   2, 3    DBCA, DBMR the destination bit map: its address, its words per scan line
 *   4–7     DLX, DTY, DW, DH   the destination rectangle, in dots
 *   8, 9    SBCA, SBMR the source bit map
 *   10, 11  SLX, STY   the source rectangle's top left
 *   12–15   Gray0–Gray3  a halftone pattern, one word per scan line
 *
 * Operations (HW79): 0 Replace (destination ← source), 1 Paint (source OR
 * destination), 2 Invert (source XOR destination), 3 Erase ((NOT source) AND
 * destination). Source types: 0 a block of a bit map, 1 its complement, 2 the
 * block AND the gray, 3 the gray alone.
 *
 * "It is permissible for the source and destination blocks to overlap...
 * BITBLT will move words in the order required for the correct results"
 * (HW79): moving a block down the screen it starts at the bottom scan line
 * and works up; moving it right along the same lines, from the right. The
 * instruction could be interrupted at the end of any scan line and resumed:
 * `AltoBitBlt.step(n)` does n scan lines.
 *
 * Here it works on the glyphs part's Bitmap (16-bit words, the leftmost dot in
 * the top bit, rows padded to whole words: the Alto's layout), a word at a
 * time: the source dots for each destination word are shifted into line and
 * merged under a mask at the rectangle's ragged ends, as the microcode did.
 * Two conveniences the Alto did not have: rectangles are clipped to both bit
 * maps (a dot read from outside the source reads 0, the glyphs part's rule),
 * and the gray word for a scan line is chosen by that line's number in the
 * destination (Gray[(DTY + line) mod 4]), so a pattern laid down in pieces
 * lines up. Headless: no DOM.
 */
import type { Bitmap, BltOp, Rect } from './bitmap';

export type AltoOperation = 'replace' | 'paint' | 'invert' | 'erase';
export type AltoSourceType = 'block' | 'complement' | 'and-gray' | 'gray';

/** In the order of their codes: Replace 0, Paint 1, Invert 2, Erase 3. */
export const ALTO_OPERATIONS: readonly AltoOperation[] = ['replace', 'paint', 'invert', 'erase'];
/** In the order of their codes: block 0, complement 1, block AND gray 2, gray 3. */
export const ALTO_SOURCE_TYPES: readonly AltoSourceType[] = ['block', 'complement', 'and-gray', 'gray'];

/** The glyphs part's names for the same four rules: copy is Replace, or is Paint, xor is Invert, bic is Erase. */
export function altoOperation(op: BltOp): AltoOperation {
  return op === 'copy' ? 'replace' : op === 'or' ? 'paint' : op === 'xor' ? 'invert' : 'erase';
}

/** The BBTable's FUNCTION word: 4 × source type + operation. */
export function bltFunction(operation: AltoOperation, sourceType: AltoSourceType = 'block'): number {
  return ALTO_SOURCE_TYPES.indexOf(sourceType) * 4 + ALTO_OPERATIONS.indexOf(operation);
}

/** A FUNCTION word taken apart. */
export function describeFunction(f: number): { operation: AltoOperation; sourceType: AltoSourceType } {
  return { operation: ALTO_OPERATIONS[f & 3], sourceType: ALTO_SOURCE_TYPES[(f >> 2) & 3] };
}

/** The four gray words: a solid black, a 50% checkerboard, white. */
export const GRAY_BLACK: readonly [number, number, number, number] = [0xffff, 0xffff, 0xffff, 0xffff];
export const GRAY_HALF: readonly [number, number, number, number] = [0xaaaa, 0x5555, 0xaaaa, 0x5555];
export const GRAY_WHITE: readonly [number, number, number, number] = [0, 0, 0, 0];

export interface BBTable {
  operation: AltoOperation;
  sourceType?: AltoSourceType;
  /** DBCA and DBMR: the destination bit map (its words per scan line is DBMR). */
  dest: Bitmap;
  /** DLX, DTY, DW, DH: the destination rectangle, in dots. */
  dlx: number;
  dty: number;
  dw: number;
  dh: number;
  /** SBCA and SBMR: the source bit map (not read for the gray source type). */
  source?: Bitmap | null;
  /** SLX, STY: the source rectangle's top left. */
  slx?: number;
  sty?: number;
  /** Gray0–Gray3: one word per scan line, repeating every four lines. */
  gray?: readonly number[];
}

export interface BltWork {
  /** Scan lines done. */
  lines: number;
  /** Destination words stored. */
  words: number;
  /** Destination dots that changed. */
  changed: number;
}

/** The order the instruction takes: down the scan lines or up, along them to the right or to the left. */
export interface BltOrder {
  vertical: 'down' | 'up';
  horizontal: 'right' | 'left';
}

function popcount16(v: number): number {
  v = v - ((v >> 1) & 0x5555);
  v = (v & 0x3333) + ((v >> 2) & 0x3333);
  v = (v + (v >> 4)) & 0x0f0f;
  return (v + (v >> 8)) & 0x1f;
}

/** Sixteen dots of a scan line from bit position x on (dots outside 0…width−1 read 0). */
function sixteenAt(b: Bitmap, y: number, x: number): number {
  if (y < 0 || y >= b.height) return 0;
  const row = y * b.rowWords;
  const word = (c: number): number => (c < 0 || c >= b.rowWords ? 0 : b.words[row + c]);
  const c = Math.floor(x / 16);
  const s = x - c * 16;
  let v = s === 0 ? word(c) : ((word(c) << s) | (word(c + 1) >>> (16 - s))) & 0xffff;
  // dots past the picture's width (the padding of its last word), or before 0, read 0
  if (x < 0) v &= 0xffff >>> Math.min(16, -x);
  const past = x + 16 - b.width;
  if (past > 0) v &= past >= 16 ? 0 : (0xffff << past) & 0xffff;
  return v;
}

/**
 * One BITBLT, ready to run: clipped, its order chosen, its scan lines done one
 * at a time by `step` (the Alto's could be interrupted between any two) or all
 * at once by `run`.
 */
export class AltoBitBlt {
  readonly table: Readonly<BBTable>;
  /** The FUNCTION word. */
  readonly fn: number;
  /** The destination rectangle after clipping (empty when nothing is left). */
  readonly dst: Rect;
  /** The source rectangle that goes with it (the gray source type has none). */
  readonly src: Rect | null;
  readonly order: BltOrder;
  /** Work done so far. */
  readonly work: BltWork = { lines: 0, words: 0, changed: 0 };
  /** Words a scan line touches. */
  readonly wordsPerLine: number;
  private next = 0;
  private readonly line: Uint16Array;

  constructor(t: BBTable) {
    this.table = { ...t };
    const st = t.sourceType ?? 'block';
    this.fn = bltFunction(t.operation, st);
    const usesSource = st !== 'gray';
    if (usesSource && !t.source) throw new Error('BITBLT: this source type needs a source bit map');
    const slx = t.slx ?? 0;
    const sty = t.sty ?? 0;
    // clip to the destination, carrying the source along
    let x0 = Math.max(0, Math.floor(t.dlx));
    let y0 = Math.max(0, Math.floor(t.dty));
    const x1 = Math.min(t.dest.width, Math.floor(t.dlx + t.dw));
    const y1 = Math.min(t.dest.height, Math.floor(t.dty + t.dh));
    const w = Math.max(0, x1 - x0);
    const h = Math.max(0, y1 - y0);
    this.dst = { x: x0, y: y0, w, h };
    this.src = usesSource ? { x: slx + (x0 - t.dlx), y: sty + (y0 - t.dty), w, h } : null;
    // the order: overlapping blocks in one bit map are moved so nothing is read after it is overwritten
    const same = usesSource && t.source === t.dest;
    const down = !(same && this.src && this.src.y < this.dst.y);
    const right = !(same && this.src && this.src.y === this.dst.y && this.src.x < this.dst.x);
    this.order = { vertical: down ? 'down' : 'up', horizontal: right ? 'right' : 'left' };
    x0 = this.dst.x;
    y0 = this.dst.y;
    this.wordsPerLine = w > 0 ? Math.floor((x0 + w - 1) / 16) - Math.floor(x0 / 16) + 1 : 0;
    this.line = new Uint16Array(Math.max(1, this.wordsPerLine));
  }

  /** Scan lines in the rectangle. */
  get lines(): number {
    return this.dst.h;
  }

  get done(): boolean {
    return this.next >= this.dst.h;
  }

  /** The scan lines done so far, as rows of the destination (the band the copy has reached). */
  doneRows(): { from: number; to: number } | null {
    if (!this.next) return null;
    return this.order.vertical === 'down' ? { from: this.dst.y, to: this.dst.y + this.next } : { from: this.dst.y + this.dst.h - this.next, to: this.dst.y + this.dst.h };
  }

  /** Do the next `n` scan lines (default 1); returns true while lines remain. */
  step(n = 1): boolean {
    for (let k = 0; k < n && this.next < this.dst.h; k++) {
      const j = this.order.vertical === 'down' ? this.next : this.dst.h - 1 - this.next;
      this.doLine(j);
      this.next++;
    }
    return !this.done;
  }

  /** Do every scan line left; returns the work. */
  run(): BltWork {
    while (!this.done) this.step(this.dst.h);
    return this.work;
  }

  private doLine(j: number): void {
    const t = this.table;
    const d = t.dest;
    const { x, y, w } = this.dst;
    if (w <= 0) return;
    const dy = y + j;
    const st = t.sourceType ?? 'block';
    const gray = t.gray ?? GRAY_BLACK;
    const g = (gray[(dy & 3) % gray.length] ?? 0) & 0xffff;
    const c0 = Math.floor(x / 16);
    const n = this.wordsPerLine;
    // gather the whole line's source first: when source and destination share a line, nothing is read after it is written
    if (st !== 'gray') {
      const s = t.source!;
      const sy = this.src!.y + j;
      for (let k = 0; k < n; k++) {
        const v = sixteenAt(s, sy, this.src!.x + (c0 + k) * 16 - x);
        this.line[k] = st === 'block' ? v : st === 'complement' ? ~v & 0xffff : v & g;
      }
    } else this.line.fill(g);
    const row = dy * d.rowWords;
    const op = t.operation;
    for (let k = 0; k < n; k++) {
      const c = c0 + k;
      // the mask: the rectangle's dots within this word (ragged at both ends)
      const lo = Math.max(x, c * 16) - c * 16;
      const hi = Math.min(x + w, c * 16 + 16) - c * 16;
      const m = ((0xffff >>> lo) & (0xffff << (16 - hi))) & 0xffff;
      const i = row + c;
      const old = d.words[i];
      const s = this.line[k] & m;
      const v = op === 'replace' ? (old & ~m) | s : op === 'paint' ? old | s : op === 'invert' ? old ^ s : old & ~s & 0xffff;
      d.words[i] = v & 0xffff;
      this.work.changed += popcount16((old ^ v) & 0xffff);
      this.work.words++;
    }
    this.work.lines++;
  }
}

/** Do a whole BITBLT at once; returns its work, order and clipped rectangles. */
export function altoBitBlt(t: BBTable): BltWork & { order: BltOrder; dst: Rect; src: Rect | null; fn: number } {
  const b = new AltoBitBlt(t);
  const work = b.run();
  return { ...work, order: b.order, dst: b.dst, src: b.src, fn: b.fn };
}
