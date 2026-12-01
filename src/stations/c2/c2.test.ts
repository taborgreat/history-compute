/**
 * C2's Done-when list, headless:
 *  - the Difference Engine prints the table of x² + x + 41 correctly
 *  - Note G's steps produce the correct Bernoulli number
 * plus: the warned carriage carries a run of nines in one sweep; Difference
 * Engine No. 2's half-cycles need (and get) the offset setup; negative numbers
 * as complements; Lovelace's table as printed gives the wrong B7; the letter
 * carries the message; the missions complete.
 */
import { describe, expect, it } from 'vitest';
import { days, hours, minutes, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { AnalyticalEngine, BERNOULLI } from './analytical';
import { polyLaw, setupValues, toWheels } from './diff';
import { DE2, DifferenceEngine } from './engine';
import station from './index';
import type { C2Model } from './model';
import { AS_PRINTED, LOVELACE_MEANT, NOTE_G } from './noteg';
import { Q } from './rational';
import { Sim } from '../../core/sim';

function bench(version: 'v1' | 'v2' | 'v3', opts: { message?: string; thread?: ThreadStore; params?: Record<string, unknown> } = {}) {
  const b = mountHeadless(station, { version, message: opts.message, thread: opts.thread, params: opts.params });
  return Object.assign(b, { m: b.model as C2Model });
}

const isPrime = (n: number) => {
  if (n < 2) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
};

function runResults(b: ReturnType<typeof bench>, n: number) {
  let done = false;
  b.m.runResults(n, () => (done = true));
  b.sim.runUntilTrue(() => done, { maxEvents: 5_000_000 });
}

describe('C2 · the Difference Engine prints the table of x² + x + 41 correctly', () => {
  it('No. 2 prints x² + x + 41 for x = 0 … 44, by adding alone (the first forty all prime)', () => {
    const b = bench('v2');
    b.m.setupPreset('euler');
    runResults(b, 45);
    const lines = b.m.tableLines();
    expect(lines).toHaveLength(45);
    lines.forEach((l, i) => {
      expect(l.x).toBe(BigInt(i));
      expect(l.value).toBe(BigInt(i * i + i + 41));
    });
    expect(lines.slice(0, 40).every((l) => isPrime(Number(l.value)))).toBe(true);
    expect(lines[40].value).toBe(1681n); // 41², the first that is not prime
    expect(b.m.de.turns).toBe(45 * 4);
    expect(b.m.de.carryStats().carries).toBeGreaterThan(0);
  });

  it('No. 1’s demonstration piece makes the same table, and the copyist writes every number down', () => {
    const b = bench('v1');
    b.m.setupPreset('euler');
    runResults(b, 30);
    b.sim.runUntil(b.m.de.copyistDoneAt + 1);
    const lines = b.m.tableLines();
    expect(lines.map((l) => l.value)).toEqual(Array.from({ length: 30 }, (_, i) => BigInt(i * i + i + 41)));
    // Babbage, 1822: "thirty numbers of the same table were calculated in two minutes and thirty seconds"
    expect(b.m.de.results * b.m.de.turnUs * 4).toBe(sec(150));
  });
});

describe('C2 · the carriage and the half-cycles', () => {
  it('a run of nines is carried in one sweep of the carriage (99999 + 1)', () => {
    const b = bench('v1');
    b.m.setupLaw((x) => x + 99_998n, 1, 'x + 99998');
    runResults(b, 2);
    b.sim.runUntil(b.m.de.copyistDoneAt + 1);
    expect(b.m.tableLines().map((l) => l.value)).toEqual([99_999n, 100_000n]);
    expect(b.m.de.columns[0].longestRipple).toBe(5);
    expect(b.m.de.turns).toBe(8);
  });

  it('No. 2’s half-cycles give a cubic and x⁷ correctly from the offset setup', () => {
    const b = bench('v2');
    b.m.setupPreset('cubes');
    runResults(b, 25);
    expect(b.m.tableLines().map((l) => l.value)).toEqual(Array.from({ length: 25 }, (_, i) => BigInt((i + 1) ** 3)));
    b.m.setupPreset('seventh');
    runResults(b, 30);
    expect(b.m.tableLines().map((l) => l.value)).toEqual(Array.from({ length: 30 }, (_, i) => BigInt(i + 1) ** 7n));
  });

  it('without the offset, the half-cycles would go wrong for a cubic', () => {
    const sim = new Sim();
    const de = new DifferenceEngine(sim, DE2);
    const f = polyLaw([0, 0, 0, 1]);
    de.setup(f, 1, 'cubes');
    // set every difference from the same row instead (the naive setup)
    const naive = [0n, 1n, 6n, 6n]; // f(0), Δf(0), Δ²f(0), Δ³
    naive.forEach((v, j) => de.columns[j].setValue(toWheels(v, DE2.digits)));
    let done = false;
    de.run(4, () => (done = true));
    sim.runUntilTrue(() => done, { maxEvents: 2_000_000 });
    expect(de.lines.map((l) => l.value)).not.toEqual([1n, 8n, 27n, 64n]);
    expect(setupValues(f, 4, 1)).toEqual([0n, 1n, 0n, 6n]); // D2 one row behind: Δ²f(−1) = 0
  });

  it('negative numbers are tens complements on the wheels: 100 − x² goes below zero correctly', () => {
    const b = bench('v1');
    b.m.setupLaw(polyLaw([100, 0, -1]), 0, '100 − x²');
    runResults(b, 15);
    b.sim.runUntil(b.m.de.copyistDoneAt + 1);
    expect(b.m.tableLines().map((l) => l.value)).toEqual(Array.from({ length: 15 }, (_, i) => BigInt(100 - i * i)));
    expect(b.m.de.columns[1].valueBig()).toBe(toWheels(-29n, 6)); // the first difference, −29, as 999971
  });
});

describe('C2 · Note G’s steps produce the correct Bernoulli number', () => {
  function runAE(o = LOVELACE_MEANT, n = 4) {
    const sim = new Sim();
    const ae = new AnalyticalEngine(sim, o);
    ae.load(n);
    let done = false;
    ae.run(() => (done = true));
    sim.runUntilTrue(() => done, { maxEvents: 1_000_000 });
    return { sim, ae };
  }

  it('her table, as she meant it, puts B7 = −1/30 on V24 (today’s B8)', () => {
    const { ae } = runAE();
    expect(ae.value(24).toString()).toBe('−1/30');
    expect(ae.value(24).eq(BERNOULLI[3])).toBe(true);
    // 25 cards: 1–23, the repetition of 13–23, then 24 and 25
    expect(ae.log.map((e) => e.n)).toEqual([...Array.from({ length: 23 }, (_, i) => i + 1), ...Array.from({ length: 11 }, (_, i) => i + 13), 24, 25]);
    // the values her statements of results promise, with n = 4
    const at = (k: number, pass = 0) => ae.log.find((e) => e.n === k && e.pass === pass)!.result.toString();
    expect(at(1)).toBe('8');
    expect(at(4)).toBe('7/9'); // (2n−1)/(2n+1)
    expect(at(6)).toBe('−7/18'); // A0
    expect(at(9)).toBe('4'); // A1
    expect(at(20)).toBe('14'); // A3
    expect(at(20, 1)).toBe('28/3'); // A5
    expect(at(22, 1)).toBe('1/30'); // A0 + A1B1 + A3B3 + A5B5 = −B7
    expect(ae.value(3).toString()).toBe('5'); // Operation 25: n + 1, ready for B9
  });

  it('at Babbage’s rates the 36 operations take 15 min 21 s: 15 multiplications and divisions, 21 additions and subtractions', () => {
    const { ae } = runAE();
    const t = ae.tally();
    expect(t.ops).toBe(36);
    expect(t.mul + t.div).toBe(15);
    expect(t.add).toBe(21);
    expect(t.time).toBe(minutes(15) + sec(21));
  });

  it('as printed in 1843 (operation 4 reversed, signs left aside) it gives −139/630 instead', () => {
    expect(NOTE_G[3]).toMatchObject({ op: '÷', a: { v: 5, sup: 2 }, b: { v: 4, sup: 2 } });
    expect(runAE(AS_PRINTED).ae.value(24).toString()).toBe('−139/630');
    // only operation 4 mended: the right magnitude, the sign left aside as her table does
    expect(runAE({ op4: 'corrected', sign: 'printed' }).ae.value(24).toString()).toBe('1/30');
  });

  it('the same 25 cards give B1, B3, B5 for n = 1, 2, 3, and B9 = 5/66 for n = 5', () => {
    expect(runAE(LOVELACE_MEANT, 1).ae.value(21).toString()).toBe('1/6');
    expect(runAE(LOVELACE_MEANT, 2).ae.value(22).toString()).toBe('−1/30');
    expect(runAE(LOVELACE_MEANT, 3).ae.value(23).toString()).toBe('1/42');
    expect(runAE(LOVELACE_MEANT, 5).ae.value(25).toString()).toBe('5/66');
  });

  it('run in succession from n = 1, the engine computes B1, B3, B5 and B7 itself, each from the ones before', () => {
    const sim = new Sim();
    const ae = new AnalyticalEngine(sim);
    ae.load(1, []);
    ae.continueTo = 4;
    let done = false;
    ae.run(() => (done = true));
    sim.runUntilTrue(() => done, { maxEvents: 1_000_000 });
    expect([21, 22, 23, 24].map((v) => ae.value(v).toString())).toEqual(['1/6', '−1/30', '1/42', '−1/30']);
    // her counts: 9 operation cards used for n = 1, 14 for n = 2, all 25 after
    const used = (n: number) => new Set(ae.log.filter((e) => e.forN === n).map((e) => e.n)).size;
    expect([used(1), used(2), used(3)]).toEqual([9, 14, 25]);
  });

  it('on the bench (v3), the operation and variable cards are read on the prisms as the program runs', () => {
    const b = bench('v3');
    let done = false;
    b.m.ae!.run(() => (done = true));
    b.sim.runUntilTrue(() => done, { maxEvents: 1_000_000 });
    b.sim.runToIdle();
    expect(b.m.ae!.value(24).eq(Q.of(-1, 30))).toBe(true);
    expect(b.m.ae!.opReader.count).toBe(36);
    expect(b.m.ae!.varReader.count).toBe(36 * 3);
    expect(b.paper.rows).toHaveLength(36);
  });
});

describe('C2 · the message goes by letter', () => {
  it('auto-carry writes the message in a letter and the mail carries it', () => {
    const b = bench('v2', { message: 'Meet me at noon.' });
    expect(b.m.adapter.decode(b.m.adapter.encode('Meet me at noon.'))).toBe('Meet me at noon.');
    b.m.adapter.carry!();
    b.sim.runUntilTrue(() => b.message.received.length > 0, { maxTime: days(2) });
    expect(b.message.received).toBe('Meet me at noon.');
    expect(Object.values(b.m.adapter.does).every((d) => d === 'person')).toBe(true);
    expect(b.message.trail.find((t) => t.step === 'carry' && t.station === 'c2')?.form).toMatch(/railway/);
  });

  it('picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const a = bench('v1', { thread });
    a.m.adapter.carry!({ maxChars: 4 });
    a.sim.runUntilTrue(() => thread.current!.received.length >= 4, { maxTime: days(3) });
    expect(thread.current!.sent).toBe(4);
    const b2 = bench('v1', { thread });
    expect(b2.courier.peek()).toBe(' ');
    b2.m.adapter.carry!();
    b2.sim.runUntilTrue(() => thread.current!.received.length >= 21, { maxTime: days(3) });
    expect(thread.current!.received).toBe('WHAT HATH GOD WROUGHT');
  });
});

