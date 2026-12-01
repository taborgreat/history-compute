/**
 * The flip-flop made of transistors: Eccles and Jordan's pair (the carried part
 * 'flip-flop', born at D5 with triodes: src/parts/flip-flop) with two
 * transistors in place of the two tubes, as the transistor computers of the
 * late 1950s built it (MIT's TX-0, 1956), and as Texas Instruments' first
 * integrated circuit for sale, the Type 502 binary flip-flop (March 1960), put
 * it on one piece of semiconductor.
 *
 * Each transistor's collector is joined through a resistor to the other's base.
 * The one that conducts holds its collector near 0 V, and so holds the other's
 * base low, cut off; the cut-off one's collector stands high and feeds the
 * first one's base: each holds the other. That is one stored bit, kept as long
 * as there is power, with nothing moving and no heater.
 *  - set(): A's base is pulled to ground for a moment: A turns off, its
 *    collector rises, B turns on and holds A off after the pulse: 1.
 *  - reset(): the same on B's base: 0.
 * With `lamp: true` a third transistor, its base fed from A's collector, lights
 * a small lamp while the pair holds 1 (A off).
 *
 *   const ff = createTransistorFlipFlop(sim, { initial: 0, lamp: true });
 *   ff.set();  sim.runFor(1);  ff.q.value === true;  ff.lampOn === true
 *
 * Simplifications: solved as direct current; the change-over takes the
 * transistor's own switching times (turning off, then on: 115 ns for the
 * 2N706) after a pulse arrives; the resistor values (1 kΩ collector loads,
 * 10 kΩ cross-coupling, 22 kΩ to ground from each base, a 5 V supply) and the
 * 5 V, 25 mA panel lamp are assumed, typical of the period.
 */
