/**
 * The glyphs part: the bit array and BitBLT, the character ROM, outline
 * filling, the outline face, the bitmap faces and the Font Manager's choice.
 */
import { describe, expect, it } from 'vitest';
import {
  BENCH_ROM,
  BENCH_SANS,
  benchBitmapFamily,
  bitblt,
  Bitmap,
  bitmapGlyphPicture,
  chooseBitmapFont,
  drawBitmapString,
  fillPath,
  flatten,
  glyphMatrix,
  isBlocky,
  outlineGlyph,
  Path,
  rasterRomScreen,
  romAddress,
  romByte,
  romCodeFor,
  romGlyphRows,
  romRowForScan,
  scanLine,
  smallestStep,
  stretchBits,
  strokeOutline,
  videoDots,
  windingAt,
} from './index';

const PRINTABLE = Array.from({ length: 95 }, (_, i) => String.fromCharCode(0x20 + i));

describe('the bit array', () => {
  it('packs sixteen dots to a word, the leftmost in the top bit, rows padded to whole words', () => {
    const b = new Bitmap(20, 2);
    expect(b.rowWords).toBe(2);
    expect(b.bytes).toBe(8);
    b.set(0, 0, 1);
    b.set(15, 0, 1);
    b.set(16, 1, 1);
    expect(b.word(0, 0)).toBe(0x8001);
    expect(b.word(1, 1)).toBe(0x8000);
    expect(b.get(15, 0)).toBe(1);
    expect(b.get(14, 0)).toBe(0);
    expect(b.countOn()).toBe(3);
    // the Macintosh's screen: 512 × 342 dots is 21,888 bytes
    expect(new Bitmap(512, 342).bytes).toBe(21_888);
  });

  it('reads and writes rows of text', () => {
    const rows = ['#..#', '.##.', '#..#'];
    expect(Bitmap.fromRows(rows).toRows()).toEqual(rows);
  });

  it('BitBLT combines the source rectangle by the rule: copy, or, xor, bic', () => {
    const src = Bitmap.fromRows(['##..', '##..']);
    const base = Bitmap.fromRows(['#.#.', '#.#.']);
    const run = (op: 'copy' | 'or' | 'xor' | 'bic') => {
      const d = base.clone();
      bitblt(src, 0, 0, 4, 2, d, 0, 0, op);
      return d.toRows()[0];
    };
    expect(run('copy')).toBe('##..');
    expect(run('or')).toBe('###.');
    expect(run('xor')).toBe('.##.');
    expect(run('bic')).toBe('..#.');
    // a cursor XORed on twice leaves the screen as it was
    const screen = base.clone();
    bitblt(src, 0, 0, 4, 2, screen, 1, 0, 'xor');
    bitblt(src, 0, 0, 4, 2, screen, 1, 0, 'xor');
    expect(screen.equals(base)).toBe(true);
  });

  it('clips at the edges of both bit arrays', () => {
    const src = Bitmap.fromRows(['###', '###']);
    const d = new Bitmap(4, 2);
    const changed = bitblt(src, 0, 0, 3, 2, d, 2, 1, 'copy');
    expect(changed).toBe(2);
    expect(d.toRows()).toEqual(['....', '..##']);
  });

  it('stretching by 2 turns every dot into a 2 × 2 block (QuickDraw scaling)', () => {
    const src = Bitmap.fromRows(['#.', '.#']);
    const d = new Bitmap(4, 4);
    stretchBits(src, { x: 0, y: 0, w: 2, h: 2 }, d, { x: 0, y: 0, w: 4, h: 4 });
    expect(d.toRows()).toEqual(['##..', '##..', '..##', '..##']);
    expect(isBlocky(d, 2)).toBe(true);
    expect(smallestStep(d)).toBeGreaterThanOrEqual(2);
  });
});

