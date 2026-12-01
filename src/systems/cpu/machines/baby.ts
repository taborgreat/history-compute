/**
 * The Manchester Baby (the Small-Scale Experimental Machine), as it ran its
 * first program on 21 June 1948. Exact:
 *
 *  - 32 words of 32 bits on one Williams tube (the store, S), one line on a
 *    second tube (the accumulator, A), two on a third (control: CI and PI).
 *    Digit 0 is the least significant and stands on the LEFT of the tube; it is
 *    also written first ('00011' is 24). Numbers are 32-bit two's complement
 *    ("the complement"); carries off the top are lost.
 *  - An instruction: line number in digits 0–4, function number in 13–15.
 *    0 JMP  S to Cl      CI ← [S]
 *    1 JRP  Add S to Cl  CI ← CI + [S]
 *    2 LDN  -S to C      A ← −[S]
 *    3 STO  c to S       [S] ← A
 *    4 SUB  Sub S        A ← A − [S]      (5 is SUB too: the lowest function digit is not decoded)
 *    6 CMP  Test         if A < 0, the next instruction is skipped
 *    7 STP  Stop         stop; the neon lights
 *  - A bar of four beats: S1 adds 1 to CI (2 if the last Test found A
 *    negative), A1 reads the line CI into PI, S2 sets PI's line and function on
 *    the staticisor, A2 obeys it. So CI holds the address of the instruction
 *    last obeyed, the first instruction is in line 1, and a jump stores its
 *    target − 1. A beat is 36 digit periods (32 digits and 4 for the flyback).
 *  - The operator's panel: 32 "typewriter" buttons that write a 1 (or, with
 *    Erase, a 0) into the line being accessed, five line switches and three
 *    function switches, Man/Auto, Write/Erase, the Run/Stop switch (CS), the
 *    single-shot key (KC), and the clearing keys KCC (control and
 *    accumulator), KAC (accumulator), KSC (store), KLC (line).
 *
 * Sources: Williams, Kilburn & Tootill, "Universal High-Speed Digital
 * Computers: A Small-Scale Experimental Machine", Proc. IEE 98 Pt II (1951);
 * C. P. Burton, SSEM Programmer's Reference Manual (1997); G. C. Tootill,
 * "The Original Original Program", Resurrection 20 (1998), and his notebook
 * (18/7/48); Burton's notes in D. Sharp's simulator documentation (2001).
 */
import { Emitter } from '../../../core/emitter';
import type { PaperColumn, PaperValue } from '../../../core/paper';
import type { Time } from '../../../core/time';
import { binaryLsbFirst, signed } from '../bits';
import { WordMemory } from '../memory';
import type { CpuRunner } from '../runner';
import type { CycleRecord, Decoded, Executed, Machine, MemWrite, Phase, Preview, RegChange, RegisterSpec } from '../types';

export const BABY_LINES = 32;
export const BABY_BITS = 32;
/** Digit periods in a beat: 32 digits and 4 for the time base's flyback (IEE 1951). */
export const DIGITS_PER_BEAT = 36;
/** Beats in a bar (one instruction): S1, A1, S2, A2. */
export const BEATS_PER_BAR = 4;

/**
 * The digit period, µs. 10 µs is the reference manual's (and the 1998
 * replica's); on 21 June 1948 it was probably 8.5–9.5 µs and was changed often;
 * the 52-minute run implies about 10.3 µs (Tootill 1998).
 */
export const DIGIT_PERIODS = {
  'iee-1951': 8.5,
  reference: 10,
  'run-52-minutes': 10.33,
} as const;
export type DigitPeriodId = keyof typeof DIGIT_PERIODS;

export type BabyOp = 'JMP' | 'JRP' | 'LDN' | 'STO' | 'SUB' | 'CMP' | 'STP';

export interface BabyFunction {
  f: number;
  op: BabyOp;
  /** As Tootill's notebook wrote it (C is the accumulator, Cl control). */
  notebook: (s: number) => string;
  /** As the 1951 IEE paper wrote it (A the accumulator, C control). */
  iee: string;
  meaning: (s: number) => string;
  /** Uses the store line given in the instruction. */
  usesLine: boolean;
}

