import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { SlideRule, normalize } from './model';

describe('the slide rule', () => {
  it('multiplies by adding lengths: C index over 2 on D, cursor to 3 on C, reads 6 on D', () => {
    const r = new SlideRule(new Sim());
    r.slide.set(r.indexOver(2));
    r.cursor.set(r.xOf('C', 3));
    expect(r.cursor.at()).toBeCloseTo(r.length * (Math.log10(2) + Math.log10(3)), 12);
    expect(r.read('D').value).toBeCloseTo(6, 6);
  });

  it('uses the right index when the product runs off the end', () => {
    const r = new SlideRule(new Sim());
    const a = normalize(4738.215);
    const b = normalize(2914.662);
    r.slide.set(r.indexOver(a.m, 'right'));
    const x = r.xOf('C', b.m);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(r.length);
    r.cursor.set(x);
    const p = r.read('D');
    expect(p.value * 10).toBeCloseTo(a.m * b.m, 1); // 13.81: read 1.381
    expect(p.shown).toBe('1.382'); // to a fifth of a 0.01 division
  });

  it('has the graduations of a 25 cm rule, and reads to about three figures', () => {
    const r = new SlideRule(new Sim());
    expect(r.graduation('D', 1.5)).toBeCloseTo(0.01);
    expect(r.graduation('D', 3)).toBeCloseTo(0.02);
    expect(r.graduation('D', 7)).toBeCloseTo(0.05);
    expect(r.graduation('A', 1.5)).toBeCloseTo(0.02);
    expect(r.graduation('A', 30)).toBeCloseTo(0.5);
    // the worst reading error anywhere on D is under 0.25%
    let worst = 0;
    for (let x = 0; x <= r.length; x += 0.0003) {
      const rd = r.read('D', x, 0);
      worst = Math.max(worst, Math.abs(rd.value - rd.exact) / rd.exact);
    }
    expect(worst).toBeLessThan(0.0025);
  });

  it('squares on A and B: A over D reads the square', () => {
    const r = new SlideRule(new Sim());
    r.cursor.set(r.xOf('D', 3));
    expect(r.read('A').value).toBeCloseTo(9, 1);
  });
});
