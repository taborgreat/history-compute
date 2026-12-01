/**
 * Zuse's machine as the bench's small model of it (headless): the Z3 (v2) in
 * relays, the Z1 (v1) in sliding plates and pins. The same architecture both
 * (Rojas 1997, 2014): a memory of words, two floating-point registers R1 and
 * R2 in the arithmetic unit, a reader for the punched 35 mm film, one
 * instruction a row of eight holes, and a sequencer that steps the machine
 * through clocked cycles.
 *
 * The bench's memory has 8 words (the Z3 had 64, the Z1 16): the "8 registers".
 *
 * Instructions (the Z3's, Rojas 1997, Table 1):
 *   Lu     read the keyboard into R1 (the machine stops; the operator keys four digits and an exponent)
 *   Ld     show R1 on the lamps (the machine stops; the operator writes it down); R1 := 0
 *   Pr z   load word z: into R1 if R1 is free, else into R2
 *   Ps z   store R1 in word z; R1 := 0
 *   Ls1    R1 := R1 + R2      Ls2  R1 := R1 − R2      Lm  R1 := R1 × R2      Li  R1 := R1 ÷ R2
 *   Lw     R1 := √R1 (the Z3 only)
 * After an arithmetic instruction R2 is cleared and the next load goes to R2; after a store or a
 * display R1 is cleared and the next load goes to R1. There is no jump.
 *
 * Cycles: Z3 at 5.33 a second (3 s for a multiplication, 16 cycles): load 1, store 1, add 3,
 * subtract 4 or 5, multiply 16, divide 18, square root 20, keyboard and lamps 9 to 41. Z1 (the
 * Berlin reconstruction, run at 1 a second, though Zuse aimed at 4): add 5, subtract 6,
 * multiply 20, divide 21.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import { PaperTape, TapeReader } from '../../parts/paper-tape/model';
import { PinRegister, RelayRegister, type WordStore } from './store';
import {
  add,
  decode,
  div,
  encode,
  fromBits,
  isZero,
  mul,
  readCycles,
  showCycles,
  sqrt,
  sub,
  toBits,
  wordBits,
  Z1_FORMAT,
  Z3_FORMAT,
  zuseZero,
  type DecimalEntry,
  type ZuseFormat,
  type ZuseNumber,
} from './zuse';

export type ZuseOp = 'Lu' | 'Ld' | 'Pr' | 'Ps' | 'Ls1' | 'Ls2' | 'Lm' | 'Li' | 'Lw';

export interface ZuseInstruction {
  op: ZuseOp;
  /** Word 1 … 8 for Pr and Ps. */
  z?: number;
  /** What this line is for, in the program listing. */
  note?: string;
}

/** The eight holes of each instruction, as Rojas gives them: opcode, then the address for Pr and Ps. */
export const OPCODES: Record<Exclude<ZuseOp, 'Pr' | 'Ps'>, string> = {
  Lu: '01110000',
  Ld: '01111000',
  Lm: '01001000',
  Li: '01010000',
  Lw: '01011000',
  Ls1: '01100000',
  Ls2: '01101000',
};

export function instructionHoles(ins: ZuseInstruction): string {
  if (ins.op === 'Pr' || ins.op === 'Ps') return (ins.op === 'Pr' ? '11' : '10') + (ins.z ?? 0).toString(2).padStart(6, '0');
  return OPCODES[ins.op];
}

/** A row of the film as the paper-tape part keeps it: channel k (1 … 8) is bit k − 1. */
export function holesToRow(holes: string): number {
  let n = 0;
  for (let k = 0; k < holes.length; k++) if (holes[k] === '1') n |= 1 << k;
  return n;
}
export function rowToInstruction(row: number): ZuseInstruction | null {
  const holes = Array.from({ length: 8 }, (_, k) => ((row >> k) & 1 ? '1' : '0')).join('');
  if (holes.startsWith('11')) return { op: 'Pr', z: parseInt(holes.slice(2), 2) };
  if (holes.startsWith('10')) return { op: 'Ps', z: parseInt(holes.slice(2), 2) };
  for (const [op, code] of Object.entries(OPCODES)) if (code === holes) return { op: op as ZuseOp };
  return null;
}