export const BABY_FUNCTIONS: readonly BabyFunction[] = [
  { f: 0, op: 'JMP', notebook: (s) => `${s} to Cl`, iee: 's, C', meaning: (s) => `CI ← [${s}]`, usesLine: true },
  { f: 1, op: 'JRP', notebook: (s) => `Add ${s} to Cl`, iee: 'c+s, C', meaning: (s) => `CI ← CI + [${s}]`, usesLine: true },
  { f: 2, op: 'LDN', notebook: (s) => `-${s} to C`, iee: '-s, A', meaning: (s) => `A ← −[${s}]`, usesLine: true },
  { f: 3, op: 'STO', notebook: (s) => `c to ${s}`, iee: 'a, S', meaning: (s) => `[${s}] ← A`, usesLine: true },
  { f: 4, op: 'SUB', notebook: (s) => `Sub ${s}`, iee: 'a-s, A', meaning: (s) => `A ← A − [${s}]`, usesLine: true },
  { f: 5, op: 'SUB', notebook: (s) => `Sub ${s}`, iee: 'a-s, A', meaning: (s) => `A ← A − [${s}] (function 5 obeys as 4)`, usesLine: true },
  { f: 6, op: 'CMP', notebook: () => 'Test', iee: 'Test', meaning: () => 'skip the next instruction if A < 0', usesLine: false },
  { f: 7, op: 'STP', notebook: () => 'Stop', iee: 'Stop', meaning: () => 'stop, and light the neon', usesLine: false },
];

const OP_CODE: Record<BabyOp, number> = { JMP: 0, JRP: 1, LDN: 2, STO: 3, SUB: 4, CMP: 6, STP: 7 };

/** An instruction word: line number in digits 0–4, function number in digits 13–15. */
export function babyWord(op: BabyOp, line = 0): number {
  return ((line & 31) | (OP_CODE[op] << 13)) >>> 0;
}

/** The line number and function number an instruction word holds. */
export function babyFields(word: number): { line: number; f: number } {
  return { line: word & 31, f: (word >>> 13) & 7 };
}

export function decodeBaby(word: number): Decoded {
  const { line, f } = babyFields(word);
  const fn = BABY_FUNCTIONS[f];
  return {
    op: fn.op,
    text: fn.usesLine ? `${fn.op} ${line}` : fn.op,
    original: fn.notebook(line),
    addr: fn.usesLine ? line : undefined,
    meaning: fn.meaning(line),
  };
}

/** The instruction digits as the notebook wrote them: line digits then function digits, least significant first ('00011 010'). */
export function babyInstructionBits(word: number): string {
  const { line, f } = babyFields(word);
  return `${binaryLsbFirst(line, 5)} ${binaryLsbFirst(f, 3)}`;
}

/** A 32-bit word as a signed decimal number. */
export function babyNumber(word: number): number {
  return signed(word, 32);
}

/**
 * A program line in a listing: 'LDN 24', 'CMP', 'NUM -262144', or blank.
 * (For writing the period programs down in code; the Baby itself had no
 * assembler: every bit went in by hand.)
 */
export function babyLine(src: string): number {
  const t = src.trim().toUpperCase();
  if (t === '' || t === '-') return 0;
  const m = /^([A-Z]{3})(?:\s+(-?\d+))?$/.exec(t);
  if (!m) throw new Error(`not a Baby instruction: '${src}'`);
  const [, op, n] = m;
  if (op === 'NUM') return Number(n ?? 0) >>> 0;
  if (!(op in OP_CODE)) throw new Error(`unknown Baby order '${op}'`);
  return babyWord(op as BabyOp, Number(n ?? 0));
}

export interface BabyOptions {
  /** Digit period, µs (default 10, the reference manual's). */
  digitUs?: number;
}

export type Stat = 'auto' | 'man';
export type WriteErase = 'write' | 'erase';
export type MonitorChoice = 'S' | 'A' | 'C';

/**
 * The machine. Its state is the three tubes (store, accumulator, control), the
 * test flip-flop, the stop flip-flop, and the panel's switches (which change
 * what it does: the line and function switches gate the staticisor; Man
 * obeys the instruction set on them; buttons held while it runs write into
 * every line it touches).
 */
