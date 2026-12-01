/**
 * A register of flip-flops: the carried part (spec 1.3: "E2 registers, every
 * memory after") as a machine's register is built from it, headless. Digit i
 * holds bit i of the word, one flip-flop each, with the lines a machine
 * pulses: a CLEAR line into every digit's 0 input, a SET line into each
 * digit's 1 input, and the word read from the flip-flops' states.
 *
 * So Whirlwind's registers worked: "A 0 is stored by pulsing the 0 input, a 1
 * by pulsing the 1 input of the FF, regardless of the previous contents"; its
 * parity register, the core memory's buffer, "is a 16-digit flip-flop storage
 * register", whose "clear line is pulsed prior to each read-in, in order to
 * clear the register" (Project Whirlwind Report R-221, Whirlwind I Operation
 * Logic, 1954, pp. 1-3, 2-6, and Fig. 57).
 *
 *   const reg = new FlipFlopRegister(sim, { bits: 16, name: 'PAR', times: { flipTime, pulseWidth }, opened: [0] });
 *   reg.clear();              // a pulse on the clear line: every digit to 0 (a change-over later)
 *   reg.setDigits([0, 3]);    // pulses into those digits' 1 inputs
 *   reg.load(9);              // clear, then read the word in a moment later (`readInAfter`)
 *   reg.value                 // the word the digits hold now
 *   reg.circuit(0)            // digit 0 solved as two triodes (for buildFlipFlopView), if `opened`
 *   reg.powerOff(); reg.powerOn();   // tubes out: nothing held; back on, each digit comes up either way
 *
 * Many digits work by the part's rule (`solve: false`: the same timings, event
 * for event, with no circuit); the `opened` ones are solved as circuits, so a
 * view can show their triodes. The look is register-view.ts.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import type { TriodeSpec } from '../tube/model';
import { createFlipFlop, FLIP_FLOP_TIMES, FlipFlop, type RuleFlipFlop } from './model';

export interface FlipFlopRegisterOptions {
  /** Digits in the word: digit i holds bit i. */
  bits: number;
  name?: string;
  /** The flip-flops' timings (default the part's: FLIP_FLOP_TIMES). */
  times?: Partial<typeof FLIP_FLOP_TIMES>;
  /** Digits made as circuit flip-flops (two triodes solved), for a view that opens them; the rest work by their rule. */
  opened?: number[];
  /** The triodes (default the part's 6SN7 sections). */
  tube?: TriodeSpec;
  /** load(): from the clear pulse to the read-in pulses (default: a pulse and a change-over, so the clear is done). */
  readInAfter?: Time;
}

export class FlipFlopRegister {
  readonly name: string;
  readonly bits: number;
  /** Digit i (bit i, worth 2^i). */
  readonly digits: (FlipFlop | RuleFlipFlop)[];
  readonly times: typeof FLIP_FLOP_TIMES;
  readonly readInAfter: Time;
  /** A digit changed (after its change-over). */
  readonly changed = new Emitter<{ digit: number; q: boolean; t: Time }>();
  /** A line was pulsed: the clear line (every digit), or set pulses into these digits. */
  readonly pulsed = new Emitter<{ line: 'clear' | 'set'; digits: number[]; t: Time }>();
  /** When the clear line was last pulsed, and the last set pulses (for a view's Inside). */
  lastClear: Time | null = null;
  lastSet: { t: Time; digits: number[] } | null = null;
  /** The tubes have power. Without it no digit holds anything. */
  powered = true;
  clears = 0;
  loads = 0;
  private readonly pending = new Set<EventHandle>();
  private readonly offs: (() => void)[] = [];

  constructor(
    readonly sim: Sim,
    o: FlipFlopRegisterOptions,
  ) {
    this.name = o.name ?? 'register';
    this.bits = o.bits;
    this.times = { ...FLIP_FLOP_TIMES, ...o.times };
    this.readInAfter = o.readInAfter ?? this.times.pulseWidth + this.times.flipTime;
    const opened = new Set(o.opened ?? []);
    this.digits = Array.from({ length: o.bits }, (_, i) =>
      createFlipFlop(sim, { solve: opened.has(i), name: `${this.name} digit ${i}`, initial: 0, tube: o.tube, ...this.times }),
    );
    this.digits.forEach((ff, i) => this.offs.push(ff.changed.on((c) => this.changed.emit({ digit: i, q: c.q, t: c.t }))));
  }

