/**
 * The Intel 8008 (1972): the first 8-bit microprocessor. A 500 kHz two-phase
 * clock; every state is two clock periods (4 µs), and an instruction takes one
 * to three cycles of 3 to 5 states: 20 µs for a register-to-register move, 44
 * µs for a jump. Seven registers (A B C D E H L; M is memory at H and L);
 * 14-bit addresses (16K bytes, H giving the high six bits); a stack of eight
 * 14-bit registers on the chip, one of them the program counter, so seven
 * levels of call; the flags carry, zero, sign and parity; 8 input and 24 output
 * ports. (Intel, MCS-8 Micro Computer Set: 8008 User's Manual, rev. 1972.)
 *
 * The register codes are the 8008's own (A 000, B 001 … L 110, M 111), not
 * the 8080's, and so are the mnemonics: LAB (load A from B), LMI, INB, DCC,
 * ADM, CPI, JFZ (jump if zero is false), CTC (call if carry is true), RET, RST,
 * INP, OUT, HLT (i8008-asm.ts).
 */
import { Emitter } from '../../../core/emitter';
import type { PaperColumn, PaperValue } from '../../../core/paper';
import type { Time } from '../../../core/time';
import { WordMemory } from '../memory';
import type { CycleRecord, Decoded, Executed, Machine, MemWrite, Phase, Preview, RegChange, RegisterSpec } from '../types';
import { intelHex } from './intel-asm';

/** The 8008's clock: 500 kHz; one state is two clock periods. */
export const I8008_CLOCK_HZ = 500_000;
export const I8008_STATE_US = 4;

export const I8008_REGS = ['A', 'B', 'C', 'D', 'E', 'H', 'L', 'M'] as const;
const ALU = ['AD', 'AC', 'SU', 'SB', 'ND', 'XR', 'OR', 'CP'] as const;
const ALU_SYM = ['+', '+ carry +', '−', '− borrow −', 'AND', 'XOR', 'OR', 'compared with'];
/** Condition codes: carry, zero, sign, parity. */
export const I8008_CONDS = ['C', 'Z', 'S', 'P'] as const;

function hx(v: number, d = 2): string {
  return intelHex(v, d);
}

/** Bytes in an 8008 instruction. */
export function i8008Length(op: number): 1 | 2 | 3 {
  const hi = op >> 6;
  const lo = op & 7;
  if (hi === 0 && (lo === 4 || lo === 6)) return 2; // ALU immediate, LrI
  if (hi === 1 && (op & 1) === 0) return 3; // jumps and calls
  return 1;
}

/** States for an instruction (conditional jumps, calls and returns: when the condition fails; met adds 2). */
export function i8008States(op: number): number {
  const hi = op >> 6;
  const mid = (op >> 3) & 7;
  const lo = op & 7;
  if (op === 0x00 || op === 0x01 || op === 0xff) return 4; // HLT
  if (hi === 3) return mid === 7 ? 7 : lo === 7 ? 8 : 5; // LMr 7, LrM 8, Lr1r2 5
  if (hi === 2) return lo === 7 ? 8 : 5;
  if (hi === 1) {
    if (op & 1) return op >> 4 === 4 ? 8 : 6; // INP 8, OUT 6
    if (lo === 4 || lo === 6) return 11; // JMP, CAL
    return 9; // JFc JTc CFc CTc (11 if taken)
  }
  switch (lo) {
    case 0:
    case 1:
    case 2:
      return 5; // INr DCr, rotates
    case 3:
      return 3; // RFc RTc (5 if taken)
    case 4:
      return 8; // ALU immediate
    case 5:
      return 5; // RST
    case 6:
      return mid === 7 ? 9 : 8; // LMI, LrI
    default:
      return 5; // RET
  }
}

const DECODED = new Map<number, Decoded>();

/** Decode one 8008 instruction. Cached by its bytes: treat the result as read-only. */
export function decode8008(op: number, b1 = 0, b2 = 0): Decoded {
  const len = i8008Length(op);
  const key = len === 1 ? op : len === 2 ? op | (b1 << 8) | 0x1000000 : op | (b1 << 8) | (b2 << 16) | 0x2000000;
  let d = DECODED.get(key);
  if (!d) {
    if (DECODED.size > 50_000) DECODED.clear();
    d = decodeNow(op, len > 1 ? b1 : 0, len > 2 ? b2 : 0);
    DECODED.set(key, d);
  }
  return d;
}

