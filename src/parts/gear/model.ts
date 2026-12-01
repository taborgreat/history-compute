/**
 * Digit wheels with a carry: the gear train every mechanical calculator is
 * built on. Born at M8 (Pascal's Pascaline, 1642; Leibniz's stepped reckoner,
 * 1670s–1694); reused by C2 (Babbage's engines). Headless: no three.js.
 *
 *   const w = new DigitWheels(sim, { wheels: 8, carry: 'sautoir' });   // a decimal Pascaline
 *   w.dial(0, 7, ms(900));            // the stylus turns the units wheel on 7 steps
 *   w.afterSettled(() => w.value());  // carries take time: wait for the last sautoir to land
 *
 *   new DigitWheels(sim, { wheels: 8, radix: [12, 20, 10, 10, 10, 10, 10, 10] })   // deniers, sols, livres
 *
 * A wheel has one position per digit (its radix) and only ever turns FORWARD.
 * When it passes from its top digit back to 0 it must turn the next wheel on
 * by one: the carry. How that happens is the mechanism:
 *
 *  'sautoir'  Pascal. Between each pair of wheels a weighted lever (the
 *             sautoir) rides on the higher wheel's axle. Pins on the lower wheel
 *             lift it, in turn, as that wheel moves from 4 to 9; as the wheel
 *             passes from 9 to 0 a pin releases it, it falls of its own weight,
 *             and its pawl kicks the higher wheel on one step. Each sautoir is
 *             lifted by its own wheel, so a carry runs through any number of
 *             wheels, one after another, with no more force at the stylus.
 *  'single'   Leibniz's stepped reckoner. During a turn of the crank the drums'
 *             teeth turn the result wheels; later in the same turn a wheel that
 *             passed 9→0 carries one into the next. But a carry that itself
 *             turns a 9 into 0 goes no further: that place's pentagonal disc
 *             stands up and the operator completes the carry by hand.
 *  'warned'   Babbage's Difference Engine. A wheel passing 9→0 only sets a
 *             warning; the carries are made afterwards in a sweep from the
 *             lowest wheel up, so a run of 9s is carried in the same sweep.
 *  'none'     no carry at all.
 *
 * A Difference Engine column also GIVES its number to the next column: in an
 * adding turn `give` turns each wheel back to zero, its figure going into the
 * receiving column's `add`, and in the next turn `restore` turns the wheels
 * forward to their figures again (Difference Engine No. 2).
 *
 *   const giving = d1.give({ duration: T });  table.add(giving, { duration: T });   // turn 1
 *   d1.restore({ duration: T });  table.sweep();                                   // turn 2
 *
 * Times are simulated: every step, fall and kick is an event on the sim, and
 * every wheel's position is a Motion the view reads, so slow motion shows the
 * carry passing from wheel to wheel.
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';

export type CarryMechanism = 'sautoir' | 'single' | 'warned' | 'none';

export interface WheelTiming {
  /** A carry turning the next wheel on one step (µs). */
  kick: Time;
  /** A released sautoir falling onto the next wheel's pin ('sautoir' only), µs. */
  fall: Time;
  /** One place of a 'warned' carry sweep, µs (at least `kick`). */
  sweep: Time;
}

/**
 * Pascal's carry, timed. No measured figure exists for the Pascaline: these are
 * worked out from its size. A sautoir drops a few millimetres (about 5 mm in
 * free fall takes 32 ms) and its pawl then turns the next wheel a tenth of a
 * turn. ASSUMED: about 75 ms a place, so a carry through eight wheels takes
 * about 0.6 s, which slow motion makes easy to watch.
 */
export const PASCAL_TIMING: WheelTiming = { kick: ms(40), fall: ms(35), sweep: ms(60) };

export interface DigitWheelsOptions {
  name?: string;
  /** Number of wheels. */
  wheels: number;
  /** Radix of each wheel, lowest place first (deniers 12, sols 20, livres 10 …), or one radix for all. Default 10. */
  radix?: number | number[];
  carry?: CarryMechanism;
  timing?: Partial<WheelTiming>;
  /** Names of the places, lowest first ('units', 'tens' …; 'deniers', 'sols', 'livres' …). */
  labels?: string[];
}

/** Why a wheel moved: 'give' and 'restore' are a giving column's wheels turning back to zero and forward again (see `give`). */
export type StepCause = 'input' | 'tooth' | 'carry' | 'hand' | 'set' | 'give' | 'restore';