describe('C2 · missions', () => {
  it('a table of squares, computed with no mistakes, reaches Birmingham; the wall has the numbers', () => {
    const b = bench('v2');
    const run = b.mission('squares');
    b.sim.runFor(minutes(5));
    run.check();
    expect(run.state.goals[0]).toBe(true);
    b.m.setupPreset('squares');
    runResults(b, 50);
    run.check();
    expect(run.state.goals.slice(0, 3)).toEqual([true, true, true]);
    b.m.sendTable();
    b.sim.runFor(days(1));
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/turned the crank 200 times for 50 results/);
    expect(wall).toMatch(/£17,500/);
    expect(b.message.received).toContain('50: 2500');
    void hours;
  });

  it('Note G on the Analytical Engine: B7, then the printed table’s error', () => {
    const b = bench('v3');
    const run = b.mission('note-g');
    b.m.aeRun();
    b.sim.runUntilTrue(() => b.m.ae!.results.length === 1, { maxEvents: 1_000_000 });
    run.check();
    expect(run.state.goals[0]).toBe(true);
    b.m.aeOptions({ op4: 'printed' });
    b.m.aeLoad(4);
    b.m.aeRun();
    b.sim.runUntilTrue(() => b.m.ae!.results.length === 2, { maxEvents: 1_000_000 });
    run.check();
    expect(run.state.complete).toBe(true);
    expect(run.wallText('')).toMatch(/B7 = −1\/30/);
  });
});