function decodeNow(op: number, b1: number, b2: number): Decoded {
  const hi = op >> 6;
  const mid = (op >> 3) & 7;
  const lo = op & 7;
  const a = (b1 | (b2 << 8)) & 0x3fff;
  const R = I8008_REGS;
  const D = (text: string, meaning: string, addr?: number): Decoded => ({ op: text.split(' ')[0], text, meaning, addr });
  if (op === 0x00 || op === 0x01 || op === 0xff) return D('HLT', 'halt');
  if (hi === 3) return D(`L${R[mid]}${R[lo]}`, `${R[mid]} ← ${R[lo]}`);
  if (hi === 2) return D(`${ALU[mid]}${R[lo]}`, `A ← A ${ALU_SYM[mid]} ${R[lo]}`);
  if (hi === 1) {
    if (op & 1) {
      const port = (op >> 1) & 31;
      return port < 8 ? D(`INP ${port}`, `A ← input port ${port}`) : D(`OUT ${port}`, `output port ${port} ← A`);
    }
    const c = I8008_CONDS[mid & 3];
    if (lo === 4) return D(`JMP ${hx(a, 4)}`, 'jump', a);
    if (lo === 6) return D(`CAL ${hx(a, 4)}`, 'call', a);
    if (lo === 0) return D(`J${mid & 4 ? 'T' : 'F'}${c} ${hx(a, 4)}`, `jump if ${c} is ${mid & 4 ? 'true' : 'false'}`, a);
    return D(`C${mid & 4 ? 'T' : 'F'}${c} ${hx(a, 4)}`, `call if ${c} is ${mid & 4 ? 'true' : 'false'}`, a);
  }
  switch (lo) {
    case 0:
      return D(`IN${R[mid]}`, `${R[mid]} ← ${R[mid]} + 1`);
    case 1:
      return D(`DC${R[mid]}`, `${R[mid]} ← ${R[mid]} − 1`);
    case 2:
      return mid < 4 ? D(['RLC', 'RRC', 'RAL', 'RAR'][mid], ['rotate A left', 'rotate A right', 'rotate A left through carry', 'rotate A right through carry'][mid]) : D('NOP', `nothing (${hx(op)} is not an 8008 instruction)`);
    case 3: {
      const c = I8008_CONDS[mid & 3];
      return D(`R${mid & 4 ? 'T' : 'F'}${c}`, `return if ${c} is ${mid & 4 ? 'true' : 'false'}`);
    }
    case 4:
      return D(`${ALU[mid]}I ${hx(b1)}`, `A ← A ${ALU_SYM[mid]} ${hx(b1)}`);
    case 5:
      return D(`RST ${mid}`, `call ${hx(mid * 8, 4)}`, mid * 8);
    case 6:
      return D(`L${R[mid]}I ${hx(b1)}`, `${R[mid]} ← ${hx(b1)}`);
    default:
      return D('RET', 'return');
  }
}

export interface I8008Io {
  /** INP 0–7. */
  in?(port: number): number;
  /** OUT 8–31. */
  out?(port: number, value: number): void;
  outside?(port: number): boolean;
}

const PARITY = (() => {
  const t = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    let n = 0;
    for (let b = 0; b < 8; b++) n += (i >> b) & 1;
    t[i] = n % 2 === 0 ? 1 : 0;
  }
  return t;
})();

const NO_REGS: RegChange[] = [];
const NO_WRITES: MemWrite[] = [];

export class I8008 implements Machine {
  readonly name = 'Intel 8008';
  readonly paperTitle = 'Intel 8008: one row per instruction';
  readonly memory = new WordMemory('memory', 16384, 8);
  readonly memories = [this.memory];
  readonly registers: RegisterSpec[] = [
    { id: 'PC', label: 'Program counter', bits: 14 },
    ...['A', 'B', 'C', 'D', 'E', 'H', 'L'].map((r) => ({ id: r, label: `Register ${r}`, bits: 8 })),
  ];
  readonly changed = new Emitter<void>();
  io: I8008Io = {};
  /** A B C D E H L by the 8008's codes 0–6. */
  readonly r = new Array<number>(7).fill(0);
  fC = 0;
  fZ = 0;
  fS = 0;
  fP = 0;
  /** The eight 14-bit address registers: `sp` says which is the program counter. */
  readonly stack = new Array<number>(8).fill(0);
  sp = 0;
  halted = false;
  haltReason: string | null = null;
  instructions = 0;
  states = 0;
  execTime: Time = 0;

  get PC(): number {
    return this.stack[this.sp];
  }

  set PC(v: number) {
    this.stack[this.sp] = v & 0x3fff;
  }

  get HL(): number {
    return ((this.r[5] << 8) | this.r[6]) & 0x3fff;
  }

  reg(id: string): number {
    if (id === 'PC') return this.PC;
    const i = I8008_REGS.indexOf(id as (typeof I8008_REGS)[number]);
    return i >= 0 && i < 7 ? this.r[i] : 0;
  }

