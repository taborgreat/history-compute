/**
 * The TX-2's scope as Sketchpad drove it (TR 296, ch. IV and V), on the sim
 * clock, plotting spots on a CrtFace in 'points' mode with the light-pen part
 * watching it.
 *
 *  - The DISPLAY FILE: every spot of the drawing in a table, one word each:
 *    20 bits of coordinates (10 a side: a 1024 × 1024 raster on a 7 × 7 inch
 *    area) and 16 bits giving the address of the thing that put the spot
 *    there. The display program shows them one after another, 20 µs a spot,
 *    over and over: a big drawing takes longer to go round, and flickers.
 *    Interlace shows every eighth spot each pass; twinkle shuffles the file.
 *  - PEN TRACKING: about 100 times a second, for 1 ms, the program shows a
 *    cross of spots round where it thinks the pen is. The pen sees some of
 *    them; the middle of what it saw on each arm is where the pen is now. If
 *    it sees none, tracking is lost: Sketchpad's termination signal (lift the
 *    pen away quickly, a "flick").
 *  - The pen also sees the drawing's own spots as they are shown. Its pulse
 *    comes while the computer is still at that spot, so the spot's tag says
 *    what the pen is aimed at.
 *
 * Page coordinates: −1..1 across the 7-inch square (3.5 inches a unit).
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import type { CrtFace } from '../../parts/crt';
import type { LightPen, PenHit } from '../../parts/light-pen';
import type { Thing } from './sketch';

/** The display program's time per spot (the scope itself could do about 100,000 a second). */
export const SPOT_US: Time = 20;
/** The tracking cross: shown every 10 ms, taking 1 ms. */
export const TRACK_EVERY: Time = 10_000;
export const TRACK_US: Time = 1_000;
/** Spots shown per batch of the display program (one sim event; spots near the pen get their own). */
const CHUNK = 50;
/** Inches per page unit (the 7-inch square is −1..1). */
export const INCH = 2 / 7;
/** Spot spacing along lines and circles, page units (about a fiftieth of an inch). */
export const SPOT_STEP = INCH / 48;
/** The light pen sees a patch half an inch across. */
export const PEN_FIELD_RADIUS = INCH / 4;
/** Sketchpad ignores a seen part farther than this from the pen's centre. */
export const AIM_RADIUS = INCH / 8;

export type SpotTag = Thing | { kind: 'cross'; arm: 'x' | 'y'; off: number } | { kind: 'pseudo' } | { kind: 'mark'; id: number };

/** One spot of the display file. */
export interface Spot {
  x: number;
  y: number;
  tag: SpotTag;
}

interface Segment {
  t0: Time;
  spots: Spot[];
  cross: boolean;
}

export interface Seen {
  tag: SpotTag;
  x: number;
  y: number;
  t: Time;
}

export class Scope {
  /** The display file. */
  file: Spot[] = [];
  /** Where the display program is in the file. */
  pos = 0;
  /** Passes through the whole file, and how long the last one took (µs). */
  cycles = 0;
  lastCycleUs = 0;
  interlace = false;
  /** Where the tracking program thinks the pen is (page units), or null: not tracking. */
  tracking: { x: number; y: number } | null = null;
  /** Things the pen saw in the last full pass, with where. */
  seenLastCycle: Seen[] = [];
  readonly lost = new Emitter<{ t: Time }>();
  readonly tracked = new Emitter<{ x: number; y: number; t: Time }>();
  readonly cycled = new Emitter<{ t: Time; us: number; spots: number }>();
  private seenNow: Seen[] = [];
  private crossSeen: { arm: 'x' | 'y'; off: number }[] = [];
  private cycleStart: Time = 0;
  private interlacePhase = 0;
  private nextTrack: Time = 0;
  private readonly segments: Segment[] = [];
  private timer: EventHandle | null = null;
  private readonly timed = new Set<EventHandle>();
  private readonly offs: (() => void)[] = [];
  private stopped = false;

  constructor(
    readonly sim: Sim,
    readonly face: CrtFace,
    readonly pen: LightPen<SpotTag>,
    /** Face units per page unit (the 7-inch square on the tube). */
    readonly k: number,
    private readonly wireX: WireTrack | null = null,
    private readonly wireY: WireTrack | null = null,
    private readonly wireWhat: WireTrack | null = null,
  ) {
    this.offs.push(pen.watch(face, (t) => this.at(t)));
    this.offs.push(pen.hit.on((h) => this.onHit(h)));
    this.timer = sim.after(0, () => this.step(), 'the display program starts');
  }

  /** What the display was showing at time t: the tag of that spot (from the display file's 16 address bits). */
  at(t: Time): SpotTag | null {
    for (let i = this.segments.length - 1; i >= 0; i--) {
      const s = this.segments[i];
      if (t >= s.t0) {
        const k = Math.floor((t - s.t0) / SPOT_US);
        return k < s.spots.length ? s.spots[k].tag : null;
      }
    }
    return null;
  }

  /** Start (or move) tracking at a page point: "inking up". */
  inkUp(x: number, y: number): void {
    this.tracking = { x, y };
    this.crossSeen = [];
    if (this.nextTrack < this.sim.now) this.nextTrack = this.sim.now;
  }

  stopTracking(): void {
    this.tracking = null;
  }

  /** A full pass through the display file, at 20 µs a spot (the flicker period). */
  cycleUs(): number {
    return (this.interlace ? Math.ceil(this.file.length / 8) : this.file.length) * SPOT_US;
  }

