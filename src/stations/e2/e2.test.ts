/**
 * E2's Done-when list, headless:
 *  - reading from a delay line waits for the bit's turn, and the wait shows
 *    (the Wire lens: the other words' pulses go by first, marked; the Paper
 *    row: the wait)
 *  - reading a core plane destroys and rewrites, visibly (the word's cores go
 *    to 0, sense pulses, inhibit on the 0 planes, back again; on the Wire: the
 *    half currents and the sense pulses)
 *  - a side-by-side shows access time and size for all four
 * plus: the same 32 words in all four; the drum waits too; the power cut;
 * the message carried; the mission.
 */
import { describe, expect, it } from 'vitest';
import { days, minutes, ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import type { MemoryAccess } from '../../parts/memory';
import station from './index';
import { KINDS, type E2Model } from './model';
import { POWER_MESSAGE } from './missions';

function bench(version: string, message = 'THE SAME WORDS HELD FOUR WAYS') {
  const b = mountHeadless(station, { version, message });
  return { ...b, m: b.model as E2Model };
}

describe('E2 · the same 32 words, held four ways', () => {
  it('every memory holds the same words to start with', () => {
    const { m } = bench('v1');
    for (const k of KINDS) for (let i = 0; i < 32; i++) expect(m.memories[k].peek(i), `${k} word ${i}`).toBe(m.words[i]);
  });
});

describe('E2 v1 · reading from a delay line waits for the bit’s turn, and the wait shows', () => {
  it('the wait depends on where the word is in the tube, up to one trip; the Wire shows the words going by before it; the Paper row says how long', () => {
    const { m, sim, wire, paper } = bench('v1');
    const waits: number[] = [];
    for (const w of [3, 19, 30]) {
      sim.runFor(ms(0.37));
      const expected = m.delayLine.waitFor(w);
      let got: MemoryAccess | null = null;
      m.read(w, undefined, (a) => (got = a));
      sim.runToIdle();
      expect(got!.value).toBe(m.words[w]);
      expect(got!.wait).toBeCloseTo(expected, 6);
      waits.push(got!.wait);
    }
    expect(Math.max(...waits)).toBeLessThan(m.delayLine.delay);
    expect(Math.max(...waits) - Math.min(...waits)).toBeGreaterThan(50);
    const out = wire.tracks.find((t) => t.def.id === 'out')!;
    // the words that came round first are marked as they pass, then the one we wanted, then the wait
    const passing = out.marks.filter((k) => k.layer === 0).map((k) => k.text);
    expect(passing.length).toBeGreaterThan(3);
    expect(out.marks.some((k) => k.layer === 1 && k.text === 'word 30')).toBe(true);
    expect(out.marks.some((k) => k.layer === 2 && k.text.startsWith('waiting'))).toBe(true);
    expect(out.samples.length).toBeGreaterThan(20);
    expect(paper.rows.length).toBe(3);
    expect(paper.rows[2].cells.wait).toMatch(/µs|ms/);
  });

  it('the drum waits too: up to a whole turn of 30 ms', () => {
    const { m, sim } = bench('v3');
    sim.runFor(ms(11));
    let got: MemoryAccess | null = null;
    const expected = m.drum.waitFor(25);
    m.read(25, undefined, (a) => (got = a));
    sim.runToIdle();
    expect(got!.wait).toBeCloseTo(expected, 6);
    expect(got!.wait).toBeGreaterThan(0);
    expect(got!.wait).toBeLessThan(30_000);
  });
});

describe('E2 v4 · reading a core plane destroys and rewrites, visibly', () => {
  it('half currents on one X and one Y wire; the word’s cores flip to 0 with sense pulses; inhibit on the 0 planes; written back', () => {
    const { m, sim, wire } = bench('v4');
    const addr = 7;
    const value = m.words[addr];
    expect(value).toBeGreaterThan(0);
    m.read(addr);
    const { x, y } = m.core.xy(addr);
    expect(m.core.lineCurrent('x', x)).toBe(-1);
    expect(m.core.lineCurrent('y', y)).toBe(-1);
    sim.runFor(1);
    expect(m.core.phaseAt()).toBe('sense');
    expect(m.core.peek(addr)).toBe(0); // destroyed: what the view shows now
    expect(m.core.peek(addr + 1)).toBe(m.words[addr + 1]); // the half-selected neighbour kept its bits
    sim.runFor(4);
    expect(m.core.phaseAt()).toBe('write');
    sim.runToIdle();
    expect(m.core.peek(addr)).toBe(value);
    // on the Wire: read current, the sense pulses, the write-back with inhibit
    const xs = wire.tracks.find((t) => t.def.id === 'x')!;
    expect(xs.samples.map((s) => s.v)).toEqual([0, -1, 0, 1, 0]);
    const sense = wire.tracks.find((t) => t.def.id === 'sense')!;
    expect(sense.marks[0].text).toMatch(/^planes/);
    const inh = wire.tracks.find((t) => t.def.id === 'inhibit')!;
    expect(inh.samples.some((s) => s.v === 1)).toBe(true);
  });
});

describe('E2 · a side-by-side shows access time and size for all four', () => {
  it('real figures for each, and what the bench measured for the same word', () => {
    const { m, sim } = bench('v2');
    sim.runFor(ms(3.3));
    m.readAll(12);
    sim.runToIdle();
    const rows = m.comparison();
    expect(rows.map((r) => r.kind)).toEqual(['delay-line', 'williams', 'drum', 'core']);
    for (const r of rows) {
      expect(r.bits).toBeGreaterThan(0);
      expect(r.size.length).toBeGreaterThan(10);
      expect(r.avgUs).toBeGreaterThan(0);
      expect(r.worstUs).toBeGreaterThanOrEqual(r.avgUs);
      expect(r.measuredUs).not.toBeNull();
    }
    const by = Object.fromEntries(rows.map((r) => [r.kind, r]));
    // drum slowest, core fastest; the delay line and the Williams tube in between
    expect(by.drum.avgUs).toBeGreaterThan(by['delay-line'].avgUs);
    expect(by.core.avgUs).toBeLessThan(by.williams.avgUs);
    expect(by.core.measuredUs).toBe(9);
    expect(rows.filter((r) => r.keeps).map((r) => r.kind)).toEqual(['drum', 'core']);
    // the delay line and the drum make you wait for the word to come round; the Williams tube and core reach any word
    expect(rows.filter((r) => r.comesRound).map((r) => r.kind)).toEqual(['delay-line', 'drum']);
  });
});

describe('E2 · the power cut', () => {
  it('the delay line and Williams tube lose everything; the drum and core keep theirs', () => {
    const { m, sim } = bench('v4');
    m.powerCut(sec(2));
    sim.runFor(sec(3));
    const cut = m.cuts[0];
    expect(cut.kept['delay-line']).toBeLessThan(5);
    expect(cut.kept.williams).toBeLessThan(5);
    expect(cut.kept.drum).toBe(32);
    expect(cut.kept.core).toBe(32);
  });
});

describe('E2 · the message', () => {
  it('auto-carry writes the letters into the memory and reads them back, waiting for each', () => {
    for (const v of ['v1', 'v2', 'v3', 'v4']) {
      const b = mountHeadless(station, { version: v, message: 'SOS' });
      b.model.adapter.carry!();
      b.sim.runToIdle();
      expect(b.message.received, v).toBe('SOS');
      expect(b.message.trail.some((t) => t.step === 'hold')).toBe(true);
    }
  });

  it('picks up mid-message, 32 words at a time', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT AND WHAT HAS HE MADE OF IT');
    const a = mountHeadless(station, { version: 'v3', thread });
    a.model.adapter.carry!({ maxChars: 5 });
    a.sim.runToIdle();
    expect(thread.current!.sent).toBe(5);
    const b = mountHeadless(station, { version: 'v1', thread });
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => thread.current!.sent === thread.current!.text.length, { maxTime: days(1) });
    b.sim.runToIdle();
    expect(thread.current!.received).toBe('WHAT HATH GOD WROUGHT AND WHAT HAS HE MADE OF IT');
  });
});

describe('E2 · the mission: keep a message safe through a power cut', () => {
  it('write it to core, cut the power, read it back: only core (and the slow drum) kept it; the wall shows the numbers', () => {
    const b = mountHeadless(station, { version: 'v4' });
    const run = b.mission('power-cut');
    const m = b.model as E2Model;
    expect(b.message.text).toBe(POWER_MESSAGE);
    m.writeText(POWER_MESSAGE);
    b.sim.runToIdle();
    run.check();
    expect(run.state.goals[0]).toBe(true);
    m.powerCut(sec(5));
    b.sim.runFor(sec(6));
    let back = '';
    m.readBack(POWER_MESSAGE.length, (t) => (back = t));
    b.sim.runToIdle();
    expect(back).toBe(POWER_MESSAGE);
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toContain('The core kept 32 of 32');
    expect(wall).toMatch(/mercury tank lost every pulse within one trip, 1\.12 ms/);
    expect(wall).toContain('Small and costly');
  });
});

void minutes;