export interface CarryEvent {
  /** The wheel the carry comes from (it passed from its top digit to 0). */
  from: number;
  /** The wheel it went into (from + 1), or -1 when it fell off the top (overflow, lost). */
  to: number;
  /** When it began (released, warned or made by hand) and when the next wheel had moved. */
  t0: Time;
  t1: Time;
  how: 'sautoir' | 'lever' | 'hand' | 'sweep';
}

export interface Wheel {
  readonly index: number;
  readonly radix: number;
  readonly label: string;
  /** The digit showing now. It changes at the instant a step completes. */
  digit: number;
  /** Continuous position in steps, never decreasing while turning: the view shows `pos.at() mod radix`. */
  readonly pos: Motion;
}

/** What sits between wheel `index` and wheel `index + 1`. */
export interface Carrier {
  readonly index: number;
  /** 'sautoir': when it was last released to fall (null if never). */
  releasedAt: Time | null;
  /** 'single': a carry the machine did not complete (the pentagon stands up). 'warned': a warning set. */
  pending: boolean;
  /** How many carries are owed here (a second can come before the hand has made the first). */
  owed: number;
  /** When `pending` was last set (for the view). */
  pendingSince: Time | null;
}

export interface WheelStep {
  wheel: number;
  digit: number;
  t: Time;
  cause: StepCause;
  /** True when this step passed from the top digit to 0. */
  wrapped: boolean;
  /** −1 for a step backward (a giving wheel turning back to zero); otherwise absent (forward). */
  dir?: -1;
}

const DEFAULT_LABELS = ['units', 'tens', 'hundreds', 'thousands', 'ten thousands', 'hundred thousands', 'millions', 'ten millions'];

export function placeLabel(i: number): string {
  return DEFAULT_LABELS[i] ?? `10^${i}`;
}

/** The digit at which a sautoir starts to be lifted: 4 on a decimal wheel ("as the wheel moves from 4 to 9"), the same share of the turn on others. */
export function liftStart(radix: number): number {
  return Math.floor(((radix - 1) * 4) / 9);
}

export class DigitWheels {
  readonly name: string;
  readonly wheels: Wheel[];
  readonly carriers: Carrier[];
  readonly mechanism: CarryMechanism;
  readonly timing: WheelTiming;
  /** Every step any wheel takes. */
  readonly stepped = new Emitter<WheelStep>();
  /** Every carry made (or lost off the top). */
  readonly carried = new Emitter<CarryEvent>();
  /** Anything changed (a digit, a pending carry). */
  readonly changed = new Emitter<void>();

  /** Counts, for the Inside card, the Paper lens and missions. */
  carries = 0;
  handCarries = 0;
  overflows = 0;
  /** The longest run of carries one after another from a single cause (a ripple). */
  longestRipple = 0;

  private busyUntil: Time;
  /** What each wheel gave in the last `give`, still to be restored (null: nothing given). */
  private held: { teeth: number[]; duration: Time } | null = null;
  /** Wheels that wrapped during the tooth phase of the current add(), for its carry phase. */
  private wrappedInTeeth = new Set<number>();
  /** Carry chain length so far, per wheel, for `longestRipple`. */
  private chain = new Map<number, number>();

  constructor(
    readonly sim: Sim,
    opts: DigitWheelsOptions,
  ) {
    this.name = opts.name ?? 'digit wheels';
    const n = Math.max(1, Math.round(opts.wheels));
    const one = typeof opts.radix === 'number' ? opts.radix : 10;
    const radix = Array.isArray(opts.radix) ? opts.radix : Array.from({ length: n }, () => one);
    this.mechanism = opts.carry ?? 'sautoir';
    this.timing = { ...PASCAL_TIMING, ...opts.timing };
    // A sweep checks each place in turn; a carry kicked into the next place must
    // LAND before that place is checked, or a 9 turned to 0 mid-run is missed
    // (with sweep === kick, 9999 + 1 gave 9900). So a place takes longer than a kick.
    if (this.timing.sweep <= this.timing.kick) this.timing.sweep = this.timing.kick + 1;
    this.wheels = Array.from({ length: n }, (_, i) => ({
      index: i,
      radix: Math.max(2, Math.round(radix[i] ?? 10)),
      label: opts.labels?.[i] ?? placeLabel(i),
      digit: 0,
      pos: new Motion(sim, 0),
    }));
    this.carriers = Array.from({ length: Math.max(0, n - 1) }, (_, i) => ({ index: i, releasedAt: null, pending: false, owed: 0, pendingSince: null }));
    this.busyUntil = sim.now;
  }

