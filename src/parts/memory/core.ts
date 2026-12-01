/**
 * Magnetic core memory (Forrester's team, MIT, Whirlwind, 1953): tiny ferrite
 * rings threaded on a grid of wires, each holding one bit in the direction of
 * its magnetism. A stack of planes, one plane per bit of the word: word (x, y)
 * is the core where X wire x crosses Y wire y in every plane.
 *
 * The rule (coincident current):
 *  1. Half the current that flips a core goes down X wire x and half down Y
 *     wire y. Only the core at the crossing gets the whole current and can
 *     flip; the others on those wires get half, and do not.
 *  2. To READ, try to flip the word's cores to 0. In each plane where the core
 *     held a 1 it flips, and the change of flux sends a pulse down that
 *     plane's sense wire: that plane's bit is 1.
 *  3. The read has destroyed the 1s, so the machine WRITES THEM BACK: half
 *     currents the other way, toward 1, with a half current against them on
 *     the inhibit wire of every plane whose bit is 0, so those cores stay 0.
 *  4. The magnetism stays with the power off. (A cut between the read and the
 *     write-back loses that one word.)
 *
 * Between the sense wires and the inhibit wires stands a register of
 * flip-flops (`buffer`, optional): the sense pulses set it, and the write-back
 * is driven from it. Without one, the word is carried through the cycle as a
 * number.
 *
 * Whirlwind (Papian, "The MIT Magnetic-Core Memory", 1953): two banks of 32 ×
 * 32 × 17 (16 digits and a parity digit); "read-rewrite time, or cycle time,
 * is approximately 9 µsecs", data out "approximately 2 µsecs from the
 * beginning of the cycle"; cores switched in about 1.2 µs. The bench's stack is
 * 16 planes of 16 × 16 (the spec's plane, small enough to see each core).
 */
import { Emitter } from '../../core/emitter';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { QueuedStore, type MemoryAccess, type MemoryJob, type WordStoreModel } from './common';

export interface CoreSpec {
  x: number;
  y: number;
  /** Planes: digits in a word. */
  planes: number;
  /** Words the bench uses (the first ones). */
  words: number;
  /** The read-rewrite cycle, µs. */
  cycleUs: Time;
  /** From the start of the cycle to the data in the register, µs. */
  dataAtUs: Time;
  /** A core's switching time, µs. */
  switchUs: Time;
}

export const WHIRLWIND_CORE: CoreSpec = { x: 16, y: 16, planes: 16, words: 32, cycleUs: 9, dataAtUs: 2, switchUs: 1.2 };

/** The steps of one cycle, from its start (µs). The 9 µs and the 2 µs are Papian's; the split between them is the bench's. */
export const CORE_STEPS = {
  readOn: 0,
  /** Cores holding a 1 flip to 0 over the switching time; sense pulses come out. */
  senseAt: 0.6,
  dataAt: 2,
  readOff: 3,
  writeOn: 4.5,
  writeOff: 7.5,
} as const;

export type CorePhase = 'idle' | 'read' | 'sense' | 'gap' | 'write' | 'recover';

export interface CoreCycle {
  op: 'read' | 'write';
  addr: number;
  x: number;
  y: number;
  t0: Time;
  /** The word as it was before (what the read found). */
  found: number;
  /** The word written back (read: the same; write: the new one). With a buffer, what the buffer holds when the write currents come on. */
  rewrite: number;
}

/**
 * The register between the sense amplifiers and the inhibit drivers (K-7):
 * Whirlwind's "storage-buffer register", its parity register, "a 16-digit
 * flip-flop storage register" (Report R-221, 1954). A read pulses its clear
 * line as the read currents go on ("MS Rd., PAR Clear"); the strobed sense
 * pulses "set the buffer register to the just-extracted number"; the write-back
 * is driven "FROM BUFFER REG." by its ZERO lines, an inhibit current in every
 * plane whose digit is 0 (Papian 1953, R-221 Fig. 39). A write loads the new
 * word into it first. The flip-flop part's FlipFlopRegister is one.
 */
