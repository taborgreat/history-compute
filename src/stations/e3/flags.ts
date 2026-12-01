/**
 * The "message waiting" flag, three ways (headless), each the way its own
 * technology held a bit:
 *  - relays: one relay that holds itself in. SET feeds its coil for a moment;
 *    its own front contact then feeds the coil from the battery through the
 *    RESET contact (closed at rest), so it stays pulled in after SET lets go;
 *    a second front contact lights the lamp. RESET opens the holding path and
 *    the relay lets go. (A "locking" or "stick" relay, as telephone exchanges
 *    and relay computers held a bit.) The relay part, on 24 V.
 *  - tubes: Eccles and Jordan's pair, the flip-flop part (D5's flag): its
 *    neon across tube B's plate resistor is the lamp.
 *  - transistors: the same pair made of two transistors (the transistor
 *    part's flip-flop), and a third transistor lighting a small lamp.
 * Each flag has its own wiring: what pulses SET, what pulses RESET (the line
 * watcher, READ, or nothing), as a builder wires each one by hand.
 */
import { Circuit, type Lamp, type Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, us, type Time } from '../../core/time';
import { createFlipFlop, type FlipFlop } from '../../parts/flip-flop/model';
import { createRelay, TELEPHONE_RELAY, type Relay } from '../../parts/relay/model';
import type { TransistorFlipFlop } from '../../parts/transistor/flip-flop';
import type { Tech } from './nand';

export type FlagSource = 'none' | 'line' | 'read';
export interface FlagWiring {
  set: FlagSource;
  reset: FlagSource;
}
export const RIGHT_WIRING: FlagWiring = { set: 'line', reset: 'read' };

/** How long each technology's SET or RESET pulse lasts: long enough to work it (a relay needs milliseconds). */
export const PULSE: Record<Tech, Time> = { relay: ms(30), tube: us(1), transistor: us(0.2) };

export interface FlagRecord {
  /** When the lamp last came on and went off (sim µs). */
  lampOnAt: Time | null;
  lampOffAt: Time | null;
  /** From the last SET pulse to the lamp lighting, µs. */
  setTook: Time | null;
  /** From the last RESET pulse to the lamp going out, µs. */
  resetTook: Time | null;
  /** Pulses into its inputs. */
  pulses: number;
}

/** One flag, whatever it is made of. */
export interface Flag {
  readonly tech: Tech;
  /** The bit it holds now (as its own circuit has it). */
  readonly q: Signal<boolean>;
  readonly lampOn: boolean;
  set(): void;
  reset(): void;
  /** Watts now: the flag itself, and its lamp. */
  watts(): { flag: number; lamp: number };
  /** Parts and hand-made joints (each lead soldered or screwed once). */
  parts(): { list: string; joints: number };
  state(): Record<string, string | number | boolean>;
  dispose(): void;
}

/** The relay that holds itself in. */
export class RelayFlag implements Flag {
  readonly tech = 'relay' as const;
  readonly circuit: Circuit;
  readonly relay: Relay;
  readonly lamp: Lamp;
  readonly setSwitch: Switch;
  readonly resetSwitch: Switch;
  readonly q: Signal<boolean>;
  private timers: EventHandle[] = [];

  constructor(readonly sim: Sim) {
    const c = (this.circuit = new Circuit(sim, 'the relay flag'));
    const plus = c.node('+24 V');
    c.battery('battery', plus, c.gnd, 24, 0.5);
    const coil = c.node('coil');
    const hold = c.node('holding path');
    this.relay = createRelay(sim, { ...TELEPHONE_RELAY, name: 'the flag relay', windings: [{ circuit: c, a: coil, b: c.gnd }] });
    // SET: a momentary contact from + straight to the coil
    this.setSwitch = c.switch('SET', plus, coil, false);
    // the holding path: + through RESET (closed at rest) and the relay's own front contact to the coil
    this.resetSwitch = c.switch('RESET (closed at rest)', plus, hold, true);
    this.relay.contact(c, hold, coil, 'NO', 'the flag relay holding contact');
    // a second front contact lights the lamp: a 24 V, 3 W bulb
    const lampTop = c.node('lamp');
    this.relay.contact(c, plus, lampTop, 'NO', 'the flag relay lamp contact');
    this.lamp = c.lamp('the flag lamp', lampTop, c.gnd, 192, 3);
    c.solve();
    this.q = boolSignal(sim, 'the relay flag', false);
    this.relay.operated.on((ch) => this.q.set(ch.value));
  }