  /** The word the digits hold now (0 with the power off: no digit holds anything). */
  get value(): number {
    if (!this.powered) return 0;
    let v = 0;
    for (let i = 0; i < this.bits; i++) if (this.digits[i].q.value) v += 2 ** i;
    return v;
  }

  /** Digit i's flip-flop when it is solved as a circuit (for buildFlipFlopView), else null. */
  circuit(i: number): FlipFlop | null {
    const ff = this.digits[i];
    return ff instanceof FlipFlop ? ff : null;
  }

  /** A pulse on the clear line: into every digit's 0 input. */
  clear(): void {
    if (!this.powered) return;
    this.clears++;
    this.lastClear = this.sim.now;
    for (const ff of this.digits) ff.reset();
    this.pulsed.emit({ line: 'clear', digits: this.digits.map((_, i) => i), t: this.sim.now });
  }

  /** Pulses into these digits' 1 inputs (the others are left as they are). */
  setDigits(digits: readonly number[]): void {
    if (!this.powered || !digits.length) return;
    const ds = digits.filter((d) => d >= 0 && d < this.bits);
    for (const d of ds) this.digits[d].set();
    this.lastSet = { t: this.sim.now, digits: ds };
    this.pulsed.emit({ line: 'set', digits: ds, t: this.sim.now });
  }

  /** Clear, then read a word in: set pulses into its 1 digits `readInAfter` later. */
  load(word: number): void {
    if (!this.powered) return;
    this.loads++;
    this.clear();
    const ones = this.onesOf(word);
    this.later(this.readInAfter, () => this.setDigits(ones), `${this.name}: the word is read in`);
  }

  /** The digits that are 1 in a word. */
  onesOf(word: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.bits; i++) if (Math.floor(word / 2 ** i) % 2 === 1) out.push(i);
    return out;
  }

  /** The power goes: the tubes go out and nothing is held (a read-in still to come is lost). */
  powerOff(): void {
    if (!this.powered) return;
    this.powered = false;
    for (const h of this.pending) this.sim.cancel(h);
    this.pending.clear();
  }

  /**
   * The power comes back: as the tubes warm, each pair settles one way or the
   * other, nobody says which (`comesUp(digit)`, default by sim.rng). A machine
   * clears the register before it uses it.
   */
  powerOn(comesUp: (digit: number) => 0 | 1 = () => (this.sim.rng.chance(0.5) ? 1 : 0)): void {
    if (this.powered) return;
    this.powered = true;
    this.digits.forEach((ff, i) => (comesUp(i) ? ff.set() : ff.reset()));
  }

  private later(dt: Time, fn: () => void, label: string): void {
    const h = this.sim.after(
      dt,
      () => {
        this.pending.delete(h);
        fn();
      },
      label,
    );
    this.pending.add(h);
  }

  /** The digits as written, most significant first. */
  binary(): string {
    return this.digits
      .map((ff) => (this.powered ? String(ff.value) : '·'))
      .reverse()
      .join('');
  }

  /** For the Inside card. */
  state(): Record<string, string | number | boolean> {
    const solved = this.digits.map((ff, i) => (ff instanceof FlipFlop ? i : -1)).filter((i) => i >= 0);
    return {
      holds: this.powered ? `${this.binary()} (${this.value})` : 'nothing: the power is off',
      digits: `${this.bits} flip-flops, ${2 * this.bits} triodes`,
      'worked by': solved.length
        ? `digit${solved.length > 1 ? 's' : ''} ${solved.join(', ')} solved as circuits, the rest by their rule (the same timings)`
        : 'their rule (the circuit’s timings, no circuit solved)',
      'changes over in': `${this.times.flipTime} µs`,
      pulses: `${this.times.pulseWidth} µs`,
      'clear pulses': this.clears,
      'last set': this.lastSet ? `digits ${this.lastSet.digits.join(' ') || 'none'}` : '—',
      heaters: `${this.digits.reduce((s, ff) => s + ff.heaterWatts, 0).toFixed(0)} W, all the time`,
    };
  }

  dispose(): void {
    for (const h of this.pending) this.sim.cancel(h);
    this.pending.clear();
    for (const off of this.offs) off();
    for (const ff of this.digits) ff.dispose();
    this.changed.clear();
    this.pulsed.clear();
  }
}
