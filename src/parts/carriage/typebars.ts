/**
 * The typebar basket: a ring (or an arc) of typebars, each pivoted at its
 * outer end, all swinging up to strike ONE printing point under (or in front
 * of) the platen. Born at A3b with the 1874 Sholes & Glidden's upstrike ring;
 * A5's page teleprinter uses the same part as a front-strike segment.
 * Headless, on the sim clock.
 *
 * The rule (Inside card): a key swings its bar up; the type head reaches the
 * printing point and prints through the ribbon; gravity (or a spring) brings
 * it back. Bars converge on one point, so two bars in the air at once can
 * meet: neighbours in the basket travel side by side all the way and catch
 * each other easily, bars from across the ring only meet right at the top.
 * When they meet they TANGLE: both stick near the printing point, nothing
 * more prints, and someone has to reach in and pull them apart.
 *
 * Collisions are geometric: every bar's type head follows its swing in 3D;
 * two heads closer than `headClearance` have touched. The basket schedules
 * the first touch among the bars in the air and recomputes whenever a bar
 * starts, jams or is cleared.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';

export type Vec3 = [number, number, number];

export interface BasketGeometry {
  /** 'ring': upstrike, pivots all round a circle, bars hanging down at rest (Sholes & Glidden). 'segment': front strike, pivots on an arc in front of the platen, bars lying back at rest (page teleprinters). */
  kind: 'ring' | 'segment';
  /** Radius of the circle the pivots stand on, m. */
  radius: number;
  /** Height of the printing point above the pivots, m. */
  height: number;
  /** For a segment: the arc the pivots cover, degrees, centred on the front (toward the operator). */
  arcDeg: number;
  /** Two type heads closer than this have touched, m. */
  headClearance: number;
}

export interface BasketTiming {
  /** From the key's push to the head at the printing point, µs. */
  riseUs: Time;
  /** Held against the platen, µs. */
  dwellUs: Time;
  /** Back to rest, µs (gravity on an upstrike, a spring on a front strike). */
  fallUs: Time;
}

export interface BasketSpec {
  /** What each bar carries, in basket order (slot 0 first, going round). */
  slots: readonly string[];
  geometry: BasketGeometry;
  timing: BasketTiming;
  /** Plan angle of slot 0, degrees: 0 is the front (toward the operator), 180 the back. Slots go round counterclockwise seen from above. */
  firstSlotDeg?: number;
}

export type BarState = 'rest' | 'rising' | 'at-platen' | 'falling' | 'tangled';

export interface Typebar {
  slot: number;
  char: string;
  /** Plan angle of the pivot, radians (0 = front, +z). */
  theta: number;
  pivot: Vec3;
}

interface Plan {
  /** Start of the swing, the swing fraction then, and when the head reaches the platen. */
  t0: Time;
  p0: number;
  tTop: Time;
  tFall: Time;
  tRest: Time;
  /** Stuck at this fraction (tangled), or null. */
  stuck: number | null;
}

/**
 * The 1874 Sholes & Glidden basket, slot by slot from the back (T) going round
 * to the left: Yasuoka & Yasuoka, "On the Prehistory of QWERTY" (2011), Fig. 11
 * (the typebar basket, top view, labelled from surviving machines). Forty-four
 * bars evenly round a full circle; their Table 1 of distances between bars for
 * common pairs (TH 180°, ER 16°, AS 25°, ET 33° …) matches this order exactly.
 */
export const SHOLES_GLIDDEN_BASKET: readonly string[] = [
  'T', '6', 'R', '5', 'E', '4', '3', 'W', '2', 'Q', 'A', '⋮', '&', 'S', 'Z', 'C', 'D', 'X', 'F', 'V', 'G', 'B',
  'H', 'N', 'J', '?', 'K', ';', 'L', '.', 'M', "'", '-', ':', 'P', ',', 'O', '_', 'I', '9', 'U', '8', 'Y', '7',
];

