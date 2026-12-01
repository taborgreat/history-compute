/**
 * The flip-flop (a carried part, spec 1.3): born at D5, the same object in E2's
 * registers and every memory after; D6 and D7 count with it. Headless, on the
 * shared circuit solver, with the tube part's triodes.
 *
 * Eccles and Jordan's "trigger relay" (patent filed 21 June 1918): two triodes,
 * each with its plate on a load resistor from B+, and each plate joined
 * through a divider to the OTHER tube's grid. While tube A conducts its plate
 * is low, so B's grid is held far below cut-off; B, cut off, has its plate
 * high, which holds A's grid up: each holds the other. That is one stored bit,
 * kept for as long as the power is on, with nothing moving.
 *
 *  - set(): a negative pulse on A's grid cuts A off; its plate rises, B's grid
 *    comes up, B conducts, its plate falls and holds A off after the pulse: 1.
 *  - reset(): the same on B's grid: 0.
 *  - trigger(): a pulse steered to whichever tube conducts: it changes state
 *    (W. B. Lewis's and Lifschutz and Lawson's scale-of-two counters of the
 *    1930s, ENIAC's counters).
 *
 *   const ff = createFlipFlop(sim, { initial: 0 });
 *   ff.set();  sim.runFor(us(5));  ff.q.value === true
 *   ff.neon(1)   // the neon across B's plate resistor glows while B conducts
 *
 *   const c = createCounter(sim, { bits: 4 });   // scale-of-two stages in a chain
 *   c.pulse() … c.value                          // counts 0 … 15, then wraps to 0
 *
 * Simplifications (name them in the Then panel of a station that relies on
 * them): solved as direct current; the change-over takes a fixed time (1 µs)
 * after a pulse arrives, and a trigger sooner than the resolving time (6.5 µs,
 * Lifschutz and Lawson 1938) after the last change is lost; the trigger's
 * steering (diodes or capacitors) is the pulse going to the conducting tube;
 * in a counter each stage is its own circuit, and the coupling capacitor
 * between stages passes only the falling edge, as an event; the neon lamps'
 * own small current is left out.
 */
