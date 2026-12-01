/**
 * I4 · the Xerox Alto and the Xerox Star: the Done-when list, headless.
 *
 *  - Dragging a window moves its bits by BITBLT, shown live in the bit grid:
 *    the screen memory after the drag is what BITBLT should have made of it,
 *    the window's own bits are at the new place, and the model recorded each
 *    move (its table) and shows it part-way (the band of lines copied so far).
 * Plus the Build list: a bitmapped screen backed by a bit array, two
 * overlapping windows, text from a bitmap font, Ethernet to a printer; and
 * the message carried, mid-message pickup, and both missions.
 */
import { describe, expect, it } from 'vitest';
import { ms, sec } from '../../core/time';
import { intersect } from './screen';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { I4Model } from './model';

const MESSAGE = 'Arrived safely. Write back soon.';

function until(b: { sim: { runUntilTrue(p: () => boolean, o?: { maxTime?: number; maxEvents?: number }): boolean } }, p: () => boolean, maxTime = sec(120)): boolean {
  return b.sim.runUntilTrue(p, { maxTime, maxEvents: 5_000_000 });
}

describe('I4 v1: the Alto’s screen is a bit map in memory', () => {
  it('606 × 808 dots, 38 words a scan line, 30,704 words: about half of the 64K-word memory', () => {
    const b = mountHeadless(station, { version: 'v1', message: MESSAGE });
    const m = b.model as I4Model;
    expect(m.screen.memory.width).toBe(606);
    expect(m.screen.memory.height).toBe(808);
    expect(m.screen.memory.rowWords).toBe(38);
    expect(m.screen.memory.words.length).toBe(30_704);
    expect(m.screen.memory.words.length / 65_536).toBeCloseTo(0.47, 2);
    // two windows, overlapping
    expect(m.desk.windows.length).toBe(2);
    expect(intersect(m.desk.windows[0].rect, m.desk.windows[1].rect)).not.toBeNull();
    // the screen as set up is the grey with the windows' pictures on it, back to front
    expect(m.screen.memory.equals(m.desk.composed())).toBe(true);
    b.dispose();
  });
});

describe('I4 Done when: dragging a window moves its bits by BITBLT, shown live in the bit grid', () => {
  it('the screen memory after the drag is the BITBLT result, and every move is recorded', () => {
    const b = mountHeadless(station, { version: 'v1', message: MESSAGE });
    const m = b.model as I4Model;
    const win = m.desk.windows.find((w) => w.id === 'hardcopy')!;
    const from = { ...win.rect };
    const before = m.screen.memory.clone();
    const target = { x: 120, y: 600 };
    const end = m.dragWindow('hardcopy', target.x, target.y, ms(800));
    until(b, () => b.sim.now > end && !m.screen.busy && !m.dragging);
    // the window is where it was dragged
    expect(win.rect.x).toBe(target.x);
    expect(win.rect.y).toBe(target.y);
    // its bits went with it: the rectangle at the new place holds what the old place held
    const moved = m.screen.memory.crop(win.rect.x, win.rect.y, win.rect.w, win.rect.h);
    expect(moved.equals(before.crop(from.x, from.y, from.w, from.h))).toBe(true);
    // and the whole screen is what BITBLT should have made: the grey, the letter's window, this window on top
    expect(m.screen.memory.equals(m.desk.composed())).toBe(true);
    // the moves: each a Replace of a block of screen memory onto screen memory, one after another from the old place to the new
    const moves = m.screen.log.filter((r) => r.purpose === 'move');
    expect(moves.length).toBeGreaterThan(1);
    for (const r of moves) {
      expect(r.fn).toBe(0);
      expect(r.from).toBe('screen');
      expect(r.to).toBe('screen');
      expect(r.dst.w).toBe(from.w);
      expect(r.dst.h).toBe(from.h);
      expect(r.words).toBe(r.wordsPerLine * r.lines);
    }
    expect(moves[0].src).toMatchObject({ x: from.x, y: from.y });
    expect(moves[moves.length - 1].dst).toMatchObject({ x: target.x, y: target.y });
    for (let i = 1; i < moves.length; i++) expect(moves[i].src).toMatchObject({ x: moves[i - 1].dst.x, y: moves[i - 1].dst.y });
    // moving down the screen, BITBLT takes the lines from the bottom up
    expect(moves.some((r) => r.order.vertical === 'up')).toBe(true);
    // the uncovered strips were put back by BITBLT too
    expect(m.screen.log.some((r) => r.purpose === 'repair')).toBe(true);
    // and the Paper lens has a row for each
    expect(b.paper.rows.length).toBeGreaterThanOrEqual(m.screen.log.length);
    b.dispose();
  });

  it('a move is shown live: part-way through, the band of copied lines is there in screen memory', () => {
    const b = mountHeadless(station, { version: 'v1', message: MESSAGE });
    const m = b.model as I4Model;
    m.dragWindow('hardcopy', 200, 640, ms(400));
    // run until a move is part-way
    const seen = until(b, () => {
      const r = m.screen.running;
      const p = m.screen.progress();
      return !!r && r.rec.purpose === 'move' && p !== null && p > 0.2 && p < 0.8;
    });
    expect(seen).toBe(true);
    const r = m.screen.running!;
    const band = r.blt.doneRows()!;
    expect(band.to - band.from).toBeGreaterThan(0);
    expect(band.to - band.from).toBeLessThan(r.rec.lines);
    // BITBLT's time is the Alto's: hundreds of microinstruction cycles a line, so a window takes tens of milliseconds
    expect(r.rec.dur).toBeGreaterThan(ms(10));
    expect(r.rec.dur).toBeLessThan(ms(200));
    b.dispose();
  });
});