export interface ZuseTech {
  kind: 'mechanical' | 'relay';
  label: string;
  format: ZuseFormat;
  /** One machine cycle. */
  cycle: Time;
  /** Parts of a cycle: the Z3's five stages, the Z1's four engagements. */
  phases: number;
  cycles: Record<'Pr' | 'Ps' | 'Ls1' | 'Lm' | 'Li' | 'Lw', number> & { Ls2: [number, number] };
  hasSqrt: boolean;
}

/** The Z3: 5.33 cycles a second (16 cycles, 3 s, for a multiplication), five stages a cycle. */
export const Z3: ZuseTech = {
  kind: 'relay',
  label: 'Z3 (1941): relays',
  format: Z3_FORMAT,
  cycle: sec(3) / 16,
  phases: 5,
  cycles: { Pr: 1, Ps: 1, Ls1: 3, Ls2: [4, 5], Lm: 16, Li: 18, Lw: 20 },
  hasSqrt: true,
};

/** The Z1 as the Berlin reconstruction runs: a cycle a second, four engagements a cycle. */
export const Z1: ZuseTech = {
  kind: 'mechanical',
  label: 'Z1 (1938): sliding plates',
  format: Z1_FORMAT,
  cycle: sec(1),
  phases: 4,
  cycles: { Pr: 1, Ps: 1, Ls1: 5, Ls2: [6, 6], Lm: 20, Li: 21, Lw: 0 },
  hasSqrt: false,
};

export type MachineState = 'stopped' | 'running' | 'waiting for a number' | 'showing a result' | 'done';

export interface ExecRecord {
  row: number;
  ins: ZuseInstruction;
  t0: Time;
  t1: Time;
  cycles: number;
  r1: number;
  r2: number;
  /** The word written, if any. */
  wrote?: { where: string; value: number };
}

export class ZuseMachine {
  readonly memory: WordStore[];
  readonly r1: WordStore;
  readonly r2: WordStore;
  readonly tape: PaperTape;
  readonly reader: TapeReader;
  readonly width: number;
  state: MachineState = 'stopped';
  /** The tape row being worked (−1 before the first). */
  row = -1;
  current: ZuseInstruction | null = null;
  cycles = 0;
  /** Where the next load goes. */
  loadTo: 'R1' | 'R2' = 'R1';
  /** The lamp panel: the last number shown (null: dark). */
  lamps: number | null = null;
  /** The keyboard: the last number keyed. */
  keyed: DecimalEntry | null = null;
  readonly log: ExecRecord[] = [];
  readonly started = new Emitter<{ row: number; ins: ZuseInstruction; t: Time }>();
  readonly finished = new Emitter<ExecRecord>();
  readonly halted = new Emitter<'key' | 'read'>();
  readonly ended = new Emitter<Time>();
  readonly changed = new Emitter<void>();
  /** The cycle clock: cycles counted since the start, for the view's sequencer wheel. */
  private t0: Time = 0;
  private timers: EventHandle[] = [];
  private resume: (() => void) | null = null;
  // the numbers as the registers hold them (the stores hold the bits; these keep the format's view)

  constructor(
    readonly sim: Sim,
    readonly tech: ZuseTech,
    program: ZuseInstruction[],
  ) {
    this.width = wordBits(tech.format);
    const mk = (name: string): WordStore => (tech.kind === 'relay' ? new RelayRegister(sim, name, this.width) : new PinRegister(sim, name, this.width));
    this.memory = Array.from({ length: 8 }, (_, i) => mk(`word ${i + 1}`));
    this.r1 = mk('R1');
    this.r2 = mk('R2');
    // R1 and R2 start cleared: zero is the exponent −64 (the Z1 had no zero; its registers start at 1 × 2^−64)
    // cleared as the machine is switched on (taking a stage's time, so the relays really pull in)
    const z = toBits(zuseZero(), tech.format);
    const clear = tech.kind === 'relay' ? (2 * tech.cycle) / tech.phases : tech.cycle / tech.phases;
    this.r1.write(z, clear);
    this.r2.write(z, clear);
    for (const w of this.memory) w.write(z, clear);
    this.tape = new PaperTape(8, 'program film');
    this.load(program);
    this.reader = new TapeReader(sim, { senseUs: 0, motionUs: tech.cycle / 3 });
    this.reader.load(this.tape);
    this.reader.tapeOut.on((e) => {
      this.state = 'done';
      this.current = null;
      this.ended.emit(e.t);
      this.changed.emit();
    });
  }

