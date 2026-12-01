/**
 * D2's Done-when list, headless:
 *  - AND, OR and NOT from relays match their truth tables
 *  - an XOR built from relays matches its expression, and the simplified version uses fewer relays
 * plus: the routing rule lights the right lamp by itself; the adapter; auto-carry from mid-message;
 * the mission can be finished, and its wall has numbers.
 */
import { describe, expect, it } from 'vitest';
import { days, ms, sec } from '../../core/time';
import { equivalent, formatExpr, parseExpr } from '../../parts/logic/expr';
import { GATES, gateTable } from '../../parts/logic/gates';
import { mountHeadless } from '../../testing/harness';
import { ThreadStore } from '../../thread/store';
import station from './index';
import type { D2Model } from './model';
import { RULES } from './model';
import type { PresetId } from './presets';

function bench(preset: PresetId, message = 'TO MARSEILLE') {
  const b = mountHeadless(station, { message, params: { preset } });
  return { ...b, m: b.model as D2Model };
}

/** Throw the switches for each row and read lamp 1 after the relays have settled. */
function lampTable(b: ReturnType<typeof bench>, n: number, lamp = 0): boolean[] {
  const out: boolean[] = [];
  for (let r = 0; r < 1 << n; r++) {
    for (let i = 0; i < n; i++) b.m.board.setSwitch(i, ((r >> (n - 1 - i)) & 1) === 1);
    b.sim.runFor(ms(150));
    out.push(b.m.board.lit(lamp));
  }
  return out;
}

describe('D2 · AND, OR and NOT from relays match their truth tables', () => {
  for (const [preset, kind] of [
    ['and', 'AND'],
    ['or', 'OR'],
    ['not', 'NOT'],
  ] as const) {
    it(`${kind}: the lamp follows the truth table, through real relays`, () => {
      const b = bench(preset);
      const n = GATES[kind].arity;
      expect(lampTable(b, n)).toEqual(gateTable(kind).map((r) => r.out));
      // made of relays: the relays really moved
      expect(b.m.board.relays.slice(0, n).every((r) => r.relay.magnet.pulls > 0)).toBe(true);
      // and the Code lens reads the same rule off the wiring
      expect(equivalent(b.m.reading().lamps[0].expr!, GATES[kind].expr(['A', 'B'].slice(0, n)))).toBe(true);
    });
  }

  it('series switches are AND and parallel switches OR, before any relay', () => {
    expect(lampTable(bench('series'), 2)).toEqual([false, false, false, true]);
    expect(lampTable(bench('parallel'), 2)).toEqual([false, true, true, true]);
  });
});

describe('D2 · an XOR built from relays matches its expression, and the simplified version uses fewer relays', () => {
  it('gate by gate: two NOTs, two ANDs and an OR, eight relays', () => {
    const b = bench('xor-gates');
    const r = b.m.reading();
    expect(r.relaysUsed).toBe(8);
    const xor = parseExpr('A ⊕ B').expr;
    expect(equivalent(r.lamps[0].expr!, xor), formatExpr(r.lamps[0].expr!)).toBe(true);
    expect(lampTable(b, 2)).toEqual([false, true, true, false]);
  });

  it('simplified: two relays’ changeover contacts', () => {
    const gates = bench('xor-gates');
    const simple = bench('xor');
    const r = simple.m.reading();
    expect(equivalent(r.lamps[0].expr!, parseExpr("A·B' + A'·B").expr)).toBe(true);
    expect(lampTable(simple, 2)).toEqual([false, true, true, false]);
    expect(r.relaysUsed).toBe(2);
    expect(r.relaysUsed).toBeLessThan(gates.m.reading().relaysUsed);
    expect(r.contactsUsed).toBeLessThan(gates.m.reading().contactsUsed);
  });

  it('the gate-by-gate one is also slower: three relays deep against one', () => {
    const settle = (p: PresetId) => {
      const b = bench(p);
      b.sim.runFor(ms(200));
      const t0 = b.sim.now;
      b.m.board.setSwitch(0, true);
      b.sim.runUntilTrue(() => b.m.board.lit(0) && b.m.board.settled, { maxTime: t0 + ms(300) });
      return b.sim.now - t0;
    };
    expect(settle('xor-gates')).toBeGreaterThan(settle('xor') * 1.8);
  });
});

