/** DEC's LP26 band printer on the line-printer part: its rated speeds, and C as typed. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { DEC_LP26_64, DEC_LP26_96, LinePrinter } from './index';

describe('line printer: DEC LP26 band printer', () => {
  it('prints 445 lines a minute with the 96-character band, 600 with the 64', () => {
    for (const [spec, lpm] of [
      [DEC_LP26_96, 445],
      [DEC_LP26_64, 600],
    ] as const) {
      const sim = new Sim();
      const lp = new LinePrinter(sim, spec);
      for (let i = 0; i < lpm; i++) lp.print(`line ${i + 1}`);
      sim.runToIdle();
      expect(lp.count).toBe(lpm);
      expect(sim.now / 1e6).toBeCloseTo(60, 3);
    }
  });

  it('the 96-character band prints C as typed, small letters and braces too; every hammer fires inside the line', () => {
    const sim = new Sim();
    const lp = new LinePrinter(sim, DEC_LP26_96);
    const src = 'main() { printf("hello, world\\n"); } /* a | b & c ~ d */';
    lp.print(src);
    sim.runUntilTrue(() => lp.current !== null);
    const c = lp.current!;
    for (const t of c.fires) if (t >= 0) expect(t).toBeLessThanOrEqual(c.t1);
    sim.runToIdle();
    expect(lp.pages[0][0]).toBe(src);
    expect(lp.missing).toBe(0);
  });

  it('the 64-character band has no small letters: they print blank', () => {
    const sim = new Sim();
    const lp = new LinePrinter(sim, DEC_LP26_64);
    lp.print('MAIN() main()');
    sim.runToIdle();
    expect(lp.pages[0][0]).toBe('MAIN()     ()');
    expect(lp.missing).toBe(4);
  });
});