  get count(): number {
    return this.wheels.length;
  }

  // --- reading -------------------------------------------------------------------

  digits(): number[] {
    return this.wheels.map((w) => w.digit);
  }

  /** The value on the wheels in the lowest unit (deniers, lignes, units), as a BigInt (16 places exceed 2^53). */
  valueBig(): bigint {
    let v = 0n;
    for (let i = this.wheels.length - 1; i >= 0; i--) v = v * BigInt(this.wheels[i].radix) + BigInt(this.wheels[i].digit);
    return v;
  }

  value(): number {
    return Number(this.valueBig());
  }

  /** The complement row: each wheel's digit taken from its top digit (9 − d on a decimal wheel). */
  complement(): number[] {
    return this.wheels.map((w) => w.radix - 1 - w.digit);
  }

  complementBig(): bigint {
    let v = 0n;
    for (let i = this.wheels.length - 1; i >= 0; i--) v = v * BigInt(this.wheels[i].radix) + BigInt(this.wheels[i].radix - 1 - this.wheels[i].digit);
    return v;
  }

  /** The largest value the wheels can show (all at their top digit). */
  maxBig(): bigint {
    let v = 1n;
    for (const w of this.wheels) v *= BigInt(w.radix);
    return v - 1n;
  }

  /** Split a value (lowest unit) into wheel digits, lowest first. */
  toDigits(value: bigint | number): number[] {
    let v = BigInt(value);
    return this.wheels.map((w) => {
      const r = BigInt(w.radix);
      const d = Number(((v % r) + r) % r);
      v = v / r;
      return d;
    });
  }

  /** Wheels whose carry the machine did not finish ('single'), or whose warning is set ('warned'). */
  pending(): number[] {
    return this.carriers.filter((c) => c.pending).map((c) => c.index);
  }

  /** True while any wheel is turning or a carry is on its way. */
  get busy(): boolean {
    return this.sim.now < this.busyUntil;
  }

  /** When the last motion now planned ends. */
  get settledAt(): Time {
    return this.busyUntil;
  }

  /** Run `fn` once nothing is moving (carries can start more carries, so it checks again). */
  afterSettled(fn: () => void): void {
    const check = () => {
      if (this.sim.now >= this.busyUntil) fn();
      else this.sim.at(this.busyUntil, check, `${this.name}: settled?`);
    };
    this.sim.at(this.busyUntil, check, `${this.name}: settled?`);
  }

  /**
   * How far sautoir `i` (between wheel i and i + 1) is raised at time t, 0 (resting) to 1 (fully
   * raised): it follows wheel i from 4 to 9, then, once released, falls under gravity.
   */
  sautoirLift(i: number, t: Time = this.sim.now): number {
    const c = this.carriers[i];
    const w = this.wheels[i];
    if (!c || !w) return 0;
    const fall = this.timing.fall;
    if (c.releasedAt !== null && t >= c.releasedAt && t < c.releasedAt + fall) {
      const u = (t - c.releasedAt) / fall;
      return 1 - u * u; // free fall: the drop grows with the square of the time
    }
    const p = w.pos.at(t);
    const frac = ((p % w.radix) + w.radix) % w.radix;
    const start = liftStart(w.radix);
    const top = w.radix - 1;
    if (top <= start) return frac >= start ? 1 : 0;
    // just released (the wheel at 0 again) the lever is down
    return Math.max(0, Math.min(1, (frac - start) / (top - start)));
  }

  /** True while sautoir i is falling. */
  sautoirFalling(i: number, t: Time = this.sim.now): boolean {
    const c = this.carriers[i];
    return !!c && c.releasedAt !== null && t >= c.releasedAt && t < c.releasedAt + this.timing.fall + this.timing.kick;
  }

  // --- turning ------------------------------------------------------------------

  /**
   * The input turns wheel i forward `steps` steps at an even pace over `duration`
   * (a stylus in a Pascaline's dial, a hand on a Difference Engine's crank).
   * Carries follow by the mechanism. Returns when this wheel stops turning.
   */
  dial(i: number, steps: number, duration: Time): Time {
    const w = this.wheels[i];
    const k = Math.max(0, Math.round(steps));
    if (!w || k === 0) return this.sim.now;
    const t0 = this.sim.now;
    const dur = Math.max(1, duration);
    w.pos.go(w.pos.target + k, dur, 'linear');
    for (let j = 1; j <= k; j++) this.sim.at(t0 + (j * dur) / k, () => this.step(i, 'input'), `${this.name}: ${w.label} steps`);
    this.extend(t0 + dur);
    return t0 + dur;
  }

