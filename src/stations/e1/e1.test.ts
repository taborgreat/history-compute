/**
 * E1's Done-when list, headless:
 *  - the highest-factor program runs to the right answer (keyed in bit by bit
 *    on the switches by the operator, as it was, then run on the clock)
 *  - changing a word in memory by the switches changes the program as it runs
 * plus: the Paper sheet has one row per cycle; the adapter round-trips; auto-
 * carry on each machine, and from mid-message; the mission completes; EDSAC
 * and the Ferranti Mark 1 run their own programs.
 */
import { describe, expect, it } from 'vitest';
import { days, minutes, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { highestFactorAnswer, KILBURN_AMENDED, KILBURN_ORIGINAL, programImage } from '../../systems/cpu/machines/baby-programs';
import { SQUARES } from '../../systems/cpu/machines/edsac-tapes';
import station from './index';
import type { BabyStation, EdsacStation, FerrantiStation } from './model';
import { MISSION_LETTER } from './missions';

function baby(params: Record<string, unknown> = {}, message?: string) {
  const b = mountHeadless(station, { version: 'v1', params, message });
  return { ...b, m: b.model as BabyStation };
}

describe('E1 v1 · the highest-factor program runs to the right answer', () => {
  it('keyed in bit by bit on the switches by the operator, then run: 2¹⁸ → 131072 in line 20 + 1', () => {
    const b = baby();
    b.m.setDetail('quiet');
    b.m.loadProgram(KILBURN_ORIGINAL, 'key');
    b.sim.runUntilTrue(() => !b.m.operator.busy, { maxTime: minutes(10) });
    // every word went in through the typewriter buttons
    expect(b.m.baby.store.snapshot()).toEqual(programImage(KILBURN_ORIGINAL));
    const keyedIn = b.sim.now;
    expect(keyedIn).toBeGreaterThan(minutes(1)); // a person's pace: minutes, not microseconds
    b.m.startProgram();
    b.sim.runUntilTrue(() => b.m.baby.stopFF, { maxTime: keyedIn + minutes(60), maxEvents: 3_000_000 });
    expect(b.m.baby.stopFF).toBe(true);
    expect(b.m.baby.CI).toBe(17);
    expect(highestFactorAnswer(KILBURN_ORIGINAL, b.m.baby.store.words)).toBe(131072);
    expect(b.m.runner.count).toBe(2_097_157);
    // at 1.44 ms an instruction: 50 minutes of the machine's time
    const ran = b.m.runner.count * b.m.baby.barUs;
    expect(ran / 6e7).toBeGreaterThan(50);
    expect(ran / 6e7).toBeLessThan(51);
  }, 60_000);

  it('the 52-minute digit period (10.33 µs) gives the 52-minute run', () => {
    const b = baby({ digitPeriod: 'run-52-minutes' });
    b.m.setDetail('quiet');
    b.m.loadProgram(KILBURN_ORIGINAL, 'at-once');
    b.m.panel.setCS('run');
    b.sim.runUntilTrue(() => b.m.baby.stopFF, { maxEvents: 3_000_000 });
    expect(Math.round(b.sim.now / 6e7)).toBe(52);
  }, 60_000);
});

describe('E1 v1 · changing a word in memory by the switches changes the program as it runs', () => {
  it('stop it mid-run, key line 21 from 1 to 2 on the switches, carry on: it tries only even numbers, and still finds 131072, in half the time', () => {
    const b = baby();
    b.m.setDetail('quiet');
    b.m.loadProgram(KILBURN_AMENDED, 'at-once');
    b.m.panel.setCS('run');
    // the first trial (b = 262143) takes 4 + 16 instructions; then b = 262142, even
    b.sim.runFor(20 * b.m.baby.barUs);
    // the operator's hand is on CS: Stop (the bar under way finishes)
    b.m.panel.setCS('stop');
    b.sim.runUntilTrue(() => !b.m.runner.running);
    const atStop = b.m.runner.count;
    expect(b.m.baby.store.readSigned(27)).toBe(262142);
    expect(b.m.baby.CI).toBeGreaterThan(0); // stopped mid-program, not reset
    // the operator keys line 21 = 2 with the switches (Man, line switches 21, KLC, button 1)
    b.m.operator.keyLines([{ line: 21, value: 2 }]);
    b.m.operator.carryOn();
    b.sim.runUntilTrue(() => b.m.baby.stopFF, { maxEvents: 3_000_000 });
    expect(b.m.baby.store.read(21)).toBe(2);
    expect(b.m.baby.store.readSigned(27)).toBe(131072);
    const ran = b.m.runner.count - atStop;
    // about 65,535 trials of 16 instructions instead of 131,071
    expect(ran).toBeGreaterThan(1_040_000);
    expect(ran).toBeLessThan(1_060_000);
  }, 60_000);

  it('buttons held while it runs write into the lines it touches: the program changes under it', () => {
    const b = baby();
    b.m.loadProgram(KILBURN_AMENDED, 'at-once');
    b.m.panel.setCS('run');
    b.sim.runFor(50 * b.m.baby.barUs);
    // holding 13, 14 and 15 turns the next instruction fetched into a Stop
    for (const k of [13, 14, 15]) b.m.panel.press(k);
    b.sim.runFor(3 * b.m.baby.barUs);
    for (const k of [13, 14, 15]) b.m.panel.release(k);
    // the lines it touched now hold Stop orders: the next time round the loop it stops
    b.sim.runFor(40 * b.m.baby.barUs);
    expect(b.m.baby.stopFF).toBe(true);
    expect(highestFactorAnswer(KILBURN_AMENDED, b.m.baby.store.words)).not.toBe(131072);
  });
});

describe('E1 v1 · the lenses', () => {
  it('Paper: one row per cycle (CI, instruction, A, store changed); Wire: the beats and the digits', () => {
    const b = baby();
    b.m.loadProgram(KILBURN_AMENDED, 'at-once');
    for (let i = 0; i < 6; i++) {
      b.m.panel.kc();
      b.sim.runToIdle();
    }
    expect(b.paper.rows.length).toBe(6);
    expect(b.paper.rows.map((r) => r.cells.ci)).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(b.paper.rows[1].cells.mem).toBe('26 ← -262143');
    expect(b.paper.columns.map((c) => c.label)).toEqual(['CI', 'instruction', 'order', 'A', 'store changed', 'test']);
    const beats = b.wire.tracks.find((t) => t.def.id === 'beats')!;
    expect(beats.marks.filter((m) => m.layer === 0).map((m) => m.text).slice(0, 4)).toEqual(['S1', 'A1', 'S2', 'A2']);
    const pickup = b.wire.tracks.find((t) => t.def.id === 'pickup')!;
    expect(pickup.samples.length).toBeGreaterThan(10);
  });
});

describe('E1 · the message', () => {
  it('v1: the operator keys the letters into lines 22–31 as teleprinter codes; a reader reads them off the monitor', () => {
    const b = baby({}, 'HELLO ADA');
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received === 'HELLO ADA', { maxTime: minutes(20) });
    expect(b.message.received).toBe('HELLO ADA');
    expect(b.m.baby.store.read(22)).toBe(20); // H in ITA2
    expect(b.message.trail.some((t) => t.step === 'hold' && t.who === 'the Williams tube store')).toBe(true);
  });

  it('v1: auto-carry picks up mid-message, ten letters to a batch', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const a = mountHeadless(station, { version: 'v1', thread });
    a.model.adapter.carry!({ maxChars: 4 });
    a.sim.runUntilTrue(() => thread.current!.received.length >= 4, { maxTime: minutes(10) });
    a.sim.runToIdle();
    expect(thread.current!.sent).toBe(4);
    const b = mountHeadless(station, { version: 'v1', thread });
    expect(b.courier.peek()).toBe(' ');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => thread.current!.sent === 21 && thread.current!.received.length >= 21, { maxTime: days(1) });
    expect(thread.current!.received).toBe('WHAT HATH GOD WROUGHT');
  });

  it('v2: a typist punches it behind the print routine; Initial Orders load the routine; EDSAC prints it', () => {
    const b = mountHeadless(station, { version: 'v2', message: 'Meet me at noon.' });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.trail.some((t) => t.step === 'deliver'), { maxTime: minutes(20), maxEvents: 3_000_000 });
    expect(b.message.received).toBe('MEET ME AT NOON.');
    expect(b.message.trail.find((t) => t.step === 'decode')?.who).toBe('the teleprinter');
  });

  it('v3: read in four characters to a line, kept on the drum, printed', () => {
    const b = mountHeadless(station, { version: 'v3', message: 'WHAT HATH GOD WROUGHT' });
    const m = b.model as FerrantiStation;
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.trail.some((t) => t.step === 'deliver'), { maxTime: minutes(20), maxEvents: 3_000_000 });
    expect(b.message.received).toBe('WHAT HATH GOD WROUGHT');
    expect(m.mk1.drum.get(14)?.[0]).toBe(m.mk1.store.read(3 * 64));
    expect(m.runner.count).toBe(3);
  });

  it('the adapters round-trip the message through each machine’s code', () => {
    for (const v of ['v1', 'v2', 'v3']) {
      const b = mountHeadless(station, { version: v });
      const a = b.model.adapter;
      expect(a.decode(a.encode('MEET AT 10'))).toBe('MEET AT 10');
    }
  });
});

