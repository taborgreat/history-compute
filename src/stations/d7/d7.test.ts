/**
 * D7's Done-when list, headless:
 *  - a cabled program computes a table of squares by repeated addition
 *  - the Then panel shows why "the program is the wiring" pushed the next idea
 * plus: the ring counters are the flip-flop part and step and carry as ENIAC's
 * did; an addition time is 200 µs; a transmitting accumulator keeps its
 * number; a negative constant subtracts; the mission (rewire for the shell's
 * climb, with both clocks); the adapter and auto-carry mid-message.
 */
import { describe, expect, it } from 'vitest';
import { hours, minutes, sec, us } from '../../core/time';
import { FlipFlop, RuleFlipFlop } from '../../parts/flip-flop/model';
import { Sim } from '../../core/sim';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import { ADDITION_TIME, OPENED_DECADE } from './eniac';
import station from './index';
import { blankSwitches, constantOf, ENIAC_BOARD, HUB } from './layout';
import type { D7Model } from './model';
import { DecadeRing } from './ring';
import { expectedTable, TRAJECTORY, type SetupSheet } from './setups';

function bench(message?: string) {
  const b = mountHeadless(station, { message });
  return { b, m: b.model as D7Model };
}

describe('D7 · a decade ring counter of flip-flops', () => {
  it('is ten flip-flop parts, one lit; each pulse moves it on one; 9 → 0 sets the decade flip-flop', () => {
    const sim = new Sim();
    const ring = new DecadeRing(sim, 'test decade');
    const stages = ring.ensure();
    sim.runFor(us(5)); // stage 0 is set with a pulse as the ring is built
    expect(stages).toHaveLength(10);
    expect(stages[0]).toBeInstanceOf(FlipFlop);
    expect(stages.map((s) => s.value)).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    let wraps = 0;
    ring.wrapped.on(() => wraps++);
    for (let k = 1; k <= 12; k++) {
      ring.pulse();
      sim.runFor(us(10)); // ENIAC's pulse time
      expect(ring.digit).toBe(k % 10);
      expect(stages.filter((s) => s.value === 1)).toHaveLength(1);
      expect(stages[k % 10].value).toBe(1);
    }
    expect(wraps).toBe(1);
    expect(ring.carry).toBe(true);
    expect(ring.decadeFF!.value).toBe(1);
  });
});

describe('D7 · the opened decade solved as circuits, the rest by the part’s rule: the same machine', () => {
  it('runs the squares event for event as with every flip-flop solved, at a fraction of the work', () => {
    const run = (params: Record<string, unknown>) => {
      const b = mountHeadless(station, { params });
      const m = b.model as D7Model;
      m.initiate();
      const events: string[] = [];
      b.sim.onEvent((e) => events.push(`${e.t} ${e.label}`));
      b.sim.runUntilTrue(() => m.clocks.runEnd !== null, { maxTime: sec(30), maxEvents: 3_000_000 });
      return { b, m, events };
    };
    const bench = run({});
    const solved = run({ flipFlops: 'circuit' });
    const opened = bench.m.eniac.acc[OPENED_DECADE.acc - 1].decades[OPENED_DECADE.decade];
    expect(opened.circuits()).not.toBeNull();
    expect(opened.stages!.every((s) => s instanceof FlipFlop)).toBe(true);
    const other = bench.m.eniac.acc[0].decades[0];
    expect(other.built).toBe(true);
    expect(other.stages!.every((s) => s instanceof RuleFlipFlop)).toBe(true);
    expect(other.circuits()).toBeNull();
    expect(bench.events.length).toBeGreaterThan(1000);
    expect(bench.events).toEqual(solved.events);
    expect(bench.m.table()).toEqual(solved.m.table());
    expect(bench.b.paper.rows.map((r) => r.cells)).toEqual(solved.b.paper.rows.map((r) => r.cells));
    expect(bench.m.clocks.runEnd! - bench.m.clocks.runStart!).toBe(solved.m.clocks.runEnd! - solved.m.clocks.runStart!);
  });
});