  get lampOn(): boolean {
    return this.lamp.brightness > 0.5;
  }
  set(): void {
    this.press(this.setSwitch, true);
  }
  reset(): void {
    this.press(this.resetSwitch, false);
  }
  /** Close (or open) a momentary contact for one relay pulse. */
  private press(sw: Switch, closed: boolean): void {
    sw.set(closed);
    this.timers.push(this.sim.after(PULSE.relay, () => sw.set(!closed), 'the pulse ends'));
  }
  watts(): { flag: number; lamp: number } {
    const coil = this.relay.coils[0];
    return { flag: coil.current * coil.current * coil.ohms, lamp: this.lamp.current * this.lamp.current * this.lamp.ohms };
  }
  parts(): { list: string; joints: number } {
    // the coil's 2 terminals, 2 contacts × 2, the lamp's 2, SET's 2, RESET's 2, the battery's 2
    return { list: '1 relay (2 of its contacts), a lamp, 2 push buttons', joints: 2 + 4 + 2 + 2 + 2 + 2 };
  }
  state(): Record<string, string | number | boolean> {
    const w = this.watts();
    return {
      holds: this.relay.operated.value ? '1: the relay is pulled in and feeds its own coil' : '0: the relay is at rest',
      ...this.relay.state(),
      power: `${w.flag.toFixed(2)} W in the coil, ${w.lamp.toFixed(1)} W in the lamp`,
    };
  }
  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.relay.dispose();
  }
}

/** Eccles and Jordan's pair of triodes: the flip-flop part. */
export class TubeFlag implements Flag {
  readonly tech = 'tube' as const;
  readonly ff: FlipFlop;
  get q(): Signal<boolean> {
    return this.ff.q;
  }
  constructor(readonly sim: Sim) {
    this.ff = createFlipFlop(sim, { name: 'the tube flag' });
  }
  get lampOn(): boolean {
    return this.ff.neon(1);
  }
  set(): void {
    this.ff.set();
  }
  reset(): void {
    this.ff.reset();
  }
  watts(): { flag: number; lamp: number } {
    // the heaters, and what B+ and the bias supply deliver (the bias supply sinks current: both terms are positive)
    const s = this.ff.supplies;
    const supplies = s.plusBattery.emf * s.plusBattery.current + s.biasBattery.emf * s.biasBattery.current;
    return { flag: this.ff.heaterWatts + supplies, lamp: 0 };
  }
  parts(): { list: string; joints: number } {
    // two octal sockets (7 pins wired each: plate, grid, cathode, heater ×2 … ), 6 resistors, the neon
    return { list: '2 triodes (one 6SN7 bottle), 6 resistors, a neon lamp', joints: 2 * 5 + 6 * 2 + 2 };
  }
  state(): Record<string, string | number | boolean> {
    return this.ff.state();
  }
  dispose(): void {
    this.ff.dispose();
  }
}

/** The same pair made of transistors, with a lamp driver: the flip-flop part's transistor face. */
export class TransistorFlag implements Flag {
  readonly tech = 'transistor' as const;
  readonly ff: TransistorFlipFlop;
  get q(): Signal<boolean> {
    return this.ff.q;
  }
  constructor(readonly sim: Sim) {
    this.ff = createFlipFlop(sim, { face: 'transistor', name: 'the transistor flag', lamp: true });
  }
  get lampOn(): boolean {
    return this.ff.lampOn;
  }
  set(): void {
    this.ff.set();
  }
  reset(): void {
    this.ff.reset();
  }
  watts(): { flag: number; lamp: number } {
    return this.ff.power();
  }
  parts(): { list: string; joints: number } {
    const p = this.ff.parts();
    return { list: `${p.transistors} transistors, ${p.resistors} resistors, a lamp`, joints: p.joints };
  }
  state(): Record<string, string | number | boolean> {
    return this.ff.state();
  }
  dispose(): void {
    this.ff.dispose();
  }
}

