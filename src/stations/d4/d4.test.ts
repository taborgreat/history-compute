/**
 * D4's Done-when list, headless, on every version:
 *  - a tape program adds a column of numbers and types the total
 *  - each instruction can be seen moving numbers between relay registers
 * plus: Zuse's floating point; the cycle times (3 s a multiplication on the Z3);
 * the Mark I's wheels and its reset; the Z1's gate of plates; the adapter; auto-carry mid-message; the mission.
 */
import { describe, expect, it } from 'vitest';
import { hours, minutes, ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import { holesOf, switchCode } from './machine-mark1';
import { Z3, ZuseMachine, rowToInstruction, holesToRow, instructionHoles } from './machine-zuse';
import type { D4Model } from './model';
import { add, decode, encode, fromBits, sub, toBits, Z3_FORMAT, Z1_FORMAT, mul } from './zuse';
import { Sim } from '../../core/sim';

function bench(version: string, params: Record<string, unknown> = {}, message = 'TALLY ME') {
  const b = mountHeadless(station, { version, message, params });
  return { ...b, m: b.model as D4Model };
}

function runTally(b: ReturnType<typeof bench>) {
  b.m.runTally();
  b.sim.runUntilTrue(() => b.m.office.phase === 'tallied', { maxTime: hours(2), maxEvents: 3_000_000 });
}

describe('D4 · Zuse’s floating point', () => {
  it('words: a sign, a 7-bit exponent, the fraction; integers exact; add, subtract, multiply', () => {
    const f = Z3_FORMAT;
    for (const x of [1, 2, 3, 7, 12, 33, 49, 100, 1023, 9999]) {
      const n = encode(x, f);
      expect(decode(n, f)).toBe(x);
      const bits = toBits(n, f);
      expect(bits.length).toBe(22);
      expect(decode(fromBits(bits, f), f)).toBe(x);
    }
    expect(decode(add(encode(7, f), encode(12, f), f), f)).toBe(19);
    expect(decode(sub(encode(7, f), encode(12, f), f), f)).toBe(-5);
    expect(decode(mul(encode(12, f), encode(12, f), f), f)).toBe(144);
    expect(toBits(encode(19, Z1_FORMAT), Z1_FORMAT).length).toBe(24);
    // 19 = 1.0011 × 2^4: exponent 0000100, fraction 0011000…
    expect(toBits(encode(19, f), f).map((b) => (b ? 1 : 0)).join('')).toBe('0' + '0000100' + '00110000000000');
  });

  it('the film’s rows are Rojas’s codes: Pr 3 is 11 000011, Ls1 is 01 100000', () => {
    expect(instructionHoles({ op: 'Pr', z: 3 })).toBe('11000011');
    expect(instructionHoles({ op: 'Ls1' })).toBe('01100000');
    for (const ins of [{ op: 'Lu' as const }, { op: 'Ps' as const, z: 5 }, { op: 'Ld' as const }, { op: 'Lm' as const }]) expect(rowToInstruction(holesToRow(instructionHoles(ins)))).toEqual(ins);
  });
});

describe('D4 · a tape program adds a column of numbers and types the total', () => {
  for (const v of ['v1', 'v2', 'v3']) {
    it(`${v}: every city’s total and the day’s, on the tally sheet, all right`, () => {
      const b = bench(v);
      runTally(b);
      const want = b.m.sheet.expected();
      const got = b.m.sheet.totals.map((t) => ({ label: t.label, value: t.value }));
      expect(got).toEqual(want);
      expect(want.find((w) => w.label === 'New York')!.value).toBe(14 + 11 + 16 + 8 + 1);
      // typed: on the Mark I by its own typewriter; on Zuse's machines by the operator from the lamps
      for (const t of b.m.sheet.totals) expect(t.by).toBe(v === 'v3' ? 'typewriter I' : 'the operator, from the lamps');
      if (v === 'v3') expect(b.m.mark!.typed).toEqual(want.map((w) => String(w.value)));
    });
  }

  it('the Z3 is slow: an addition is 3 cycles, 0.56 s; a multiplication 16 cycles, 3 s', () => {
    const sim = new Sim();
    const z = new ZuseMachine(sim, Z3, [{ op: 'Pr', z: 1 }, { op: 'Pr', z: 2 }, { op: 'Lm' }, { op: 'Ps', z: 3 }, { op: 'Pr', z: 3 }, { op: 'Pr', z: 1 }, { op: 'Ls1' }, { op: 'Ps', z: 4 }]);
    sim.runFor(ms(100));
    z.memory[0].write(toBits(encode(12, Z3_FORMAT), Z3_FORMAT), ms(80));
    z.memory[1].write(toBits(encode(12, Z3_FORMAT), Z3_FORMAT), ms(80));
    sim.runFor(ms(200));
    z.run();
    sim.runUntilTrue(() => z.state === 'done', { maxTime: sim.now + sec(30) });
    expect(z.value(z.memory[2])).toBe(144);
    expect(z.value(z.memory[3])).toBe(156);
    const lm = z.log.find((r) => r.ins.op === 'Lm')!;
    expect((lm.t1 - lm.t0) / 1e6).toBeCloseTo(3, 6);
    const ls = z.log.find((r) => r.ins.op === 'Ls1')!;
    expect((ls.t1 - ls.t0) / 1e6).toBeCloseTo(0.5625, 6);
  });
});

describe('D4 · each instruction can be seen moving numbers between relay registers', () => {
  it('Z3: Pr moves a word’s pattern into R2’s relays, Ps moves R1’s into a word’s; the relays fly as it goes', () => {
    const b = bench('v2');
    const z = b.m.zuse!;
    const seen: { op: string; dest: string; bits: string; src: string; flew: boolean }[] = [];
    let watching: { op: string; z?: number } | null = null;
    let flew = false;
    z.started.on((e) => {
      watching = e.ins;
      flew = false;
    });
    // every relay of every register: an armature leaving its stop is a relay flying as a number moves
    for (const s of [z.r1, z.r2, ...z.memory]) for (const r of (s as unknown as { relays: { magnet: { left: { on(f: () => void): void } } }[] }).relays) r.magnet.left.on(() => (flew = true));
    z.finished.on((rec) => {
      if (!watching) return;
      const bits = (s: typeof z.r1) => s.bits().map((x) => (x ? 1 : 0)).join('');
      if (rec.ins.op === 'Pr') seen.push({ op: 'Pr', dest: rec.wrote!.where, bits: bits(rec.wrote!.where === 'R1' ? z.r1 : z.r2), src: bits(z.memory[rec.ins.z! - 1]), flew });
      if (rec.ins.op === 'Ps') seen.push({ op: 'Ps', dest: `word ${rec.ins.z}`, bits: bits(z.memory[rec.ins.z! - 1]), src: '', flew });
      watching = null;
    });
    b.m.runTally();
    b.sim.runUntilTrue(() => b.m.office.phase === 'tallied', { maxTime: hours(1), maxEvents: 3_000_000 });
    const loads = seen.filter((s) => s.op === 'Pr');
    expect(loads.length).toBeGreaterThan(5);
    for (const l of loads) {
      expect(l.bits, `${l.dest} holds the word it loaded`).toBe(l.src);
      expect(l.flew, 'the relays moved as the number went in').toBe(true);
    }
    // and the relays really pulled in and fell out, many times: real relays, real timing
    const moves = [z.r1, z.r2, ...z.memory].reduce((s, r) => s + ((r as unknown as { moves: number }).moves ?? 0), 0);
    expect(moves).toBeGreaterThan(200);
    // the Paper lens has a row per instruction with where each number went
    expect(b.paper.rows.some((r) => /→ R2/.test(r.cells.moved))).toBe(true);
    expect(b.paper.rows.some((r) => /→ word 1/.test(r.cells.moved))).toBe(true);
  });

  it('Z1: the same program moves the numbers on pins, a pin a quarter-second to slide', () => {
    const b = bench('v1');
    runTally(b);
    const z = b.m.zuse!;
    expect(z.tech.kind).toBe('mechanical');
    expect(z.value(z.memory[1])).toBe(50);
    expect(b.m.stats().perAddition).toBe(5);
  });

  it('Mark I: reading into a counter turns its wheels; OUT A IN A MISC 7 resets it', () => {
    const b = bench('v3');
    const m = b.m.mark!;
    m.setSwitch(1, 1234);
    m.load([{ out: switchCode(1), in: 1, misc: null }, { out: switchCode(1), in: 1, misc: null }, { out: 1, in: 1, misc: 0b1000000 }]);
    m.run();
    b.sim.runFor(ms(301));
    expect(m.counters[0].value()).toBe(1234);
    expect(m.counters[0].wheels[0].at() % 10).toBeCloseTo(4, 6);
    b.sim.runFor(ms(300));
    expect(m.counters[0].value()).toBe(2468);
    b.sim.runFor(ms(300));
    expect(m.counters[0].value()).toBe(0);
    expect(holesOf(18)).toBe('52');
  });
});

describe('D4 · the Z1’s gate of plates', () => {
  it('AND of two control plates: the actuated plate goes across on the next engagement only when both are in', () => {
    const b = bench('v1');
    const g = b.m.gate!;
    expect(g.face).toBe('mechanical');
    b.m.gateInputs[0].set(true);
    b.sim.runFor(sec(2));
    expect(g.out.value).toBe(false);
    b.m.gateInputs[1].set(true);
    b.sim.runFor(sec(2));
    expect(g.out.value).toBe(true);
  });
});

describe('D4 · the message', () => {
  it('auto-carry: the day is tallied with your telegram in it, then the teleprinter sends it on', () => {
    const b = bench('v2', {}, 'MEET THE TRAIN');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.m.office.phase === 'sent', { maxTime: hours(2), maxEvents: 3_000_000 });
    b.sim.runFor(sec(5));
    expect(b.message.sent).toBe(14);
    expect(b.message.received).toBe('MEET THE TRAIN');
    expect(b.message.trail.some((t) => t.station === 'd4' && t.step === 'hold' && /New York/.test(t.form))).toBe(true);
  });

  it('the adapter round-trips through ITA2, and auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('What hath God wrought');
    const first = mountHeadless(station, { thread, version: 'v3' });
    expect(first.model.adapter.decode(first.model.adapter.encode('what hath'))).toBe('WHAT HATH');
    first.model.adapter.carry!({ maxChars: 4 });
    first.sim.runUntilTrue(() => first.message.sent >= 4, { maxTime: minutes(30) });
    first.sim.runFor(sec(5));
    expect(first.message.sent).toBe(4);
    const second = mountHeadless(station, { thread, version: 'v2' });
    expect(second.courier.peek()).toBe(' ');
    second.model.adapter.carry!();
    second.sim.runUntilTrue(() => second.message.sent >= 21, { maxTime: hours(2), maxEvents: 3_000_000 });
    expect(second.message.sent).toBe(21);
  });
});

describe('D4 · the mission', () => {
  it('run the tally on the Z3: every total right; the wall has the seconds', () => {
    const b = mountHeadless(station, { version: 'v2' });
    const run = b.mission('tally');
    const m = b.model as D4Model;
    m.runTally();
    b.sim.runUntilTrue(() => m.office.phase === 'tallied', { maxTime: hours(1), maxEvents: 3_000_000 });
    run.check();
    expect(run.state.goals).toEqual([true, true]);
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/0\.56 s/);
    expect(wall).toMatch(/years/);
    expect(wall).toMatch(/5,000 additions a second/);
  });
});
