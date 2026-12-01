/**
 * Feeding a waveform to the Wire lens at a rate it can keep: every `every`
 * samples are averaged into one point (at VOICE_RATE and every = 4, 2,000
 * points a second: 25 seconds of history in the recorder's 50,000 points).
 * Analog tracks draw straight lines between points (`interp: 'linear'`); the
 * recorder skips a point equal to the last one, so a flat stretch is held
 * with one extra point at its end, or the next change would be drawn as a
 * ramp across it. Values beyond the track's min/max are drawn at the edge.
 */
import type { Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { timeOfSample } from './talk';

export class WaveFeed {
  private sum = 0;
  private k = 0;
  private flatUntil: Time | null = null;

  constructor(
    readonly track: WireTrack,
    /** Multiply every value (1000: amps to milliamps). */
    private readonly scale = 1,
    /** Samples averaged into each point. */
    private readonly every = 4,
  ) {}

  /** One sample, numbered n (VOICE_RATE). */
  add(v: number, n: number): void {
    this.sum += v;
    if (++this.k < this.every) return;
    this.put((this.sum / this.every) * this.scale, timeOfSample(n));
    this.sum = 0;
    this.k = 0;
  }

  /** A point at time t (already scaled). */
  put(v: number, t: Time): void {
    const d = this.track.def;
    if (d.min !== undefined && d.max !== undefined) v = Math.min(d.max, Math.max(d.min, v));
    const s = this.track.samples;
    const last = s[s.length - 1];
    if (last && Math.abs(last.v - v) < 1e-12) {
      this.flatUntil = t;
      return;
    }
    if (last && this.flatUntil !== null && this.flatUntil > last.t) this.track.push(last.v + 1e-9, this.flatUntil);
    this.flatUntil = null;
    this.track.push(v, t);
  }
}