  private step(): void {
    this.timer = null;
    if (this.stopped) return;
    const now = this.sim.now;
    if (this.tracking && now >= this.nextTrack) {
      this.showCross(now);
      this.nextTrack = now + TRACK_EVERY;
      this.timer = this.sim.at(now + TRACK_US, () => this.endCross(), 'the tracking program reads the cross');
      return;
    }
    // the next batch of the display file
    const n = this.file.length;
    if (!n) {
      this.finishCycle(now);
      this.timer = this.sim.at(this.tracking ? Math.max(now + 100, this.nextTrack) : now + TRACK_EVERY, () => this.step(), 'the display program idles');
      return;
    }
    const spots: Spot[] = [];
    while (spots.length < CHUNK) {
      if (this.pos >= n) {
        this.pos = 0;
        if (this.interlace) {
          this.interlacePhase = (this.interlacePhase + 1) % 8;
          if (this.interlacePhase === 0) this.finishCycle(now + spots.length * SPOT_US);
        } else this.finishCycle(now + spots.length * SPOT_US);
        if (this.interlace) this.pos = this.interlacePhase;
        if (spots.length) break;
      }
      spots.push(this.file[this.pos]);
      this.pos += this.interlace ? 8 : 1;
    }
    this.show(now, spots, false);
    // the batch runs to its end; the tracking cross comes after it when it is due
    this.timer = this.sim.at(now + spots.length * SPOT_US, () => this.step(), 'the display program shows the next spots');
  }

  /** Plot a run of spots from t0, 20 µs apart: those the pen could see at their own instants, the rest at once. */
  private show(t0: Time, spots: Spot[], cross: boolean): void {
    this.segments.push({ t0, spots, cross });
    if (this.segments.length > 40) this.segments.splice(0, this.segments.length - 40);
    const aim = this.pen.aim;
    const near = this.pen.aperture * 1.6;
    spots.forEach((s, i) => {
      const fx = s.x * this.k;
      const fy = s.y * this.k;
      const t = t0 + i * SPOT_US;
      this.wireX?.push(fx, t);
      this.wireY?.push(fy, t);
      if (aim && Math.abs(fx - aim.x) < near && Math.abs(fy - aim.y) < near) {
        if (t <= this.sim.now) this.face.plot(fx, fy);
        else {
          const h: EventHandle = this.sim.at(
            t,
            () => {
              this.timed.delete(h);
              this.face.plot(fx, fy);
            },
            'a spot near the light pen',
          );
          this.timed.add(h);
        }
      } else this.face.plot(fx, fy);
    });
    if (this.wireWhat && spots.length) {
      let i0 = 0;
      for (let i = 1; i <= spots.length; i++) {
        if (i === spots.length || tagKey(spots[i].tag) !== tagKey(spots[i0].tag)) {
          this.wireWhat.mark(t0 + i0 * SPOT_US, t0 + i * SPOT_US, tagLabel(spots[i0].tag), 1);
          i0 = i;
        }
      }
    }
  }

  private finishCycle(t: Time): void {
    this.lastCycleUs = t - this.cycleStart;
    this.cycleStart = t;
    this.cycles++;
    this.seenLastCycle = this.seenNow;
    this.seenNow = [];
    this.cycled.emit({ t, us: this.lastCycleUs, spots: this.file.length });
  }

  /** The tracking cross: two arms of spots through the pen's last known place. */
  private showCross(t0: Time): void {
    const c = this.tracking!;
    const step = PEN_FIELD_RADIUS / 5;
    const spots: Spot[] = [];
    for (let i = -12; i <= 12; i++) {
      if (i === 0) continue;
      spots.push({ x: c.x + i * step, y: c.y, tag: { kind: 'cross', arm: 'x', off: i * step } });
      spots.push({ x: c.x, y: c.y + i * step, tag: { kind: 'cross', arm: 'y', off: i * step } });
    }
    this.crossSeen = [];
    this.show(t0, spots, true);
  }

  /** What the pen saw of the cross: the middle of the seen part of each arm is where the pen is. */
  private endCross(): void {
    const c = this.tracking;
    if (c) {
      const xs = this.crossSeen.filter((s) => s.arm === 'x').map((s) => s.off);
      const ys = this.crossSeen.filter((s) => s.arm === 'y').map((s) => s.off);
      if (!xs.length && !ys.length) {
        this.tracking = null;
        this.lost.emit({ t: this.sim.now });
      } else {
        if (xs.length) c.x += (Math.min(...xs) + Math.max(...xs)) / 2;
        if (ys.length) c.y += (Math.min(...ys) + Math.max(...ys)) / 2;
        this.tracked.emit({ x: c.x, y: c.y, t: this.sim.now });
      }
    }
    this.step();
  }

  private onHit(h: PenHit<SpotTag>): void {
    const tag = h.item;
    if (!tag) return;
    if (tag.kind === 'cross') {
      this.crossSeen.push({ arm: tag.arm, off: tag.off });
      return;
    }
    this.seenNow.push({ tag, x: h.x / this.k, y: h.y / this.k, t: h.t });
  }

  dispose(): void {
    this.stopped = true;
    this.sim.cancel(this.timer);
    for (const h of this.timed) this.sim.cancel(h);
    for (const off of this.offs) off();
    this.lost.clear();
    this.tracked.clear();
    this.cycled.clear();
  }
}

export function tagKey(t: SpotTag): string {
  return t.kind === 'cross' ? 'cross' : t.kind === 'pseudo' ? 'pseudo' : `${t.kind}:${t.id}`;
}

export function tagLabel(t: SpotTag): string {
  switch (t.kind) {
    case 'cross':
      return 'tracking cross';
    case 'pseudo':
      return 'pen dot';
    case 'mark':
      return `constraint ${t.id}`;
    default:
      return `${t.kind} ${t.id}`;
  }
}
