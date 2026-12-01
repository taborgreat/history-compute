/**
 * M8's Done-when list, headless:
 *  - The Pascaline's carry ripples correctly through every wheel
 *  - Binary addition gives the same total as decimal
 * plus the stepped reckoner multiplying, the adapter and the missions.
 */
import { describe, expect, it } from 'vitest';
import { days, hours, minutes } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { ACCOUNTS, ACCOUNTS_TOTAL, LEIBNIZ_EXAMPLES, addBinary, fromBinary, halving, numberTable, toBinary } from './arith';
import station from './index';
import type { M8Model } from './model';
import { Pascaline } from './pascaline';
import { Sim } from '../../core/sim';

function idle(p: { busy: boolean }, sim: Sim, max = hours(2)): void {
  sim.runUntilTrue(() => !p.busy, { maxTime: sim.now + max, maxEvents: 2_000_000 });
}

describe('M8 · the Pascaline’s carry ripples correctly through every wheel', () => {
  it('zeroes Pascal’s way: every wheel to 9, then one into the units carries through all eight', () => {
    const sim = new Sim();
    const p = new Pascaline(sim);
    p.wheels.setDigits([3, 1, 4, 1, 5, 9, 2, 6]);
    const order: number[] = [];
    p.wheels.carried.on((c) => order.push(c.to));
    p.zero();
    idle(p, sim);
    expect(p.windows()).toBe('00000000');
    // the final dial: one carry into each of wheels 1…7, in order, then one off the top
    expect(order.slice(-8)).toEqual([1, 2, 3, 4, 5, 6, 7, -1]);
  });

  it('adds 1 to 9 999 999 with the stylus and the carry runs through every wheel to 10 000 000', () => {
    const sim = new Sim();
    const p = new Pascaline(sim);
    p.wheels.setValue(9_999_999);
    p.enter(1);
    idle(p, sim);
    expect(p.wheels.value()).toBe(10_000_000);
    expect(p.wheels.longestRipple).toBe(7);
  });

  it('adds the merchant’s twelve entries correctly, carrying through four wheels at once at 6 328 + 3 672', () => {
    const sim = new Sim();
    const p = new Pascaline(sim);
    for (const e of ACCOUNTS) p.enterMain(e);
    idle(p, sim);
    expect(p.wheels.value()).toBe(ACCOUNTS_TOTAL);
    expect(p.stats.longestRipple).toBe(4);
  });

  it('gets every sum right: 200 random additions through the stylus', () => {
    const sim = new Sim({ seed: 7 });
    const p = new Pascaline(sim);
    let expected = 0;
    for (let i = 0; i < 200; i++) {
      const n = sim.rng.int(10 ** (1 + sim.rng.int(7)));
      p.enter(n);
      expected = (expected + n) % 1e8;
    }
    idle(p, sim, hours(10));
    expect(p.wheels.value()).toBe(expected);
  });

  it('carries 12 deniers into a sol and 20 sols into a livre on a money Pascaline', () => {
    const sim = new Sim();
    const p = new Pascaline(sim, 'livres');
    p.enter(11); // 11 deniers
    p.enter(1); // + 1 denier = 1 sol
    idle(p, sim);
    expect(p.format(p.wheels.valueBig())).toBe('0 l. 1 s. 0 d.');
    p.wheels.setDigits([11, 19, 9]); // 9 l. 19 s. 11 d.
    p.enter(1);
    idle(p, sim);
    expect(p.format(p.wheels.valueBig())).toBe('10 l. 0 s. 0 d.');
  });

  it('subtracts by the nines’ complement: 54 321 − 12 345 = 41 976 in the complement row', () => {
    const sim = new Sim();
    const p = new Pascaline(sim);
    p.subtract(54321, 12345);
    idle(p, sim);
    expect(p.bar).toBe('complements');
    expect(p.shownBig()).toBe(41976n);
  });
});

