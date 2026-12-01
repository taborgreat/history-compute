/** The mechanical face (Zuse's sliding plates): every gate's rule, at the pace of the machine's engagements. */
import { describe, expect, it } from 'vitest';
import { boolSignal } from '../../core/signal';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import { GATE_KINDS, gateTable, GATES } from './gates';
import { buildMechanicalGate } from './mechanical-face';

describe('logic · the mechanical face', () => {
  for (const kind of GATE_KINDS) {
    it(`${kind} of sliding plates matches its truth table`, () => {
      const sim = new Sim();
      const n = GATES[kind].arity;
      const ins = Array.from({ length: n }, (_, i) => boolSignal(sim, `plate ${i}`));
      const g = buildMechanicalGate(sim, kind, { inputs: ins, engagement: ms(250) });
      expect(g.face).toBe('mechanical');
      for (const row of gateTable(kind)) {
        row.inputs.forEach((v, i) => ins[i].set(v));
        sim.runFor(ms(2500));
        expect(g.out.value, `${kind} ${row.inputs.map(Number).join('')}`).toBe(row.out);
        expect(g.actuated.at()).toBe(row.out ? 1 : 0);
      }
      g.dispose();
    });
  }

  it('moves only in its engagement: the output follows within a cycle and an engagement, never at once', () => {
    const sim = new Sim();
    const a = boolSignal(sim, 'a');
    const g = buildMechanicalGate(sim, 'BUF', { inputs: [a], engagement: ms(250) });
    sim.runFor(ms(100));
    const t0 = sim.now;
    a.set(true);
    expect(g.out.value).toBe(false);
    sim.runUntilTrue(() => g.out.value, { maxTime: t0 + ms(5000) });
    const took = sim.now - t0;
    expect(took).toBeGreaterThan(ms(250));
    expect(took).toBeLessThanOrEqual(ms(1250));
    // the machine is still: no events once the plates have moved
    sim.runFor(ms(600));
    expect(sim.pending).toBe(0);
  });
});
