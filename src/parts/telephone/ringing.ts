/**
 * The exchange's ringing machine (B3's Strowger office, B4's crossbar office),
 * headless: an alternating source switched on and off by an interrupter, so a
 * called telephone's bell rings in bursts. The Bell System's machine ringing is
 * 20 cycles a second, two seconds on and four off.
 *
 *   const ring = new Circuit(sim, 'ringing');
 *   const bus = ring.node('ringing machine');
 *   const machine = new RingingMachine(sim, ring, bus);   // the other side on ring.gnd
 *   machine.start();            // rings 2 s, silent 4 s, … until stop()
 *   machine.ringing.on(…);      // true during each burst (the Wire lens)
 *
 * The machine is solved as a battery whose volts follow the sine twelve times
 * a cycle while it rings (the solver has no alternating sources); a polarized
 * ringer across the line (the telephone part's Ringer) throws its clapper at
 * every reversal. The 75 V and the machine's 300 Ω are assumed.
 */
import type { Battery, Circuit, NodeId } from '../../core/circuit';
import { boolSignal, type Signal } from '../../core/signal';
import type { EventHandle, Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';

export interface RingingPreset {
  label: string;
  /** Cycles a second. */
  hz: number;
  /** EMF while it rings, volts rms. */
  volts: number;
  /** The machine's own resistance, Ω. */
  ohms: number;
  /** The interrupter: ringing this long, µs … */
  on: Time;
  /** … then silent this long, µs. */
  off: Time;
  source: string;
}

/** The Bell System's machine ringing: 20 cycles a second, 2 s on and 4 s off; 75 V and 300 Ω assumed. */
export const MACHINE_RINGING: RingingPreset = {
  label: 'ringing machine: 20 cycles a second, 2 s on and 4 s off',
  hz: 20,
  volts: 75,
  ohms: 300,
  on: sec(2),
  off: sec(4),
  source: 'the Bell System’s machine ringing, 20 Hz, 2 s on and 4 s off (as B3 and B4 give it); the 75 V and the machine’s 300 Ω assumed',
};

export interface RingingMachineOptions {
  /** Its name in the circuit, the signal and the sim's events. Default 'ringing machine'. */
  name?: string;
  preset?: RingingPreset;
  /** How many times a cycle the sine is put into the solver. Default 12. */
  stepsPerCycle?: number;
}

export class RingingMachine {
  readonly name: string;
  readonly preset: RingingPreset;
  /** The machine as the solver sees it: a battery whose volts follow the sine while it rings. */
  readonly source: Battery;
  /** True during each burst of ringing (the interrupter closed). */
  readonly ringing: Signal<boolean>;
  private readonly steps: number;
  private ticker: (() => void) | null = null;
  private cadence: EventHandle | null = null;
  private t0: Time = 0;
  private running = false;

  constructor(
    private readonly sim: Sim,
    circuit: Circuit,
    plus: NodeId,
    minus: NodeId = circuit.gnd,
    o: RingingMachineOptions = {},
  ) {
    this.name = o.name ?? 'ringing machine';
    this.preset = o.preset ?? MACHINE_RINGING;
    this.steps = o.stepsPerCycle ?? 12;
    this.source = circuit.battery(this.name, plus, minus, 0, this.preset.ohms);
    this.ringing = boolSignal(sim, `${this.name} ringing`, false);
  }

  /** Is it switched on (ringing, or silent between rings)? */
  get active(): boolean {
    return this.running;
  }

  /** Switch it on: a burst at once, then the cadence until stopped. */
  start(): void {
    this.set(true);
  }

  /** Switch it off (silent at once). */
  stop(): void {
    this.set(false);
  }

  set(on: boolean): void {
    if (on === this.running) return;
    this.running = on;
    if (on) this.burst(true);
    else {
      this.sim.cancel(this.cadence);
      this.cadence = null;
      this.burst(false);
    }
  }

  /** The EMF it makes at time t, V (0 between bursts and when stopped). */
  emfAt(t: Time = this.sim.now): number {
    if (!this.ringing.value) return 0;
    return this.preset.volts * Math.SQRT2 * Math.sin(2 * Math.PI * this.preset.hz * ((t - this.t0) / 1e6));
  }

  /** For an Inside card. */
  state(): Record<string, string | number | boolean> {
    const p = this.preset;
    return {
      'ringing machine': this.running ? (this.ringing.value ? `ringing (${p.on / 1e6} s on)` : `between rings (${p.off / 1e6} s off)`) : 'stopped',
      makes: `${p.volts} V at ${p.hz} cycles a second`,
    };
  }

  dispose(): void {
    this.ticker?.();
    this.ticker = null;
    this.sim.cancel(this.cadence);
    this.cadence = null;
  }

  private burst(on: boolean): void {
    this.ticker?.();
    this.ticker = null;
    this.ringing.set(on);
    const p = this.preset;
    if (!on) {
      this.source.setVolts(0);
      if (this.running) this.cadence = this.sim.after(p.off, () => this.burst(true), `${this.name}: rings`);
      return;
    }
    this.t0 = this.sim.now;
    const tick = () => this.source.setVolts(this.emfAt());
    tick();
    this.ticker = this.sim.every(Math.round(1e6 / (p.hz * this.steps)), tick, `${this.name}: ringing current`);
    this.cadence = this.sim.after(p.on, () => this.burst(false), `${this.name}: silent`);
  }
}