  /**
   * Add a row of digits into the wheels in one turn (a stepped-drum turn, a
   * Difference Engine column added into the next). `digits[j]` goes into wheel
   * `offset + j`. The teeth act in the first half of the turn, one tooth after
   * another; the carries ('single') act later in the same turn. Returns when the
   * turn ends.
   */
  add(digits: number[], opts: { offset?: number; duration: Time }): Time {
    const t0 = this.sim.now;
    const dur = Math.max(10, opts.duration);
    const off = opts.offset ?? 0;
    const tooth = dur / 2 / 10; // nine tooth places in the first half of the turn
    this.wrappedInTeeth.clear();
    digits.forEach((d, j) => {
      const i = off + j;
      const w = this.wheels[i];
      if (!w) return;
      const k = Math.max(0, Math.min(w.radix - 1, Math.round(d)));
      for (let s = 1; s <= k; s++) {
        const at = t0 + s * tooth;
        this.sim.at(at - tooth * 0.8, () => w.pos.go(w.pos.target + 1, tooth * 0.8, 'inOut'), `${this.name}: tooth ${s} meets ${w.label}`);
        this.sim.at(at, () => this.step(i, 'tooth'), `${this.name}: ${w.label} steps`);
      }
    });
    if (this.mechanism === 'single') {
      this.sim.at(
        t0 + dur * 0.7,
        () => {
          const from = [...this.wrappedInTeeth].sort((a, b) => a - b);
          this.wrappedInTeeth.clear();
          for (const i of from) this.kick(i + 1, i, 'lever', this.sim.now);
        },
        `${this.name}: carry levers`,
      );
    }
    this.extend(t0 + dur);
    return t0 + dur;
  }

  /** 'single': the operator turns a standing pentagon by hand, making the carry the machine did not. */
  completeCarry(i: number): Time {
    const c = this.carriers[i];
    if (!c || !c.pending) return this.sim.now;
    this.settle(c);
    this.handCarries++;
    this.changed.emit();
    return this.kick(i + 1, i, 'hand', this.sim.now);
  }

  /** 'warned': make every warned carry, lowest place first; a carry that turns a 9 to 0 is carried in the same sweep. */
  sweep(): Time {
    const t0 = this.sim.now;
    const n = this.wheels.length;
    for (let i = 0; i < n; i++) {
      this.sim.at(
        t0 + i * this.timing.sweep,
        () => {
          const c = this.carriers[i];
          if (i === n - 1) {
            if (this.topWarned) {
              this.topWarned = false;
              this.lose(i, this.sim.now, 'sweep');
            }
            return;
          }
          if (!c?.pending) return;
          this.settle(c);
          this.kick(i + 1, i, 'sweep', this.sim.now);
        },
        `${this.name}: carry sweep at ${this.wheels[i].label}`,
      );
    }
    const end = t0 + n * this.timing.sweep;
    this.extend(end);
    return end;
  }

  /**
   * Babbage's giving column (Difference Engine No. 2): in an adding turn every
   * wheel turns BACK toward zero, one tooth at a time in the first half of the
   * turn, in step with the teeth of the receiving column's `add` (pass it the
   * figures this returns); through a sector each figure turns the receiving
   * wheel on. The sectors keep the figures, and `restore` turns the wheels
   * forward to them again in the next turn. No carries: a giving wheel never
   * passes from its top digit to 0.
   *
   * `digits[i]` is how many teeth wheel i gives (default: its own figure, so
   * it reaches zero; never more than its figure). Returns the figures given,
   * lowest place first.
   */
  give(opts: { duration: Time }): number[];
  give(digits: number[], opts: { duration: Time }): number[];
  give(a: number[] | { duration: Time }, b?: { duration: Time }): number[] {
    const list = Array.isArray(a) ? a : null;
    const duration = (Array.isArray(a) ? b?.duration : a.duration) ?? 0;
    const t0 = this.sim.now;
    const dur = Math.max(10, duration);
    const tooth = dur / 2 / 10; // as add(): the tooth places lie in the first half of the turn
    const teeth = this.wheels.map((w, i) => Math.max(0, Math.min(w.digit, Math.round(list ? (list[i] ?? 0) : w.digit))));
    teeth.forEach((k, i) => {
      if (!k) return;
      const w = this.wheels[i];
      w.pos.go(w.pos.target - k, k * tooth, 'linear');
      for (let s = 1; s <= k; s++) this.sim.at(t0 + s * tooth, () => this.turnBy(i, -1, 'give'), `${this.name}: ${w.label} gives a tooth`);
    });
    // a second give before the restore adds to what the sectors hold
    const before = this.held?.teeth;
    this.held = { teeth: teeth.map((k, i) => k + (before?.[i] ?? 0)), duration: dur };
    this.extend(t0 + dur);
    this.changed.emit();
    return teeth;
  }

