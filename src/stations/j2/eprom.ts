/**
 * The Intel 1702A (1971): 2048 bits as 256 words of 8, each bit one FAMOS
 * transistor (floating-gate avalanche-injection MOS, Dov Frohman, 1971): a
 * p-channel silicon-gate transistor whose gate is an island of polysilicon
 * wrapped all round in oxide, connected to nothing.
 *
 *  - Programming: with the drain junction driven into avalanche breakdown by
 *    a −48 V pulse, hot electrons jump the oxide and land on the floating gate.
 *    Trapped there, their negative charge turns the p-channel transistor ON:
 *    the bit reads "1" (output high). Every 3 ms pulse adds some; the data
 *    sheet asks for 32 passes over all 256 words.
 *  - Erasing: ultraviolet light at 2537 Å (photons of 4.9 eV, more than the
 *    3.2 eV barrier between silicon and its oxide) lets the trapped electrons
 *    escape; the charge drains away with the dose, and every bit goes back to
 *    its erased state: "0" (output low). An erased 1702A reads 00H, not FFH
 *    (as the later 2708 and 2716 did).
 *
 * The cell's numbers are the bench's (named in the Then panel): charge is a
 * fraction of a fully programmed gate's; a bit reads 1 above half; each pulse
 * adds about 6 % of what is still missing, so a bit reads 1 after about a third
 * of the 32 loops; under UV each cell's charge falls by e for every 1.0–1.6
 * W·s/cm² (its own, from the seeded random spread), so the first bits flip
 * after about half a W·s/cm², the last before 1, and Intel's recommended 6
 * W·s/cm² leaves almost nothing on any gate: the guardband.
 *
 *   const chip = new Eprom1702A(sim);
 *   chip.pulse(0x10, 0x41);        // one programming pulse on word 10H
 *   chip.light(0.0057);            // a UVS-54 lamp on, 1 inch away (5,700 µW/cm²)
 *   chip.read(0x10);  chip.charge(0x10 * 8);  chip.dose();
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';

export const WORDS = 256;
export const CELLS = 2048;
/** A bit reads 1 while its gate holds more than half a full charge (assumed). */
export const READ_THRESHOLD = 0.5;
/** Each pulse adds this fraction of the charge still missing, on average (assumed: a bit reads 1 after about 11 of the 32 loops). */
export const INJECTION = 0.061;
/** The spread of the cells' UV constants: their charge falls by e every 1.0–1.6 W·s/cm² (assumed). */
export const UV_D_MIN = 1.0;
export const UV_D_MAX = 1.6;

export class Eprom1702A {
  /** Charge on each floating gate (0 = none, 1 = full) as of `refDose`; index word × 8 + bit. */
  private readonly q0 = new Float64Array(CELLS);
  /** Each cell's UV constant (W·s/cm²). */
  readonly uvD = new Float64Array(CELLS);
  /** Each cell's share of a pulse. */
  readonly injK = new Float64Array(CELLS);
  private refDose = 0;
  private doseBase = 0;
  private uv: { since: Time; w: number } | null = null;
  /** Programming pulses received (each on one word). */
  pulses = 0;
  /** Bumped on every change (views redraw). */
  version = 0;
  readonly changed = new Emitter<void>();

  constructor(
    readonly sim: Sim,
    readonly label = '1702A',
  ) {
    const rng = sim.rng;
    for (let i = 0; i < CELLS; i++) {
      this.uvD[i] = UV_D_MIN + (UV_D_MAX - UV_D_MIN) * rng.next();
      this.injK[i] = INJECTION * (0.85 + 0.3 * rng.next());
    }
  }

  /** The total UV dose this chip has received, W·s/cm². */
  dose(now: Time = this.sim.now): number {
    return this.doseBase + (this.uv ? (this.uv.w * Math.max(0, now - this.uv.since)) / 1e6 : 0);
  }

  /** The light on the window now, W/cm² (0 in the dark). */
  get irradiance(): number {
    return this.uv?.w ?? 0;
  }

