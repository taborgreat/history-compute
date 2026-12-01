/**
 * DEC PDP-1 (1959–1960) on the stored-program framework: 18-bit words in ones'
 * complement, 4,096 words of core with a 5 µs memory cycle, multi-level
 * indirect addressing, the skip, shift and operate groups, the one-channel
 * sequence break, and the in-out transfers G2 needs: the Type 30 precision CRT
 * (dpy), the console typewriter (tyi, tyo), check status (cks), and the
 * Spacewar! control boxes read with iot 11.
 *
 * Instruction set, timings and semantics from the PDP-1 Handbook (DEC,
 * F-15, 1960–63; the simh wiki transcription): memory reference 10 µs (jmp,
 * jsp 5), +5 µs per level of indirect addressing, law/skip/shift/operate/iot
 * 5 µs, xct 5 µs plus the instruction executed, mul 14–25 µs and div 30–40 µs
 * with the automatic multiply-divide (here 20 and 35; 12 on a divide
 * overflow), mus and dis 10 µs when programmed multiply-divide is selected.
 * Type 30: X from AC bits 0–9 and Y from IO bits 0–9 (ones' complement,
 * origin at the centre), 20,000 points a second. Bit numbering is DEC's: bit
 * 0 is the sign (most significant), bit 17 the least significant.
 *
 *   const pdp1 = new Pdp1(sim, { display: (x, y, b) => face.plot(x / 512, y / 512, b) });
 *   pdp1.core.load(assemblePdp1(src).words);  pdp1.PC = 0o200;
 *   const runner = new CpuRunner(sim, pdp1, { paper });  runner.run();
 *   pdp1.strike(0o61);                       // a typewriter key: 'a' in concise code
 *
 * It can run ahead of the clock (the runner's `ahead`, `lean`): its in-out
 * timing reads the machine's own time (`execTime`), dpy and tyo reach outside
 * (`touchesOutside`: every point and every character at its exact time), and
 * `peekNext` looks at the next instruction without building a preview.
 */
import { Emitter } from '../../../core/emitter';
import type { PaperColumn, PaperValue } from '../../../core/paper';
import type { EventHandle, Sim } from '../../../core/sim';
import { ms, type Time } from '../../../core/time';
import { WordMemory } from '../memory';
import type { CycleRecord, Decoded, Executed, Machine, MemWrite, NextStep, Phase, Preview, RegChange, RegisterSpec } from '../types';

export const PDP1_WORD = 0o777777;
const SIGN = 0o400000;
const MAG = 0o377777;
const NO_REGS: RegChange[] = [];
/** The memory cycle (read and rewrite), µs. */
export const PDP1_CYCLE_US = 5;
/** One point on the Type 30: 20,000 points a second. */
export const TYPE30_POINT_US = 50;
/** The console typewriter types about ten characters a second. */
export const TYPEWRITER_CHAR_US = ms(100);
/** A sequence break stores AC, PC and IO in 0, 1 and 2: 15 µs. */
export const BREAK_US = 15;

// --- ones' complement helpers (exported for tests and the station) ------------------------------
export function onesNeg(v: number): number {
  return ~v & PDP1_WORD;
}
export function isMinus(v: number): boolean {
  return (v & SIGN) !== 0;
}
/** The word's value (−0 reads as 0). */
export function onesValue(v: number): number {
  return isMinus(v) ? -(~v & MAG) : v & MAG;
}
/** A number as an 18-bit ones' complement word (it must fit in 17 bits of magnitude). */
export function onesWord(n: number): number {
  const m = Math.min(MAG, Math.abs(Math.trunc(n)));
  return n < 0 ? ~m & PDP1_WORD : m;
}
/** A 10-bit display coordinate (AC or IO bits 0–9) as a number, −511..511. */
export function displayCoord(word: number): number {
  const c = (word >> 8) & 0o1777;
  return c & 0o1000 ? -(~c & 0o777) : c;
}

function add1(a: number, b: number): { r: number; carry: boolean } {
  let s = a + b;
  const carry = s > PDP1_WORD;
  if (carry) s = (s & PDP1_WORD) + 1;
  return { r: s & PDP1_WORD, carry };
}

export interface Pdp1Options {
  /** A Type 30 point: x and y in display units (−511..511), brightness 0–1. */
  display?: (x: number, y: number, brightness: number) => void;
  /** The typewriter prints the six-bit concise code. */
  typeOut?: (code: number) => void;
  /** iot 11: the control boxes' switches (Spacewar!'s reading: player 1 in bits 0–3, player 2 in 14–17). */
  controls?: () => number;
  /** 'automatic': mul and div (the multiply-divide option; MIT's machine had it from the turn of 1962/63). 'programmed': mus and dis. */
  multiplyDivide?: 'automatic' | 'programmed';
  /** Core size in words (4,096 standard). */
  words?: number;
}

type Kind = 'mem' | 'jump' | 'law' | 'skip' | 'shift' | 'opr' | 'iot' | 'break' | 'bad';

interface Plan {
  kind: Kind;
  op: string;
  /** Effective address after indirection (memory reference), else the address field. */
  y: number;
  defers: number;
  duration: Time;
  phases: Phase[];
  decoded: Decoded;
  /** For xct: the executed instruction's plan. */
  inner?: Plan & { word: number };
}