describe('M8 · binary addition gives the same total as decimal', () => {
  it('reproduces Leibniz’s own examples of 1703', () => {
    for (const [a, b, s] of LEIBNIZ_EXAMPLES.addition) expect(addBinary(a, b).result).toBe(s);
    // his dots: 110 + 111 carries twice, 101 + 1011 four times, 1110 + 10001 not at all
    expect(LEIBNIZ_EXAMPLES.addition.map(([a, b]) => addBinary(a, b).carries)).toEqual([2, 4, 0]);
    for (const [a, b, d] of LEIBNIZ_EXAMPLES.subtraction) expect(fromBinary(a) - fromBinary(b)).toBe(fromBinary(d));
    for (const [a, b, p] of LEIBNIZ_EXAMPLES.multiplication) expect(fromBinary(a) * fromBinary(b)).toBe(fromBinary(p));
    expect(numberTable()[13].bits).toBe('001101');
    expect(numberTable()).toHaveLength(33);
  });

  it('writes a number in binary by halving', () => {
    const bits = halving(ACCOUNTS_TOTAL)
      .map((s) => s.r)
      .reverse()
      .join('');
    expect(bits).toBe(toBinary(ACCOUNTS_TOTAL));
    expect(bits).toBe('100001000011001');
  });

  it('the accounts added in binary on paper give the Pascaline’s decimal total', () => {
    const b = mountHeadless(station, { version: 'v3', message: 'x' });
    const m = b.model;
    m.addAllEntries();
    m.binary!.addAll(ACCOUNTS);
    b.sim.runUntilTrue(() => m.binary!.stats.finishedAt !== null && !m.pascaline.busy, { maxTime: hours(3), maxEvents: 2_000_000 });
    expect(m.pascaline.wheels.value()).toBe(ACCOUNTS_TOTAL);
    expect(fromBinary(m.binary!.total!)).toBe(BigInt(ACCOUNTS_TOTAL));
    expect(m.binary!.total).toBe(toBinary(m.pascaline.wheels.value()));
    expect(m.binary!.stats.entries).toBe(12);
    // the Paper lens is the column-by-column addition
    expect(b.paper.rows.length).toBe(m.binary!.stats.columns);
    expect(b.paper.rows.every((r) => Number(r.cells.digit) === (Number(r.cells.a) + Number(r.cells.b) + Number(r.cells.carryIn)) % 2)).toBe(true);
  });
});

describe('M8 · Leibniz’s stepped reckoner multiplies by repeated stepped addition', () => {
  it('4 738 × 365: five turns, shift, six turns, shift, three turns', () => {
    const b = mountHeadless(station, { version: 'v2', message: 'x' });
    const r = b.model.reckoner!;
    r.multiply(4738, 365);
    b.sim.runUntilTrue(() => r.stats.finishedAt !== null && !r.busy, { maxTime: hours(1) });
    expect(r.value()).toBe(1_729_370n);
    expect(r.stats.turns).toBe(14);
    expect(r.stats.shifts).toBe(2);
    expect(r.result.pending()).toEqual([]);
  });

  it('leaves a carry through a 9 for the hand, and the operator finishes it', () => {
    const b = mountHeadless(station, { version: 'v2', message: 'x' });
    const r = b.model.reckoner!;
    r.multiply(9999, 11); // 9999 + 99990: carries run into 9s
    b.sim.runUntilTrue(() => r.stats.finishedAt !== null && !r.busy, { maxTime: hours(1) });
    expect(r.value()).toBe(109_989n);
    expect(r.stats.handCarries).toBeGreaterThan(0);
  });

  it('random products come out right', () => {
    const b = mountHeadless(station, { version: 'v2', message: 'x', seed: 3 });
    const r = b.model.reckoner!;
    for (let k = 0; k < 6; k++) {
      const x = 1 + b.sim.rng.int(99_999_999);
      const y = 1 + b.sim.rng.int(9_999);
      r.stats.finishedAt = null;
      r.multiply(x, y);
      b.sim.runUntilTrue(() => r.stats.finishedAt !== null && !r.busy, { maxTime: b.sim.now + hours(2), maxEvents: 3_000_000 });
      expect(r.value()).toBe(BigInt(x) * BigInt(y));
    }
  });
});

