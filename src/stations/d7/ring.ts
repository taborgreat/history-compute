/**
 * ENIAC's decade ring counter, built from the flip-flop part (src/parts/flip-flop):
 * ten flip-flops in a ring, one for each digit, of which exactly one is in
 * the "abnormal" state (on: holding 1) at a time. "Each pulse resets the active
 * stage and sets the next one, and the last stage wraps back to the first"
 * (Report on the ENIAC, 1946, ch. I). The pulse reaching stage 9 passes the
 * STAGE NINE GATE: it puts the ring back to 0 and sets the DECADE FLIP-FLOP,
 * which remembers a carry owed (receiving) or switches the digit output from
 * the subtract lead to the add lead (transmitting). Every stage and the
 * decade flip-flop have a neon lamp.
 *
 * Each stage is the carried part's flip-flop (two triodes of a 6SN7, solved on
 * its own circuit, or with `solve: false` the part's rule mode: the same
 * timings, event for event, with no circuit): a pulse resets the stage that is
 * on (it changes over in a microsecond), and its change sets the next. A ring
 * advances in about two microseconds, inside ENIAC's ten-microsecond pulse time.
 *
 * The flip-flops are built the first time the decade is pulsed (a decade
 * never pulsed holds 0 and needs no circuit yet): building a flip-flop solves
 * its circuit, and an accumulator has a hundred and ten of them.
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { createFlipFlop, FlipFlop, type RuleFlipFlop } from '../../parts/flip-flop/model';

export interface RingOptions {
  /**
   * true (default): each flip-flop is two triodes solved on its own circuit; false: the flip-flop
   * part's rule mode (`solve: false`), the same timings event for event, with no circuit to solve.
   */
  solve?: boolean;
}

export class DecadeRing {
  /** The ten stages (0 … 9) and the decade flip-flop, once built. */
  stages: (FlipFlop | RuleFlipFlop)[] | null = null;
  decadeFF: FlipFlop | RuleFlipFlop | null = null;
  /** Its flip-flops are solved as circuits (or worked by their rule). */
  readonly solve: boolean;
  /** The digit held (the stage that is on), as the ring will stand once any change under way is done. */
  private target = 0;
  /** The stage on now, as the flip-flops stand (−1 between a reset and the next set). */
  private onNow = 0;
  private carrySet = false;
  /** Fires when the ring passes from 9 to 0 (after the stage nine gate). */
  readonly wrapped = new Emitter<Time>();
  /** Fires on every stage change, for views. */
  readonly stepped = new Emitter<number>();
  /** Pulses in, ever (a lamp test of the arithmetic). */
  pulses = 0;
  private pending = 0;
  private clearingUntil: Time = -1;

  constructor(
    private readonly sim: Sim,
    readonly name: string,
    o: RingOptions = {},
  ) {
    this.solve = o.solve ?? true;
  }

  /** The digit (0–9) the ring holds, once the change under way (if any) is done. */
  get digit(): number {
    return this.target;
  }
  /** The stage whose flip-flop is on right now (−1 for the microsecond a change is between stages). */
  get lit(): number {
    return this.onNow;
  }
  /** The decade flip-flop: a carry owed (receiving), or the add lead switched in (transmitting). */
  get carry(): boolean {
    return this.carrySet;
  }
  get built(): boolean {
    return this.stages !== null;
  }

  /** Build the flip-flops (each on its own circuit, or by their rule), holding the present digit. */
  ensure(): (FlipFlop | RuleFlipFlop)[] {
    if (this.stages) return this.stages;
    // every flip-flop comes up holding 0 (tube A conducting); the stage for the digit held is then set
    // with a pulse, as ENIAC's clear set stage 0 (the part's `initial: 1` comes up 0: reported to the lead)
    this.stages = Array.from({ length: 10 }, (_, k) => createFlipFlop(this.sim, { name: `${this.name} stage ${k}`, solve: this.solve }));
    this.decadeFF = createFlipFlop(this.sim, { name: `${this.name} decade flip-flop`, solve: this.solve });
    this.stages[this.target].set();
    if (this.carrySet) this.decadeFF.set();
    this.onNow = this.target;
    this.stages.forEach((ff, k) => {
      ff.changed.on((ch) => {
        if (ch.q) {
          this.onNow = k;
          this.stepped.emit(k);
          return;
        }
        // a clear holds every stage where it puts it: no stage passes its change on
        if (this.sim.now <= this.clearingUntil) return;
        // stage k has gone off: its change sets the next stage (the ring's coupling)
        this.onNow = -1;
        const next = (k + 1) % 10;
        this.stages![next].set();
        if (k === 9) {
          // the stage nine gate: back to 0, and the decade flip-flop set
          this.setCarry(true);
          this.wrapped.emit(this.sim.now);
        }
      });
    });
    return this.stages;
  }