describe('D7 · a cabled program computes a table of squares by repeated addition', () => {
  it('the squares set-up: press the initiating pulse and the punch turns out n and n² for 1 to 10', () => {
    const { b, m } = bench();
    expect(m.plan.name).toBe('A table of squares');
    expect(m.wired.wires.length).toBeGreaterThan(5);
    m.initiate();
    b.sim.runUntilTrue(() => m.clocks.runEnd !== null, { maxTime: sec(30), maxEvents: 3_000_000 });
    expect(m.table()).toEqual(expectedTable('squares'));
    // only additions: the third accumulator went 1, 4, 9 … by adding the odd numbers the first one sent
    expect(m.eniac.acc[2].value).toBe(100);
    expect(m.eniac.acc[0].value).toBe(21); // the next odd number, ready
    // ENIAC's own time: a few addition times a line, the rest is the punch
    const run = m.clocks.runEnd! - m.clocks.runStart!;
    expect(run).toBeGreaterThan(sec(5.5));
    expect(run).toBeLessThan(sec(8));
    expect(m.eniac.additionTimes).toBeGreaterThan(30);
    expect(m.eniac.additionTimes * ADDITION_TIME).toBeLessThan(sec(0.02));
    // the Paper lens has a row for each addition time something happened in
    expect(b.paper.rows.length).toBeGreaterThan(30);
    expect(b.paper.rows.some((r) => r.cells.what.includes('A1 → A3: 19'))).toBe(true);
  });

  it('the wiring is the program: pull the cable from the punch back to the loop and it stops after one line', () => {
    const { b, m } = bench();
    m.planWire(HUB.prOut, HUB.accIn(1, 7), false);
    b.sim.runUntilTrue(() => !m.rewiring, { maxTime: hours(1) });
    expect(m.wired.has(HUB.prOut, HUB.accIn(1, 7))).toBe(false);
    m.initiate();
    b.sim.runUntilTrue(() => m.clocks.runEnd !== null, { maxTime: b.sim.now + sec(30), maxEvents: 3_000_000 });
    expect(m.table()).toEqual([[1, 1]]);
  });

  it('an addition time is 200 µs, and the sending accumulator keeps its number (its rings go once round)', () => {
    const { b, m } = bench();
    m.initiate();
    // run to the first transfer: A1 sends 1 to A3
    b.sim.runUntilTrue(() => m.eniac.acc[2].value === 1, { maxTime: sec(1), maxEvents: 2_000_000 });
    b.sim.runFor(us(200));
    expect(m.eniac.acc[0].value).toBe(1);
    expect(m.eniac.acc[0].decades.every((d) => d.built)).toBe(true); // all ten rings went round
    expect(ADDITION_TIME).toBe(200);
  });
});

describe('D7 · the cables: each terminal takes only its own kind of cable', () => {
  it('the board refuses a program cable into a digit hub (and the other way round), and says why', () => {
    const { m } = bench();
    expect(ENIAC_BOARD.refusal(HUB.accOut(1, 5), HUB.accDigitIn(2, 'α'))).toMatch(/digit terminal takes only an eleven-wire digit cable/);
    expect(ENIAC_BOARD.refusal(HUB.ctDigits, HUB.accIn(1, 5))).toMatch(/program terminal takes only a program cable/);
    expect(ENIAC_BOARD.refusal(HUB.accDigitOut(1, 'A'), HUB.accDigitIn(2, 'β'))).toBeNull();
    const before = m.plan.panel.wires.length;
    expect(m.planWire(HUB.accOut(1, 5), HUB.accDigitIn(2, 'α'), true)).toBe(false);
    expect(m.plan.panel.connect(HUB.ctDigits, HUB.accIn(1, 5))).toBeNull();
    expect(m.plan.panel.wires.length).toBe(before);
    expect(m.planWire(HUB.accOut(1, 5), HUB.accIn(2, 6), true)).toBe(true);
    expect(m.plan.panel.wires.length).toBe(before + 1);
  });
});

