/** The triode's rule, headless: the three-halves law, cut-off by the grid, the grid's own current, warm-up, on the shared solver. */
import { describe, expect, it } from 'vitest';
import { Circuit } from '../../core/circuit';
import { Sim } from '../../core/sim';
import { sec } from '../../core/time';
import { createTriode, tubeSupplies, TUBE_6J5 } from './model';

/** A tube with its plate on a battery and its grid on another: the data sheet's test set. */
function testSet(plate: number, grid: number) {
  const sim = new Sim();
  const c = new Circuit(sim, 'test set');
  const p = c.node('plate');
  const gnode = c.node('grid');
  const pb = c.battery('plate supply', p, c.gnd, plate, 0.01);
  const gb = c.battery('grid bias', gnode, c.gnd, grid, 0.01);
  const t = createTriode(sim, c, { plate: p, grid: gnode, cathode: c.gnd, spec: TUBE_6J5 });
  return { sim, c, t, pb, gb };
}

describe('tube · the triode', () => {
  it('passes the data sheet’s 9 mA at 250 V on the plate and −8 V on the grid', () => {
    const r = testSet(250, -8);
    expect(r.t.plateCurrent * 1000).toBeCloseTo(9, 1);
    expect(r.t.settled).toBe(true);
    // its plate resistance and transconductance come out near the data sheet's (7,700 Ω, 2,600 µmhos)
    const i0 = r.t.plateCurrent;
    r.pb.setVolts(260);
    const rp = 10 / (r.t.plateCurrent - i0);
    r.pb.setVolts(250);
    r.gb.setVolts(-7.5);
    const gm = (r.t.plateCurrent - i0) / 0.5;
    expect(rp).toBeGreaterThan(7700 * 0.8);
    expect(rp).toBeLessThan(7700 * 1.2);
    expect(gm).toBeGreaterThan(0.0026 * 0.9);
    expect(gm).toBeLessThan(0.0026 * 1.3);
  });

  it('a negative grid cuts it off: no current once Va + µ·Vg falls below nothing', () => {
    const r = testSet(250, -8);
    // cut-off at 250 V is where 250 + 20·Vg = 0: Vg = −12.5 V
    r.gb.setVolts(-12);
    expect(r.t.conducting).toBe(true);
    const near = r.t.plateCurrent;
    r.gb.setVolts(-13);
    expect(r.t.plateCurrent).toBeLessThan(near / 100);
    r.gb.setVolts(-20);
    expect(r.t.plateCurrent).toBeLessThan(1e-9);
    expect(r.t.conducting).toBe(false);
    expect(r.t.drivingVolts).toBeLessThan(0);
    // a few volts on the grid do what µ times as many on the plate would
    r.gb.setVolts(-8);
    const at8 = r.t.plateCurrent;
    r.gb.setVolts(-7);
    r.pb.setVolts(250 - TUBE_6J5.mu);
    expect(r.t.plateCurrent).toBeCloseTo(at8, 4);
  });

  it('a grid driven positive draws current and holds near the cathode', () => {
    const sim = new Sim();
    const c = new Circuit(sim, 'positive grid');
    const s = tubeSupplies(c);
    const p = c.node('plate');
    const gnode = c.node('grid');
    const drive = c.node('drive');
    c.resistor('plate load', s.plus, p, 20_000);
    c.resistor('grid resistor', drive, gnode, 100_000);
    c.battery('drive', drive, c.gnd, 30, 1);
    const t = createTriode(sim, c, { plate: p, grid: gnode, cathode: c.gnd });
    expect(t.gridVolts).toBeGreaterThan(0);
    expect(t.gridVolts).toBeLessThan(1);
    expect(t.gridCurrent).toBeGreaterThan(0.0002);
    expect(t.conducting).toBe(true);
    expect(t.plateVolts).toBeGreaterThan(20);
    expect(t.plateVolts).toBeLessThan(120);
  });

  it('a cathode follower’s cathode follows its grid, some volts above it', () => {
    const sim = new Sim();
    const c = new Circuit(sim, 'follower');
    const s = tubeSupplies(c);
    const gnode = c.node('grid');
    const k = c.node('cathode');
    const drive = c.battery('drive', gnode, c.gnd, 0, 1);
    c.resistor('cathode resistor', k, s.bias, 100_000);
    const t = createTriode(sim, c, { plate: s.plus, grid: gnode, cathode: k, drive: 'cathode' });
    const at = (v: number) => {
      drive.setVolts(v);
      return c.voltage(k);
    };
    for (const v of [-40, -20, 0, 20, 40]) {
      const vk = at(v);
      expect(vk - v, `grid ${v} V`).toBeGreaterThan(5);
      expect(vk - v, `grid ${v} V`).toBeLessThan(15);
    }
    expect(t.settled).toBe(true);
  });

  it('a cold tube passes nothing; its cathode takes seconds to come up to heat', () => {
    const r = testSet(250, -8);
    r.t.setHeater(false);
    r.sim.runFor(sec(30));
    expect(r.t.plateCurrent).toBeLessThan(1e-6);
    expect(r.t.heaterWatts).toBe(0);
    r.t.setHeater(true);
    expect(r.t.heaterWatts).toBeCloseTo(6.3 * 0.3, 6);
    r.sim.runFor(sec(2));
    const early = r.t.plateCurrent;
    expect(early).toBeLessThan(0.009 * 0.9);
    r.sim.runFor(sec(18));
    expect(r.t.plateCurrent * 1000).toBeCloseTo(9, 1);
    expect(r.t.temperature()).toBeGreaterThan(0.99);
  });
});