describe('E1 v2 · EDSAC runs the June 1949 squares tape from the starting button', () => {
  it('prints 1 to 100, their squares and first differences', () => {
    const b = mountHeadless(station, { version: 'v2' });
    const m = b.model as EdsacStation;
    m.setDetail('quiet');
    m.loadTape(SQUARES);
    m.start();
    b.sim.runUntilTrue(() => m.edsac.halted, { maxTime: minutes(30), maxEvents: 3_000_000 });
    b.sim.runFor(sec(2));
    expect(m.edsac.printedText).toContain('100  10000    199');
  }, 30_000);
});

describe('E1 v3 · the Ferranti Mark 1 hoots', () => {
  it('Turing’s hoot loop: a pulse every 8 beats (521 cycles a second)', () => {
    const b = mountHeadless(station, { version: 'v3' });
    const m = b.model as FerrantiStation;
    const t: number[] = [];
    m.mk1.hooted.on((x) => t.push(x));
    m.hoot();
    b.sim.runFor(20_000);
    expect(t[2] - t[1]).toBe(1920);
  });
});

describe('E1 · the mission', () => {
  it('store the message, key in the search, run it: it finds the N, and the wall shows the numbers', () => {
    const b = mountHeadless(station, { version: 'v1' });
    const run = b.mission('find-a-letter');
    const m = b.model as BabyStation;
    expect(b.message.text).toBe('TEA AT TEN');
    m.loadSearch(MISSION_LETTER, 'key');
    b.sim.runUntilTrue(() => !m.operator.busy, { maxTime: minutes(15) });
    run.check();
    expect(run.state.goals[0]).toBe(true);
    m.startProgram();
    b.sim.runUntilTrue(() => m.baby.stopFF, { maxTime: b.sim.now + minutes(2) });
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/ran \d+ instructions/);
    expect(wall).toContain('pointing at line 31');
  });
});
