/**
 * The window system, headless: rasterop's rules and timing, the Sun's
 * terminal emulator (console(4S)'s sequences), overlapping windows moved and
 * repaired by rops with the screen always what the windows say, menus and the
 * keyboard following the pointer, and the tools' little parsers.
 */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { Bitmap } from '../../parts/glyphs/bitmap';
import {
  Desktop,
  letterLine,
  opWords,
  parseDraft,
  parseSuntools,
  PIX_CLR,
  PIX_DST,
  PIX_NOT,
  PIX_SET,
  PIX_SRC,
  RasterQueue,
  ropNow,
  ropTime,
  screenFont,
  SunTerm,
  toolArgs,
  TtyWindow,
  type RasterSpeed,
} from './index';

const SPEED: RasterSpeed = { name: 'test', setupUs: 30, lineUs: 1.2, longUs: 0.5, longShiftUs: 1, fillLongUs: 0.35, glyphUs: 6 };

describe('rasterop', () => {
  it('pixrect’s op codes: PIX_SRC 0x18, PIX_DST 0x14, PIX_NOT(op) = 0x1E & ~op', () => {
    expect(PIX_SRC).toBe(0x18);
    expect(PIX_DST).toBe(0x14);
    expect(PIX_NOT(PIX_SRC)).toBe(0x06);
    expect(PIX_SET).toBe(0x1e);
    expect(PIX_CLR).toBe(0);
    expect(opWords(PIX_SRC | PIX_DST)).toBe('PIX_SRC | PIX_DST');
    expect(opWords(PIX_NOT(PIX_SRC) & PIX_DST)).toBe('PIX_NOT(PIX_SRC) & PIX_DST');
  });

  it('the rules: copy, OR, XOR, erase, invert the destination, clear, set', () => {
    const src = Bitmap.fromRows(['##..', '#.#.']);
    const make = () => Bitmap.fromRows(['.##.', '.##.']);
    const run = (op: number, withSrc = true) => {
      const d = make();
      ropNow({ op, dest: d, dx: 0, dy: 0, w: 4, h: 2, source: withSrc ? src : null });
      return d.toRows();
    };
    expect(run(PIX_SRC)).toEqual(['##..', '#.#.']);
    expect(run(PIX_SRC | PIX_DST)).toEqual(['###.', '###.']);
    expect(run(PIX_SRC ^ PIX_DST)).toEqual(['#.#.', '##..']);
    expect(run(PIX_NOT(PIX_SRC) & PIX_DST)).toEqual(['..#.', '.#..']);
    expect(run(PIX_NOT(PIX_DST), false)).toEqual(['#..#', '#..#']);
    expect(run(PIX_CLR, false)).toEqual(['....', '....']);
    expect(run(PIX_SET, false)).toEqual(['####', '####']);
  });

  it('time: a set-up, a cost a line and a cost a 32-bit word, more when words must be shifted', () => {
    expect(ropTime(SPEED, { lines: 10, wordsPerLine: 4, shifted: false, fill: false })).toBeCloseTo(30 + 10 * (1.2 + 2 * 0.5));
    expect(ropTime(SPEED, { lines: 10, wordsPerLine: 4, shifted: true, fill: false })).toBeCloseTo(30 + 10 * (1.2 + 2 * 1));
  });

  it('the queue runs a rop over its time, a few scan lines at a time; the bits are there when its time is up', () => {
    const sim = new Sim();
    const q = new RasterQueue(sim, 640, 400, SPEED);
    const src = new Bitmap(320, 200);
    src.fillRect(0, 0, 320, 200, 1);
    const rec = q.rop({ op: PIX_SRC, source: src, dest: q.screen, dx: 0, dy: 0, w: 320, h: 200, purpose: 'show', label: 'a block', from: 'src', to: 'screen' })!;
    expect(q.screen.countOn()).toBe(0);
    sim.runFor(rec.dur / 2);
    const half = q.screen.countOn();
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(320 * 200);
    sim.runFor(rec.dur);
    expect(q.screen.countOn()).toBe(320 * 200);
    expect(rec.t1 - rec.t0).toBeCloseTo(rec.dur, 0);
    expect(rec.words).toBe(20 * 200);
  });
});

