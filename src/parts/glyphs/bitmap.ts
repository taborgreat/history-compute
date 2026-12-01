/**
 * A bit array: one bit per dot, packed into 16-bit words, the leftmost dot in
 * the most significant bit, rows one after another. That is how the Alto's
 * and the Macintosh's screens held their pictures (both 16-bit-word machines;
 * the 68000 is big-endian, so the leftmost dot is also the top bit of the first
 * byte), and how a laser printer held its page. Headless: no DOM.
 *
 * BitBLT ("bit block transfer", Ingalls, Thacker and others at Xerox PARC):
 * copy a rectangle of bits from one bit array into another, combining each
 * source dot with the dot already there by a rule. The rules have two sets of
 * names: QuickDraw's transfer modes and the Alto BitBLT's operations.
 *
 *   'copy'  srcCopy  / replace : dst = src
 *   'or'    srcOr    / paint   : dst = dst OR src     (QuickDraw's mode for text)
 *   'xor'   srcXor   / invert  : dst = dst XOR src    (a cursor drawn twice vanishes)
 *   'bic'   srcBic   / erase   : dst = dst AND NOT src
 */

export type BltOp = 'copy' | 'or' | 'xor' | 'bic';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class Bitmap {
  readonly width: number;
  readonly height: number;
  /** 16-bit words in each row (rows are padded to whole words, as in the machines' memories). */
  readonly rowWords: number;
  readonly words: Uint16Array;

  constructor(width: number, height: number) {
    this.width = Math.max(0, Math.floor(width));
    this.height = Math.max(0, Math.floor(height));
    this.rowWords = Math.ceil(this.width / 16);
    this.words = new Uint16Array(this.rowWords * this.height);
  }

  /** Bytes of memory the picture takes (rows padded to whole words). */
  get bytes(): number {
    return this.rowWords * 2 * this.height;
  }

  /** The dot at (x, y): 1 or 0 (0 outside). */
  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return (this.words[y * this.rowWords + (x >> 4)] >> (15 - (x & 15))) & 1;
  }

  set(x: number, y: number, v: number | boolean): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = y * this.rowWords + (x >> 4);
    const m = 1 << (15 - (x & 15));
    if (v) this.words[i] |= m;
    else this.words[i] &= ~m & 0xffff;
  }

  /** Every dot to 0 (or 1). */
  clear(v: 0 | 1 = 0): void {
    this.words.fill(v ? 0xffff : 0);
  }

  fillRect(x: number, y: number, w: number, h: number, v: 0 | 1 = 1): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.floor(x + w));
    const y1 = Math.min(this.height, Math.floor(y + h));
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.set(xx, yy, v);
  }

  /** The 16-bit word at (word column, row): what a memory view shows. */
  word(col: number, row: number): number {
    return this.words[row * this.rowWords + col];
  }

  clone(): Bitmap {
    const b = new Bitmap(this.width, this.height);
    b.words.set(this.words);
    return b;
  }

  /** A rectangle of this picture as a new bit array (dots outside read 0). */
  crop(x: number, y: number, w: number, h: number): Bitmap {
    const b = new Bitmap(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (this.get(x + i, y + j)) b.set(i, j, 1);
    return b;
  }

  countOn(): number {
    let n = 0;
    for (const w of this.words) {
      let v = w;
      while (v) {
        v &= v - 1;
        n++;
      }
    }
    return n;
  }

  /** The smallest rectangle holding every dot that is on, or null if none is. */
  bounds(): Rect | null {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < this.height; y++) {
      let any = false;
      for (let c = 0; c < this.rowWords; c++) if (this.words[y * this.rowWords + c]) any = true;
      if (!any) continue;
      for (let x = 0; x < this.width; x++)
        if (this.get(x, y)) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  equals(o: Bitmap): boolean {
    if (o.width !== this.width || o.height !== this.height) return false;
    for (let y = 0; y < this.height; y++) for (let x = 0; x < this.width; x++) if (this.get(x, y) !== o.get(x, y)) return false;
    return true;
  }

  /** Rows as text: '#' for a dot that is on, '.' for off. */
  toRows(on = '#', off = '.'): string[] {
    const out: string[] = [];
    for (let y = 0; y < this.height; y++) {
      let s = '';
      for (let x = 0; x < this.width; x++) s += this.get(x, y) ? on : off;
      out.push(s);
    }
    return out;
  }

  /** A picture from rows of text; any character but '.', ' ' and '0' is a dot. Rows may differ in length. */
  static fromRows(rows: readonly string[]): Bitmap {
    const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const b = new Bitmap(w, rows.length);
    rows.forEach((r, y) => {
      for (let x = 0; x < r.length; x++) if (r[x] !== '.' && r[x] !== ' ' && r[x] !== '0') b.set(x, y, 1);
    });
    return b;
  }
}

function combine(op: BltOp, s: number, d: number): number {
  switch (op) {
    case 'copy':
      return s;
    case 'or':
      return d | s;
    case 'xor':
      return d ^ s;
    case 'bic':
      return d & (s ^ 1);
  }
}

/**
 * BitBLT: copy the w × h rectangle at (sx, sy) of `src` to (dx, dy) in `dst`,
 * combined by `op`. Clipped to both bit arrays. Returns the number of
 * destination dots that changed.
 */
export function bitblt(src: Bitmap, sx: number, sy: number, w: number, h: number, dst: Bitmap, dx: number, dy: number, op: BltOp = 'copy'): number {
  let changed = 0;
  for (let j = 0; j < h; j++) {
    const ty = dy + j;
    if (ty < 0 || ty >= dst.height) continue;
    for (let i = 0; i < w; i++) {
      const tx = dx + i;
      if (tx < 0 || tx >= dst.width) continue;
      const d = dst.get(tx, ty);
      const v = combine(op, src.get(sx + i, sy + j), d);
      if (v !== d) {
        dst.set(tx, ty, v);
        changed++;
      }
    }
  }
  return changed;
}

/**
 * Stretch a rectangle of `src` onto a rectangle of `dst` of another size, the
 * way QuickDraw scaled a bitmap (CopyBits/StretchBits) and a font it had no
 * picture for: each destination dot takes the source dot under its centre, so
 * scaling up by 2 turns every dot into a 2 × 2 block. Returns dots changed.
 */
export function stretchBits(src: Bitmap, s: Rect, dst: Bitmap, d: Rect, op: BltOp = 'copy'): number {
  let changed = 0;
  if (d.w <= 0 || d.h <= 0 || s.w <= 0 || s.h <= 0) return 0;
  for (let j = 0; j < d.h; j++) {
    const ty = d.y + j;
    if (ty < 0 || ty >= dst.height) continue;
    const syy = s.y + Math.floor(((j + 0.5) * s.h) / d.h);
    for (let i = 0; i < d.w; i++) {
      const tx = d.x + i;
      if (tx < 0 || tx >= dst.width) continue;
      const sxx = s.x + Math.floor(((i + 0.5) * s.w) / d.w);
      const old = dst.get(tx, ty);
      const v = combine(op, src.get(sxx, syy), old);
      if (v !== old) {
        dst.set(tx, ty, v);
        changed++;
      }
    }
  }
  return changed;
}

/**
 * How blocky a picture is: true when it is exactly `factor` times a smaller
 * picture with each dot made a factor × factor block (measured on blocks
 * aligned at (ox, oy)). A bitmap scaled up by QuickDraw is; letters filled
 * from outlines at the same size are not.
 */
export function isBlocky(b: Bitmap, factor: number, ox = 0, oy = 0): boolean {
  if (factor < 2) return false;
  for (let by = oy - factor * Math.ceil(oy / factor); by < b.height; by += factor) {
    for (let bx = ox - factor * Math.ceil(ox / factor); bx < b.width; bx += factor) {
      const v = b.get(bx, by);
      for (let j = 0; j < factor; j++) for (let i = 0; i < factor; i++) if (b.get(bx + i, by + j) !== v) return false;
    }
  }
  return true;
}

/**
 * The shortest straight run along a letter's edge, in dots: walk every row
 * and every column, and measure how far the edge goes before it steps. A
 * picture scaled up by 3 never steps by less than 3 dots; a smooth curve
 * filled at full resolution steps by single dots. Runs touching the picture's
 * border are ignored. Returns Infinity for a picture with no steps.
 */
export function smallestStep(b: Bitmap): number {
  let best = Infinity;
  // The edge between two neighbouring lines of dots (rows y and y+1, or columns
  // x and x+1) exists wherever the pair differs. Each unbroken stretch of it,
  // the same way round, is one straight piece of the letter's edge; its length
  // is how far the edge goes before it steps.
  const scan = (len: number, lines: number, at: (line: number, i: number) => number, other: (line: number, i: number) => number) => {
    for (let line = 0; line < lines; line++) {
      let i = 0;
      while (i < len) {
        const a = at(line, i);
        const c = other(line, i);
        if (a === c) {
          i++;
          continue;
        }
        const start = i;
        while (i < len && at(line, i) === a && other(line, i) === c) i++;
        // pieces that run off the picture are not whole
        if (start > 0 && i < len) best = Math.min(best, i - start);
      }
    }
  };
  // horizontal edges (between rows): steps along x
  scan(
    b.width,
    b.height - 1,
    (y, x) => b.get(x, y),
    (y, x) => b.get(x, y + 1),
  );
  // vertical edges (between columns): steps along y
  scan(
    b.height,
    b.width - 1,
    (x, y) => b.get(x, y),
    (x, y) => b.get(x + 1, y),
  );
  return best;
}