// --- mnemonics ----------------------------------------------------------------------------------
const MEM_OPS: Record<number, string> = {
  0o02: 'and', 0o04: 'ior', 0o06: 'xor', 0o10: 'xct', 0o16: 'cal', 0o20: 'lac', 0o22: 'lio', 0o24: 'dac', 0o26: 'dap',
  0o30: 'dip', 0o32: 'dio', 0o34: 'dzm', 0o40: 'add', 0o42: 'sub', 0o44: 'idx', 0o46: 'isp', 0o50: 'sad', 0o52: 'sas',
  0o54: 'mul', 0o56: 'div', 0o60: 'jmp', 0o62: 'jsp',
};
const SHIFTS: Record<number, string> = { 0o1: 'ral', 0o2: 'ril', 0o3: 'rcl', 0o5: 'sal', 0o6: 'sil', 0o7: 'scl', 0o11: 'rar', 0o12: 'rir', 0o13: 'rcr', 0o15: 'sar', 0o16: 'sir', 0o17: 'scr' };
const IOT_NAMES: Record<number, string> = { 0o03: 'tyo', 0o04: 'tyi', 0o07: 'dpy', 0o11: 'iot 11', 0o33: 'cks', 0o54: 'lsm', 0o55: 'esm', 0o56: 'cbs' };

function oct(n: number, digits = 6): string {
  return n.toString(8).padStart(digits, '0');
}

function popcount9(w: number): number {
  let n = 0;
  for (let k = 0; k < 9; k++) if ((w >> k) & 1) n++;
  return n;
}

/** The instruction as PDP-1 programmers wrote it ('lac i 1234', 'sza sma', 'ral 3s', 'dpy'). */
export function disassemblePdp1(word: number, pdp1?: { multiplyDivide: 'automatic' | 'programmed' }): string {
  const opField = (word >> 12) & 0o77;
  const op = opField & 0o76;
  const i = opField & 1;
  const y = word & 0o7777;
  const yo = y.toString(8);
  if (op === 0o16 && i) return `jda ${yo}`;
  if (op === 0o70) return `law ${i ? 'i ' : ''}${yo}`;
  if (op === 0o64) {
    const parts: string[] = [];
    if (word & 0o100) parts.push('sza');
    if (word & 0o200) parts.push('spa');
    if (word & 0o400) parts.push('sma');
    if (word & 0o1000) parts.push('szo');
    if (word & 0o2000) parts.push('spi');
    const s = (word >> 3) & 7;
    if (s) parts.push(`szs ${s}0`);
    const f = word & 7;
    if (f) parts.push(`szf ${f}`);
    return (parts.length ? parts.join(' ') : 'skp') + (i ? ' i' : '');
  }
  if (op === 0o66) {
    const sub = (word >> 9) & 0o17;
    const name = SHIFTS[sub] ?? 'sft';
    return `${name} ${popcount9(word)}s`;
  }
  if (op === 0o76) {
    const parts: string[] = [];
    if (word & 0o200) parts.push('cla');
    if (word & 0o4000) parts.push('cli');
    if (word & 0o2000) parts.push('lat');
    if (word & 0o100) parts.push('lap');
    if (word & 0o1000) parts.push('cma');
    if (word & 0o400) parts.push('hlt');
    const f = word & 0o17;
    if (f) parts.push(f & 0o10 ? `stf ${f & 7}` : `clf ${f}`);
    return parts.length ? parts.join(' ') : 'nop';
  }
  if (op === 0o72) {
    const dev = word & 0o77;
    const name = IOT_NAMES[dev] ?? `iot ${dev.toString(8)}`;
    if (dev === 0o07) {
      const inten = (word >> 6) & 7;
      return `dpy${i ? '' : '-i'}${inten ? ` ${inten}00` : ''}`;
    }
    if (dev === 0) return i ? 'iot i (wait)' : 'iot 0';
    return name;
  }
  let name = MEM_OPS[op];
  if (!name) return `${oct(word)} ?`;
  if (op === 0o54 && pdp1?.multiplyDivide === 'programmed') name = 'mus';
  if (op === 0o56 && pdp1?.multiplyDivide === 'programmed') name = 'dis';
  return `${name}${i && op !== 0o16 ? ' i' : ''} ${yo}`;
}

export class Pdp1 implements Machine {
  readonly name = 'DEC PDP-1';
  readonly paperTitle = 'PDP-1: one row per instruction';
  readonly core: WordMemory;
  readonly memories: WordMemory[];
  readonly registers: RegisterSpec[] = [
    { id: 'AC', label: 'Accumulator', bits: 18 },
    { id: 'IO', label: 'In-out register', bits: 18 },
    { id: 'PC', label: 'Program counter', bits: 12 },
    { id: 'OV', label: 'Overflow', bits: 1 },
    { id: 'PF', label: 'Program flags 1–6', bits: 6 },
  ];
  readonly changed = new Emitter<void>();
  /** Every point the Type 30 plots (display units), as it is plotted. */
  readonly plotted = new Emitter<{ x: number; y: number; brightness: number; t: Time }>();
  /** Every code typed out on the typewriter. */
  readonly typed = new Emitter<{ code: number; t: Time }>();
  readonly multiplyDivide: 'automatic' | 'programmed';

