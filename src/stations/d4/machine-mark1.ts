/**
 * The Harvard Mark I (IBM's Automatic Sequence Controlled Calculator, 1944) as
 * the bench's small model of it (headless), after its Manual of Operation
 * (Harvard, 1946).
 *
 *  - A storage COUNTER is 24 electromechanical counter wheels: 23 decimal digits
 *    and a sign. Every counter adds: a number read into it is added to what it
 *    holds. Each wheel's brushes are spun by the main drive through a clutch: to
 *    read in a 7 the clutch is engaged at "seven time" and knocked off at "zero
 *    time", so the wheel turns seven spots, a sixteenth of a cycle each. Carries
 *    follow later in the cycle.
 *  - The machine's cycle is 300 ms (200 a minute), divided into 16 points; the
 *    control tape steps one line a cycle.
 *  - The control tape has 24 holes a line in three fields: OUT (which unit reads
 *    out onto the bus), IN (which unit reads in from it) and MISC (an operation;
 *    a blank MISC means plus). Counters are coded in binary (counter 18 is holes
 *    5 and 2). OUT A, IN A with MISC 7 resets counter A. IN 7432 reads into the
 *    print counter; IN 752 with MISC 7 prints it on typewriter I.
 *  - Constant registers are rows of 24 dial switches, set by hand.
 *  - Times: addition and subtraction 1 cycle (0.3 s); multiplication 8 + n
 *    cycles (2.4 to 6.0 s); division 6 + 2n.
 *
 * The bench has 8 storage counters (the machine had 72), a few constant
 * registers (it had 60), the print counter and one typewriter (it had two).
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';

export const MARK1 = {
  cycle: ms(300),
  points: 16,
  /** "Zero time": the clutches are knocked off after ten spots. */
  zeroPoint: 10,
  /** The carries go in at these points. */
  carryPoint: 12,
  digits: 23,
  /** The typewriter prints this many characters a second (assumed). */
  typeRate: 8,
};
const SPOT = MARK1.cycle / MARK1.points;

export const PRINT_COUNTER_IN = 0b1001110; // holes 7, 4, 3, 2: "7432"
export const TYPEWRITER_I = 0b1010010; // holes 7, 5, 2: "752"
export const MISC_7 = 0b1000000; // hole 7
export const MISC_MINUS = 0b10000000; // the bench's own code for reading out negatively (hole 8)
/** The bench codes constant register k as hole 8 and k in binary (the real codes are not in the passages found). */
export const switchCode = (k: number) => 0b10000000 | k;

/** Hole numbers of a field, as the manual writes them: 18 → "52". */
export function holesOf(code: number): string {
  let s = '';
  for (let h = 8; h >= 1; h--) if (code & (1 << (h - 1))) s += String(h);
  return s;
}

export interface MarkLine {
  out: number | null;
  in: number | null;
  misc: number | null;
  note?: string;
}

/** A counter of 24 wheels: digits[0] the units … digits[22], digits[23] the sign (0 plus, 9 minus). */
export class Counter {
  readonly digits: number[] = new Array(24).fill(0);
  /** Each wheel's turning, in spots (it keeps counting up; the digit is this mod 10). */
  readonly wheels: Motion[];
  constructor(
    readonly sim: Sim,
    readonly name: string,
  ) {
    this.wheels = Array.from({ length: 24 }, () => new Motion(sim, 0));
  }
  /** The number it holds (nines' complement with the sign wheel at 9 for negatives). */
  value(): number {
    const neg = this.digits[23] === 9;
    let v = 0;
    for (let i = MARK1.digits - 1; i >= 0; i--) v = v * 10 + (neg ? 9 - this.digits[i] : this.digits[i]);
    return neg ? -v : v;
  }
  /** Set the digits at once (the bench set up as it was left). */
  set(x: number): void {
    const d = toDigits(x);
    for (let i = 0; i < 24; i++) {
      this.digits[i] = d[i];
      this.wheels[i].set(d[i]);
    }
  }
}

/** A number as 24 wheel digits: 23 places and the sign wheel, negatives in nines' complement. */
export function toDigits(x: number): number[] {
  const out = new Array(24).fill(0);
  let a = Math.round(Math.abs(x));
  for (let i = 0; i < MARK1.digits; i++) {
    out[i] = a % 10;
    a = Math.floor(a / 10);
  }
  if (x < 0) {
    for (let i = 0; i < MARK1.digits; i++) out[i] = 9 - out[i];
    out[23] = 9;
  }
  return out;
}

export type MarkState = 'stopped' | 'running' | 'printing' | 'done';