  /** Punch a program onto a fresh film (with a few blank rows of leader). */
  load(program: ZuseInstruction[]): void {
    this.program = program;
    this.tape.rows.length = 0;
    this.tape.times.length = 0;
    for (const ins of program) this.tape.append(holesToRow(instructionHoles(ins)));
  }
  program: ZuseInstruction[] = [];

  /** The number a store holds now. */
  value(s: WordStore): number {
    return decode(fromBits(s.bits(), this.tech.format), this.tech.format);
  }
  number(s: WordStore): ZuseNumber {
    return fromBits(s.bits(), this.tech.format);
  }

  /** Start (or go on after a stop at the end of the film: from the start again). */
  run(): void {
    if (this.state === 'running' || this.state === 'waiting for a number' || this.state === 'showing a result') return;
    if (this.state === 'done') this.reader.load(this.tape);
    this.state = 'running';
    this.t0 = this.sim.now;
    this.reader.start((code) => this.execute(code));
    this.changed.emit();
  }

  /** The cycle count as a continuous number, for the sequencer's wheel. */
  phase(): number {
    return this.state === 'running' ? (this.sim.now - this.t0) / this.tech.cycle : 0;
  }

  /** The operator keyed a number at a Lu stop. */
  keyIn(entry: DecimalEntry): boolean {
    if (this.state !== 'waiting for a number' || !this.resume) return false;
    this.keyed = entry;
    const go = this.resume;
    this.resume = null;
    this.state = 'running';
    go();
    this.changed.emit();
    return true;
  }

  /** The operator has written down what the lamps show at a Ld stop: go on. */
  proceed(): boolean {
    if (this.state !== 'showing a result' || !this.resume) return false;
    const go = this.resume;
    this.resume = null;
    this.state = 'running';
    go();
    this.changed.emit();
    return true;
  }

  private after(dt: Time, fn: () => void, label: string): void {
    this.timers.push(this.sim.after(dt, fn, label));
  }

  private phaseTime(k: number): Time {
    return (this.tech.cycle * k) / this.tech.phases;
  }

  /** Write a number into a store during the write-back part of the cycle that ends at `end`. */
  private writeBack(s: WordStore, n: ZuseNumber, end: Time): void {
    const span = this.tech.kind === 'relay' ? this.phaseTime(2) : this.phaseTime(1);
    const at = Math.max(this.sim.now, end - span);
    this.timers.push(this.sim.at(at, () => s.write(toBits(n, this.tech.format), span), `${s.name}: the word goes in`));
  }