/** Sholes & Glidden figures: the ring and the clearance from the drawings' proportions, the times ASSUMED (no period figure found). */
export const SHOLES_GLIDDEN_TYPEBARS: Omit<BasketSpec, 'slots'> = {
  geometry: { kind: 'ring', radius: 0.075, height: 0.05, arcDeg: 360, headClearance: 0.004 },
  timing: { riseUs: ms(30), dwellUs: ms(4), fallUs: ms(70) },
  firstSlotDeg: 180,
};

/** A page teleprinter's front-strike segment (bar order and times assumed). */
export const TELEPRINTER_TYPEBARS: Omit<BasketSpec, 'slots'> = {
  geometry: { kind: 'segment', radius: 0.07, height: 0.03, arcDeg: 110, headClearance: 0.003 },
  timing: { riseUs: ms(22), dwellUs: ms(3), fallUs: ms(35) },
};

const STEP = 250; // µs between collision checks along a swing

export class TypebarBasket {
  readonly partId = 'typebars';
  readonly bars: Typebar[];
  /** A head reached the printing point (and printed, unless tangled). */
  readonly struck = new Emitter<{ bar: Typebar; t: Time }>();
  /** Two heads met in the air. */
  readonly tangled = new Emitter<{ a: Typebar; b: Typebar; t: Time }>();
  /** The bars pulled apart and let fall. */
  readonly cleared = new Emitter<{ t: Time }>();
  swings = 0;
  tangles = 0;
  /** The bars stuck together now, if any. */
  jam: { a: Typebar; b: Typebar; t: Time } | null = null;

  private readonly plans = new Map<number, Plan>();
  private readonly strikeEvents = new Map<number, EventHandle>();
  private nextClash: EventHandle | null = null;
  /** Pairs pulled apart by hand: they fall back side by side and are not judged against each other again until one is at rest. */
  private readonly apart = new Set<string>();
  private readonly bySlot: Typebar[];
  private readonly byChar = new Map<string, Typebar>();
  private readonly L: number;
  private readonly phiTop: number;
  private readonly phiRest: number;

  constructor(
    private readonly sim: Sim,
    readonly spec: BasketSpec,
  ) {
    const g = spec.geometry;
    const n = spec.slots.length;
    this.L = Math.hypot(g.radius, g.height);
    this.phiTop = Math.atan2(g.height, g.radius);
    // at rest: a ring's bars hang straight down; a segment's lie back, away from the platen, a little below level
    this.phiRest = g.kind === 'ring' ? -Math.PI / 2 : Math.PI + (15 * Math.PI) / 180;
    const first = ((spec.firstSlotDeg ?? (g.kind === 'ring' ? 180 : 0)) * Math.PI) / 180;
    this.bars = spec.slots.map((char, slot) => {
      const theta =
        g.kind === 'ring'
          ? first + (slot * 2 * Math.PI) / n
          : first - ((g.arcDeg * Math.PI) / 180) * (n === 1 ? 0 : slot / (n - 1) - 0.5);
      const pivot: Vec3 = [g.radius * Math.sin(theta), 0, g.radius * Math.cos(theta)];
      return { slot, char, theta, pivot };
    });
    this.bySlot = this.bars;
    for (const b of this.bars) if (!this.byChar.has(b.char)) this.byChar.set(b.char, b);
  }

  /** The bar that carries `ch` (or by slot number). */
  bar(ch: string | number): Typebar | undefined {
    return typeof ch === 'number' ? this.bySlot[ch] : this.byChar.get(ch);
  }

  /** How many slots apart two bars are, going the short way round (a ring) or along the arc. */
  slotDistance(a: string | number, b: string | number): number {
    const x = this.bar(a);
    const y = this.bar(b);
    if (!x || !y) return NaN;
    const d = Math.abs(x.slot - y.slot);
    return this.spec.geometry.kind === 'ring' ? Math.min(d, this.bars.length - d) : d;
  }

  /** Degrees between two bars round the basket. */
  angleBetween(a: string | number, b: string | number): number {
    const d = this.slotDistance(a, b);
    return this.spec.geometry.kind === 'ring' ? (d * 360) / this.bars.length : (d * this.spec.geometry.arcDeg) / Math.max(1, this.bars.length - 1);
  }

