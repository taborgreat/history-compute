/**
 * The discrete event clock. Everything in a station happens as events at exact
 * simulated times (microseconds, see time.ts). There is no frame-rate physics:
 * the 3D view only draws what the simulation says at `sim.now`.
 *
 * Deterministic: events at the same time run in the order they were scheduled,
 * and all randomness comes from `sim.rng`.
 */
import { addDays, formatDate, type CalendarDate } from './calendar';
import { Emitter, type Unsub } from './emitter';
import { Rng } from './rng';
import type { Time } from './time';

export interface EventHandle {
  readonly t: Time;
  readonly seq: number;
  readonly label?: string;
  cancelled: boolean;
}

interface QItem extends EventHandle {
  fn: () => void;
}

export interface SimEventInfo {
  t: Time;
  seq: number;
  label?: string;
}

export interface SimOptions {
  seed?: number;
  /** Time of day at t = 0, in hours (9.5 = 09:30). Enables `timeOfDay()`. */
  clockStart?: number;
  /** A fixed label for the time bar ('Spring 1844'); prefer `calendar`, which moves on with the days. */
  dateStart?: string;
  /** The calendar date at t = 0; the time bar shows the date moving on as days pass. */
  calendar?: CalendarDate;
}

export class Sim {
  readonly rng: Rng;
  readonly seed: number;
  clockStart: number | null;
  dateStart: string | null;
  /** The calendar date at t = 0 (see core/calendar.ts); set it in your model to show real dates. */
  calendar: CalendarDate | null;
  /** Number of events run since creation. */
  eventsRun = 0;

  private heap: QItem[] = [];
  private seqNo = 0;
  private _now: Time = 0;
  private readonly afterEvent = new Emitter<SimEventInfo>();
  private readonly onTimeMoved = new Emitter<Time>();

  constructor(opts: SimOptions = {}) {
    this.seed = opts.seed ?? 1;
    this.rng = new Rng(this.seed);
    this.clockStart = opts.clockStart ?? null;
    this.dateStart = opts.dateStart ?? null;
    this.calendar = opts.calendar ?? null;
  }

  /** The calendar date at time t (needs `calendar`; days turn over at midnight by `clockStart`). */
  dateAt(t: Time = this._now): CalendarDate | null {
    return this.calendar ? addDays(this.calendar, this.dayNumber(t)) : null;
  }

  /** '24 May 1844' at time t, from `calendar`, else the fixed `dateStart` label, else null. */
  dateLabel(t: Time = this._now): string | null {
    const d = this.dateAt(t);
    return d ? formatDate(d) : this.dateStart;
  }

  /** Current simulated time in µs. */
  get now(): Time {
    return this._now;
  }

  /** Schedule `fn` at absolute time `t`. Times in the past are clamped to now. */
  at(t: Time, fn: () => void, label?: string): EventHandle {
    const item: QItem = { t: Math.max(t, this._now), seq: this.seqNo++, fn, label, cancelled: false };
    this.push(item);
    return item;
  }

  /** Schedule `fn` after `dt` µs. */
  after(dt: Time, fn: () => void, label?: string): EventHandle {
    return this.at(this._now + Math.max(0, dt), fn, label);
  }

  /** Run `fn` every `period` µs, first after `period` (or `firstAfter`). Returns a stop function. */
  every(period: Time, fn: () => void, label?: string, firstAfter?: Time): Unsub {
    let h: EventHandle | null = null;
    let stopped = false;
    const tick = () => {
      if (stopped) return;
      fn();
      if (!stopped) h = this.after(period, tick, label);
    };
    h = this.after(firstAfter ?? period, tick, label);
    return () => {
      stopped = true;
      if (h) this.cancel(h);
    };
  }

  cancel(h: EventHandle | null | undefined): void {
    if (h) h.cancelled = true;
  }

  /** Time of the next pending event, or null if none. */
  peek(): Time | null {
    this.dropCancelled();
    return this.heap.length ? this.heap[0].t : null;
  }

  /** Number of pending (not cancelled) events. */
  get pending(): number {
    let n = 0;
    for (const e of this.heap) if (!e.cancelled) n++;
    return n;
  }

