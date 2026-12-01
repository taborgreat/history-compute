/**
 * A mercury delay line (the "tank" of EDSAC, and of UNIVAC): bits as pulses of
 * sound travelling down a tube of mercury. A quartz crystal at one end turns
 * each electrical pulse into sound; the crystal at the far end turns it back;
 * the pulse is amplified, re-timed against the clock and sent in again. Memory
 * is a loop in time: to read a word you wait for it to come round.
 *
 * The EDSAC tank (Cambridge report, May 1948): a steel tube 5 ft 4 in long
 * (1.63 m) holding 576 pulse places, 32 words of 18 places (17 digits and a
 * gap). Sound in mercury goes about 1,450 m/s, so a pulse takes 1.12 ms to
 * cross, and the clock (slaved to a tank) gives a digit period of about
 * 1.95 µs ("about 1.9 µsec", Wilkes 1956; nominally 500 kc/s).
 *
 * Positions: slot k (word w = ⌊k/18⌋, digit k mod 18, least significant first)
 * leaves the far crystal when the phase (digit periods since t0, mod 576) is k,
 * and goes straight back in at the near end, so its place along the tube is
 * ((phase − k) mod 576) / 576, from 0 at the input to 1 at the output.
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { QueuedStore, type MemoryAccess, type MemoryJob, type WordStoreModel } from './common';

export interface DelayLineSpec {
  /** Length of the mercury column, m. */
  lengthM: number;
  /** Speed of sound in mercury, m/s. */
  speedMps: number;
  /** Words in the tank. */
  words: number;
  /** Pulse places per word (digits and the gap). */
  slotsPerWord: number;
  /** Digits per word that carry data. */
  bits: number;
}

/** The EDSAC tank. */
export const EDSAC_TANK: DelayLineSpec = { lengthM: 1.63, speedMps: 1450, words: 32, slotsPerWord: 18, bits: 17 };

export class MercuryDelayLine extends QueuedStore implements WordStoreModel {
  readonly kind = 'delay-line';
  readonly name = 'Mercury delay line';
  readonly words: number;
  readonly bits: number;
  readonly slots: number;
  /** One transit (and one recirculation), µs. */
  readonly delay: Time;
  /** One pulse place, µs. */
  readonly digit: Time;
  /** The pulses: bit for each slot. */
  private readonly data: Uint8Array;
  private readonly t0: Time;
  /** When the power went (pulses that arrive after it are not sent in again), or null. */
  offAt: Time | null = null;
  /** Fires on every access start, for the Wire lens: when the word began to come out. */
  readonly began = new Emitter<{ addr: number; at: Time; op: 'read' | 'write' }>();

  constructor(
    sim: Sim,
    readonly spec: DelayLineSpec = EDSAC_TANK,
  ) {
    super(sim);
    this.words = spec.words;
    this.bits = spec.bits;
    this.slots = spec.words * spec.slotsPerWord;
    this.delay = (spec.lengthM / spec.speedMps) * 1e6;
    this.digit = this.delay / this.slots;
    this.data = new Uint8Array(this.slots);
    this.t0 = sim.now;
  }

  /** Digit periods since t0 (continuous). */
  phase(t: Time = this.sim.now): number {
    return (t - this.t0) / this.digit;
  }

  /** The slot leaving the far crystal at time t. */
  slotAtOutput(t: Time = this.sim.now): number {
    return Math.floor(this.phase(t)) % this.slots;
  }

  /** Where slot k's pulse is along the tube at time t (0 input crystal, 1 output crystal). */
  positionOf(k: number, t: Time = this.sim.now): number {
    const p = this.phase(t);
    return ((((p - k) % this.slots) + this.slots) % this.slots) / this.slots;
  }

  /** Is there a pulse (a 1) in slot k at time t? With the power off, pulses that reached the end are gone. */
  pulse(k: number, t: Time = this.sim.now): boolean {
    if (!this.data[k]) return false;
    if (this.offAt === null) return true;
    // it last went in at the near end (t − position × delay); if that was after the power went, nothing sent it in
    const enteredAt = t - this.positionOf(k, t) * this.delay;
    return enteredAt < this.offAt;
  }

  slotBit(k: number): number {
    return this.data[k];
  }

  peek(addr: number): number | null {
    if (!this.powered) return null;
    const base = addr * this.spec.slotsPerWord;
    let v = 0;
    for (let d = 0; d < this.bits; d++) v += this.data[base + d] * 2 ** d;
    return v;
  }

  /** How long a read requested now would wait for the word's first digit to reach the far crystal. */
  waitFor(addr: number, t: Time = this.sim.now): Time {
    return this.startTime(addr, t) - t;
  }

  private startTime(addr: number, t: Time): Time {
    const n = this.phase(t);
    const k = addr * this.spec.slotsPerWord;
    const m = k + this.slots * Math.ceil((n - k) / this.slots - 1e-9);
    return this.t0 + m * this.digit;
  }

  protected begin(j: MemoryJob): void {
    const start = this.startTime(j.addr, this.sim.now);
    const end = start + this.bits * this.digit;
    this.active = { op: j.op, addr: j.addr, requestedAt: j.requestedAt, startsAt: start, endsAt: end };
    this.changed.emit();
    this.at(start, () => this.began.emit({ addr: j.addr, at: this.sim.now, op: j.op }), 'the word reaches the far crystal');
    this.at(
      end,
      () => {
        const old = this.peek(j.addr) ?? 0;
        if (j.op === 'write') this.store(j.addr, j.value);
        const wait = start - j.requestedAt;
        const a: MemoryAccess = {
          op: j.op,
          addr: j.addr,
          value: j.op === 'read' ? old : j.value,
          requestedAt: j.requestedAt,
          startedAt: start,
          doneAt: this.sim.now,
          wait,
          note: `word ${j.addr} came round after ${(wait / 1000).toFixed(3)} ms`,
        };
        this.finish(a);
      },
      'the last digit of the word comes out',
    );
  }

  /** Put a word in (the pulses for its digits, as it is sent back in). */
  store(addr: number, value: number): void {
    const base = addr * this.spec.slotsPerWord;
    for (let d = 0; d < this.spec.slotsPerWord; d++) this.data[base + d] = d < this.bits ? Math.floor(value / 2 ** d) % 2 : 0;
    this.changed.emit();
  }

  /** Load words at once (setting up a bench; a real tank was filled by writing word by word). */
  fill(values: readonly number[]): void {
    values.forEach((v, i) => i < this.words && this.store(i, v));
  }

  powerOff(): void {
    if (!this.powered) return;
    this.powered = false;
    this.offAt = this.sim.now;
    this.cancelAll();
    this.changed.emit();
  }

  powerOn(): void {
    if (this.powered) return;
    // every pulse reached the far end with no amplifier to send it in again
    if (this.offAt !== null) this.data.fill(0);
    this.powered = true;
    this.offAt = null;
    this.changed.emit();
  }
}
