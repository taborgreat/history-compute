/**
 * v1's line: Murray's five units sent in LOCKSTEP. No start, no stop: the
 * transmitter sends character after character, five units each, on its own
 * clock; the receiving printer's distributor turns on ITS clock and takes
 * every five units it samples as one character. Both were set going together,
 * in phase. If the receiver runs a fraction fast or slow, its sampling slides
 * along the units a little more every character until it samples the wrong
 * units, and from then on it prints nonsense until someone puts it back in
 * phase. (Start-stop, v2, is the cure.)
 *
 * The line rests at space between messages (blank tape: no holes, no
 * current). The receiver's sampling is worked out on its own clock from the
 * moment the two were phased, so the drift is the same whether or not
 * anything was being sent in between; only the stretches around characters
 * are simulated as events.
 */
import { Emitter } from '../../core/emitter';
import type { Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';

export interface LockstepUnit {
  index: number;
  value: boolean;
  t0: Time;
  t1: Time;
  code: number;
}

/** The tape transmitter's distributor: five units a character, back to back, on its own clock. */
export class SyncTransmitter {
  readonly queue: number[] = [];
  readonly unit = new Emitter<LockstepUnit>();
  readonly started = new Emitter<{ code: number; t: Time }>();
  readonly sent = new Emitter<{ code: number; t: Time }>();
  /** The distributor's zero: character slots start at epoch + k × 5 units. */
  epoch: Time;
  private busyUntil: Time = 0;
  private pending: EventHandle | null = null;

  constructor(
    private readonly sim: Sim,
    readonly unitUs: Time,
    readonly contact: Signal<boolean>,
  ) {
    this.epoch = sim.now;
    contact.set(false); // at rest: no current
  }

  get charUs(): Time {
    return 5 * this.unitUs;
  }

  get idle(): boolean {
    return this.queue.length === 0 && this.sim.now >= this.busyUntil && !this.pending;
  }

  send(code: number): void {
    this.queue.push(code & 31);
    if (!this.pending) this.schedule();
  }

  /** The next character slot that starts at or after t. */
  slotAt(t: Time): Time {
    const k = Math.ceil((t - this.epoch) / this.charUs - 1e-9);
    return this.epoch + k * this.charUs;
  }

  private schedule(): void {
    const t0 = this.slotAt(Math.max(this.sim.now, this.busyUntil));
    this.pending = this.sim.at(t0, () => this.go(), 'distributor reaches the next character');
  }

  private go(): void {
    this.pending = null;
    const code = this.queue.shift();
    if (code === undefined) return;
    const t0 = this.sim.now;
    this.busyUntil = t0 + this.charUs;
    this.started.emit({ code, t: t0 });
    for (let i = 0; i < 5; i++) {
      const a = t0 + i * this.unitUs;
      const v = ((code >> i) & 1) === 1;
      this.sim.at(a, () => {
        this.contact.set(v);
        this.unit.emit({ index: i, value: v, t0: a, t1: a + this.unitUs, code });
      }, `lockstep unit ${i + 1}`);
    }
    this.sim.at(this.busyUntil, () => {
      this.sent.emit({ code, t: this.sim.now });
      if (this.queue.length) this.go();
      else this.contact.set(false); // back to rest: blank, no current
    }, 'lockstep character sent');
  }
}

/** The receiving distributor: samples every unit on its own clock and takes each five as a character. */
export class SyncReceiver {
  /** Fraction by which this clock runs fast (+) or slow (−). */
  clockError = 0;
  /** When it was last put in phase: its first sample is epoch + ½ unit. */
  epoch: Time;
  readonly received = new Emitter<{ code: number; t: Time; samples: { t: Time; v: boolean }[] }>();
  readonly sampled = new Emitter<{ t: Time; v: boolean; index: number }>();
  /** Characters (groups) scheduled so far: the highest group index. */
  private lastGroup = -1;
  private readonly handles = new Set<EventHandle>();

  constructor(
    private readonly sim: Sim,
    readonly unitUs: Time,
    readonly line: Signal<boolean>,
  ) {
    this.epoch = sim.now;
  }

  /** This receiver's unit, as its own clock measures one. */
  get localUnit(): Time {
    return this.unitUs * (1 - this.clockError);
  }

  /** Put it back in phase with a transmitter whose characters start at `txEpoch` + k × 5 units. */
  rephase(txEpoch: Time): void {
    for (const h of this.handles) this.sim.cancel(h);
    this.handles.clear();
    const k = Math.ceil((this.sim.now - txEpoch) / (5 * this.unitUs));
    this.epoch = txEpoch + k * 5 * this.unitUs;
    this.lastGroup = -1;
  }

  /** How far its sampling has slid from the middle of the units by time t, in units (the drift). */
  slipAt(t: Time): number {
    const n = (t - this.epoch) / this.unitUs; // units elapsed on the true clock
    return n * this.clockError;
  }

  /** Make sure every character this receiver will read between t0 and t1 is sampled. */
  watch(t0: Time, t1: Time): void {
    const g = 5 * this.localUnit;
    const first = Math.max(this.lastGroup + 1, Math.floor((t0 - this.epoch) / g));
    const last = Math.ceil((t1 - this.epoch) / g);
    for (let m = Math.max(0, first); m <= last; m++) this.scheduleGroup(m);
    this.lastGroup = Math.max(this.lastGroup, last);
  }

  dispose(): void {
    for (const h of this.handles) this.sim.cancel(h);
    this.handles.clear();
    this.received.clear();
  }

  private scheduleGroup(m: number): void {
    const u = this.localUnit;
    const samples: { t: Time; v: boolean }[] = [];
    let code = 0;
    for (let i = 0; i < 5; i++) {
      const t = this.epoch + (5 * m + i + 0.5) * u;
      if (t < this.sim.now) return;
      const h = this.sim.at(t, () => {
        this.handles.delete(h);
        const v = this.line.value;
        samples.push({ t: this.sim.now, v });
        this.sampled.emit({ t: this.sim.now, v, index: i });
        if (v) code |= 1 << i;
        if (i === 4) this.received.emit({ code, t: this.sim.now, samples });
      }, `lockstep sample ${i + 1}`);
      this.handles.add(h);
    }
  }
}
