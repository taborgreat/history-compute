/**
 * The Chappe semaphore (a1, 1794): a REGULATOR, a long beam pivoted at its
 * middle on top of a mast, and at each end of it an INDICATOR, a shorter arm
 * pivoted at the regulator's end. Headless, on the sim clock.
 *
 * How it was worked (Musée des arts et métiers, fiche objet 14583): from the
 * room at the foot of the mast, by a MANIPULATOR joined to the arms by cables
 * and pulleys. The manipulator is a lever (which turns the regulator) carrying
 * two wheels turned by cranks (one for each indicator); "lever and cranks keep
 * the same orientation as the regulator and indicator that belongs to them",
 * so the operator sees, in his hands, the position he is showing the sky.
 *
 * Positions (Holzmann 1995; Dilhac 2001; Code Chappe):
 *  - the regulator: horizontal or vertical when a signal is SHOWN; oblique
 *    (45°) while a signal is being FORMED: left oblique for message signals,
 *    right oblique for service signals;
 *  - each indicator: seven positions 45° apart, measured from the regulator:
 *    folded back onto it (0), or at 45°, 90° or 135° from it on either side.
 *    The eighth, straight out in line with the regulator, was not used: from a
 *    distance it looked like the folded one.
 *  So a shown signal is one of 2 × 7 × 7 = 98 positions (signals.ts numbers them).
 *
 * The geometry used here: the regulator's angle θ (degrees, anticlockwise from
 * horizontal, seen from the front); each indicator's angle φ is measured
 * anticlockwise from its own end's outward direction. Seen from afar the beam
 * has no "front end": a horizontal beam turned through 180° looks the same, its
 * indicators exchanged. So a DISPLAY is described as an observer reads it
 * (orientation, the indicator at the first end, the one at the second end:
 * signals.ts), and the mechanism turns the shortest way to show it (every
 * move between horizontal or vertical and an oblique is a 45° turn).
 *
 * Timing (assumed, no period figure found): turning the regulator 45° takes
 * `regulatorSecPer45`; turning an indicator 45° takes `indicatorSecPer45`;
 * the operator turns the lever and then the two cranks, one in each hand.
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';

/** Regulator positions: horizontal, vertical, oblique left ("\", forming a message signal), oblique right ("/", forming a service signal). */
export type RegPos = 'H' | 'V' | 'OL' | 'OR';

/** An indicator position, 0 = folded onto the regulator, 1–6 = 45°, 90°, 135° on one side, then 135°, 90°, 45° on the other. */
export type Ind = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** What an observer reads: the regulator's orientation, the indicator at its first end and at its second. */
export interface Display {
  reg: RegPos;
  /** The indicator at the regulator's FIRST end: the right end when horizontal, the top when vertical, the upper end when oblique. */
  a: Ind;
  /** The indicator at the other end. */
  b: Ind;
}

/** The orientation of the regulator for each position, degrees (mod 180: the beam looks the same turned end for end). */
export const REG_ORIENT: Record<RegPos, number> = { H: 0, OR: 45, V: 90, OL: 135 };

/** Each indicator position as an angle anticlockwise from its end's outward direction, degrees. 180 is folded; 0 (in line) is never used. */
export const IND_ANGLE: Record<Ind, number> = { 0: 180, 1: 135, 2: 90, 3: 45, 4: 315, 5: 270, 6: 225 };

export const ALL_INDS: readonly Ind[] = [0, 1, 2, 3, 4, 5, 6];

export interface SemaphoreTiming {
  /** Seconds to turn the regulator through 45° with the lever. */
  regulatorSecPer45: number;
  /** Seconds to turn an indicator through 45° with its crank. */
  indicatorSecPer45: number;
}

/** Assumed: the lever swung through 45° in a little under two seconds, a crank wheel through 45° in two-thirds of a second. */
export const CHAPPE_TIMING: SemaphoreTiming = { regulatorSecPer45: 1.8, indicatorSecPer45: 0.65 };

export function sameDisplay(p: Display | null | undefined, q: Display | null | undefined): boolean {
  return !!p && !!q && p.reg === q.reg && p.a === q.a && p.b === q.b;
}

export function isShown(d: Display): boolean {
  return d.reg === 'H' || d.reg === 'V';
}

export function isOblique(d: Display): boolean {
  return d.reg === 'OL' || d.reg === 'OR';
}

/** Normalise an angle to [0, 360). */
export function norm360(a: number): number {
  return ((a % 360) + 360) % 360;
}

/** The signed shortest turn from angle a to angle b, degrees, in (−180, 180]. */
export function shortestTurn(a: number, b: number): number {
  let d = norm360(b - a);
  if (d > 180) d -= 360;
  return d;
}

