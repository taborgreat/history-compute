/** The PostScript subset: scanner, operand stack, control, paths, painting, text, errors, pages. */
import { describe, expect, it } from 'vitest';
import { Bitmap } from '../../parts/glyphs/bitmap';
import { BENCH_SANS, glyphMatrix, outlineGlyph } from '../../parts/glyphs/outline';
import { fillPath } from '../../parts/glyphs/raster';
import { Interpreter, PageDevice, tokenize, type PSValue } from './index';

function run(src: string, dpi = 72) {
  const device = new PageDevice(dpi);
  const ps = new Interpreter({ device });
  ps.load(src);
  ps.runAll();
  return { ps, device };
}

const nums = (s: PSValue[]) => s.map((v) => (typeof v === 'number' ? +v.toFixed(6) : v));

describe('the scanner', () => {
  it('reads numbers, names, literal names, strings with escapes and nested parentheses, comments, and lines', () => {
    const t = tokenize('%!PS\n12 -3.5 16#FF /Name name\n(a (nested) string\\n) <48 69> { 1 } [ ]');
    expect(t.map((x) => x.kind)).toEqual(['number', 'number', 'number', 'literal', 'name', 'string', 'string', 'open', 'number', 'close', 'bracket', 'bracket']);
    expect(t[2].value).toBe(255);
    expect(t[5].value).toBe('a (nested) string\n');
    expect(t[6].value).toBe('Hi');
    expect(t[0].line).toBe(2);
    expect(t[5].line).toBe(3);
  });
});

describe('the operand stack and the language', () => {
  it('arithmetic takes its operands off the stack and pushes the result', () => {
    expect(nums(run('3 4 add 2 mul 10 sub').ps.stack)).toEqual([4]);
    expect(nums(run('7 2 div 7 2 idiv 7 2 mod 9 sqrt').ps.stack)).toEqual([3.5, 3, 1, 3]);
  });

  it('stack operators: exch dup pop copy index roll count', () => {
    expect(nums(run('1 2 exch').ps.stack)).toEqual([2, 1]);
    expect(nums(run('1 dup').ps.stack)).toEqual([1, 1]);
    expect(nums(run('1 2 3 2 copy').ps.stack)).toEqual([1, 2, 3, 2, 3]);
    expect(nums(run('1 2 3 2 index').ps.stack)).toEqual([1, 2, 3, 1]);
    expect(nums(run('1 2 3 3 1 roll').ps.stack)).toEqual([3, 1, 2]);
    expect(nums(run('5 6 count').ps.stack)).toEqual([5, 6, 2]);
  });

  it('def names a value or a procedure; procedures, if, ifelse, repeat, for, loop and exit run', () => {
    expect(nums(run('/sq { dup mul } def 7 sq').ps.stack)).toEqual([49]);
    expect(nums(run('3 4 lt { 1 } { 2 } ifelse').ps.stack)).toEqual([1]);
    expect(nums(run('true { 5 } if false { 6 } if').ps.stack)).toEqual([5]);
    expect(nums(run('0 1 1 10 { add } for').ps.stack)).toEqual([55]);
    expect(nums(run('1 4 { 2 mul } repeat').ps.stack)).toEqual([16]);
    expect(nums(run('0 { 1 add dup 5 eq { exit } if } loop').ps.stack)).toEqual([5]);
  });

  it('errors stop the job and come back the way the LaserWriter sent them', () => {
    const u = run('1 2 frobnicate 3').ps;
    expect(u.error).toMatchObject({ name: 'undefined', command: 'frobnicate', line: 1 });
    expect(u.messages[0]).toBe('%%[ Error: undefined; OffendingCommand: frobnicate ]%%');
    expect(nums(u.stack)).toEqual([1, 2]);
    expect(run('add').ps.error?.name).toBe('stackunderflow');
    expect(run('(a) 1 add').ps.error?.name).toBe('typecheck');
    expect(run('\n\n(never closed').ps.error).toMatchObject({ name: 'syntaxerror', line: 3 });
    expect(run('100 100 lineto').ps.error?.name).toBe('nocurrentpoint');
    expect(run('{} loop').ps.error?.name).toBe('timeout');
  });

  it('= and == send values back to the computer', () => {
    const ps = run('(hello) = 42 == /x ==').ps;
    expect(ps.messages).toEqual(['hello', '42', '/x']);
  });
});

