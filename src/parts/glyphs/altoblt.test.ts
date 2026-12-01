/**
 * The Alto's BITBLT (altoblt.ts): the same results as the glyphs part's
 * dot-by-dot bitblt, a word at a time; the FUNCTION word's codes; the gray
 * source types; and overlapping blocks moved in the order that keeps them whole.
 */
import { describe, expect, it } from 'vitest';
import { bitblt, Bitmap, type BltOp } from './bitmap';
import { altoBitBlt, AltoBitBlt, altoOperation, bltFunction, describeFunction, GRAY_HALF } from './altoblt';

/** A deterministic scatter of dots. */
function noise(w: number, h: number, seed: number): Bitmap {
  const b = new Bitmap(w, h);
  let s = seed >>> 0 || 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      s = (s * 1103515245 + 12345) >>> 0;
      if ((s >>> 16) & 1) b.set(x, y, 1);
    }
  return b;
}

const OPS: BltOp[] = ['copy', 'or', 'xor', 'bic'];

describe('the Alto’s BITBLT', () => {
  it('encodes FUNCTION as 4 × source type + operation (Replace 0, Paint 1, Invert 2, Erase 3)', () => {
    expect(bltFunction('replace')).toBe(0);
    expect(bltFunction('paint')).toBe(1);
    expect(bltFunction('invert')).toBe(2);
    expect(bltFunction('erase')).toBe(3);
    expect(bltFunction('replace', 'complement')).toBe(4);
    expect(bltFunction('paint', 'and-gray')).toBe(9);
    expect(bltFunction('replace', 'gray')).toBe(12);
    expect(describeFunction(14)).toEqual({ operation: 'invert', sourceType: 'gray' });
    expect(OPS.map(altoOperation)).toEqual(['replace', 'paint', 'invert', 'erase']);
  });

  it('gives the same dots as the dot-by-dot bitblt, for every operation, at every alignment', () => {
    let cases = 0;
    for (const op of OPS)
      for (const [sx, dx, w] of [
        [0, 0, 16],
        [3, 0, 5],
        [0, 7, 20],
        [5, 11, 37],
        [17, 2, 1],
        [9, 31, 30],
      ]) {
        const src = noise(70, 9, 7 + sx * 3 + w);
        const dst1 = noise(66, 12, 99 + dx);
        const dst2 = dst1.clone();
        bitblt(src, sx, 2, w, 6, dst1, dx, 3, op);
        const r = altoBitBlt({ operation: altoOperation(op), source: src, slx: sx, sty: 2, dest: dst2, dlx: dx, dty: 3, dw: w, dh: 6 });
        expect(dst2.toRows()).toEqual(dst1.toRows());
        expect(r.lines).toBe(6);
        cases++;
      }
    expect(cases).toBe(24);
  });

  it('counts the dots that changed and the words it stored', () => {
    const src = Bitmap.fromRows(['################']);
    const d = new Bitmap(40, 1);
    const r = altoBitBlt({ operation: 'replace', source: src, dest: d, dlx: 12, dty: 0, dw: 16, dh: 1 });
    // dots 12–27 straddle the first and second words
    expect(r.changed).toBe(16);
    expect(r.words).toBe(2);
    expect(d.toRows()[0]).toBe('............################............');
  });

  it('clips at the edges like the dot-by-dot bitblt (outside the source reads 0)', () => {
    const src = noise(20, 5, 3);
    const a = noise(18, 6, 4);
    const b = a.clone();
    bitblt(src, 12, 2, 15, 6, a, 9, 3, 'copy');
    altoBitBlt({ operation: 'replace', source: src, slx: 12, sty: 2, dest: b, dlx: 9, dty: 3, dw: 15, dh: 6 });
    expect(b.toRows()).toEqual(a.toRows());
  });

  it('fills with the gray: one gray word to a scan line, repeating every four', () => {
    const d = new Bitmap(32, 6);
    altoBitBlt({ operation: 'replace', sourceType: 'gray', gray: GRAY_HALF, dest: d, dlx: 0, dty: 0, dw: 32, dh: 6 });
    expect(d.word(0, 0)).toBe(0xaaaa);
    expect(d.word(1, 1)).toBe(0x5555);
    expect(d.word(0, 4)).toBe(0xaaaa);
    // the complement of the block, and the block ANDed with the gray
    const s = Bitmap.fromRows(['################', '################']);
    const c = new Bitmap(16, 2);
    altoBitBlt({ operation: 'replace', sourceType: 'complement', source: s, dest: c, dlx: 0, dty: 0, dw: 16, dh: 2 });
    expect(c.countOn()).toBe(0);
    altoBitBlt({ operation: 'replace', sourceType: 'and-gray', gray: GRAY_HALF, source: s, dest: c, dlx: 0, dty: 0, dw: 16, dh: 2 });
    expect(c.word(0, 0)).toBe(0xaaaa);
    expect(c.word(0, 1)).toBe(0x5555);
  });

  it('moves an overlapping block within one bit map in the order that keeps it whole (down: from the bottom up)', () => {
    for (const [ddx, ddy] of [
      [0, 3],
      [0, -3],
      [5, 0],
      [-5, 0],
      [4, 2],
      [-7, -1],
      [19, 5],
    ]) {
      const screen = noise(80, 40, 11 + ddx * 7 + ddy);
      const expected = screen.clone();
      // the reference: copy the block out first, then in
      const block = screen.crop(20, 10, 33, 17);
      bitblt(block, 0, 0, 33, 17, expected, 20 + ddx, 10 + ddy, 'copy');
      const b = new AltoBitBlt({ operation: 'replace', source: screen, slx: 20, sty: 10, dest: screen, dlx: 20 + ddx, dty: 10 + ddy, dw: 33, dh: 17 });
      expect(b.order.vertical).toBe(ddy > 0 ? 'up' : 'down');
      expect(b.order.horizontal).toBe(ddy === 0 && ddx > 0 ? 'left' : 'right');
      b.run();
      expect(screen.toRows()).toEqual(expected.toRows());
    }
  });

  it('can be interrupted between scan lines and resumed, with the same result', () => {
    const screen = noise(64, 30, 5);
    const whole = screen.clone();
    altoBitBlt({ operation: 'replace', source: whole, slx: 3, sty: 2, dest: whole, dlx: 10, dty: 6, dw: 40, dh: 20 });
    const b = new AltoBitBlt({ operation: 'replace', source: screen, slx: 3, sty: 2, dest: screen, dlx: 10, dty: 6, dw: 40, dh: 20 });
    expect(b.doneRows()).toBeNull();
    b.step(5);
    // moving down: it starts at the bottom
    expect(b.doneRows()).toEqual({ from: 21, to: 26 });
    while (b.step(3));
    expect(b.done).toBe(true);
    expect(screen.toRows()).toEqual(whole.toRows());
    expect(b.work.lines).toBe(20);
  });
});
