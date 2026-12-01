/**
 * The slide rule (born at M7), headless. Numbers are marked at distances
 * proportional to their logarithms, so sliding one scale along another adds
 * two lengths, which adds two logarithms: it multiplies.
 *
 *   const r = new SlideRule(sim, { length: 0.25 });
 *   r.setSlide(r.indexOver(4.738, 'right'), ms(800));  // C's right index over 4.738 on D
 *   r.setCursor(r.xOf('C', 2.915, r.slide.target), ms(600));
 *   r.read('D')   // → { shown: '1.381', … }: about three figures, as a person reads it
 *
 * Lengths are metres along the rule, measured from the left index (the 1) of
 * the fixed scales. The slide's offset is how far its left index sits to the
 * right of the stock's. A person reads a scale under the cursor's hairline to
 * a fraction of its smallest division (default a fifth): that, not the
 * arithmetic, sets the precision, about three significant figures on a rule
 * of 25 cm.
 *
 * Scales (Mannheim's names): D and C one decade over the length, A and B two
 * decades (squares), CI C inverted (reciprocals), K three decades (cubes),
 * L the logarithm itself, evenly divided.
 */
import { Motion } from '../../core/motion';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';

export type ScaleId = 'A' | 'B' | 'C' | 'D' | 'CI' | 'K' | 'L';

export interface ScaleDef {
  id: ScaleId;
  /** Decades over the length (L: 1, read as 0–1). */
  decades: number;
  /** On the moving slide (B, C, CI), or the fixed stock (A, D, K, L). */
  onSlide: boolean;
  inverted?: boolean;
  /** L is divided evenly: its value is the fraction itself. */
  linear?: boolean;
  label: string;
}

export const SCALES: Record<ScaleId, ScaleDef> = {
  A: { id: 'A', decades: 2, onSlide: false, label: 'A: squares, two decades (stock)' },
  B: { id: 'B', decades: 2, onSlide: true, label: 'B: squares, two decades (slide)' },
  C: { id: 'C', decades: 1, onSlide: true, label: 'C: one decade (slide)' },
  D: { id: 'D', decades: 1, onSlide: false, label: 'D: one decade (stock)' },
  CI: { id: 'CI', decades: 1, onSlide: true, inverted: true, label: 'CI: C inverted, reciprocals (slide)' },
  K: { id: 'K', decades: 3, onSlide: false, label: 'K: cubes, three decades (stock)' },
  L: { id: 'L', decades: 1, onSlide: false, linear: true, label: 'L: the logarithm itself, evenly divided (stock)' },
};

export interface SlideRuleOptions {
  /** Length of the scales, m. Default 0.25: the common "10-inch" rule. */
  length?: number;
  /** Which scales it carries, top to bottom. Default A, B, CI, C, D, K, L... see DEFAULT_SCALES. */
  scales?: ScaleId[];
  /** The eye divides the smallest division into this many parts. Default 5. */
  divide?: number;
}

export const DEFAULT_SCALES: ScaleId[] = ['K', 'A', 'B', 'CI', 'C', 'D', 'L'];

export interface Reading {
  scale: ScaleId;
  /** What the hairline really points to. */
  exact: number;
  /** What a person reads there. */
  value: number;
  shown: string;
  /** The smallest graduation at that point, and the reading step (a fraction of it). */
  division: number;
  step: number;
}

/** Spacing (m) below which the maker would not cut finer divisions. Gives the standard graduations of a 25 cm rule. */
const MIN_SPACING = 0.0008;
const STEPS = [1, 2, 5];

export class SlideRule {
  readonly length: number;
  readonly scales: ScaleId[];
  readonly divide: number;
  /** The slide's offset, m (its left index to the right of the stock's). */
  readonly slide: Motion;
  /** The cursor's hairline, m from the stock's left index. */
  readonly cursor: Motion;

  constructor(
    readonly sim: Sim,
    opts: SlideRuleOptions = {},
  ) {
    this.length = opts.length ?? 0.25;
    this.scales = opts.scales ?? DEFAULT_SCALES;
    this.divide = opts.divide ?? 5;
    this.slide = new Motion(sim, 0);
    this.cursor = new Motion(sim, 0);
  }

  /** Where value v sits along a scale, as a fraction of the length (0 at the left index). */
  static frac(scale: ScaleId, v: number): number {
    const s = SCALES[scale];
    if (s.linear) return v;
    const f = Math.log10(v) / s.decades;
    return s.inverted ? 1 - f : f;
  }