/** The three flags on one bench, each wired by hand to the line watcher and READ. */
export class FlagBench {
  readonly flags: Record<Tech, Flag>;
  readonly wiring: Record<Tech, FlagWiring>;
  readonly records: Record<Tech, FlagRecord>;
  readonly changed = new Emitter<void>();
  /** A pulse went into a flag: which, which input, from where. */
  readonly pulsed = new Emitter<{ tech: Tech; input: 'set' | 'reset'; from: FlagSource | 'bench'; t: Time }>();
  private lastSet: Record<Tech, Time | null> = { relay: null, tube: null, transistor: null };
  private lastReset: Record<Tech, Time | null> = { relay: null, tube: null, transistor: null };
  private lamp: Record<Tech, boolean>;
  private readonly offs: (() => void)[] = [];

  constructor(
    readonly sim: Sim,
    wiring?: Partial<Record<Tech, FlagWiring>>,
  ) {
    this.flags = { relay: new RelayFlag(sim), tube: new TubeFlag(sim), transistor: new TransistorFlag(sim) };
    this.wiring = {
      relay: { ...RIGHT_WIRING, ...(wiring?.relay ?? {}) },
      tube: { ...RIGHT_WIRING, ...(wiring?.tube ?? {}) },
      transistor: { ...RIGHT_WIRING, ...(wiring?.transistor ?? {}) },
    };
    const rec = (): FlagRecord => ({ lampOnAt: null, lampOffAt: null, setTook: null, resetTook: null, pulses: 0 });
    this.records = { relay: rec(), tube: rec(), transistor: rec() };
    this.lamp = { relay: false, tube: false, transistor: false };
    // each flag's bit changing: the lamp follows (watched on every change and solve)
    for (const t of ['relay', 'tube', 'transistor'] as Tech[]) {
      this.offs.push(this.flags[t].q.on(() => this.watch()));
    }
    this.offs.push((this.flags.relay as RelayFlag).circuit.solved.on(() => this.watch()));
    this.offs.push((this.flags.tube as TubeFlag).ff.circuit.solved.on(() => (this.flags.tube as TubeFlag).ff.settled && this.watch()));
    this.offs.push((this.flags.transistor as TransistorFlag).ff.circuit.solved.on(() => (this.flags.transistor as TransistorFlag).ff.settled && this.watch()));
  }

  /** Is this lamp lit now? */
  lampOn(t: Tech): boolean {
    return this.flags[t].lampOn;
  }

  /** Every lamp's change, timed from the pulse that caused it. */
  private watch(): void {
    let any = false;
    for (const t of ['relay', 'tube', 'transistor'] as Tech[]) {
      const now = this.flags[t].lampOn && this.flags[t].q.value;
      if (now === this.lamp[t]) continue;
      this.lamp[t] = now;
      any = true;
      const r = this.records[t];
      if (now) {
        r.lampOnAt = this.sim.now;
        if (this.lastSet[t] !== null) r.setTook = this.sim.now - this.lastSet[t]!;
      } else {
        r.lampOffAt = this.sim.now;
        if (this.lastReset[t] !== null) r.resetTook = this.sim.now - this.lastReset[t]!;
      }
    }
    if (any) this.changed.emit();
  }

  /** Is the lamp lit, as the bench last saw it (the bit held and the lamp on)? */
  lit(t: Tech): boolean {
    return this.lamp[t];
  }

  setWiring(t: Tech, w: Partial<FlagWiring>): void {
    Object.assign(this.wiring[t], w);
    this.changed.emit();
  }

  /** A pulse from a source (the line watcher, READ): into every flag wired to it. */
  fire(source: Exclude<FlagSource, 'none'>): void {
    for (const t of ['relay', 'tube', 'transistor'] as Tech[]) {
      const w = this.wiring[t];
      if (w.set === source) this.pulse(t, 'set', source);
      if (w.reset === source) this.pulse(t, 'reset', source);
    }
  }

  /** A pulse into one flag's input (from a source, or the bench's own button). */
  pulse(t: Tech, input: 'set' | 'reset', from: FlagSource | 'bench' = 'bench'): void {
    this.records[t].pulses++;
    if (input === 'set') {
      this.lastSet[t] = this.sim.now;
      this.flags[t].set();
    } else {
      this.lastReset[t] = this.sim.now;
      this.flags[t].reset();
    }
    this.pulsed.emit({ tech: t, input, from, t: this.sim.now });
    this.changed.emit();
  }

  dispose(): void {
    for (const off of this.offs) off();
    for (const f of Object.values(this.flags)) f.dispose();
    this.changed.clear();
    this.pulsed.clear();
  }
}