  /** Run exactly one event (the next one). Returns its info, or null if the queue is empty. */
  step(): SimEventInfo | null {
    this.dropCancelled();
    const item = this.pop();
    if (!item) return null;
    this.runItem(item);
    return { t: item.t, seq: item.seq, label: item.label };
  }

  /**
   * Run every event with time <= t, then move the clock to t.
   * If `maxEvents` is hit first, the clock stays at the last event run and
   * `reached` is false (the caller is behind and should continue next frame).
   */
  runUntil(t: Time, maxEvents = Infinity): { ran: number; reached: boolean } {
    let ran = 0;
    for (;;) {
      this.dropCancelled();
      const next = this.heap[0];
      if (!next || next.t > t) break;
      if (ran >= maxEvents) return { ran, reached: false };
      this.runItem(this.pop()!);
      ran++;
    }
    if (t > this._now) {
      this._now = t;
      this.onTimeMoved.emit(t);
    }
    return { ran, reached: true };
  }

  /** Run for `dt` µs from now. */
  runFor(dt: Time, maxEvents = Infinity): { ran: number; reached: boolean } {
    return this.runUntil(this._now + dt, maxEvents);
  }

  /** Run until no events are left (bounded). Returns the number of events run. */
  runToIdle(maxEvents = 1_000_000): number {
    let ran = 0;
    while (ran < maxEvents && this.step()) ran++;
    return ran;
  }

  /**
   * Run until `pred()` is true, checking after each event; bounded by time and events.
   * `maxTime` is an ABSOLUTE sim time (stop before events later than it); `within` is
   * the same bound counted from now (`within: sec(30)`). Given both, `within` wins.
   */
  runUntilTrue(pred: () => boolean, opts: { maxTime?: Time; within?: Time; maxEvents?: number } = {}): boolean {
    const limitT = opts.within !== undefined ? this._now + opts.within : (opts.maxTime ?? Infinity);
    const limitN = opts.maxEvents ?? 1_000_000;
    let n = 0;
    while (!pred()) {
      const next = this.peek();
      if (next === null || next > limitT || n >= limitN) return pred();
      this.step();
      n++;
    }
    return true;
  }

  /** Called after every event runs (Paper lens, missions). */
  onEvent(fn: (e: SimEventInfo) => void): Unsub {
    return this.afterEvent.on(fn);
  }

  /** Called when the clock moves forward without an event (idle time passing). */
  onAdvance(fn: (t: Time) => void): Unsub {
    return this.onTimeMoved.on(fn);
  }

  /** Hours since midnight (0–24) at time t, if `clockStart` is set. */
  timeOfDay(t: Time = this._now): number | null {
    if (this.clockStart === null) return null;
    const h = this.clockStart + t / 3.6e9;
    return ((h % 24) + 24) % 24;
  }

  /** Whole days since t = 0, counting from the clock start's midnight. */
  dayNumber(t: Time = this._now): number {
    const start = this.clockStart ?? 0;
    return Math.floor((start + t / 3.6e9) / 24);
  }

  // --- heap ---------------------------------------------------------------
  private runItem(item: QItem): void {
    this._now = item.t;
    this.eventsRun++;
    item.fn();
    // most of the time nobody listens (no Paper lens, no mission watching): skip the record and the copy
    if (this.afterEvent.size) this.afterEvent.emit({ t: item.t, seq: item.seq, label: item.label });
  }

  private dropCancelled(): void {
    while (this.heap.length && this.heap[0].cancelled) this.pop();
  }

  private less(a: QItem, b: QItem): boolean {
    return a.t < b.t || (a.t === b.t && a.seq < b.seq);
  }

  private push(item: QItem): void {
    const h = this.heap;
    h.push(item);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(h[i], h[p])) break;
      [h[i], h[p]] = [h[p], h[i]];
      i = p;
    }
  }

  private pop(): QItem | undefined {
    const h = this.heap;
    if (!h.length) return undefined;
    const top = h[0];
    const last = h.pop()!;
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && this.less(h[l], h[m])) m = l;
        if (r < h.length && this.less(h[r], h[m])) m = r;
        if (m === i) break;
        [h[i], h[m]] = [h[m], h[i]];
        i = m;
      }
    }
    return top;
  }
}
