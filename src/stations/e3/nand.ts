/**
 * One NAND gate, three ways at once (headless): from relays (A2's relay, the
 * logic part's relay recipe: two back contacts in parallel, 24 V, a 3 W lamp on
 * the output), from triodes (the logic part's tube face: four 6SN7 sections,
 * B+ 250 V, bias −150 V) and from transistors (the logic part's transistor
 * face: one SN7400 gate, +5 V), all fed by the same two switches, A and B, and
 * checked against the rule itself (the symbol face). Throw a switch and the
 * three outputs follow, each in its own time: the relays in milliseconds, the
 * tubes in about a microsecond, the transistors in nanoseconds.
 */
import { Circuit, type Lamp, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { boolSignal, type Signal } from '../../core/signal';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import {
  buildRelayGate,
  buildSymbolGate,
  buildTransistorGate,
  buildTubeGate,
  GATES,
  tubeRecipe,
  TTL,
  ttlInput,
  ttlSupply,
  type GateInstance,
  type RelayGate,
  type TransistorGate,
  type TubeGate,
} from '../../parts/logic';
import { TELEPHONE_RELAY } from '../../parts/relay/model';
import { tubeSupplies, type TubeSupplies } from '../../parts/tube/model';

export type Tech = 'relay' | 'tube' | 'transistor';
export const TECHS: Tech[] = ['relay', 'tube', 'transistor'];
export const TECH_NAME: Record<Tech, string> = { relay: 'relays', tube: 'tubes', transistor: 'transistors' };

/** One row of the side-by-side: what it is made of, how big, how much power, how fast. */
export interface FaceRow {
  tech: Tech;
  parts: string;
  size: string;
  /** Watts now, from the solved circuits. */
  wattsNow: number;
  power: string;
  /** How long the output took to follow the last throw, µs (null until it has). */
  followedUs: number | null;
  speed: string;
  source: string;
}

export class NandBench {
  readonly kind = 'NAND' as const;
  /** The two switches. */
  readonly inputs: [Signal<boolean>, Signal<boolean>];
  /** Each face's output (and the rule's). */
  readonly outs: Record<Tech | 'symbol', Signal<boolean>>;
  readonly relay: RelayGate;
  readonly tube: TubeGate;
  readonly transistor: TransistorGate;
  /** The next gate, whose input is the transistor NAND's load. */
  readonly ttlLoad: TransistorGate;
  readonly symbol: GateInstance;
  readonly relayCircuit: Circuit;
  readonly tubeCircuit: Circuit;
  readonly ttlCircuit: Circuit;
  readonly supplies: TubeSupplies;
  readonly relayLamp: Lamp;
  /** When the switches last moved, and how long each face took to follow. */
  lastThrow: Time | null = null;
  followed: Record<Tech | 'symbol', Time | null> = { relay: null, tube: null, transistor: null, symbol: null };
  readonly changed = new Emitter<void>();
  /** A switch is about to be thrown (everything still as it was), and has been thrown: which, to what, when. */
  readonly throwing = new Emitter<void>();
  readonly thrown = new Emitter<{ i: 0 | 1; v: boolean; t: Time }>();
  private readonly relaySwitches: Switch[];
  private readonly tubeSwitches: Switch[];
  private readonly ttlInputs: { set(level: boolean): void }[];
  private readonly offs: (() => void)[] = [];

  constructor(readonly sim: Sim) {
    this.inputs = [boolSignal(sim, 'switch A'), boolSignal(sim, 'switch B')];
    this.outs = {
      relay: boolSignal(sim, 'relays: output'),
      tube: boolSignal(sim, 'tubes: output'),
      transistor: boolSignal(sim, 'transistors: output'),
      symbol: boolSignal(sim, 'the rule: output'),
    };
    // relays on 24 V, a 24 V 3 W lamp on the output
    const rc = (this.relayCircuit = new Circuit(sim, 'the NAND, in relays'));
    const plus = rc.node('+24 V');
    rc.battery('battery', plus, rc.gnd, 24, 0.5);
    const rIns = ['A', 'B'].map((n) => rc.node(`input ${n}`));
    this.relaySwitches = rIns.map((nd, i) => rc.switch(`switch ${'AB'[i]}`, plus, nd, false));
    const rOut = rc.node('output');
    this.relayLamp = rc.lamp('output lamp', rOut, rc.gnd, 192, 3);
    this.relay = buildRelayGate(sim, 'NAND', { circuit: rc, supply: plus, inputs: rIns, output: rOut, preset: TELEPHONE_RELAY, name: 'NAND of relays' });
    // triodes: a switch holds an input at 0 V (1); open, it falls to the bias (0)
    const tc = (this.tubeCircuit = new Circuit(sim, 'the NAND, in tubes'));
    const s = (this.supplies = tubeSupplies(tc));
    const tIns = ['A', 'B'].map((n) => {
      const nd = tc.node(`input ${n}`);
      tc.resistor(`input ${n} pull-down`, nd, s.bias, 470_000);
      return nd;
    });
    this.tubeSwitches = tIns.map((nd, i) => tc.switch(`switch ${'AB'[i]}`, tc.gnd, nd, false));
    this.tube = buildTubeGate(sim, 'NAND', { circuit: tc, supplies: s, inputs: tIns, output: tc.node('output'), name: 'NAND of tubes' });
    // transistors: one SN7400 gate on +5 V; an input is pulled up (1) unless its switch grounds it (0)
    const xc = (this.ttlCircuit = new Circuit(sim, 'the NAND, in transistors'));
    const x = ttlSupply(xc);
    const xIns = ['A', 'B'].map((n) => ttlInput(xc, x.vcc, n, false));
    this.ttlInputs = xIns;
    const xOut = xc.node('output');
    this.transistor = buildTransistorGate(sim, 'NAND', { circuit: xc, supply: x.vcc, inputs: xIns.map((i) => i.node), output: xOut, name: 'NAND of transistors' });
    // its output drives the next gate's input, as a gate's output does (a fan-out of one): the load it was designed for
    this.ttlLoad = buildTransistorGate(sim, 'NOT', { circuit: xc, supply: x.vcc, inputs: [xOut], output: xc.node('the next gate’s output'), name: 'the next gate (its load)' });
    this.symbol = buildSymbolGate(sim, 'NAND', { inputs: this.inputs, name: 'NAND (the rule)' });
    const follow = (face: Tech | 'symbol', g: GateInstance) => {
      this.outs[face].set(g.out.value);
      this.offs.push(
        g.out.on((ch) => {
          this.outs[face].set(ch.value);
          if (this.lastThrow !== null && this.followed[face] === null) this.followed[face] = this.sim.now - this.lastThrow;
          this.changed.emit();
        }),
      );
    };
    follow('relay', this.relay);
    follow('tube', this.tube);
    follow('transistor', this.transistor);
    follow('symbol', this.symbol);
  }

  /** Throw switch i (A = 0, B = 1). */
  setInput(i: 0 | 1, v: boolean): void {
    if (this.inputs[i].value === v) return;
    this.throwing.emit();
    this.lastThrow = this.sim.now;
    this.followed = { relay: null, tube: null, transistor: null, symbol: null };
    this.inputs[i].set(v);
    this.relaySwitches[i].set(v);
    this.tubeSwitches[i].set(v);
    this.ttlInputs[i].set(v);
    this.thrown.emit({ i, v, t: this.sim.now });
    this.changed.emit();
  }

  /** What the rule says the output is now. */
  get expected(): boolean {
    return GATES.NAND.rule(this.inputs.map((s) => s.value));
  }

  /** Watts now: the relays' coils and the lamp; the tubes' heaters and supplies; the transistor gate's supply. */
  watts(): Record<Tech, number> {
    const relayCoils = this.relay.relays.reduce((s, r) => s + r.coils.reduce((q, c) => q + c.current * c.current * c.ohms, 0), 0);
    const lamp = this.relayLamp.current * this.relayLamp.current * this.relayLamp.ohms;
    const tp = this.tube.power();
    return { relay: relayCoils + lamp, tube: tp.heaters + tp.circuit, transistor: this.transistor.power() };
  }

  /** The side-by-side: real parts, sizes, power and speed for the three. */
  compare(): FaceRow[] {
    const w = this.watts();
    const recipe = tubeRecipe('NAND', 2);
    const tubeResistors = recipe.reduce((s, st) => s + st.ins.length + (st.kind === 'inv' ? 3 : 1), 0);
    const tp = this.tube.power();
    return [
      {
        tech: 'relay',
        parts: `${this.relay.relays.length} relays, ${this.relay.network.contacts.length} back contacts in parallel`,
        size: `two telephone relays, each about 11 cm long, on a rack`,
        wattsNow: w.relay,
        power: `${(this.relay.relays.length * TELEPHONE_RELAY_WATTS).toFixed(1)} W in the coils while both inputs are 1; the 3 W lamp while the output is 1`,
        followedUs: this.followed.relay,
        speed: 'about 8 ms to pull in, 10 ms to let go',
        source: 'the telephone relay part: times from Zupa (1938) and Peek (BSTJ, January 1954); 400 Ω, a Bell System value (Wagar, BSTJ 1954), on the bench’s own 24 V',
      },
      {
        tech: 'tube',
        parts: `${this.tube.tubes.length} triodes in ${this.tube.bottles} glass bottles (6SN7), ${tubeResistors} resistors`,
        size: 'two bottles about 3 cm across and 7 cm tall, on octal sockets, with their resistors on a chassis',
        wattsNow: w.tube,
        power: `${tp.heaters.toFixed(1)} W in the heaters all the time, and the supplies’ current`,
        followedUs: this.followed.tube,
        speed: `about ${this.tube.delay.toFixed(1)} µs`,
        source: '6SN7 data (RCA): 6.3 V × 0.3 A heater a section; a stage’s switching time is the tube face’s, typical of the period',
      },
      {
        tech: 'transistor',
        parts: `${this.transistor.transistors.length - 1} transistors (one with two emitters), a diode, 4 resistors: a quarter of a chip`,
        size: `a quarter of an SN7400, whose 14-pin package is ${TTL.package.lengthMm} × ${TTL.package.widthMm} × ${TTL.package.heightMm} mm`,
        wattsNow: w.transistor,
        power: 'about 5 mW with the output 1, 15 mW with it 0',
        followedUs: this.followed.transistor,
        speed: `${(TTL.tPHL * 1000).toFixed(0)} ns falling, ${(TTL.tPLH * 1000).toFixed(0)} ns rising`,
        source: 'Texas Instruments SN7400 data sheet: tPHL 7 ns, tPLH 11 ns typical; ICC 4 and 12 mA for four gates',
      },
    ];
  }

  /** How many times slower than the transistors the relays and tubes followed the last throw (null until all have). */
  ratios(): { relay: number; tube: number } | null {
    const f = this.followed;
    if (f.relay === null || f.tube === null || f.transistor === null || f.transistor <= 0) return null;
    return { relay: f.relay / f.transistor, tube: f.tube / f.transistor };
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.relay.dispose();
    this.tube.dispose();
    this.transistor.dispose();
    this.ttlLoad.dispose();
    this.symbol.dispose();
    this.changed.clear();
    this.throwing.clear();
    this.thrown.clear();
  }
}

/** One telephone relay's coil while it is fed: (24 V)² / 400 Ω, less the battery's own resistance. */
export const TELEPHONE_RELAY_WATTS = (24 / (TELEPHONE_RELAY.ohms + 0.5)) ** 2 * TELEPHONE_RELAY.ohms;

/** A throw takes this long to settle on every face (the relays are the slowest). */
export const SETTLE = ms(40);
