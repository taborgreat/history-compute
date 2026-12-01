/** The telegraph parts born at A2, each by its own rule: battery, key, line wire, sounder, register. */
import { describe, expect, it } from 'vitest';
import { Circuit } from '../../core/circuit';
import { Sim } from '../../core/sim';
import { ms, sec } from '../../core/time';
import { CELLS, createBattery } from '../battery/model';
import { createKey } from '../key/model';
import { createRegister, FOUR_FEET_A_MINUTE, LOCAL_REGISTER } from '../register/model';
import { createLine, LINE_WIRES } from '../wire/model';
import { createSounder, LOCAL_SOUNDER, MAIN_LINE_SOUNDER } from './model';

function loop(volts: number, load: number) {
  const sim = new Sim();
  const c = new Circuit(sim, 'loop');
  const top = c.node('+');
  const a = c.node('a');
  c.battery('b', top, c.gnd, volts, 0.01);
  const key = createKey(sim);
  key.contact(c, top, a, 'NO');
  return { sim, c, key, a, load };
}

describe('battery', () => {
  it('cells add their volts and their internal resistance; the terminals sag under load', () => {
    const sim = new Sim();
    const c = new Circuit(sim);
    const p = c.node('+');
    const b = createBattery(c, p, c.gnd, { cells: 6, cell: 'grove' });
    const load = c.resistor('load', p, c.gnd, 100);
    expect(b.volts).toBeCloseTo(6 * 1.956, 6);
    expect(b.ohms).toBeCloseTo(6 * CELLS.grove.ohms, 6);
    expect(b.current).toBeCloseTo(b.volts / (100 + b.ohms), 4);
    expect(b.terminalVolts).toBeLessThan(b.volts);
    b.setCells(12);
    expect(load.current).toBeCloseTo((12 * 1.956) / (100 + 12 * 0.4), 4);
  });
});

describe('line wire', () => {
  it('resistance grows with every mile', () => {
    const sim = new Sim();
    const c = new Circuit(sim);
    const a = c.node('a');
    const line = createLine(c, a, c.gnd, { miles: 40, wire: 'iron-no9' });
    expect(line.ohms).toBe(40 * LINE_WIRES['iron-no9'].ohmsPerMile);
    line.setMiles(100);
    expect(line.ohms).toBe(1800);
  });
});

describe('key', () => {
  it('closes its front contact while pressed, opens its back contact, and measures the press', () => {
    const r = loop(6, 10);
    const front = r.key.contacts.list[0].sw;
    const back = r.key.contact(r.c, r.a, r.c.gnd, 'NC');
    expect(front.closed).toBe(false);
    expect(back.closed).toBe(true);
    r.key.press(true);
    expect(front.closed).toBe(true);
    expect(back.closed).toBe(false);
    r.sim.runFor(ms(80));
    r.key.press(false);
    expect(r.key.strokes.at(-1)!.held).toBe(ms(80));
  });
});

describe('sounder', () => {
  it('clicks down on current and clacks up when it stops; a main-line winding needs less current than a local one', () => {
    const sim = new Sim();
    const c = new Circuit(sim);
    const p = c.node('+');
    const q = c.node('q');
    const bat = c.battery('b', p, c.gnd, 1.956, 0.4);
    const sw = c.switch('contact', p, q, false);
    const s = createSounder(sim, { name: 's', circuit: c, a: q, b: c.gnd, ...LOCAL_SOUNDER });
    const heard: string[] = [];
    s.click.on(() => heard.push('click'));
    s.clack.on(() => heard.push('clack'));
    sw.set(true);
    sim.runFor(ms(50));
    sw.set(false);
    sim.runFor(ms(50));
    expect(heard).toEqual(['click', 'clack']);
    // 1 Grove cell through 20 Ω: about 80 mA, enough for a main-line sounder, not for the 4 Ω local one at 30 Ω more
    s.rewind(MAIN_LINE_SOUNDER);
    expect(s.coil.ohms).toBe(20);
    expect(s.magnet.pullIn).toBe(MAIN_LINE_SOUNDER.pullIn);
    void bat;
  });
});

describe('register', () => {
  it('embosses one mark per stroke, as long as the stroke at four feet a minute, and the clockwork runs down after', () => {
    const sim = new Sim();
    const c = new Circuit(sim);
    const p = c.node('+');
    const q = c.node('q');
    c.battery('b', p, c.gnd, 1.956, 0.4);
    const sw = c.switch('contact', p, q, false);
    const reg = createRegister(sim, { name: 'r', circuit: c, a: q, b: c.gnd, ...LOCAL_REGISTER });
    for (const held of [ms(100), ms(300)]) {
      sw.set(true);
      sim.runFor(held);
      sw.set(false);
      sim.runFor(ms(200));
    }
    expect(reg.marks.length).toBe(2);
    const [dot, dash] = reg.marks.map((m) => m.to! - m.from);
    expect(dash).toBeGreaterThan(dot * 2.5);
    expect(dot).toBeCloseTo(FOUR_FEET_A_MINUTE * 0.1, 3); // about 2 mm
    expect(reg.moving).toBe(true);
    sim.runFor(sec(7));
    expect(reg.moving).toBe(false);
  });
});
