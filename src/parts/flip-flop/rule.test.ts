/**
 * The flip-flop by its rule (`solve: false`): the same interface and timings as
 * the circuit's, event for event; and the flip-flop of transistors made through
 * the same factory (`face: 'transistor'`).
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../../core/rng';
import { Sim } from '../../core/sim';
import { hours, us, type Time } from '../../core/time';
import { TransistorFlipFlop } from '../transistor/flip-flop';
import { createFlipFlop, FLIP_FLOP_TIMES, FlipFlop, RuleFlipFlop, type FlipFlopBit, type FlipFlopInput } from './model';

/** Everything a flip-flop shows from outside, at one moment. */
function look(ff: FlipFlop | RuleFlipFlop) {
  return { q: ff.value, side: ff.conductingSide, neonA: ff.neon(0), neonB: ff.neon(1), flips: ff.flips, lost: ff.lost, lastChange: ff.lastChange };
}

/** Drive a flip-flop with a pulse schedule; record its events, the sim's events, and a look after every one of them. */
function drive(make: (sim: Sim) => FlipFlop | RuleFlipFlop, schedule: [Time, FlipFlopInput][]) {
  const sim = new Sim();
  const ff = make(sim);
  const log: string[] = [];
  ff.changed.on((c) => log.push(`changed ${c.q} ${c.t.toFixed(3)} ${c.by}`));
  ff.fell.on((t) => log.push(`fell ${t.toFixed(3)}`));
  ff.pulsed.on((p) => log.push(`pulsed ${p.input} ${p.t.toFixed(3)} ${p.lost}`));
  sim.onEvent((e) => log.push(`event ${e.t.toFixed(3)} ${e.label} ${JSON.stringify(look(ff))}`));
  for (const [t, input] of schedule)
    sim.at(t, () => {
      const r = input === 'set' ? ff.set() : input === 'reset' ? ff.reset() : ff.trigger();
      log.push(`${input} → ${r ?? ''} ${JSON.stringify(look(ff))}`);
    }, `pulse ${input}`);
  sim.runToIdle();
  return { log, end: look(ff) };
}

describe('flip-flop · by its rule, the same as the circuit', () => {
  it('drives event for event like the circuit, overlapping pulses and lost triggers included', () => {
    const rng = new Rng(1918);
    let lostSeen = 0;
    let bothOffSeen = 0;
    for (let run = 0; run < 12; run++) {
      const initial = (run % 2) as 0 | 1;
      const schedule: [Time, FlipFlopInput][] = [];
      let t = 1;
      for (let i = 0; i < 40; i++) {
        // gaps inside a pulse's width, about the resolving time, and well apart
        const kind = rng.int(3);
        t += kind === 0 ? rng.range(0.1, 1.4) : kind === 1 ? rng.range(2, 8) : rng.range(10, 40);
        schedule.push([t, rng.pick(['set', 'reset', 'trigger'] as const)]);
      }
      const solved = drive((sim) => createFlipFlop(sim, { name: 'pair', initial }), schedule);
      const rule = drive((sim) => createFlipFlop(sim, { name: 'pair', initial, solve: false }), schedule);
      expect(rule.log, `run ${run}`).toEqual(solved.log);
      expect(rule.end).toEqual(solved.end);
      lostSeen += solved.log.filter((l) => l.startsWith('pulsed trigger') && l.endsWith('true')).length;
      bothOffSeen += solved.log.filter((l) => l.includes('"neonA":false,"neonB":false')).length;
    }
    // the schedules did reach the hard cases: triggers lost, and both tubes cut off at once
    expect(lostSeen).toBeGreaterThan(5);
    expect(bothOffSeen).toBeGreaterThan(5);
  });

  it('a set and a reset less than a pulse apart cut both tubes off for the overlap, as the circuit solves it', () => {
    for (const solve of [true, false]) {
      const sim = new Sim();
      const ff = solve ? createFlipFlop(sim) : createFlipFlop(sim, { solve: false });
      ff.set();
      sim.runFor(us(0.5));
      ff.reset();
      expect([ff.neon(0), ff.neon(1), ff.conductingSide], `solve ${solve}`).toEqual([false, false, 0]);
      sim.runFor(us(0.6)); // the set's pulse has ended: A conducts
      expect([ff.neon(0), ff.neon(1)]).toEqual([true, false]);
      sim.runFor(us(20));
      expect(ff.value).toBe(0);
      expect(ff.flips).toBe(0);
    }
  });
});

