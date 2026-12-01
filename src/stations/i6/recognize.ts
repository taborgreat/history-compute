/**
 * Reading the dots back: which letter is in screen memory or on the page?
 * Where a letter was drawn (its pen position and how far the pen then moved),
 * the dots in that cell are compared with every printable character's
 * picture made the same way and placed at the same pen (the ROM's stretched
 * cell, the bitmap font's picture at that size and stretch, the outline
 * filled at that size), and the closest wins. A cell with no dots is a space.
 * Used by the tests ("the message shows correctly") and the readouts. Headless.
 */
import { Bitmap } from '../../parts/glyphs/bitmap';
import { bitmapGlyphPicture, type BitmapFamily, chooseBitmapFont } from '../../parts/glyphs/bitmapfont';
import { BENCH_SANS, glyphMatrix, outlineGlyph } from '../../parts/glyphs/outline';
import { fillPath } from '../../parts/glyphs/raster';
import { BENCH_ROM, type LineSize, scanLine } from '../../parts/glyphs/rom';
import { rasterizeGlyph, type ShownGlyph } from '../../systems/postscript';
import { VT } from './common';
import type { MacCharDraw } from './mac';
import type { Terminal } from './terminal';

const PRINTABLE = Array.from({ length: 94 }, (_, i) => String.fromCharCode(0x21 + i));

/** How alike two pictures are within a box: dots on in both, over dots on in either (1 = the same; two blank boxes are alike). */
function likeness(a: Bitmap, b: Bitmap, x0: number, y0: number, w: number, h: number): number {
  let both = 0;
  let either = 0;
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) {
      const p = a.get(x, y);
      const q = b.get(x, y);
      if (p && q) both++;
      if (p || q) either++;
    }
  return either === 0 ? 1 : both / either;
}

/** Read a terminal's screen row by row from its dots (each cell matched against the ROM's characters). */
export function readTerminal(term: Terminal): string[] {
  const raster = term.raster();
  const out: string[] = [];
  const shape = (code: number, size: LineSize) => Array.from({ length: VT.scansPerRow }, (_, s) => scanLine(BENCH_ROM, [code], s, size, { stretch: term.stretch }));
  term.rows.forEach((row, r) => {
    const wide = row.size !== 'normal';
    const cell = VT.cellDots * (wide ? 2 : 1);
    const cols = wide ? VT.columns / 2 : VT.columns;
    // a double-height bottom half is read with its top half: the halves alone can be alike (E and L)
    const pair = row.size === 'double-bottom' && term.rows[r - 1]?.size === 'double-top';
    const parts: { row: number; size: LineSize }[] = pair ? [{ row: r - 1, size: 'double-top' }, { row: r, size: 'double-bottom' }] : [{ row: r, size: row.size }];
    const cand = new Map<string, number[][][]>();
    for (const ch of [' ', ...PRINTABLE]) cand.set(ch, parts.map((p) => shape(ch.charCodeAt(0), p.size)));
    let text = '';
    for (let c = 0; c < cols; c++) {
      let best = '?';
      for (const [ch, shapes] of cand) {
        // (a cell's first dot may hold the previous character's stretch: compare from its second)
        const same = parts.every((p, k) => shapes[k].every((dots, s) => dots.every((d, i) => i === 0 || raster.get(c * cell + i, p.row * VT.scansPerRow + s) === d)));
        if (same) {
          best = ch;
          break;
        }
      }
      text += best;
    }
    out.push(text.replace(/\s+$/, ''));
  });
  return out;
}

/** Read the letters a Macintosh drew, from its screen memory, in the order drawn (those still in the window). */
export function readMac(screen: Bitmap, draws: MacCharDraw[], family: BitmapFamily, top = 0): string {
  let text = '';
  for (const d of draws) {
    if (d.at.y < top) continue;
    // the letter's cell: from the pen across its advance, from the font's ascent above the baseline to its descent below
    const x0 = d.pen.x;
    const w = Math.max(1, Math.round(d.advance));
    let above = Math.ceil(d.size * 0.76);
    let below = Math.ceil(d.size * 0.23);
    if (d.mode === 'bitmap') {
      const c = chooseBitmapFont(family, d.size);
      above = Math.round(c.font.ascent * c.scale);
      below = Math.round(c.font.descent * c.scale);
    }
    const y0 = d.pen.baseline - above;
    const h = above + below;
    if (blank(screen, x0, y0, w, h)) {
      text += ' ';
      continue;
    }
    const region = screen.crop(x0, y0, w, h);
    let best = '?';
    let score = -1;
    for (const ch of PRINTABLE) {
      // the candidate drawn at the same pen, in the cell's own coordinates
      const placed = new Bitmap(w, h);
      if (d.mode === 'bitmap') {
        const g = bitmapGlyphPicture(chooseBitmapFont(family, d.size), ch);
        for (let y = 0; y < g.picture.height; y++) for (let x = 0; x < g.picture.width; x++) if (g.picture.get(x, y)) placed.set(d.pen.x + g.offset + x - x0, d.pen.baseline - g.ascent + y - y0, 1);
      } else fillPath(placed, outlineGlyph(BENCH_SANS, ch).path, { matrix: glyphMatrix(BENCH_SANS, d.size, d.pen.x - x0, d.pen.baseline - y0) });
      const s = likeness(region, placed, 0, 0, w, h);
      if (s > score) {
        score = s;
        best = ch;
      }
    }
    text += best;
  }
  return text;
}

/** A cell with (almost) no dots is a space: a neighbour's overhang may reach a dot or two into it. */
function blank(b: Bitmap, x0: number, y0: number, w: number, h: number): boolean {
  let n = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (b.get(x, y)) n++;
  return n <= Math.max(0, w * h * 0.02);
}

/** Read the letters on a printed page, in the order the program showed them. */
export function readPage(page: Bitmap, glyphs: ShownGlyph[]): string {
  let text = '';
  const cache = new Map<string, { picture: Bitmap; ox: number; oy: number }>();
  for (const g of glyphs) {
    const size = (g.size * 300) / 72;
    const x0 = g.x;
    const w = Math.max(1, Math.round(g.advance[0]));
    const y0 = g.y - Math.ceil(size * 0.76);
    const h = Math.ceil(size * 0.76) + Math.ceil(size * 0.23);
    if (blank(page, x0, y0, w, h)) {
      text += ' ';
      continue;
    }
    let best = '?';
    let score = -1;
    for (const ch of PRINTABLE) {
      const key = `${g.matrix.join(',')}|${ch}`;
      let c = cache.get(key);
      if (!c) {
        c = rasterizeGlyph(BENCH_SANS, ch, g.matrix);
        cache.set(key, c);
      }
      // compare inside the cell only: the candidate placed at the same origin
      let both = 0;
      let either = 0;
      for (let y = y0; y < y0 + h; y++)
        for (let x = x0; x < x0 + w; x++) {
          const p = page.get(x, y);
          const q = c.picture.get(x - (g.x - c.ox), y - (g.y - c.oy));
          if (p && q) both++;
          if (p || q) either++;
        }
      const s = either ? both / either : 0;
      if (s > score) {
        score = s;
        best = ch;
      }
    }
    text += best;
  }
  return text;
}
