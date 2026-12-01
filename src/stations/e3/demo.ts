/**
 * The opened transistor (headless): one n-p-n transistor (the transistor
 * part, a 2N706) with a small lamp in its collector on +5 V, and its base fed
 * from a knob (0 to 5 V) through 4.7 kΩ. Turn the knob: a base current of tens
 * of microamps sets a collector current β times larger, until the lamp takes
 * all the supply gives (saturated: the switch closed). Knob at 0: cut off.
 */
import { Circuit, type Battery, type Lamp } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { createTransistor, TRANSISTOR_2N706, type Transistor } from '../../parts/transistor/model';

/** The demonstration circuit (assumed): +5 V, a 5 V 25 mA panel lamp (200 Ω), 4.7 kΩ to the base. */
export const DEMO = { vcc: 5, lampOhms: 200, lampWatts: 0.125, baseOhms: 4700, maxDrive: 5 };

export class OpenedTransistor {
  readonly circuit: Circuit;
  readonly transistor: Transistor;
  readonly knob: Battery;
  readonly lamp: Lamp;
  readonly changed = new Emitter<void>();

  constructor(readonly sim: Sim) {
    const c = (this.circuit = new Circuit(sim, 'the opened transistor'));
    const vcc = c.node('+5 V');
    c.battery('supply', vcc, c.gnd, DEMO.vcc, 0.05);
    const col = c.node('collector');
    this.lamp = c.lamp('collector lamp', vcc, col, DEMO.lampOhms, DEMO.lampWatts);
    const drive = c.node('knob');
    this.knob = c.battery('base knob', drive, c.gnd, 0, 0.05);
    const base = c.node('base');
    c.resistor('base resistor', drive, base, DEMO.baseOhms);
    this.transistor = createTransistor(c, { name: 'the opened transistor', spec: TRANSISTOR_2N706, collector: col, base, emitter: c.gnd });
  }

  get driveVolts(): number {
    return this.knob.emf;
  }

  /** Set the knob (0 to 5 V on the base resistor). */
  setDrive(v: number): void {
    const x = Math.round(Math.max(0, Math.min(DEMO.maxDrive, v)) * 100) / 100;
    if (x === this.knob.emf) return;
    this.knob.setVolts(x);
    this.changed.emit();
  }

  state(): Record<string, string | number | boolean> {
    return { knob: `${this.driveVolts.toFixed(2)} V`, ...this.transistor.state(), lamp: this.lamp.brightness > 0.5 ? 'lit' : this.lamp.brightness > 0.05 ? 'glowing' : 'dark' };
  }

  dispose(): void {
    this.transistor.dispose();
    this.changed.clear();
  }
}