  private execute(code: number): void {
    const ins = rowToInstruction(code);
    this.row = this.reader.position;
    this.current = ins;
    const t0 = this.sim.now;
    if (!ins) {
      // a row with no instruction in it (leader): the film steps on
      this.reader.ready();
      return;
    }
    this.started.emit({ row: this.row, ins, t: t0 });
    this.changed.emit();
    const f = this.tech.format;
    const C = this.tech.cycle;
    const r1 = () => this.number(this.r1);
    const r2 = () => this.number(this.r2);
    const zero = zuseZero();
    const done = (cycles: number, wrote?: ExecRecord['wrote']) => {
      this.after(cycles * C, () => {
        this.cycles += cycles;
        const rec: ExecRecord = { row: this.row, ins, t0, t1: this.sim.now, cycles, r1: this.value(this.r1), r2: this.value(this.r2), wrote };
        this.log.push(rec);
        if (this.log.length > 2000) this.log.splice(0, this.log.length - 2000);
        this.finished.emit(rec);
        this.changed.emit();
        this.reader.ready();
      }, `${ins.op} done`);
    };
    switch (ins.op) {
      case 'Pr': {
        const w = this.memory[(ins.z ?? 1) - 1];
        const dest = this.loadTo === 'R1' ? this.r1 : this.r2;
        const n = this.number(w);
        this.writeBack(dest, n, t0 + C);
        this.loadTo = 'R2';
        done(this.tech.cycles.Pr, { where: dest.name, value: decode(n, f) });
        return;
      }
      case 'Ps': {
        const w = this.memory[(ins.z ?? 1) - 1];
        const n = r1();
        // the word goes into memory, then R1 is cleared
        const span = this.tech.kind === 'relay' ? this.phaseTime(2) : this.phaseTime(1);
        this.timers.push(this.sim.at(t0 + this.phaseTime(1), () => w.write(toBits(n, f), span), `${w.name}: stored`));
        this.writeBack(this.r1, zero, t0 + C);
        this.loadTo = 'R1';
        done(this.tech.cycles.Ps, { where: w.name, value: decode(n, f) });
        return;
      }
      case 'Ls1':
      case 'Ls2':
      case 'Lm':
      case 'Li':
      case 'Lw': {
        if (ins.op === 'Lw' && !this.tech.hasSqrt) {
          done(1);
          return;
        }
        const a = r1();
        const b = r2();
        let res: ZuseNumber;
        let cycles: number;
        if (ins.op === 'Ls1') {
          res = add(a, b, f);
          cycles = this.tech.cycles.Ls1;
        } else if (ins.op === 'Ls2') {
          res = sub(a, b, f);
          // a result smaller than the larger argument needs a further shift: one cycle more
          const [c0, c1] = this.tech.cycles.Ls2;
          cycles = !isZero(res) && res.exp < Math.max(a.exp, b.exp) ? c1 : c0;
        } else if (ins.op === 'Lm') {
          res = mul(a, b, f);
          cycles = this.tech.cycles.Lm;
        } else if (ins.op === 'Li') {
          res = div(a, b, f);
          cycles = this.tech.cycles.Li;
        } else {
          res = sqrt(a, f);
          cycles = this.tech.cycles.Lw;
        }
        this.writeBack(this.r1, res, t0 + cycles * C);
        this.writeBack(this.r2, zero, t0 + cycles * C);
        this.loadTo = 'R2';
        done(cycles, { where: 'R1', value: decode(res, f) });
        return;
      }
      case 'Lu': {
        // the machine stops for the operator to key a number in
        this.state = 'waiting for a number';
        this.resume = () => {
          const e = this.keyed ?? { digits: 0, exp: 0 };
          const n = encode(e.digits * Math.pow(10, e.exp), f);
          const cycles = readCycles(e);
          const t1 = this.sim.now;
          this.writeBack(this.r1, n, t1 + cycles * C);
          this.writeBack(this.r2, zero, t1 + cycles * C);
          this.loadTo = 'R2';
          this.after(cycles * C, () => {
            this.cycles += cycles;
            const rec: ExecRecord = { row: this.row, ins, t0, t1: this.sim.now, cycles, r1: decode(n, f), r2: 0, wrote: { where: 'R1', value: decode(n, f) } };
            this.log.push(rec);
            this.finished.emit(rec);
            this.changed.emit();
            this.reader.ready();
          }, 'Lu: the number is in R1');
        };
        this.halted.emit('key');
        this.changed.emit();
        return;
      }
      case 'Ld': {
        const x = this.value(this.r1);
        const cycles = showCycles(x);
        this.after(cycles * C, () => {
          this.cycles += cycles;
          this.lamps = x;
          this.writeBack(this.r1, zero, this.sim.now + this.phaseTime(2));
          this.loadTo = 'R1';
          this.state = 'showing a result';
          this.resume = () => {
            const rec: ExecRecord = { row: this.row, ins, t0, t1: this.sim.now, cycles, r1: 0, r2: this.value(this.r2), wrote: { where: 'the lamps', value: x } };
            this.log.push(rec);
            this.finished.emit(rec);
            this.changed.emit();
            this.reader.ready();
          };
          this.halted.emit('read');
          this.changed.emit();
        }, 'Ld: the result is on the lamps');
        return;
      }
    }
  }

  dispose(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.reader.dispose();
    for (const s of [...this.memory, this.r1, this.r2]) s.dispose();
    this.started.clear();
    this.finished.clear();
    this.halted.clear();
    this.ended.clear();
    this.changed.clear();
  }
}