export interface CoreBuffer {
  /** The clear line: every digit to 0. */
  clear(): void;
  /** The strobe: pulses from the sense gates of these planes set their digits to 1. */
  setDigits(planes: readonly number[]): void;
  /** Clear, then read in a word (a write's new word, from the CPU). */
  load(word: number): void;
  /** The word it holds now: its 0 digits put the inhibit current on their planes. */
  readonly value: number;
}

export class CoreStack extends QueuedStore implements WordStoreModel {
  readonly kind = 'core';
  readonly name = 'Magnetic core';
  readonly words: number;
  readonly bits: number;
  /** Each core's magnetism: 1 or 0, by plane, then y, then x. */
  readonly cores: Uint8Array;
  /** The memory register (what the sense amplifiers latched). */
  register = 0;
  /**
   * The buffer register of flip-flops, if the bench has built one (K-7; null:
   * the word is carried through the cycle as a number). With it, a read
   * clears it, the strobe sets it from the sense pulses, the word out is what
   * it holds at the data time, and the write-back is driven from it.
   */
  buffer: CoreBuffer | null = null;
  /** The cycle under way (for the view: currents, flips, sense pulses). */
  cycle: CoreCycle | null = null;
  /** Fires at each step of a cycle (for the Wire lens). */
  readonly step = new Emitter<{ name: keyof typeof CORE_STEPS | 'end'; cycle: CoreCycle; t: Time }>();

  constructor(
    sim: Sim,
    readonly spec: CoreSpec = WHIRLWIND_CORE,
  ) {
    super(sim);
    this.words = spec.words;
    this.bits = spec.planes;
    this.cores = new Uint8Array(spec.planes * spec.x * spec.y);
  }

  /** Word address to its X and Y wires. */
  xy(addr: number): { x: number; y: number } {
    return { x: addr % this.spec.x, y: Math.floor(addr / this.spec.x) % this.spec.y };
  }

  core(plane: number, x: number, y: number): number {
    return this.cores[(plane * this.spec.y + y) * this.spec.x + x];
  }

  private setCore(plane: number, x: number, y: number, v: number): void {
    this.cores[(plane * this.spec.y + y) * this.spec.x + x] = v;
  }

  peek(addr: number): number | null {
    const { x, y } = this.xy(addr);
    let v = 0;
    for (let p = 0; p < this.bits; p++) v += this.core(p, x, y) * 2 ** p;
    return v;
  }

  private setWord(x: number, y: number, v: number): void {
    for (let p = 0; p < this.bits; p++) this.setCore(p, x, y, Math.floor(v / 2 ** p) % 2);
  }

  waitFor(): Time {
    return 0;
  }

  /** Where the cycle under way is at time t. */
  phaseAt(t: Time = this.sim.now): CorePhase {
    const c = this.cycle;
    if (!c) return 'idle';
    const dt = t - c.t0;
    if (dt < CORE_STEPS.senseAt) return 'read';
    if (dt < CORE_STEPS.readOff) return 'sense';
    if (dt < CORE_STEPS.writeOn) return 'gap';
    if (dt < CORE_STEPS.writeOff) return 'write';
    return 'recover';
  }

  /** The current on an X or Y wire at time t, in half-select units: −1 read (toward 0), +1 write (toward 1), 0 none. */
  lineCurrent(axis: 'x' | 'y', i: number, t: Time = this.sim.now): number {
    const c = this.cycle;
    if (!c || (axis === 'x' ? c.x : c.y) !== i) return 0;
    const dt = t - c.t0;
    if (dt >= CORE_STEPS.readOn && dt < CORE_STEPS.readOff) return -1;
    if (dt >= CORE_STEPS.writeOn && dt < CORE_STEPS.writeOff) return 1;
    return 0;
  }

  /** Is plane p's inhibit wire carrying its half current at time t (writing a 0 there)? */
  inhibit(p: number, t: Time = this.sim.now): boolean {
    const c = this.cycle;
    if (!c) return false;
    const dt = t - c.t0;
    return dt >= CORE_STEPS.writeOn && dt < CORE_STEPS.writeOff && Math.floor(c.rewrite / 2 ** p) % 2 === 0;
  }

