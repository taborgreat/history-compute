/**
 * A7's Done-when list, headless:
 *  - with echo off, typed keys don't print; with echo on, they print as the far end returns them
 *  - a 100-character line takes 10 seconds at real speed
 *  - a tape punched here loads a program at F1 and G5 (a standard eight-hole ASCII tape on the
 *    shared paper-tape part, read through any Model 33 into any host)
 * plus: the carried parts; the adapter; auto-carry from mid-message on both versions; the mission.
 */
import { describe, expect, it } from 'vitest';
import { tapeRow8, withAsciiParity } from '../../codes/ascii';
import { charTime } from '../../core/serial';
import { Sim } from '../../core/sim';
import { minutes, sec } from '../../core/time';
import { Keyboard } from '../../parts/keyboard';
import { PaperTape } from '../../parts/paper-tape';
import { partSpec } from '../../parts/registry';
import { EchoHost, MODEL33_LINE, Model33, TapeRack } from '../../systems/terminal';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { OFFLINE_MESSAGE } from './missions';
import type { A7Model } from './model';

const mount = (version: 'v1' | 'v2', message: string, params: Record<string, unknown> = {}) => {
  const b = mountHeadless(station, { version, message, params });
  return { ...b, m: b.model as A7Model };
};

describe('A7 · with echo off, typed keys don’t print; with echo on, they print as the far end returns them', () => {
  it('echo off: the computer reads every key, and nothing prints on the roll', () => {
    const b = mount('v1', 'HELLO');
    b.m.echo = false;
    b.m.typist.type('HELLO');
    b.sim.runFor(sec(4));
    expect(b.m.computer.text).toBe('HELLO');
    expect(b.m.tty.printedChars()).toBe('');
    expect(b.m.tty.carriage.column).toBe(0);
    // the Paper lens says why
    expect(b.paper.rows.length).toBe(5);
    expect(b.paper.rows.every((r) => r.cells.prints === 'nothing' && r.cells.back.startsWith('—'))).toBe(true);
  });

  it('echo on: each key prints only after the computer has read it and sent it back', () => {
    const b = mount('v1', 'HELLO');
    b.m.typist.type('HELLO');
    b.sim.runFor(sec(4));
    expect(b.m.tty.printedChars()).toBe('HELLO');
    const reads = b.m.computer.chars;
    b.m.tty.carriage.strikes.forEach((s, i) => {
      // struck after the computer read it, and at least a character time later (the echo has to come back down the line)
      expect(s.t).toBeGreaterThan(reads[i].t + charTime(MODEL33_LINE) * 0.85);
    });
    expect(b.paper.rows.map((r) => r.cells.back)).toEqual(['H (echo)', 'E (echo)', 'L (echo)', 'L (echo)', 'O (echo)']);
    expect(b.paper.rows.map((r) => r.cells.column)).toEqual(['2', '3', '4', '5', '6']);
    expect(b.paper.rows[0].cells.units).toBe('0 0001001 0 11'); // H = 1001000, b1 first; two marks: parity 0
  });

  it('switching echo off mid-line: the letters after it stop printing', () => {
    const b = mount('v1', 'ABCDEF');
    b.m.typist.type('ABC');
    b.sim.runFor(sec(3));
    b.m.echo = false;
    b.m.typist.type('DEF');
    b.sim.runFor(sec(3));
    expect(b.m.tty.printedChars()).toBe('ABC');
    expect(b.m.computer.text).toBe('ABCDEF');
  });

  it('only capitals: a message in small letters goes, and prints, as capitals', () => {
    const b = mount('v1', 'meet me');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: minutes(1) });
    b.sim.runFor(sec(2));
    expect(b.message.received).toBe('MEET ME');
    expect(b.m.tty.printedChars()).toBe('MEETME');
    expect(b.m.tty.paperText()).toBe('MEET ME');
  });
});