  state(bar: Typebar, t: Time = this.sim.now): BarState {
    const p = this.plans.get(bar.slot);
    if (!p) return 'rest';
    if (p.stuck !== null) return 'tangled';
    if (t < p.tTop) return 'rising';
    if (t < p.tFall) return 'at-platen';
    if (t < p.tRest) return 'falling';
    return 'rest';
  }

  /** How far through its swing a bar is at t: 0 at rest, 1 at the printing point. */
  swingAt(bar: Typebar, t: Time = this.sim.now): number {
    const p = this.plans.get(bar.slot);
    if (!p) return 0;
    if (p.stuck !== null) return p.stuck;
    if (t <= p.t0) return p.p0;
    if (t < p.tTop) {
      const u = (t - p.t0) / (p.tTop - p.t0);
      return p.p0 + (1 - p.p0) * (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
    }
    if (t < p.tFall) return 1;
    if (t < p.tRest) {
      const u = (t - p.tFall) / (p.tRest - p.tFall);
      return 1 - u * u; // falling from rest at the top: gravity
    }
    return 0;
  }

  /** The bar's angle in its own vertical plane, radians (0 level and pointing inward, +π/2 straight up). */
  angleAt(bar: Typebar, t: Time = this.sim.now): number {
    const s = this.swingAt(bar, t);
    return this.phiRest + (this.phiTop - this.phiRest) * s;
  }

  /** Where the bar's type head is at t, metres from the basket's centre at the pivots' height. */
  headAt(bar: Typebar, t: Time = this.sim.now): Vec3 {
    return this.headFor(bar, this.swingAt(bar, t));
  }

  /** The printing point, relative to the basket's centre. */
  get printingPoint(): Vec3 {
    return [0, this.spec.geometry.height, 0];
  }

  /** Bar length (pivot to head), m. */
  get barLength(): number {
    return this.L;
  }

  /** Bars in the air now (or stuck). */
  inFlight(t: Time = this.sim.now): Typebar[] {
    return this.bars.filter((b) => this.state(b, t) !== 'rest');
  }

  /**
   * Swing the bar that carries `ch` (a key went down). Returns it, or null if
   * there is no such bar. A bar already in the air is pushed up again from
   * where it is; a tangled bar can't move.
   */
  swing(ch: string | number): Typebar | null {
    const bar = this.bar(ch);
    if (!bar) return null;
    const now = this.sim.now;
    const prev = this.plans.get(bar.slot);
    if (prev?.stuck !== null && prev?.stuck !== undefined) return bar;
    const { riseUs, dwellUs, fallUs } = this.spec.timing;
    const p0 = this.swingAt(bar, now);
    const tTop = now + riseUs * (1 - p0);
    const plan: Plan = { t0: now, p0, tTop, tFall: tTop + dwellUs, tRest: tTop + dwellUs + fallUs, stuck: null };
    this.plans.set(bar.slot, plan);
    this.swings++;
    this.sim.cancel(this.strikeEvents.get(bar.slot));
    this.strikeEvents.set(
      bar.slot,
      this.sim.at(
        tTop,
        () => {
          this.strikeEvents.delete(bar.slot);
          this.struck.emit({ bar, t: this.sim.now });
        },
        `typebar ${bar.char} strikes`,
      ),
    );
    this.sim.at(plan.tRest, () => this.tidy(bar, plan), `typebar ${bar.char} at rest`);
    this.scheduleClash();
    return bar;
  }

  /** Reach in and pull tangled bars apart: they fall back to rest. Returns false if nothing was stuck. */
  clear(): boolean {
    let any = false;
    const now = this.sim.now;
    const stuck = [...this.plans.entries()].filter(([, p]) => p.stuck !== null).map(([s]) => s);
    for (const a of stuck) for (const b of stuck) if (a < b) this.apart.add(`${a}:${b}`);
    for (const [slot, p] of this.plans) {
      if (p.stuck === null) continue;
      any = true;
      const bar = this.bySlot[slot];
      // fall from where it was stuck: join the gravity curve (1 − u²) at that height
      const tFall = now - this.spec.timing.fallUs * Math.sqrt(Math.max(0, 1 - p.stuck));
      const plan: Plan = { t0: tFall, p0: 1, tTop: tFall, tFall, tRest: tFall + this.spec.timing.fallUs, stuck: null };
      this.plans.set(slot, plan);
      this.sim.at(plan.tRest, () => this.tidy(bar, plan), `typebar ${bar.char} at rest`);
    }
    if (!any) return false;
    this.jam = null;
    this.cleared.emit({ t: now });
    this.scheduleClash();
    return true;
  }

  get isJammed(): boolean {
    return this.jam !== null;
  }

  dispose(): void {
    for (const h of this.strikeEvents.values()) this.sim.cancel(h);
    this.sim.cancel(this.nextClash);
    this.struck.clear();
    this.tangled.clear();
    this.cleared.clear();
  }

  // --- internals ------------------------------------------------------------------------------

  /** Where the type head is at swing fraction s (0 rest, 1 at the printing point). */
  headFor(bar: Typebar, s: number): Vec3 {
    const phi = this.phiRest + (this.phiTop - this.phiRest) * s;
    const inward = Math.cos(phi) * this.L; // toward the centre, in plan
    const up = Math.sin(phi) * this.L;
    const [px, , pz] = bar.pivot;
    const r = Math.hypot(px, pz) || 1;
    return [px - (px / r) * inward, up, pz - (pz / r) * inward];
  }

  private tidy(bar: Typebar, plan: Plan): void {
    if (this.plans.get(bar.slot) !== plan || plan.stuck !== null || this.sim.now < plan.tRest) return;
    this.plans.delete(bar.slot);
    for (const k of [...this.apart]) if (k.split(':').includes(String(bar.slot))) this.apart.delete(k);
  }

  /** Find the first moment two heads in the air touch, and schedule it. */
  private scheduleClash(): void {
    this.sim.cancel(this.nextClash);
    this.nextClash = null;
    const now = this.sim.now;
    const flying = [...this.plans.entries()].filter(([, p]) => p.stuck !== null || p.tRest > now);
    if (flying.length < 2) return;
    let best: { t: Time; a: number; b: number } | null = null;
    const clearance = this.spec.geometry.headClearance;
    for (let i = 0; i < flying.length; i++) {
      for (let j = i + 1; j < flying.length; j++) {
        const [sa, pa] = flying[i];
        const [sb, pb] = flying[j];
        if (pa.stuck !== null && pb.stuck !== null) continue; // already stuck together
        if (this.apart.has(`${Math.min(sa, sb)}:${Math.max(sa, sb)}`)) continue; // just pulled apart by hand
        const end = Math.min(pa.stuck !== null ? Infinity : pa.tRest, pb.stuck !== null ? Infinity : pb.tRest);
        if (!(end > now)) continue;
        const a = this.bySlot[sa];
        const b = this.bySlot[sb];
        for (let t = now; t <= end; t += STEP) {
          if (best && t >= best.t) break;
          const sA = this.swingAt(a, t);
          const sB = this.swingAt(b, t);
          if (sA < 0.04 || sB < 0.04) continue; // a bar at rest in the basket is out of the way
          const ha = this.headFor(a, sA);
          const hb = this.headFor(b, sB);
          if (Math.hypot(ha[0] - hb[0], ha[1] - hb[1], ha[2] - hb[2]) < clearance) {
            best = { t, a: sa, b: sb };
            break;
          }
        }
      }
    }
    if (!best) return;
    const hit = best;
    this.nextClash = this.sim.at(
      hit.t,
      () => {
        this.nextClash = null;
        const t = this.sim.now;
        const a = this.bySlot[hit.a];
        const b = this.bySlot[hit.b];
        for (const bar of [a, b]) {
          const s = this.swingAt(bar, t);
          const p = this.plans.get(bar.slot);
          if (p) p.stuck = s;
          this.sim.cancel(this.strikeEvents.get(bar.slot));
          this.strikeEvents.delete(bar.slot);
        }
        this.tangles++;
        this.jam = { a, b, t };
        this.tangled.emit({ a, b, t });
        this.scheduleClash();
      },
      'typebars tangle',
    );
  }
}

export function createTypebars(sim: Sim, spec: BasketSpec): TypebarBasket {
  return new TypebarBasket(sim, spec);
}