export class Baby implements Machine {
  readonly name = 'Manchester Baby (SSEM), 1948';
  readonly paperTitle = 'The Baby: one row per instruction (bar)';
  readonly store = new WordMemory('store', BABY_LINES, BABY_BITS);
  readonly memories = [this.store];
  readonly registers: RegisterSpec[] = [
    { id: 'A', label: 'Accumulator (A)', bits: 32 },
    { id: 'CI', label: 'Control instruction (CI)', bits: 32, hint: 'the line of the instruction last obeyed' },
    { id: 'PI', label: 'Present instruction (PI)', bits: 32 },
  ];
  readonly changed = new Emitter<void>();

  A = 0;
  CI = 0;
  PI = 0;
  /** The test flip-flop: set when a Test finds A negative; the next S1 adds 2 instead of 1. */
  testFF = false;
  /** The stop flip-flop: set by a Stop order; the neon lights; pre-pulses are cut off until KC. */
  stopFF = false;
  /** CI's function digits (13–15) were not zero: the machine could not go on. */
  hung = false;

  // the panel's switches that change how the machine works
  stat: Stat = 'auto';
  writeErase: WriteErase = 'write';
  /** Line switches 0–4 (on = closed): in Auto they must all be on; in Man they set the line. */
  lineSwitches = 31;
  /** Function switches 13–15 (as a number 0–7). */
  funcSwitches = 7;
  /** Typewriter buttons held down (digit numbers). */
  readonly held = new Set<number>();

  digitUs: number;

  constructor(opts: BabyOptions = {}) {
    this.digitUs = opts.digitUs ?? DIGIT_PERIODS.reference;
  }

  get beatUs(): Time {
    return DIGITS_PER_BEAT * this.digitUs;
  }

  get barUs(): Time {
    return BEATS_PER_BAR * this.beatUs;
  }

  get halted(): boolean {
    return this.stopFF || this.hung;
  }

  get haltReason(): string | null {
    return this.hung ? 'hung: CI’s function digits were not zero' : this.stopFF ? 'stop' : null;
  }

  reg(id: string): number {
    return id === 'A' ? this.A : id === 'CI' ? this.CI : id === 'PI' ? this.PI : 0;
  }

  /** What S1 will add to CI. */
  get increment(): number {
    return this.testFF ? 2 : 1;
  }

  /** The line the staticisor would give for these line digits (in Auto, an open line switch forces its digit to 0). */
  private gateLine(line: number): number {
    return this.stat === 'man' ? this.lineSwitches : line & this.lineSwitches;
  }

  private gateFunc(f: number): number {
    return this.stat === 'man' ? this.funcSwitches : f & this.funcSwitches;
  }

  /** The line the typewriter writes into while the machine is stopped: the line switches in Man, CI's line in Auto. */
  actionLine(): number {
    return this.stat === 'man' ? this.lineSwitches : this.CI & this.lineSwitches & 31;
  }

  preview(): Preview | null {
    if (this.halted) return null;
    const beat = this.beatUs;
    const ci = (this.CI + this.increment) >>> 0;
    const fetchLine = this.gateLine(ci & 31);
    const word = this.store.read(fetchLine);
    const { line, f } = babyFields(word);
    const s = this.gateLine(line);
    const fn = BABY_FUNCTIONS[this.gateFunc(f)];
    const decoded = decodeBaby(((s & 31) | (fn.f << 13)) >>> 0);
    const phases: Phase[] = [
      { name: 'S1', kind: 'other', at: 0, dur: beat, label: `CI ${this.CI} + ${this.increment} → ${ci}` },
      { name: 'A1', kind: 'fetch', at: beat, dur: beat, addr: fetchLine, label: `line ${fetchLine} → PI` },
      { name: 'S2', kind: 'decode', at: 2 * beat, dur: beat, label: `PI → staticisor: line ${s}, function ${fn.f} (${fn.op})` },
      { name: 'A2', kind: 'execute', at: 3 * beat, dur: beat, addr: s, label: decoded.meaning },
    ];
    return { pc: fetchLine, word, decoded, phases, duration: 4 * beat };
  }

