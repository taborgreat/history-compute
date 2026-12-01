/**
 * I6's Done-when list, headless:
 *  - One message shows correctly in all three versions (read back from the dots
 *    in screen memory or on the page, letter by letter)
 *  - Scaling a bitmap font looks blocky, and the outline font stays smooth, at the same size
 *  - A short PostScript program prints the message on the simulated LaserWriter
 * plus: the adapter round-trips; auto-carry picks up mid-message; the missions
 * complete; the terminal's beam and ROM; the Font Manager's stretch.
 */
import { describe, expect, it } from 'vitest';
import { STEPS } from '../../contracts/thread';
import { days, ms, sec } from '../../core/time';
import { isBlocky, smallestStep } from '../../parts/glyphs/bitmap';
import { BENCH_SANS, outlineGlyph } from '../../parts/glyphs/outline';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { beamAt, FIELD_TIME, SCAN_TIME, VT } from './common';
import station from './index';
import { writeProgram } from './laserwriter';
import type { FontsModel } from './model';
import { readMac, readPage, readTerminal } from './recognize';

const MESSAGE = 'Arrived safely. Write back soon!';

/** Mount a version; with a thread and no message, carry on with the thread's current message. */
function mount(version: 'v1' | 'v2' | 'v3', message: string | null = MESSAGE, thread?: ThreadStore) {
  const b = mountHeadless(station, { version, message: message ?? undefined, thread });
  // (not spread: b.message is a getter)
  return Object.assign(b, { m: b.model as FontsModel });
}

function settle(b: ReturnType<typeof mount>, max = sec(120)) {
  b.sim.runUntilTrue(() => !b.m.autoRunning && !b.m.term?.busy && !b.m.mac?.busy && !b.m.printer?.busy, { maxTime: b.sim.now + max, maxEvents: 3_000_000 });
}

describe('I6 · one message shows correctly in all three versions', () => {
  it('v1: the host sends it, and the beam paints it from the character ROM: the screen’s dots read back as the message', () => {
    const b = mount('v1');
    b.model.adapter.carry!();
    settle(b);
    expect(b.message.sent).toBe(Array.from(MESSAGE).length);
    expect(b.message.received).toBe(MESSAGE);
    // read the 800 × 240 dots back, cell by cell, against the ROM's letters
    expect(readTerminal(b.m.term!)[0]).toBe(MESSAGE);
    // each letter was painted only after it was stored, on the beam's next pass over its row
    for (const p of b.m.term!.painted) expect(p.paintedAt).toBeGreaterThan(p.storedAt);
  });

  it('v2: QuickDraw draws it from the bitmap font: screen memory reads back as the message', () => {
    const b = mount('v2');
    b.model.adapter.carry!();
    settle(b);
    expect(b.message.received).toBe(MESSAGE);
    const mac = b.m.mac!;
    const draws = mac.draws.filter((d) => d.fromMessage);
    expect(readMac(mac.screen, draws, mac.family)).toBe(MESSAGE);
    // drawn at 12 point from the font's own pictures, copied by BitBLT
    expect(draws.every((d) => d.mode === 'bitmap' && d.scale === 1 && d.from === 12)).toBe(true);
  });

  it('v3: the LaserWriter prints it from outlines: the page reads back as the message', () => {
    const b = mount('v3');
    b.model.adapter.carry!();
    settle(b);
    expect(b.message.received).toBe(MESSAGE);
    const page = b.m.printer!.lastPage!;
    expect(page).toBeTruthy();
    expect(readPage(page.page, page.glyphs)).toBe(MESSAGE);
    // and the Mac's screen shows it from the same outlines, at 72 dots an inch
    const mac = b.m.mac!;
    expect(readMac(mac.screen, mac.draws, mac.family)).toBe(MESSAGE);
  });
});

