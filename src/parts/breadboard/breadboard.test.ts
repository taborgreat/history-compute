/** The breadboard: real relay circuits from wires, and the wiring read back as Boolean algebra. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { equivalent, formatExpr, parseExpr } from '../logic/expr';
import { readBoard } from './analysis';
import { gateWires } from './gates';
import { createBreadboard, type TerminalId } from './model';

function board() {
  const sim = new Sim();
  const b = createBreadboard(sim, { switches: ['A', 'B', 'C'], relays: 8, lamps: 3 });
  return { sim, b };
}

const inputs: [TerminalId, TerminalId][] = [
  ['plus1', 'S1.in'],
  ['plus1', 'S2.in'],
  ['plus1', 'S3.in'],
];

function table(sim: Sim, b: ReturnType<typeof board>['b'], n: number, lamp = 0): boolean[] {
  const out: boolean[] = [];
  for (let r = 0; r < 1 << n; r++) {
    const bits = Array.from({ length: n }, (_, i) => ((r >> (n - 1 - i)) & 1) === 1);
    b.setInputs(bits);
    sim.runFor(ms(120));
    out.push(b.lit(lamp));
  }
  return out;
}

describe('breadboard', () => {
  it('two switches in series are AND, in parallel OR, with no relay at all', () => {
    const { sim, b } = board();
    b.load({ wires: [['plus1', 'S1.in'], ['S1.out', 'S2.in'], ['S2.out', 'L1.a'], ['L1.b', 'minus1']] });
    expect(table(sim, b, 2)).toEqual([false, false, false, true]);
    expect(formatExpr(readBoard(b).lamps[0].expr!)).toBe('A·B');
    b.load({ wires: [['plus1', 'S1.in'], ['plus1', 'S2.in'], ['S1.out', 'L1.a'], ['S2.out', 'L1.a'], ['L1.b', 'minus1']] });
    expect(table(sim, b, 2)).toEqual([false, true, true, true]);
    expect(formatExpr(readBoard(b).lamps[0].expr!)).toBe('A + B');
  });

  for (const [kind, want, expr] of [
    ['AND', [false, false, false, true], 'A·B'],
    ['OR', [false, true, true, true], 'A + B'],
    ['NAND', [true, true, true, false], "A' + B'"],
    ['XOR', [false, true, true, false], "A·B' + A'·B"],
  ] as const) {
    it(`${kind} from the gate drawer, on relays`, () => {
      const { sim, b } = board();
      b.load({ wires: [...inputs, ...gateWires(kind, { relays: ['R1', 'R2'], inputs: ['S1.out', 'S2.out'], output: 'L1.a', plus: 'plus2', minus: 'minus2' }), ['L1.b', 'minus1']] });
      expect(table(sim, b, 2)).toEqual(want);
      const r = readBoard(b);
      expect(equivalent(r.lamps[0].expr!, parseExpr(expr).expr), formatExpr(r.lamps[0].expr!)).toBe(true);
      expect(r.relaysUsed).toBe(2);
    });
  }

  it('NOT: a relay’s back contact', () => {
    const { sim, b } = board();
    b.load({ wires: [...inputs, ...gateWires('NOT', { relays: ['R1'], inputs: ['S1.out'], output: 'L1.a', plus: 'plus2', minus: 'minus2' }), ['L1.b', 'minus1']] });
    expect(table(sim, b, 1)).toEqual([true, false]);
    expect(formatExpr(readBoard(b).lamps[0].expr!)).toBe("A'");
  });

  it('a relay’s output drives another relay’s coil: the readings follow the chain', () => {
    const { sim, b } = board();
    // NOT A drives the coil of a relay whose front contact lights the lamp: NOT (NOT A) = A, two relay times late
    b.load({
      wires: [
        ...inputs,
        ...gateWires('NOT', { relays: ['R1'], inputs: ['S1.out'], output: 'R2.coil1', plus: 'plus2', minus: 'minus2' }),
        ['R2.coil2', 'minus2'],
        ['plus3', 'R2.1.C'],
        ['R2.1.NO', 'L1.a'],
        ['L1.b', 'minus1'],
      ],
    });
    expect(formatExpr(readBoard(b).lamps[0].expr!)).toBe("A'");
    sim.runFor(ms(100));
    expect(b.lit(0)).toBe(true); // A open: R1 at rest, its back contact feeds R2's coil, R2 lights the lamp
    const t0 = sim.now;
    b.setSwitch(0, true);
    sim.runUntilTrue(() => !b.lit(0), { maxTime: t0 + ms(100) });
    // R1's back contact opens the moment its armature leaves (about 3.5 ms), and only then can R2's coil current
    // fall to its drop-out (about 6 ms more): the two relays' times add
    expect(sim.now - t0).toBeGreaterThan(ms(8.5));
    expect(sim.now - t0).toBeLessThan(ms(12));
    expect(b.relays[0].relay.operated.value).toBe(true);
  });

  it('reads a relay that holds itself in as memory', () => {
    const { b } = board();
    // A pulls R1 in; R1's own front contact keeps feeding its coil: it stays in after A opens
    b.load({ wires: [['plus1', 'S1.in'], ['S1.out', 'R1.coil1'], ['R1.coil2', 'minus1'], ['plus2', 'R1.1.C'], ['R1.1.NO', 'R1.coil1'], ['plus3', 'R1.2.C'], ['R1.2.NO', 'L1.a'], ['L1.b', 'minus3']] });
    const r = readBoard(b);
    expect(r.latched).toEqual(['R1']);
    expect(r.lamps[0].feedback).toBe(true);
  });
});
