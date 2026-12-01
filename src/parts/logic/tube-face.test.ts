/** The tube face of every gate, on the tube part's triodes with the currents solved, checked against the rules. */
import { describe, expect, it } from 'vitest';
import { Circuit } from '../../core/circuit';
import { Sim } from '../../core/sim';
import { ms, us } from '../../core/time';
import { tubeSupplies } from '../tube/model';
import { GATE_KINDS, gateTable, GATES } from './gates';
import { buildRelayGate, TELEPHONE_RELAY } from './relay-face';
import { buildTubeGate, tubeCount, TUBE_STAGE } from './tube-face';

/** A bench: B+ and bias, and a switch per input: closed holds the input at 0 V (1), open lets it fall to the bias (0). */
function bench(n: number) {
  const sim = new Sim();
  const c = new Circuit(sim, 'tube bench');
  const s = tubeSupplies(c);
  const ins = Array.from({ length: n }, (_, i) => c.node(`in ${i}`));
  const sws = ins.map((nd, i) => {
    c.resistor(`pull-down ${i}`, nd, s.bias, 470_000);
    return c.switch(`switch ${i}`, c.gnd, nd, false);
  });
  const out = c.node('out');
  return { sim, c, s, ins, sws, out };
}

describe('logic · the tube face', () => {
  for (const kind of GATE_KINDS) {
    it(`${kind} made of triodes matches its truth table`, () => {
      const n = GATES[kind].arity;
      const b = bench(n);
      const g = buildTubeGate(b.sim, kind, { circuit: b.c, supplies: b.s, inputs: b.ins, output: b.out });
      expect(g.face).toBe('tube');
      expect(g.tubes.length).toBe(tubeCount(kind, n));
      for (const row of gateTable(kind)) {
        row.inputs.forEach((v, i) => b.sws[i].set(v));
        b.sim.runFor(us(20));
        const label = `${kind} ${row.inputs.map(Number).join('')}`;
        expect(g.inputs(), label).toEqual(row.inputs);
        expect(g.out.value, label).toBe(row.out);
        expect(g.expected(), label).toBe(row.out);
        // and the output's voltage is a clean logic level
        const v = b.c.voltage(b.out);
        if (row.out) expect(v, label).toBeGreaterThan(-2);
        else expect(v, label).toBeLessThan(-20);
      }
      g.dispose();
    });
  }

  it('AND, OR, NAND and NOR with three inputs', () => {
    for (const kind of ['AND', 'OR', 'NAND', 'NOR'] as const) {
      const b = bench(3);
      const g = buildTubeGate(b.sim, kind, { circuit: b.c, supplies: b.s, inputs: b.ins, output: b.out });
      for (const row of gateTable(kind, 3)) {
        row.inputs.forEach((v, i) => b.sws[i].set(v));
        b.sim.runFor(us(20));
        expect(g.out.value, `${kind} ${row.inputs.map(Number).join('')}`).toBe(row.out);
      }
    }
  });

  it('switches in microseconds where the same gate of relays takes milliseconds', () => {
    // tubes
    const b = bench(2);
    const g = buildTubeGate(b.sim, 'NAND', { circuit: b.c, supplies: b.s, inputs: b.ins, output: b.out });
    expect(g.out.value).toBe(true);
    b.sws[0].set(true);
    b.sim.runFor(us(50));
    const t0 = b.sim.now;
    b.sws[1].set(true);
    b.sim.runUntilTrue(() => !g.out.value, { maxTime: t0 + ms(1) });
    const tubeTime = b.sim.now - t0;
    expect(tubeTime).toBeGreaterThan(us(0.5));
    expect(tubeTime).toBeLessThan(us(3));
    expect(g.delay).toBeCloseTo(TUBE_STAGE.inverterTime + TUBE_STAGE.followerTime, 6);
    // relays, the same NAND
    const sim = new Sim();
    const c = new Circuit(sim, 'relay bench');
    const plus = c.node('+');
    c.battery('battery', plus, c.gnd, 24, 0.5);
    const ins = [c.node('a'), c.node('b')];
    const sws = ins.map((nd, i) => c.switch(`s${i}`, plus, nd, false));
    const out = c.node('out');
    c.lamp('lamp', out, c.gnd, 192, 3);
    const r = buildRelayGate(sim, 'NAND', { circuit: c, supply: plus, inputs: ins, output: out, preset: TELEPHONE_RELAY });
    sws[0].set(true);
    sim.runFor(ms(50));
    const t1 = sim.now;
    sws[1].set(true);
    sim.runUntilTrue(() => !r.out.value, { maxTime: t1 + ms(200) });
    const relayTime = sim.now - t1;
    // the back contacts open the moment the armature leaves its stop: a few milliseconds
    expect(relayTime).toBeGreaterThan(ms(2));
    expect(relayTime / tubeTime).toBeGreaterThan(1000);
  });

  it('a NAND of tubes: four triodes in two bottles, heaters always burning', () => {
    const b = bench(2);
    const g = buildTubeGate(b.sim, 'NAND', { circuit: b.c, supplies: b.s, inputs: b.ins, output: b.out });
    expect(g.tubes.length).toBe(4);
    expect(g.bottles).toBe(2);
    const p = g.power();
    expect(p.heaters).toBeCloseTo(4 * 6.3 * 0.3, 6);
    expect(p.circuit).toBeGreaterThan(0.5);
    expect(p.circuit).toBeLessThan(20);
  });

  it('gates chain: a NOT drives a NOT, and the levels hold', () => {
    const b = bench(1);
    const mid = b.c.node('mid');
    const g1 = buildTubeGate(b.sim, 'NOT', { circuit: b.c, supplies: b.s, inputs: b.ins, output: mid, name: 'first' });
    const g2 = buildTubeGate(b.sim, 'NOT', { circuit: b.c, supplies: b.s, inputs: [mid], output: b.out, name: 'second' });
    for (const v of [false, true, false, true]) {
      b.sws[0].set(v);
      b.sim.runFor(us(20));
      expect(g1.out.value).toBe(!v);
      expect(g2.out.value).toBe(v);
    }
  });

  it('a tube does not conduct until its cathode is hot', () => {
    const b = bench(1);
    const g = buildTubeGate(b.sim, 'NOT', { circuit: b.c, supplies: b.s, inputs: b.ins, output: b.out });
    b.sws[0].set(true);
    b.sim.runFor(us(20));
    expect(g.out.value).toBe(false);
    const t = g.tubes[0];
    t.setHeater(false);
    b.sim.runFor(ms(30_000));
    expect(t.emission()).toBeLessThan(0.01);
    expect(t.conducting).toBe(false);
    expect(g.out.value).toBe(true); // a cold inverter's plate stands high: it reads 1, wrongly
    t.setHeater(true);
    b.sim.runFor(ms(2_000));
    expect(t.emission()).toBeLessThan(0.9);
    b.sim.runFor(ms(15_000));
    expect(t.emission()).toBeGreaterThan(0.99);
    expect(g.out.value).toBe(false);
  });
});