describe('I6 · scaling a bitmap font looks blocky, and the outline font stays smooth, at the same size', () => {
  it('48 point on the Mac: the bitmap face has no 48-point pictures, so its 24-point ones are stretched ×2 into 2 × 2 blocks; outlines filled at 48 step one dot at a time', () => {
    const v2 = mount('v2');
    v2.m.mac!.setSize(48);
    v2.m.setMessage();
    settle(v2);
    const bm = v2.m.mac!.draws.filter((d) => d.size === 48 && d.ch.trim());
    expect(bm.length).toBeGreaterThan(10);
    expect(bm.every((d) => d.from === 24 && d.scale === 2)).toBe(true);
    const v3 = mount('v3');
    v3.m.mac!.setSize(48);
    v3.m.setMessage();
    settle(v3);
    const ol = v3.m.mac!.draws.filter((d) => d.size === 48 && d.ch.trim());
    expect(ol.length).toBe(bm.length);
    let curved = 0;
    for (let i = 0; i < bm.length; i++) {
      expect(bm[i].ch).toBe(ol[i].ch);
      // the stretched picture: every dot a 2 × 2 block, its edges stepping two dots at a time
      expect(isBlocky(bm[i].picture, 2), bm[i].ch).toBe(true);
      expect(smallestStep(bm[i].picture), bm[i].ch).toBeGreaterThanOrEqual(2);
      // the same letter filled from its outline at 48 dots to the em: where it curves, its edge steps one dot at a time
      if (outlineGlyph(BENCH_SANS, ol[i].ch).path.curves > 0) {
        curved++;
        expect(isBlocky(ol[i].picture, 2), ol[i].ch).toBe(false);
        expect(smallestStep(ol[i].picture), ol[i].ch).toBe(1);
      }
    }
    expect(curved).toBeGreaterThan(10);
  });

  it('at the sizes it has pictures for (12, 24), the bitmap face is not stretched', () => {
    const b = mount('v2');
    for (const s of [12, 24]) {
      b.m.mac!.setSize(s);
      b.m.setMessage();
    }
    settle(b);
    expect(b.m.mac!.draws.every((d) => d.scale === 1)).toBe(true);
  });
});

describe('I6 · a short PostScript program prints the message on the simulated LaserWriter', () => {
  it('a five-line program, written by hand, prints the message: the page reads back as it', () => {
    const b = mount('v3');
    const program = ['%!PS', '/BenchSans findfont 24 scalefont setfont', '72 700 moveto', `(${MESSAGE}) show`, 'showpage'].join('\n');
    b.m.print(program);
    settle(b);
    const p = b.m.printer!;
    expect(p.interp.error).toBeNull();
    expect(p.pages.length).toBe(1);
    const page = p.pages[0];
    expect(readPage(page.page, page.glyphs)).toBe(MESSAGE);
    // the letters stand where the program put them: 72 points in, 700 up, at 300 dots an inch
    expect(page.glyphs[0].x).toBe(300);
    expect(page.glyphs[0].y).toBe(Math.round(3300 - (700 * 300) / 72));
    // repeated letters came from the font cache
    expect(p.jobs[0].cached).toBeGreaterThan(0);
  });

  it('an error stops the job and comes back the LaserWriter’s way; nothing prints', () => {
    const b = mount('v3');
    b.m.print('/BenchSans findfont 24 scalefont setfont 72 700 moveto (Hi) shw showpage');
    settle(b);
    expect(b.m.printer!.interp.messages[0]).toBe('%%[ Error: undefined; OffendingCommand: shw ]%%');
    expect(b.m.printer!.pages.length).toBe(0);
  });

  it('the driver writes the document as a program, breaking long lines at spaces', () => {
    const long = 'Arrived safely after a long and tiring trip. Write back soon, and tell me all your news.';
    const out = writeProgram([{ text: long, size: 24, fromMessage: true }]);
    expect(out.source).toMatch(/findfont 24 scalefont setfont/);
    expect(out.source.match(/ show/g)!.length).toBeGreaterThan(1);
    expect(out.messageOffsets.length).toBe(Array.from(long).length);
    expect(out.source.endsWith('showpage\n')).toBe(true);
  });
});