export class Semaphore {
  /** The regulator's angle θ, degrees anticlockwise from horizontal (continuous: it may run past 360). */
  readonly regulator: Motion;
  /** The indicator at the regulator's end A (the end at θ) and at end B (θ + 180), φ degrees from each end's outward direction. */
  readonly indA: Motion;
  readonly indB: Motion;
  /** Fires when a movement ends and the arms come to rest, with what they show. */
  readonly rested = new Emitter<Display>();
  /** Fires when a movement starts. */
  readonly started = new Emitter<Display>();
  /** Movements made so far. */
  moves = 0;

  private target: Display;
  private restAt: Time;
  private timing: SemaphoreTiming;
  private landing: ReturnType<Sim['after']> | null = null;

  constructor(
    private readonly sim: Sim,
    readonly name: string,
    opts: { initial?: Display; timing?: Partial<SemaphoreTiming> } = {},
  ) {
    this.timing = { ...CHAPPE_TIMING, ...opts.timing };
    this.target = opts.initial ?? { reg: 'V', a: 0, b: 0 };
    const pose = poseFor(0, this.target);
    this.regulator = new Motion(sim, pose.theta);
    this.indA = new Motion(sim, pose.phiA);
    this.indB = new Motion(sim, pose.phiB);
    this.restAt = sim.now;
  }

  /** What the arms show, or are going to show when they stop. */
  get display(): Display {
    return this.target;
  }

  /** Still moving? */
  get moving(): boolean {
    return this.sim.now < this.restAt;
  }

  /** When the current movement ends (or ended). */
  get restsAt(): Time {
    return this.restAt;
  }

  /** What an observer can read now: the display if the arms are at rest, else null. */
  reading(): Display | null {
    return this.moving ? null : this.target;
  }

  setTiming(t: Partial<SemaphoreTiming>): void {
    this.timing = { ...this.timing, ...t };
  }

  get timingNow(): Readonly<SemaphoreTiming> {
    return this.timing;
  }

  /** How long a movement to `d` would take from the present pose, µs. */
  durationTo(d: Display): Time {
    const from = { theta: this.regulator.target, phiA: this.indA.target, phiB: this.indB.target };
    const to = poseFor(from.theta, d);
    return this.durationBetween(from, to);
  }

  /**
   * Work the manipulator to show `d`: the lever first, then both cranks at once.
   * Returns when the arms will come to rest. Starting a new movement while one
   * is under way carries on from wherever the arms are.
   */
  set(d: Display): Time {
    const now = this.sim.now;
    const from = { theta: this.regulator.at(now), phiA: this.indA.at(now), phiB: this.indB.at(now) };
    const to = poseFor(this.regulator.target, d);
    const regT = this.turnTime(Math.abs(to.theta - from.theta), this.timing.regulatorSecPer45);
    const indT = Math.max(this.turnTime(Math.abs(shortestTurn(from.phiA, to.phiA)), this.timing.indicatorSecPer45), this.turnTime(Math.abs(shortestTurn(from.phiB, to.phiB)), this.timing.indicatorSecPer45));
    this.target = { ...d };
    this.moves++;
    // the lever, then the cranks: two motions, one after the other
    this.regulator.go(to.theta, regT, 'inOut');
    this.indA.set(this.indA.at(now));
    this.indB.set(this.indB.at(now));
    const total = regT + indT;
    this.restAt = now + total;
    this.sim.cancel(this.landing);
    this.started.emit(this.target);
    if (indT > 0) {
      this.landing = this.sim.after(
        regT,
        () => {
          this.indA.go(from.phiA + shortestTurn(from.phiA, to.phiA), indT, 'inOut');
          this.indB.go(from.phiB + shortestTurn(from.phiB, to.phiB), indT, 'inOut');
          this.landing = this.sim.after(indT, () => this.land(), `${this.name}: arms at rest`);
        },
        `${this.name}: regulator set, now the cranks`,
      );
    } else {
      this.landing = this.sim.after(total, () => this.land(), `${this.name}: arms at rest`);
    }
    return this.restAt;
  }

  /** Jump straight to a display with no motion (setting up the bench). */
  place(d: Display): void {
    this.sim.cancel(this.landing);
    this.landing = null;
    const pose = poseFor(this.regulator.target, d);
    this.regulator.set(pose.theta);
    this.indA.set(pose.phiA);
    this.indB.set(pose.phiB);
    this.target = { ...d };
    this.restAt = this.sim.now;
  }

  /** The angles of the manipulator's lever and crank wheels: the same as the arms they work, degrees. */
  manipulator(t: Time = this.sim.now): { lever: number; crankA: number; crankB: number } {
    return { lever: this.regulator.at(t), crankA: this.indA.at(t), crankB: this.indB.at(t) };
  }

  /** For the Inside card. */
  state(): Record<string, string | number | boolean> {
    const d = this.target;
    return {
      regulator: REG_WORDS[d.reg],
      'first indicator': indWords(d.a),
      'second indicator': indWords(d.b),
      arms: this.moving ? 'moving' : 'at rest',
      movements: this.moves,
    };
  }

  dispose(): void {
    this.sim.cancel(this.landing);
    this.rested.clear();
    this.started.clear();
  }

