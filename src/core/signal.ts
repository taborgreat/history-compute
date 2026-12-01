/**
 * A signal is a level on a wire over time: on/off, or a number (volts, amps).
 * Parts read and write signals; the Wire lens records them.
 */
import { Emitter, type Unsub } from './emitter';
import type { Sim } from './sim';
import type { Time } from './time';

export type Level = boolean | number;

export interface SignalChange<T extends Level> {
  value: T;
  prev: T;
  t: Time;
}

export class Signal<T extends Level = boolean> {
  private _v: T;
  private _since: Time;
  private readonly changed = new Emitter<SignalChange<T>>();

  constructor(
    readonly sim: Sim,
    readonly name: string,
    initial: T,
  ) {
    this._v = initial;
    this._since = sim.now;
  }

  get value(): T {
    return this._v;
  }

  /** Time of the last change. */
  get since(): Time {
    return this._since;
  }

  /** Set the level at sim.now. No-op if unchanged. */
  set(v: T): void {
    if (v === this._v) return;
    const prev = this._v;
    this._v = v;
    this._since = this.sim.now;
    this.changed.emit({ value: v, prev, t: this.sim.now });
  }

  on(fn: (c: SignalChange<T>) => void): Unsub {
    return this.changed.on(fn);
  }
}

/** An on/off signal. (Use this rather than `new Signal(sim, n, false)`, which would type it as always-false.) */
export function boolSignal(sim: Sim, name: string, initial = false): Signal<boolean> {
  return new Signal<boolean>(sim, name, initial);
}

/** A numeric signal: volts, amps, a position. */
export function numSignal(sim: Sim, name: string, initial = 0): Signal<number> {
  return new Signal<number>(sim, name, initial);
}