import { Circuit, type Battery, type Lamp, type NodeId, type Resistor, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { ns, us, type Time } from '../../core/time';
import { createTransistor, fmtCurrent, TRANSISTOR_2N706, type Transistor, type TransistorSpec } from './model';

/** The pair's resistances and supply (assumed, typical of the period's saturated flip-flops). */
export const TRANSISTOR_FLIP_FLOP = {
  vcc: 5,
  collectorLoad: 1000,
  crossCoupling: 10_000,
  baseToGround: 22_000,
  /** The lamp driver's base resistor from A's collector, and the lamp (5 V, 25 mA: 200 Ω). */
  lampBase: 3300,
  lampOhms: 200,
  lampWatts: 0.125,
  /** A pulse holds a base to ground this long. */
  pulseWidth: us(0.2),
};

export interface TransistorFlipFlopOptions {
  name?: string;
  /** Build in this circuit (default: its own, with its own 5 V supply). */
  circuit?: Circuit;
  /** The supply node (needed with `circuit`). */
  supply?: NodeId;
  spec?: TransistorSpec;
  /** 0 (default): A conducts; 1: B conducts. */
  initial?: 0 | 1;
  /** A third transistor lighting a lamp while the pair holds 1. */
  lamp?: boolean;
  /** From a pulse to the pair having changed over (default: the transistor's turn-off and turn-on times). */
  flipTime?: Time;
  pulseWidth?: Time;
}

export interface TransistorFlipFlopChange {
  q: boolean;
  t: Time;
  by: 'set' | 'reset';
}

export class TransistorFlipFlop {
  readonly name: string;
  readonly circuit: Circuit;
  readonly supply: NodeId;
  readonly battery: Battery | null;
  /** [A, B]: A conducting holds 0, B conducting holds 1. */
  readonly transistors: [Transistor, Transistor];
  /** The lamp driver, if any. */
  readonly driver: Transistor | null;
  readonly lamp: Lamp | null;
  readonly collectors: [NodeId, NodeId];
  readonly bases: [NodeId, NodeId];
  readonly q: Signal<boolean>;
  readonly changed = new Emitter<TransistorFlipFlopChange>();
  readonly pulsed = new Emitter<{ input: 'set' | 'reset'; t: Time }>();
  flips = 0;
  lastChange: Time | null = null;
  readonly flipTime: Time;
  readonly pulseWidth: Time;
  private readonly pulses: [Switch, Switch];
  private readonly resistors: Resistor[] = [];
  private readonly timers = new Set<EventHandle>();

  constructor(
    readonly sim: Sim,
    o: TransistorFlipFlopOptions = {},
  ) {
    this.name = o.name ?? 'transistor flip-flop';
    const K = TRANSISTOR_FLIP_FLOP;
    const c = (this.circuit = o.circuit ?? new Circuit(sim, this.name));
    if (o.supply !== undefined) {
      this.supply = o.supply;
      this.battery = null;
    } else {
      this.supply = c.node(`${this.name} +${K.vcc} V`);
      this.battery = c.battery(`${this.name} supply`, this.supply, c.gnd, K.vcc, 0.05);
    }
    const spec = o.spec ?? TRANSISTOR_2N706;
    const sw = spec.switching ?? { on: ns(40), off: ns(75) };
    this.flipTime = o.flipTime ?? sw.off + sw.on;
    this.pulseWidth = o.pulseWidth ?? K.pulseWidth;
    const one = (o.initial ?? 0) === 1;
    const ca = c.node(`${this.name} collector A`);
    const cb = c.node(`${this.name} collector B`);
    const ba = c.node(`${this.name} base A`);
    const bb = c.node(`${this.name} base B`);
    this.collectors = [ca, cb];
    this.bases = [ba, bb];
    const R = (label: string, a: NodeId, b: NodeId, ohms: number) => {
      const r = c.resistor(`${this.name} ${label}`, a, b, ohms);
      this.resistors.push(r);
      return r;
    };
    R('collector load A', this.supply, ca, K.collectorLoad);
    R('collector load B', this.supply, cb, K.collectorLoad);
    R("A's collector to B's base", ca, bb, K.crossCoupling);
    R("B's collector to A's base", cb, ba, K.crossCoupling);
    R("A's base to ground", ba, c.gnd, K.baseToGround);
    R("B's base to ground", bb, c.gnd, K.baseToGround);
    this.transistors = [
      createTransistor(c, { name: `${this.name} transistor A`, spec, collector: ca, base: ba, emitter: c.gnd, initial: one ? 'off' : 'on' }),
      createTransistor(c, { name: `${this.name} transistor B`, spec, collector: cb, base: bb, emitter: c.gnd, initial: one ? 'on' : 'off' }),
    ];
    if (o.lamp) {
      const lb = c.node(`${this.name} lamp driver base`);
      const lc = c.node(`${this.name} lamp`);
      R('lamp driver base resistor', ca, lb, K.lampBase);
      this.lamp = c.lamp(`${this.name} lamp`, this.supply, lc, K.lampOhms, K.lampWatts);
      this.driver = createTransistor(c, { name: `${this.name} lamp driver`, spec, collector: lc, base: lb, emitter: c.gnd, initial: one ? 'on' : 'off' });
    } else {
      this.lamp = null;
      this.driver = null;
    }
    this.pulses = [c.switch(`${this.name} pulse on A's base`, ba, c.gnd, false), c.switch(`${this.name} pulse on B's base`, bb, c.gnd, false)];
    c.solve();
    this.q = boolSignal(sim, `${this.name} Q`, this.conductingSide === 1);
  }

  /** The stored bit now. */
  get value(): 0 | 1 {
    return this.q.value ? 1 : 0;
  }
  /** Which transistor conducts, as solved now: 0 for A, 1 for B. */
  get conductingSide(): 0 | 1 {
    return this.transistors[1].ic > this.transistors[0].ic ? 1 : 0;
  }
  get settled(): boolean {
    return this.transistors.every((t) => t.settled) && (!this.driver || this.driver.settled);
  }
  collectorVolts(side: 0 | 1): number {
    return this.circuit.voltage(this.collectors[side]);
  }
  baseVolts(side: 0 | 1): number {
    return this.circuit.voltage(this.bases[side]);
  }
  /** The lamp is lit (more than half its rated power). */
  get lampOn(): boolean {
    return !!this.lamp && this.lamp.brightness > 0.5;
  }
  /** Watts from the supply: the pair itself, and the lamp with its driver. */
  power(): { flag: number; lamp: number } {
    let flag = 0;
    for (const r of this.resistors) if (!r.name.includes('lamp')) flag += r.current * r.current * r.ohms;
    for (const t of this.transistors) flag += t.watts;
    let lamp = 0;
    if (this.lamp && this.driver) {
      lamp = this.lamp.current * this.lamp.current * this.lamp.ohms + this.driver.watts;
      const rb = this.resistors.find((r) => r.name.includes('lamp driver base'));
      if (rb) lamp += rb.current * rb.current * rb.ohms;
    }
    return { flag, lamp };
  }
  /** Parts and hand-made joints (every lead soldered once): the cost of one bit, wired by hand. */
  parts(): { transistors: number; resistors: number; lamps: number; joints: number } {
    const transistors = 2 + (this.driver ? 1 : 0);
    const resistors = this.resistors.length;
    const lamps = this.lamp ? 1 : 0;
    return { transistors, resistors, lamps, joints: transistors * 3 + resistors * 2 + lamps * 2 };
  }

  /** A pulse on A's base: stores 1. */
  set(): void {
    this.apply('set', 0);
  }
  /** A pulse on B's base: stores 0. */
  reset(): void {
    this.apply('reset', 1);
  }

  private apply(input: 'set' | 'reset', side: 0 | 1): void {
    const before = this.conductingSide;
    this.pulsed.emit({ input, t: this.sim.now });
    const sw = this.pulses[side];
    sw.set(true);
    const after = this.conductingSide;
    this.later(this.pulseWidth, () => sw.set(false), `${this.name}: the ${input} pulse ends`);
    if (after === before) return; // that transistor was already off
    this.lastChange = this.sim.now;
    this.later(this.flipTime, () => {
      const q = this.conductingSide === 1;
      if (q === this.q.value) return;
      this.flips++;
      this.q.set(q);
      this.changed.emit({ q, t: this.sim.now, by: input });
    }, `${this.name}: the pair changes over`);
  }

  private later(dt: Time, fn: () => void, label: string): void {
    const h = this.sim.after(dt, () => {
      this.timers.delete(h);
      fn();
    }, label);
    this.timers.add(h);
  }

  /** For the Inside card. */
  state(): Record<string, string | number | boolean> {
    const side = this.conductingSide;
    const [a, b] = this.transistors;
    const p = this.power();
    const parts = this.parts();
    return {
      holds: `${this.value}: transistor ${side ? 'B' : 'A'} conducts and holds transistor ${side ? 'A' : 'B'} cut off`,
      'collector A': `${this.collectorVolts(0).toFixed(2)} V (${fmtCurrent(a.ic)})`,
      'collector B': `${this.collectorVolts(1).toFixed(2)} V (${fmtCurrent(b.ic)})`,
      'base A': `${this.baseVolts(0).toFixed(2)} V`,
      'base B': `${this.baseVolts(1).toFixed(2)} V`,
      'changes over in': `about ${(this.flipTime * 1000).toFixed(0)} ns`,
      power: `${(p.flag * 1000).toFixed(1)} mW for the pair${this.lamp ? `, ${(p.lamp * 1000).toFixed(0)} mW for the lamp and its driver` : ''}`,
      parts: `${parts.transistors} transistors, ${parts.resistors} resistors${parts.lamps ? ', a lamp' : ''}: ${parts.joints} soldered joints`,
      changes: this.flips,
    };
  }

  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers.clear();
    for (const t of this.transistors) t.dispose();
    this.driver?.dispose();
    this.changed.clear();
    this.pulsed.clear();
  }
}

export function createTransistorFlipFlop(sim: Sim, o: TransistorFlipFlopOptions = {}): TransistorFlipFlop {
  return new TransistorFlipFlop(sim, o);
}
