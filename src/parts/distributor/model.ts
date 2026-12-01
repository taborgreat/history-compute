/**
 * The synchronous distributor (born at A4, Baudot's multiplex, 1874–1877):
 * a brush arm driven round a faceplate of contact rings by governed clockwork.
 * One ring is divided into equal segments; the arm's brushes join each segment
 * in turn to a continuous ring wired to the line, so the line is handed to each
 * key, magnet or contact for one segment of every turn. Two distributors, one
 * at each end of a line and turning in step, connect key k at one end to
 * magnet k at the other: that is time-division multiplexing.
 *
 * Headless, on the sim clock. The brush angle is a function of simulated time
 * (turns since the start, continuous), so views read `angle()` every frame and
 * slow motion and pause just work. Stations hang their work on the brush:
 *
 *   const d = createDistributor(sim, { name: 'Paris', segments: 24, rpm: 180 });
 *   d.onSegment(0, (turn, k) => line.set(keyFor(k)));      // as the brush reaches each segment
 *   d.onSegment(0.8, (turn, k) => sample(k));               // 80% of the way across each segment
 *   d.setRpm(181);                                          // the governor re-set
 *   d.retard(1 / 90);                                       // the corrector holds it back 4°
 *
 * Correction (Baudot's, from 1881): the corrected distributor is set to run a
 * little fast; each time it gets ahead, a correcting magnet throws its brush
 * axle out of gear for an instant, and the brushes lose a small, fixed angle.
 * `retard(turns)` models that as a pause of `turns / speed`: the brush never
 * runs backwards, so no contact is swept twice.
 *
 * Simplifications (name them in the Then panel of a station that uses this):
 * the governed speed is exact between changes (no hunting of the governor);
 * a correction is an instantaneous pause, not a short coast.
 */
import { Emitter, type Unsub } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';

export interface DistributorOptions {
  name?: string;
  /** Equal segments in the divided ring (Baudot's quadruple: 24). */
  segments: number;
  /** Turns a minute of the brush arm (Baudot's standard: 180). */
  rpm: number;
  /** Where the brush is at the start, in turns (0: the start of the first segment). */
  phase?: number;
}

export interface BrushPosition {
  /** Whole turns completed. */
  turn: number;
  /** The segment under the brush, 0-based. */
  segment: number;
  /** How far across that segment, 0–1. */
  frac: number;
  /** The angle in turns, continuous since the start (turn + (segment + frac) / segments). */
  angle: number;
}

interface Waypoint {
  angle: number;
  seq: number;
  fn: () => void;
  label: string;
  dead: boolean;
}

const EPS = 1e-9;

export class Distributor {
  readonly name: string;
  readonly segments: number;
  /** Fires after every change of motion (speed set, a correction), for views and recorders. */
  readonly moved = new Emitter<{ t: Time; reason: 'rpm' | 'retard' }>();
  /** Corrections so far, and when the last one happened. */
  retards = 0;
  lastRetard: Time | null = null;

  private _rpm: number;
  /** turns per µs */
  private w: number;
  /** anchor: angle aA at time tA; the brush moves at w from `start` (later than tA while held). */
  private tA: Time;
  private aA: number;
  private start: Time;
  private waypoints: Waypoint[] = [];
  private seq = 0;
  private pending: EventHandle | null = null;
  private pendingAt: Time | null = null;

  constructor(
    readonly sim: Sim,
    opts: DistributorOptions,
  ) {
    if (!(opts.segments > 0)) throw new Error('a distributor needs at least one segment');
    this.name = opts.name ?? 'distributor';
    this.segments = Math.round(opts.segments);
    this._rpm = Math.max(1e-6, opts.rpm);
    this.w = this._rpm / 60e6;
    this.tA = this.start = sim.now;
    this.aA = opts.phase ?? 0;
  }

  // --- reading -----------------------------------------------------------------------------

  get rpm(): number {
    return this._rpm;
  }

  /** µs per turn at the present speed. */
  get turnTime(): Time {
    return 1 / this.w;
  }

