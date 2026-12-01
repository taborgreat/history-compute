/**
 * A5's Done-when list, headless:
 *  - a typed message prints right, and a tiny speed mismatch is absorbed by start-stop
 *  - a tape punched offline and fed back in sends the identical message
 *  - the tape's holes can be read by eye and match the code table
 * plus: the keyboard is the carried part born at A3b; the Telex call (dial,
 * exchange, answerback); the adapter; auto-carry from mid-message; the mission.
 */
import { describe, expect, it } from 'vitest';
import { decodeIta2, encodeIta2, fiveUnitLookup, ITA2, tapeRow5 } from '../../codes';
import { days, hours, minutes, ms, sec } from '../../core/time';
import { Keyboard } from '../../parts/keyboard';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import typewriter from '../a3b/index';
import { FIRM_NUMBER } from './common';
import station from './index';
import { ORDER } from './missions';
import type { TeleprinterModel } from './model';

const mount = (version: 'v1' | 'v2' | 'v3', message: string, params: Record<string, unknown> = {}) => {
  const b = mountHeadless(station, { version, message, params });
  return { ...b, m: b.model as TeleprinterModel };
};

/** What a teleprinter prints for a text: capitals, the code's characters only, CR LF as a new line. */
const asPrinted = (text: string, variant: 'ita2' | 'us-tty' = 'us-tty') => decodeIta2(encodeIta2(text, { variant }), { variant }).replace(/\r/g, '');

/** The far printer's page as text. */
const farPage = (m: TeleprinterModel) => m.far.carriage.lines().join('\n').trim();

describe('A5 · a typed message prints right, and a tiny speed mismatch is absorbed by start-stop', () => {
  const MSG = 'ARRIVING THURSDAY 10.15 AM. BRING THE CONTRACTS (3 COPIES).';

  it('v2: typed at the keyboard, it prints at the far end exactly', () => {
    const b = mount('v2', MSG);
    b.m.typeText(MSG);
    b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: minutes(2) });
    b.sim.runFor(sec(3));
    expect(b.message.received).toBe(asPrinted(MSG));
    expect(farPage(b.m)).toBe(asPrinted(MSG));
    // and your own printer, on the same loop, printed a copy
    expect(b.m.mine.carriage.lines().join('\n').trim()).toBe(asPrinted(MSG));
  });

  for (const err of [-0.04, -0.02, 0.02, 0.04]) {
    it(`v2: the far receiver ${err > 0 ? 'fast' : 'slow'} by ${Math.abs(err * 100)} %: start-stop re-syncs on every character, and it still prints right`, () => {
      const b = mount('v2', MSG, { clockError: err });
      b.m.typeText(MSG);
      b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: minutes(2) });
      b.sim.runFor(sec(3));
      expect(farPage(b.m)).toBe(asPrinted(MSG));
      expect(b.m.stats().garbled).toBe(0);
    });
  }

  it('v1: the same 2 % mismatch in lockstep slides off the units and garbles the message', () => {
    const text = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG';
    const exact = mount('v1', text);
    exact.model.adapter.carry!();
    exact.sim.runUntilTrue(() => exact.courier.allSent, { maxTime: minutes(5) });
    exact.sim.runFor(sec(3));
    expect(farPage(exact.m)).toBe(text);
    expect(exact.m.stats().garbled).toBe(0);

    const drifting = mount('v1', text, { clockError: 0.02 });
    drifting.model.adapter.carry!();
    drifting.sim.runUntilTrue(() => drifting.courier.allSent, { maxTime: minutes(5) });
    drifting.sim.runFor(sec(3));
    expect(drifting.m.stats().garbled).toBeGreaterThan(5);
    expect(farPage(drifting.m)).not.toBe(text);
    // the first few characters still print right: the slide takes time to build up
    // (the selector magnet's few milliseconds of lag use up part of the half-unit margin)
    expect(farPage(drifting.m).slice(0, 3)).toBe(text.slice(0, 3));
  });

  it('start-stop: the same receiver error of 2 % gives no errors however long the message', () => {
    const long = 'NOW IS THE TIME FOR ALL GOOD MEN TO COME TO THE AID OF THE PARTY. '.repeat(3).trim();
    const b = mount('v2', long, { clockError: 0.02 });
    b.m.typeText(long);
    b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: minutes(5) });
    b.sim.runFor(sec(3));
    expect(b.message.received.replace(/\n/g, ' ')).toBe(asPrinted(long));
  });
});

