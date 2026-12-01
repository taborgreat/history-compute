/**
 * The rotary dial (the carried part 'dial-pulses', spec 1.3): born at B3 with
 * the Strowger exchange; A5's Telex dials with it first, H5 dials a modem's
 * call with it. Headless, on the sim clock.
 *
 * How it works (the Inside card):
 *  1. A finger in the digit's hole winds the finger plate round to the finger
 *     stop. That winds a spring; the impulse springs are held shut on the way.
 *  2. Let go, and the spring runs the plate back. A governor holds the speed
 *     steady, so the cam on the shaft opens the impulse springs about ten
 *     times a second: each opening is one BREAK in the line current.
 *  3. One break for 1, two for 2 … ten for 0. Each break lasts a little more
 *     than half of each pulse (the break ratio); then the line is made again.
 *  4. After the last pulse the plate still travels a little way home with the
 *     line made (lost motion), and the caller's hand takes a moment to find the
 *     next hole: that pause is how the exchange knows one digit has ended. A
 *     hurried finger could catch the plate in its lost motion and wind on
 *     (`pull(d, { catchPlate: true })`), cutting the pause short: then the
 *     exchange may count two digits as one.
 *  5. While the plate is off its rest, the off-normal springs short the
 *     telephone's receiver, so the caller doesn't hear the clicks.
 *
 * Figures: 10 pulses a second (Bell System dials were adjusted to 9.5–10.5);
 * the break ratio 60 % break, 40 % make (the common US pulse shape; British
 * dials broke 66⅔ %, allowed 63–72 %); the lost motion of one step, the
 * hand's winding speed and the exchange's 200 ms end-of-digit time are
 * ASSUMED. 0 sends ten pulses (Sweden and New Zealand counted differently).
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';

export interface DialSpec {
  /** Pulses a second while the plate runs back under its governor. */
  pps: number;
  /** Fraction of each pulse period the line is broken. */
  breakRatio: number;
  /** Steps the plate runs after the last pulse with the line made (lost motion). */
  lostSteps: number;
  /** Breaks sent for each digit. */
  pulses(digit: number): number;
  /** A hand winding the plate round to the finger stop, µs per 30° step. */
  windUsPerStep: Time;
  /** The hand's pause at the finger stop before it lets go, µs. */
  releaseUs: Time;
  /** A person's pause between letting one digit run down and starting the next (finding the hole), µs. */
  betweenDigitsUs: Time;
}

/** The ordinary dial: ten pulses a second, 60 % break, ten pulses for 0. */
export const STANDARD_DIAL: DialSpec = {
  pps: 10,
  breakRatio: 0.6,
  lostSteps: 1,
  pulses: (d) => (d === 0 ? 10 : d),
  windUsPerStep: ms(45),
  releaseUs: ms(90),
  betweenDigitsUs: ms(350),
};

/** A British GPO dial: 66⅔ % break. */
export const GPO_DIAL: DialSpec = { ...STANDARD_DIAL, breakRatio: 2 / 3 };

export type DialState = 'rest' | 'winding' | 'held' | 'returning';

export interface DialPulse {
  digit: number;
  /** 1-based number of this break in the digit's train. */
  n: number;
  of: number;
  /** When the line broke and when it was made again. */
  t0: Time;
  t1: Time;
}

/** Degrees the plate turns per step (one hole to the next). */
export const DIAL_STEP_DEG = 30;

export class RotaryDial {
  readonly partId = 'dial-pulses';
  /** The impulse springs: true while they are shut (the line made). */
  readonly contact: Signal<boolean>;
  /** The off-normal springs: true while the plate is away from its rest. */
  readonly offNormal: Signal<boolean>;
  /** How far the plate is wound, in steps of 30° (0 at rest). The view turns the plate by it. */
  readonly plate: Motion;
  readonly pulse = new Emitter<DialPulse>();
  /**
   * A digit is done: all its pulses sent and its plate home again, or (`caught`)
   * stopped by a finger in its lost motion and wound on for the next digit.
   */
  readonly finished = new Emitter<{ digit: number; pulses: number; t: Time; caught?: boolean }>();
  state: DialState = 'rest';
  /** The digit being dialled now, or null. */
  digit: number | null = null;
  /** Breaks sent so far. */
  pulsesSent = 0;
  /** Digits dialled so far (for the Inside card and the Paper lens). */
  readonly history: { digit: number; t: Time }[] = [];

  private readonly queue: number[] = [];
  private readonly handles = new Set<EventHandle>();
  private queuePause: Time;
  /** The returning plate has sent its last break and is running its lost motion home. */
  private lostMotion = false;
  /** The event of the returning plate reaching its rest. */
  private home: EventHandle | null = null;