import { Circuit, type NodeId, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { us, type Time } from '../../core/time';
import { createTransistorFlipFlop, type TransistorFlipFlop, type TransistorFlipFlopOptions } from '../transistor/flip-flop';
import { createTriode, fmtVolts, tubeSupplies, TUBE_6SN7, type Triode, type TriodeSpec, type TubeSupplies } from '../tube/model';

/** The pair's resistances (assumed, typical of the period: 20 kΩ plate loads, 100 kΩ dividers, B+ 250 V, bias −150 V). */
export const FLIP_FLOP_CIRCUIT = {
  plateLoad: 20_000,
  divTop: 100_000,
  divBottom: 100_000,
  /** The pulse pulls a grid toward the bias supply through this, Ω. */
  pulseOhms: 10_000,
  /** A neon lamp across a plate resistor strikes above this, V. */
  neonStrikes: 70,
};

/** From a pulse arriving to the pair having changed over; the shortest spacing of two triggers it still answers; a pulse's length. */
export const FLIP_FLOP_TIMES = { flipTime: us(1), resolvingTime: us(6.5), pulseWidth: us(1) };

export type FlipFlopInput = 'set' | 'reset' | 'trigger';

export interface FlipFlopOptions {
  name?: string;
  /** Build in this circuit, on these supplies (default: its own circuit and supplies). */
  circuit?: Circuit;
  supplies?: TubeSupplies;
  /** The triodes (default the two sections of a 6SN7). */
  tube?: TriodeSpec;
  /** 0 (default): tube A conducts; 1: tube B. */
  initial?: 0 | 1;
  flipTime?: Time;
  resolvingTime?: Time;
  pulseWidth?: Time;
}

export interface FlipFlopChange {
  q: boolean;
  t: Time;
  by: FlipFlopInput;
}

/**
 * What every flip-flop has, whatever it is made of (two triodes solved as a
 * circuit or worked by their rule, two transistors): the bit, the SET and
 * RESET pulses, and its changes. The carried part is one object across
 * technologies: `createFlipFlop` makes each of them.
 */
export interface FlipFlopBit {
  readonly name: string;
  /** 1 while it holds 1 (once the pair has changed over). */
  readonly q: Signal<boolean>;
  readonly value: 0 | 1;
  /** Fires when the stored bit changes (`by`: the pulse that changed it: 'set', 'reset' or 'trigger'). */
  readonly changed: { on(fn: (c: { q: boolean; t: Time; by: string }) => void): () => void };
  /** Changes so far; when the last one began. */
  readonly flips: number;
  readonly lastChange: Time | null;
  set(): void;
  reset(): void;
  state(): Record<string, string | number | boolean>;
  dispose(): void;
}

export class FlipFlop implements FlipFlopBit {
  readonly name: string;
  readonly circuit: Circuit;
  readonly supplies: TubeSupplies;
  /** [A, B]: A conducting holds 0, B conducting holds 1. */
  readonly tubes: [Triode, Triode];
  readonly plates: [NodeId, NodeId];
  readonly grids: [NodeId, NodeId];
  /** 1 while tube B conducts (once the pair has changed over). */
  readonly q: Signal<boolean>;
  /** Fires when the stored bit changes. */
  readonly changed = new Emitter<FlipFlopChange>();
  /** Fires when it goes from 1 to 0 (the carry into the next stage of a counter). */
  readonly fell = new Emitter<Time>();
  /** Fires when a pulse arrives (before the pair changes over). */
  readonly pulsed = new Emitter<{ input: FlipFlopInput; t: Time; lost: boolean }>();
  /** Changes so far, and triggers lost for coming too soon after a change. */
  flips = 0;
  lost = 0;
  /** When the last change began (the pulse that caused it). */
  lastChange: Time | null = null;
  readonly times: { flipTime: Time; resolvingTime: Time; pulseWidth: Time };
  private readonly pulses: [Switch, Switch];
  private readonly timers = new Set<EventHandle>();

  constructor(
    readonly sim: Sim,
    o: FlipFlopOptions = {},
  ) {
    this.name = o.name ?? 'flip-flop';
    const c = (this.circuit = o.circuit ?? new Circuit(sim, this.name));
    const s = (this.supplies = o.supplies ?? tubeSupplies(c, { name: this.name }));
    this.times = { flipTime: o.flipTime ?? FLIP_FLOP_TIMES.flipTime, resolvingTime: o.resolvingTime ?? FLIP_FLOP_TIMES.resolvingTime, pulseWidth: o.pulseWidth ?? FLIP_FLOP_TIMES.pulseWidth };
    const K = FLIP_FLOP_CIRCUIT;
    const one = (o.initial ?? 0) === 1;
    const pa = c.node(`${this.name} plate A`);
    const pb = c.node(`${this.name} plate B`);
    const ga = c.node(`${this.name} grid A`);
    const gb = c.node(`${this.name} grid B`);
    this.plates = [pa, pb];
    this.grids = [ga, gb];
    c.resistor(`${this.name} plate load A`, s.plus, pa, K.plateLoad);
    c.resistor(`${this.name} plate load B`, s.plus, pb, K.plateLoad);
    // each plate holds the other tube's grid, through a divider down to the bias
    c.resistor(`${this.name} A's plate to B's grid`, pa, gb, K.divTop);
    c.resistor(`${this.name} B's grid to bias`, gb, s.bias, K.divBottom);
    c.resistor(`${this.name} B's plate to A's grid`, pb, ga, K.divTop);
    c.resistor(`${this.name} A's grid to bias`, ga, s.bias, K.divBottom);
    const spec = o.tube ?? TUBE_6SN7;
    const tube = (side: 0 | 1) =>
      createTriode(sim, c, {
        name: `${this.name} tube ${side ? 'B' : 'A'}`,
        spec,
        plate: side ? pb : pa,
        grid: side ? gb : ga,
        cathode: c.gnd,
        conducting: side === 1 ? one : !one,
      });
    // The circuit solves as each part goes in, so the tube that should conduct goes in first: put in
    // second, it would find the other already conducting and holding its grid down (initial 1 came up 0).
    const first = tube(one ? 1 : 0);
    const second = tube(one ? 0 : 1);
    this.tubes = one ? [second, first] : [first, second];
    // the pulse inputs: a switch from each grid toward the bias supply
    const pulse = c.node(`${this.name} pulse`);
    c.resistor(`${this.name} pulse resistor`, pulse, s.bias, K.pulseOhms);
    this.pulses = [c.switch(`${this.name} pulse on A's grid`, ga, pulse, false), c.switch(`${this.name} pulse on B's grid`, gb, pulse, false)];
    c.solve();
    this.q = boolSignal(sim, `${this.name} Q`, this.tubes[1].conducting);
  }

  /** The stored bit now (0 or 1). */
  get value(): 0 | 1 {
    return this.q.value ? 1 : 0;
  }
  /** Which tube conducts, as solved now: 0 for A, 1 for B. */
  get conductingSide(): 0 | 1 {
    return this.tubes[1].plateCurrent > this.tubes[0].plateCurrent ? 1 : 0;
  }
  /** The circuit agrees with both tubes' law. */
  get settled(): boolean {
    return this.tubes.every((t) => t.settled);
  }
  plateVolts(side: 0 | 1): number {
    return this.circuit.voltage(this.plates[side]);
  }
  gridVolts(side: 0 | 1): number {
    return this.circuit.voltage(this.grids[side]);
  }
  /** The neon lamp across that tube's plate resistor: lit while the tube conducts (the resistor then drops more than its striking voltage). */
  neon(side: 0 | 1): boolean {
    return this.supplies.volts.plus - this.plateVolts(side) > FLIP_FLOP_CIRCUIT.neonStrikes;
  }
  /** Heater watts for the pair, always. */
  get heaterWatts(): number {
    return this.tubes[0].heaterWatts + this.tubes[1].heaterWatts;
  }

  /** A pulse into A's grid: stores 1. */
  set(): void {
    this.apply('set', 0);
  }
  /** A pulse into B's grid: stores 0. */
  reset(): void {
    this.apply('reset', 1);
  }
  /** A pulse steered to the conducting tube: the bit changes. Lost if it comes within the resolving time of the last change. */
  trigger(): boolean {
    const now = this.sim.now;
    if (this.lastChange !== null && now - this.lastChange < this.times.resolvingTime) {
      this.lost++;
      this.pulsed.emit({ input: 'trigger', t: now, lost: true });
      return false;
    }
    this.apply('trigger', this.conductingSide);
    return true;
  }

  private apply(input: FlipFlopInput, side: 0 | 1): void {
    const now = this.sim.now;
    const before = this.conductingSide;
    this.pulsed.emit({ input, t: now, lost: false });
    const sw = this.pulses[side];
    sw.set(true);
    const after = this.conductingSide;
    this.later(this.times.pulseWidth, () => sw.set(false), `${this.name}: the ${input} pulse ends`);
    if (after === before) return; // the pulse found that tube already cut off
    this.lastChange = now;
    this.later(this.times.flipTime, () => {
      const q = this.conductingSide === 1;
      if (q === this.q.value) return;
      this.flips++;
      this.q.set(q);
      this.changed.emit({ q, t: this.sim.now, by: input });
      if (!q) this.fell.emit(this.sim.now);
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
    return {
      holds: `${this.value}: tube ${side === 1 ? 'B' : 'A'} conducts and holds tube ${side === 1 ? 'A' : 'B'} cut off`,
      'plate A': `${fmtVolts(this.plateVolts(0))} (${(this.tubes[0].plateCurrent * 1000).toFixed(1)} mA)`,
      'plate B': `${fmtVolts(this.plateVolts(1))} (${(this.tubes[1].plateCurrent * 1000).toFixed(1)} mA)`,
      'grid A': fmtVolts(this.gridVolts(0)),
      'grid B': fmtVolts(this.gridVolts(1)),
      'changes over in': `about ${this.times.flipTime} µs`,
      'resolving time': `${this.times.resolvingTime} µs: a trigger sooner after a change is lost`,
      changes: this.flips,
      'triggers lost': this.lost,
      heaters: `${this.heaterWatts.toFixed(1)} W, all the time`,
    };
  }

  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers.clear();
    for (const t of this.tubes) t.dispose();
    this.changed.clear();
    this.fell.clear();
    this.pulsed.clear();
  }
}

/** The flip-flop worked by its rule (no circuit to build in): `createFlipFlop(sim, { solve: false })`. */
export interface RuleFlipFlopOptions extends Omit<FlipFlopOptions, 'circuit' | 'supplies'> {
  solve: false;
  face?: 'tube';
}

/** The same pair made of two transistors (the transistor part's flip-flop, born at E3), with its own options. */
export interface TransistorFaceOptions extends TransistorFlipFlopOptions {
  face: 'transistor';
}

/**
 * Make a flip-flop. Two triodes solved on the circuit (the default); the same
 * pair worked by its rule (`solve: false`: same interface and timings, no
 * circuit, for machines that change millions of times or hold hundreds of
 * bits); or the pair made of transistors (`face: 'transistor'`: the transistor
 * part's flip-flop, src/parts/transistor/flip-flop.ts).
 */
export function createFlipFlop(sim: Sim, o: TransistorFaceOptions): TransistorFlipFlop;
export function createFlipFlop(sim: Sim, o: RuleFlipFlopOptions): RuleFlipFlop;
export function createFlipFlop(sim: Sim, o?: FlipFlopOptions & { solve?: true; face?: 'tube' }): FlipFlop;
export function createFlipFlop(sim: Sim, o: FlipFlopOptions & { solve?: boolean; face?: 'tube' }): FlipFlop | RuleFlipFlop;
export function createFlipFlop(sim: Sim, o: (FlipFlopOptions & { solve?: boolean; face?: 'tube' }) | TransistorFaceOptions = {}): FlipFlop | RuleFlipFlop | TransistorFlipFlop {
  if (o.face === 'transistor') {
    const { face: _face, ...rest } = o as TransistorFaceOptions;
    return createTransistorFlipFlop(sim, rest);
  }
  const t = o as FlipFlopOptions & { solve?: boolean };
  return t.solve === false ? new RuleFlipFlop(sim, t) : new FlipFlop(sim, t);
}

// --- the flip-flop by its rule -----------------------------------------------------------------------------

/**
 * The same flip-flop worked by its rule, with no circuit to solve: for machines
 * that change millions of times (D6's Colossus) or hold hundreds of bits (D7's
 * ENIAC), where a solve at every change and a circuit for every pair cost too
 * much. The same interface and the same timings, event for event, as the
 * circuit's (a parity test drives both with the same pulses):
 *  - a pulse on a grid cuts that tube off at once and the other conducts; the
 *    bit (`q`) follows a change-over time later;
 *  - a trigger within the resolving time of the last change is lost;
 *  - while pulses are on both grids at once (a set and a reset less than a
 *    pulse apart) both tubes are cut off, and the circuit's comparison then
 *    reads tube A, as it does here.
 * What it has no circuit for: the tubes, the plate and grid voltages (the
 * flip-flop's views of its tubes need the circuit flip-flop).
 */
export class RuleFlipFlop implements FlipFlopBit {
  readonly name: string;
  /** The triodes it stands for (for the heaters and the Inside card). */
  readonly tube: TriodeSpec;
  /** 1 while tube B conducts (once the pair has changed over). */
  readonly q: Signal<boolean>;
  readonly changed = new Emitter<FlipFlopChange>();
  /** Fires when it goes from 1 to 0 (the carry into the next stage of a counter). */
  readonly fell = new Emitter<Time>();
  /** Fires when a pulse arrives (before the pair changes over). */
  readonly pulsed = new Emitter<{ input: FlipFlopInput; t: Time; lost: boolean }>();
  flips = 0;
  lost = 0;
  lastChange: Time | null = null;
  readonly times: { flipTime: Time; resolvingTime: Time; pulseWidth: Time };
  /** The tube that conducts while no pulse is on: the state the pair holds. */
  private held: 0 | 1;
  /** A pulse is on A's grid, on B's grid (each grid's pulse switch). */
  private readonly pulseOn: [boolean, boolean] = [false, false];
  private readonly timers = new Set<EventHandle>();

  constructor(
    readonly sim: Sim,
    o: Omit<FlipFlopOptions, 'circuit' | 'supplies'> = {},
  ) {
    this.name = o.name ?? 'flip-flop';
    this.tube = o.tube ?? TUBE_6SN7;
    this.times = { flipTime: o.flipTime ?? FLIP_FLOP_TIMES.flipTime, resolvingTime: o.resolvingTime ?? FLIP_FLOP_TIMES.resolvingTime, pulseWidth: o.pulseWidth ?? FLIP_FLOP_TIMES.pulseWidth };
    this.held = (o.initial ?? 0) === 1 ? 1 : 0;
    this.q = boolSignal(sim, `${this.name} Q`, this.held === 1);
  }

  /** The stored bit now (0 or 1). */
  get value(): 0 | 1 {
    return this.q.value ? 1 : 0;
  }
  /** Which tube conducts now, as the circuit would solve it: 0 for A, 1 for B (and 0 while pulses on both grids cut both off). */
  get conductingSide(): 0 | 1 {
    const [a, b] = this.pulseOn;
    if (a && b) return 0;
    if (a) return 1;
    if (b) return 0;
    return this.held;
  }
  /** The neon lamp across that tube's plate resistor: lit while the tube conducts. */
  neon(side: 0 | 1): boolean {
    return !(this.pulseOn[0] && this.pulseOn[1]) && this.conductingSide === side;
  }
  /** Heater watts for the pair, always. */
  get heaterWatts(): number {
    return 2 * this.tube.heaterVolts * this.tube.heaterAmps;
  }

  /** A pulse into A's grid: stores 1. */
  set(): void {
    this.apply('set', 0);
  }
  /** A pulse into B's grid: stores 0. */
  reset(): void {
    this.apply('reset', 1);
  }
  /** A pulse steered to the conducting tube: the bit changes. Lost if it comes within the resolving time of the last change. */
  trigger(): boolean {
    const now = this.sim.now;
    if (this.lastChange !== null && now - this.lastChange < this.times.resolvingTime) {
      this.lost++;
      this.pulsed.emit({ input: 'trigger', t: now, lost: true });
      return false;
    }
    this.apply('trigger', this.conductingSide);
    return true;
  }

  private apply(input: FlipFlopInput, side: 0 | 1): void {
    const now = this.sim.now;
    const before = this.conductingSide;
    this.pulsed.emit({ input, t: now, lost: false });
    this.pulse(side, true);
    const after = this.conductingSide;
    this.later(this.times.pulseWidth, () => this.pulse(side, false), `${this.name}: the ${input} pulse ends`);
    if (after === before) return; // the pulse found that tube already cut off
    this.lastChange = now;
    this.later(this.times.flipTime, () => {
      const q = this.conductingSide === 1;
      if (q === this.q.value) return;
      this.flips++;
      this.q.set(q);
      this.changed.emit({ q, t: this.sim.now, by: input });
      if (!q) this.fell.emit(this.sim.now);
    }, `${this.name}: the pair changes over`);
  }

  /** A grid's pulse switch closes or opens. With one grid pulsed, the other tube conducts, and goes on holding when the pulse ends. */
  private pulse(side: 0 | 1, on: boolean): void {
    this.pulseOn[side] = on;
    const [a, b] = this.pulseOn;
    if (a !== b) this.held = a ? 1 : 0;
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
    const both = this.pulseOn[0] && this.pulseOn[1];
    return {
      holds: both ? `${this.value}: pulses on both grids hold both tubes cut off` : `${this.value}: tube ${side === 1 ? 'B' : 'A'} conducts and holds tube ${side === 1 ? 'A' : 'B'} cut off`,
      'worked by': 'its rule, with the circuit’s timings (no circuit solved)',
      'changes over in': `about ${this.times.flipTime} µs`,
      'resolving time': `${this.times.resolvingTime} µs: a trigger sooner after a change is lost`,
      changes: this.flips,
      'triggers lost': this.lost,
      heaters: `${this.heaterWatts.toFixed(1)} W, all the time`,
    };
  }

  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers.clear();
    this.changed.clear();
    this.fell.clear();
    this.pulsed.clear();
  }
}

// --- a binary counter of flip-flops (the scale-of-two chain) -----------------------------------------------

export interface CounterOptions extends Omit<FlipFlopOptions, 'initial' | 'circuit' | 'supplies'> {
  /** Stages: 4 counts 0 … 15. */
  bits: number;
}

export class BinaryCounter {
  readonly name: string;
  /** Least significant first. */
  readonly stages: FlipFlop[];
  /** Fires when a count has rippled through: the value, when the pulse came in, and when the ripple ended. */
  readonly counted = new Emitter<{ value: number; t0: Time; t: Time; wrapped: boolean }>();
  /** Pulses counted, and pulses in at the front. */
  pulses = 0;
  /** From the last pulse in to its ripple ending, µs (null before the first). */
  lastRipple: Time | null = null;
  private t0: Time = 0;
  private readonly offs: (() => void)[] = [];

  constructor(
    readonly sim: Sim,
    o: CounterOptions,
  ) {
    this.name = o.name ?? 'counter';
    this.stages = Array.from({ length: o.bits }, (_, i) => createFlipFlop(sim, { ...o, name: `${this.name} stage ${i + 1} (${1 << i}s)`, initial: 0 }));
    this.stages.forEach((st, i) => {
      // a stage falling from 1 to 0 sends its edge on to the next: the carry
      this.offs.push(
        st.changed.on((ch) => {
          if (!ch.q && i < this.stages.length - 1) {
            this.stages[i + 1].trigger();
            return;
          }
          // the ripple ends here: this stage rose, or the last stage fell (the count wraps round)
          const wrapped = !ch.q && i === this.stages.length - 1;
          this.lastRipple = this.sim.now - this.t0;
          this.counted.emit({ value: this.value, t0: this.t0, t: this.sim.now, wrapped });
        }),
      );
    });
  }

  /** The count the stages hold now. */
  get value(): number {
    return this.stages.reduce((s, st, i) => s + (st.q.value ? 1 << i : 0), 0);
  }
  /** One pulse into the first stage. */
  pulse(): boolean {
    this.pulses++;
    this.t0 = this.sim.now;
    return this.stages[0].trigger();
  }
  /** A reset pulse into every stage: back to 0. */
  clear(): void {
    for (const st of this.stages) st.reset();
  }
  get heaterWatts(): number {
    return this.stages.reduce((s, st) => s + st.heaterWatts, 0);
  }
  get lost(): number {
    return this.stages.reduce((s, st) => s + st.lost, 0);
  }
  state(): Record<string, string | number | boolean> {
    const bits = this.stages.map((s) => s.value).reverse().join('');
    return {
      count: `${this.value} (${bits})`,
      stages: `${this.stages.length} flip-flops, ${this.stages.length * 2} triodes`,
      'pulses in': this.pulses,
      'last ripple': this.lastRipple === null ? '—' : `${this.lastRipple.toFixed(1)} µs`,
      'pulses lost': this.lost,
      heaters: `${this.heaterWatts.toFixed(1)} W`,
    };
  }
  dispose(): void {
    for (const off of this.offs) off();
    for (const s of this.stages) s.dispose();
    this.counted.clear();
  }
}

export function createCounter(sim: Sim, o: CounterOptions): BinaryCounter {
  return new BinaryCounter(sim, o);
}