  AC = 0;
  IO = 0;
  PC = 0;
  OV = 0;
  /** Program flags 1–6, as bits 1..6 (bit k = flag k). */
  flags = 0;
  /** Console switches. */
  testWord = 0;
  senseSwitches = 0;
  halted = false;
  private reason: string | null = null;

  // devices
  /** The typewriter buffer (six-bit concise code of the last key struck) and the type-in status bit. */
  typeBuffer = 0;
  typeInStatus = false;
  /** Busy until this time typing out. */
  private typeOutBusyUntil: Time = 0;
  /** A point given without the in-out wait, still settling (it is lost if another dpy comes first). */
  private pendingPoint: EventHandle | null = null;
  /** In-out sync: a completion pulse that has come back (for iot 730000). */
  private ioSyncAt: Time | null = null;
  lostPoints = 0;
  points = 0;
  // the one-channel sequence break
  sbmOn = false;
  private sbBusy = false;
  private sbRequest = false;
  /** A break latched at the end of an instruction: the next "instruction" is the break (so preview and execute agree). */
  private sbPending = false;
  /** Plans that depend only on the instruction word (no indirection, no device, no divide), by word. */
  private readonly planCache = new Map<number, Plan>();
  /** The plan the last preview (or peekNext) made, reused by execute: its address, its word and the plan. */
  private lastPc = -1;
  private lastWord = -1;
  private lastPlan: Plan | null = null;
  /**
   * The machine's own time, kept by the runner (Machine.execTime): when the
   * next instruction begins, or when the one being executed ends. The in-out
   * timing reads it (the typewriter busy, a point settling), not sim.now, so
   * the runner can run the PDP-1 ahead of the clock between events (G2 at a
   * fast clock); points and typed characters still happen at their own times
   * (`touchesOutside`).
   */
  execTime: Time = 0;
  /** Set by the runner: nothing will read this instruction's record, so the registers it changed are not listed. */
  lean = false;
  private readonly nextInfo: NextStep = { pc: 0, duration: 0, outside: false };

  constructor(
    readonly sim: Sim,
    readonly opts: Pdp1Options = {},
  ) {
    this.core = new WordMemory('core', opts.words ?? 4096, 18);
    this.memories = [this.core];
    this.multiplyDivide = opts.multiplyDivide ?? 'automatic';
  }

  get haltReason(): string | null {
    return this.halted ? (this.reason ?? 'halt') : null;
  }

  reg(id: string): number {
    switch (id) {
      case 'AC':
        return this.AC;
      case 'IO':
        return this.IO;
      case 'PC':
        return this.PC;
      case 'OV':
        return this.OV;
      default:
        return this.flags >> 1;
    }
  }

  flag(n: number): boolean {
    return ((this.flags >> n) & 1) === 1;
  }

  // --- the console and the devices ---------------------------------------------------------------
  /** A key struck on the console typewriter: the code goes into its buffer, program flag 1 and the type-in status are set, and a sequence break is requested. */
  strike(code: number): void {
    this.typeBuffer = code & 0o77;
    this.typeInStatus = true;
    this.flags |= 1 << 1;
    this.sbRequest = true;
    this.changed.emit();
  }

  /** Start at an address (the console's Start: clears the overflow, as the handbook says). */
  start(addr: number): void {
    this.PC = addr & 0o7777;
    this.OV = 0;
    this.halted = false;
    this.reason = null;
    this.sbBusy = false;
    this.sbRequest = false;
    this.sbPending = false;
    this.changed.emit();
  }

  /** Stop and clear the registers and devices (before reading in another program). */
  reset(): void {
    this.AC = 0;
    this.IO = 0;
    this.OV = 0;
    this.flags = 0;
    this.typeInStatus = false;
    this.sbmOn = false;
    this.sbBusy = false;
    this.sbRequest = false;
    this.sbPending = false;
    this.ioSyncAt = null;
    if (this.pendingPoint) this.sim.cancel(this.pendingPoint);
    this.pendingPoint = null;
    this.changed.emit();
  }

  resume(): void {
    this.halted = false;
    this.reason = null;
    this.changed.emit();
  }

  /** Halt from outside (the Stop key). */
  stop(reason = 'stopped'): void {
    this.halted = true;
    this.reason = reason;
    this.changed.emit();
  }

  /** Check status: IO bits 0–6 (light pen, reader, typewriter free, key struck, punch free), at the machine's own time. */
  status(): number {
    let s = 0;
    if (this.execTime >= this.typeOutBusyUntil) s |= 1 << (17 - 2);
    if (this.typeInStatus) s |= 1 << (17 - 3);
    s |= 1 << (17 - 4); // the punch is free
    return s;
  }

