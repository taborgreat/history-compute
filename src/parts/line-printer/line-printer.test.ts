/** The line printer: whole lines at the rated speed, carriage control, forms, the chain. */
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { sec } from '../../core/time';
import { IBM_1403_MODEL_2, LinePrinter } from './index';

describe('line printer (IBM 1403 Model 2)', () => {
  it('prints single-spaced lines at 600 a minute: 600 lines take one minute', () => {
    const sim = new Sim();
    const lp = new LinePrinter(sim);
    for (let i = 0; i < 600; i++) lp.print(`LINE ${i + 1}`);
    sim.runToIdle();
    expect(lp.count).toBe(600);
    expect(sim.now / 1e6).toBeCloseTo(60, 3);
  });

  it('a line is printed whole: every hammer fires within one pass of a 48-character section of the chain (about 80 ms)', () => {
    const sim = new Sim();
    const lp = new LinePrinter(sim);
    lp.print('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+-*/=().,$\' MEET ME AT NOON.');
    sim.runUntilTrue(() => lp.current !== null);
    const c = lp.current!;
    const fired = [...c.fires].filter((t) => t >= 0);
    expect(fired.length).toBeGreaterThan(40);
    const scan = (48 * IBM_1403_MODEL_2.slugPitch) / IBM_1403_MODEL_2.chainInchesPerSecond;
    for (const t of fired) {
      expect(t).toBeGreaterThanOrEqual(c.t0);
      expect(t - c.t0).toBeLessThan(scan * 1e6 + 1);
    }
    expect(c.t1 - c.t0).toBeGreaterThan(scan * 1e6);
  });

  it('FORTRAN carriage control: 1 starts a new form, 0 double-spaces, + overprints', () => {
    const sim = new Sim();
    const lp = new LinePrinter(sim);
    lp.printControlled('1PAGE ONE');
    lp.printControlled(' LINE TWO');
    lp.printControlled('0AFTER A BLANK');
    lp.printControlled('+      ---');
    lp.printControlled('1PAGE TWO');
    sim.runToIdle();
    expect(lp.pages.length).toBe(2);
    expect(lp.pages[0]).toEqual(['PAGE ONE', 'LINE TWO', '', 'AFTER ---LANK']);
    expect(lp.pages[1]).toEqual(['PAGE TWO']);
  });

  it('a skip to a new form runs fast (75 in a second past eight lines): far quicker than spacing line by line', () => {
    const sim = new Sim();
    const lp = new LinePrinter(sim);
    lp.printControlled(' TOP');
    sim.runToIdle();
    const t0 = sim.now;
    lp.printControlled('1NEXT FORM');
    sim.runToIdle();
    const skip = sim.now - t0;
    expect(skip).toBeLessThan(sec(0.3));
    expect(skip).toBeGreaterThan(lp.printUs);
  });

  it('a character the chain does not carry is left blank', () => {
    const sim = new Sim();
    const lp = new LinePrinter(sim);
    lp.print('HELLO! WHAT?');
    sim.runToIdle();
    expect(lp.pages[0][0]).toBe('HELLO  WHAT');
    expect(lp.missing).toBe(2);
  });

  it('lines run onto the next form at 66 lines; the paper can be torn off', () => {
    const sim = new Sim();
    const lp = new LinePrinter(sim);
    for (let i = 0; i < 70; i++) lp.print(String(i));
    sim.runToIdle();
    expect(lp.pages.length).toBe(2);
    expect(lp.pages[0].length).toBe(66);
    const torn = lp.tearOff();
    expect(torn.length).toBe(2);
    expect(lp.pages).toEqual([[]]);
  });
});