  /** Its flip-flops as circuits (built if need be), for a view that opens the ring; null if it works them by their rule. */
  circuits(): { stages: FlipFlop[]; decadeFF: FlipFlop } | null {
    const stages = this.ensure().filter((f): f is FlipFlop => f instanceof FlipFlop);
    const decadeFF = this.decadeFF;
    return stages.length === 10 && decadeFF instanceof FlipFlop ? { stages, decadeFF } : null;
  }

  /** One pulse into the decade: the ring moves on one stage. */
  pulse(): void {
    this.pulses++;
    const stages = this.ensure();
    this.target = (this.target + 1) % 10;
    // the pulse goes to every stage; only the one that is on changes (the others' tubes are already cut off).
    // A pulse arriving while the ring is still moving on (within about two microseconds of the last, as a
    // carry can) would be lost on a real ring; here it waits until the ring has settled, so the count stays right.
    const fire = () => {
      const on = stages.findIndex((s) => s.value === 1);
      if (on < 0 || this.sim.now < Math.max(this.busyUntil, this.clearingUntil)) {
        this.sim.after(0.5, fire, `${this.name}: a pulse waits for the ring`);
        return;
      }
      const t = stages[on].times;
      this.busyUntil = this.sim.now + 2 * t.flipTime + 0.1;
      if (this.pending > 0) this.pending--;
      stages[on].reset();
    };
    this.pending++;
    fire();
  }
  private busyUntil: Time = -1;

  /** Set or reset the decade flip-flop. */
  setCarry(on: boolean): void {
    if (this.carrySet === on) return;
    this.carrySet = on;
    const ff = this.decadeFF ?? (this.ensure(), this.decadeFF!);
    if (on) ff.set();
    else ff.reset();
  }

  /** Clear to a digit (the accumulator's clear: the stage on is reset and stage `to` set). */
  clear(to = 0): void {
    if (this.target === to && !this.stages) return;
    this.target = to;
    if (!this.stages) {
      this.onNow = to;
      return;
    }
    const ff = this.stages[0];
    this.clearingUntil = this.sim.now + ff.times.flipTime + ff.times.pulseWidth;
    for (let k = 0; k < 10; k++) {
      if (k === to) this.stages[k].set();
      else this.stages[k].reset();
    }
    this.onNow = to;
    this.setCarry(false);
  }

  /** Heater watts for the decade's flip-flops (each two triodes). */
  get heaterWatts(): number {
    return 11 * 2 * 6.3 * 0.3;
  }

  dispose(): void {
    for (const s of this.stages ?? []) s.dispose();
    this.decadeFF?.dispose();
    this.wrapped.clear();
    this.stepped.clear();
  }
}

/** The PM (sign) counter: a ring of two stages, P (positive) and M (negative), one flip-flop. */
export class SignRing {
  ff: FlipFlop | RuleFlipFlop | null = null;
  private m = false;
  readonly changed = new Emitter<void>();
  private readonly solve: boolean;

  constructor(
    private readonly sim: Sim,
    readonly name: string,
    o: RingOptions = {},
  ) {
    this.solve = o.solve ?? true;
  }

  get negative(): boolean {
    return this.m;
  }

  private ensure(): FlipFlop | RuleFlipFlop {
    if (!this.ff) {
      this.ff = createFlipFlop(this.sim, { name: `${this.name} PM counter`, solve: this.solve });
      if (this.m) this.ff.set();
    }
    return this.ff;
  }

  /** One pulse: P becomes M, M becomes P. */
  pulse(): void {
    this.m = !this.m;
    const ff = this.ensure();
    if (this.m) ff.set();
    else ff.reset();
    this.changed.emit();
  }

  clear(): void {
    if (!this.m) return;
    this.m = false;
    this.ff?.reset();
    this.changed.emit();
  }

  dispose(): void {
    this.ff?.dispose();
    this.changed.clear();
  }
}
