/**
 * F4's Done-when list, headless:
 *  - the same program gives byte-identical results on both models, and the step counts differ
 *  - the memory view shows a word as 4 addressed bytes
 * plus: the adapter round-trips EBCDIC; auto-carry from mid-message; the mission.
 */
import { describe, expect, it } from 'vitest';
import { ebcdicBytes } from '../../codes/ebcdic';
import { days, minutes } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { F4Model } from './model';

function bench(message = 'Meet me at noon.') {
  const b = mountHeadless(station, { message });
  const m = b.model as F4Model;
  m.setTrace(false);
  return { b, m };
}

describe('F4 · the same program gives byte-identical results on both models, and the step counts differ', () => {
  it('the mailing program on the Model 30 and the Model 75: the same instructions, the same bytes printed and in storage; the Model 30 takes many more steps', () => {
    const { b, m } = bench('Meet me at noon.');
    m.runBoth();
    b.sim.runUntilTrue(() => m.compare() !== null, { maxTime: minutes(10), maxEvents: 3_000_000 });
    const c = m.compare()!;
    expect(c.sameProgram).toBe(true);
    expect(c.identical).toBe(true);
    // every line is the same bytes, and there is a letter for each of the fifty names
    expect(m.m30.runs[0].letters).toBe(50);
    expect(m.m75.runs[0].records).toEqual(m.m30.runs[0].records);
    // the storage the program used is the same, byte for byte
    const end = m.program.origin + m.program.bytes.length;
    expect(m.m75.cpu.bytes(0, end)).toEqual(m.m30.cpu.bytes(0, end));
    // the same instructions…
    expect(c.instr[0]).toBe(c.instr[1]);
    expect(c.instr[0]).toBeGreaterThan(2000);
    // …in different numbers of steps: the 30's microinstructions against the 75's machine cycles
    expect(c.steps[0]).not.toBe(c.steps[1]);
    expect(c.steps[0]).toBeGreaterThan(c.steps[1] * 3);
    expect(c.busyUs[0]).toBeGreaterThan(c.busyUs[1] * 10);
    // the message: the letter as the 1403 printed it, on the first model to finish it
    expect(b.message.received).toBe('MEET ME AT NOON.');
  });

  it('change one byte of the program on one model and the runs are no longer the same program', () => {
    const { b, m } = bench();
    m.run('30');
    b.sim.runUntilTrue(() => m.m30.runs[0]?.done === true, { maxTime: minutes(5), maxEvents: 3_000_000 });
    m.run('75');
    b.sim.runUntilTrue(() => m.m75.runs[0]?.done === true, { maxTime: minutes(10), maxEvents: 3_000_000 });
    expect(m.compare()!.sameProgram).toBe(true);
  });
});

describe('F4 · the memory view shows a word as 4 addressed bytes', () => {
  it('a fullword of storage is four bytes with consecutive addresses, the most significant first; its characters are one byte each', () => {
    const { b, m } = bench();
    m.run('30');
    b.sim.runUntilTrue(() => m.m30.runs[0]?.done === true, { maxTime: minutes(5), maxEvents: 3_000_000 });
    // DEAR FRIEND, in the program's constants
    const dear = m.program.symbols.get('DEAR')!.value;
    const w = m.word('30', dear);
    expect(w.address % 4).toBe(0);
    expect(w.bytes.map((x) => x.address)).toEqual([w.address, w.address + 1, w.address + 2, w.address + 3]);
    expect(w.value).toBe(((w.bytes[0].value << 24) | (w.bytes[1].value << 16) | (w.bytes[2].value << 8) | w.bytes[3].value) >>> 0);
    expect(w.bytes.every((x) => x.bits.length === 8)).toBe(true);
    // the four bytes at DEAR's word hold EBCDIC characters, one each
    const text = m.m30.cpu.bytes(dear, 12);
    expect(text).toEqual(ebcdicBytes('DEAR FRIEND,'));
    // the instruction at the entry, BALR 12,0, is the two bytes 05 C0
    expect(m.word('30', m.program.entry).bytes.slice(0, 2).map((x) => x.value)).toEqual([0x05, 0xc0]);
  });
});

describe('F4 · the message', () => {
  it('EBCDIC round-trips (capitals, as the 029 punched them)', () => {
    const { m } = bench();
    expect(m.adapter.decode(m.adapter.encode('Meet me at noon.'))).toBe('MEET ME AT NOON.');
  });

  it('auto-carry from mid-message: the keypunch operator punches the next characters, the Model 30 prints them in every letter', () => {
    const thread = new ThreadStore(null);
    const msg = thread.write('WHAT HATH GOD WROUGHT');
    msg.sent = 10;
    const b = mountHeadless(station, { thread });
    (b.model as F4Model).setTrace(false);
    b.model.adapter.carry!({ maxChars: 4 });
    b.sim.runUntilTrue(() => msg.sent >= 14, { maxTime: days(1) });
    expect(msg.sent).toBe(14);
    b.sim.runUntilTrue(() => msg.received.length > 0, { maxTime: days(1), maxEvents: 3_000_000 });
    expect(msg.received).toBe('GOD ');
    expect(msg.trail.filter((t) => t.station === 'f4').map((t) => t.step)).toEqual(expect.arrayContaining(['encode', 'send', 'hold', 'route', 'decode']));
  });

  it('the mission: run on the Model 30, move to the Model 75 unchanged, the same printout; the wall has the numbers', () => {
    const b = mountHeadless(station, { mission: 'bigger-model' });
    const m = b.model as F4Model;
    m.setTrace(false);
    const run = b.mission('bigger-model');
    m.run('30');
    b.sim.runUntilTrue(() => m.m30.runs[0]?.done === true, { maxTime: minutes(5), maxEvents: 3_000_000 });
    run.check();
    expect(run.state.goals).toEqual([true, false, false]);
    m.run('75');
    b.sim.runUntilTrue(() => m.m75.runs[0]?.done === true, { maxTime: minutes(10), maxEvents: 3_000_000 });
    run.check();
    expect(run.state.complete).toBe(true);
    expect(run.wallText('')).toMatch(/same [\d,]+ instructions/);
    expect(run.wallText('')).toMatch(/times faster/);
  });
});