  constructor(
    private readonly sim: Sim,
    readonly spec: DialSpec = STANDARD_DIAL,
  ) {
    this.contact = boolSignal(sim, 'dial impulse springs', true);
    this.offNormal = boolSignal(sim, 'dial off-normal', false);
    this.plate = new Motion(sim, 0);
    this.queuePause = spec.betweenDigitsUs;
  }

  /** Steps the plate turns for a digit (its pulses and the lost motion): 2 for 1, 11 for 0. */
  stepsFor(digit: number): number {
    return this.spec.pulses(digit) + this.spec.lostSteps;
  }

  /** Where a digit's finger hole sits, degrees counterclockwise from the finger stop (as the caller sees the dial). */
  holeAngle(digit: number): number {
    return this.stepsFor(digit) * DIAL_STEP_DEG;
  }

  get busy(): boolean {
    return this.state !== 'rest' || this.queue.length > 0;
  }

  /** One pulse period, µs. */
  get periodUs(): Time {
    return 1e6 / this.spec.pps;
  }

  /** The returning plate has sent every break of its digit and runs its lost motion home, the line made: a finger can catch it now. */
  get inLostMotion(): boolean {
    return this.state === 'returning' && this.lostMotion;
  }

  /**
   * Wind the plate for `digit` with a finger (taking a person's time), hold it
   * a moment at the finger stop, and let go. Returns false if the plate isn't
   * at rest.
   *
   * `catchPlate`: a hurried finger may also catch the plate in its lost motion
   * (every break of the last digit sent, the plate not yet home) and wind it on
   * from there. The pause between the two trains is then cut short, so an
   * exchange can count the two digits as one: this is how a dial runs two
   * digits together. While breaks are still being sent it returns false.
   */
  pull(digit: number, opts: { windUs?: Time; catchPlate?: boolean } = {}): boolean {
    if (!Number.isInteger(digit) || digit < 0 || digit > 9) return false;
    if (opts.catchPlate && this.inLostMotion) return this.catchAndWind(digit, opts.windUs);
    if (this.state !== 'rest') return false;
    const steps = this.stepsFor(digit);
    const wind = opts.windUs ?? this.spec.windUsPerStep * steps;
    this.state = 'winding';
    this.digit = digit;
    this.offNormal.set(true);
    this.plate.go(steps, wind, 'inOut');
    this.later(wind, () => {
      this.state = 'held';
      this.later(this.spec.releaseUs, () => this.letGo(digit, steps), 'the finger lets go');
    }, 'the finger reaches the stop');
    return true;
  }

  /** Dial a whole number, one digit after another at a person's pace. Non-digits are skipped. */
  dialNumber(number: string, opts: { pauseUs?: Time } = {}): void {
    this.queuePause = opts.pauseUs ?? this.spec.betweenDigitsUs;
    for (const ch of number) if (ch >= '0' && ch <= '9') this.queue.push(ch.charCodeAt(0) - 48);
    if (this.state === 'rest') this.later(0, () => this.nextQueued(), 'the hand goes to the first hole');
  }

  /** Stop dialling (the caller gives up): queued digits are dropped; a plate already running back finishes. */
  cancel(): void {
    this.queue.length = 0;
  }

  /** For the Inside card. */
  stateCard(): Record<string, string | number | boolean> {
    return {
      plate: this.state === 'rest' ? 'at rest' : this.state === 'returning' ? `running back (digit ${this.digit})` : `wound for ${this.digit}`,
      'impulse springs': this.contact.value ? 'shut (line made)' : 'open (line broken)',
      'off-normal': this.offNormal.value ? 'off normal' : 'at normal',
      speed: `${this.spec.pps} pulses a second`,
      'break ratio': `${Math.round(this.spec.breakRatio * 100)} % break`,
      'pulses sent': this.pulsesSent,
      dialled: this.history.map((h) => h.digit).join('') || '—',
    };
  }

  dispose(): void {
    for (const h of this.handles) this.sim.cancel(h);
    this.handles.clear();
    this.pulse.clear();
    this.finished.clear();
  }

  // --- internals ------------------------------------------------------------------------------

  private later(dt: Time, fn: () => void, label: string): EventHandle {
    const h = this.sim.after(
      dt,
      () => {
        this.handles.delete(h);
        fn();
      },
      label,
    );
    this.handles.add(h);
    return h;
  }