describe('D2 · the routing rule in relays', () => {
  it('the board reads as the rule, and the right lamp lights by itself for every setting', () => {
    const b = bench('routing');
    expect(b.m.lampMeans(0, RULES.south)).toBe(true);
    expect(b.m.lampMeans(1, RULES.hold)).toBe(true);
    expect(b.m.lampMeans(2, RULES.other)).toBe(true);
    for (let r = 0; r < 8; r++) {
      const [L, M, C] = [4, 2, 1].map((k) => (r & k) !== 0);
      b.m.board.setInputs([L, M, C]);
      b.sim.runFor(ms(150));
      expect(b.m.board.lit(0), `south ${r}`).toBe((L || M) && !C);
      expect(b.m.board.lit(1), `hold ${r}`).toBe((L || M) && C);
      expect(b.m.board.lit(2), `other ${r}`).toBe(!L && !M);
    }
  });

  it('a telegram for Marseille in the afternoon goes by the south line; for Lille by its own line; after closing it waits', () => {
    const b = bench('routing', 'MEET ME');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.m.office.phase === 'sent', { maxTime: sec(120) });
    expect(b.m.office.route).toBe('south');
    expect(b.message.sent).toBe(7);
    expect(b.message.trail.some((t) => t.step === 'route' && t.by === 'machine' && t.who === 'the relay board')).toBe(true);

    const lille = mountHeadless(station, { message: 'HELLO', params: { preset: 'routing', destination: 'Lille' } });
    lille.model.adapter.carry!();
    lille.sim.runUntilTrue(() => (lille.model as D2Model).office.phase === 'sent', { maxTime: sec(120) });
    expect((lille.model as D2Model).office.route).toBe('other');

    const late = mountHeadless(station, { message: 'LATE', params: { preset: 'routing' } });
    late.sim.clockStart = 21.5;
    late.model.adapter.carry!();
    late.sim.runUntilTrue(() => (late.model as D2Model).office.phase === 'held', { maxTime: sec(60) });
    expect((late.model as D2Model).office.route).toBe('hold');
    late.sim.runUntilTrue(() => (late.model as D2Model).office.phase === 'sent', { maxTime: days(1) });
    // opened at eight in the morning, the board said south
    expect((late.model as D2Model).office.route).toBe('south');
    expect(late.sim.timeOfDay()!).toBeGreaterThanOrEqual(8);
    expect(late.message.sent).toBe(4);
  });

  it('with no lamp lit the clerk cannot route it', () => {
    const b = bench('routing-start', 'X');
    b.model.adapter.carry!();
    b.sim.runUntilTrue(() => b.m.office.phase === 'no lamp', { maxTime: sec(60) });
    expect(b.message.sent).toBe(0);
  });

  it('writes the Paper sheet each time a switch settles, and records relay timing on the Wire', () => {
    const b = bench('and');
    b.m.board.setSwitch(0, true);
    b.sim.runFor(ms(100));
    b.m.board.setSwitch(1, true);
    b.sim.runFor(ms(100));
    expect(b.paper.rows.length).toBe(2);
    expect(b.paper.rows[1].cells.l0).toBe('1');
    expect(b.paper.rows[1].cells.relays).toBe('R1 R2');
    const relay = b.wire.tracks.find((t) => t.def.id === 'relay-R2')!;
    expect(relay.samples.length).toBeGreaterThan(1);
  });
});

describe('D2 · the message', () => {
  it('the adapter round-trips text through International Morse', () => {
    const b = bench('routing');
    const a = b.model.adapter;
    expect(a.decode(a.encode('Meet me at noon'))).toBe('MEET ME AT NOON');
  });

  it('auto-carry picks up mid-message', () => {
    const thread = new ThreadStore(null);
    thread.write('WHAT HATH GOD WROUGHT');
    const first = mountHeadless(station, { thread, params: { preset: 'routing' } });
    first.model.adapter.carry!({ maxChars: 5 });
    first.sim.runUntilTrue(() => first.message.sent >= 5, { maxTime: sec(120) });
    first.sim.runFor(sec(5));
    expect(first.message.sent).toBe(5);
    const second = mountHeadless(station, { thread, params: { preset: 'routing' } });
    expect(second.courier.peek()).toBe('H');
    second.model.adapter.carry!();
    second.sim.runUntilTrue(() => second.message.sent >= 21, { maxTime: sec(300) });
    expect(second.message.sent).toBe(21);
  });
});

describe('D2 · the mission', () => {
  it('wire the routing rule so the right lamp lights; the wall has numbers', () => {
    const b = mountHeadless(station, {});
    const run = b.mission('routing');
    const m = b.model as D2Model;
    expect(m.preset).toBe('routing-start');
    run.check();
    expect(run.state.goals[0]).toBe(false);
    // the person's wiring, post by post
    for (const [a, c] of [
      ['plus2', 'R1.1.C'],
      ['plus2', 'R2.1.C'],
      ['R1.1.NO', 'R3.1.C'],
      ['R2.1.NO', 'R3.1.C'],
      ['R3.1.NC', 'L1.a'],
      ['plus3', 'R1.2.C'],
      ['R1.2.NC', 'R2.2.C'],
      ['R2.2.NC', 'L3.a'],
    ] as const)
      expect(m.board.connect(a, c)).not.toBeNull();
    run.check();
    expect(run.state.goals[0]).toBe(true);
    expect(run.state.goals[1]).toBe(true);
    m.adapter.carry!();
    b.sim.runUntilTrue(() => m.office.phase === 'sent', { maxTime: sec(300) });
    b.sim.runFor(sec(40)); // the clerk takes the next telegram
    run.check();
    expect(run.state.complete).toBe(true);
    const wall = run.wallText('');
    expect(wall).toMatch(/relays/);
    expect(wall).toMatch(/\d+ ms/);
    expect(wall).toMatch(/Lille/);
  });
});