describe('the character ROM (VT100 geometry)', () => {
  it('is 2 KB: 128 codes × 16 locations × 8 bits, ten of the sixteen used', () => {
    expect(BENCH_ROM.data.length).toBe(2048);
    for (let code = 0; code < 128; code++) for (let scan = 10; scan < 16; scan++) expect(romByte(BENCH_ROM, code, scan)).toBe(0);
    expect(romAddress(0x41, 3)).toBe(0x41 * 16 + 3);
  });

  it('has a different picture for every printable character, and nothing for the space', () => {
    const seen = new Map<string, string>();
    for (const ch of PRINTABLE) {
      const rows = romGlyphRows(BENCH_ROM, ch.charCodeAt(0)).join('/');
      if (ch === ' ') {
        expect(rows.includes('#')).toBe(false);
        continue;
      }
      expect(rows.includes('#'), `${ch} has dots`).toBe(true);
      expect(seen.get(rows), `${ch} looks like ${seen.get(rows)}`).toBeUndefined();
      seen.set(rows, ch);
      // the letters keep to seven columns, so stretching never runs into the next cell
      for (const r of romGlyphRows(BENCH_ROM, ch.charCodeAt(0))) expect(r[7]).toBe('.');
    }
  });

  it('capitals stand seven scans high on scans 1–7; descenders hang on 8–9', () => {
    const rows = (ch: string) => romGlyphRows(BENCH_ROM, ch.charCodeAt(0));
    const inked = (ch: string) => rows(ch).map((r, i) => (r.includes('#') ? i : -1)).filter((i) => i >= 0);
    expect(inked('H')).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(inked('x')).toEqual([3, 4, 5, 6, 7]);
    expect(Math.max(...inked('g'))).toBe(9);
    expect(rows('A')[0]).toBe('........');
  });

  it('stretches each dot by one dot time: a single dot in the ROM lights two on the screen', () => {
    expect(videoDots(0b00010000)).toEqual([0, 0, 0, 1, 1, 0, 0, 0, 0, 0]);
    expect(videoDots(0b00010000, { stretch: false })).toEqual([0, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
    // a ten-dot cell in 80-column mode, nine in 132-column mode
    expect(videoDots(0, { cellDots: 9 }).length).toBe(9);
    // the eighth dot is repeated across the gap, so a line-drawing piece reaches the next cell
    expect(videoDots(0xff)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it('reads a whole text row one scan at a time, and doubles for double-width and double-height lines', () => {
    const codes = Array.from('HI').map((c) => c.charCodeAt(0));
    expect(scanLine(BENCH_ROM, codes, 4).length).toBe(20);
    expect(scanLine(BENCH_ROM, codes, 4, 'double-width').length).toBe(40);
    // double height: each ROM row on two scans, the top half on one line and the bottom on the next
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => romRowForScan(s, 'double-top'))).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => romRowForScan(s, 'double-bottom'))).toEqual([5, 5, 6, 6, 7, 7, 8, 8, 9, 9]);
  });

  it('an 80 × 24 screen is 800 dots by 240 scans', () => {
    const rows = Array.from({ length: 24 }, () => ({ codes: Array(80).fill(0x41) }));
    const b = rasterRomScreen(BENCH_ROM, rows, 80);
    expect(b.width).toBe(800);
    expect(b.height).toBe(240);
  });

  it('keeps the line-drawing pieces where the control codes would be', () => {
    expect(romCodeFor('┌')).toBeLessThan(32);
    expect(romCodeFor('A')).toBe(0x41);
    expect(romCodeFor('é')).toBeNull();
  });
});

describe('filling outlines by pixel centres', () => {
  const square = (x0: number, y0: number, x1: number, y1: number, cw = true) => {
    const p = new Path();
    if (cw) p.moveTo(x0, y0).lineTo(x1, y0).lineTo(x1, y1).lineTo(x0, y1).closePath();
    else p.moveTo(x0, y0).lineTo(x0, y1).lineTo(x1, y1).lineTo(x1, y0).closePath();
    return p;
  };

  it('sets exactly the dots whose centres are inside', () => {
    const b = new Bitmap(10, 10);
    // centres 2.5 … 5.5 are inside [2.2, 5.8): four dots across
    expect(fillPath(b, square(2.2, 1, 5.8, 3))).toBe(8);
    expect(b.toRows().slice(0, 4)).toEqual(['..........', '..####....', '..####....', '..........']);
  });

  it('non-zero: overlapping pieces drawn the same way join; a ring drawn the other way round makes a hole', () => {
    const p = square(0, 0, 6, 6).append(square(4, 0, 10, 6));
    const nz = new Bitmap(10, 6);
    fillPath(nz, p, { rule: 'nonzero' });
    expect(nz.countOn()).toBe(60);
    const eo = new Bitmap(10, 6);
    fillPath(eo, p, { rule: 'evenodd' });
    expect(eo.countOn()).toBe(60 - 12); // the overlap is crossed twice: outside by even-odd
    const ring = square(0, 0, 10, 10).append(square(3, 3, 7, 7, false));
    const r = new Bitmap(10, 10);
    fillPath(r, ring);
    expect(r.countOn()).toBe(100 - 16);
    expect(windingAt(flatten(ring), 5, 5)).toBe(0);
    expect(Math.abs(windingAt(flatten(ring), 1, 5))).toBe(1);
  });

  it('flattens cubic curves into straight pieces close to the curve', () => {
    const p = new Path().moveTo(0, 0).curveTo(0, 10, 10, 10, 10, 0).closePath();
    const polys = flatten(p, 0.1);
    expect(polys[0].length / 2).toBeGreaterThan(8);
    // the curve's top is at y = 7.5 (t = ½)
    expect(Math.max(...polys[0].filter((_, i) => i % 2 === 1))).toBeCloseTo(7.5, 1);
  });

  it('strokes a line as a filled outline as wide as the line width', () => {
    const b = new Bitmap(20, 10);
    fillPath(b, strokeOutline(new Path().moveTo(2, 5).lineTo(18, 5), { width: 4 }));
    expect(b.countOn()).toBe(16 * 4);
  });
});

describe('the outline face (BenchSans)', () => {
  it('has every printable ASCII character, each a closed outline, curves where letters are round', () => {
    for (const ch of PRINTABLE) {
      const g = BENCH_SANS.glyphs.get(ch);
      expect(g, ch).toBeDefined();
      if (ch !== ' ') expect(g!.path.empty, ch).toBe(false);
      expect(g!.advance).toBeGreaterThan(200);
    }
    for (const ch of 'OoSs08CceaQ') expect(outlineGlyph(BENCH_SANS, ch).path.curves, ch).toBeGreaterThan(3);
    expect(outlineGlyph(BENCH_SANS, 'é')).toBe(BENCH_SANS.notdef);
  });

  it('fills to the same letter at any size: capitals cap-height tall, the O a closed ring', () => {
    for (const size of [24, 48, 100]) {
      const b = new Bitmap(size * 2, size * 2);
      fillPath(b, outlineGlyph(BENCH_SANS, 'H').path, { matrix: glyphMatrix(BENCH_SANS, size, size / 2, size * 1.5) });
      const bb = b.bounds()!;
      expect(bb.h).toBe(Math.round(size * 0.7));
      const o = new Bitmap(size * 2, size * 2);
      fillPath(o, outlineGlyph(BENCH_SANS, 'O').path, { matrix: glyphMatrix(BENCH_SANS, size, size / 2, size * 1.5) });
      const ob = o.bounds()!;
      // the counter is open: the centre of the O is empty
      expect(o.get(Math.round(ob.x + ob.w / 2), Math.round(ob.y + ob.h / 2))).toBe(0);
    }
  });
});

describe('the bitmap faces and the Font Manager', () => {
  it('has pictures at 12 and 24 point only, every printable character different', () => {
    const fam = benchBitmapFamily();
    expect([...fam.sizes.keys()]).toEqual([12, 24]);
    for (const size of [12, 24]) {
      const f = fam.sizes.get(size)!;
      const seen = new Set<string>();
      for (const ch of PRINTABLE) {
        if (ch === ' ') continue;
        expect(f.glyphs.has(ch.charCodeAt(0)), `${ch} at ${size}`).toBe(true);
        const pic = bitmapGlyphPicture(chooseBitmapFont(fam, size), ch).picture.toRows().join('/');
        expect(seen.has(pic), `${ch} at ${size} looks like another`).toBe(false);
        seen.add(pic);
      }
      // one strike holds every picture side by side
      expect(f.strike.height).toBe(f.ascent + f.descent);
    }
  });

  it('chooses as the Font Manager did: exact, twice, half, next larger, next smaller', () => {
    const fam = benchBitmapFamily();
    const c = (s: number) => {
      const x = chooseBitmapFont(fam, s);
      return [x.font.size, x.how, x.scale];
    };
    expect(c(12)).toEqual([12, 'exact', 1]);
    expect(c(24)).toEqual([24, 'exact', 1]);
    expect(c(6)).toEqual([12, 'twice the size', 0.5]);
    expect(c(48)).toEqual([24, 'half the size', 2]);
    expect(c(18)).toEqual([24, 'next larger', 0.75]);
    expect(c(36)).toEqual([24, 'next smaller', 1.5]);
  });

  it('draws text by copying each picture from the strike into screen memory', () => {
    const fam = benchBitmapFamily();
    const screen = new Bitmap(200, 30);
    const draws = drawBitmapString(screen, chooseBitmapFont(fam, 12), 'Hi!', 10, 20);
    expect(draws.map((d) => d.ch).join('')).toBe('Hi!');
    expect(draws[0].penX).toBe(10);
    expect(draws[1].penX).toBe(10 + draws[0].advance);
    expect(screen.countOn()).toBeGreaterThan(20);
    // the H's picture is in screen memory where it was copied
    const pic = bitmapGlyphPicture(chooseBitmapFont(fam, 12), 'H').picture;
    expect(screen.crop(draws[0].dst.x, draws[0].dst.y, pic.width, pic.height).equals(pic)).toBe(true);
  });

  it('a size it has no pictures for is the pictures stretched: blocky, where the outline at that size is smooth', () => {
    const fam = benchBitmapFamily();
    const scaled = chooseBitmapFont(fam, 48);
    for (const ch of 'SaO&') {
      const { picture } = bitmapGlyphPicture(scaled, ch);
      expect(isBlocky(picture, 2), ch).toBe(true);
      expect(smallestStep(picture)).toBeGreaterThanOrEqual(2);
      const out = new Bitmap(80, 80);
      fillPath(out, outlineGlyph(BENCH_SANS, ch).path, { matrix: glyphMatrix(BENCH_SANS, 48, 10, 60) });
      expect(isBlocky(out, 2), ch).toBe(false);
      expect(smallestStep(out)).toBe(1);
    }
  });
});
