/** The flip-flop's rule, headless: two triodes holding each other off, on the shared solver; and a counter of them. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { hours, ms, us } from '../../core/time';
import { createCounter, createFlipFlop, FLIP_FLOP_TIMES } from './model';

describe('flip-flop · Eccles and Jordan’s pair', () => {
  it('holds its bit, with nothing moving, until a pulse changes it', () => {
    const sim = new Sim();
    const ff = createFlipFlop(sim);
    expect(ff.value).toBe(0);
    expect(ff.tubes[0].conducting).toBe(true);
    expect(ff.tubes[1].conducting).toBe(false);
    // each holds the other: the cut-off tube's grid is far below cut-off
    expect(ff.tubes[1].drivingVolts).toBeLessThan(-100);
    ff.set();
    sim.runFor(us(10));
    expect(ff.value).toBe(1);
    expect(ff.tubes[1].conducting).toBe(true);
    expect(ff.tubes[0].conducting).toBe(false);
    // an hour later, untouched, it still holds 1
    sim.runFor(hours(1));
    expect(ff.value).toBe(1);
    expect(ff.neon(1)).toBe(true);
    expect(ff.neon(0)).toBe(false);
    // setting again changes nothing; reset stores 0
    ff.set();
    sim.runFor(us(10));
    expect(ff.value).toBe(1);
    expect(ff.flips).toBe(1);
    ff.reset();
    sim.runFor(us(10));
    expect(ff.value).toBe(0);
    expect(ff.neon(0)).toBe(true);
    expect(ff.neon(1)).toBe(false);
    sim.runFor(hours(1));
    expect(ff.value).toBe(0);
  });

  it('comes up holding the bit it was made with, 1 as well as 0', () => {
    const sim = new Sim();
    const one = createFlipFlop(sim, { initial: 1 });
    expect(one.value).toBe(1);
    expect(one.conductingSide).toBe(1);
    expect(one.tubes[0].conducting).toBe(false);
    expect(one.tubes[0].drivingVolts).toBeLessThan(-100);
    expect(one.settled).toBe(true);
    expect(one.tubes.map((t) => t.name)).toEqual(['flip-flop tube A', 'flip-flop tube B']);
    sim.runFor(hours(1));
    expect(one.value).toBe(1);
    const zero = createFlipFlop(sim, { initial: 0, name: 'zero' });
    expect(zero.value).toBe(0);
    expect(zero.conductingSide).toBe(0);
  });

  it('changes over in about a microsecond: a thousand times quicker than a relay', () => {
    const sim = new Sim();
    const ff = createFlipFlop(sim);
    const t0 = sim.now;
    ff.set();
    sim.runUntilTrue(() => ff.value === 1, { maxTime: ms(1) });
    expect(sim.now - t0).toBeCloseTo(FLIP_FLOP_TIMES.flipTime, 6);
    expect(sim.now - t0).toBeLessThan(us(5));
  });

  it('a trigger turns it over each time; one sooner than the resolving time is lost', () => {
    const sim = new Sim();
    const ff = createFlipFlop(sim);
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      ff.trigger();
      sim.runFor(us(20));
      seen.push(ff.value);
    }
    expect(seen).toEqual([1, 0, 1, 0]);
    ff.trigger();
    sim.runFor(us(2));
    expect(ff.trigger()).toBe(false); // too soon
    sim.runFor(us(20));
    expect(ff.value).toBe(1);
    expect(ff.lost).toBe(1);
  });

  it('the plates and grids stand where two triodes holding each other put them', () => {
    const sim = new Sim();
    const ff = createFlipFlop(sim);
    // the conducting tube's plate is low and its grid near 0 V; the other's plate high and grid well below cut-off
    expect(ff.plateVolts(0)).toBeLessThan(100);
    expect(ff.plateVolts(1)).toBeGreaterThan(180);
    expect(ff.gridVolts(0)).toBeGreaterThan(-1);
    expect(ff.gridVolts(1)).toBeLessThan(-20);
    expect(ff.heaterWatts).toBeCloseTo(2 * 6.3 * 0.3, 6);
  });
});

describe('flip-flop · a binary counter of them', () => {
  it('counts 0 to 15 and wraps round to 0', () => {
    const sim = new Sim();
    const c = createCounter(sim, { bits: 4 });
    const seen: number[] = [c.value];
    let wrapped = 0;
    c.counted.on((e) => e.wrapped && wrapped++);
    for (let i = 0; i < 17; i++) {
      c.pulse();
      sim.runFor(us(50));
      seen.push(c.value);
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0, 1]);
    expect(wrapped).toBe(1);
    expect(c.lost).toBe(0);
  });

  it('the carry ripples from stage to stage, a change-over time each: 15 + 1 takes four', () => {
    const sim = new Sim();
    const c = createCounter(sim, { bits: 4 });
    for (let i = 0; i < 15; i++) {
      c.pulse();
      sim.runFor(us(50));
    }
    expect(c.value).toBe(15);
    c.pulse();
    sim.runFor(us(50));
    expect(c.value).toBe(0);
    expect(c.lastRipple).toBeCloseTo(4 * FLIP_FLOP_TIMES.flipTime, 6);
  });

  it('pulses closer than the resolving time are lost: the first stage cannot keep up', () => {
    const sim = new Sim();
    const c = createCounter(sim, { bits: 4 });
    for (let i = 0; i < 10; i++) {
      c.pulse();
      sim.runFor(us(3));
    }
    sim.runFor(us(50));
    expect(c.lost).toBeGreaterThan(0);
    expect(c.value).toBeLessThan(10);
  });
});