  /** The value at a fraction along a scale. */
  static valueAtFrac(scale: ScaleId, f: number): number {
    const s = SCALES[scale];
    if (s.linear) return f;
    return 10 ** ((s.inverted ? 1 - f : f) * s.decades);
  }

  /** x (m from the stock's left index) of value v on a scale, with the slide at `slide`. */
  xOf(scale: ScaleId, v: number, slide = this.slide.at()): number {
    return SlideRule.frac(scale, v) * this.length + (SCALES[scale].onSlide ? slide : 0);
  }

  /** The value at x on a scale (may lie off its ends). */
  valueAt(scale: ScaleId, x: number, slide = this.slide.at()): number {
    return SlideRule.valueAtFrac(scale, (x - (SCALES[scale].onSlide ? slide : 0)) / this.length);
  }

  /** True if x falls on the scale's printed length. */
  onScale(scale: ScaleId, x: number, slide = this.slide.at()): boolean {
    const f = (x - (SCALES[scale].onSlide ? slide : 0)) / this.length;
    return f >= -1e-9 && f <= 1 + 1e-9;
  }

  /**
   * The smallest graduation interval at value v on a scale: the finest 1, 2 or 5
   * step whose marks stand at least 0.8 mm apart where its stretch begins (1–2,
   * 2–4, 4–10 on C and D; 1–2, 2–5, 5–10 on A, B and K, in each decade).
   */
  graduation(scale: ScaleId, v: number): number {
    const s = SCALES[scale];
    const len = this.length / s.decades; // one decade's length
    if (s.linear) return this.pick((dv) => this.length * dv, 1);
    const dec = 10 ** Math.floor(Math.log10(v) + 1e-12);
    const m = v / dec; // 1 ≤ m < 10
    const breaks = s.decades === 1 ? [1, 2, 4, 10] : [1, 2, 5, 10];
    let start = 1;
    for (let i = 0; i < breaks.length - 1; i++) if (m >= breaks[i]) start = breaks[i];
    // spacing of a step dv (in the decade's units) at the stretch's start
    const g = this.pick((dv) => (len * dv) / (start * Math.LN10), 1);
    return g * dec;
  }

  private pick(spacing: (dv: number) => number, unit: number): number {
    for (let e = -4; e <= 1; e++)
      for (const k of STEPS) {
        const dv = k * 10 ** e * unit;
        if (spacing(dv) >= MIN_SPACING) return dv;
      }
    return unit;
  }

  /** Read a scale under the cursor (or at x) the way a person does: to a fraction of the local smallest division. */
  read(scale: ScaleId, x = this.cursor.at(), slide = this.slide.at()): Reading {
    const exact = this.valueAt(scale, x, slide);
    const division = this.graduation(scale, Math.max(exact, 1e-9));
    const step = division / this.divide;
    const value = Math.round(exact / step) * step;
    const decimals = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
    return { scale, exact, value, shown: value.toFixed(decimals), division, step };
  }

  /** The slide offset that puts C's left (or right) index over v on D. */
  indexOver(v: number, which: 'left' | 'right' = 'left'): number {
    const x = this.xOf('D', v, 0);
    return which === 'left' ? x : x - this.length;
  }

  setSlide(offset: number, duration: Time): void {
    this.slide.go(offset, duration, 'inOut');
  }

  setCursor(x: number, duration: Time): void {
    this.cursor.go(Math.max(-0.01, Math.min(this.length + 0.01, x)), duration, 'inOut');
  }

  /** For the Inside card. */
  state(): Record<string, string> {
    const c = this.read('C');
    const d = this.read('D');
    return {
      length: `${Math.round(this.length * 1000)} mm`,
      'slide: C index over D': this.read('D', this.slide.at() >= 0 ? this.slide.at() : this.slide.at() + this.length).shown,
      'cursor on D': this.onScale('D', this.cursor.at()) ? d.shown : 'off the scale',
      'cursor on C': this.onScale('C', this.cursor.at()) ? c.shown : 'off the slide',
      'smallest division at the cursor (D)': String(+d.division.toPrecision(3)),
    };
  }
}

/** Normalize a positive number to [1, 10) and its power of ten: 4738.2 → { m: 4.7382, e: 3 }. */
export function normalize(v: number): { m: number; e: number } {
  const e = Math.floor(Math.log10(v) + 1e-12);
  return { m: v / 10 ** e, e };
}
