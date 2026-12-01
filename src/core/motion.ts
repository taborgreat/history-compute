/**
 * A value that moves over SIMULATED time: an armature swinging, a wiper
 * stepping, a carriage sliding. Models start motions; views read `at(sim.now)`
 * every frame, so slow motion and pause just work.
 */
import type { Sim } from './sim';
import type { Time } from './time';

export type Ease = 'linear' | 'in' | 'out' | 'inOut';

export class Motion {
  private from: number;
  private to: number;
  private t0: Time;
  private t1: Time;
  private ease: Ease = 'inOut';

  constructor(
    private readonly sim: Sim,
    initial = 0,
  ) {
    this.from = this.to = initial;
    this.t0 = this.t1 = sim.now;
  }

  /** Start moving from the current position to `target` over `duration` µs. */
  go(target: number, duration: Time, ease: Ease = 'inOut'): void {
    const now = this.sim.now;
    this.from = this.at(now);
    this.to = target;
    this.t0 = now;
    this.t1 = now + Math.max(0, duration);
    this.ease = ease;
  }

  /** Jump to a value with no motion. */
  set(v: number): void {
    this.from = this.to = v;
    this.t0 = this.t1 = this.sim.now;
  }

  /** Position at time t (defaults to now). */
  at(t: Time = this.sim.now): number {
    if (t >= this.t1 || this.t1 === this.t0) return this.to;
    if (t <= this.t0) return this.from;
    const u = (t - this.t0) / (this.t1 - this.t0);
    return this.from + (this.to - this.from) * applyEase(u, this.ease);
  }

  get target(): number {
    return this.to;
  }

  /** When the current motion ends. */
  get endsAt(): Time {
    return this.t1;
  }

  get moving(): boolean {
    return this.sim.now < this.t1;
  }
}

export function applyEase(u: number, e: Ease): number {
  switch (e) {
    case 'linear':
      return u;
    case 'in':
      return u * u;
    case 'out':
      return 1 - (1 - u) * (1 - u);
    case 'inOut':
      return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
  }
}