describe('I4 v1: the mouse, the keyboard and the font', () => {
  it('the mouse’s counts move the cursor, through MOUSELOC and the keyboard handler', () => {
    const b = mountHeadless(station, { version: 'v1', message: MESSAGE });
    const m = b.model as I4Model;
    const r0 = m.mouse.read();
    m.pointTo(400, 200);
    b.sim.runFor(ms(40));
    expect(m.io.cursorX).toBe(400);
    expect(m.io.cursorY).toBe(200);
    // the display shows it from the next field
    expect(m.screen.cursor).toEqual({ x: 400, y: 200 });
    // the mouse really moved on the table: its encoders counted
    expect(m.mouse.read().x).not.toBe(r0.x);
    // the cursor stops at the screen's edge
    m.pointTo(5000, -300);
    b.sim.runFor(ms(40));
    expect(m.io.cursorX).toBe(605);
    expect(m.io.cursorY).toBe(0);
    b.dispose();
  });

  it('a key down is a 0 bit in the keyboard words; the handler makes it a character; the letter is BITBLTed from the font', () => {
    const b = mountHeadless(station, { version: 'v1', message: MESSAGE });
    const m = b.model as I4Model;
    // A is word 1 (177035B), bit 5
    m.keyboard.press('A', true);
    expect(m.io.kbd[1] & (0x8000 >> 5)).toBe(0);
    b.sim.runFor(ms(40));
    m.keyboard.press('A', false);
    expect(m.io.kbd[1] & (0x8000 >> 5)).not.toBe(0);
    b.sim.runFor(ms(100));
    expect(m.doc.paras[m.doc.body].text).toBe('a');
    const glyph = m.screen.log.find((r) => r.purpose === 'glyph');
    expect(glyph).toBeDefined();
    expect(glyph!.fn).toBe(1); // Paint: ORed in
    expect(glyph!.from).toMatch(/font’s strike/);
    // and the change went to the screen
    expect(m.screen.log.some((r) => r.purpose === 'show' && r.toScreen)).toBe(true);
    b.dispose();
  });
});

