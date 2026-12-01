/**
 * A magnetic drum: a cylinder coated with magnetic material, spinning past a
 * row of fixed heads, one per track (magnetic recording, the carried part).
 * Like the delay line you wait for your word to come round, but the
 * magnetization stays when the power goes off.
 *
 * The Ferranti Mark 1's drum (Kilburn, Nature 1951; Manchester's Mark 1
 * pages): 6 in across and 8 in long, 256 tracks of 2,560 digits, "about 30
 * milliseconds revolution time" (about 2,000 rpm). A track holds two pages of
 * 32 forty-digit words. The bench reads one word at a time under one head; the
 * Ferranti machine moved whole pages to a tube in one revolution.
 */
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { QueuedStore, type MemoryAccess, type MemoryJob, type WordStoreModel } from './common';
import { MagneticTrack } from './magnetic-recording';

export interface DrumSpec {
  /** One revolution, µs. */
  revolutionUs: Time;
  diameterM: number;
  lengthM: number;
  tracks: number;
  /** Digit cells round one track. */
  cellsPerTrack: number;
  /** Words on the bench's track (the first page), and digits in a word. */
  words: number;
  bits: number;
}

export const FERRANTI_DRUM: DrumSpec = {
  revolutionUs: 30_000,
  diameterM: 0.1524,
  lengthM: 0.2032,
  tracks: 256,
  cellsPerTrack: 2560,
  words: 32,
  bits: 40,
};

export class MagneticDrum extends QueuedStore implements WordStoreModel {
  readonly kind = 'drum';
  readonly name = 'Magnetic drum';
  readonly words: number;
  readonly bits: number;
  /** The bench's track (the others hold nothing here). */
  readonly track: MagneticTrack;
  /** One cell passing the head, µs. */
  readonly cell: Time;
  private t0: Time;
  /** Angle when the power went (the drum coasts to a stop; the bench stops it at once). */
  private stoppedAngle: number | null = null;

  constructor(
    sim: Sim,
    readonly spec: DrumSpec = FERRANTI_DRUM,
  ) {
    super(sim);
    this.words = spec.words;
    this.bits = spec.bits;
    this.track = new MagneticTrack(spec.cellsPerTrack);
    this.cell = spec.revolutionUs / spec.cellsPerTrack;
    this.t0 = sim.now;
  }

  get rpm(): number {
    return 60e6 / this.spec.revolutionUs;
  }

  /** Cells passed under the head since t0 (continuous). */
  private cellCount(t: Time): number {
    return (t - this.t0) / this.cell;
  }

  /** The drum's turn, 0–1 (0: cell 0 under the head). */
  angle(t: Time = this.sim.now): number {
    if (this.stoppedAngle !== null) return this.stoppedAngle;
    const c = this.cellCount(t) / this.spec.cellsPerTrack;
    return c - Math.floor(c);
  }

  /** The cell under the head at time t. */
  cellUnderHead(t: Time = this.sim.now): number {
    return Math.floor(this.angle(t) * this.spec.cellsPerTrack) % this.spec.cellsPerTrack;
  }

  peek(addr: number): number | null {
    return this.track.readBits(addr * this.bits, this.bits);
  }

  waitFor(addr: number, t: Time = this.sim.now): Time {
    return this.startTime(addr, t) - t;
  }

  private startTime(addr: number, t: Time): Time {
    const n = this.cellCount(t);
    const k = addr * this.bits;
    const L = this.spec.cellsPerTrack;
    const m = k + L * Math.ceil((n - k) / L - 1e-9);
    return this.t0 + m * this.cell;
  }

  protected begin(j: MemoryJob): void {
    const start = this.startTime(j.addr, this.sim.now);
    const end = start + this.bits * this.cell;
    this.active = { op: j.op, addr: j.addr, requestedAt: j.requestedAt, startsAt: start, endsAt: end };
    this.changed.emit();
    this.at(
      end,
      () => {
        const old = this.peek(j.addr) ?? 0;
        if (j.op === 'write') this.track.writeBits(j.addr * this.bits, this.bits, j.value);
        const wait = start - j.requestedAt;
        const a: MemoryAccess = {
          op: j.op,
          addr: j.addr,
          value: j.op === 'read' ? old : j.value,
          requestedAt: j.requestedAt,
          startedAt: start,
          doneAt: this.sim.now,
          wait,
          note: `word ${j.addr} came round under the head after ${(wait / 1000).toFixed(2)} ms`,
        };
        this.finish(a);
      },
      'the word has passed under the head',
    );
  }

  fill(values: readonly number[]): void {
    values.forEach((v, i) => i < this.words && this.track.writeBits(i * this.bits, this.bits, v));
    this.changed.emit();
  }

  powerOff(): void {
    if (!this.powered) return;
    this.stoppedAngle = this.angle();
    this.powered = false;
    this.cancelAll();
    this.changed.emit();
  }

  powerOn(): void {
    if (this.powered) return;
    // it turns on from where it stopped
    const a = this.stoppedAngle ?? 0;
    this.stoppedAngle = null;
    this.t0 = this.sim.now - a * this.spec.revolutionUs;
    this.powered = true;
    this.changed.emit();
  }
}
