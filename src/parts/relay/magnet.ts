/**
 * The electromagnet with its armature: the one mechanism inside the relay, the
 * sounder and the register (and later the Strowger selector and every relay
 * machine). Headless, on the sim clock.
 *
 * How it works (the rule shown in the Inside card):
 *  1. The coil's current comes from the circuit solver. A coil is an inductance,
 *     so the current in it does not jump: it moves exponentially toward the
 *     solved (steady) value with the winding's time constant τ = L/R. This model
 *     keeps that exponential, so a very short pulse may never reach the pull-in
 *     level, and a weak current that only just exceeds it pulls in slowly.
 *  2. When the current reaches the PULL-IN level, the armature leaves its back
 *     stop and flies to the front stop (the flight takes `travel`).
 *  3. Held at the front, the gap is small and the pull strong, so the current
 *     must fall below the lower DROP-OUT level before the retractile spring wins
 *     and pulls the armature back.
 *  4. A POLAR (polarized) magnet has a permanent magnet too: current one way
 *     throws the armature to the front, the other way to the back, and with no
 *     current it stays where it was last thrown. Its threshold is the same size
 *     both ways.
 *
 * Several windings may drive one magnet, each with a sense: a differential
 * relay (the duplex) has two equal windings wound against each other, so the
 * magnet feels only the DIFFERENCE of their currents.
 *
 * A SLOW-RELEASE relay (`tauRelease`): a copper slug or sleeve on the core is a
 * short-circuited turn. When the coil's current is cut, the current induced in
 * the slug holds the flux up, so the pull dies away far more slowly than it
 * rose: the relay pulls in at its ordinary speed but lets go late. Telephone
 * exchanges depend on it: Strowger's hold relay stays up through the 60 ms
 * breaks of a dial and falls only when the caller hangs up. Here the pull
 * follows `tau` while it grows and `tauRelease` while it falls.
 *
 * Simplifications (name them in the Then panel of a station that relies on
 * them): one time constant per magnet each way, fixed (in a real circuit L/R
 * depends on the whole circuit's resistance, and the armature's position
 * changes L); the slug is one slower time constant on the falling pull, not
 * its own circuit; the armature's flight is a fixed time, not a force
 * balance; no contact bounce, residual magnetism or other eddy currents.
 */
import type { Component } from '../../core/circuit';
import { Emitter, type Unsub } from '../../core/emitter';
import { Motion } from '../../core/motion';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import type { Lever, Side } from './contacts';

export type MagnetKind = 'neutral' | 'polar';

export interface MagnetSpec {
  /** Current (A, in a winding of sense 1) at or above which the armature is pulled to the front stop. */
  pullIn: number;
  /** Current below which the spring pulls it back (neutral magnets). Default 60% of pull-in. */
  dropOut?: number;
  /** Time constant L/R of the winding, µs. 0: the current follows the circuit at once. Default 2 ms. */
  tau?: Time;
  /**
   * Time constant while the pull is FALLING (the current in the windings decaying
   * toward a smaller size), µs. Default: the same as `tau`. Larger makes a
   * slow-release relay: a copper slug on the core keeps the flux up after the
   * current is cut, so the relay lets go late but still pulls in at once.
   */
  tauRelease?: Time;
  /** Flight from the back stop to the front stop, µs. Default 2 ms. */
  travel?: Time;
  /** Flight back, µs. Default: the same as `travel`. */
  travelBack?: Time;
  /** 'neutral' (default) answers to the size of the current, either way; 'polar' to its direction. */
  kind?: MagnetKind;
  /** Where the armature is when the bench is set up (default the back stop): an instrument already held in by a live circuit. */
  initial?: Side;
}

export interface Winding {
  /** The coil (or any circuit component) whose current drives the magnet. */
  coil: Component;
  /** Turns relative to the reference winding, with sign: 1, −1 for a winding against it, 0.5 … Default 1. */
  sense?: number;
}

