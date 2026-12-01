import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { ms } from '../../core/time';
import {
  createCarriage,
  createTypebars,
  SHOLES_GLIDDEN_BASKET,
  SHOLES_GLIDDEN_CARRIAGE,
  SHOLES_GLIDDEN_TYPEBARS,
  TELEPRINTER_CARRIAGE,
} from './index';

describe('the carriage: escapement, carriage return and line feed', () => {
  it('fills a line left to right, one letter space per strike', () => {
    const sim = new Sim();
    const c = createCarriage(sim, SHOLES_GLIDDEN_CARRIAGE);
    for (const ch of 'HELLO') {
      c.strike(ch);
      sim.runFor(ms(50));
    }
    expect(c.column).toBe(5);
    expect(c.x.at()).toBeCloseTo(5);
    expect(c.lines()).toEqual(['HELLO']);
  });

  it('return and line feed are two separate motions; the typewriter lever does both, feed first', () => {
    const sim = new Sim();
    const c = createCarriage(sim, SHOLES_GLIDDEN_CARRIAGE);
    for (const ch of 'AB') {
      c.strike(ch);
      sim.runFor(ms(50));
    }
    const kinds: string[] = [];
    c.events.on((e) => kinds.push(e.kind));
    // line feed alone: the paper goes up, the carriage stays
    c.lineFeed();
    sim.runFor(ms(300));
    expect(c.line).toBe(1);
    expect(c.x.at()).toBeCloseTo(2);
    // carriage return alone: the carriage goes back, the paper stays
    c.carriageReturn();
    sim.runFor(ms(600));
    expect(c.x.at()).toBeCloseTo(0);
    expect(c.line).toBe(1);
    c.strike('C');
    sim.runFor(ms(50));
    // the lever: feed, then return
    const t0 = sim.now;
    const times: Record<string, number> = {};
    c.events.on((e) => (times[e.kind] ??= e.t - t0));
    c.returnAndFeed();
    sim.runFor(ms(800));
    expect(times.feed).toBe(0);
    expect(times.return).toBeGreaterThan(0);
    c.strike('D');
    expect(c.lines()).toEqual(['AB', 'C', 'D']);
    expect(kinds.slice(0, 2)).toEqual(['feed', 'return']);
  });

  it('rings the bell near the margin and piles letters up at it', () => {
    const sim = new Sim();
    const c = createCarriage(sim, { ...TELEPRINTER_CARRIAGE, columns: 10, bellAt: 7 });
    let bells = 0;
    c.events.on((e) => {
      if (e.kind === 'bell') bells++;
    });
    for (let i = 0; i < 12; i++) {
      c.strike(String(i % 10));
      sim.runFor(ms(20));
    }
    expect(bells).toBe(1);
    expect(c.column).toBe(9);
    expect(c.pileUps).toBe(3);
    expect(c.lines()[0]).toBe('0123456781'); // the last place took 9, then 0, then 1
  });

  it('two letters struck before the carriage has moved land in the same place', () => {
    const sim = new Sim();
    const c = createCarriage(sim, SHOLES_GLIDDEN_CARRIAGE);
    c.strike('A');
    c.strike('B');
    expect(c.lines()).toEqual(['B']);
  });

  it('a letter struck during a return lands where the carriage has got to', () => {
    const sim = new Sim();
    const c = createCarriage(sim, TELEPRINTER_CARRIAGE);
    for (let i = 0; i < 40; i++) c.strike('X');
    sim.runFor(ms(100));
    c.carriageReturn();
    sim.runFor(ms(30));
    c.lineFeed();
    const s = c.strike('Y');
    expect(s.column).toBeGreaterThan(5);
    expect(s.column).toBeLessThan(40);
  });
});

describe('the typebar basket of the 1874 Sholes & Glidden', () => {
  const basket = () => {
    const sim = new Sim();
    return { sim, b: createTypebars(sim, { slots: SHOLES_GLIDDEN_BASKET, ...SHOLES_GLIDDEN_TYPEBARS }) };
  };

  it('has 44 bars, at the distances Yasuoka and Yasuoka measured', () => {
    const { b } = basket();
    expect(b.bars.length).toBe(44);
    expect(new Set(SHOLES_GLIDDEN_BASKET).size).toBe(44);
    const deg = (x: string, y: string) => Math.round(b.angleBetween(x, y));
    // their Table 1: TH 180°, ER 16°, HE 147°, IN 123°, AN 106°, IT 49°, ET 33°, AS 25°, OU 33°, LE 164°, NT 172°
    expect([deg('T', 'H'), deg('E', 'R'), deg('H', 'E'), deg('I', 'N'), deg('A', 'N'), deg('I', 'T'), deg('E', 'T'), deg('A', 'S'), deg('O', 'U'), deg('L', 'E'), deg('N', 'T')]).toEqual([
      180, 16, 147, 123, 106, 49, 33, 25, 33, 164, 172,
    ]);
  });

  it('a single bar rises, strikes the printing point, and falls back', () => {
    const { sim, b } = basket();
    let struck = '';
    b.struck.on((e) => (struck = e.bar.char));
    const bar = b.swing('A')!;
    sim.runFor(ms(10));
    expect(b.state(bar)).toBe('rising');
    sim.runFor(ms(25));
    expect(struck).toBe('A');
    sim.runToIdle();
    expect(b.state(bar)).toBe('rest');
    const top = b.headFor(bar, 1);
    const p = b.printingPoint;
    expect(Math.hypot(top[0] - p[0], top[1] - p[1], top[2] - p[2])).toBeLessThan(1e-9);
  });

  it('two neighbours struck close together tangle; two bars from across the basket do not', () => {
    // 3 and 4 are next to each other in the basket; T and H are opposite (180°)
    const near = basket();
    near.b.swing('4');
    near.sim.runFor(ms(45)); // the 4 has printed and is falling back
    near.b.swing('3');
    near.sim.runToIdle();
    expect(near.b.isJammed).toBe(true);
    expect(near.b.tangles).toBe(1);

    const far = basket();
    let printed = '';
    far.b.struck.on((e) => (printed += e.bar.char));
    far.b.swing('T');
    far.sim.runFor(ms(45));
    far.b.swing('H');
    far.sim.runToIdle();
    expect(far.b.isJammed).toBe(false);
    expect(printed).toBe('TH');
  });

  it('the closer two bars are in the basket, the longer the gap at which they still tangle', () => {
    const safeGap = (a: string, c: string) => {
      for (let gap = 0; gap <= 200; gap += 2) {
        const { sim, b } = basket();
        b.swing(a);
        sim.runFor(ms(gap));
        b.swing(c);
        sim.runToIdle();
        if (!b.isJammed) return gap;
      }
      return Infinity;
    };
    const adjacent = safeGap('E', '4'); // one slot apart
    const two = safeGap('R', 'E'); // two slots: ER, "placed adjacently" (Yasuoka)
    const opposite = safeGap('T', 'H');
    expect(adjacent).toBeGreaterThan(two);
    expect(two).toBeGreaterThan(opposite);
    expect(opposite).toBeLessThan(25);
    expect(adjacent).toBeGreaterThan(40);
    expect(adjacent).toBeGreaterThan(2 * opposite);
  });

  it('a tangle is cleared by hand and the bars fall back', () => {
    const { sim, b } = basket();
    b.swing('E');
    b.swing('R'); // struck together
    sim.runFor(ms(100));
    expect(b.isJammed).toBe(true);
    expect(b.clear()).toBe(true);
    sim.runToIdle();
    expect(b.inFlight().length).toBe(0);
    expect(b.isJammed).toBe(false);
  });
});