  // --- the cycle -----------------------------------------------------------------------------------
  preview(): Preview | null {
    if (this.halted) return null;
    if (this.breakDue()) {
      return {
        pc: this.PC,
        word: 0,
        decoded: { op: 'break', text: 'sequence break', meaning: 'AC → 0, PC → 1, IO → 2, jump to 3' },
        duration: BREAK_US,
        phases: [
          { name: 'break 1', kind: 'other', at: 0, dur: 5, addr: 0, label: 'AC → location 0' },
          { name: 'break 2', kind: 'other', at: 5, dur: 5, addr: 1, label: 'PC (and overflow) → location 1' },
          { name: 'break 3', kind: 'other', at: 10, dur: 5, addr: 2, label: 'IO → location 2' },
        ],
      };
    }
    const word = this.core.read(this.PC);
    const p = this.planFor(word, this.PC);
    this.keepPlan(this.PC, word, p);
    return { pc: this.PC, word, decoded: p.decoded, duration: p.duration, phases: p.phases };
  }

  /** For running ahead: the next instruction's address and time, and whether it reaches outside, without building a preview. */
  peekNext(): NextStep | null {
    if (this.halted) return null;
    const n = this.nextInfo;
    n.pc = this.PC;
    if (this.breakDue()) {
      n.duration = BREAK_US;
      n.outside = false;
      return n;
    }
    const word = this.core.read(this.PC);
    const p = this.planFor(word, this.PC);
    this.keepPlan(this.PC, word, p);
    n.duration = p.duration;
    n.outside = this.reachesOutside(p, word);
    return n;
  }

  /** A point on the Type 30 or a character typed out (also by xct) reaches the world outside the machine: it runs at its exact time. */
  touchesOutside(p: Preview): boolean {
    if (p.decoded.op === 'break') return false;
    const plan = this.lastPlan && this.lastPc === p.pc && this.lastWord === p.word ? this.lastPlan : this.planFor(p.word, p.pc);
    return this.reachesOutside(plan, p.word);
  }

  private reachesOutside(p: Plan, word: number): boolean {
    if (p.kind === 'iot') {
      const dev = word & 0o77;
      return dev === 0o07 || dev === 0o03;
    }
    return p.inner ? this.reachesOutside(p.inner, p.inner.word) : false;
  }

  private keepPlan(pc: number, word: number, p: Plan): void {
    this.lastPc = pc;
    this.lastWord = word;
    this.lastPlan = p;
  }

  execute(): Executed {
    const pc = this.PC;
    const before = this.lean ? null : { AC: this.AC, IO: this.IO, PC: this.PC, OV: this.OV, PF: this.flags >> 1 };
    const writes: MemWrite[] = [];
    if (this.breakDue()) {
      this.write(0, this.AC, 'break', writes);
      this.write(1, (this.OV ? SIGN : 0) | this.PC, 'break', writes);
      this.write(2, this.IO, 'break', writes);
      this.PC = 3;
      this.sbBusy = true;
      this.sbRequest = false;
      this.sbPending = false;
      return { pc, word: 0, decoded: { op: 'break', text: 'sequence break' }, regs: before ? this.regChanges(before) : NO_REGS, writes, note: 'sequence break: the typewriter' };
    }
    const word = this.core.read(pc);
    const p = this.lastPlan && this.lastPc === pc && this.lastWord === word ? this.lastPlan : this.planFor(word, pc);
    this.lastPlan = null;
    let note: string | undefined;
    this.PC = (pc + 1) & 0o7777;
    const r = this.run(p, word, pc, writes);
    if (r) note = r;
    // a break request is honoured after the instruction under way completes
    if (this.sbmOn && !this.sbBusy && this.sbRequest) this.sbPending = true;
    const ex: Executed = { pc, word, decoded: p.decoded, regs: before ? this.regChanges(before) : NO_REGS, writes, note };
    if (this.halted) ex.halt = this.reason ?? 'hlt';
    return ex;
  }

  /** Execute one planned instruction (the PC already advanced). Returns a note for the Paper row. */
  private run(p: Plan, word: number, pc: number, writes: MemWrite[]): string | undefined {
    const y = p.y;
    switch (p.kind) {
      case 'mem':
        return this.memRef(p.op, y, writes, p);
      case 'jump':
        return this.jump(p.op, y, word, pc, p, writes);
      case 'law':
        this.AC = word & 0o10000 ? onesNeg(word & 0o7777) : word & 0o7777;
        return undefined;
      case 'skip':
        if (this.skipCondition(word)) this.PC = (this.PC + 1) & 0o7777;
        return undefined;
      case 'shift':
        this.shift(word);
        return undefined;
      case 'opr':
        return this.operate(word);
      case 'iot':
        return this.iot(word, p);
      default:
        this.halted = true;
        this.reason = `unassigned order ${oct(word)}`;
        return this.reason;
    }
  }