  private letGo(digit: number, steps: number): void {
    this.state = 'returning';
    this.lostMotion = false;
    const P = this.periodUs;
    const n = this.spec.pulses(digit);
    this.plate.go(0, steps * P, 'linear');
    const t0 = this.sim.now;
    for (let k = 0; k < n; k++) {
      const tb = t0 + k * P;
      const tm = tb + this.spec.breakRatio * P;
      this.later(tb - t0, () => this.contact.set(false), `dial break ${k + 1} of ${n}`);
      this.later(tm - t0, () => {
        this.contact.set(true);
        this.pulsesSent++;
        if (k + 1 === n) this.lostMotion = true;
        this.pulse.emit({ digit, n: k + 1, of: n, t0: tb, t1: tm });
      }, `dial make ${k + 1} of ${n}`);
    }
    this.home = this.later(steps * P, () => {
      this.home = null;
      this.lostMotion = false;
      this.state = 'rest';
      this.offNormal.set(false);
      this.history.push({ digit, t: this.sim.now });
      this.digit = null;
      this.finished.emit({ digit, pulses: n, t: this.sim.now });
      if (this.queue.length) this.later(this.queuePause, () => this.nextQueued(), 'the hand finds the next hole');
    }, 'the plate is home');
  }

  /** A finger catches the plate in its lost motion: that digit is done (its pause cut short), and the plate is wound on from where it stands. */
  private catchAndWind(digit: number, windUs?: Time): boolean {
    const caught = this.digit!;
    if (this.home) {
      this.sim.cancel(this.home);
      this.handles.delete(this.home);
      this.home = null;
    }
    this.lostMotion = false;
    this.history.push({ digit: caught, t: this.sim.now });
    this.finished.emit({ digit: caught, pulses: this.spec.pulses(caught), t: this.sim.now, caught: true });
    // the plate never reached its rest: the off-normal springs stay operated, the line stays made
    const steps = this.stepsFor(digit);
    const from = this.plate.at();
    const wind = windUs ?? this.spec.windUsPerStep * Math.max(0, steps - from);
    this.state = 'winding';
    this.digit = digit;
    this.plate.go(steps, wind, 'inOut');
    this.later(wind, () => {
      this.state = 'held';
      this.later(this.spec.releaseUs, () => this.letGo(digit, steps), 'the finger lets go');
    }, 'the finger reaches the stop');
    return true;
  }

  private nextQueued(): void {
    const d = this.queue.shift();
    if (d === undefined) return;
    if (!this.pull(d)) this.queue.unshift(d);
  }
}

export function createDial(sim: Sim, spec?: DialSpec): RotaryDial {
  return new RotaryDial(sim, spec);
}

export interface CounterSpec {
  /** The line made this long after a break ends the digit (a slow-to-release relay at the exchange), µs. */
  interDigitUs: Time;
  /** Breaks shorter than this are ignored (contact chatter), µs. */
  minBreakUs: Time;
}

/**
 * The exchange's end of the line: counts the breaks of each pulse train and
 * calls the digit when the line has stayed made for `interDigitUs`. (A
 * Strowger exchange steps a selector on every break instead; B3 builds that.)
 */
export class DialPulseCounter {
  readonly digit = new Emitter<{ digit: number; pulses: number; t: Time }>();
  readonly digits: number[] = [];
  /** Breaks counted in the train now under way. */
  counting = 0;
  private breakAt: Time | null = null;
  private end: EventHandle | null = null;
  private readonly off: () => void;

  constructor(
    private readonly sim: Sim,
    loop: Signal<boolean>,
    readonly spec: CounterSpec = { interDigitUs: ms(200), minBreakUs: ms(15) },
  ) {
    this.off = loop.on((c) => {
      if (!c.value) {
        this.breakAt = c.t;
        this.sim.cancel(this.end);
        this.end = null;
        return;
      }
      if (this.breakAt === null) return;
      const len = c.t - this.breakAt;
      this.breakAt = null;
      if (len < this.spec.minBreakUs) return;
      this.counting++;
      this.sim.cancel(this.end);
      this.end = this.sim.after(this.spec.interDigitUs, () => this.close(), 'end of digit');
    });
  }

  /** The digits received so far as a string. */
  get number(): string {
    return this.digits.join('');
  }

  reset(): void {
    this.sim.cancel(this.end);
    this.end = null;
    this.digits.length = 0;
    this.counting = 0;
    this.breakAt = null;
  }

  dispose(): void {
    this.off();
    this.sim.cancel(this.end);
    this.digit.clear();
  }

  private close(): void {
    this.end = null;
    const n = this.counting;
    this.counting = 0;
    if (!n) return;
    const d = n === 10 ? 0 : n;
    this.digits.push(d);
    this.digit.emit({ digit: d, pulses: n, t: this.sim.now });
  }
}