  private land(): void {
    this.landing = null;
    this.restAt = this.sim.now;
    this.rested.emit(this.target);
  }

  private turnTime(deg: number, secPer45: number): Time {
    return deg < 1e-6 ? 0 : sec((deg / 45) * secPer45);
  }

  private durationBetween(from: { theta: number; phiA: number; phiB: number }, to: { theta: number; phiA: number; phiB: number }): Time {
    const regT = this.turnTime(Math.abs(to.theta - from.theta), this.timing.regulatorSecPer45);
    const indT = Math.max(this.turnTime(Math.abs(shortestTurn(from.phiA, to.phiA)), this.timing.indicatorSecPer45), this.turnTime(Math.abs(shortestTurn(from.phiB, to.phiB)), this.timing.indicatorSecPer45));
    return regT + indT;
  }
}

/**
 * The physical pose that shows display `d`, starting from regulator angle
 * `theta0`: the regulator takes the nearest angle with the right orientation
 * (θ ≡ orientation mod 180), and if that puts end B where the observer reads
 * the first end, the indicators are given to the ends the other way round.
 */
export function poseFor(theta0: number, d: Display): { theta: number; phiA: number; phiB: number; aIsFirst: boolean } {
  const o = REG_ORIENT[d.reg];
  // candidates: o + 180k, nearest to theta0
  const k = Math.round((theta0 - o) / 180);
  const theta = o + 180 * k;
  const aIsFirst = norm360(theta - o) < 1;
  const first = IND_ANGLE[d.a];
  const second = IND_ANGLE[d.b];
  return { theta, phiA: aIsFirst ? first : second, phiB: aIsFirst ? second : first, aIsFirst };
}

/** The indicator position whose angle is φ (degrees), or null for the unused in-line position. */
export function indForAngle(phi: number): Ind | null {
  const a = Math.round(norm360(phi) / 45) * 45;
  for (const i of ALL_INDS) if (norm360(IND_ANGLE[i] - a) < 1) return i;
  return null;
}

/** What an observer reads from a physical pose (θ, φA, φB), the indicators taken to the nearest 45°. */
export function displayFromPose(theta: number, phiA: number, phiB: number): Display {
  const o = norm360(Math.round(theta / 45) * 45) % 180;
  const reg: RegPos = o === 0 ? 'H' : o === 45 ? 'OR' : o === 90 ? 'V' : 'OL';
  const aIsFirst = norm360(Math.round(theta / 45) * 45 - o) < 1;
  const ia = indForAngle(phiA) ?? 0;
  const ib = indForAngle(phiB) ?? 0;
  return aIsFirst ? { reg, a: ia, b: ib } : { reg, a: ib, b: ia };
}

/** The next indicator position anticlockwise (45° on), skipping the unused in-line one. */
export function nextInd(i: Ind): Ind {
  const order: Ind[] = [3, 2, 1, 0, 6, 5, 4];
  return order[(order.indexOf(i) + 1) % order.length];
}

/** The direction an indicator points, seen from the front, degrees anticlockwise from horizontal-right. */
export function indicatorDirection(regOrient: number, end: 'first' | 'second', ind: Ind): number {
  const outward = end === 'first' ? regOrient : regOrient + 180;
  return norm360(outward + IND_ANGLE[ind]);
}

const ARROWS = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'];

/** An arrow for a direction (degrees), for tables and the Paper lens. */
export function arrowFor(deg: number): string {
  return ARROWS[Math.round(norm360(deg) / 45) % 8];
}

export const REG_WORDS: Record<RegPos, string> = {
  H: 'horizontal',
  V: 'vertical',
  OL: 'oblique left (forming a message signal)',
  OR: 'oblique right (forming a service signal)',
};

/** The angle from the regulator, in the period's words (Durant's 'zéro', 'cinq', 'dix', 'quinze' for folded, 45°, 90°, 135°). */
export function indWords(i: Ind): string {
  if (i === 0) return 'folded (zéro)';
  const deg = [0, 45, 90, 135, 135, 90, 45][i];
  const word = deg === 45 ? 'cinq' : deg === 90 ? 'dix' : 'quinze';
  return `${deg}° ${i <= 3 ? 'one side' : 'other side'} (${word})`;
}

/** A short description of a display as an observer sees it: 'H ↑ ↓'. */
export function displayGlyphText(d: Display): string {
  const o = REG_ORIENT[d.reg];
  const r = d.reg === 'H' ? '—' : d.reg === 'V' ? '|' : d.reg === 'OR' ? '/' : '\\';
  const a = d.a === 0 ? '·' : arrowFor(indicatorDirection(o, 'first', d.a));
  const b = d.b === 0 ? '·' : arrowFor(indicatorDirection(o, 'second', d.b));
  return `${r} ${a} ${b}`;
}

export function createSemaphore(sim: Sim, name: string, opts?: { initial?: Display; timing?: Partial<SemaphoreTiming> }): Semaphore {
  return new Semaphore(sim, name, opts);
}
