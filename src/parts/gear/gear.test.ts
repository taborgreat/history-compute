import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { DigitWheels, SteppedDrum, liftStart } from './model';

function settle(w: DigitWheels, sim: Sim): void {
  let done = false;
  w.afterSettled(() => (done = true));
  sim.runUntilTrue(() => done, { maxEvents: 100_000 });
}

describe('digit wheels: Pascal’s sautoir', () => {
  it('adds with the carry rippling through every wheel (999…9 + 1)', () => {
    const sim = new Sim();
    const w = new DigitWheels(sim, { wheels: 8, carry: 'sautoir' });
    w.setDigits([9, 9, 9, 9, 9, 9, 9, 0]);
    const carries: number[] = [];
    w.carried.on((c) => carries.push(c.to));
    w.dial(0, 1, ms(150));
    settle(w, sim);
    expect(w.value()).toBe(10_000_000);
    expect(carries).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(w.longestRipple).toBe(7);
  });

  it('carries one place after another, not all at once', () => {
    const sim = new Sim();
    const w = new DigitWheels(sim, { wheels: 6, carry: 'sautoir' });
    w.setDigits([9, 9, 9, 9, 9, 0]);
    const times: number[] = [];
    w.carried.on((c) => times.push(c.t1));
    w.dial(0, 1, ms(100));
    settle(w, sim);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeCloseTo(w.timing.fall + w.timing.kick, 3);
  });

  it('zeroes the way Pascal did: every wheel to 9, then 1 into the units', () => {
    const sim = new Sim();
    const w = new DigitWheels(sim, { wheels: 8, carry: 'sautoir' });
    w.setDigits([3, 1, 4, 1, 5, 9, 2, 6]);
    let t = 0;
    for (let i = 0; i < 8; i++) {
      const d = w.wheels[i].digit;
      sim.runUntil(t);
      t = w.dial(i, 9 - d, ms(120) * (9 - d) + 1);
    }
    settle(w, sim);
    expect(w.digits()).toEqual([9, 9, 9, 9, 9, 9, 9, 9]);
    w.dial(0, 1, ms(120));
    settle(w, sim);
    expect(w.value()).toBe(0);
    expect(w.overflows).toBe(1);
  });

  it('works in livres, sols and deniers (12 deniers a sol, 20 sols a livre)', () => {
    const sim = new Sim();
    const w = new DigitWheels(sim, { wheels: 5, radix: [12, 20, 10, 10, 10], carry: 'sautoir' });
    w.setDigits([11, 19, 9, 0, 0]); // 9 livres 19 sols 11 deniers
    w.dial(0, 1, ms(100));
    settle(w, sim);
    expect(w.digits()).toEqual([0, 0, 0, 1, 0]); // 10 livres
    expect(w.value()).toBe(10 * 240);
  });

  it('lifts the sautoir from 4 to 9 and drops it at 9 to 0', () => {
    expect(liftStart(10)).toBe(4);
    const sim = new Sim();
    const w = new DigitWheels(sim, { wheels: 2, carry: 'sautoir' });
    w.setDigits([4, 0]);
    expect(w.sautoirLift(0)).toBe(0);
    w.setDigits([9, 0]);
    expect(w.sautoirLift(0)).toBe(1);
    w.dial(0, 1, ms(100));
    sim.runFor(ms(100) + 1);
    expect(w.sautoirFalling(0)).toBe(true);
    settle(w, sim);
    expect(w.sautoirLift(0)).toBe(0);
    expect(w.value()).toBe(10);
  });
});

describe('digit wheels: Leibniz’s one-place carry', () => {
  it('carries one place in the turn, but stops at a 9 and leaves the pentagon up', () => {
    const sim = new Sim();
    const w = new DigitWheels(sim, { wheels: 6, carry: 'single' });
    w.setDigits([5, 9, 9, 0, 0, 0]); // 995
    w.add([5], { duration: ms(800) }); // + 5 → 1000, but the machine only gets to 900 with a carry pending
    settle(w, sim);
    expect(w.digits()).toEqual([0, 0, 9, 0, 0, 0]);
    expect(w.pending()).toEqual([1]);
    w.completeCarry(1);
    settle(w, sim);
    expect(w.pending()).toEqual([2]);
    w.completeCarry(2);
    settle(w, sim);
    expect(w.pending()).toEqual([]);
    expect(w.value()).toBe(1000);
    expect(w.handCarries).toBe(2);
  });

  it('adds a whole row of drum digits in one turn', () => {
    const sim = new Sim();
    const w = new DigitWheels(sim, { wheels: 8, carry: 'single' });
    w.add([8, 3, 7, 4], { duration: ms(800) }); // 4738
    settle(w, sim);
    w.add([8, 3, 7, 4], { duration: ms(800) });
    settle(w, sim);
    expect(w.value()).toBe(9476);
    w.add([8, 3, 7, 4], { offset: 1, duration: ms(800) }); // + 47380
    settle(w, sim);
    for (const i of w.pending()) {
      w.completeCarry(i);
      settle(w, sim);
    }
    expect(w.value()).toBe(9476 + 47380);
  });
});