  execute(): Executed {
    const regs: RegChange[] = [];
    const writes: MemWrite[] = [];
    const A0 = this.A;
    const CI0 = this.CI;
    const PI0 = this.PI;
    // S1: CI + 1 (or + 2 after a Test that found A negative)
    this.CI = (this.CI + this.increment) >>> 0;
    this.testFF = false;
    if ((this.CI >>> 13) & 7) {
      this.hung = true;
      regs.push({ id: 'CI', before: CI0, after: this.CI });
      return { pc: this.CI & 31, word: 0, decoded: decodeBaby(0), regs, writes, halt: 'hang', note: 'CI’s digits 13–15 not zero: the machine hangs' };
    }
    // A1: the line in CI into PI
    const fetchLine = this.gateLine(this.CI & 31);
    this.PI = this.store.read(fetchLine);
    this.typewriterOnAction(fetchLine, writes);
    // S2: PI (or, in Man, the switches) on the staticisor
    const { line, f } = babyFields(this.PI);
    const s = this.gateLine(line);
    const fn = BABY_FUNCTIONS[this.gateFunc(f)];
    const decoded = decodeBaby(((s & 31) | (fn.f << 13)) >>> 0);
    let halt: string | undefined;
    let note: string | undefined;
    // A2: obey it
    switch (fn.op) {
      case 'JMP':
        this.CI = this.store.read(s);
        break;
      case 'JRP':
        this.CI = (this.CI + this.store.read(s)) >>> 0;
        break;
      case 'LDN':
        this.A = -this.store.read(s) >>> 0;
        break;
      case 'STO': {
        const before = this.store.read(s);
        const after = this.store.write(s, this.A, decoded.text);
        if (before !== after) writes.push({ memory: 'store', addr: s, before, after });
        break;
      }
      case 'SUB':
        this.A = (this.A - this.store.read(s)) >>> 0;
        break;
      case 'CMP':
        if (this.A >>> 31) {
          this.testFF = true;
          note = 'A is negative: the next instruction is skipped';
        }
        break;
      case 'STP':
        this.stopFF = true;
        halt = 'stop';
        note = 'Stop: the neon lights';
        break;
    }
    this.typewriterOnAction(s, writes);
    if (this.A !== A0) regs.push({ id: 'A', before: A0, after: this.A });
    if (this.CI !== CI0) regs.push({ id: 'CI', before: CI0, after: this.CI });
    if (this.PI !== PI0) regs.push({ id: 'PI', before: PI0, after: this.PI });
    return { pc: fetchLine, word: this.PI, decoded, regs, writes, halt, note };
  }

  /** Buttons held while it runs write into every action line it touches (after the line is read). */
  private typewriterOnAction(line: number, writes: MemWrite[]): void {
    if (!this.held.size) return;
    const before = this.store.read(line);
    let v = before;
    for (const k of this.held) v = this.writeErase === 'write' ? (v | (1 << k)) >>> 0 : (v & ~(1 << k)) >>> 0;
    if (v !== before) {
      this.store.write(line, v, 'typewriter');
      writes.push({ memory: 'store', addr: line, before, after: v });
    }
  }

  /** Clear the stop flip-flop (the next pre-pulse, KC, puts the neon out). */
  resume(): void {
    if (!this.stopFF) return;
    this.stopFF = false;
    this.changed.emit();
  }

  // --- the panel's keys that change the tubes (CS and KC drive the runner: see BabyPanel) ---------
  /** A typewriter button: writes a 1 (Write) or a 0 (Erase) into digit k of the action line. */
  typewriter(k: number): void {
    if (k < 0 || k >= BABY_BITS) return;
    const line = this.actionLine();
    const v = this.store.read(line);
    const nv = this.writeErase === 'write' ? (v | (1 << k)) >>> 0 : (v & ~(1 << k)) >>> 0;
    this.store.write(line, nv, 'typewriter');
    this.changed.emit();
  }

  /** KCC: clear control (CI and PI) and the accumulator. */
  kcc(): void {
    this.CI = 0;
    this.PI = 0;
    this.A = 0;
    this.testFF = false;
    this.hung = false;
    this.changed.emit();
  }

  /** KAC: clear the accumulator. */
  kac(): void {
    this.A = 0;
    this.changed.emit();
  }

  /** KSC: clear the store (the whole tube shows dots: zeros). */
  ksc(): void {
    this.store.clear('KSC');
    this.changed.emit();
  }

  /** KLC: clear the action line. */
  klc(): void {
    this.store.write(this.actionLine(), 0, 'KLC');
    this.changed.emit();
  }