describe('paths and painting', () => {
  it('fills a one-inch square at one inch from the corner of the page (user space: 1/72 inch, y up)', () => {
    const { device } = run('newpath 72 72 moveto 144 72 lineto 144 144 lineto 72 144 lineto closepath fill', 300);
    const b = device.bitmap.bounds()!;
    expect(b).toEqual({ x: 300, y: 3300 - 600, w: 300, h: 300 });
    expect(device.bitmap.countOn()).toBe(300 * 300);
  });

  it('curveto, closepath and fill: a filled Bézier lens', () => {
    const { device } = run('newpath 100 100 moveto 100 200 200 200 200 100 curveto closepath fill');
    expect(device.bitmap.countOn()).toBeGreaterThan(5000);
  });

  it('translate, scale and rotate change user space for what is drawn after', () => {
    const a = run('100 100 translate 2 2 scale newpath 0 0 moveto 10 0 lineto 10 10 lineto 0 10 lineto closepath fill').device.bitmap;
    expect(a.bounds()).toEqual({ x: 100, y: 792 - 120, w: 20, h: 20 });
  });

  it('stroke paints a line as wide as setlinewidth', () => {
    const { device } = run('4 setlinewidth newpath 100 100 moveto 200 100 lineto stroke');
    expect(device.bitmap.countOn()).toBe(100 * 4);
  });

  it('showpage sends the page to the engine and clears page memory', () => {
    const { device, ps } = run('newpath 10 10 moveto 20 10 lineto 20 20 lineto closepath fill showpage');
    expect(device.pages).toBe(1);
    expect(device.lastPage!.countOn()).toBeGreaterThan(0);
    expect(device.bitmap.countOn()).toBe(0);
    expect(ps.done).toBe(true);
  });
});

describe('text: findfont, scalefont, setfont, show', () => {
  it('show paints each letter from its outline at the font size, and moves the current point on by its width', () => {
    const { ps, device } = run('/BenchSans findfont 48 scalefont setfont 72 400 moveto (HOH) show currentpoint', 72);
    const [x, y] = nums(ps.stack.slice(-2)) as number[];
    const w = (outlineGlyph(BENCH_SANS, 'H').advance * 2 + outlineGlyph(BENCH_SANS, 'O').advance) * 0.048;
    expect(x).toBeCloseTo(72 + w, 0);
    expect(y).toBeCloseTo(400, 6);
    // the first H on the page is the outline filled at 48 dots to the em
    const want = new Bitmap(80, 80);
    fillPath(want, outlineGlyph(BENCH_SANS, 'H').path, { matrix: glyphMatrix(BENCH_SANS, 48, 10, 60) });
    const wb = want.bounds()!;
    const got = device.bitmap.crop(72 - 10 + wb.x, 792 - 400 - 60 + wb.y, wb.w, wb.h);
    expect(got.equals(want.crop(wb.x, wb.y, wb.w, wb.h))).toBe(true);
  });

  it('fills a letter once per size and then copies it from the font cache', () => {
    const { ps } = run('/BenchSans findfont 24 scalefont setfont 72 400 moveto (aaab) show /BenchSans findfont 36 scalefont setfont (a) show');
    expect(ps.shown.map((g) => g.rasterized)).toEqual([true, false, false, true, true]);
  });

  it('stringwidth gives the width in user space; an unknown font is substituted, with a message', () => {
    const { ps } = run('/Times-Roman findfont 10 scalefont setfont (Hi) stringwidth');
    expect(nums(ps.stack)).toEqual([+(((outlineGlyph(BENCH_SANS, 'H').advance + outlineGlyph(BENCH_SANS, 'i').advance) * 10) / 1000).toFixed(6), 0]);
    expect(ps.messages[0]).toMatch(/Times-Roman not found, using BenchSans/);
    expect(run('(x) show').ps.error?.name).toBe('invalidfont');
  });

  it('steps one object at a time, reporting the line and the work done', () => {
    const device = new PageDevice(72);
    const ps = new Interpreter({ device });
    ps.load('/BenchSans findfont\n12 scalefont setfont\n72 72 moveto (A) show\nshowpage');
    const lines: number[] = [];
    let rasterized = 0;
    for (let s = ps.step(); s; s = ps.step()) {
      lines.push(s.line);
      rasterized += s.work.glyphsRasterized;
    }
    expect(lines).toEqual([1, 1, 2, 2, 2, 3, 3, 3, 3, 3, 4]);
    expect(rasterized).toBe(1);
  });
});