describe('I6 · the terminal: beam, ROM, line sizes', () => {
  it('the beam sweeps 800 dots of 240 scans sixty times a second (15.734 kHz scans)', () => {
    expect(1e6 / SCAN_TIME).toBeCloseTo(15734, -1);
    expect(1e6 / FIELD_TIME).toBeCloseTo(60, 0);
    expect(beamAt(0)).toMatchObject({ field: 0, scan: 0, dot: 0, visible: true });
    expect(beamAt(SCAN_TIME * 239 + 799 * (SCAN_TIME / 1020))).toMatchObject({ scan: 239, dot: 799, visible: true });
    expect(beamAt(SCAN_TIME * 245).visible).toBe(false);
  });

  it('double width and double height show the same ROM dots twice', () => {
    const b = mount('v1', 'HELLO');
    b.model.adapter.carry!();
    settle(b);
    b.m.showAtSize('double-width');
    settle(b);
    b.m.showAtSize('double-height');
    settle(b);
    const rows = b.m.term!.rows;
    expect(rows.map((r) => r.size).slice(0, 4)).toEqual(['normal', 'double-width', 'double-top', 'double-bottom']);
    expect(readTerminal(b.m.term!).slice(0, 4)).toEqual(['HELLO', 'HELLO', 'HELLO', 'HELLO']);
    // the double-width line's dots are the normal line's, each twice across
    const r = b.m.term!.raster();
    for (let s = 0; s < VT.scansPerRow; s++)
      for (let x = 0; x < 50; x++) expect(r.get(x * 2, VT.scansPerRow + s), `scan ${s} dot ${x}`).toBe(r.get(x, s));
  });

  it('the Paper lens has ten rows per letter: scan, ROM address, ROM byte, the stretched dots', () => {
    const b = mount('v1', 'Hi');
    b.model.adapter.carry!();
    settle(b);
    expect(b.paper.rows.length).toBe(20);
    const h = b.paper.rows.filter((r) => r.cells.ch === 'H');
    expect(h.map((r) => r.cells.scan)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    expect(h[1].cells.addr).toBe('0x481');
  });
});

describe('I6 · the message', () => {
  for (const v of ['v1', 'v2', 'v3'] as const)
    it(`${v}: the adapter round-trips through ASCII and says who does each step`, () => {
      const b = mount(v);
      const a = b.model.adapter;
      for (const s of STEPS) expect(['machine', 'person', 'none']).toContain(a.does[s]);
      expect(a.does.understand).toBe('person');
      expect(a.does.decode).toBe('machine');
      expect(a.decode(a.encode('Café at noon'))).toBe('Cafe at noon');
    });

  for (const v of ['v1', 'v2', 'v3'] as const)
    it(`${v}: auto-carry picks up mid-message and sends exactly what it is asked`, () => {
      const thread = new ThreadStore(null);
      thread.write('WHAT HATH GOD WROUGHT');
      thread.current!.sent = 5;
      const b = mount(v, null, thread);
      expect(b.courier.peek()).toBe('H');
      b.model.adapter.carry!({ maxChars: 4 });
      b.sim.runUntilTrue(() => b.message.sent >= 9, { maxTime: days(1) });
      b.sim.runFor(sec(60));
      expect(b.message.sent).toBe(9);
      expect(b.message.received).toBe('HATH');
      expect(b.message.trail.some((t) => t.station === 'i6')).toBe(true);
    });
});

describe('I6 · missions', () => {
  it('v1, one grid: the message, then double width, then double height', () => {
    const b = mount('v1');
    const run = b.mission('one-grid');
    b.model.adapter.carry!();
    settle(b);
    run.check();
    expect(run.state.goals).toEqual([true, false, false]);
    b.m.showAtSize('double-width');
    b.m.showAtSize('double-height');
    settle(b);
    run.check();
    expect(run.state.complete).toBe(true);
    expect(run.wallText('')).toMatch(/2,048 bytes/);
  });

  it('v2, bitmap sizes: three sizes, one of them stretched', () => {
    const b = mount('v2');
    const run = b.mission('bitmap-sizes');
    for (const s of [12, 24, 48]) {
      b.m.mac!.setSize(s);
      b.m.setMessage();
    }
    settle(b);
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/48 point/);
    expect(wall).toMatch(/2 × 2 block/);
  });

  it('v3, three sizes: printed from outlines, every size smooth', () => {
    const b = mount('v3');
    const run = b.mission('three-sizes');
    for (const s of [12, 24, 48]) {
      b.m.mac!.setSize(s);
      b.m.setMessage();
    }
    b.m.print();
    settle(b, sec(300));
    run.check();
    expect(run.state.goals).toEqual([true, true]);
    expect(run.wallText('')).toMatch(/12, 24, 48 points/);
    // the shared message went to the printer with the first paragraph
    expect(b.message.received).toBe(MESSAGE);
  });
});

describe('I6 · the terminal’s keyboard and characters with no code', () => {
  it('what you type goes to the host, which sends it back down the line to be painted', () => {
    const b = mount('v1', '');
    const kb = b.m.keyboard!;
    for (const id of ['shift', 'H']) kb.press(id, true);
    kb.press('H', false);
    kb.press('shift', false);
    kb.press('I', true);
    kb.press('I', false);
    settle(b);
    expect(readTerminal(b.m.term!)[0]).toBe('Hi');
    expect(b.m.term!.hostLog).toEqual([0x48, 0x69]);
  });

  it('a character the host has no code for is passed over in its turn', () => {
    const b = mount('v1', 'A🙂B');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.sent >= 2, { maxTime: sec(1) });
    // the smiley went only when the A went: the courier never runs ahead of the line
    expect(b.message.sent).toBe(2);
    expect(b.m.term!.tx.queue.length + (b.m.term!.tx.idle ? 0 : 1)).toBeGreaterThan(0);
    settle(b);
    expect(b.message.sent).toBe(3);
    expect(b.message.received).toBe('AB');
  });
});

describe('I6 · timing', () => {
  it('the LaserWriter takes real time: AppleTalk, the interpreter, the engine', () => {
    const b = mount('v3');
    const t0 = b.sim.now;
    b.model.adapter.carry!();
    settle(b);
    const p = b.m.printer!;
    const job = p.jobs[0];
    expect(job.receivedAt! - job.sentAt).toBeGreaterThan(ms(5));
    expect(p.pages[0].t - t0).toBeGreaterThan(sec(7.5));
  });
});
