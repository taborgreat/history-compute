/**
 * A cathode-ray tube's face, headless: what the beam has drawn on it. Two
 * modes, one part:
 *
 *  - 'raster': rows of digits written by a beam sweeping each row in turn, the
 *    way the Manchester machines stored and showed bits (a Williams tube or its
 *    monitor). Dot-dash coding: a dot is 0, a short dash is 1; digit 0 is at
 *    the LEFT (the first in time). A source supplies the bits, how much charge
 *    each row still has, which row is being touched now, and which to brighten
 *    (the "action line").
 *  - 'points': spots plotted one at a time at (x, y), fading with the
 *    phosphor's persistence: the point-plotting display of Whirlwind and SAGE
 *    (G1), the PDP-1's Type 30 (G2) and Sketchpad (I2). Plot from the model on
 *    the sim clock; the view draws what is still glowing at sim.now.
 *
 *   const face = new CrtFace(sim, { mode: 'raster' });
 *   face.raster = { rows: 32, cols: 32, bit: (r, c) => …, level: (r) => …, beam: () => …, bright: () => 5 };
 *   face.plot(0.2, -0.5);   // points mode
 *   face.plotted.on((p) => …);   // every spot as the beam plots it (a light pen listens here)
 *
 * Face units: x and y from −1 to 1, y up; ±1 is CRT_FACE_UNIT (0.46) of the
 * face's diameter from its middle, so the whole square fits inside the round
 * face. The view converts them (uvToFace, faceToCanvas, faceToWorld).
 *
 * Phosphors (phosphor.ts): `phosphor: 'P7'` gives the face that screen's
 * afterglow time when `persistenceUs` is not given; the view takes its flash
 * and afterglow colours.
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { PHOSPHORS, type PhosphorId } from './phosphor';

/** Face units: ±1 reaches this fraction of the face's diameter from its middle. */
export const CRT_FACE_UNIT = 0.46;

export type CrtMode = 'raster' | 'points';

export interface RasterSource {
  rows: number;
  cols: number;
  /** The digit at row r, column c (c = 0 at the left: the first digit swept). */
  bit(r: number, c: number): boolean;
  /** How strong row r's spots are, 0–1 (charge left, or 1). */
  level?(r: number): number;
  /** The row under the beam now, and whether it is an action (read or written) rather than a refresh. */
  beam?(): { row: number; action: boolean; col?: number } | null;
  /** A row to brighten (the action line on the Baby's monitor), or null. */
  bright?(): number | null;
  /** Rows to mark in a second colour (the program counter's line, a word being waited for). */
  marks?(): { row: number; color: string; label?: string }[];
  /** A gap after these columns (the Ferranti monitor shows two 20-digit lines side by side). */
  splitAfter?: number[];
}

export interface CrtPoint {
  x: number;
  y: number;
  t: Time;
  intensity: number;
}

export interface CrtOptions {
  mode?: CrtMode;
  /** Points mode: how long a spot glows, µs: the time constant of its exponential fade (default 1.5 s, or the phosphor's). */
  persistenceUs?: Time;
  /** Points kept (oldest dropped first). */
  maxPoints?: number;
  /** The screen's phosphor: its afterglow time is the persistence when `persistenceUs` is not given. */
  phosphor?: PhosphorId;
}

export class CrtFace {
  mode: CrtMode;
  raster: RasterSource | null = null;
  persistenceUs: Time;
  /** The phosphor named when the face was made, if any (a view may take its colours from it). */
  readonly phosphor: PhosphorId | null;
  /** Points mode: the spots plotted, oldest first (a ring of `maxPoints`). */
  readonly points: CrtPoint[] = [];
  /** Fires for every spot the beam plots, once it is on the face: what a light pen's photocell watches. */
  readonly plotted = new Emitter<CrtPoint>();
  private readonly maxPoints: number;
  /** The tube is off: nothing glows. */
  dark = false;
  /** Bumped when something drawn changed outside the sim clock. */
  version = 0;

  constructor(
    readonly sim: Sim,
    opts: CrtOptions = {},
  ) {
    this.mode = opts.mode ?? 'raster';
    this.phosphor = opts.phosphor ?? null;
    this.persistenceUs = opts.persistenceUs ?? (opts.phosphor ? PHOSPHORS[opts.phosphor].persistenceUs : 1_500_000);
    this.maxPoints = opts.maxPoints ?? 4096;
  }

  /** Points mode: the beam plots a spot at (x, y), each from −1 to 1. */
  plot(x: number, y: number, intensity = 1): void {
    const p: CrtPoint = { x, y, t: this.sim.now, intensity };
    this.points.push(p);
    if (this.points.length > this.maxPoints * 2) this.points.splice(0, this.points.length - this.maxPoints);
    this.version++;
    if (this.plotted.size) this.plotted.emit(p);
  }

  /**
   * Every spot still glowing at time t, newest first, with its brightness and
   * age, without making a list: for painters that draw thousands a frame.
   * Return false from `fn` to stop.
   */
  forEachGlowing(fn: (x: number, y: number, b: number, age: Time) => void | boolean, t: Time = this.sim.now): void {
    const tau = this.persistenceUs;
    for (let i = this.points.length - 1; i >= 0; i--) {
      const p = this.points[i];
      const age = t - p.t;
      if (age < 0) continue;
      if (age > tau * 3) break;
      if (fn(p.x, p.y, p.intensity * Math.exp(-age / tau), age) === false) break;
    }
  }

  /** Points still glowing at time t, with their brightness (exponential fade over the persistence). */
  glowing(t: Time = this.sim.now): { x: number; y: number; b: number }[] {
    const out: { x: number; y: number; b: number }[] = [];
    for (let i = this.points.length - 1; i >= 0; i--) {
      const p = this.points[i];
      const age = t - p.t;
      if (age < 0) continue;
      if (age > this.persistenceUs * 3) break;
      out.push({ x: p.x, y: p.y, b: p.intensity * Math.exp(-age / this.persistenceUs) });
    }
    return out;
  }

  clear(): void {
    this.points.length = 0;
    this.version++;
  }
}