describe('A5 · a tape punched offline and fed back in sends the identical message', () => {
  for (const version of ['v2', 'v3'] as const) {
    it(`${version}: LOCAL, punch; then LINE${version === 'v3' ? ', dial' : ''}, and run the tape: the line carries exactly the tape`, () => {
      const MSG = 'SHIP 40 CASES BY FRIDAY. CONFIRM.';
      const b = mount(version, MSG);
      b.m.setLineMode('local');
      b.m.punchOn = true;
      b.m.punch.feedBlank(4);
      let typed = false;
      b.m.typeText(MSG, () => (typed = true));
      b.sim.runUntilTrue(() => typed && b.m.punch.idle, { maxTime: minutes(2) });
      b.m.punch.feedBlank(4);
      b.sim.runFor(sec(2));
      // offline: nothing went to the far end
      expect(b.message.received).toBe('');
      expect(b.message.sent).toBe(0);
      const tape = b.m.tearOffTape();
      expect(tape.dataCodes().length).toBeGreaterThan(MSG.length);

      b.m.setLineMode('line');
      if (version === 'v3') {
        b.m.call();
        b.m.dialNumber(FIRM_NUMBER);
        b.sim.runUntilTrue(() => !!b.m.exchange?.connected && b.m.far.motorOn, { maxTime: minutes(1) });
      }
      const sentRows: number[] = [];
      b.m.reader.sensed.on((r) => sentRows.push(r.code));
      expect(b.m.sendTape(tape)).toBe(true);
      b.sim.runUntilTrue(() => !b.m.reader.running, { maxTime: minutes(2) });
      b.sim.runFor(sec(2));
      expect(sentRows).toEqual(tape.codes());
      const variant = version === 'v3' ? 'ita2' : 'us-tty';
      expect(b.message.received).toBe(asPrinted(MSG, variant));
      expect(b.message.sent).toBe(MSG.length);
    });
  }
});

describe('A5 · the tape’s holes can be read by eye and match the code table', () => {
  it('every row of the punched tape is the code table’s pattern for that character', () => {
    const MSG = 'TAPE 1932';
    const b = mount('v3', MSG);
    b.m.setLineMode('local');
    let typed = false;
    b.m.typeText(MSG, () => (typed = true), true);
    b.sim.runUntilTrue(() => typed && b.m.punch.idle, { maxTime: minutes(1) });
    const rows = b.m.tape.codes();
    // what the operator punched, row by row: a LTRS first, then the letters, FIGS, the figures
    const expected = encodeIta2(MSG).map((u) => fiveUnitLookup(ITA2, u.char)?.combination ?? (u.code === '11111' ? 0x1f : u.code === '11011' ? 0x1b : -1));
    expect(rows.length).toBe(expected.length);
    rows.forEach((c, i) => {
      expect(b.m.tape.rowText(i)).toBe(tapeRow5(expected[i]));
      expect(c).toBe(expected[i]);
    });
    // read by eye: T is a single hole in channel 5; A two holes left of the feed hole; LTRS every hole
    expect(b.m.tape.rowText(rows.indexOf(0x10))).toBe('  ·  o');
    expect(b.m.tape.rowText(rows.indexOf(0x03))).toBe('oo·   ');
    expect(b.m.tape.rowText(0)).toBe('oo·ooo');
    // and the tape reads back as the message
    expect(b.m.tapeText()).toBe('TAPE 1932');
  });
});

describe('A5 · the keyboard is the carried part born at A3b', () => {
  it('the teleprinter’s keyboard is the same Keyboard part as the typewriter’s, in its three-bank teleprinter arrangement', () => {
    const tp = mount('v3', 'X');
    const tw = mountHeadless(typewriter, { message: 'X' });
    const twKb = (tw.model as unknown as { keyboard: Keyboard }).keyboard;
    expect(tp.m.keyboard).toBeInstanceOf(Keyboard);
    expect(twKb).toBeInstanceOf(Keyboard);
    expect(tp.m.keyboard.constructor).toBe(twKb.constructor);
    expect(tp.m.keyboard.partId).toBe('keyboard-qwerty');
    expect(tp.m.keyboard.layout.style).toBe('teleprinter');
  });
});