export interface MarkRecord {
  row: number;
  line: MarkLine;
  t0: Time;
  t1: Time;
  cycles: number;
  what: string;
  dest?: string;
  value?: number;
}

export class MarkOne {
  readonly counters: Counter[];
  readonly switches: number[];
  readonly printCounter: Counter;
  /** The control tape: one 24-hole line (OUT, IN, MISC) per row. */
  lines: MarkLine[] = [];
  state: MarkState = 'stopped';
  row = -1;
  cycles = 0;
  /** What typewriter I has typed, line by line. */
  readonly typed: string[] = [];
  /** The tape's travel, rows (continuous), for the view. */
  readonly tapeTravel: Motion;
  /** The main drive shaft's turning, in cycles (one turn a cycle), while it runs. */
  private shaftT0: Time = 0;
  readonly log: MarkRecord[] = [];
  readonly started = new Emitter<{ row: number; line: MarkLine; t: Time }>();
  readonly finished = new Emitter<MarkRecord>();
  readonly typedLine = new Emitter<string>();
  readonly ended = new Emitter<Time>();
  readonly changed = new Emitter<void>();
  private timers: EventHandle[] = [];

  constructor(
    readonly sim: Sim,
    lines: MarkLine[],
    switchCount: number,
  ) {
    this.counters = Array.from({ length: 8 }, (_, i) => new Counter(sim, `counter ${i + 1}`));
    this.printCounter = new Counter(sim, 'print counter I');
    this.switches = new Array(switchCount).fill(0);
    this.tapeTravel = new Motion(sim, 0);
    this.load(lines);
  }

  load(lines: MarkLine[]): void {
    this.lines = lines;
    this.row = -1;
  }

  /** The 24 holes of a line, as bits (OUT holes 1–8, IN 9–16, MISC 17–24). */
  holes(line: MarkLine): boolean[] {
    const f = (c: number | null) => Array.from({ length: 8 }, (_, k) => c !== null && ((c >> k) & 1) === 1);
    return [...f(line.out), ...f(line.in), ...f(line.misc)];
  }

  /** The shaft's angle in turns, for the view. */
  shaft(): number {
    return this.state === 'running' || this.state === 'printing' ? (this.sim.now - this.shaftT0) / MARK1.cycle : 0;
  }

  setSwitch(k: number, v: number): void {
    if (k >= 1 && k <= this.switches.length) this.switches[k - 1] = Math.max(0, Math.round(v));
    this.changed.emit();
  }

  run(): void {
    if (this.state === 'running' || this.state === 'printing') return;
    if (this.state === 'done') this.row = -1;
    this.state = 'running';
    this.shaftT0 = this.sim.now;
    this.changed.emit();
    this.next();
  }

  private next(): void {
    this.row++;
    if (this.row >= this.lines.length) {
      this.state = 'done';
      this.changed.emit();
      this.ended.emit(this.sim.now);
      return;
    }
    this.tapeTravel.go(this.row, SPOT * 3, 'inOut');
    this.execute(this.lines[this.row]);
  }

  private unitOf(code: number | null): { kind: 'counter'; c: Counter } | { kind: 'switch'; k: number } | { kind: 'print' } | { kind: 'type' } | null {
    if (code === null) return null;
    if (code === PRINT_COUNTER_IN) return { kind: 'print' };
    if (code === TYPEWRITER_I) return { kind: 'type' };
    if (code & 0b10000000) return { kind: 'switch', k: code & 0x7f };
    if (code >= 1 && code <= this.counters.length) return { kind: 'counter', c: this.counters[code - 1] };
    return null;
  }

  private readOut(code: number | null): number {
    const u = this.unitOf(code);
    if (!u) return 0;
    if (u.kind === 'counter') return u.c.value();
    if (u.kind === 'switch') return this.switches[u.k - 1] ?? 0;
    if (u.kind === 'print') return this.printCounter.value();
    return 0;
  }