describe('digit wheels: warned carries (Babbage)', () => {
  it('carries a run of 9s in one sweep', () => {
    const sim = new Sim();
    const w = new DigitWheels(sim, { wheels: 6, carry: 'warned' });
    w.setDigits([9, 9, 9, 9, 0, 0]);
    w.add([1], { duration: ms(400) });
    settle(w, sim);
    expect(w.pending()).toEqual([0]);
    w.sweep();
    settle(w, sim);
    expect(w.value()).toBe(10000);
    expect(w.pending()).toEqual([]);
  });

  it('still carries a run of 9s when a sweep place is given the same time as a kick (lead fix)', () => {
    const sim = new Sim();
    const w = new DigitWheels(sim, { wheels: 6, carry: 'warned', timing: { kick: ms(50), sweep: ms(50) } });
    w.setDigits([9, 9, 9, 9, 0, 0]);
    w.add([1], { duration: ms(400) });
    settle(w, sim);
    w.sweep();
    settle(w, sim);
    expect(w.value()).toBe(10000); // was 9900: each carry landed after its place was checked
    expect(w.pending()).toEqual([]);
  });
});

describe('digit wheels: Babbage’s giving column (Difference Engine No. 2)', () => {
  const T = ms(1500);
  const column = (sim: Sim) => new DigitWheels(sim, { wheels: 6, carry: 'warned', timing: { kick: ms(30), sweep: ms(45) } });

  it('a column gives its number by turning back to zero, and is restored in the next turn', () => {
    const sim = new Sim();
    const table = column(sim);
    const d1 = column(sim);
    table.setValue(41);
    d1.setValue(59);
    // turn 1: D1 gives, the table column receives
    const given = d1.give({ duration: T });
    expect(given).toEqual([9, 5, 0, 0, 0, 0]);
    table.add(given, { duration: T });
    sim.runFor(T);
    expect(d1.value()).toBe(0); // its wheels stand at zero
    expect(d1.given).toEqual([9, 5, 0, 0, 0, 0]); // the sectors hold its figures
    expect(table.value()).toBe(90); // 41 + 59 with the units' carry still only warned
    expect(table.pending()).toEqual([0]);
    // turn 2: the carriage sweeps the table column; D1 is restored
    table.sweep();
    d1.restore();
    sim.runFor(T);
    expect(table.value()).toBe(100);
    expect(d1.value()).toBe(59);
    expect(d1.given).toBeNull();
    expect(d1.carries + d1.overflows).toBe(0); // giving and restoring never carry
  });

  it('the giving wheels step back a tooth at a time, at the instants the receiving wheels step on', () => {
    const sim = new Sim();
    const table = column(sim);
    const d1 = column(sim);
    d1.setValue(304);
    const back: string[] = [];
    const on: string[] = [];
    d1.stepped.on((s) => s.cause === 'give' && back.push(`${s.wheel}@${s.t}`));
    table.stepped.on((s) => s.cause === 'tooth' && on.push(`${s.wheel}@${s.t}`));
    table.add(d1.give({ duration: T }), { duration: T });
    sim.runFor(T);
    expect(back.length).toBe(7);
    expect(back).toEqual(on);
    expect(table.value()).toBe(304);
    // the wheels' positions came back down with them
    expect(d1.wheels.map((w) => w.pos.at())).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('give(digits) gives what it is asked, never more than a wheel shows', () => {
    const sim = new Sim();
    const d = column(sim);
    d.setValue(57);
    expect(d.give([3, 9], { duration: T })).toEqual([3, 5, 0, 0, 0, 0]);
    sim.runFor(T);
    expect(d.value()).toBe(4); // 57 less the 53 it gave
    d.restore({ duration: ms(400) });
    sim.runFor(ms(400));
    expect(d.value()).toBe(57);
    // setting the wheels by hand forgets what was given
    d.give({ duration: T });
    d.setValue(5);
    expect(d.given).toBeNull();
    expect(d.restore()).toBe(sim.now);
  });
});

describe('the stepped drum', () => {
  it('has nine teeth of graded length, the longest first', () => {
    expect(SteppedDrum.toothLength(1)).toBe(1);
    expect(SteppedDrum.toothLength(9)).toBeCloseTo(1 / 9);
    const d = new SteppedDrum(new Sim(), 0);
    d.set(7);
    expect(d.teethMet).toBe(7);
    d.set(12);
    expect(d.setting).toBe(9);
  });
});
