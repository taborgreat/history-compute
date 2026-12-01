/** The transistor part: the Ebers–Moll law solved on the shared circuit, the switch, and the flip-flop of transistors. */
import { describe, expect, it } from 'vitest';
import { Circuit } from '../../core/circuit';
import { Sim } from '../../core/sim';
import { us } from '../../core/time';
import { createTransistorFlipFlop } from './flip-flop';
import { createDiode, createTransistor, pnjlim, TRANSISTOR_2N706 } from './model';

/** A transistor with its collector on a 1 kΩ load from +5 V, its base fed from a set voltage through 33 kΩ. */
function stage(baseVolts: number) {
  const sim = new Sim();
  const c = new Circuit(sim, 'one transistor');
  const vcc = c.node('+5 V');
  c.battery('supply', vcc, c.gnd, 5, 0.05);
  const col = c.node('collector');
  c.resistor('load', vcc, col, 1000);
  const drive = c.node('drive');
  const knob = c.battery('base drive', drive, c.gnd, baseVolts, 0.05);
  const base = c.node('base');
  c.resistor('base resistor', drive, base, 33_000);
  const t = createTransistor(c, { collector: col, base, emitter: c.gnd, spec: TRANSISTOR_2N706 });
  return { sim, c, t, knob, col };
}

describe('transistor · the Ebers–Moll law on the circuit', () => {
  it('no base current: cut off, no collector current, the full supply across it', () => {
    const { t } = stage(0);
    expect(t.settled).toBe(true);
    expect(t.region).toBe('cut off');
    expect(Math.abs(t.ic)).toBeLessThan(1e-9);
    expect(t.vce).toBeGreaterThan(4.99);
  });

  it('a small base current controls a collector current β times larger (active)', () => {
    const { t } = stage(1.0);
    expect(t.settled).toBe(true);
    expect(t.region).toBe('active');
    // about (1.0 − 0.65) / 33 kΩ ≈ 10 µA into the base
    expect(t.ib).toBeGreaterThan(5e-6);
    expect(t.ib).toBeLessThan(15e-6);
    expect(t.ic / t.ib).toBeCloseTo(TRANSISTOR_2N706.betaF, 0);
    expect(t.vbe).toBeGreaterThan(0.55);
    expect(t.vbe).toBeLessThan(0.7);
  });

  it('more base current than the load needs: saturated, a switch closed, a tenth of a volt across it', () => {
    const { t } = stage(5);
    expect(t.settled).toBe(true);
    expect(t.region).toBe('saturated');
    expect(t.vce).toBeLessThan(0.2);
    expect(t.ic).toBeGreaterThan(4.7e-3);
    expect(t.ic).toBeLessThan(5.01e-3);
    expect(t.ic / t.ib).toBeLessThan(TRANSISTOR_2N706.betaF);
  });

  it('turning the drive up and down moves through every region and back, solving each time', () => {
    const { t, knob } = stage(0);
    const seen: string[] = [];
    for (const v of [0, 0.8, 2, 5, 9, 1.2, 0]) {
      knob.setVolts(v);
      expect(t.settled, `${v} V`).toBe(true);
      seen.push(t.region);
    }
    expect(seen).toEqual(['cut off', 'active', 'active', 'saturated', 'saturated', 'active', 'cut off']);
    // Kirchhoff: the emitter carries the base and collector currents together
    expect(t.ie).toBeCloseTo(t.ic + t.ib, 12);
  });

  it('a diode conducts one way only', () => {
    const sim = new Sim();
    const c = new Circuit(sim);
    const p = c.node('p');
    const bat = c.battery('b', p, c.gnd, 5, 0.05);
    const a = c.node('a');
    c.resistor('r', p, a, 1000);
    const d = createDiode(c, 'd', a, c.gnd);
    expect(d.current).toBeGreaterThan(4e-3);
    expect(d.volts).toBeGreaterThan(0.6);
    expect(d.volts).toBeLessThan(0.75);
    bat.setVolts(-5);
    expect(Math.abs(d.current)).toBeLessThan(1e-9);
  });

  it('pnjlim takes big forward steps along the logarithm', () => {
    const vt = 0.02585;
    const vcrit = vt * Math.log(vt / (Math.SQRT2 * 1e-14));
    expect(pnjlim(5, 0, vt, vcrit)).toBeLessThan(0.2);
    expect(pnjlim(0.9, 0.7, vt, vcrit)).toBeLessThan(0.8);
    expect(pnjlim(0.3, 0.7, vt, vcrit)).toBe(0.3);
  });
});

describe('transistor · the flip-flop of transistors', () => {
  it('holds its bit until pulsed; SET and RESET change it over in about 0.1 µs', () => {
    const sim = new Sim();
    const ff = createTransistorFlipFlop(sim, { lamp: true });
    expect(ff.settled).toBe(true);
    expect(ff.value).toBe(0);
    expect(ff.conductingSide).toBe(0);
    expect(ff.lampOn).toBe(false);
    ff.set();
    sim.runFor(us(1));
    expect(ff.value).toBe(1);
    expect(ff.lampOn).toBe(true);
    // the pulse has ended long ago, and it holds
    sim.runFor(us(1_000_000));
    expect(ff.value).toBe(1);
    expect(ff.conductingSide).toBe(1);
    expect(ff.collectorVolts(1)).toBeLessThan(0.2);
    expect(ff.collectorVolts(0)).toBeGreaterThan(3);
    ff.reset();
    sim.runFor(us(1));
    expect(ff.value).toBe(0);
    expect(ff.lampOn).toBe(false);
    expect(ff.flipTime).toBeCloseTo(0.115, 6);
    // milliwatts, not watts
    const p = ff.power();
    expect(p.flag).toBeGreaterThan(0.01);
    expect(p.flag).toBeLessThan(0.06);
    expect(ff.parts().joints).toBeGreaterThan(15);
  });
});