/** A terminal drawing straight into a bit map, run to idle. */
function term(rows = 5, cols = 10) {
  const sim = new Sim();
  const q = new RasterQueue(sim, 200, 100, SPEED);
  const t = new SunTerm(q, screenFont(), rows, cols, { bitmap: q.screen, x: 0, y: 0, name: 'screen' });
  t.cursorOn = false;
  const write = (s: string) => {
    t.write(s);
    sim.runFor(sec(1));
  };
  return { sim, q, t, write };
}

describe('the Sun’s terminal emulator (console(4S))', () => {
  it('prints, returns, feeds, wraps at the right margin, and scrolls at the bottom', () => {
    const { t, write } = term();
    write('hello\r\nworld\r\n');
    expect(t.text().split('\n').slice(0, 2)).toEqual(['hello', 'world']);
    write('0123456789AB');
    expect(t.grid.rowText(2)).toBe('0123456789');
    expect(t.grid.rowText(3)).toBe('AB');
    write('\r\nx\r\ny\r\n');
    // five lines: two line feeds at the bottom have scrolled hello and world away
    expect(t.text().split('\n')).toEqual(['0123456789', 'AB', 'x', 'y', '']);
  });

  it('cursor addressing, erasing, inserting and deleting lines and characters, reversed letters, ^L', () => {
    const { t, write, q } = term();
    write('aaaaa\r\nbbbbb\r\nccccc');
    write('\x1b[2;3H\x1b[K');
    expect(t.grid.rowText(1)).toBe('bb');
    write('\x1b[1;1H\x1b[L');
    expect(t.grid.rowText(0)).toBe('');
    expect(t.grid.rowText(1)).toBe('aaaaa');
    write('\x1b[M');
    expect(t.grid.rowText(0)).toBe('aaaaa');
    write('\x1b[1;2H\x1b[2P');
    expect(t.grid.rowText(0)).toBe('aaa');
    write('\x1b[1;1H\x1b[2@');
    expect(t.grid.rowText(0)).toBe('  aaa');
    write('\x1b[3;1H\x1b[J');
    expect(t.grid.rowText(2)).toBe('');
    write('\x1b[7mR\x1b[0m');
    expect(t.grid.attr(2, 0)).toBe(8);
    write('\x0c');
    expect(t.text().trim()).toBe('');
    expect(q.log.some((r) => r.purpose === 'text')).toBe(true);
  });

  it('what is drawn is what the character memory says (a redraw from it gives the same bits)', () => {
    const { t, write, q, sim } = term();
    write('line one\r\nline two\r\n\x1b[1;6Hxx\r\n\x1b[2Lnew\r\nmore\r\nand\r\nmore\r\n');
    const drawn = q.screen.clone();
    t.redraw();
    sim.runFor(sec(1));
    expect(q.screen.equals(drawn)).toBe(true);
  });

  it('ESC [ 0 r: no scrolling, the cursor wraps to the top line', () => {
    const { t, write } = term(3, 10);
    write('\x1b[0ra\r\nb\r\nc\r\nd');
    expect(t.grid.rowText(0)).toBe('d');
  });
});

function desk() {
  const sim = new Sim();
  const q = new RasterQueue(sim, 640, 480, SPEED);
  const d = new Desktop(q, { rootMenu: () => [{ label: 'One', pick: () => picked.push('one') }, { label: 'Two', pick: () => picked.push('two') }] });
  const picked: string[] = [];
  d.composeNow();
  const settle = () => sim.runUntilTrue(() => !q.busy, { within: sec(5) });
  return { sim, q, d, settle, picked };
}