type Resolved = Required<MagnetSpec>;

function resolve(s: MagnetSpec): Resolved {
  return {
    pullIn: s.pullIn,
    dropOut: s.dropOut ?? s.pullIn * 0.6,
    tau: s.tau ?? ms(2),
    tauRelease: s.tauRelease ?? s.tau ?? ms(2),
    travel: s.travel ?? ms(2),
    travelBack: s.travelBack ?? s.travel ?? ms(2),
    kind: s.kind ?? 'neutral',
    initial: s.initial ?? 'back',
  };
}

export class Electromagnet implements Lever {
  /** Armature position: 0 on the back stop, 1 on the front stop. The view reads `armature.at()` every frame. */
  readonly armature: Motion;
  /** True while the armature rests on the front stop (pulled; for a polar relay, thrown to mark). */
  readonly operated: Signal<boolean>;
  readonly left = new Emitter<Side>();
  readonly struck = new Emitter<Side>();
  /** How many times it has pulled in (a counter for tests and Inside cards). */
  pulls = 0;

  private spec: Resolved;
  /** True while `tauRelease` was never given: it then follows `tau`, through setSpec too. */
  private releaseFollowsTau: boolean;
  private _side: Side = 'back';
  private _flying = false;
  private heading: Side = 'back';
  // the coil current as felt: i(t) = target + (i0 − target)·exp(−(t − t0)/τ),
  // τ = tau while the pull grows, tauRelease while it falls (fixed for the segment from t0)
  private i0 = 0;
  private t0: Time;
  private target = 0;
  private segTau: Time;
  private pending: EventHandle | null = null;
  private landing: EventHandle | null = null;
  private readonly offs: Unsub[] = [];

  constructor(
    private readonly sim: Sim,
    readonly name: string,
    spec: MagnetSpec,
    private readonly windings: Winding[],
  ) {
    this.spec = resolve(spec);
    this.releaseFollowsTau = spec.tauRelease === undefined;
    this.segTau = this.spec.tau;
    this._side = this.spec.initial;
    this.armature = new Motion(sim, this._side === 'front' ? 1 : 0);
    this.operated = boolSignal(sim, `${name} operated`, this._side === 'front');
    this.t0 = sim.now;
    for (const w of windings) this.offs.push(w.coil.changed.on(() => this.retarget()));
    this.target = this.steadyNow();
    this.i0 = this.target; // a circuit already live when the magnet is built has settled
    this.schedule();
  }

  // --- reading ------------------------------------------------------------------

  get side(): Side {
    return this._side;
  }
  get flying(): boolean {
    return this._flying;
  }
  /** Where the armature is going (its stop if at rest). */
  get bound(): Side {
    return this._flying ? this.heading : this._side;
  }
  get kind(): MagnetKind {
    return this.spec.kind;
  }
  get pullIn(): number {
    return this.spec.pullIn;
  }
  get dropOut(): number {
    return this.spec.dropOut;
  }
  get tau(): Time {
    return this.spec.tau;
  }
  /** The time constant while the pull falls (the same as `tau` unless the relay is slow to release). */
  get tauRelease(): Time {
    return this.spec.tauRelease;
  }
  get travel(): Time {
    return this.spec.travel;
  }

  /** The current the magnet feels at time t (A, signed), following the exponential. */
  drive(t: Time = this.sim.now): number {
    if (this.segTau <= 0) return this.target;
    const s = Math.max(0, t - this.t0);
    return this.target + (this.i0 - this.target) * Math.exp(-s / this.segTau);
  }

  /** The current the circuit is pushing through the windings now (where the drive is heading). */
  get steady(): number {
    return this.target;
  }

  /** 0–1: how hard the magnet pulls, against what it needs to pull in (for field lines in the Inside view). */
  strength(t: Time = this.sim.now): number {
    return Math.min(1.5, Math.abs(this.drive(t)) / this.spec.pullIn) / 1.5;
  }