  /** µs for the brush to cross one segment at the present speed. */
  get segmentTime(): Time {
    return 1 / (this.w * this.segments);
  }

  /** Segments a second at the present speed: the signalling rate on the line, in baud. */
  get baud(): number {
    return this.w * this.segments * 1e6;
  }

  /** True while a correction holds the brush back. */
  held(t: Time = this.sim.now): boolean {
    return t < this.start;
  }

  /** The brush angle in turns at time t (now or later), continuous since the start. */
  angle(t: Time = this.sim.now): number {
    return this.aA + this.w * Math.max(0, t - this.start);
  }

  /** Where the brush is: turn, segment, fraction across it. */
  position(t: Time = this.sim.now): BrushPosition {
    return positionOf(this.angle(t), this.segments);
  }

  /** When the brush will reach `angle` (turns); now if it already has. */
  timeOf(angle: number): Time {
    const now = this.sim.now;
    if (angle <= this.angle(now) + EPS) return now;
    return this.start + (angle - this.aA) / this.w;
  }

  /** When the brush next reaches `offset` (0–1) of a segment, and that segment's (turn, index). */
  nextSegmentPoint(offset: number, after: number = this.angle()): { angle: number; turn: number; segment: number } {
    const n = this.segments;
    const k = Math.floor((after - offset / n) * n + EPS) + 1;
    const angle = (k + offset) / n;
    return { angle, turn: Math.floor(k / n), segment: ((k % n) + n) % n };
  }

  /** The next point strictly after `after` at `offset` of one of the listed segments (sorted, 0-based). */
  nextPointAmong(only: readonly number[], offset: number, after: number = this.angle()): { angle: number; turn: number; segment: number } {
    const n = this.segments;
    const t0 = Math.floor(after + EPS) - 1;
    for (let turn = t0; turn <= t0 + 2; turn++) {
      for (const s of only) {
        const angle = turn + (s + offset) / n;
        if (angle > after + EPS) return { angle, turn, segment: s };
      }
    }
    // unreachable for a non-empty list
    return this.nextSegmentPoint(offset, after);
  }

  /** The angle (turns) at which the brush next reaches `offset` of segment `segment`, after `after`. */
  nextAngleOf(segment: number, offset = 0, after: number = this.angle()): number {
    return this.nextPointAmong([((segment % this.segments) + this.segments) % this.segments], offset, after).angle;
  }

  // --- the governor and the corrector --------------------------------------------------------

  /** Set the governed speed (turns a minute) from now on. */
  setRpm(rpm: number): void {
    rpm = Math.max(1e-6, rpm);
    if (rpm === this._rpm) return;
    this.reanchor();
    this._rpm = rpm;
    this.w = rpm / 60e6;
    this.reschedule();
    this.moved.emit({ t: this.sim.now, reason: 'rpm' });
  }

  /** Hold the brush back by `turns` (it pauses for turns / speed): one stroke of the corrector. */
  retard(turns: number): void {
    if (!(turns > 0)) return;
    this.reanchor();
    this.start = Math.max(this.start, this.sim.now) + turns / this.w;
    this.retards++;
    this.lastRetard = this.sim.now;
    this.reschedule();
    this.moved.emit({ t: this.sim.now, reason: 'retard' });
  }

  /** Jump the brush to an angle (turns) at once: setting up a bench, never during working. */
  setPhase(angle: number): void {
    this.tA = this.start = this.sim.now;
    this.aA = angle;
    this.reschedule();
  }

  // --- work hung on the brush -----------------------------------------------------------------

  /** Run `fn` once, when the brush reaches `angle` (turns, absolute). */
  at(angle: number, fn: () => void, label = `${this.name} brush`): Unsub {
    const wp: Waypoint = { angle, seq: this.seq++, fn, label, dead: false };
    this.insert(wp);
    this.reschedule();
    return () => {
      wp.dead = true;
    };
  }

