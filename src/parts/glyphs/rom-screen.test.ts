/**
 * The character ROM's screen with attributes and a cursor, headless:
 * rasterRomScreen draws exactly what the glass terminals' own per-cell
 * painter drew (the reference below is that painter, without its colours),
 * and the ROM has the whole of the VT100's special graphics set.
 */
import { describe, expect, it } from 'vitest';
import { Bitmap } from './bitmap';
import { BENCH_ROM, rasterRomScreen, ROM_ATTR, ROM_SPECIAL_GRAPHICS, romByte, romCodeFor, romGlyphRows, romRowForScan, type LineSize, type RomTextRow } from './rom';

/** The glass view's painter as it was (I1): dots and bold dots, scan by scan. */
function reference(rows: RomTextRow[], cols: number, blinkOn: boolean, cursor: { row: number; col: number; block: boolean; vt100: boolean } | null) {
  const W = cols * 10;
  const lit = new Bitmap(W, rows.length * 10);
  const bold = new Bitmap(W, rows.length * 10);
  const dots = new Uint8Array(10);
  for (let Y = 0; Y < rows.length * 10; Y++) {
    const r = Math.floor(Y / 10);
    const k = Y % 10;
    const size = rows[r].size ?? 'normal';
    const wide = size !== 'normal';
    const romRow = romRowForScan(k, size);
    const n = size === 'normal' ? cols : cols >> 1;
    const cursorCol = cursor ? Math.min(cursor.col, n - 1) : -1;
    let x = 0;
    let carry = 0;
    for (let c = 0; c < n; c++) {
      const code = rows[r].codes[c];
      const a = rows[r].attrs?.[c] ?? 0;
      let byte = romByte(BENCH_ROM, code, romRow);
      if (a & ROM_ATTR.blink && !blinkOn) byte = 0;
      for (let i = 0; i < 8; i++) dots[i] = (byte >> (7 - i)) & 1;
      dots[8] = dots[7];
      dots[9] = dots[7];
      let inv = (a & ROM_ATTR.reverse) !== 0;
      let under = (a & ROM_ATTR.underline) !== 0 && k === 8 && size !== 'double-top';
      if (cursor && r === cursor.row && c === cursorCol) {
        if (cursor.block) inv = !inv;
        else if (k === 8 || (k === 9 && !cursor.vt100)) under = true;
      }
      for (let i = 0; i < 10; i++) {
        let d = dots[i] | (i === 0 ? carry : dots[i - 1]);
        if (under) d = 1;
        if (inv) d ^= 1;
        for (let j = 0; j < (wide ? 2 : 1); j++) {
          if (d) lit.set(x, Y, 1);
          if (d && a & ROM_ATTR.bold) bold.set(x, Y, 1);
          x++;
        }
      }
      carry = dots[9];
    }
  }
  return { lit, bold };
}

describe('rasterRomScreen with attributes and a cursor', () => {
  it('draws, dot for dot, what the glass terminals’ own painter drew: random screens, sizes, attributes, cursors, blink phases', () => {
    let seed = 12345;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
    const sizes: LineSize[] = ['normal', 'normal', 'normal', 'double-width', 'double-top', 'double-bottom'];
    const specials = [...ROM_SPECIAL_GRAPHICS.values()];
    for (let trial = 0; trial < 40; trial++) {
      const cols = trial % 2 ? 80 : 72;
      const rows: RomTextRow[] = Array.from({ length: 6 }, () => ({
        codes: Array.from({ length: cols }, () => (rnd(5) === 0 ? specials[rnd(specials.length)] : 0x20 + rnd(95))),
        attrs: Array.from({ length: cols }, () => (rnd(3) === 0 ? rnd(16) : 0)),
        size: sizes[rnd(sizes.length)],
      }));
      const blinkOn = rnd(2) === 0;
      const cursor = rnd(4) === 0 ? null : { row: rnd(6), col: rnd(cols + 5), block: rnd(2) === 0, vt100: rnd(2) === 0 };
      const want = reference(rows, cols, blinkOn, cursor);
      const bold = new Bitmap(cols * 10, 60);
      const got = rasterRomScreen(BENCH_ROM, rows, cols, {
        blinkOn,
        cursor: cursor ? { row: cursor.row, col: cursor.col, style: cursor.block ? 'block' : 'underline', scans: cursor.vt100 ? [8] : [8, 9] } : null,
        bright: bold,
      });
      expect(got.equals(want.lit), `trial ${trial}: dots`).toBe(true);
      expect(bold.equals(want.bold), `trial ${trial}: bold dots`).toBe(true);
    }
  });

  it('reverse covers the whole cell, underline lights the ninth scan, blink blanks the off phase, the cursor reverses its cell', () => {
    const A = 0x41;
    const row = (attr: number): RomTextRow[] => [{ codes: [A], attrs: [attr] }];
    const plain = rasterRomScreen(BENCH_ROM, row(0), 1);
    const rev = rasterRomScreen(BENCH_ROM, row(ROM_ATTR.reverse), 1);
    for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) expect(rev.get(x, y)).toBe(plain.get(x, y) ^ 1);
    const under = rasterRomScreen(BENCH_ROM, row(ROM_ATTR.underline), 1);
    expect(under.toRows()[8]).toBe('##########');
    expect(rasterRomScreen(BENCH_ROM, row(ROM_ATTR.blink), 1, { blinkOn: false }).countOn()).toBe(0);
    expect(rasterRomScreen(BENCH_ROM, row(ROM_ATTR.blink), 1, { blinkOn: true }).equals(plain)).toBe(true);
    const block = rasterRomScreen(BENCH_ROM, row(0), 1, { cursor: { row: 0, col: 0, style: 'block' } });
    expect(block.equals(rev)).toBe(true);
    // rows without attributes or a cursor are drawn as before
    expect(rasterRomScreen(BENCH_ROM, [{ codes: [A] }], 1).equals(plain)).toBe(true);
  });
});

describe('the VT100’s special graphics set in the ROM', () => {
  // the set's characters 0x5F–0x7E, as ROM codes 0–31 (0x5F, ROM code 0, is a blank)
  const SET = '◆▒␉␌␍␊°±␤␋┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·';

  it('has every character of the set, at code 0x5F + n − 0x5F, each a picture of its own', () => {
    const seen = new Set<string>();
    [...SET].forEach((ch, i) => {
      const code = i + 1;
      expect(romCodeFor(ch), ch).toBe(code);
      const rows = romGlyphRows(BENCH_ROM, code).join('/');
      expect(rows.includes('#'), `${ch} has dots`).toBe(true);
      expect(seen.has(rows), `${ch} is a picture of its own`).toBe(false);
      seen.add(rows);
    });
    expect(romGlyphRows(BENCH_ROM, 0).join('').includes('#')).toBe(false);
  });

  it('the scan bars stand at scans 1, 3, 5, 7 and 9 (ROM rows 0, 2, 4, 6, 8), across the whole cell', () => {
    ['⎺', '⎻', '─', '⎼', '⎽'].forEach((ch, i) => {
      const rows = romGlyphRows(BENCH_ROM, romCodeFor(ch)!);
      expect(rows.findIndex((r) => r.includes('#')), ch).toBe(i * 2);
      expect(rows[i * 2]).toBe('########');
    });
  });

  it('the signs keep to seven columns, so stretching never runs them into the next cell', () => {
    for (const ch of '␉␌␍␊°±␤␋≤≥π≠£') for (const r of romGlyphRows(BENCH_ROM, romCodeFor(ch)!)) expect(r[7], ch).toBe('.');
  });
});