describe('A5 · a Telex call', () => {
  it('dialling 4372 puts the call through; WRU brings the far machine’s answerback with no one there', () => {
    const b = mount('v3', 'X');
    expect(b.m.far.motorOn).toBe(false);
    b.m.call();
    b.m.dialNumber(FIRM_NUMBER);
    b.sim.runUntilTrue(() => !!b.m.exchange?.connected, { maxTime: minutes(1) });
    expect(b.m.exchange!.number).toBe(FIRM_NUMBER);
    b.sim.runFor(sec(2));
    expect(b.m.far.motorOn).toBe(true);
    // FIGS D is WRU, "who are you?"
    b.m.keyboard.tap('figs', ms(60));
    b.sim.runFor(ms(400));
    b.m.keyboard.tap('D', ms(60));
    b.sim.runFor(sec(6));
    expect(b.m.answerback.text).toMatch(/4372 HARTMANN/);
    // it printed on both machines, the far one with no one there
    expect(b.m.mine.carriage.lines().join(' ')).toMatch(/4372 HARTMANN HBG/);
    expect(b.m.far.carriage.lines().join(' ')).toMatch(/4372 HARTMANN HBG/);
  });

  it('a wrong number is unobtainable', () => {
    const b = mount('v3', 'X');
    b.m.call();
    b.m.dialNumber('4371');
    b.sim.runFor(sec(10));
    expect(b.m.exchange!.connected).toBe(false);
    expect(b.m.exchange!.number).toBe('4371');
  });
});

describe('A5 · the message', () => {
  it('the adapter round-trips text through the real code (capitals, with the shifts)', () => {
    for (const v of ['v1', 'v2', 'v3'] as const) {
      const b = mount(v, 'x');
      const a = b.model.adapter;
      const once = a.decode(a.encode('Meet me at noon, 12.30!'));
      expect(a.decode(a.encode(once))).toBe(once);
      expect(once.startsWith('MEET ME AT NOON')).toBe(true);
    }
    const b = mount('v3', 'x');
    expect(b.model.adapter.does.route).toBe('machine');
    expect(mount('v2', 'x').model.adapter.does.route).toBe('none');
  });

  for (const v of ['v1', 'v2', 'v3'] as const) {
    it(`${v}: auto-carry sends the message through the real machine and the far end prints it`, () => {
      const b = mount(v, 'WHAT HATH GOD WROUGHT');
      b.model.adapter.carry!();
      b.sim.runUntilTrue(() => b.courier.allSent, { maxTime: minutes(10) });
      b.sim.runFor(sec(5));
      expect(b.message.received).toBe('WHAT HATH GOD WROUGHT');
      expect(b.message.trail.some((t) => t.station === 'a5' && t.step === 'encode' && t.by === 'machine')).toBe(true);
      b.sim.runFor(hours(1));
      expect(b.message.trail.some((t) => t.station === 'a5' && t.step === 'deliver' && t.by === 'person')).toBe(true);
    });
  }

  it('auto-carry picks up mid-message on a shared thread', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    thread.current!.sent = 5;
    const b = mountHeadless(station, { thread, version: 'v3' });
    expect(b.courier.peek()).toBe('H');
    b.model.adapter.carry!({ maxChars: 4 });
    b.sim.runUntilTrue(() => thread.current!.sent >= 9, { maxTime: minutes(5) });
    expect(thread.current!.sent).toBe(9);
    b.sim.runFor(sec(10));
    expect(thread.current!.received).toBe('HATH');
  });
});

describe('A5 · the mission', () => {
  it('a telex sent at night prints unattended and is delivered in the morning; the wall has the run’s numbers', () => {
    const b = mountHeadless(station, { version: 'v3' });
    const run = b.mission('overnight-telex');
    const m = b.model as TeleprinterModel;
    expect(b.message.text).toBe(ORDER);
    m.adapter.carry!();
    b.sim.runUntilTrue(() => (run.check(), run.state.goals[2]), { maxTime: minutes(20) });
    b.sim.runUntilTrue(() => (run.check(), run.state.complete), { maxTime: days(1) });
    expect(run.state.complete).toBe(true);
    expect(m.farOffice.attendedWhenPrinted).toBe(false);
    const hour = b.sim.timeOfDay(m.farOffice.deliveredAt!)!;
    expect(hour).toBeGreaterThanOrEqual(8);
    expect(hour).toBeLessThan(9);
    expect(m.farOffice.messages.filter((x) => x.from !== 'you').length).toBe(3);
    const wall = run.wallText('');
    expect(wall).toMatch(/400 characters a minute/);
    expect(wall).toMatch(/with nobody there/);
    expect(wall).toMatch(/3 other telexes/);
  });
});