describe('overlapping windows', () => {
  it('open, raise, move, close: the screen is always what the windows say, and a move is one rop of the screen', () => {
    const { q, d, settle } = desk();
    const a = d.open({ title: 'A', rect: { x: 20, y: 20, w: 200, h: 150 } });
    const b = d.open({ title: 'B', rect: { x: 120, y: 90, w: 200, h: 150 } });
    settle();
    expect(q.screen.equals(d.composed())).toBe(true);
    d.raise(a);
    settle();
    expect(d.front).toBe(a);
    expect(q.screen.equals(d.composed())).toBe(true);
    d.move(b, 300, 250);
    settle();
    expect(b.rect).toMatchObject({ x: 300, y: 250 });
    expect(q.screen.equals(d.composed())).toBe(true);
    const move = q.log.find((r) => r.purpose === 'move')!;
    expect(move.from).toBe('screen');
    expect(move.to).toBe('screen');
    expect(move.order.vertical).toBe('up'); // moving down within one bit map: the bottom line first
    d.close(a);
    settle();
    expect(q.screen.equals(d.composed())).toBe(true);
  });

  it('the keyboard follows the pointer; a window shows it has it by its title bar', () => {
    const { d, settle } = desk();
    const typed: number[] = [];
    const a = d.open({ title: 'A', rect: { x: 20, y: 20, w: 200, h: 150 }, handler: { key: (c) => typed.push(c) } });
    settle();
    d.pointerTo(60, 80);
    expect(d.focus).toBe(a);
    expect(a.focused).toBe(true);
    d.key(0x41);
    expect(typed).toEqual([0x41]);
    d.pointerTo(500, 400);
    expect(d.focus).toBe(null);
    expect(d.key(0x42)).toBe(false);
  });

  it('dragging a title bar moves the window; the right button on the background pops up the menu', () => {
    const { d, settle, picked, q } = desk();
    const a = d.open({ title: 'A', rect: { x: 20, y: 20, w: 200, h: 150 } });
    settle();
    d.pointerTo(60, 28);
    d.button(0, true);
    d.pointerTo(160, 128);
    settle();
    d.followDrag();
    settle();
    d.button(0, false);
    settle();
    expect(a.rect).toMatchObject({ x: 120, y: 120 });
    d.pointerTo(500, 400);
    d.button(2, true);
    expect(d.menu).not.toBe(null);
    d.pointerTo(d.menu!.win.rect.x + 20, d.menu!.win.rect.y + 3 + 18 + 9);
    d.button(2, false);
    settle();
    expect(picked).toEqual(['two']);
    expect(d.menu).toBe(null);
    expect(q.screen.equals(d.composed())).toBe(true);
  });

  it('a terminal in a window draws into the window’s picture and the window shows it', () => {
    const { d, settle, q } = desk();
    const w = new TtyWindow(d, { title: 'shell', x: 10, y: 10, cols: 30, rows: 6 });
    w.output('$ ls\r\nnotes\r\n$ ');
    settle();
    expect(w.term.text()).toContain('$ ls\nnotes\n$');
    expect(q.screen.equals(d.composed())).toBe(true);
    expect(q.log.some((r) => r.purpose === 'text' && r.to === w.win.pictureName)).toBe(true);
  });
});

describe('the tools’ parsers', () => {
  it('.suntools lines and their -W options (SunView’s)', () => {
    const lines = parseSuntools('# my tools\nshelltool -Wp 0 66 -Ww 80 -Wh 24 -Wl "a shell"\nmailtool -Wp 568 66 -Ws 584 555 -WP 776 0 -Wi\nshelltool -Wp 10 10 ed notes\n');
    expect(lines.length).toBe(3);
    expect(toolArgs(lines[0].slice(1))).toEqual({ x: 0, y: 66, cols: 80, rows: 24, label: 'a shell', rest: [] });
    expect(toolArgs(lines[1].slice(1))).toMatchObject({ x: 568, y: 66, w: 584, h: 555 });
    expect(toolArgs(lines[2].slice(1)).rest).toEqual(['ed', 'notes']);
  });

  it('a letter being written: its To and Subject, then its text', () => {
    expect(parseDraft('To: friend\nLunch Thursday?\n')).toEqual({ to: 'friend', subject: '', body: 'Lunch Thursday?\n' });
    expect(parseDraft('To: you@sun1\nSubject: Re: lunch\n\nYes.\n')).toEqual({ to: 'you@sun1', subject: 'Re: lunch', body: 'Yes.\n' });
  });

  it('a letter’s line in the list: who, when, and its subject or first words', () => {
    const letter = 'From you@sun1 Tue Oct 14 10:02:33 1986\nDate: Tue, 14 Oct 86 10:02:33 EDT\nFrom: you@sun1\nTo: friend\nSubject: lunch\n\nThursday?\n\n';
    expect(letterLine(letter)).toBe('you@sun1         Oct 14 10:02  lunch');
  });

  it('runs in its own time: a quarter of a millisecond of rops a step', () => {
    const { sim, q, d } = desk();
    d.open({ title: 'big', rect: { x: 0, y: 0, w: 600, h: 400 } });
    const t0 = sim.now;
    sim.runUntilTrue(() => !q.busy, { within: sec(1) });
    expect(sim.now - t0).toBeGreaterThan(ms(1));
  });
});
