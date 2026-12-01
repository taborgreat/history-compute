/**
 * The central office's transmitter. Headless, on the sim clock.
 *
 * Calahan's operator had two dials, one for each type wheel's wire, "upon the
 * same principle as that of the Breguet dial": moving the hand from one
 * character to the next makes and breaks the circuit once, so the wheel in
 * every office moves one step; and a key that closes the third wire to print
 * (Prescott 1888, pp. 674–675). The bench works the same two wires and the
 * print wire from a keyboard: a key sends exactly the pulses the hand would
 * have made going round to it (named in the Then panel).
 *
 * The transmitter keeps only its own dials' places. It cannot know where the
 * wheels in the offices really stand: it sends a count, and trusts it.
 */
import type { Switch } from '../../core/circuit';
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { FIGURES, LETTERS, pulsesFor, type Printable, type WheelId } from './wheels';

export interface TransmitterTiming {
  /** Turns a minute of the letter wheel when the hand runs steadily: Prescott gives 18 to 42 for the 1870s Universal printer. */
  turnsPerMinute: number;
  /** Part of each step the circuit is closed. */
  makeFraction: number;
  /** How long the print wire is closed for an impression. */
  printHold: Time;
  /** Time for the platen to fall and the paper to feed before the wheels turn again. */
  settle: Time;
}

export const CALAHAN_TIMING: TransmitterTiming = { turnsPerMinute: 18, makeFraction: 0.55, printHold: ms(150), settle: ms(60) };

/** Something the operator has to do: print a character (or a space), or run the wheels round to the unison stop. */
export type Job =
  | { kind: 'print'; p: Printable; /** Part of the shared message (its place in the text), or line traffic. */ message: { from: number; to: number } | null }
  | { kind: 'unison' };

export interface JobRecord {
  job: Job;
  /** Pulses sent on each wire for it. */
  L: number;
  F: number;
  /** The dials' places after it. */
  l: number;
  f: number;
  t0: Time;
  t1: Time;
}

export class Transmitter {
  /** The dials: where the transmitter has turned each wheel to (in its own count). */
  l = 0;
  f = 0;
  readonly queue: Job[] = [];
  current: Job | null = null;
  readonly started = new Emitter<{ job: Job; index: number }>();
  readonly done = new Emitter<JobRecord>();
  /** Every make and break on a wire, for the Wire lens. */
  readonly edge = new Emitter<{ wire: WheelId | 'P'; on: boolean; t: Time }>();
  pulses = { L: 0, F: 0, P: 0 };
  jobsDone = 0;
  private shortNext: { L: number; F: number } = { L: 0, F: 0 };
  private timers: ReturnType<Sim['after']>[] = [];

  constructor(
    private readonly sim: Sim,
    readonly contacts: { L: Switch; F: Switch; P: Switch },
    public timing: TransmitterTiming = { ...CALAHAN_TIMING },
  ) {}

  get busy(): boolean {
    return this.current !== null || this.queue.length > 0;
  }

  /** One step of the hand, µs. */
  get stepTime(): Time {
    return 60e6 / (this.timing.turnsPerMinute * LETTERS.size);
  }

  enqueue(jobs: Job[]): void {
    this.queue.push(...jobs);
    if (!this.current) this.next();
  }

  /** A bad contact: the next make on this wire lasts under half a millisecond, too short to work a magnet. */
  shortPulse(w: WheelId): void {
    this.shortNext[w]++;
  }

  /** Stop and throw away what is queued (the current character finishes). */
  clear(): void {
    this.queue.length = 0;
  }

  dispose(): void {
    for (const t of this.timers) this.sim.cancel(t);
    this.started.clear();
    this.done.clear();
    this.edge.clear();
  }

  private next(): void {
    const job = this.queue.shift() ?? null;
    this.current = job;
    if (!job) return;
    const t0 = this.sim.now;
    this.started.emit({ job, index: this.jobsDone });
    if (job.kind === 'unison') {
      // round to the blank, then four whole turns, on both wires at once: every wheel that is fitted stops at its blank;
      // then one stroke of the print key, with both wheels at their blanks, throws the unison arms back (Prescott 1888, p. 678)
      const nL = LETTERS.stepsTo(this.l, 0) + 4 * LETTERS.size;
      const nF = FIGURES.stepsTo(this.f, 0) + 4 * FIGURES.size;
      let left = 2;
      const end = () => {
        if (--left > 0) return;
        this.l = 0;
        this.f = 0;
        this.print(() => this.finish(job, nL, nF, t0));
      };
      this.pulseTrain('L', nL, end);
      this.pulseTrain('F', nF, end);
      return;
    }
    const n = pulsesFor(job.p, this.l, this.f);
    // the other wheel to its blank first, then this wheel to the character, then print
    const order: WheelId[] = job.p.wheel === 'F' ? ['L', 'F'] : ['F', 'L'];
    const run = (i: number) => {
      if (i < order.length) {
        const w = order[i];
        this.pulseTrain(w, n[w], () => run(i + 1));
        return;
      }
      this.l = (this.l + n.L) % LETTERS.size;
      this.f = (this.f + n.F) % FIGURES.size;
      this.print(() => this.finish(job, n.L, n.F, t0));
    };
    run(0);
  }

  private finish(job: Job, L: number, F: number, t0: Time): void {
    this.jobsDone++;
    this.current = null;
    this.done.emit({ job, L, F, l: this.l, f: this.f, t0, t1: this.sim.now });
    this.next();
  }

  private after(dt: Time, fn: () => void, label: string): void {
    const h = this.sim.after(dt, fn, label);
    this.timers.push(h);
    if (this.timers.length > 64) this.timers.splice(0, this.timers.length - 64);
  }

  /** n makes and breaks on one wire, a step apart; then `then`. */
  private pulseTrain(w: WheelId, n: number, then: () => void): void {
    if (n <= 0) {
      then();
      return;
    }
    const T = this.stepTime;
    const sw = this.contacts[w];
    let k = 0;
    const make = () => {
      const short = this.shortNext[w] > 0;
      if (short) this.shortNext[w]--;
      sw.set(true);
      this.pulses[w]++;
      this.edge.emit({ wire: w, on: true, t: this.sim.now });
      this.after(short ? ms(0.4) : T * this.timing.makeFraction, brk, `${w === 'L' ? 'letter' : 'figure'} wire: break`);
    };
    const brk = () => {
      sw.set(false);
      this.edge.emit({ wire: w, on: false, t: this.sim.now });
      k++;
      if (k < n) this.after(T * (1 - this.timing.makeFraction), make, `${w === 'L' ? 'letter' : 'figure'} wire: make`);
      else this.after(T * (1 - this.timing.makeFraction), then, 'the hand rests');
    };
    make();
  }

  private print(then: () => void): void {
    const sw = this.contacts.P;
    sw.set(true);
    this.pulses.P++;
    this.edge.emit({ wire: 'P', on: true, t: this.sim.now });
    this.after(
      this.timing.printHold,
      () => {
        sw.set(false);
        this.edge.emit({ wire: 'P', on: false, t: this.sim.now });
        this.after(this.timing.settle, then, 'the platen falls, the paper feeds');
      },
      'print wire: break',
    );
  }
}