  /** The return addresses, newest first (seven levels). */
  get returns(): number[] {
    return [1, 2, 3, 4, 5, 6, 7].map((k) => this.stack[(this.sp - k + 8) & 7]);
  }

  reset(): void {
    this.r.fill(0);
    this.stack.fill(0);
    this.sp = 0;
    this.fC = this.fZ = this.fS = this.fP = 0;
    this.halted = false;
    this.haltReason = null;
    this.changed.emit();
  }

  resume(): void {
    this.halted = false;
    this.haltReason = null;
    this.changed.emit();
  }

  cond(c: number): boolean {
    const v = [this.fC, this.fZ, this.fS, this.fP][c & 3] === 1;
    return c & 4 ? v : !v;
  }

  statesNow(op: number): number {
    const s = i8008States(op);
    const hi = op >> 6;
    const lo = op & 7;
    if (hi === 1 && !(op & 1) && (lo === 0 || lo === 2) && this.cond((op >> 3) & 7)) return s + 2;
    if (hi === 0 && lo === 3 && this.cond((op >> 3) & 7)) return s + 2;
    return s;
  }

  touchesOutside(p: Preview): boolean {
    return this.outOutside(p.word & 0xff);
  }

  private outOutside(op: number): boolean {
    if (op >> 6 !== 1 || !(op & 1)) return false;
    const port = (op >> 1) & 31;
    if (port < 8) return false;
    return this.io.outside ? this.io.outside(port) : true;
  }

  private readonly nextInfo = { pc: 0, duration: 0, outside: false };

  /** For running ahead: the next instruction's address and real time, and whether it is an OUT that reaches outside. */
  peekNext(): { pc: number; duration: Time; outside: boolean } | null {
    if (this.halted) return null;
    const pc = this.PC;
    const op = this.memory.words[pc];
    const n = this.nextInfo;
    n.pc = pc;
    n.duration = this.statesNow(op) * I8008_STATE_US;
    n.outside = this.outOutside(op);
    return n;
  }

  preview(): Preview | null {
    if (this.halted) return null;
    const pc = this.PC;
    const op = this.memory.read(pc);
    const b1 = this.memory.read((pc + 1) & 0x3fff);
    const b2 = this.memory.read((pc + 2) & 0x3fff);
    const decoded = decode8008(op, b1, b2);
    const n = this.statesNow(op);
    const T = I8008_STATE_US;
    const len = i8008Length(op);
    const phases: Phase[] = [{ name: 'cycle 1: T1 T2 T3', kind: 'fetch', at: 0, dur: Math.min(3, n) * T, addr: pc, label: 'the address goes out (low byte, then high), the instruction comes back' }];
    if (n > 3) phases.push({ name: len > 1 || n > 5 ? 'cycles 2–3' : 'T4 T5', kind: 'execute', at: 3 * T, dur: (n - 3) * T, addr: decoded.addr, label: decoded.meaning });
    return { pc, word: op | (b1 << 8) | (b2 << 16), decoded, phases, duration: n * T };
  }

  private szp(v: number): void {
    this.fZ = v === 0 ? 1 : 0;
    this.fS = (v >> 7) & 1;
    this.fP = PARITY[v];
  }