  private memRef(op: string, y: number, writes: MemWrite[], p: Plan): string | undefined {
    const m = () => this.core.read(y);
    switch (op) {
      case 'and':
        this.AC &= m();
        break;
      case 'ior':
        this.AC |= m();
        break;
      case 'xor':
        this.AC ^= m();
        break;
      case 'lac':
        this.AC = m();
        break;
      case 'lio':
        this.IO = m();
        break;
      case 'dac':
        this.write(y, this.AC, p.decoded.text, writes);
        break;
      case 'dap':
        this.write(y, (m() & 0o770000) | (this.AC & 0o7777), p.decoded.text, writes);
        break;
      case 'dip':
        this.write(y, (m() & 0o7777) | (this.AC & 0o770000), p.decoded.text, writes);
        break;
      case 'dio':
        this.write(y, this.IO, p.decoded.text, writes);
        break;
      case 'dzm':
        this.write(y, 0, p.decoded.text, writes);
        break;
      case 'add': {
        const a = this.AC;
        const b = m();
        let { r } = add1(a, b);
        if (isMinus(a) === isMinus(b) && isMinus(r) !== isMinus(a)) this.OV = 1;
        if (r === PDP1_WORD) r = 0;
        this.AC = r;
        break;
      }
      case 'sub': {
        const a = this.AC;
        const b = m();
        let { r } = add1(a, onesNeg(b));
        if (isMinus(a) !== isMinus(b) && isMinus(r) !== isMinus(a)) this.OV = 1;
        if (r === PDP1_WORD && !(a === PDP1_WORD && b === 0)) r = 0;
        this.AC = r;
        break;
      }
      case 'idx':
      case 'isp': {
        let { r } = add1(m(), 1);
        if (r === PDP1_WORD) r = 0;
        this.write(y, r, p.decoded.text, writes);
        this.AC = r;
        if (op === 'isp' && !isMinus(r)) this.PC = (this.PC + 1) & 0o7777;
        break;
      }
      case 'sad':
        if (this.AC !== m()) this.PC = (this.PC + 1) & 0o7777;
        break;
      case 'sas':
        if (this.AC === m()) this.PC = (this.PC + 1) & 0o7777;
        break;
      case 'mul':
        if (this.multiplyDivide === 'automatic') this.multiply(m());
        else this.multiplyStep(m());
        break;
      case 'div':
        if (this.multiplyDivide === 'automatic') return this.divide(m());
        this.divideStep(m());
        break;
      case 'xct': {
        // the PC stays at the xct + 1; the executed instruction may jump or skip
        const inner = p.inner!;
        return this.run(inner, inner.word, y, writes);
      }
      case 'cal':
        this.write(0o100, this.AC, 'cal', writes);
        this.AC = (this.OV ? SIGN : 0) | this.PC;
        this.PC = 0o101;
        break;
    }
    return undefined;
  }

  private jump(op: string, y: number, word: number, pc: number, p: Plan, writes: MemWrite[]): string | undefined {
    if (op === 'jmp') {
      // jmp i 1 at the end of a break routine restores the overflow and frees the channel
      const viaOne = (word & 0o10000) !== 0 && (word & 0o7777) === 1;
      if (viaOne && this.sbBusy) {
        this.OV = isMinus(this.core.read(1)) ? 1 : 0;
        this.sbBusy = false;
      }
      this.PC = y;
      return undefined;
    }
    if (op === 'jsp') {
      this.AC = (this.OV ? SIGN : 0) | this.PC;
      this.PC = y;
      return undefined;
    }
    // jda: dac Y and jsp Y + 1 (the indirect bit is set, but indirection does not occur)
    this.write(y, this.AC, p.decoded.text, writes);
    this.AC = (this.OV ? SIGN : 0) | this.PC;
    this.PC = (y + 1) & 0o7777;
    void pc;
    return undefined;
  }

  private skipCondition(word: number): boolean {
    let s = false;
    if (word & 0o100 && this.AC === 0) s = true;
    if (word & 0o200 && !isMinus(this.AC)) s = true;
    if (word & 0o400 && isMinus(this.AC)) s = true;
    if (word & 0o1000) {
      if (!this.OV) s = true;
      this.OV = 0;
    }
    if (word & 0o2000 && !isMinus(this.IO)) s = true;
    const sw = (word >> 3) & 7;
    if (sw) {
      const set = sw === 7 ? (this.senseSwitches & 0o77) !== 0 : ((this.senseSwitches >> (sw - 1)) & 1) === 1;
      if (!set) s = true;
    }
    const f = word & 7;
    if (f) {
      const set = f === 7 ? (this.flags & 0o176) !== 0 : this.flag(f);
      if (!set) s = true;
    }
    return word & 0o10000 ? !s : s;
  }