  /**
   * Run `fn(turn, segment)` every time the brush reaches `offset` (0–1) of a
   * segment: 0 as it arrives on the segment, 0.5 in the middle, 0.8 near its end.
   * `only` limits it to some segments (0-based), so idle contacts cost nothing.
   */
  onSegment(offset: number, fn: (turn: number, segment: number) => void, opts: { only?: readonly number[]; label?: string } = {}): Unsub {
    const label = opts.label ?? `${this.name}: segment`;
    const only = opts.only ? [...new Set(opts.only.map((s) => ((Math.round(s) % this.segments) + this.segments) % this.segments))].sort((a, b) => a - b) : null;
    let off: Unsub | null = null;
    let stopped = false;
    const arm = (after: number) => {
      const p = only ? this.nextPointAmong(only, offset, after) : this.nextSegmentPoint(offset, after);
      off = this.at(
        p.angle,
        () => {
          if (stopped) return;
          arm(p.angle);
          fn(p.turn, p.segment);
        },
        label,
      );
    };
    // the first point strictly after now (a hook set exactly on a boundary waits for the next one)
    arm(this.angle());
    return () => {
      stopped = true;
      off?.();
    };
  }

  /** For the Inside card. */
  state(): Record<string, string | number | boolean> {
    const p = this.position();
    return {
      speed: `${round2(this._rpm)} turns a minute`,
      'brush on segment': `${p.segment + 1} of ${this.segments}`,
      turns: p.turn,
      'line rate': `${round2(this.baud)} baud (segments a second)`,
      corrections: this.retards,
      'held by the corrector': this.held(),
    };
  }

  dispose(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
    this.waypoints = [];
    this.moved.clear();
  }

  // --- internals -----------------------------------------------------------------------------------

  private reanchor(): void {
    const now = this.sim.now;
    const a = this.angle(now);
    const hold = this.start > now ? this.start : now;
    this.tA = now;
    this.aA = a;
    this.start = hold;
  }

  private insert(wp: Waypoint): void {
    const list = this.waypoints;
    let i = list.length;
    while (i > 0 && (list[i - 1].angle > wp.angle || (list[i - 1].angle === wp.angle && list[i - 1].seq > wp.seq))) i--;
    list.splice(i, 0, wp);
  }

  private reschedule(): void {
    while (this.waypoints.length && this.waypoints[0].dead) this.waypoints.shift();
    const first = this.waypoints[0];
    if (!first) {
      this.sim.cancel(this.pending);
      this.pending = null;
      this.pendingAt = null;
      return;
    }
    const t = this.timeOf(first.angle);
    if (this.pending && this.pendingAt === t) return;
    this.sim.cancel(this.pending);
    this.pendingAt = t;
    this.pending = this.sim.at(t, () => this.fire(), first.label);
  }

  private fire(): void {
    this.pending = null;
    this.pendingAt = null;
    const a = this.angle() + EPS;
    // run every waypoint reached, in order of angle; callbacks may add new ones (later angles)
    for (let guard = 0; guard < 10_000; guard++) {
      while (this.waypoints.length && this.waypoints[0].dead) this.waypoints.shift();
      const wp = this.waypoints[0];
      if (!wp || wp.angle > a) break;
      this.waypoints.shift();
      wp.fn();
    }
    this.reschedule();
  }
}

export function createDistributor(sim: Sim, opts: DistributorOptions): Distributor {
  return new Distributor(sim, opts);
}

/** Turn, segment and fraction for an angle in turns. */
export function positionOf(angle: number, segments: number): BrushPosition {
  const turn = Math.floor(angle + EPS);
  const within = (angle - turn) * segments;
  const segment = Math.min(segments - 1, Math.max(0, Math.floor(within + EPS)));
  const frac = Math.min(1, Math.max(0, within - segment));
  return { turn, segment, frac, angle };
}

/**
 * How far brush `b` is ahead of brush `a`, in segments, wrapped to
 * (−segments/2, segments/2]: the phase error between two distributors.
 */
export function phaseLead(a: Distributor, b: Distributor, t?: Time): number {
  const n = a.segments;
  let d = (b.angle(t) - a.angle(t)) * n;
  d -= Math.round(d / n) * n;
  if (d <= -n / 2) d += n;
  return d;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