  execute(): Executed {
    const pc = this.PC;
    const op = this.memory.read(pc);
    const len = i8008Length(op);
    const b1 = len > 1 ? this.memory.read((pc + 1) & 0x3fff) : 0;
    const b2 = len > 2 ? this.memory.read((pc + 2) & 0x3fff) : 0;
    const decoded = decode8008(op, b1, b2);
    const n = this.statesNow(op);
    const before = this.r.slice();
    let writes: MemWrite[] = NO_WRITES;
    let note: string | undefined;
    let halt: string | undefined;
    const target = (b1 | (b2 << 8)) & 0x3fff;
    const get = (i: number) => (i === 7 ? this.memory.read(this.HL) : this.r[i]);
    const set = (i: number, v: number) => {
      v &= 0xff;
      if (i === 7) {
        const a = this.HL;
        const b = this.memory.read(a);
        this.memory.write(a, v, decoded.text);
        if (b !== v) {
          if (writes === NO_WRITES) writes = [];
          writes.push({ memory: 'memory', addr: a, before: b, after: v });
        }
      } else this.r[i] = v;
    };
    const call = (a: number) => {
      this.sp = (this.sp + 1) & 7;
      this.PC = a;
    };
    this.PC = (pc + len) & 0x3fff;
    const hi = op >> 6;
    const mid = (op >> 3) & 7;
    const lo = op & 7;
    if (op === 0x00 || op === 0x01 || op === 0xff) {
      this.halted = true;
      this.haltReason = 'HLT';
      halt = 'HLT';
    } else if (hi === 3) set(mid, get(lo));
    else if (hi === 2) this.alu(mid, get(lo));
    else if (hi === 1) {
      if (op & 1) {
        const port = (op >> 1) & 31;
        if (port < 8) this.r[0] = (this.io.in ? this.io.in(port) : 0) & 0xff;
        else this.io.out?.(port, this.r[0]);
      } else if (lo === 4) this.PC = target;
      else if (lo === 6) call(target);
      else if (this.cond(mid)) {
        if (lo === 0) this.PC = target;
        else call(target);
      } else note = lo === 0 ? 'no jump' : 'no call';
    } else {
      switch (lo) {
        case 0: {
          const v = (this.r[mid] + 1) & 0xff;
          this.r[mid] = v;
          this.szp(v);
          break;
        }
        case 1: {
          const v = (this.r[mid] - 1) & 0xff;
          this.r[mid] = v;
          this.szp(v);
          break;
        }
        case 2: {
          const A = this.r[0];
          if (mid === 0) {
            this.fC = A >> 7;
            this.r[0] = ((A << 1) | (A >> 7)) & 0xff;
          } else if (mid === 1) {
            this.fC = A & 1;
            this.r[0] = (A >> 1) | ((A & 1) << 7);
          } else if (mid === 2) {
            this.r[0] = ((A << 1) | this.fC) & 0xff;
            this.fC = A >> 7;
          } else if (mid === 3) {
            this.r[0] = (A >> 1) | (this.fC << 7);
            this.fC = A & 1;
          }
          break;
        }
        case 3:
          if (this.cond(mid)) this.sp = (this.sp + 7) & 7;
          else note = 'no return';
          break;
        case 4:
          this.alu(mid, b1);
          break;
        case 5:
          call(mid * 8);
          break;
        case 6:
          set(mid, b1);
          break;
        default:
          this.sp = (this.sp + 7) & 7;
      }
    }
    this.instructions++;
    this.states += n;
    let regs: RegChange[] = NO_REGS;
    for (let i = 0; i < 7; i++)
      if (before[i] !== this.r[i]) {
        if (regs === NO_REGS) regs = [];
        regs.push({ id: I8008_REGS[i], before: before[i], after: this.r[i] });
      }
    return { pc, word: op | (b1 << 8) | (b2 << 16), decoded, regs, writes, halt, note };
  }

  private alu(k: number, v: number): void {
    const a = this.r[0];
    switch (k) {
      case 0:
      case 1: {
        const r = a + v + (k === 1 ? this.fC : 0);
        this.fC = r > 0xff ? 1 : 0;
        this.r[0] = r & 0xff;
        this.szp(this.r[0]);
        return;
      }
      case 2:
      case 3:
      case 7: {
        const r = a - v - (k === 3 ? this.fC : 0);
        this.fC = r < 0 ? 1 : 0;
        this.szp(r & 0xff);
        if (k !== 7) this.r[0] = r & 0xff;
        return;
      }
      case 4:
        this.r[0] = a & v;
        break;
      case 5:
        this.r[0] = a ^ v;
        break;
      default:
        this.r[0] = a | v;
    }
    this.fC = 0;
    this.szp(this.r[0]);
  }

  paperColumns(): PaperColumn[] {
    return [
      { key: 'at', label: 'at', hint: 'Where the instruction is (hex)' },
      { key: 'code', label: 'bytes' },
      { key: 'instr', label: 'instruction' },
      { key: 'states', label: 'states', hint: '4 µs each at 500 kHz' },
      { key: 'a', label: 'A' },
      { key: 'regs', label: 'registers changed' },
      { key: 'flags', label: 'C Z S P' },
      { key: 'mem', label: 'memory changed' },
      { key: 'note', label: 'notes', predict: false },
    ];
  }

  paperRow(rec: CycleRecord): Record<string, PaperValue> {
    const op = rec.word & 0xff;
    const len = i8008Length(op);
    const h2 = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');
    return {
      at: rec.pc.toString(16).toUpperCase().padStart(4, '0'),
      code: [op, (rec.word >> 8) & 0xff, (rec.word >> 16) & 0xff].slice(0, len).map(h2).join(' '),
      instr: rec.decoded.text,
      states: Math.round((rec.t1 - rec.t0) / I8008_STATE_US),
      a: h2(this.r[0]),
      regs: rec.regs.filter((r) => r.id !== 'A').map((r) => `${r.id}=${h2(Number(r.after))}`).join(' '),
      flags: `${this.fC} ${this.fZ} ${this.fS} ${this.fP}`,
      mem: rec.writes.map((w) => `${w.addr.toString(16).toUpperCase().padStart(4, '0')} ← ${h2(w.after)}`).join(', '),
      note: rec.note ?? '',
    };
  }
}