describe('A7 · a 100-character line takes 10 seconds at real speed', () => {
  const LINE = 'THE QUICK BROWN FOX JUMPED OVER THE LAZY DOGS BACK 1234567890 TIMES. NOW IS THE TIME FOR ALL GOOD ME'.slice(0, 100);

  it('from the tape reader, at the line’s full speed: 10.0 s from the first start unit to the last stop unit', () => {
    expect(LINE.length).toBe(100);
    const b = mount('v2', LINE);
    const tape = new PaperTape(8, 'a 100-character line');
    for (const ch of LINE) tape.append(withAsciiParity(ch.charCodeAt(0), 'even'));
    b.m.loadTape(tape);
    const starts: number[] = [];
    b.m.tty.sent.on((c) => starts.push(c.t));
    b.m.tty.setReaderLever('start');
    b.sim.runUntilTrue(() => !b.m.tty.readerRunning, { maxTime: minutes(1) });
    b.sim.runFor(sec(1));
    expect(starts.length).toBe(100);
    const lineTime = starts[99] + charTime(MODEL33_LINE) - starts[0];
    expect(lineTime).toBeCloseTo(sec(10), -2);
    // every character went back to back: one every 100 ms
    for (let i = 1; i < 100; i++) expect(starts[i] - starts[i - 1]).toBeCloseTo(charTime(MODEL33_LINE), -1);
    expect(b.m.computer.text).toBe(LINE);
  });

  it('echoed back and printed: the 100th character strikes just over 10 s after the first went out', () => {
    const b = mount('v2', LINE);
    const tape = new PaperTape(8);
    for (const ch of LINE) tape.append(withAsciiParity(ch.charCodeAt(0), 'even'));
    b.m.loadTape(tape);
    let first: number | null = null;
    b.m.tty.sent.on((c) => (first ??= c.t));
    b.m.tty.setReaderLever('start');
    b.sim.runFor(sec(12));
    const strikes = b.m.tty.carriage.strikes;
    const last = strikes[strikes.length - 1];
    expect(last.t - first!).toBeGreaterThan(sec(10));
    expect(last.t - first!).toBeLessThan(sec(10.3));
    // 72 columns: the 28 characters after the margin piled up in the last column
    expect(b.m.tty.carriage.column).toBe(71);
  });

  it('no typist can beat it: the keys lock while each character goes out', () => {
    const b = mount('v1', LINE, { cps: 30 });
    const starts: number[] = [];
    b.m.tty.sent.on((c) => starts.push(c.t));
    b.m.typist.type(LINE);
    b.sim.runFor(sec(15));
    expect(starts.length).toBe(100);
    expect(starts[99] + charTime(MODEL33_LINE) - starts[0]).toBeGreaterThanOrEqual(sec(10));
    expect(b.m.computer.text).toBe(LINE);
  });
});

describe('A7 · a tape punched here loads a program at F1 and G5', () => {
  const PROGRAM = '10 PRINT "HELLO"\n20 GOTO 10\n';

  it('punched on LOCAL it is a standard eight-hole ASCII tape: channels 1–7 the code, 8 the even-parity bit', () => {
    const b = mount('v2', 'x');
    b.m.tty.setMode('local');
    b.m.tty.setPunch(true);
    b.m.tty.hereIs(); // leader
    b.sim.runFor(sec(3));
    b.m.typist.type(PROGRAM);
    b.sim.runFor(sec(30));
    b.m.tty.hereIs(); // trailer
    b.sim.runFor(sec(3));
    const tape = b.m.tty.tearOffTape()!;
    expect(tape).toBeInstanceOf(PaperTape);
    expect(tape.channels).toBe(8);
    const want = [...PROGRAM.replace(/\n/g, '\r\n')].map((c) => withAsciiParity(c.charCodeAt(0), 'even'));
    expect(tape.dataCodes()).toEqual(want);
    // read by eye: each row is the code table's pattern, the feed hole between channels 3 and 4
    tape.dataCodes().forEach((row, i) => expect(tape.rowText(tape.codes().indexOf(row))).toBe(tapeRow8(want[i])));
    // '1' is 0110001: holes in channels 1, 5 and 6, and 8 for even parity
    expect(tape.rowText(tape.codes().indexOf(withAsciiParity(0x31, 'even')))).toBe('o  · oo o');
    // it printed on your roll too, as you typed
    expect(b.m.tty.paperText()).toBe('10 PRINT "HELLO"\n20 GOTO 10');
    // and nothing went to the computer
    expect(b.m.computer.chars.length).toBe(0);
  });

  it('kept on the rack, it reads into another machine’s host exactly, as F1’s loader and G5 would read it', () => {
    const b = mount('v2', 'x');
    b.m.tty.setMode('local');
    b.m.tty.setPunch(true);
    b.m.typist.type(PROGRAM);
    b.sim.runFor(sec(30));
    const tape = b.m.tty.tearOffTape()!;
    const rack = new TapeRack(null);
    const kept = rack.put(tape, 'a7');
    expect(kept.channels).toBe(8);
    // elsewhere: a fresh Model 33 wired to a loader (a host that just reads what the reader sends)
    const sim = new Sim();
    const tty = new Model33(sim, { set: 'ASR' });
    const loader = new EchoHost(sim, tty.port, { echo: false });
    expect(tty.loadReader(rack.take(kept.id)!)).toBe(true);
    tty.setReaderLever('start');
    sim.runFor(sec(10));
    expect(loader.chars.map((c) => c.byte)).toEqual(tape.codes());
    expect(loader.chars.every((c) => c.evenParity)).toBe(true);
    expect(loader.text).toBe(PROGRAM);
  });
});