  /** Add x into a counter over one cycle that starts now: the wheels turn on their clutches, then the carries. */
  private addInto(c: Counter, x: number): void {
    const t0 = this.sim.now;
    const inc = toDigits(x);
    const before = [...c.digits];
    // the arithmetic: decimal digits with the carries, nines' complement with the end-around carry
    const sum: number[] = new Array(24).fill(0);
    let carry = 0;
    const carries: number[] = new Array(24).fill(0);
    for (let i = 0; i < 24; i++) {
      const s = before[i] + inc[i] + carry;
      sum[i] = s % 10;
      carries[i] = carry;
      carry = s >= 10 ? 1 : 0;
    }
    if (carry) {
      // the end-around carry back into the units (nines' complement), as the counters' carry circuits gave
      let k = 0;
      let c2 = 1;
      while (c2 && k < 24) {
        const s = sum[k] + c2;
        sum[k] = s % 10;
        carries[k] += c2;
        c2 = s >= 10 ? 1 : 0;
        k++;
      }
    }
    for (let i = 0; i < 24; i++) {
      const d = inc[i];
      const w = c.wheels[i];
      const base = Math.round(w.target);
      if (d > 0) this.timers.push(this.sim.at(t0 + (MARK1.zeroPoint - d) * SPOT, () => w.go(base + d, d * SPOT, 'linear'), `${c.name}: wheel ${i} clutched`));
      if (carries[i] > 0) this.timers.push(this.sim.at(t0 + MARK1.carryPoint * SPOT, () => w.go(base + d + carries[i], SPOT, 'inOut'), `${c.name}: carry into wheel ${i}`));
    }
    // the counter holds the sum once the carries are in
    this.timers.push(this.sim.at(t0 + (MARK1.carryPoint + 1) * SPOT, () => {
      for (let i = 0; i < 24; i++) c.digits[i] = sum[i];
      this.changed.emit();
    }, `${c.name}: holds the sum`));
  }

  /** Reset a counter: its complement on ten is read in with the carries held off: every wheel runs on to 0. */
  private resetCounter(c: Counter): void {
    const t0 = this.sim.now;
    for (let i = 0; i < 24; i++) {
      const w = c.wheels[i];
      const base = Math.round(w.target);
      const d = (10 - (base % 10)) % 10;
      if (d > 0) this.timers.push(this.sim.at(t0 + (MARK1.zeroPoint - d) * SPOT, () => w.go(base + d, d * SPOT, 'linear'), `${c.name}: wheel ${i} runs to 0`));
    }
    this.timers.push(this.sim.at(t0 + (MARK1.carryPoint + 1) * SPOT, () => {
      c.digits.fill(0);
      this.changed.emit();
    }, `${c.name}: reset`));
  }

  private execute(line: MarkLine): void {
    const t0 = this.sim.now;
    this.started.emit({ row: this.row, line, t: t0 });
    this.changed.emit();
    const out = this.unitOf(line.out);
    const inn = this.unitOf(line.in);
    let what = '';
    let dest: string | undefined;
    let value: number | undefined;
    let cycles = 1;
    let extra: Time = 0;
    if (line.out !== null && line.out === line.in && line.misc === MISC_7 && out?.kind === 'counter') {
      what = `reset ${out.c.name}`;
      dest = out.c.name;
      value = 0;
      this.resetCounter(out.c);
    } else if (inn?.kind === 'type') {
      // print on typewriter I: what the print counter holds, its leading zeros dropped; the machine waits
      const text = String(Math.abs(this.printCounter.value()));
      what = `print ${text} on typewriter I`;
      value = this.printCounter.value();
      dest = 'typewriter I';
      extra = ((text.length + 2) / MARK1.typeRate) * 1e6;
      this.state = 'printing';
      this.timers.push(this.sim.after(extra, () => {
        this.typed.push(text);
        this.typedLine.emit(text);
        this.printCounter.set(0);
        this.state = 'running';
        this.changed.emit();
      }, 'the typewriter types the total'));
    } else if (inn && (inn.kind === 'counter' || inn.kind === 'print')) {
      const x = this.readOut(line.out) * (line.misc === MISC_MINUS ? -1 : 1);
      const c = inn.kind === 'counter' ? inn.c : this.printCounter;
      what = `${line.misc === MISC_MINUS ? 'subtract' : 'add'} ${Math.abs(x)} into ${c.name}`;
      dest = c.name;
      value = c.value() + x;
      this.addInto(c, x);
    } else {
      what = 'no operation';
    }
    const t1 = t0 + cycles * MARK1.cycle + extra;
    // the next line begins on the cycle after this one (after printing, on the next whole cycle)
    const wait = Math.ceil((t1 - t0) / MARK1.cycle) * MARK1.cycle;
    cycles = Math.round(wait / MARK1.cycle);
    this.timers.push(this.sim.at(t0 + wait, () => {
      this.cycles += cycles;
      const rec: MarkRecord = { row: this.row, line, t0, t1: this.sim.now, cycles, what, dest, value };
      this.log.push(rec);
      if (this.log.length > 2000) this.log.splice(0, this.log.length - 2000);
      this.finished.emit(rec);
      this.next();
    }, 'the tape steps to the next line'));
  }

  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.started.clear();
    this.finished.clear();
    this.typedLine.clear();
    this.ended.clear();
    this.changed.clear();
  }
}
