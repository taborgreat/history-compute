/** The relay face of every gate, on A2's relay with real timing, checked against the rules; the adders likewise. */
import { describe, expect, it } from 'vitest';
import { Circuit } from '../../core/circuit';
import { boolSignal } from '../../core/signal';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { createRelay } from '../relay/model';
import { buildSymbolGate } from './face';
import { fullAdd, GATE_KINDS, gateTable, GATES, halfAdd, rippleAdd, toBits, fromBits } from './gates';
import { buildRelayAdder, buildRelayGate, relayRecipe, TELEPHONE_RELAY } from './relay-face';

/** A 24 V bench: a switch per input feeding a wire, and a 24 V 3 W lamp on the output. */
function bench(n: number) {
  const sim = new Sim();
  const c = new Circuit(sim, 'bench');
  const plus = c.node('+');
  c.battery('battery', plus, c.gnd, 24, 0.5);
  const ins = Array.from({ length: n }, (_, i) => c.node(`in ${i}`));
  const sws = ins.map((node, i) => c.switch(`switch ${i}`, plus, node, false));
  const out = c.node('out');
  const lamp = c.lamp('lamp', out, c.gnd, 192, 3);
  return { sim, c, plus, ins, sws, out, lamp };
}

describe('logic · the relay face', () => {
  for (const kind of GATE_KINDS) {
    it(`${kind} made of relays matches its truth table`, () => {
      const n = GATES[kind].arity;
      const b = bench(n);
      const g = buildRelayGate(b.sim, kind, { circuit: b.c, supply: b.plus, inputs: b.ins, output: b.out });
      expect(g.relays.length).toBe(relayRecipe(kind, n).relays);
      for (const row of gateTable(kind)) {
        row.inputs.forEach((v, i) => b.sws[i].set(v));
        b.sim.runFor(ms(80));
        expect(g.out.value, `${kind} ${row.inputs.map(Number).join('')}`).toBe(row.out);
        expect(g.expected()).toBe(row.out);
        expect(b.lamp.brightness > 0.5, `lamp for ${kind} ${row.inputs.map(Number).join('')}`).toBe(row.out);
      }
      g.dispose();
    });
  }

  it('AND and OR with three inputs', () => {
    for (const kind of ['AND', 'OR', 'NAND', 'NOR'] as const) {
      const b = bench(3);
      const g = buildRelayGate(b.sim, kind, { circuit: b.c, supply: b.plus, inputs: b.ins, output: b.out });
      for (const row of gateTable(kind, 3)) {
        row.inputs.forEach((v, i) => b.sws[i].set(v));
        b.sim.runFor(ms(80));
        expect(g.out.value, `${kind} ${row.inputs.map(Number).join('')}`).toBe(row.out);
      }
    }
  });

  it('takes a relay’s time: the lamp lights about 8 ms after the switch, and goes out about 10 ms after', () => {
    const b = bench(2);
    const g = buildRelayGate(b.sim, 'AND', { circuit: b.c, supply: b.plus, inputs: b.ins, output: b.out });
    b.sws[0].set(true);
    b.sim.runFor(ms(50));
    const t0 = b.sim.now;
    b.sws[1].set(true);
    b.sim.runUntilTrue(() => g.out.value, { maxTime: t0 + ms(100) });
    const on = b.sim.now - t0;
    expect(on).toBeGreaterThan(ms(6));
    expect(on).toBeLessThan(ms(11));
    b.sim.runFor(ms(50));
    const t1 = b.sim.now;
    b.sws[1].set(false);
    b.sim.runUntilTrue(() => !g.out.value, { maxTime: t1 + ms(100) });
    const off = b.sim.now - t1;
    // the front contact opens the moment the armature leaves: the coil current must first fall to drop-out
    expect(off).toBeGreaterThan(ms(4));
    expect(off).toBeLessThan(ms(9));
    expect(TELEPHONE_RELAY.ohms).toBe(400);
  });

  it('the half and full adders on relays add every combination', () => {
    for (const half of [true, false]) {
      const sim = new Sim();
      const c = new Circuit(sim, 'adder');
      const plus = c.node('+');
      c.battery('battery', plus, c.gnd, 24, 0.5);
      const inputs = (half ? ['a', 'b'] : ['a', 'b', 'c']).map((nm) => {
        const node = c.node(nm);
        const sw = c.switch(`switch ${nm}`, plus, node, false);
        const relay = createRelay(sim, { ...TELEPHONE_RELAY, name: `relay ${nm}`, windings: [{ circuit: c, a: node, b: c.gnd }] });
        return { sw, relay };
      });
      const sumN = c.node('sum');
      const carryN = c.node('carry');
      const sumLamp = c.lamp('sum lamp', sumN, c.gnd, 192, 3);
      const carryLamp = c.lamp('carry lamp', carryN, c.gnd, 192, 3);
      const add = buildRelayAdder(sim, { circuit: c, supply: plus, a: inputs[0].relay, b: inputs[1].relay, carryIn: inputs[2]?.relay ?? null, sum: sumN, carry: carryN });
      for (let r = 0; r < 1 << inputs.length; r++) {
        const bits = inputs.map((_, i) => ((r >> (inputs.length - 1 - i)) & 1) === 1);
        bits.forEach((v, i) => inputs[i].sw.set(v));
        sim.runFor(ms(80));
        const want = half ? halfAdd(bits[0], bits[1]) : fullAdd(bits[0], bits[1], bits[2]);
        expect(add.sum.value, `sum ${bits.map(Number).join('')}`).toBe(want.sum);
        expect(add.carry.value, `carry ${bits.map(Number).join('')}`).toBe(want.carry);
        expect(sumLamp.brightness > 0.5).toBe(want.sum);
        expect(carryLamp.brightness > 0.5).toBe(want.carry);
      }
      expect(add.network.contacts.length).toBe(half ? 6 : 14);
    }
  });

  it('the symbol face is the rule itself, after its delay', () => {
    const sim = new Sim();
    const a = boolSignal(sim, 'a');
    const b2 = boolSignal(sim, 'b');
    const g = buildSymbolGate(sim, 'XOR', { inputs: [a, b2], delay: ms(1) });
    a.set(true);
    expect(g.out.value).toBe(false);
    sim.runFor(ms(2));
    expect(g.out.value).toBe(true);
    b2.set(true);
    sim.runFor(ms(2));
    expect(g.out.value).toBe(false);
    expect(g.face).toBe('symbol');
  });

  it('adds numbers by rippling the carry', () => {
    for (let x = 0; x < 16; x++)
      for (let y = 0; y < 16; y++) {
        const r = rippleAdd(toBits(x, 4), toBits(y, 4));
        expect(fromBits([...r.sum, r.carry])).toBe(x + y);
      }
  });
});