  /** Did plane p's sense wire see a pulse in the cycle under way (its core held a 1)? */
  sensed(p: number): boolean {
    const c = this.cycle;
    return !!c && Math.floor(c.found / 2 ** p) % 2 === 1;
  }

  protected begin(j: MemoryJob): void {
    const t0 = this.sim.now;
    const { x, y } = this.xy(j.addr);
    const found = this.peek(j.addr) ?? 0;
    const cyc: CoreCycle = { op: j.op, addr: j.addr, x, y, t0, found, rewrite: j.op === 'read' ? found : j.value };
    this.cycle = cyc;
    this.active = { op: j.op, addr: j.addr, requestedAt: j.requestedAt, startsAt: t0, endsAt: t0 + this.spec.cycleUs };
    this.changed.emit();
    const S = CORE_STEPS;
    const buf = this.buffer;
    // with a buffer register: a read clears it as the read currents go on; a write loads the new word into it
    if (buf) {
      if (j.op === 'read') buf.clear();
      else buf.load(j.value);
    }
    this.step.emit({ name: 'readOn', cycle: cyc, t: t0 });
    // the cores holding a 1 flip to 0: the word is gone from the plane
    this.at(t0 + S.senseAt, () => {
      this.setWord(x, y, 0);
      // the strobe: the sense pulses set the buffer's digits (a write's read half only clears the cores)
      if (buf && j.op === 'read') buf.setDigits(Array.from({ length: this.bits }, (_, p) => p).filter((p) => Math.floor(found / 2 ** p) % 2 === 1));
      this.step.emit({ name: 'senseAt', cycle: cyc, t: this.sim.now });
      this.changed.emit();
    }, 'the selected cores flip to 0; sense pulses');
    this.at(t0 + S.dataAt, () => {
      this.register = buf ? buf.value : found;
      this.step.emit({ name: 'dataAt', cycle: cyc, t: this.sim.now });
    }, 'the sense amplifiers latch the word');
    this.at(t0 + S.readOff, () => this.step.emit({ name: 'readOff', cycle: cyc, t: this.sim.now }), 'read currents off');
    this.at(t0 + S.writeOn, () => {
      // the write-back is driven from the buffer: an inhibit current on every plane whose digit is 0
      if (buf) cyc.rewrite = buf.value;
      this.step.emit({ name: 'writeOn', cycle: cyc, t: this.sim.now });
    }, 'write currents on, inhibit on the 0 planes');
    // half currents toward 1; inhibit keeps the 0 planes at 0
    this.at(t0 + S.writeOn + this.spec.switchUs / 2, () => {
      this.setWord(x, y, cyc.rewrite);
      this.changed.emit();
    }, 'the cores without inhibit flip back to 1');
    this.at(t0 + S.writeOff, () => this.step.emit({ name: 'writeOff', cycle: cyc, t: this.sim.now }), 'write currents off');
    this.at(t0 + this.spec.cycleUs, () => {
      this.step.emit({ name: 'end', cycle: cyc, t: this.sim.now });
      this.cycle = null;
      const a: MemoryAccess = {
        op: j.op,
        addr: j.addr,
        // a read's word is what the register latched (with a buffer, what its flip-flops held at the data time)
        value: j.op === 'read' ? (buf ? this.register : found) : j.value,
        requestedAt: j.requestedAt,
        startedAt: t0,
        doneAt: this.sim.now,
        wait: t0 - j.requestedAt,
        note: j.op === 'read' ? `word ${j.addr}: read (destroyed) at ${S.senseAt} µs, written back by ${S.writeOff} µs` : `word ${j.addr}: cleared, then written`,
      };
      this.finish(a);
    }, 'the cycle ends');
  }

  fill(values: readonly number[]): void {
    values.forEach((v, i) => {
      const { x, y } = this.xy(i);
      this.setWord(x, y, v);
    });
    this.changed.emit();
  }

  powerOff(): void {
    if (!this.powered) return;
    // the magnetism stays; only a word read and not yet written back is lost (its cores are at 0)
    this.powered = false;
    this.cancelAll();
    this.cycle = null;
    this.changed.emit();
  }

  powerOn(): void {
    if (this.powered) return;
    this.powered = true;
    this.changed.emit();
  }
}