  private shift(word: number): void {
    const sub = (word >> 9) & 0o17;
    const n = popcount9(word);
    const M = PDP1_WORD;
    for (let k = 0; k < n; k++) {
      switch (sub) {
        case 0o1: // ral
          this.AC = ((this.AC << 1) | (this.AC >> 17)) & M;
          break;
        case 0o11: // rar
          this.AC = ((this.AC >> 1) | ((this.AC & 1) << 17)) & M;
          break;
        case 0o2:
          this.IO = ((this.IO << 1) | (this.IO >> 17)) & M;
          break;
        case 0o12:
          this.IO = ((this.IO >> 1) | ((this.IO & 1) << 17)) & M;
          break;
        case 0o3: {
          // rcl: AC and IO as one 36-bit ring, AC on the left
          const a0 = this.AC >> 17;
          const i0 = this.IO >> 17;
          this.AC = ((this.AC << 1) | i0) & M;
          this.IO = ((this.IO << 1) | a0) & M;
          break;
        }
        case 0o13: {
          const a17 = this.AC & 1;
          const i17 = this.IO & 1;
          this.AC = (this.AC >> 1) | (i17 << 17);
          this.IO = (this.IO >> 1) | (a17 << 17);
          break;
        }
        case 0o5: // sal: the sign stays; the bit coming in at the right is the sign
          this.AC = (this.AC & SIGN) | ((this.AC << 1) & MAG) | (isMinus(this.AC) ? 1 : 0);
          break;
        case 0o15: // sar
          this.AC = (this.AC & SIGN) | (isMinus(this.AC) ? 0o200000 : 0) | ((this.AC & MAG) >> 1);
          break;
        case 0o6:
          this.IO = (this.IO & SIGN) | ((this.IO << 1) & MAG) | (isMinus(this.IO) ? 1 : 0);
          break;
        case 0o16:
          this.IO = (this.IO & SIGN) | (isMinus(this.IO) ? 0o200000 : 0) | ((this.IO & MAG) >> 1);
          break;
        case 0o7: {
          // scl: AC bits 1–17 and IO bits 0–17 shift as one magnitude; the AC sign stays and fills in
          const neg = isMinus(this.AC);
          const io0 = this.IO >> 17;
          this.AC = (this.AC & SIGN) | ((this.AC << 1) & MAG) | io0;
          this.IO = ((this.IO << 1) & M) | (neg ? 1 : 0);
          break;
        }
        case 0o17: {
          const neg = isMinus(this.AC);
          const a17 = this.AC & 1;
          this.AC = (this.AC & SIGN) | (neg ? 0o200000 : 0) | ((this.AC & MAG) >> 1);
          this.IO = (a17 << 17) | (this.IO >> 1);
          break;
        }
      }
    }
  }

  private operate(word: number): string | undefined {
    if (word & 0o200) this.AC = 0;
    if (word & 0o2000) this.AC |= this.testWord & PDP1_WORD;
    if (word & 0o100) this.AC |= (this.OV ? SIGN : 0) | this.PC;
    if (word & 0o1000) this.AC = onesNeg(this.AC);
    if (word & 0o4000) this.IO = 0;
    const f = word & 0o17;
    if (f) {
      const n = f & 7;
      const bits = n === 7 ? 0o176 : 1 << n;
      if (f & 0o10) this.flags |= bits;
      else this.flags &= ~bits;
    }
    if (word & 0o400) {
      this.halted = true;
      this.reason = 'hlt';
      return 'halt';
    }
    return undefined;
  }

  private iot(word: number, p: Plan): string | undefined {
    const dev = word & 0o77;
    const wait = (word & 0o10000) !== 0;
    switch (dev) {
      case 0o07: {
        const x = displayCoord(this.AC);
        const y = displayCoord(this.IO);
        const inten = (word >> 6) & 7;
        // intensity, bits 9–11 of the instruction, ones' complement: 3 brightest, 0 the normal, −0 barely visible
        const b = inten <= 3 ? 0.55 + 0.15 * inten : 0.12 + 0.1 * (7 - inten);
        // a dpy reaches outside (touchesOutside), so it is executed at its exact time and sim.now is the point's time
        const plot = () => {
          this.pendingPoint = null;
          this.points++;
          this.opts.display?.(x, y, Math.min(1, b));
          this.plotted.emit({ x, y, brightness: b, t: this.sim.now });
          if ((word & 0o4000) !== 0 && !wait) this.ioSyncAt = this.sim.now;
        };
        if (this.pendingPoint) {
          // the deflection had not settled on the last point: it is never intensified
          this.sim.cancel(this.pendingPoint);
          this.pendingPoint = null;
          this.lostPoints++;
        }
        if (wait) plot();
        else this.pendingPoint = this.sim.after(TYPE30_POINT_US - p.duration, plot, 'Type 30 point');
        return undefined;
      }
      case 0o03: {
        const code = this.IO & 0o77;
        this.typeOutBusyUntil = wait ? this.execTime : this.execTime - PDP1_CYCLE_US + TYPEWRITER_CHAR_US;
        this.opts.typeOut?.(code);
        this.typed.emit({ code, t: this.execTime });
        return undefined;
      }
      case 0o04:
        this.IO = this.typeBuffer & 0o77;
        this.typeInStatus = false;
        return undefined;
      case 0o33:
        this.IO = this.status();
        return undefined;
      case 0o11:
        this.IO |= (this.opts.controls?.() ?? 0) & PDP1_WORD;
        return undefined;
      case 0o55:
        this.sbmOn = true;
        return undefined;
      case 0o54:
        this.sbmOn = false;
        return undefined;
      case 0o56:
        this.sbRequest = false;
        return undefined;
      case 0o00:
        if (wait) this.ioSyncAt = null;
        return undefined;
      default:
        return `iot ${dev.toString(8)}: no such device here`;
    }
  }

  // --- multiply and divide --------------------------------------------------------------------------
  /** mul: sign in AC bit 0 and IO bit 17, the 34-bit magnitude from AC bit 1 to IO bit 16. */
  private multiply(m: number): void {
    const a = this.AC;
    const neg = isMinus(a) !== isMinus(m);
    const p = (isMinus(a) ? onesNeg(a) : a) * (isMinus(m) ? onesNeg(m) : m);
    const hi = Math.floor(p / 2 ** 17) & MAG;
    const lo = p % 2 ** 17;
    let ac = hi;
    let io = (lo << 1) & PDP1_WORD;
    if (neg && p !== 0) {
      ac = onesNeg(ac);
      io = onesNeg(io);
    }
    this.AC = ac;
    this.IO = io;
  }

