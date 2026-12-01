/**
 * The runner's options for fast machines, headless, on the TOY machine (the
 * Intel chips' own tests are in machines/intel.test.ts): running ahead of the
 * clock gives the same instructions at the same times for fewer events, an
 * event on the clock is seen exactly, an output runs at its exact time, the
 * machine keeps its own time; lean records; the sheet's step name.
 */
import { describe, expect, it } from 'vitest';
import { PaperRecorder } from '../../core/paper';
import { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { CpuRunner, type RunnerOptions } from './runner';
import { Toy, toyWord, TOY_ORDER_US } from './machines/toy';
import type { Preview } from './types';

/** The TOY with the hooks a machine that runs ahead gives: its own time, and a STORE to 31 (a lamp) that reaches outside. */
class TimedToy extends Toy {
  execTime: Time = 0;
  /** When each preview and execute happened: the machine's own time, and the clock's. */
  readonly seen: { what: 'preview' | 'execute'; own: Time; clock: Time }[] = [];
  /** The lamp at address 31: when it was written, on the clock. */
  readonly lamp: Time[] = [];

  constructor(readonly sim: Sim) {
    super();
    this.memory.changed.on((c) => c.addr === 31 && this.lamp.push(this.sim.now));
  }

  preview(): Preview | null {
    this.seen.push({ what: 'preview', own: this.execTime, clock: this.sim.now });
    return super.preview();
  }

  execute() {
    this.seen.push({ what: 'execute', own: this.execTime, clock: this.sim.now });
    return super.execute();
  }

  touchesOutside(p: Preview): boolean {
    return p.decoded.op === 'STORE' && p.decoded.addr === 31;
  }
}

// A ← 30; round and round: A − 1, the lamp (31) ← A, until A < 0; then [22] ← A, HALT
const PROGRAM = [toyWord('LOAD', 20), toyWord('ADD', 21), toyWord('STORE', 31), toyWord('JNEG', 5), toyWord('JUMP', 1), toyWord('STORE', 22), toyWord('HALT')];

function toy(opts: RunnerOptions = {}) {
  const sim = new Sim();
  const m = new TimedToy(sim);
  m.memory.load(PROGRAM);
  m.memory.write(20, 30);
  m.memory.write(21, 0xff);
  const runner = new CpuRunner(sim, m, opts);
  const recs: string[] = [];
  runner.cycle.on((r) => recs.push(`${r.pc} ${r.decoded.text} ${r.t0}–${r.t1}`));
  // something outside on the clock, mid-instruction: from 1,234 µs the loop counts down by 2
  sim.at(1234, () => m.memory.write(21, 0xfe, 'a person'));
  return { sim, m, runner, recs };
}

describe('the runner, running ahead of the clock (ahead)', () => {
  it('the same instructions at the same times, the event on the clock seen exactly, for far fewer events', () => {
    const exact = toy();
    exact.runner.run();
    exact.sim.runToIdle();
    const fast = toy({ ahead: 400 });
    fast.runner.run();
    fast.sim.runToIdle();
    expect(fast.m.halted).toBe(true);
    expect(fast.recs).toEqual(exact.recs);
    expect([fast.runner.count, fast.m.A, fast.m.memory.read(22), fast.runner.time]).toEqual([exact.runner.count, exact.m.A, exact.m.memory.read(22), exact.sim.now]);
    // it halted at its own time; the clock, with nothing else to do, stayed at the last event (at most `ahead` before)
    expect(fast.runner.time).toBe(exact.runner.count * TOY_ORDER_US);
    expect(fast.runner.time - fast.sim.now).toBeLessThanOrEqual(400);
    // the lamp (a STORE to 31 reaches outside) was written at the same times, each at its exact time on the clock
    expect(fast.m.lamp).toEqual(exact.m.lamp);
    expect(fast.sim.eventsRun).toBeLessThan(exact.sim.eventsRun / 2);
  });

  it('the machine keeps its own time (execTime): the start for a preview, the end for execute, ahead of the clock when running ahead', () => {
    const exact = toy();
    exact.runner.run();
    exact.sim.runToIdle();
    // one event per instruction: its own time is the clock's
    for (const s of exact.m.seen) expect(s.own).toBe(s.clock);
    const fast = toy({ ahead: 400 });
    fast.runner.run();
    fast.sim.runToIdle();
    const ahead = fast.m.seen.filter((s) => s.own > s.clock);
    expect(ahead.length).toBeGreaterThan(fast.m.seen.length / 2);
    for (const s of ahead) expect(s.own - s.clock).toBeLessThanOrEqual(400);
    // every execute at the end of its own time: TOY_ORDER_US apart, back to back
    const ends = fast.m.seen.filter((s) => s.what === 'execute').map((s) => s.own);
    ends.forEach((t, i) => expect(t).toBe((i + 1) * TOY_ORDER_US));
    expect(fast.runner.time).toBe(ends[ends.length - 1]);
  });

  it('a breakpoint stops it at the same instruction; off (0) it is one event per instruction again', () => {
    const fast = toy({ ahead: 400 });
    fast.runner.breakpoints.add(5);
    fast.runner.run();
    fast.sim.runToIdle();
    expect([fast.runner.state, fast.m.PC, fast.m.halted]).toEqual(['stopped', 5, false]);
    fast.runner.ahead = 0;
    const events = fast.sim.eventsRun;
    fast.runner.run();
    fast.sim.runToIdle();
    expect(fast.m.halted).toBe(true);
    expect(fast.sim.eventsRun - events).toBe(2); // the STORE and the HALT
  });
});

describe('the runner’s lean records and step name', () => {
  it('lean: no record nobody reads; every instruction not written is counted in the next note, listener or not', () => {
    const sim = new Sim();
    const m = new Toy();
    m.memory.load([toyWord('JUMP', 0)]);
    const paper = new PaperRecorder(sim);
    const runner = new CpuRunner(sim, m, { paper, lean: true, stepName: 'instruction' });
    expect(paper.title).toBe('TOY: one row per instruction');
    runner.trace = false;
    const seen: number[] = [];
    const off = runner.cycle.on((r) => seen.push(r.n));
    runner.run();
    sim.runFor(10 * TOY_ORDER_US);
    expect(runner.last?.n).toBe(10); // a listener wants every record
    off();
    sim.runFor(10 * TOY_ORDER_US);
    expect(runner.count).toBe(20);
    expect(runner.last?.n).toBe(10); // nobody wanted these: none built
    expect(seen.length).toBe(10);
    runner.trace = true;
    sim.runFor(TOY_ORDER_US);
    expect(paper.rows.map((r) => r.note ?? r.cells.order)).toEqual(['… 20 instructions ran too fast to write down', 'JUMP 0']);
    expect(runner.last?.n).toBe(21);
  });

  it('without the options nothing changes: every record built, one event per instruction, "cycles" on the sheet', () => {
    const sim = new Sim();
    const m = new Toy();
    m.memory.load([toyWord('JUMP', 0)]);
    const paper = new PaperRecorder(sim);
    const runner = new CpuRunner(sim, m, { paper });
    expect([runner.ahead, runner.lean, paper.title]).toEqual([0, false, 'TOY: one row per cycle']);
    runner.trace = false;
    runner.run();
    sim.runFor(5 * TOY_ORDER_US);
    expect([runner.last?.n, sim.eventsRun]).toEqual([5, 5]);
    runner.trace = true;
    sim.runFor(TOY_ORDER_US);
    expect(paper.rows[0].note).toBe('… 5 cycles ran too fast to write down');
  });
});
