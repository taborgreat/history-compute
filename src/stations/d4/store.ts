/**
 * Where a Zuse machine keeps a word (headless): a row of relays (the Z3) or a
 * row of mechanical pins (the Z1).
 *
 * RELAYS (A2's relay, the carried part, with the 1930s telephone relay's
 * timing): each bit is a relay that holds itself in: once pulled in, its own
 * front contact feeds its coil through the register's CLEAR contact. Writing
 * a word takes one stage of a cycle: CLEAR opens and every relay that was in
 * falls out; then each bit that must be 1 is fed through its WRITE contact and
 * pulls in, and holds; then the feeds open. You see the number arrive.
 *
 *   battery + ─┬─ WRITE (bit i) ──────────────────────────┬─ coil ─ −
 *              └─ the relay's own front contact ─ CLEAR ──┘
 *
 * PINS (the Z1): each bit is a steel pin standing in one of two positions in a
 * plate; a control plate pushes it across, taking one engagement (a quarter
 * of the machine's cycle).
 */
import { Circuit, type Switch } from '../../core/circuit';
import { Motion } from '../../core/motion';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { createRelay, TELEPHONE_RELAY, type Relay, type RelayPreset } from '../../parts/relay/model';

/** A word store the machine and the view share. */
export interface WordStore {
  readonly name: string;
  readonly width: number;
  /** The bits as held now. */
  bits(): boolean[];
  /** 0 … 1: where each bit's moving part stands (a relay's armature, a pin), for the view. */
  motion(i: number): number;
  /** Move a new word in, starting now and taking `time`; `done` when it is held. */
  write(bits: readonly boolean[], time: Time, done?: () => void): void;
  readonly busy: boolean;
  dispose(): void;
}

export class RelayRegister implements WordStore {
  readonly relays: Relay[] = [];
  readonly circuits: Circuit[] = [];
  private readonly writeSw: Switch[] = [];
  private readonly clearSw: Switch[] = [];
  private timers: EventHandle[] = [];
  private _busy = false;
  /** Relays this register has pulled in and let go, in all. */
  moves = 0;

  constructor(
    readonly sim: Sim,
    readonly name: string,
    readonly width: number,
    preset: RelayPreset = TELEPHONE_RELAY,
    volts = 24,
  ) {
    for (let i = 0; i < width; i++) {
      const c = new Circuit(sim, `${name} bit ${i}`);
      const plus = c.node('+');
      const hold = c.node('held');
      const coil = c.node('coil');
      c.battery('battery', plus, c.gnd, volts, 0.5);
      const relay = createRelay(sim, { ...preset, name: `${name}, bit ${i}`, windings: [{ circuit: c, a: coil, b: c.gnd }] });
      this.writeSw.push(c.switch('write', plus, coil, false));
      relay.contact(c, plus, hold, 'NO', 'holding contact');
      this.clearSw.push(c.switch('clear', hold, coil, true));
      relay.operated.on(() => this.moves++);
      this.relays.push(relay);
      this.circuits.push(c);
    }
  }

  bits(): boolean[] {
    return this.relays.map((r) => r.operated.value);
  }
  motion(i: number): number {
    return this.relays[i].armature.at();
  }
  get busy(): boolean {
    return this._busy;
  }

  write(bits: readonly boolean[], time: Time, done?: () => void): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers = [];
    this._busy = true;
    const half = time / 2;
    // CLEAR: break every holding path; what was in falls out
    for (const s of this.clearSw) s.set(false);
    for (const s of this.writeSw) s.set(false);
    this.timers.push(
      this.sim.after(half, () => {
        // close CLEAR again, and feed the bits that are 1: they pull in and hold themselves
        for (const s of this.clearSw) s.set(true);
        bits.forEach((b, i) => this.writeSw[i]?.set(b));
      }, `${this.name}: the new word's relays are fed`),
      this.sim.after(time, () => {
        for (const s of this.writeSw) s.set(false);
        this._busy = false;
        this.timers = [];
        done?.();
      }, `${this.name}: the word is held`),
    );
  }

  /** Set the word with no motion (the bench set up as the machine was left). */
  preset(bits: readonly boolean[]): void {
    this.write(bits, 0);
  }

  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
    for (const r of this.relays) r.dispose();
  }
}

export class PinRegister implements WordStore {
  private readonly pins: Motion[] = [];
  private held: boolean[];
  private timers: EventHandle[] = [];
  private _busy = false;
  moves = 0;

  constructor(
    readonly sim: Sim,
    readonly name: string,
    readonly width: number,
  ) {
    this.held = new Array(width).fill(false);
    for (let i = 0; i < width; i++) this.pins.push(new Motion(sim, 0));
  }

  bits(): boolean[] {
    return [...this.held];
  }
  motion(i: number): number {
    return this.pins[i].at();
  }
  get busy(): boolean {
    return this._busy;
  }

  write(bits: readonly boolean[], time: Time, done?: () => void): void {
    for (const h of this.timers) this.sim.cancel(h);
    this._busy = true;
    bits.forEach((b, i) => {
      if (b !== this.held[i]) {
        this.moves++;
        this.pins[i].go(b ? 1 : 0, time, 'inOut');
      }
    });
    this.timers = [
      this.sim.after(time, () => {
        this.held = [...bits];
        this._busy = false;
        done?.();
      }, `${this.name}: the pins are across`),
    ];
  }

  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
  }
}