  /** The figures given and not yet restored (lowest place first), or null. */
  get given(): number[] | null {
    return this.held ? this.held.teeth.slice() : null;
  }

  /**
   * The turn after `give`: the wheels turn forward evenly over `duration`
   * (default: the giving turn's) to the figures they gave. Returns when they
   * are back.
   */
  restore(opts: { duration?: Time } = {}): Time {
    const held = this.held;
    this.held = null;
    const t0 = this.sim.now;
    if (!held) return t0;
    const dur = Math.max(1, opts.duration ?? held.duration);
    held.teeth.forEach((k, i) => {
      if (!k) return;
      const w = this.wheels[i];
      w.pos.go(w.pos.target + k, dur, 'linear');
      for (let s = 1; s <= k; s++) this.sim.at(t0 + (s * dur) / k, () => this.turnBy(i, 1, 'restore'), `${this.name}: ${w.label} restored a tooth`);
    });
    this.extend(t0 + dur);
    this.changed.emit();
    return t0 + dur;
  }

  /** Set the wheels directly, with no motion and no carries (a reset, or a test). Digits lowest first. */
  setDigits(ds: number[]): void {
    this.held = null;
    this.wheels.forEach((w, i) => {
      const d = (((ds[i] ?? 0) % w.radix) + w.radix) % w.radix;
      w.digit = d;
      w.pos.set(d);
    });
    for (const c of this.carriers) {
      c.pending = false;
      c.owed = 0;
      c.pendingSince = null;
      c.releasedAt = null;
    }
    this.topWarned = false;
    this.chain.clear();
    this.wrappedInTeeth.clear();
    this.changed.emit();
  }

  setValue(v: bigint | number): void {
    this.setDigits(this.toDigits(v));
  }

  /** For the Inside card. */
  state(): Record<string, string | number> {
    const s: Record<string, string | number> = {
      mechanism: MECHANISM_TEXT[this.mechanism],
      wheels: this.wheels
        .slice()
        .reverse()
        .map((w) => (w.radix > 10 ? `(${w.digit})` : String(w.digit)))
        .join(' '),
      'carries made': this.carries,
      'longest ripple': this.longestRipple,
    };
    if (this.mechanism === 'single') s['carries left for the hand'] = this.pending().length;
    if (this.held) s['given, to be restored'] = this.held.teeth.slice().reverse().join(' ');
    if (this.handCarries) s['carries made by hand'] = this.handCarries;
    if (this.overflows) s['carried off the top (lost)'] = this.overflows;
    return s;
  }

  // --- internals ------------------------------------------------------------------

  private topWarned = false;

  private extend(t: Time): void {
    // a microsecond past the last step, so a settle check runs after every event planned for that instant
    if (t + 1 > this.busyUntil) this.busyUntil = t + 1;
  }

  /** A giving wheel completes a step back (−1) or a restoring step forward (+1): no carry is made or warned. */
  private turnBy(i: number, dir: 1 | -1, cause: 'give' | 'restore'): void {
    const w = this.wheels[i];
    const before = w.digit;
    w.digit = (((w.digit + dir) % w.radix) + w.radix) % w.radix;
    this.stepped.emit({ wheel: i, digit: w.digit, t: this.sim.now, cause, wrapped: dir === 1 && before === w.radix - 1, ...(dir === -1 ? { dir: -1 as const } : {}) });
    this.changed.emit();
  }

  /** Wheel i completes one step forward. */
  private step(i: number, cause: StepCause, chainLen = 0): void {
    const w = this.wheels[i];
    const before = w.digit;
    w.digit = (w.digit + 1) % w.radix;
    const wrapped = before === w.radix - 1;
    this.stepped.emit({ wheel: i, digit: w.digit, t: this.sim.now, cause, wrapped });
    if (wrapped) this.onWrap(i, cause, chainLen);
    this.changed.emit();
  }