describe('A7 · the carried parts', () => {
  it('the Model 33 is the part born here, used again at G3 and G5; its keyboard, carriage and tape are the library’s', () => {
    const spec = partSpec('teletype-33')!;
    expect(spec.bornAt).toBe('a7');
    expect(spec.showsUpAt).toEqual(expect.arrayContaining(['g3', 'g5']));
    const b = mount('v2', 'x');
    expect(b.m.tty.partId).toBe('teletype-33');
    expect(b.m.tty.keyboard).toBeInstanceOf(Keyboard);
    expect(b.m.tty.keyboard.layout.id).toBe('model-33');
    expect(b.m.tty.carriage.spec.moving).toBe('head');
    expect(b.m.tty.tape).toBeInstanceOf(PaperTape);
    expect(mount('v1', 'x').m.tty.punch).toBeNull();
  });

  it('CR and LF are separate motions on the roll', () => {
    const b = mount('v1', 'x');
    b.m.tty.setMode('local');
    b.m.typist.type('AB\rCD');
    b.sim.runFor(sec(4));
    expect(b.m.tty.carriage.line).toBe(0);
    expect(b.m.tty.paperText()).toBe('CD'); // CD struck over AB: no line feed
    b.m.typist.type('\n');
    b.sim.runFor(sec(2));
    expect(b.m.tty.carriage.line).toBe(1);
  });
});

describe('A7 · the adapter and auto-carry', () => {
  it('encodes in ASCII 1963 with even parity, capitals only, and decodes to what the computer reads', () => {
    const b = mount('v2', 'x');
    const a = b.model.adapter;
    const units = a.encode('Hi!\n');
    expect(units.map((u) => u.code)).toEqual(['0x48', '0x49', '0x21', '0x0D', '0x0A']);
    expect(units[0].bits).toEqual([0, 0, 0, 1, 0, 0, 1, 0]);
    expect(a.decode(units)).toBe('HI!\n');
    expect(a.decode(a.encode('{curly}'))).toBe('CURLY');
    expect(a.does.encode).toBe('machine');
    expect(a.does.hold).toBe('machine');
    expect(mount('v1', 'x').model.adapter.does.hold).toBe('none');
  });

  for (const version of ['v1', 'v2'] as const) {
    it(`${version}: auto-carry picks up mid-message and finishes it through the real machine`, () => {
      const thread = new ThreadStore(null);
      const msg = thread.write('Ship the tapes Friday.');
      const first = mountHeadless(station, { thread, version });
      first.model.adapter.carry!({ maxChars: 5 });
      first.sim.runUntilTrue(() => msg.sent >= 5, { maxTime: minutes(5) });
      first.sim.runFor(sec(3));
      expect(msg.sent).toBe(5);
      first.dispose();
      const second = mountHeadless(station, { thread, version });
      expect(second.courier.peek()).toBe('t');
      second.model.adapter.carry!();
      second.sim.runUntilTrue(() => second.courier.allSent, { maxTime: minutes(10) });
      second.sim.runFor(sec(10));
      expect(msg.received).toBe('SHIP THE TAPES FRIDAY.');
      const steps = msg.trail.filter((t) => t.station === 'a7').map((t) => t.step);
      expect(steps).toEqual(expect.arrayContaining(['encode', 'send', 'carry', 'decode', 'understand']));
      if (version === 'v2') {
        expect(steps).toContain('hold');
        expect((second.model as A7Model).stats().fromTape).toBeGreaterThan(0);
      }
    });
  }
});

describe('A7 · the mission', () => {
  it('punch it offline, send it when the line comes up, at ten characters a second; the wall shows the numbers', () => {
    const b = mountHeadless(station, { version: 'v2' });
    const run = b.mission('offline-tape');
    const m = b.model as A7Model;
    expect(b.message.text).toBe(OFFLINE_MESSAGE);
    expect(m.lineUp).toBe(false);
    m.adapter.carry!();
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: minutes(20), maxEvents: 2_000_000 });
    expect(run.state.goals).toEqual([true, true, true]);
    b.sim.runFor(sec(2));
    // the tape went out after the line came up, at the full ten a second
    const s = m.stats();
    expect(s.cps!).toBeCloseTo(10, 1);
    expect(s.typedLive).toBe(0);
    expect(s.folded).toBeGreaterThan(20);
    const wall = run.wallText('');
    expect(wall).toMatch(/went from the tape in \d+\.\d+ s: 10\.0 characters a second/);
    expect(wall).toMatch(/small letters went as capitals/);
    expect(b.message.received).toBe(OFFLINE_MESSAGE.toUpperCase());
  });

  it('typing it live once the line is up gets it there, but not at full speed', () => {
    const b = mountHeadless(station, { version: 'v2' });
    const run = b.mission('offline-tape');
    const m = b.model as A7Model;
    b.sim.runFor(minutes(2) + sec(1));
    expect(m.lineUp).toBe(true);
    m.typist.type(OFFLINE_MESSAGE);
    b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: minutes(10) });
    b.sim.runFor(sec(2));
    run.check();
    expect(run.state.goals).toEqual([false, true, false]);
  });
});
