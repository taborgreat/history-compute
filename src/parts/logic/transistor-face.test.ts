/** The transistor face of every gate (TTL NAND stages on the transistor part, the currents solved), checked against the rules. */
import { describe, expect, it } from 'vitest';
import { Circuit } from '../../core/circuit';
import { Sim } from '../../core/sim';
import { ms, ns, us } from '../../core/time';
import { tubeSupplies } from '../tube/model';
import { GATE_KINDS, gateTable, GATES } from './gates';
import { buildTransistorGate, transistorCount, TTL, ttlInput, ttlSupply } from './transistor-face';
import { buildTubeGate } from './tube-face';

function bench(n: number) {
  const sim = new Sim();
  const c = new Circuit(sim, 'TTL bench');
  const s = ttlSupply(c);
  const ins = Array.from({ length: n }, (_, i) => ttlInput(c, s.vcc, 'ABC'[i]));
  const out = c.node('out');
  return { sim, c, s, ins, out };
}

describe('logic · the transistor face', () => {
  for (const kind of GATE_KINDS) {
    it(`${kind} made of transistors matches its truth table`, () => {
      const n = GATES[kind].arity;
      const b = bench(n);
      const g = buildTransistorGate(b.sim, kind, { circuit: b.c, supply: b.s.vcc, inputs: b.ins.map((x) => x.node), output: b.out });
      expect(g.face).toBe('transistor');
      expect(g.transistors.length).toBe(transistorCount(kind, n));
      for (const row of gateTable(kind)) {
        row.inputs.forEach((v, i) => b.ins[i].set(v));
        b.sim.runFor(us(1));
        const label = `${kind} ${row.inputs.map(Number).join('')}`;
        expect(g.settled, label).toBe(true);
        expect(g.inputs(), label).toEqual(row.inputs);
        expect(g.out.value, label).toBe(row.out);
        expect(g.expected(), label).toBe(row.out);
        // a clean TTL level at the output
        const v = b.c.voltage(b.out);
        if (row.out) expect(v, label).toBeGreaterThan(2.4);
        else expect(v, label).toBeLessThan(0.4);
      }
      g.dispose();
    });
  }

  it('AND, OR, NAND and NOR with three inputs', () => {
    for (const kind of ['AND', 'OR', 'NAND', 'NOR'] as const) {
      const b = bench(3);
      const g = buildTransistorGate(b.sim, kind, { circuit: b.c, supply: b.s.vcc, inputs: b.ins.map((x) => x.node), output: b.out });
      for (const row of gateTable(kind, 3)) {
        row.inputs.forEach((v, i) => b.ins[i].set(v));
        b.sim.runFor(us(1));
        expect(g.out.value, `${kind} ${row.inputs.map(Number).join('')}`).toBe(row.out);
      }
    }
  });

  it('a NAND: four transistors and a diode; falls in 7 ns, rises in 11 ns (the SN7400 data sheet)', () => {
    const b = bench(2);
    const g = buildTransistorGate(b.sim, 'NAND', { circuit: b.c, supply: b.s.vcc, inputs: b.ins.map((x) => x.node), output: b.out });
    expect(g.transistors.length).toBe(5); // Q1 as one transistor per emitter, Q2, Q3, Q4
    expect(g.diodes.length).toBe(1);
    expect(g.out.value).toBe(true);
    b.ins[0].set(true);
    b.sim.runFor(us(1));
    const t0 = b.sim.now;
    b.ins[1].set(true);
    b.sim.runUntilTrue(() => !g.out.value, { maxTime: t0 + us(1) });
    expect(b.sim.now - t0).toBeCloseTo(ns(7), 9);
    const t1 = b.sim.now;
    b.ins[0].set(false);
    b.sim.runUntilTrue(() => g.out.value, { maxTime: t1 + us(1) });
    expect(b.sim.now - t1).toBeCloseTo(ns(11), 9);
    expect(g.delay).toBeCloseTo(ns(7), 9);
  });

  it('draws milliwatts: about 5 mW with the output high and 15 mW low (the data sheet: 1 and 3 mA a gate)', () => {
    const b = bench(2);
    const g = buildTransistorGate(b.sim, 'NAND', { circuit: b.c, supply: b.s.vcc, inputs: b.ins.map((x) => x.node), output: b.out });
    const high = g.power();
    b.ins[0].set(true);
    b.ins[1].set(true);
    b.sim.runFor(us(1));
    const low = g.power();
    expect(high).toBeGreaterThan(0.004);
    expect(high).toBeLessThan(0.0065);
    expect(low).toBeGreaterThan(0.012);
    expect(low).toBeLessThan(0.02);
    // against the data sheet's whole-chip currents (four gates, at 5.25 V)
    expect((high + low) / 2).toBeGreaterThan(0.5 * ((TTL.iccHigh + TTL.iccLow) / 8) * 5);
  });

  it('gates chain: a NAND drives a NAND, and the levels hold', () => {
    const b = bench(2);
    const mid = b.c.node('mid');
    const g1 = buildTransistorGate(b.sim, 'NAND', { circuit: b.c, supply: b.s.vcc, inputs: b.ins.map((x) => x.node), output: mid, name: 'first' });
    const g2 = buildTransistorGate(b.sim, 'NOT', { circuit: b.c, supply: b.s.vcc, inputs: [mid], output: b.out, name: 'second' });
    for (const row of gateTable('AND')) {
      row.inputs.forEach((v, i) => b.ins[i].set(v));
      b.sim.runFor(us(1));
      expect(g1.out.value).toBe(!row.out);
      expect(g2.out.value).toBe(row.out);
    }
  });

  it('the same NAND in tubes takes about a hundred times longer, in relays a million', () => {
    const b = bench(2);
    const g = buildTransistorGate(b.sim, 'NAND', { circuit: b.c, supply: b.s.vcc, inputs: b.ins.map((x) => x.node), output: b.out });
    const sim = new Sim();
    const c = new Circuit(sim, 'tube bench');
    const s = tubeSupplies(c);
    const ins = [c.node('a'), c.node('b')];
    for (const nd of ins) c.resistor('pull-down', nd, s.bias, 470_000);
    const sws = ins.map((nd) => c.switch('sw', c.gnd, nd, false));
    const tube = buildTubeGate(sim, 'NAND', { circuit: c, supplies: s, inputs: ins, output: c.node('out') });
    sws.forEach((sw) => sw.set(true));
    b.ins.forEach((x) => x.set(true));
    sim.runFor(ms(1));
    b.sim.runFor(ms(1));
    expect(tube.out.value).toBe(false);
    expect(g.out.value).toBe(false);
    expect(tube.delay / g.delay).toBeGreaterThan(100);
  });
});