describe('I4: the message, over the Ethernet to the printer', () => {
  it('v1: typed on the Alto, sent by EFTP to EARS, printed at 500 dots an inch, read by your friend', () => {
    const b = mountHeadless(station, { version: 'v1', message: MESSAGE });
    const m = b.model as I4Model;
    m.adapter.carry!();
    until(b, () => m.friend.state === 'read', sec(300));
    expect(b.message.sent).toBe(MESSAGE.length);
    expect(b.message.received).toBe(MESSAGE);
    const job = m.printing.jobs[0];
    // the file carried the font's pictures; every packet was acknowledged
    expect(job.fontBytes).toBeGreaterThan(0);
    expect(job.acked).toBe(job.packets);
    const page = m.printing.pages[0];
    expect(page.dpi).toBe(500);
    expect(page.bitmap.width).toBe(4250);
    expect(page.bitmap.countOn()).toBeGreaterThan(1000);
    // the trail: a machine encodes, sends and carries; your friend delivers and understands
    const steps = new Map(b.message.trail.filter((t) => t.station === 'i4').map((t) => [t.step, t.by]));
    expect(steps.get('encode')).toBe('machine');
    expect(steps.get('send')).toBe('machine');
    expect(steps.get('carry')).toBe('machine');
    expect(steps.get('decode')).toBe('machine');
    expect(steps.get('deliver')).toBe('person');
    expect(steps.get('understand')).toBe('person');
    // the Wire lens shows the packets and their acknowledgments
    const seq = b.wire.sequences.find((s) => s.def.id === 'eftp')!;
    expect(seq.msgs.filter((x) => x.label.startsWith('data')).length).toBe(job.packets);
    expect(seq.msgs.filter((x) => x.label.startsWith('ack')).length).toBe(job.packets);
    b.dispose();
  });

  it('picks up mid-message: only what is left is typed and printed', () => {
    const thread = new ThreadStore(null);
    const msg = thread.write('HELLO WORLD');
    const first = thread.courier('a2', null, () => 0);
    first.advance(6);
    first.receive('HELLO ');
    const b = mountHeadless(station, { version: 'v1', thread });
    const m = b.model as I4Model;
    expect(b.courier.peek()).toBe('W');
    m.adapter.carry!();
    until(b, () => m.friend.state === 'read', sec(300));
    expect(m.doc.paras[m.doc.body].text).toBe('WORLD');
    expect(msg.sent).toBe(11);
    expect(msg.received).toBe('HELLO WORLD');
    b.dispose();
  });

  it('v2: on the Star, MOVE moves an icon’s bits by BITBLT; MOVE onto the printer prints', () => {
    const b = mountHeadless(station, { version: 'v2', message: MESSAGE });
    const m = b.model as I4Model;
    expect(m.screen.memory.width).toBe(1024);
    expect(m.screen.memory.words.length).toBe(51_712);
    const ic = m.desk.icons.find((i) => i.id === 'folder')!;
    const from = { ...ic.rect };
    const before = m.screen.memory.clone();
    const end = m.moveIcon('folder', { col: 1, row: 6 });
    until(b, () => b.sim.now > end && !m.screen.busy);
    expect(ic.rect.y).toBeGreaterThan(from.y);
    expect(m.screen.memory.crop(ic.rect.x, ic.rect.y, ic.rect.w, ic.rect.h).equals(before.crop(from.x, from.y, from.w, from.h))).toBe(true);
    expect(m.screen.memory.equals(m.desk.composed())).toBe(true);
    const move = m.screen.log.find((r) => r.purpose === 'move')!;
    expect(move.src).toMatchObject({ x: from.x, y: from.y });
    // now the letter: type it, then MOVE its icon onto the printer
    const letterAt = { ...m.desk.icons.find((i) => i.id === 'letter')!.rect };
    m.adapter.carry!();
    until(b, () => m.friend.state === 'read', sec(300));
    expect(b.message.received).toBe(MESSAGE);
    expect(m.printing.pages[0].dpi).toBe(300);
    // "The printer absorbs the document": its icon stays where it was
    expect(m.desk.icons.find((i) => i.id === 'letter')!.rect).toEqual(letterAt);
    b.dispose();
  });
});

describe('I4 missions', () => {
  for (const [id, version] of [
    ['alto-letter', 'v1'],
    ['star-letter', 'v2'],
  ] as const)
    it(`${id} can be finished with the machine as it was, and its wall has the run's numbers`, () => {
      const b = mountHeadless(station, { version, mission: id });
      const m = b.model as I4Model;
      const run = b.mission(id);
      // format the heading: 24 point, centred (v2 by the Star's keys, after clicking the heading)
      if (version === 'v1') {
        m.looks({ size: 24, align: 'centre' }, 'heading');
      } else {
        const L = m.desk.windows[0];
        m.pointTo(L.rect.x + 40, L.rect.y + 17 + 10);
        m.button(0, true);
        b.sim.runFor(ms(40));
        m.button(0, false);
        b.sim.runFor(ms(40));
        expect(m.doc.caret).toBe(0);
        m.keyboard.tap('larger-smaller', ms(70));
        b.sim.runFor(ms(200));
        m.keyboard.tap('center', ms(70));
        b.sim.runFor(ms(200));
      }
      m.adapter.carry!();
      until(b, () => {
        run.check();
        return run.state.complete;
      }, sec(600));
      expect(run.state.complete).toBe(true);
      const wall = run.wallText('');
      expect(wall).toMatch(/BITBLTs/);
      expect(wall).toMatch(/packets/);
      expect(wall).toMatch(version === 'v1' ? /never sold/ : /16,595/);
      b.dispose();
    });
});
