/**
 * The opened tube on its stand (headless): one 6J5 triode with its plate on
 * 250 V through a 10 kΩ load, and its grid on a knob (a bias battery from 0 to
 * −20 V). Turn the knob and the plate current follows; past about −11 V the
 * grid turns every electron back and the tube is cut off. Switch the heater
 * off and the cathode cools: no electrons at all, whatever the grid says.
 */
import { Circuit, type Battery } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { createTriode, TUBE_6J5, type Triode } from '../../parts/tube/model';

export const DEMO = { plateVolts: 250, plateLoad: 10_000, gridMin: -20, gridMax: 0, gridStart: -6 };

export class OpenedTube {
  readonly circuit: Circuit;
  readonly tube: Triode;
  readonly gridBattery: Battery;
  readonly changed = new Emitter<void>();

  constructor(readonly sim: Sim) {
    const c = (this.circuit = new Circuit(sim, 'the opened tube'));
    const bplus = c.node('B+ 250 V');
    const plate = c.node('plate');
    const grid = c.node('grid');
    c.battery('plate supply', bplus, c.gnd, DEMO.plateVolts, 5);
    c.resistor('plate load (10 kΩ)', bplus, plate, DEMO.plateLoad);
    this.gridBattery = c.battery('grid bias (the knob)', grid, c.gnd, DEMO.gridStart, 1);
    this.tube = createTriode(sim, c, { name: 'the opened tube', spec: TUBE_6J5, plate, grid, cathode: c.gnd });
  }

  get gridVolts(): number {
    return this.gridBattery.emf;
  }

  /** Set the knob, V (0 … −20). */
  setGrid(v: number): void {
    const x = Math.max(DEMO.gridMin, Math.min(DEMO.gridMax, Math.round(v * 2) / 2));
    if (x === this.gridBattery.emf) return;
    this.gridBattery.setVolts(x);
    this.changed.emit();
  }

  setHeater(on: boolean): void {
    this.tube.setHeater(on);
    this.changed.emit();
  }

  /** Where the grid cuts the tube off with the plate where it stands now (Va + µ·Vg = 0). */
  get cutoffVolts(): number {
    return -this.tube.plateVolts / this.tube.spec.mu;
  }

  state(): Record<string, string | number | boolean> {
    return { ...this.tube.state(), knob: `${this.gridVolts.toFixed(1)} V on the grid`, 'cut off below': `${this.cutoffVolts.toFixed(1)} V` };
  }

  dispose(): void {
    this.tube.dispose();
    this.changed.clear();
  }
}