describe('flip-flop · by its rule', () => {
  it('holds its bit until pulsed, changes over in a microsecond, and has no circuit', () => {
    const sim = new Sim();
    const ff = createFlipFlop(sim, { solve: false, name: 'the rule' });
    expect(ff).toBeInstanceOf(RuleFlipFlop);
    expect('circuit' in ff).toBe(false);
    expect('tubes' in ff).toBe(false);
    expect(ff.value).toBe(0);
    expect([ff.neon(0), ff.neon(1)]).toEqual([true, false]);
    const t0 = sim.now;
    ff.set();
    expect(ff.conductingSide).toBe(1); // at once, as the circuit solves it
    sim.runUntilTrue(() => ff.value === 1, { within: us(5) });
    expect(sim.now - t0).toBeCloseTo(FLIP_FLOP_TIMES.flipTime, 6);
    sim.runFor(hours(1));
    expect(ff.value).toBe(1);
    expect([ff.neon(0), ff.neon(1)]).toEqual([false, true]);
    ff.reset();
    sim.runFor(us(10));
    expect(ff.value).toBe(0);
    expect(ff.flips).toBe(2);
    const one = createFlipFlop(sim, { solve: false, initial: 1 });
    expect(one.value).toBe(1);
    expect(one.conductingSide).toBe(1);
  });

  it('a trigger turns it over; one within the resolving time is lost; a falling edge is a carry', () => {
    const sim = new Sim();
    const ff = createFlipFlop(sim, { solve: false });
    let carries = 0;
    ff.fell.on(() => carries++);
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      expect(ff.trigger()).toBe(true);
      sim.runFor(us(20));
      seen.push(ff.value);
    }
    expect(seen).toEqual([1, 0, 1, 0]);
    expect(carries).toBe(2);
    ff.trigger();
    sim.runFor(us(2));
    expect(ff.trigger()).toBe(false);
    expect(ff.lost).toBe(1);
  });

  it('its heaters and its Inside card are the pair’s', () => {
    const sim = new Sim();
    const rule = createFlipFlop(sim, { solve: false });
    const solved = createFlipFlop(sim);
    expect(rule.heaterWatts).toBeCloseTo(solved.heaterWatts, 9);
    const card = rule.state();
    expect(card.holds).toMatch(/tube A conducts/);
    expect(card['worked by']).toMatch(/rule/);
    expect(Object.keys(card)).toEqual(expect.arrayContaining(['changes over in', 'resolving time', 'changes', 'triggers lost', 'heaters']));
    rule.dispose();
  });
});

describe('flip-flop · one part across technologies', () => {
  it('face: transistor is the transistor part’s flip-flop, as createTransistorFlipFlop makes it', () => {
    const sim = new Sim();
    const ff = createFlipFlop(sim, { face: 'transistor', name: 'a flag', lamp: true });
    expect(ff).toBeInstanceOf(TransistorFlipFlop);
    expect(ff.name).toBe('a flag');
    expect(ff.lampOn).toBe(false);
    ff.set();
    sim.runFor(us(1));
    expect(ff.value).toBe(1);
    expect(ff.lampOn).toBe(true);
    expect(ff.flipTime).toBeCloseTo(0.115, 6);
  });

  it('every face is a FlipFlopBit: the same bit, set and reset, whatever it is made of', () => {
    const sim = new Sim();
    const bits: FlipFlopBit[] = [createFlipFlop(sim), createFlipFlop(sim, { solve: false }), createFlipFlop(sim, { face: 'transistor' })];
    for (const b of bits) b.set();
    sim.runFor(us(5));
    expect(bits.map((b) => b.value)).toEqual([1, 1, 1]);
    for (const b of bits) b.reset();
    sim.runFor(us(5));
    expect(bits.map((b) => b.value)).toEqual([0, 0, 0]);
    expect(bits.map((b) => b.flips)).toEqual([2, 2, 2]);
  });
});