  /** div: the dividend in AC and IO as mul leaves it; quotient to AC, remainder to IO; skips unless it overflows. */
  private divide(m: number): string | undefined {
    const neg = isMinus(this.AC);
    const ac = neg ? onesNeg(this.AC) : this.AC;
    const io = neg ? onesNeg(this.IO) : this.IO;
    const hi = ac & MAG;
    const d = isMinus(m) ? onesNeg(m) : m;
    if (hi >= d) return 'divide overflow: AC and IO kept, no skip';
    const dividend = hi * 2 ** 17 + ((io >> 1) & MAG);
    const q = Math.floor(dividend / d);
    const r = dividend - q * d;
    const qNeg = neg !== isMinus(m);
    this.AC = q === 0 ? 0 : qNeg ? onesNeg(q) : q;
    this.IO = r === 0 ? 0 : neg ? onesNeg(r) : r;
    this.PC = (this.PC + 1) & 0o7777;
    return undefined;
  }

  /** mus: if IO bit 17 is one, add C(Y) to AC; then rotate AC and IO right one place, AC bit 0 made zero. */
  private multiplyStep(m: number): void {
    if (this.IO & 1) this.AC = (this.AC + m) & PDP1_WORD;
    const a17 = this.AC & 1;
    this.IO = (this.IO >> 1) | (a17 << 17);
    this.AC = this.AC >> 1;
  }

  /** dis: rotate AC and IO left one place, IO bit 17 gets the complement of AC bit 0; then subtract C(Y), or add C(Y) + 1. */
  private divideStep(m: number): void {
    const a0 = this.AC >> 17;
    const i0 = this.IO >> 17;
    this.AC = ((this.AC << 1) | i0) & PDP1_WORD;
    this.IO = ((this.IO << 1) & PDP1_WORD) | (a0 ? 0 : 1);
    let r: number;
    if (this.IO & 1) r = add1(this.AC, onesNeg(m)).r;
    else r = add1(add1(this.AC, m).r, 1).r;
    this.AC = r === PDP1_WORD ? 0 : r;
  }

  // --- planning: what the next instruction is and how long it takes -----------------------------------
  private planFor(word: number, pc: number): Plan {
    const opField = (word >> 12) & 0o77;
    const op = opField & 0o76;
    const indirect = (opField & 1) === 1;
    // a plan that depends on nothing but the word can be kept: an in-out transfer's too (dpy, cks, iot 11 …),
    // except the typewriter's (tyo waits for the typewriter) and iot 0's (the in-out wait)
    const dev = word & 0o77;
    const pure = op === 0o72 ? dev !== 0o03 && dev !== 0o00 : op !== 0o56 && op !== 0o10 && (!indirect || op === 0o70 || op === 0o64 || op === 0o66 || op === 0o76 || op === 0o16);
    if (!pure) return this.plan(word, pc);
    let p = this.planCache.get(word);
    if (!p) {
      p = this.plan(word, pc);
      this.planCache.set(word, p);
    }
    return p;
  }