  /** The charge on cell i (word × 8 + bit), 0–1. */
  charge(i: number, now: Time = this.sim.now): number {
    const d = this.dose(now) - this.refDose;
    const q = this.q0[i];
    return d > 0 && q > 0 ? q * Math.exp(-d / this.uvD[i]) : q;
  }

  bit(i: number, now: Time = this.sim.now): 0 | 1 {
    return this.charge(i, now) > READ_THRESHOLD ? 1 : 0;
  }

  /** A word as the chip's outputs give it (bit 0 the least significant). */
  read(addr: number, now: Time = this.sim.now): number {
    const a = addr & 0xff;
    const d = this.dose(now) - this.refDose;
    let v = 0;
    for (let b = 0; b < 8; b++) {
      const i = a * 8 + b;
      const q = this.q0[i];
      if (q <= READ_THRESHOLD) continue;
      if ((d > 0 ? q * Math.exp(-d / this.uvD[i]) : q) > READ_THRESHOLD) v |= 1 << b;
    }
    return v;
  }

  /** All 256 words. */
  readAll(now: Time = this.sim.now): number[] {
    const out = new Array<number>(WORDS);
    for (let a = 0; a < WORDS; a++) out[a] = this.read(a, now);
    return out;
  }

  /** How many of the 2048 bits read 1. */
  ones(now: Time = this.sim.now): number {
    let n = 0;
    for (let i = 0; i < CELLS; i++) if (this.bit(i, now)) n++;
    return n;
  }

  /** Every bit reads 0: erased. */
  blank(now: Time = this.sim.now): boolean {
    for (let i = 0; i < CELLS; i++) if (this.bit(i, now)) return false;
    return true;
  }

  /** The most charge left on any gate (0 when truly clean). */
  maxCharge(now: Time = this.sim.now): number {
    let m = 0;
    for (let i = 0; i < CELLS; i++) m = Math.max(m, this.charge(i, now));
    return m;
  }

  /** Light on the window: `w` W/cm² at the chip (0 turns it off). */
  light(w: number, now: Time = this.sim.now): void {
    this.doseBase = this.dose(now);
    this.uv = w > 0 ? { since: now, w } : null;
    this.bump();
  }

  /**
   * One programming pulse on one word: the bits whose data input is at −48 V
   * (a 1) take on electrons; the others are left alone. Charge only ever goes
   * up: a 1 cannot be programmed back to 0 except by erasing the whole chip.
   */
  pulse(addr: number, data: number, now: Time = this.sim.now): void {
    this.commit(now);
    const a = addr & 0xff;
    for (let b = 0; b < 8; b++) {
      if (!((data >> b) & 1)) continue;
      const i = a * 8 + b;
      this.q0[i] += (1 - this.q0[i]) * this.injK[i];
    }
    this.pulses++;
    this.bump();
  }

  /**
   * The bench's shortcut for the chip it starts with (programmed before the
   * session began): 32 pulses on every word of `image`, at once.
   */
  programAtOnce(image: readonly number[], loops = 32): void {
    this.commit(this.sim.now);
    for (let k = 0; k < loops; k++) for (let a = 0; a < WORDS; a++) {
      const data = image[a] ?? 0;
      for (let b = 0; b < 8; b++) {
        if (!((data >> b) & 1)) continue;
        const i = a * 8 + b;
        this.q0[i] += (1 - this.q0[i]) * this.injK[i];
      }
    }
    this.bump();
  }

  /** Fold the dose so far into the stored charges (before a pulse changes them). */
  private commit(now: Time): void {
    const dose = this.dose(now);
    const d = dose - this.refDose;
    if (d > 0) for (let i = 0; i < CELLS; i++) if (this.q0[i] > 0) this.q0[i] *= Math.exp(-d / this.uvD[i]);
    this.refDose = dose;
  }

  private bump(): void {
    this.version++;
    this.changed.emit();
  }
}

/** The dose (W·s/cm²) at which cell i, holding charge q now, will read 0 (it crosses the threshold). */
export function flipDose(q: number, uvD: number): number {
  return q > READ_THRESHOLD ? uvD * Math.log(q / READ_THRESHOLD) : 0;
}