  setLineSwitch(k: number, on: boolean): void {
    this.lineSwitches = on ? this.lineSwitches | (1 << k) : this.lineSwitches & ~(1 << k);
    this.changed.emit();
  }

  /** Set all five line switches to a line number (in Man). */
  setLineNumber(n: number): void {
    this.lineSwitches = n & 31;
    this.changed.emit();
  }

  setFuncSwitch(k: number, on: boolean): void {
    this.funcSwitches = on ? this.funcSwitches | (1 << k) : this.funcSwitches & ~(1 << k);
    this.changed.emit();
  }

  setStat(s: Stat): void {
    this.stat = s;
    this.changed.emit();
  }

  setWriteErase(w: WriteErase): void {
    this.writeErase = w;
    this.changed.emit();
  }

  /** Put a whole store image in at once (tests, and the bench's "load at once" shortcut: the real Baby had no loader). */
  loadImage(words: readonly number[]): void {
    this.store.clear('load');
    this.store.load(words, 0, 'load');
    this.changed.emit();
  }

  // --- the Paper sheet -------------------------------------------------------------------------
  paperColumns(): PaperColumn[] {
    return [
      { key: 'ci', label: 'CI', hint: 'The line the instruction came from (CI after S1 added 1, or 2 after a Test)' },
      { key: 'bits', label: 'instruction', hint: 'Its line digits and function digits, least significant first, as the notebook wrote them' },
      { key: 'order', label: 'order', hint: 'As Tootill’s notebook wrote it, and the modern mnemonic' },
      { key: 'a', label: 'A', hint: 'The accumulator after the instruction, as a signed number' },
      { key: 'mem', label: 'store changed', hint: 'A line written: line ← new value' },
      { key: 'test', label: 'test', hint: 'A Test that found A negative sets the flip-flop: the next S1 adds 2', predict: false },
    ];
  }

  paperRow(rec: CycleRecord): Record<string, PaperValue> {
    const w = rec.writes[0];
    return {
      ci: rec.pc,
      bits: babyInstructionBits(rec.word),
      order: `${rec.decoded.original}  (${rec.decoded.text})`,
      a: babyNumber(this.A),
      mem: w ? `${w.addr} ← ${babyNumber(w.after)}` : '',
      test: rec.decoded.op === 'CMP' ? (this.testFF ? 'A < 0: skip' : 'A ≥ 0') : '',
    };
  }
}

/**
 * The run controls: the Run/Stop switch (CS) and the single-shot key (KC),
 * which drive the machine's pre-pulses (here, the runner).
 */
export class BabyPanel {
  cs: 'stop' | 'run' = 'stop';
  monitor: MonitorChoice = 'S';
  readonly changed = new Emitter<void>();

  constructor(
    readonly baby: Baby,
    readonly runner: CpuRunner<Baby>,
  ) {
    runner.changed.on(() => this.changed.emit());
  }

  /** CS: Run lets the pre-pulses through (the machine runs); Stop cuts them off after the bar under way. */
  setCS(v: 'stop' | 'run'): void {
    if (v === this.cs) return;
    this.cs = v;
    if (v === 'run') {
      if (!this.baby.halted) this.runner.run();
    } else this.runner.stop();
    this.changed.emit();
  }

  /**
   * KC, the single pre-pulse: with CS at Stop it obeys one instruction. After a
   * Stop order it puts the neon out and obeys the next instruction (and with
   * CS at Run the machine goes on running).
   */
  kc(): void {
    if (this.baby.hung) return;
    if (this.baby.stopFF) {
      this.baby.resume();
      if (this.cs === 'run') this.runner.run();
      else this.runner.step();
      return;
    }
    if (this.cs === 'stop' && !this.runner.running) this.runner.step();
  }

  setMonitor(m: MonitorChoice): void {
    this.monitor = m;
    this.changed.emit();
  }

  /** A typewriter button pressed (and held: while the machine runs it writes into every line touched). */
  press(k: number): void {
    if (this.runner.running) this.baby.held.add(k);
    else this.baby.typewriter(k);
    this.changed.emit();
  }

  release(k: number): void {
    this.baby.held.delete(k);
    this.changed.emit();
  }
}