describe('D7 · carries and complements', () => {
  /** A small set-up: A1 receives constant J, then constant K. */
  const sheet = (j: number, k: number): SetupSheet => {
    const s = blankSwitches();
    s.acc[0][4] = { op: 'α', cc: '0', repeat: 1 };
    s.acc[0][5] = { op: 'α', cc: '0', repeat: 1 };
    s.ct.J = constantOf(j);
    s.ct.K = constantOf(k);
    return {
      id: 'test',
      name: 'J then K into A1',
      question: '',
      wires: [
        [HUB.io, HUB.ctIn('J')],
        [HUB.io, HUB.accIn(1, 5)],
        [HUB.ctDigits, HUB.accDigitIn(1, 'α')],
        [HUB.accOut(1, 5), HUB.ctIn('K')],
        [HUB.accOut(1, 5), HUB.accIn(1, 6)],
      ],
      switches: s,
    };
  };
  const run = (j: number, k: number) => {
    const b = mountHeadless(station, { params: { sheet: sheet(j, k) } });
    const m = b.model as D7Model;
    m.initiate();
    b.sim.runUntilTrue(() => m.clocks.runEnd !== null, { maxTime: sec(1), maxEvents: 2_000_000 });
    return m.eniac.acc[0];
  };
  it('a carry ripples through nine decades standing at 9 in one addition time', () => {
    const a = run(999_999_999, 1);
    expect(a.value).toBe(1_000_000_000);
    expect(a.display).toBe('P 1000000000');
  });
  it('a negative constant goes in as its complement, and the sign counter turns to M', () => {
    const a = run(5, -32);
    expect(a.value).toBe(-27);
    expect(a.display).toBe('M 9999999973');
    expect(run(784, -32).value).toBe(752);
  });
});

describe('D7 · the Then panel', () => {
  it('shows why “the program is the wiring” pushed the next idea', () => {
    const notes = (station.then.notes ?? []).join(' ');
    expect(notes).toMatch(/program is the wiring/i);
    expect(notes).toMatch(/EDVAC/);
    expect(notes).toMatch(/memory/);
    expect(notes).toMatch(/E1/);
    expect(station.then.sources.length).toBeGreaterThan(3);
  });
});

describe('D7 · the mission: a second question, and the clocks', () => {
  it('the question comes in, the programmers rewire for the shell’s climb, ENIAC punches it, the answer goes back', () => {
    const b = mountHeadless(station, { mission: 'second-question' });
    const run = b.mission('second-question');
    const m = b.model as D7Model;
    b.sim.runUntilTrue(() => m.questionRead, { maxTime: minutes(30) });
    expect(m.questionRead).toBe(true);
    // take the programmers' set-up sheet; they rewire the machine
    m.loadSheet(TRAJECTORY.id);
    expect(m.rewiring).toBe(true);
    b.sim.runUntilTrue(() => !m.rewiring, { maxTime: b.sim.now + hours(8) });
    expect(m.clocks.rewireEnd).not.toBeNull();
    const rewire = m.clocks.rewireEnd! - m.clocks.rewireStart!;
    expect(rewire).toBeGreaterThan(minutes(10));
    m.initiate();
    b.sim.runUntilTrue(() => m.clocks.runEnd !== null, { maxTime: b.sim.now + minutes(2), maxEvents: 5_000_000 });
    expect(m.table()).toEqual(expectedTable('trajectory'));
    expect(m.table()[24]).toEqual([25, 10000]);
    const ran = m.clocks.runEnd! - m.clocks.runStart!;
    expect(ran).toBeLessThan(sec(20));
    expect(rewire / ran).toBeGreaterThan(50);
    expect(m.sendAnswer()).toBe(true);
    run.check();
    expect(run.state.goals).toEqual([true, true, true]);
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/rewiring took/);
    expect(wall).toMatch(/the run took/);
    expect(wall).toMatch(/EDVAC/);
  });
});

describe('D7 · the adapter', () => {
  it('round-trips through the Teletype code, and auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('What hath God wrought');
    const first = mountHeadless(station, { thread });
    expect(first.model.adapter.decode(first.model.adapter.encode('what hath'))).toBe('WHAT HATH');
    first.model.adapter.carry!({ maxChars: 5 });
    first.sim.runUntilTrue(() => first.message.sent >= 5, { maxTime: sec(30) });
    first.sim.runFor(sec(2));
    expect(first.message.sent).toBe(5);
    const second = mountHeadless(station, { thread });
    expect(second.courier.peek()).toBe('h');
    second.model.adapter.carry!();
    second.sim.runUntilTrue(() => second.message.sent >= 21, { maxTime: sec(60) });
    second.sim.runFor(sec(2));
    expect(thread.current!.received).toBe('WHAT HATH GOD WROUGHT');
  });
});
