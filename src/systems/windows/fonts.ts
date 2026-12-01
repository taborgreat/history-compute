/**
 * The faces a window system draws text with, as bitmaps in strikes (the
 * glyphs part: every character a small picture, copied into the screen by
 * a rasterop).
 *
 *  - FIXED faces, every character in a cell of the same width, for
 *    terminals: a column is a character. `screenFont()` is 8 × 13 dots,
 *    the bench's terminal ROM letters (I1's: 7 × 9 in 8 × 10) with blank
 *    scans above and below, standing in for Sun's screen.r.11 (whose cell
 *    size was not found). `consoleFont()` is 12 × 22, the Sun console's
 *    cell (80 columns × 34 lines filled 960 × 748 of its 1152 × 900
 *    dots), drawn from the bench's outline face, the wide letters
 *    narrowed to fit.
 *  - the PROPORTIONAL bench 12-point face (the glyphs part's), for titles.
 *
 * Both are the bench's own letters, not Sun's (Gallant, screen.r.*).
 */
import { benchBitmapFamily, chooseBitmapFont, type BitmapFont } from '../../parts/glyphs/bitmapfont';
import { Bitmap, type Rect } from '../../parts/glyphs/bitmap';
import { BENCH_SANS, glyphMatrix, outlineGlyph } from '../../parts/glyphs/outline';
import { multiply, scaling, translate } from '../../parts/glyphs/path';
import { fillPath } from '../../parts/glyphs/raster';
import { BENCH_ROM, romByte } from '../../parts/glyphs/rom';
import type { GlyphRop } from './raster';

export interface FixedFont {
  name: string;
  /** Every character's cell, dots. */
  cellW: number;
  cellH: number;
  /** Scan lines from the top of a cell to the baseline. */
  baseline: number;
  /** The 128 cells side by side: code c at x = c × cellW. */
  strike: Bitmap;
  describe: string;
}

/** The rop that draws one character's cell at (dx, dy). */
export function cellRop(f: FixedFont, code: number, dx: number, dy: number): GlyphRop {
  const c = code & 0x7f;
  return { sx: c * f.cellW, sy: 0, w: f.cellW, h: f.cellH, dx, dy };
}

/** A row of text's rops in a fixed face from (x, y) (the cells' top left). */
export function fixedRops(f: FixedFont, text: string, x: number, y: number): GlyphRop[] {
  const out: GlyphRop[] = [];
  for (let i = 0; i < text.length; i++) out.push(cellRop(f, text.charCodeAt(i), x + i * f.cellW, y));
  return out;
}

let screen: FixedFont | null = null;
/**
 * 8 × 13: the bench's terminal ROM letters (rows 0–9 of the ROM on scans
 * 1–10), baseline under scan 8, each dot doubled across as the VT100's
 * video stretched it (the letters were drawn for that).
 */
export function screenFont(): FixedFont {
  if (screen) return screen;
  const cellW = 8;
  const cellH = 13;
  const strike = new Bitmap(128 * cellW, cellH);
  for (let c = 0x20; c < 0x7f; c++)
    for (let scan = 0; scan < 10; scan++) {
      const b = romByte(BENCH_ROM, c, scan);
      for (let i = 0; i < 8; i++) {
        if (!(b & (0x80 >> i))) continue;
        strike.set(c * cellW + i, scan + 1, 1);
        if (i < 7) strike.set(c * cellW + i + 1, scan + 1, 1);
      }
    }
  screen = { name: 'the bench’s screen face (8 × 13)', cellW, cellH, baseline: 9, strike, describe: 'the terminal ROM’s letters (I1), each dot doubled across, in cells of 8 × 13 dots' };
  return screen;
}

let console_: FixedFont | null = null;
/** 12 × 22: the bench's outline face filled at 19 dots to the em, each letter centred in its cell and narrowed to fit. */
export function consoleFont(): FixedFont {
  if (console_) return console_;
  const cellW = 12;
  const cellH = 22;
  const size = 19;
  const baseline = 16;
  const strike = new Bitmap(128 * cellW, cellH);
  const room = cellW - 2;
  for (let c = 0x21; c < 0x7f; c++) {
    const ch = String.fromCharCode(c);
    const g = outlineGlyph(BENCH_SANS, ch);
    const adv = (g.advance * size) / BENCH_SANS.unitsPerEm;
    // narrow a wide letter to the cell; centre it
    const sx = Math.min(1, room / Math.max(1, adv));
    const w = adv * sx;
    const x0 = c * cellW + (cellW - w) / 2;
    const m = multiply(multiply(glyphMatrix(BENCH_SANS, size, 0, 0), scaling(sx, 1)), translate(x0, baseline));
    const cell = new Bitmap(strike.width, cellH);
    fillPath(cell, g.path, { matrix: m });
    // keep only what falls inside the letter's own cell
    for (let y = 0; y < cellH; y++) for (let x = c * cellW; x < (c + 1) * cellW; x++) if (cell.get(x, y)) strike.set(x, y, 1);
  }
  console_ = { name: 'the bench’s console face (12 × 22)', cellW, cellH, baseline, strike, describe: 'the bench’s outline letters filled in cells of 12 × 22 dots, the Sun console’s size' };
  return console_;
}

/** The bench's 12-point bitmap face (proportional), for titles and labels. */
export function titleFont(): BitmapFont {
  return chooseBitmapFont(benchBitmapFamily(), 12).font;
}

/** A row of text's rops in a proportional face, its baseline at y; and its width. */
export function propRops(f: BitmapFont, text: string, x: number, baseline: number): { glyphs: GlyphRop[]; width: number } {
  const glyphs: GlyphRop[] = [];
  let pen = x;
  for (const ch of text) {
    const g = f.glyphs.get(ch.charCodeAt(0)) ?? f.missing;
    if (g.width > 0) glyphs.push({ sx: g.strikeX, sy: 0, w: g.width, h: f.ascent + f.descent, dx: pen + g.offset, dy: baseline - f.ascent });
    pen += g.advance;
  }
  return { glyphs, width: pen - x };
}

/** The width of a text in a proportional face. */
export function propWidth(f: BitmapFont, text: string): number {
  let w = 0;
  for (const ch of text) w += (f.glyphs.get(ch.charCodeAt(0)) ?? f.missing).advance;
  return w;
}

/** The rectangle a run of glyphs covers. */
export function glyphArea(glyphs: GlyphRop[]): Rect {
  if (!glyphs.length) return { x: 0, y: 0, w: 0, h: 0 };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const g of glyphs) {
    x0 = Math.min(x0, g.dx);
    y0 = Math.min(y0, g.dy);
    x1 = Math.max(x1, g.dx + g.w);
    y1 = Math.max(y1, g.dy + g.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
