/**
 * The UV eraser: a short-wave ultraviolet lamp (2537 Å, the mercury line) in a
 * box with a drawer and a timer. The chip lies window up about an inch below
 * the tube. Intel's recommended integrated dose for the 1702A is 6 W·s/cm²
 * (15 for the later 2708 and 2716), with a guardband; the time is the dose
 * divided by the lamp's intensity at the window (Intel, MCS-48 User's Manual,
 * "Erasing EPROMs", with Ultra-Violet Products' lamps used without a filter):
 *
 *   R-52    13,000 µW/cm²   7.7 min
 *   S-52    12,000 µW/cm²   8.3 min
 *   UVS-54   5,700 µW/cm²  17.5 min
 *
 * The lamp shuts off when the drawer opens (as erasers had an interlock: the
 * light is dangerous to eyes and skin).
 *
 *   const e = new UvEraser(sim);
 *   e.drawer = chip;  e.start(minutes(18));
 *   e.ticked.on(({ dose, ones }) => …);   // every half minute of exposure
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { minutes, sec, type Time } from '../../core/time';
import type { Eprom1702A } from './eprom';

/** The 1702A's recommended integrated dose at 2537 Å, W·s/cm². */
export const ERASE_DOSE = 6;
export const UV_WAVELENGTH_A = 2537;

export interface UvLamp {
  id: string;
  name: string;
  /** Intensity at the chip's window, 1 inch from the tube, µW/cm². */
  uwPerCm2: number;
}

export const UV_LAMPS: readonly UvLamp[] = [
  { id: 'UVS-54', name: 'Ultra-Violet Products UVS-54', uwPerCm2: 5700 },
  { id: 'S-52', name: 'Ultra-Violet Products S-52', uwPerCm2: 12000 },
  { id: 'R-52', name: 'Ultra-Violet Products R-52', uwPerCm2: 13000 },
];

/** Time for a dose under a lamp, µs. */
export function eraseTime(lamp: UvLamp, dose = ERASE_DOSE): Time {
  return sec(dose / (lamp.uwPerCm2 * 1e-6));
}

/** The timer's setting for the recommended dose, rounded up to the next half minute (as a person sets a dial). */
export function recommendedTimer(lamp: UvLamp): Time {
  const t = eraseTime(lamp);
  return Math.ceil(t / sec(30)) * sec(30);
}

export const TICK_US = sec(30);

export class UvEraser {
  lamp: UvLamp = UV_LAMPS[0];
  /** The chip in the drawer, or null. */
  drawer: Eprom1702A | null = null;
  on = false;
  /** The timer: when it was started and how long it was set for. */
  startedAt: Time | null = null;
  setFor: Time = 0;
  /** Total time the lamp has been on with a chip under it. */
  exposedUs: Time = 0;
  readonly ticked = new Emitter<{ t: Time; dose: number; ones: number; maxCharge: number }>();
  readonly switched = new Emitter<{ on: boolean; t: Time; why: string }>();
  readonly changed = new Emitter<void>();
  private endHandle: EventHandle | null = null;
  private stopTicks: (() => void) | null = null;
  private onSince: Time | null = null;

  constructor(readonly sim: Sim) {}

  get w(): number {
    return this.lamp.uwPerCm2 * 1e-6;
  }

  /** Time left on the timer. */
  remaining(now: Time = this.sim.now): Time {
    if (!this.on || this.startedAt === null) return 0;
    return Math.max(0, this.startedAt + this.setFor - now);
  }

  /** Total lamp time with the chip in, including now. */
  exposure(now: Time = this.sim.now): Time {
    return this.exposedUs + (this.on && this.drawer && this.onSince !== null ? now - this.onSince : 0);
  }

  setLamp(id: string): void {
    const l = UV_LAMPS.find((x) => x.id === id);
    if (!l || l === this.lamp) return;
    const wasOn = this.on;
    if (wasOn) this.stop('the lamp is changed');
    this.lamp = l;
    this.changed.emit();
  }

  /** Close the drawer and switch on for `duration` (the timer). */
  start(duration: Time = recommendedTimer(this.lamp)): boolean {
    if (this.on) return false;
    this.on = true;
    this.startedAt = this.sim.now;
    this.setFor = duration;
    this.onSince = this.sim.now;
    this.drawer?.light(this.w, this.sim.now);
    this.endHandle = this.sim.at(this.sim.now + duration, () => this.stop('the timer runs out'), 'the eraser timer runs out');
    this.stopTicks = this.sim.every(TICK_US, () => this.tick(), 'UV exposure: half a minute', TICK_US);
    this.switched.emit({ on: true, t: this.sim.now, why: 'the timer is set and the lamp is on' });
    this.changed.emit();
    return true;
  }

  /** Lamp off (the STOP button, the timer, or the drawer opening). */
  stop(why = 'stopped'): void {
    if (!this.on) return;
    this.on = false;
    if (this.onSince !== null && this.drawer) this.exposedUs += this.sim.now - this.onSince;
    this.onSince = null;
    this.drawer?.light(0, this.sim.now);
    this.sim.cancel(this.endHandle);
    this.endHandle = null;
    this.stopTicks?.();
    this.stopTicks = null;
    this.tick();
    this.switched.emit({ on: false, t: this.sim.now, why });
    this.changed.emit();
  }

  /** Put a chip in the drawer, or take it out (null): opening the drawer turns the lamp off. */
  setDrawer(chip: Eprom1702A | null): void {
    if (this.on) this.stop('the drawer is opened');
    this.drawer = chip;
    this.changed.emit();
  }

  dispose(): void {
    this.sim.cancel(this.endHandle);
    this.stopTicks?.();
    this.ticked.clear();
    this.switched.clear();
    this.changed.clear();
  }

  private tick(): void {
    const c = this.drawer;
    if (!c) return;
    this.ticked.emit({ t: this.sim.now, dose: c.dose(), ones: c.ones(), maxCharge: c.maxCharge() });
  }
}

/** Minutes, for labels. */
export function asMinutes(t: Time): number {
  return t / minutes(1);
}