  private plan(word: number, pc: number, depth = 0): Plan {
    const opField = (word >> 12) & 0o77;
    const op = opField & 0o76;
    const i = (opField & 1) === 1;
    const text = disassemblePdp1(word, this);
    const decoded: Decoded = { op: text.split(' ')[0], text, original: oct(word) };
    const fetch: Phase = { name: 'cycle 0', kind: 'fetch', at: 0, dur: PDP1_CYCLE_US, label: `the instruction ${oct(word)} from core` };
    const simple = (kind: Kind, dur: Time, label: string): Plan => ({
      kind,
      op: decoded.op,
      y: word & 0o7777,
      defers: 0,
      duration: dur,
      decoded,
      phases: [fetch, ...(dur > PDP1_CYCLE_US ? [{ name: kind === 'iot' ? 'in-out wait' : 'execute', kind: (kind === 'iot' ? 'wait' : 'execute') as Phase['kind'], at: PDP1_CYCLE_US, dur: dur - PDP1_CYCLE_US, label }] : [])],
    });
    if (op === 0o70) return simple('law', PDP1_CYCLE_US, '');
    if (op === 0o64) return simple('skip', PDP1_CYCLE_US, '');
    if (op === 0o66) return simple('shift', PDP1_CYCLE_US, '');
    if (op === 0o76) return simple('opr', PDP1_CYCLE_US, '');
    if (op === 0o72) {
      const dev = word & 0o77;
      const wait = i;
      let dur = PDP1_CYCLE_US;
      if (dev === 0o07 && wait) dur = TYPE30_POINT_US;
      if (dev === 0o03) dur = wait ? Math.max(PDP1_CYCLE_US, this.typeOutBusyUntil - this.execTime) + TYPEWRITER_CHAR_US : PDP1_CYCLE_US;
      if (dev === 0 && wait && this.ioSyncAt === null && this.pendingPoint) dur = Math.max(PDP1_CYCLE_US, this.pendingPoint.t - this.execTime);
      return simple('iot', dur, dev === 0o07 ? 'the Type 30 deflects and intensifies the point' : 'the device');
    }
    const name = MEM_OPS[op];
    if (!name) return { ...simple('bad', PDP1_CYCLE_US, ''), kind: 'bad' };
    // jda (op 17): the indirect bit is set but indirection does not occur
    if (op === 0o16 && i) {
      const y = word & 0o7777;
      return {
        kind: 'jump',
        op: 'jda',
        y,
        defers: 0,
        duration: 10,
        decoded: { ...decoded, op: 'jda', addr: y },
        phases: [fetch, { name: 'cycle 1', kind: 'execute', at: 5, dur: 5, addr: y, label: `AC → ${oct(y, 4)}, jump to ${oct(y + 1, 4)}` }],
      };
    }
    // effective address: follow indirect words (each a further memory cycle)
    let y = word & 0o7777;
    let defers = 0;
    let ind = i && op !== 0o16;
    const phases: Phase[] = [fetch];
    while (ind && defers < 64) {
      const w = this.core.read(y);
      phases.push({ name: 'defer', kind: 'other', at: PDP1_CYCLE_US * (1 + defers), dur: PDP1_CYCLE_US, addr: y, label: `address from ${oct(y, 4)}` });
      defers++;
      ind = (w & 0o10000) !== 0;
      y = w & 0o7777;
    }
    const base = PDP1_CYCLE_US * (1 + defers);
    decoded.addr = y;
    if (op === 0o60 || op === 0o62) {
      return { kind: 'jump', op: name, y, defers, duration: base, decoded, phases };
    }
    if (op === 0o10) {
      // xct: 5 µs plus the instruction executed
      const innerWord = this.core.read(y);
      const inner = depth < 16 ? this.plan(innerWord, y, depth + 1) : { ...simple('bad', PDP1_CYCLE_US, ''), kind: 'bad' as Kind };
      const shifted = inner.phases.map((ph) => ({ ...ph, at: ph.at + base, name: `xct: ${ph.name}` }));
      return { kind: 'mem', op: 'xct', y, defers, duration: base + inner.duration, decoded: { ...decoded, meaning: `execute ${inner.decoded.text}` }, phases: [...phases, ...shifted], inner: { ...inner, word: innerWord } };
    }
    let exec = PDP1_CYCLE_US;
    if (op === 0o54) exec = this.multiplyDivide === 'automatic' ? 20 - PDP1_CYCLE_US : PDP1_CYCLE_US;
    if (op === 0o56) {
      if (this.multiplyDivide === 'automatic') {
        const ac = isMinus(this.AC) ? onesNeg(this.AC) : this.AC;
        const m = this.core.read(y);
        const d = isMinus(m) ? onesNeg(m) : m;
        exec = (ac & MAG) >= d ? 12 - PDP1_CYCLE_US : 35 - PDP1_CYCLE_US;
      } else exec = PDP1_CYCLE_US;
    }
    phases.push({ name: 'cycle 1', kind: 'execute', at: base, dur: exec, addr: y, label: `${name} ${oct(y, 4)}` });
    return { kind: 'mem', op: name, y, defers, duration: base + exec, decoded, phases };
  }

  private breakDue(): boolean {
    return this.sbPending;
  }

  private write(addr: number, value: number, by: string, writes: MemWrite[]): void {
    const before = this.core.read(addr);
    this.core.write(addr, value, by);
    if (before !== (value & PDP1_WORD)) writes.push({ memory: 'core', addr: addr & 0o7777, before, after: value & PDP1_WORD });
  }

  private regChanges(b: { AC: number; IO: number; PC: number; OV: number; PF: number }): RegChange[] {
    const out: RegChange[] = [];
    if (b.AC !== this.AC) out.push({ id: 'AC', before: b.AC, after: this.AC });
    if (b.IO !== this.IO) out.push({ id: 'IO', before: b.IO, after: this.IO });
    if (b.OV !== this.OV) out.push({ id: 'OV', before: b.OV, after: this.OV });
    if (b.PF !== this.flags >> 1) out.push({ id: 'PF', before: b.PF, after: this.flags >> 1 });
    return out;
  }

  // --- the desk-check sheet -------------------------------------------------------------------------------
  paperColumns(): PaperColumn[] {
    return [
      { key: 'pc', label: 'PC', hint: 'Where the instruction came from (octal)' },
      { key: 'word', label: 'word', hint: 'The instruction word (octal)', predict: false },
      { key: 'order', label: 'instruction' },
      { key: 'ac', label: 'AC', hint: 'Accumulator after it (octal)' },
      { key: 'io', label: 'IO', hint: 'In-out register after it (octal)' },
      { key: 'mem', label: 'core changed' },
      { key: 'us', label: 'µs', hint: 'Its time: 5 µs a memory cycle', predict: false },
    ];
  }

  paperRow(rec: CycleRecord): Record<string, PaperValue> {
    const w = rec.writes[0];
    return {
      pc: oct(rec.pc, 4),
      word: rec.decoded.op === 'break' ? '' : oct(rec.word),
      order: rec.decoded.text,
      ac: oct(this.AC),
      io: oct(this.IO),
      mem: w ? `${oct(w.addr, 4)} ← ${oct(w.after)}` : '',
      us: rec.t1 - rec.t0,
    };
  }
}
