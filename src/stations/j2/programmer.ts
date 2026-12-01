/**
 * The PROM programmer: burns an image into a 1702A by the data sheet's scheme
 * (Intel's 1702A/8702A programming specification):
 *
 *  - all 8 bits of a word at once: a data input held at −48 V programs a 1,
 *    one left at ground leaves a 0;
 *  - for each word, the address goes on in its complement ("All 8 address bits
 *    must be in the complement state when pulsed VDD and VGG move to their
 *    negative levels"), the data on the outputs (now inputs), then VDD to −48 V
 *    and VGG to −35 V (VBB +12 V, VCC 0 V) and the 3 ms program pulse;
 *  - VDD and VGG may be pulsed for at most 20 % of the time: one word every
 *    15 ms;
 *  - every address, 0 through 255, at least 32 times: 32 loops over the chip.
 *
 * 32 × 256 × 15 ms = 122.9 s: the data sheet's "Fast Programming: 2 Minutes
 * for all 2048 Bits". Then it reads every word back (verify).
 *
 *   const p = new PromProgrammer(sim);
 *   p.socket = chip;  p.buffer = image;  p.start();
 *   p.finished.on(({ ok, errors }) => …);
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import type { Eprom1702A } from './eprom';
import { WORDS } from './eprom';

export const PROGRAM_SPEC = {
  /** The program pulse. */
  pulseUs: ms(3),
  /** One word every 15 ms: VDD and VGG pulsed 20 % of the time. */
  periodUs: ms(15),
  dutyCycle: 0.2,
  loops: 32,
  /** Set-up and hold times from the timing table, µs. */
  addressComplementSetupUs: 25,
  addressComplementHoldUs: 25,
  addressTrueSetupUs: 10,
  addressTrueHoldUs: 10,
  dataSetupUs: 25,
  dataHoldUs: 10,
  supplySetupUs: 100,
  /** The voltages while programming. */
  VDD: -48,
  VGG: -35,
  VBB: 12,
  VCC: 0,
  VPROG: -48,
  /** A data input at this level programs a 1; ground leaves a 0. */
  dataOne: -48,
} as const;

/** The whole burn: 32 loops × 256 words × 15 ms. */
export const BURN_US: Time = PROGRAM_SPEC.loops * WORDS * PROGRAM_SPEC.periodUs;

export type ProgrammerState = 'idle' | 'burning' | 'verifying' | 'done' | 'failed' | 'stopped';

export interface PulseEvent {
  loop: number;
  addr: number;
  data: number;
  /** The pulse's start and end. */
  t0: Time;
  t1: Time;
}

export interface VerifyError {
  addr: number;
  want: number;
  got: number;
}

export class PromProgrammer {
  /** The chip in the ZIF socket, or null. */
  socket: Eprom1702A | null = null;
  /** What to burn, word by word. */
  buffer: number[] = new Array<number>(WORDS).fill(0);
  state: ProgrammerState = 'idle';
  /** The loop under way (1–32) and the word (0–255). */
  loop = 0;
  addr = 0;
  /** The last verify's mismatches. */
  errors: VerifyError[] = [];
  /** When the burn under way started (or the last one). */
  startedAt: Time | null = null;
  finishedAt: Time | null = null;
  /** Is the program pulse on now (for the lamps and the view)? */
  pulsing = false;
  readonly pulsed = new Emitter<PulseEvent>();
  readonly loopDone = new Emitter<{ loop: number; t: Time }>();
  readonly finished = new Emitter<{ ok: boolean; errors: VerifyError[]; t: Time }>();
  readonly changed = new Emitter<void>();
  private pending: EventHandle | null = null;

  constructor(readonly sim: Sim) {}

  get busy(): boolean {
    return this.state === 'burning' || this.state === 'verifying';
  }

  /** Bits the buffer wants as 0 that the chip already has as 1 (the burn could not clear them). */
  notBlankFor(): number {
    const chip = this.socket;
    if (!chip) return 0;
    let n = 0;
    for (let a = 0; a < WORDS; a++) {
      const extra = chip.read(a) & ~(this.buffer[a] ?? 0) & 0xff;
      for (let b = 0; b < 8; b++) n += (extra >> b) & 1;
    }
    return n;
  }

  /** Start burning the buffer into the chip in the socket. */
  start(): boolean {
    if (!this.socket || this.busy) return false;
    this.state = 'burning';
    this.loop = 1;
    this.addr = 0;
    this.errors = [];
    this.startedAt = this.sim.now;
    this.finishedAt = null;
    this.changed.emit();
    this.schedule(this.sim.now);
    return true;
  }

  /** Stop where it is (the chip is left part-programmed). */
  stop(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
    this.pulsing = false;
    if (this.busy) this.state = 'stopped';
    this.changed.emit();
  }

  /** Read every word back and compare it with the buffer. */
  verify(): VerifyError[] {
    const chip = this.socket;
    const errors: VerifyError[] = [];
    if (!chip) return errors;
    for (let a = 0; a < WORDS; a++) {
      const got = chip.read(a);
      const want = this.buffer[a] ?? 0;
      if (got !== want) errors.push({ addr: a, want, got });
    }
    this.errors = errors;
    return errors;
  }

  /** Words per loop × loops, and where it is: 0–1. */
  get progress(): number {
    if (this.state !== 'burning') return this.state === 'done' ? 1 : 0;
    return ((this.loop - 1) * WORDS + this.addr) / (PROGRAM_SPEC.loops * WORDS);
  }

  dispose(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
    this.pulsed.clear();
    this.loopDone.clear();
    this.finished.clear();
    this.changed.clear();
  }

  // one event at the start and one at the end of each word's pulse
  private schedule(at: Time): void {
    const t0 = at + PROGRAM_SPEC.supplySetupUs;
    this.pending = this.sim.at(
      t0,
      () => {
        this.pulsing = true;
        this.pending = this.sim.at(t0 + PROGRAM_SPEC.pulseUs, () => this.endPulse(at, t0), 'the program pulse ends');
      },
      'VDD to −48 V, VGG to −35 V: the program pulse',
    );
  }

  private endPulse(wordStart: Time, t0: Time): void {
    const chip = this.socket;
    this.pulsing = false;
    if (!chip) {
      this.state = 'failed';
      this.pending = null;
      this.changed.emit();
      return;
    }
    const data = this.buffer[this.addr] ?? 0;
    chip.pulse(this.addr, data, this.sim.now);
    this.pulsed.emit({ loop: this.loop, addr: this.addr, data, t0, t1: this.sim.now });
    this.addr++;
    if (this.addr >= WORDS) {
      this.loopDone.emit({ loop: this.loop, t: this.sim.now });
      this.addr = 0;
      this.loop++;
      if (this.loop > PROGRAM_SPEC.loops) {
        // all 32 loops done: read back
        this.state = 'verifying';
        this.changed.emit();
        this.pending = this.sim.at(
          wordStart + PROGRAM_SPEC.periodUs,
          () => {
            this.pending = null;
            const errors = this.verify();
            this.state = errors.length ? 'failed' : 'done';
            this.finishedAt = this.sim.now;
            this.changed.emit();
            this.finished.emit({ ok: !errors.length, errors, t: this.sim.now });
          },
          'the programmer reads every word back',
        );
        return;
      }
    }
    this.changed.emit();
    this.schedule(wordStart + PROGRAM_SPEC.periodUs);
  }
}
