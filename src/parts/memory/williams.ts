/**
 * A Williams tube store (Williams and Kilburn, Manchester, 1946–48): bits held
 * as spots of charge on the inside face of a cathode-ray tube. A dot is 0, a
 * dash is 1. A metal pick-up plate on the face feels the charge change as the
 * beam passes each spot; the charge leaks away in a few tenths of a second, so
 * every line is read and written back ("regenerated") over and over.
 *
 * The Baby's store tube: 32 lines of 32 digits. A beat is 36 digit periods (32
 * digits and 4 for the flyback). Scan beats, which regenerate the lines in
 * turn, alternate with action beats, in which the machine reads or writes the
 * line it wants: the beam can jump to ANY line, with no waiting for it to come
 * round. A full raster is regenerated about every 20 ms.
 *
 * Sources: Williams, Kilburn & Tootill, Proc. IEE 98 (1951) (8.5 µs digits,
 * 306 µs beats, "about 20 millisec … one raster regeneration-period");
 * Kilburn's report to TRE (1947) ("short term memory of the order of 0.2
 * seconds"); Burton, SSEM Programmer's Reference Manual (10 µs digits).
 */
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { QueuedStore, type MemoryAccess, type MemoryJob, type WordStoreModel } from './common';

export interface WilliamsSpec {
  lines: number;
  bits: number;
  /** Digit period, µs. */
  digitUs: number;
  /** Digit periods in a beat (digits + flyback). */
  digitsPerBeat: number;
  /** How long the charge pattern lasts with no regeneration, µs. */
  leakUs: Time;
}

/** The Baby's store tube (digit period as the reference manual assumes, 10 µs). */
export const BABY_TUBE: WilliamsSpec = { lines: 32, bits: 32, digitUs: 10, digitsPerBeat: 36, leakUs: 200_000 };

export class WilliamsStore extends QueuedStore implements WordStoreModel {
  readonly kind = 'williams';
  readonly name = 'Williams tube';
  readonly words: number;
  readonly bits: number;
  readonly beat: Time;
  private readonly data: number[];
  private readonly t0: Time;
  offAt: Time | null = null;
  /** Lines lost (charge leaked away). */
  private lost = false;

  constructor(
    sim: Sim,
    readonly spec: WilliamsSpec = BABY_TUBE,
  ) {
    super(sim);
    this.words = spec.lines;
    this.bits = spec.bits;
    this.beat = spec.digitsPerBeat * spec.digitUs;
    this.data = new Array<number>(spec.lines).fill(0);
    this.t0 = sim.now;
  }

  /** A full raster: every line regenerated once (scan beats alternate with action beats). */
  get rasterUs(): Time {
    return 2 * this.spec.lines * this.beat;
  }

  /** Beat number at time t (beats alternate: even = scan, odd = action). */
  beatAt(t: Time = this.sim.now): number {
    return Math.floor((t - this.t0) / this.beat);
  }

  /** The line being regenerated now (in a scan beat), or null in an action beat. */
  scanLine(t: Time = this.sim.now): number | null {
    const b = this.beatAt(t);
    return b % 2 === 0 ? (b / 2) % this.spec.lines : null;
  }

  /** How long since line r was last regenerated (or touched by an action beat), µs. */
  sinceRefresh(r: number, t: Time = this.sim.now): Time {
    if (!this.powered && this.offAt !== null) return t - this.offAt + this.ageAt(r, this.offAt);
    return this.ageAt(r, t);
  }

  private ageAt(r: number, t: Time): Time {
    const b = this.beatAt(t);
    const cycle = 2 * this.spec.lines;
    const scanBeat = 2 * r;
    const since = (((b - scanBeat) % cycle) + cycle) % cycle;
    return since * this.beat + ((t - this.t0) % this.beat);
  }

  /** How much charge line r still holds (1 fresh … 0 gone). */
  charge(r: number, t: Time = this.sim.now): number {
    if (this.lost) return 0;
    return Math.max(0, 1 - this.sinceRefresh(r, t) / this.spec.leakUs);
  }

  peek(addr: number): number | null {
    if (!this.powered || this.lost) return null;
    return this.data[addr];
  }

  /** The value shown on the tube (0 when the charge has gone). */
  shown(addr: number): number {
    return this.lost ? 0 : this.data[addr];
  }

  waitFor(_addr: number, t: Time = this.sim.now): Time {
    return this.nextAction(t) - t;
  }

  /** Start of the next action beat at or after t. */
  private nextAction(t: Time): Time {
    const b = (t - this.t0) / this.beat;
    let n = Math.ceil(b - 1e-9);
    if (n % 2 === 0) n++;
    return this.t0 + n * this.beat;
  }

  protected begin(j: MemoryJob): void {
    const start = this.nextAction(this.sim.now);
    const end = start + this.beat;
    this.active = { op: j.op, addr: j.addr, requestedAt: j.requestedAt, startsAt: start, endsAt: end };
    this.changed.emit();
    this.at(
      end,
      () => {
        const old = this.peek(j.addr) ?? 0;
        if (j.op === 'write') this.data[j.addr] = j.value >>> 0;
        const wait = start - j.requestedAt;
        const a: MemoryAccess = {
          op: j.op,
          addr: j.addr,
          value: j.op === 'read' ? old : j.value,
          requestedAt: j.requestedAt,
          startedAt: start,
          doneAt: this.sim.now,
          wait,
          note: `the beam jumped to line ${j.addr} in the next action beat (${(wait / 1000).toFixed(3)} ms), and read its ${this.bits} digits in one beat`,
        };
        this.finish(a);
      },
      'the action beat ends',
    );
  }

  fill(values: readonly number[]): void {
    values.forEach((v, i) => i < this.words && (this.data[i] = v >>> 0));
    this.changed.emit();
  }

  powerOff(): void {
    if (!this.powered) return;
    this.powered = false;
    this.offAt = this.sim.now;
    this.cancelAll();
    this.changed.emit();
  }

  powerOn(): void {
    if (this.powered) return;
    // no regeneration while it was off: if that was longer than the charge lasts, the pattern is gone
    if (this.offAt !== null && this.sim.now - this.offAt >= this.spec.leakUs) {
      this.data.fill(0);
    }
    this.powered = true;
    this.offAt = null;
    this.lost = false;
    this.changed.emit();
  }

  /** The power has been off longer than the charge lasts (the view shows the tube blank). */
  get faded(): boolean {
    return !this.powered && this.offAt !== null && this.sim.now - this.offAt >= this.spec.leakUs;
  }
}