describe('M8 · the message', () => {
  it('says a person does every step', () => {
    const b = mountHeadless(station, { version: 'v1', message: 'x' });
    expect(Object.values(b.model.adapter.does).every((d) => d === 'person')).toBe(true);
  });

  it('writes numbers in binary in v3, and reads them back', () => {
    const a = mountHeadless(station, { version: 'v3', message: 'x' }).model.adapter;
    const u = a.encode('Meet me at 12.');
    expect(u.find((x) => x.char === '12')?.code).toBe('1100');
    expect(a.decode(u)).toBe('Meet me at 12.');
  });

  it('carries a letter across town, a person at every step, and picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('Arrived safely. Write back soon.');
    const a = mountHeadless(station, { version: 'v1', thread });
    a.model.adapter.carry!({ maxChars: 8 });
    a.sim.runUntilTrue(() => a.message.received.length > 0, { maxTime: days(1) });
    expect(a.message.sent).toBe(8);
    expect(a.message.received).toBe('Arrived ');
    const steps = new Set(a.message.trail.filter((t) => t.station === 'm8').map((t) => t.step));
    for (const s of ['encode', 'send', 'route', 'hold', 'carry', 'deliver', 'decode', 'understand']) expect(steps.has(s as never)).toBe(true);
    expect(a.message.trail.filter((t) => t.station === 'm8').every((t) => t.by === 'person')).toBe(true);
    // the walk takes 1.5 km at 5 km/h
    const l = a.model.post.last!;
    expect(l.arrivesAt - l.departsAt).toBeCloseTo(minutes(18), -3);
    // another visit (v2) picks up where this one stopped
    const b = mountHeadless(station, { version: 'v2', thread });
    expect(b.courier.peek()).toBe('s');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.courier.allSent && b.message.received.length >= 32, { maxTime: days(1) });
    expect(b.message.received).toBe('Arrived safely. Write back soon.');
  });
});

function runMission(version: 'v1' | 'v2' | 'v3', id: string, work: (m: M8Model) => void) {
  const b = mountHeadless(station, { version });
  const run = b.mission(id);
  const m = b.model;
  b.sim.runUntilTrue(() => m.questionRead, { maxTime: hours(1) });
  work(m);
  b.sim.runUntilTrue(() => !m.pascaline.busy && !(m.reckoner?.busy ?? false) && (m.binary ? m.binary.stats.finishedAt !== null : true), {
    maxTime: b.sim.now + hours(3),
    maxEvents: 3_000_000,
  });
  m.sendAnswer();
  b.sim.runUntilTrue(() => m.answerRead !== null, { maxTime: b.sim.now + hours(2) });
  run.check();
  return { b, run };
}

describe('M8 · missions', () => {
  it('v1: the merchant’s accounts, totalled and sent back', () => {
    const { run } = runMission('v1', 'accounts', (m) => m.addAllEntries());
    expect(run.state.goals).toEqual([true, true, true, true]);
    const wall = run.wallText('');
    expect(wall).toMatch(/You dialled \d+ figures/);
    expect(wall).toMatch(/carries by themselves/);
  });

  it('v2: the astronomer’s product, multiplied and sent back', () => {
    const { run } = runMission('v2', 'days', (m) => m.reckoner!.multiply(4738, 365));
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.wallText('')).toMatch(/14 turns of the crank/);
  });

  it('v3: the total in binary, checked against the Pascaline', () => {
    const { run } = runMission('v3', 'binary', (m) => {
      m.addAllEntries();
      m.binary!.addAll(ACCOUNTS);
    });
    expect(run.state.goals).toEqual([true, true, true, true]);
    expect(run.wallText('')).toMatch(/100001000011001/);
  });
});