  private onWrap(i: number, cause: StepCause, chainLen: number): void {
    const top = i === this.wheels.length - 1;
    const now = this.sim.now;
    switch (this.mechanism) {
      case 'sautoir': {
        if (top) {
          this.lose(i, now, 'sautoir');
          return;
        }
        const c = this.carriers[i];
        c.releasedAt = now;
        this.chain.set(i + 1, chainLen + 1);
        this.sim.after(this.timing.fall, () => this.kick(i + 1, i, 'sautoir', now), `${this.name}: sautoir ${i} lands`);
        this.extend(now + this.timing.fall + this.timing.kick);
        return;
      }
      case 'single': {
        if (cause === 'tooth') {
          if (top) this.lose(i, now, 'lever');
          else this.wrappedInTeeth.add(i);
          return;
        }
        if (cause === 'input') {
          // turned by hand from outside a crank turn: its own lever carries at once
          if (top) this.lose(i, now, 'lever');
          else this.kick(i + 1, i, 'lever', now);
          return;
        }
        // a carry (or a hand) turned this 9 into 0: the machine goes no further
        if (top) {
          this.lose(i, now, 'lever');
          return;
        }
        const c = this.carriers[i];
        this.owe(c, now);
        return;
      }
      case 'warned': {
        if (top) {
          this.topWarned = true;
          return;
        }
        const c = this.carriers[i];
        this.owe(c, now);
        this.chain.set(i + 1, chainLen + 1);
        return;
      }
      case 'none':
        return;
    }
  }

  /** A carry is owed at this place (Leibniz's pentagon stands up; Babbage's warning is set). */
  private owe(c: Carrier, t: Time): void {
    c.owed++;
    if (!c.pending) c.pendingSince = t;
    c.pending = true;
  }

  /** One owed carry is being made. */
  private settle(c: Carrier): void {
    c.owed = Math.max(0, c.owed - 1);
    c.pending = c.owed > 0;
    if (!c.pending) c.pendingSince = null;
  }

  private lose(i: number, t: Time, how: CarryEvent['how']): void {
    this.overflows++;
    this.carried.emit({ from: i, to: -1, t0: t, t1: t, how });
  }

  /** A carry from wheel `from` turns wheel i on one step. */
  private kick(i: number, from: number, how: CarryEvent['how'], t0: Time): Time {
    const w = this.wheels[i];
    if (!w) return this.sim.now;
    const now = this.sim.now;
    const dur = this.timing.kick;
    w.pos.go(w.pos.target + 1, dur, 'inOut');
    const len = this.chain.get(i) ?? 1;
    this.sim.at(
      now + dur,
      () => {
        this.carries++;
        if (len > this.longestRipple) this.longestRipple = len;
        this.carried.emit({ from, to: i, t0, t1: this.sim.now, how });
        this.step(i, how === 'hand' ? 'hand' : 'carry', len);
        this.chain.delete(i);
      },
      `${this.name}: carry into ${w.label}`,
    );
    this.extend(now + dur);
    return now + dur;
  }
}

export const MECHANISM_TEXT: Record<CarryMechanism, string> = {
  sautoir: "Pascal's sautoir (a falling weighted lever)",
  single: "Leibniz's carry (one place; the operator finishes the rest)",
  warned: 'warned, then carried in a sweep (Babbage)',
  none: 'no carry',
};

// --- the stepped drum -----------------------------------------------------------------

/**
 * Leibniz's stepped drum (Staffelwalze): a cylinder with nine teeth of graded
 * lengths. A small counting gear slides along beside it on a square shaft;
 * set to d, it is met by the d longest teeth in every turn, so one turn of the
 * drum adds d to the wheel the gear drives. Headless: the setting and the
 * drum's angle (in turns) for the view.
 */
export class SteppedDrum {
  /** 0–9: where the counting gear sits along the drum. */
  setting = 0;
  /** The drum's rotation in turns (never decreasing). */
  readonly angle: Motion;

  constructor(
    readonly sim: Sim,
    readonly index: number,
  ) {
    this.angle = new Motion(sim, 0);
  }

  set(d: number): void {
    this.setting = Math.max(0, Math.min(9, Math.round(d)));
  }

  /** Teeth met in one turn at the current setting. */
  get teethMet(): number {
    return this.setting;
  }

  /** The length of tooth k (1 = longest … 9 = shortest), in ninths of the drum's toothed length. */
  static toothLength(k: number): number {
    return (10 - k) / 9;
  }

  /** Where in the turn tooth k passes the counting gear (fraction of a turn): the teeth lie on the first half. */
  static toothAngle(k: number): number {
    return k / 20;
  }
}