  // --- adjusting --------------------------------------------------------------------

  /** Re-adjust (the spring screw) or re-wind: new thresholds and times take effect at once. */
  setSpec(spec: Partial<MagnetSpec>): void {
    if (spec.tauRelease !== undefined) this.releaseFollowsTau = false;
    this.spec = resolve({ ...this.spec, ...spec });
    if (this.releaseFollowsTau) this.spec.tauRelease = this.spec.tau;
    this.segTau = this.segmentTau();
    this.schedule();
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.sim.cancel(this.pending);
    this.sim.cancel(this.landing);
    this.left.clear();
    this.struck.clear();
  }

  // --- the rule ------------------------------------------------------------------------

  private steadyNow(): number {
    let i = 0;
    for (const w of this.windings) i += (w.sense ?? 1) * w.coil.current;
    return i;
  }

  private retarget(): void {
    const now = this.sim.now;
    const next = this.steadyNow();
    if (next === this.target) return;
    this.i0 = this.drive(now);
    this.t0 = now;
    this.target = next;
    this.segTau = this.segmentTau();
    this.schedule();
  }

  /** The time constant for the segment from i0 to target: tauRelease while the pull falls, tau otherwise. */
  private segmentTau(): Time {
    return Math.abs(this.target) < Math.abs(this.i0) ? this.spec.tauRelease : this.spec.tau;
  }

  /** Would the armature leave its stop with the coil at current i? */
  private wants(i: number): boolean {
    const { pullIn: P, dropOut: D, kind } = this.spec;
    if (kind === 'polar') return this._side === 'back' ? i >= P : i <= -P;
    return this._side === 'back' ? Math.abs(i) >= P : Math.abs(i) < D;
  }

  /** Earliest time ≥ now at which the exponential reaches level L, or null if it never does. */
  private reach(L: number, now: Time): number | null {
    const i = this.drive(now);
    const T = this.target;
    if (T === L || (i - L) * (T - L) > 0) return null;
    const s = this.segTau * Math.log((i - T) / (L - T));
    return now + Math.max(0, s);
  }

  private nextMove(now: Time): number | null {
    const i = this.drive(now);
    if (this.wants(i)) return now;
    if (this.segTau <= 0) return null;
    const { pullIn: P, dropOut: D, kind } = this.spec;
    const c: (number | null)[] = [];
    if (kind === 'polar') c.push(this.reach(this._side === 'back' ? P : -P, now));
    else if (this._side === 'back') c.push(this.reach(P, now), this.reach(-P, now));
    else if (i >= D) c.push(this.reach(D, now));
    else c.push(this.reach(-D, now));
    let best: number | null = null;
    for (const t of c) if (t !== null && (best === null || t < best)) best = t;
    return best;
  }

  private schedule(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
    if (this._flying) return; // re-judged when it lands
    const t = this.nextMove(this.sim.now);
    if (t === null) return;
    const to: Side = this._side === 'back' ? 'front' : 'back';
    this.pending = this.sim.at(
      t,
      () => {
        this.pending = null;
        this.fly(to);
      },
      `${this.name}: armature ${to === 'front' ? 'pulls' : 'released'}`,
    );
  }

  private fly(to: Side): void {
    const from = this._side;
    this._flying = true;
    this.heading = to;
    const dur = to === 'front' ? this.spec.travel : this.spec.travelBack;
    // the magnet's pull grows as the gap closes (it accelerates); the spring's pull eases off as it returns
    this.armature.go(to === 'front' ? 1 : 0, dur, to === 'front' ? 'in' : 'out');
    this.left.emit(from);
    this.landing = this.sim.after(dur, () => this.land(to), `${this.name}: armature strikes ${to} stop`);
  }

  private land(to: Side): void {
    this.landing = null;
    this._flying = false;
    this._side = to;
    if (to === 'front') this.pulls++;
    this.struck.emit(to);
    this.operated.set(to === 'front');
    this.schedule();
  }
}
