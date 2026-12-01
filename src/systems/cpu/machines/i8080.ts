/**
 * The Intel 8080 (1974): eight bits, a 2 MHz clock (500 ns a state), 4 to 18
 * states an instruction; seven 8-bit registers (A B C D E H L, used as pairs
 * BC DE HL), a 16-bit stack pointer and program counter, 64K of address; the
 * flags S Z AC P CY; 256 input and 256 output ports. Every instruction is one
 * to five machine cycles: M1 fetches the opcode (4 or 5 states), each of the
 * others reads or writes one byte (3 states). At the start of each, the 8080
 * puts a status word on the data bus (MEMR INP M1 OUT HLTA STACK WO̅ INTA) and
 * the address on the address bus: what an Altair's front-panel lights show.
 * (Intel, 8080 Microcomputer Systems User's Manual, September 1975.)
 *
 *   const cpu = new I8080();
 *   cpu.memory.load(bytes);
 *   cpu.io = { in: (p) => …, out: (p, v) => … };
 *   cpu.busHook = (kind, addr, data, states) => …;   // every machine cycle (an Altair's lights)
 *   new CpuRunner(sim, cpu, { stepName: 'instruction', lean: true, ahead: ms(2) }).run();
 */
import { Emitter } from '../../../core/emitter';
import type { PaperColumn, PaperValue } from '../../../core/paper';
import type { Time } from '../../../core/time';
import { WordMemory } from '../memory';
import type { CycleRecord, Decoded, Executed, Machine, MemWrite, Phase, Preview, RegChange, RegisterSpec } from '../types';
import { intelHex } from './intel-asm';

/** The 8080's clock (the 1974 part and the Altair's): 2 MHz, so a state is 0.5 µs. */
export const I8080_CLOCK_HZ = 2_000_000;
export const I8080_STATE_US = 0.5;

/** Kinds of machine cycle, and the status word the 8080 sends at the start of each (D7…D0: MEMR INP M1 OUT HLTA STACK WO̅ INTA). */
export type BusKind = 'fetch' | 'read' | 'write' | 'stack-read' | 'stack-write' | 'in' | 'out' | 'halt' | 'idle';
export const BUS_STATUS: Record<BusKind, number> = {
  fetch: 0xa2, // MEMR M1 WO̅
  read: 0x82, // MEMR WO̅
  write: 0x00,
  'stack-read': 0x86, // MEMR STACK WO̅
  'stack-write': 0x04, // STACK
  in: 0x42, // INP WO̅
  out: 0x10, // OUT
  halt: 0x8a, // MEMR HLTA WO̅
  idle: 0x02, // the bus idle cycles of DAD (assumed: no read, no write)
};

/** Status bits, D0 first. */
export const STATUS_BITS = ['INTA', 'WO', 'STACK', 'HLTA', 'OUT', 'M1', 'INP', 'MEMR'] as const;

const REG = ['B', 'C', 'D', 'E', 'H', 'L', 'M', 'A'] as const;
const PAIR = ['B', 'D', 'H', 'SP'] as const;
const PAIR_PSW = ['B', 'D', 'H', 'PSW'] as const;
const COND = ['NZ', 'Z', 'NC', 'C', 'PO', 'PE', 'P', 'M'] as const;
const ALU = ['ADD', 'ADC', 'SUB', 'SBB', 'ANA', 'XRA', 'ORA', 'CMP'] as const;
const ALUI = ['ADI', 'ACI', 'SUI', 'SBI', 'ANI', 'XRI', 'ORI', 'CPI'] as const;

/** States for each opcode (the conditional calls and returns: when not taken; taken adds 6). From the 1975 manual. */
export const I8080_STATES: number[] = (() => {
  const s = new Array<number>(256).fill(4);
  for (let op = 0; op < 256; op++) {
    const hi = op >> 6;
    const mid = (op >> 3) & 7;
    const lo = op & 7;
    if (hi === 1) s[op] = op === 0x76 ? 7 : mid === 6 || lo === 6 ? 7 : 5;
    else if (hi === 2) s[op] = lo === 6 ? 7 : 4;
    else if (hi === 0) {
      if (lo === 0) s[op] = 4;
      else if (lo === 1) s[op] = mid & 1 ? 10 : 10; // LXI / DAD
      else if (lo === 2) s[op] = [7, 7, 7, 7, 16, 16, 13, 13][mid]; // STAX LDAX SHLD LHLD STA LDA
      else if (lo === 3) s[op] = 5; // INX DCX
      else if (lo === 4 || lo === 5) s[op] = mid === 6 ? 10 : 5; // INR DCR
      else if (lo === 6) s[op] = mid === 6 ? 10 : 7; // MVI
      else s[op] = 4; // rotates, DAA, CMA, STC, CMC
    } else {
      if (lo === 0) s[op] = 5; // Rcc (11 taken)
      else if (lo === 1) s[op] = mid & 1 ? [10, 10, 5, 5][mid >> 1] : 10; // POP; RET RET* PCHL SPHL
      else if (lo === 2) s[op] = 10; // Jcc
      else if (lo === 3) s[op] = [10, 10, 10, 10, 18, 4, 4, 4][mid]; // JMP JMP* OUT IN XTHL XCHG DI EI
      else if (lo === 4) s[op] = 11; // Ccc (17 taken)
      else if (lo === 5) s[op] = mid & 1 ? 17 : 11; // CALL (and its undocumented copies) / PUSH
      else if (lo === 6) s[op] = 7;
      else s[op] = 11; // RST
    }
  }
  return s;
})();

/** States in each opcode's M1 (fetch) cycle: 5 where the 8080 needs an extra state before the next cycle, else 4. */
export const I8080_M1: number[] = (() => {
  const m = new Array<number>(256).fill(4);
  for (let op = 0; op < 256; op++) {
    const hi = op >> 6;
    const mid = (op >> 3) & 7;
    const lo = op & 7;
    if (hi === 1 && op !== 0x76 && mid !== 6 && lo !== 6) m[op] = 5; // MOV r,r
    else if (hi === 0 && (lo === 4 || lo === 5) && mid !== 6) m[op] = 5; // INR r, DCR r
    else if (hi === 0 && lo === 3) m[op] = 5; // INX, DCX
    else if (hi === 3 && (lo === 0 || lo === 4 || lo === 5 || lo === 7)) m[op] = 5; // Rcc, Ccc, CALL, PUSH, RST
    else if (op === 0xe9 || op === 0xf9) m[op] = 5; // PCHL, SPHL
  }
  return m;
})();

function hx(v: number, d = 2): string {
  return intelHex(v, d);
}

const LENGTH = (() => {
  const t = new Uint8Array(256).fill(1);
  for (let op = 0; op < 256; op++) {
    if ((op & 0xc7) === 0x06 || (op & 0xc7) === 0xc6 || op === 0xd3 || op === 0xdb) t[op] = 2;
    else if ((op & 0xcf) === 0x01 || [0x22, 0x2a, 0x32, 0x3a].includes(op) || (op & 0xc7) === 0xc2 || (op & 0xc7) === 0xc4 || op === 0xc3 || op === 0xcb || op === 0xcd || op === 0xdd || op === 0xed || op === 0xfd) t[op] = 3;
  }
  return t;
})();

/** Bytes in an instruction. */
export function i8080Length(op: number): 1 | 2 | 3 {
  return LENGTH[op & 0xff] as 1 | 2 | 3;
}

const ALU_SYM = ['+', '+', '−', '−', 'AND', 'XOR', 'OR', 'compared with'];
const ROT = [
  ['RLC', 'rotate A left'],
  ['RRC', 'rotate A right'],
  ['RAL', 'rotate A left through CY'],
  ['RAR', 'rotate A right through CY'],
  ['DAA', 'decimal adjust A'],
  ['CMA', 'A ← NOT A'],
  ['STC', 'CY ← 1'],
  ['CMC', 'CY ← NOT CY'],
];

function decodeNow(op: number, b1: number, b2: number): Decoded {
  const w = b1 | (b2 << 8);
  const hi = op >> 6;
  const mid = (op >> 3) & 7;
  const lo = op & 7;
  const D = (text: string, meaning: string, addr?: number): Decoded => ({ op: text.split(' ')[0], text, meaning, addr });
  if (hi === 1) return op === 0x76 ? D('HLT', 'halt') : D(`MOV ${REG[mid]},${REG[lo]}`, `${REG[mid]} ← ${REG[lo]}`);
  if (hi === 2) return D(`${ALU[mid]} ${REG[lo]}`, `A ← A ${ALU_SYM[mid]} ${REG[lo]}${mid === 1 ? ' + CY' : mid === 3 ? ' − CY' : ''}`);
  if (hi === 0) {
    switch (lo) {
      case 0:
        return D('NOP', op ? 'nothing (an undocumented copy of NOP)' : 'nothing');
      case 1:
        return mid & 1 ? D(`DAD ${PAIR[mid >> 1]}`, `HL ← HL + ${PAIR[mid >> 1]}`) : D(`LXI ${PAIR[mid >> 1]},${hx(w, 4)}`, `${PAIR[mid >> 1]} ← ${hx(w, 4)}`);
      case 2:
        switch (mid) {
          case 0:
            return D('STAX B', '[BC] ← A');
          case 1:
            return D('LDAX B', 'A ← [BC]');
          case 2:
            return D('STAX D', '[DE] ← A');
          case 3:
            return D('LDAX D', 'A ← [DE]');
          case 4:
            return D(`SHLD ${hx(w, 4)}`, `[${hx(w, 4)}] ← L, H`, w);
          case 5:
            return D(`LHLD ${hx(w, 4)}`, `L, H ← [${hx(w, 4)}]`, w);
          case 6:
            return D(`STA ${hx(w, 4)}`, `[${hx(w, 4)}] ← A`, w);
          default:
            return D(`LDA ${hx(w, 4)}`, `A ← [${hx(w, 4)}]`, w);
        }
      case 3:
        return mid & 1 ? D(`DCX ${PAIR[mid >> 1]}`, `${PAIR[mid >> 1]} ← ${PAIR[mid >> 1]} − 1`) : D(`INX ${PAIR[mid >> 1]}`, `${PAIR[mid >> 1]} ← ${PAIR[mid >> 1]} + 1`);
      case 4:
        return D(`INR ${REG[mid]}`, `${REG[mid]} ← ${REG[mid]} + 1`);
      case 5:
        return D(`DCR ${REG[mid]}`, `${REG[mid]} ← ${REG[mid]} − 1`);
      case 6:
        return D(`MVI ${REG[mid]},${hx(b1)}`, `${REG[mid]} ← ${hx(b1)}`);
      default:
        return D(ROT[mid][0], ROT[mid][1]);
    }
  }
  switch (lo) {
    case 0:
      return D(`R${COND[mid]}`, `return if ${COND[mid]}`);
    case 1:
      if (!(mid & 1)) return D(`POP ${PAIR_PSW[mid >> 1]}`, `${PAIR_PSW[mid >> 1]} ← the stack`);
      if (mid === 1) return D('RET', 'return');
      if (mid === 3) return D('RET', 'return (an undocumented copy of RET)');
      return mid === 5 ? D('PCHL', 'PC ← HL') : D('SPHL', 'SP ← HL');
    case 2:
      return D(`J${COND[mid]} ${hx(w, 4)}`, `jump if ${COND[mid]}`, w);
    case 3:
      switch (mid) {
        case 0:
          return D(`JMP ${hx(w, 4)}`, 'jump', w);
        case 1:
          return D(`JMP ${hx(w, 4)}`, 'jump (an undocumented copy of JMP)', w);
        case 2:
          return D(`OUT ${hx(b1)}`, `port ${hx(b1)} ← A`);
        case 3:
          return D(`IN ${hx(b1)}`, `A ← port ${hx(b1)}`);
        case 4:
          return D('XTHL', 'swap HL with the top of the stack');
        case 5:
          return D('XCHG', 'swap HL and DE');
        case 6:
          return D('DI', 'disable interrupts');
        default:
          return D('EI', 'enable interrupts');
      }
    case 4:
      return D(`C${COND[mid]} ${hx(w, 4)}`, `call if ${COND[mid]}`, w);
    case 5:
      if (!(mid & 1)) return D(`PUSH ${PAIR_PSW[mid >> 1]}`, `the stack ← ${PAIR_PSW[mid >> 1]}`);
      return D(`CALL ${hx(w, 4)}`, op === 0xcd ? 'call' : 'call (an undocumented copy of CALL)', w);
    case 6:
      return D(`${ALUI[mid]} ${hx(b1)}`, `A ← A ${ALU_SYM[mid]} ${hx(b1)}`);
    default:
      return D(`RST ${mid}`, `call ${hx(mid * 8, 4)}`, mid * 8);
  }
}

const DECODED = new Map<number, Decoded>();

/** Decode one instruction (b1, b2: the bytes after the opcode). Cached by its bytes: treat the result as read-only. */
export function decode8080(op: number, b1 = 0, b2 = 0): Decoded {
  const len = i8080Length(op);
  const key = len === 1 ? op : len === 2 ? op | (b1 << 8) | 0x1000000 : op | (b1 << 8) | (b2 << 16) | 0x2000000;
  let d = DECODED.get(key);
  if (!d) {
    if (DECODED.size > 50_000) DECODED.clear();
    d = decodeNow(op, len > 1 ? b1 : 0, len > 2 ? b2 : 0);
    DECODED.set(key, d);
  }
  return d;
}

/** What an 8080's ports are wired to. */
export interface I8080Io {
  /** IN: the byte on the data bus from this port (the bus floats to FFH where nothing answers). */
  in?(port: number): number;
  out?(port: number, value: number): void;
  /** Does an OUT to this port reach the world outside (a line, a printer), so it must run at its exact time? Default true. */
  outside?(port: number): boolean;
}

export type BusHook = (kind: BusKind, addr: number, data: number, states: number) => void;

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
const REG_IDS = ['A', 'B', 'C', 'D', 'E', 'H', 'L', 'SP', 'F'];

export class I8080 implements Machine {
  readonly name = 'Intel 8080';
  readonly paperTitle = 'Intel 8080: one row per instruction';
  readonly memory: WordMemory;
  readonly memories: WordMemory[];
  readonly registers: RegisterSpec[] = [
    { id: 'PC', label: 'Program counter', bits: 16 },
    { id: 'SP', label: 'Stack pointer', bits: 16 },
    ...['A', 'B', 'C', 'D', 'E', 'H', 'L'].map((r) => ({ id: r, label: `Register ${r}`, bits: 8 })),
    { id: 'F', label: 'Flags (S Z 0 AC 0 P 1 CY)', bits: 8 },
  ];
  readonly changed = new Emitter<void>();
  io: I8080Io = {};
  /** Called for every machine cycle (an Altair's lights). */
  busHook: BusHook | null = null;
  /** Refuse writes here (an Altair's PROTECT). */
  writeProtect: ((addr: number) => boolean) | null = null;
  /** What a read from an address with no memory gives (the Altair's data bus floats high: FFH). */
  floating = 0xff;

  A = 0;
  B = 0;
  C = 0;
  D = 0;
  E = 0;
  H = 0;
  L = 0;
  SP = 0;
  PC = 0;
  fS = 0;
  fZ = 0;
  fAC = 0;
  fP = 0;
  fCY = 0;
  /** Interrupts enabled (EI/DI): the INTE light. */
  inte = 0;
  halted = false;
  haltReason: string | null = null;
  instructions = 0;
  states = 0;
  execTime: Time = 0;
  lean = false;
  /** The last machine cycle's address and data (what a stopped front panel shows). */
  busAddr = 0;
  busData = 0;
  busStatus = BUS_STATUS.fetch;

  // the bus cycles of the last 32 instructions, for replaying the rounds of a skipped wait loop
  private readonly ringK: BusKind[] = new Array<BusKind>(256).fill('fetch');
  private readonly ringA = new Uint16Array(256);
  private readonly ringD = new Uint8Array(256);
  private readonly ringS = new Uint8Array(256);
  private readonly ringStart = new Uint16Array(32);
  private ringN = 0;
  private ringI = 0;

  stateInto(into: Float64Array): void {
    into[0] = this.PC;
    into[1] = this.A;
    into[2] = this.B;
    into[3] = this.C;
    into[4] = this.D;
    into[5] = this.E;
    into[6] = this.H;
    into[7] = this.L;
    into[8] = this.SP;
    into[9] = this.F;
    into[10] = this.inte;
    into[11] = this.halted ? 1 : 0;
  }

  /** Count k more rounds of the last n instructions (and put their bus cycles on the bus k more times). */
  repeated(k: number, n: number, us: Time): void {
    this.instructions += k * n;
    this.states += Math.round((k * us) / I8080_STATE_US);
    if (!this.busHook || n > 32) return;
    const first = this.ringStart[(this.ringI - n + 32 * 64) % 32];
    const last = this.ringN;
    for (let c = first; c !== last; c = (c + 1) & 255) this.busHook(this.ringK[c], this.ringA[c], this.ringD[c], this.ringS[c] * k);
  }

  // the machine cycles of the instruction being executed (kind, address, data, states)
  private cyc = 0;
  private cycKind: BusKind[] = [];
  private cycAddr = new Uint16Array(8);
  private cycData = new Uint8Array(8);
  private cycStates = new Uint8Array(8);

  constructor(opts: { memoryBytes?: number } = {}) {
    this.memory = new WordMemory('memory', 65536, 8);
    this.memory.installed = opts.memoryBytes ?? 65536;
    this.memories = [this.memory];
  }

  get F(): number {
    return (this.fS << 7) | (this.fZ << 6) | (this.fAC << 4) | (this.fP << 2) | 2 | this.fCY;
  }

  set F(v: number) {
    this.fS = (v >> 7) & 1;
    this.fZ = (v >> 6) & 1;
    this.fAC = (v >> 4) & 1;
    this.fP = (v >> 2) & 1;
    this.fCY = v & 1;
  }

  get BC(): number {
    return (this.B << 8) | this.C;
  }
  get DE(): number {
    return (this.D << 8) | this.E;
  }
  get HL(): number {
    return (this.H << 8) | this.L;
  }

  reg(id: string): number {
    switch (id) {
      case 'PC':
        return this.PC;
      case 'SP':
        return this.SP;
      case 'F':
        return this.F;
      case 'A':
        return this.A;
      case 'B':
        return this.B;
      case 'C':
        return this.C;
      case 'D':
        return this.D;
      case 'E':
        return this.E;
      case 'H':
        return this.H;
      case 'L':
        return this.L;
      default:
        return 0;
    }
  }

  /** The 8080's RESET: the program counter to 0, interrupts off, out of a halt. Nothing else changes. */
  reset(): void {
    this.PC = 0;
    this.inte = 0;
    this.halted = false;
    this.haltReason = null;
    this.busAddr = 0;
    this.busData = this.peek(0);
    this.busStatus = BUS_STATUS.fetch;
    this.changed.emit();
  }

  resume(): void {
    this.halted = false;
    this.haltReason = null;
    this.changed.emit();
  }

  /** A memory byte as the CPU would read it (FFH where no memory answers). */
  peek(addr: number): number {
    const a = addr & 0xffff;
    return a < this.memory.installed ? this.memory.words[a] : this.floating;
  }

  private readonly nextInfo = { pc: 0, duration: 0, outside: false };

  /** For running ahead: the next instruction's address, its real time, and whether it acts outside (an OUT the board says reaches the world). */
  peekNext(): { pc: number; duration: Time; outside: boolean } | null {
    if (this.halted) return null;
    const op = this.peek(this.PC);
    const n = this.nextInfo;
    n.pc = this.PC;
    n.duration = this.statesFor(op) * I8080_STATE_US;
    n.outside = op === 0xd3 && (this.io.outside ? this.io.outside(this.peek(this.PC + 1)) : true);
    return n;
  }

  touchesOutside(p: Preview): boolean {
    const op = p.word & 0xff;
    if (op !== 0xd3) return false;
    const port = (p.word >> 8) & 0xff;
    return this.io.outside ? this.io.outside(port) : true;
  }

  /** States this instruction will take now (conditional calls and returns depend on the flags). */
  statesFor(op: number): number {
    const s = I8080_STATES[op];
    if ((op & 0xc7) === 0xc0 || (op & 0xc7) === 0xc4) return this.cond((op >> 3) & 7) ? s + 6 : s;
    return s;
  }

  cond(c: number): boolean {
    switch (c) {
      case 0:
        return !this.fZ;
      case 1:
        return !!this.fZ;
      case 2:
        return !this.fCY;
      case 3:
        return !!this.fCY;
      case 4:
        return !this.fP;
      case 5:
        return !!this.fP;
      case 6:
        return !this.fS;
      default:
        return !!this.fS;
    }
  }

  preview(): Preview | null {
    if (this.halted) return null;
    const pc = this.PC;
    const op = this.peek(pc);
    const b1 = this.peek(pc + 1);
    const b2 = this.peek(pc + 2);
    const decoded = decode8080(op, b1, b2);
    const n = this.statesFor(op);
    const T = I8080_STATE_US;
    const m1 = Math.min(n, I8080_M1[op]);
    const phases: Phase[] = [
      { name: 'M1 T1–T3', kind: 'fetch', at: 0, dur: 3 * T, addr: pc, label: 'status and the address out; the opcode comes back on the data bus' },
      { name: `M1 T4${m1 === 5 ? '–T5' : ''}`, kind: 'decode', at: 3 * T, dur: (m1 - 3) * T, label: 'the opcode is decoded' },
    ];
    if (n > m1) phases.push({ name: `M2–M${1 + Math.ceil((n - m1) / 3)}`, kind: 'execute', at: m1 * T, dur: (n - m1) * T, addr: decoded.addr, label: decoded.meaning });
    return { pc, word: op | (b1 << 8) | (b2 << 16), decoded, phases, duration: n * T };
  }

  // ---- the bus ---------------------------------------------------------------------------------------------
  private bus(kind: BusKind, addr: number, data: number, states = 3): void {
    const i = this.cyc++;
    this.cycKind[i] = kind;
    this.cycAddr[i] = addr;
    this.cycData[i] = data;
    this.cycStates[i] = states;
  }

  private rd(addr: number, kind: BusKind = 'read'): number {
    const v = this.peek(addr);
    this.bus(kind, addr & 0xffff, v);
    return v;
  }

  private wr(addr: number, v: number, kind: BusKind = 'write', by = ''): void {
    const a = addr & 0xffff;
    v &= 0xff;
    this.bus(kind, a, v);
    if (a >= this.memory.installed || this.writeProtect?.(a)) return;
    const before = this.memory.words[a];
    if (before === v) return;
    this.memory.write(a, v, by);
    if (this.writes === NO_WRITES) this.writes = [];
    this.writes.push({ memory: 'memory', addr: a, before, after: v });
  }

  private writes: MemWrite[] = NO_WRITES;

  private push16(v: number, by: string): void {
    this.SP = (this.SP - 1) & 0xffff;
    this.wr(this.SP, v >> 8, 'stack-write', by);
    this.SP = (this.SP - 1) & 0xffff;
    this.wr(this.SP, v & 0xff, 'stack-write', by);
  }

  private pop16(): number {
    const lo = this.rd(this.SP, 'stack-read');
    this.SP = (this.SP + 1) & 0xffff;
    const hi = this.rd(this.SP, 'stack-read');
    this.SP = (this.SP + 1) & 0xffff;
    return lo | (hi << 8);
  }

  private getR(r: number): number {
    switch (r) {
      case 0:
        return this.B;
      case 1:
        return this.C;
      case 2:
        return this.D;
      case 3:
        return this.E;
      case 4:
        return this.H;
      case 5:
        return this.L;
      case 6:
        return this.rd(this.HL);
      default:
        return this.A;
    }
  }

  private setR(r: number, v: number, by: string): void {
    v &= 0xff;
    switch (r) {
      case 0:
        this.B = v;
        break;
      case 1:
        this.C = v;
        break;
      case 2:
        this.D = v;
        break;
      case 3:
        this.E = v;
        break;
      case 4:
        this.H = v;
        break;
      case 5:
        this.L = v;
        break;
      case 6:
        this.wr(this.HL, v, 'write', by);
        break;
      default:
        this.A = v;
    }
  }

  private szp(v: number): void {
    this.fS = (v >> 7) & 1;
    this.fZ = v === 0 ? 1 : 0;
    this.fP = PARITY[v];
  }

  private alu(k: number, v: number): void {
    const a = this.A;
    switch (k) {
      case 0: // ADD
      case 1: {
        // ADC
        const c = k === 1 ? this.fCY : 0;
        const r = a + v + c;
        this.fAC = ((a & 15) + (v & 15) + c) > 15 ? 1 : 0;
        this.fCY = r > 0xff ? 1 : 0;
        this.A = r & 0xff;
        this.szp(this.A);
        return;
      }
      case 2: // SUB
      case 3: // SBB
      case 7: {
        // CMP: as SUB, A kept
        const borrow = k === 3 ? this.fCY : 0;
        const r = a - v - borrow;
        this.fAC = ((a & 15) + (~v & 15) + (borrow ? 0 : 1)) > 15 ? 1 : 0;
        this.fCY = r < 0 ? 1 : 0;
        const res = r & 0xff;
        this.szp(res);
        if (k !== 7) this.A = res;
        return;
      }
      case 4: // ANA: AC is the OR of the operands' bit 3 on the 8080
        this.fAC = ((a | v) >> 3) & 1;
        this.A = a & v;
        this.fCY = 0;
        this.szp(this.A);
        return;
      case 5:
        this.A = a ^ v;
        this.fCY = 0;
        this.fAC = 0;
        this.szp(this.A);
        return;
      default:
        this.A = a | v;
        this.fCY = 0;
        this.fAC = 0;
        this.szp(this.A);
    }
  }

  execute(): Executed {
    const pc = this.PC;
    this.cyc = 0;
    this.writes = NO_WRITES;
    const op = this.peek(pc);
    this.bus('fetch', pc, op, 4);
    const len = i8080Length(op);
    const b1 = len > 1 ? this.rd(pc + 1) : 0;
    const b2 = len > 2 ? this.rd(pc + 2) : 0;
    const w = b1 | (b2 << 8);
    const decoded = decode8080(op, b1, b2);
    const by = decoded.text;
    const total = this.statesFor(op);
    const a0 = this.A, b0 = this.B, c0 = this.C, d0 = this.D, e0 = this.E, h0 = this.H, l0 = this.L, sp0 = this.SP, f0 = this.lean ? 0 : this.F;
    this.PC = (pc + len) & 0xffff;
    let note: string | undefined;
    let halt: string | undefined;
    const hi = op >> 6;
    const mid = (op >> 3) & 7;
    const lo = op & 7;
    if (hi === 1) {
      if (op === 0x76) {
        this.halted = true;
        this.haltReason = 'HLT';
        halt = 'HLT';
        this.bus('halt', this.PC, this.peek(this.PC));
      } else this.setR(mid, this.getR(lo), by);
    } else if (hi === 2) this.alu(mid, this.getR(lo));
    else if (hi === 0) {
      switch (lo) {
        case 0:
          break;
        case 1:
          if (mid & 1) {
            const hl = this.HL + this.pairValue(mid >> 1);
            this.fCY = hl > 0xffff ? 1 : 0;
            this.H = (hl >> 8) & 0xff;
            this.L = hl & 0xff;
            this.bus('idle', this.busAddrLast(), 0);
            this.bus('idle', this.busAddrLast(), 0);
          } else this.setPair(mid >> 1, w);
          break;
        case 2:
          switch (mid) {
            case 0:
              this.wr(this.BC, this.A, 'write', by);
              break;
            case 1:
              this.A = this.rd(this.BC);
              break;
            case 2:
              this.wr(this.DE, this.A, 'write', by);
              break;
            case 3:
              this.A = this.rd(this.DE);
              break;
            case 4:
              this.wr(w, this.L, 'write', by);
              this.wr(w + 1, this.H, 'write', by);
              break;
            case 5:
              this.L = this.rd(w);
              this.H = this.rd(w + 1);
              break;
            case 6:
              this.wr(w, this.A, 'write', by);
              break;
            default:
              this.A = this.rd(w);
          }
          break;
        case 3:
          this.setPair(mid >> 1, this.pairValue(mid >> 1) + (mid & 1 ? -1 : 1));
          break;
        case 4: {
          const v = (this.getR(mid) + 1) & 0xff;
          this.fAC = (v & 15) === 0 ? 1 : 0;
          this.szp(v);
          this.setR(mid, v, by);
          break;
        }
        case 5: {
          const v = (this.getR(mid) - 1) & 0xff;
          this.fAC = (v & 15) === 15 ? 0 : 1;
          this.szp(v);
          this.setR(mid, v, by);
          break;
        }
        case 6:
          this.setR(mid, b1, by);
          break;
        default:
          switch (mid) {
            case 0: {
              const c = this.A >> 7;
              this.A = ((this.A << 1) | c) & 0xff;
              this.fCY = c;
              break;
            }
            case 1: {
              const c = this.A & 1;
              this.A = (this.A >> 1) | (c << 7);
              this.fCY = c;
              break;
            }
            case 2: {
              const c = this.A >> 7;
              this.A = ((this.A << 1) | this.fCY) & 0xff;
              this.fCY = c;
              break;
            }
            case 3: {
              const c = this.A & 1;
              this.A = (this.A >> 1) | (this.fCY << 7);
              this.fCY = c;
              break;
            }
            case 4: {
              let corr = 0;
              let cy = this.fCY;
              if ((this.A & 15) > 9 || this.fAC) corr |= 0x06;
              if (this.A > 0x99 || this.fCY) {
                corr |= 0x60;
                cy = 1;
              }
              const r = this.A + corr;
              this.fAC = ((this.A & 15) + (corr & 15)) > 15 ? 1 : 0;
              this.A = r & 0xff;
              this.fCY = cy;
              this.szp(this.A);
              break;
            }
            case 5:
              this.A = ~this.A & 0xff;
              break;
            case 6:
              this.fCY = 1;
              break;
            default:
              this.fCY ^= 1;
          }
      }
    } else {
      switch (lo) {
        case 0:
          if (this.cond(mid)) this.PC = this.pop16();
          else note = 'no return';
          break;
        case 1:
          if (!(mid & 1)) {
            const v = this.pop16();
            if (mid >> 1 === 3) {
              this.F = v & 0xff;
              this.A = v >> 8;
            } else this.setPair(mid >> 1, v);
          } else if (mid >> 1 <= 1) this.PC = this.pop16();
          else if (mid >> 1 === 2) this.PC = this.HL;
          else this.SP = this.HL;
          break;
        case 2:
          if (this.cond(mid)) this.PC = w;
          else note = 'no jump';
          break;
        case 3:
          switch (mid) {
            case 0:
            case 1:
              this.PC = w;
              break;
            case 2:
              this.bus('out', (b1 << 8) | b1, this.A);
              this.io.out?.(b1, this.A);
              break;
            case 3: {
              const v = this.io.in ? this.io.in(b1) & 0xff : 0xff;
              this.bus('in', (b1 << 8) | b1, v);
              this.A = v;
              break;
            }
            case 4: {
              const lo8 = this.rd(this.SP, 'stack-read');
              const hi8 = this.rd(this.SP + 1, 'stack-read');
              this.wr(this.SP + 1, this.H, 'stack-write', by);
              this.wr(this.SP, this.L, 'stack-write', by);
              this.cycStates[this.cyc - 1] = 5;
              this.H = hi8;
              this.L = lo8;
              break;
            }
            case 5: {
              const h = this.H;
              const l = this.L;
              this.H = this.D;
              this.L = this.E;
              this.D = h;
              this.E = l;
              break;
            }
            case 6:
              this.inte = 0;
              break;
            default:
              this.inte = 1;
          }
          break;
        case 4:
          if (this.cond(mid)) {
            this.push16(this.PC, by);
            this.PC = w;
          } else note = 'no call';
          break;
        case 5:
          if (!(mid & 1)) this.push16(mid >> 1 === 3 ? (this.A << 8) | this.F : this.pairValue(mid >> 1), by);
          else {
            this.push16(this.PC, by);
            this.PC = w;
          }
          break;
        case 6:
          this.alu(mid, b1);
          break;
        default:
          this.push16(this.PC, by);
          this.PC = mid * 8;
      }
    }
    // M1 takes what is left of the instruction's states
    let rest = 0;
    for (let i = 1; i < this.cyc; i++) rest += this.cycStates[i];
    this.cycStates[0] = Math.max(4, total - rest);
    this.instructions++;
    this.states += total;
    // the bus as it stands at the end (a stopped panel shows the next fetch)
    const last = this.cyc - 1;
    if (this.busHook) {
      this.ringStart[this.ringI] = this.ringN;
      this.ringI = (this.ringI + 1) & 31;
      for (let i = 0; i <= last; i++) {
        this.busHook(this.cycKind[i], this.cycAddr[i], this.cycData[i], this.cycStates[i]);
        const r = this.ringN;
        this.ringK[r] = this.cycKind[i];
        this.ringA[r] = this.cycAddr[i];
        this.ringD[r] = this.cycData[i];
        this.ringS[r] = this.cycStates[i];
        this.ringN = (r + 1) & 255;
      }
    }
    if (!halt) {
      this.busAddr = this.PC;
      this.busData = this.peek(this.PC);
      this.busStatus = BUS_STATUS.fetch;
    } else {
      this.busAddr = this.cycAddr[last];
      this.busData = this.cycData[last];
      this.busStatus = BUS_STATUS.halt;
    }
    let regs: RegChange[] = NO_REGS;
    if (!this.lean) {
      const after = [this.A, this.B, this.C, this.D, this.E, this.H, this.L, this.SP, this.F];
      const before = [a0, b0, c0, d0, e0, h0, l0, sp0, f0];
      for (let i = 0; i < 9; i++)
        if (before[i] !== after[i]) {
          if (regs === NO_REGS) regs = [];
          regs.push({ id: REG_IDS[i], before: before[i], after: after[i] });
        }
    }
    return { pc, word: op | (b1 << 8) | (b2 << 16), decoded, regs, writes: this.writes, halt, note };
  }

  /** The machine cycles of the last instruction (kind, address, data, states). */
  lastCycles(): { kind: BusKind; addr: number; data: number; states: number }[] {
    const out = [];
    for (let i = 0; i < this.cyc; i++) out.push({ kind: this.cycKind[i], addr: this.cycAddr[i], data: this.cycData[i], states: this.cycStates[i] });
    return out;
  }

  private busAddrLast(): number {
    return this.cyc ? this.cycAddr[this.cyc - 1] : this.PC;
  }

  private pairValue(p: number): number {
    switch (p) {
      case 0:
        return this.BC;
      case 1:
        return this.DE;
      case 2:
        return this.HL;
      default:
        return this.SP;
    }
  }

  private setPair(p: number, v: number): void {
    v &= 0xffff;
    switch (p) {
      case 0:
        this.B = v >> 8;
        this.C = v & 0xff;
        break;
      case 1:
        this.D = v >> 8;
        this.E = v & 0xff;
        break;
      case 2:
        this.H = v >> 8;
        this.L = v & 0xff;
        break;
      default:
        this.SP = v;
    }
  }

  paperColumns(): PaperColumn[] {
    return [
      { key: 'at', label: 'at', hint: 'Where the instruction is (hex)' },
      { key: 'code', label: 'bytes' },
      { key: 'instr', label: 'instruction' },
      { key: 'states', label: 'states', hint: '500 ns each at 2 MHz' },
      { key: 'a', label: 'A' },
      { key: 'regs', label: 'registers changed' },
      { key: 'flags', label: 'S Z AC P CY' },
      { key: 'mem', label: 'memory changed' },
      { key: 'note', label: 'notes', predict: false },
    ];
  }

  paperRow(rec: CycleRecord): Record<string, PaperValue> {
    const op = rec.word & 0xff;
    const len = i8080Length(op);
    const bytes = [op, (rec.word >> 8) & 0xff, (rec.word >> 16) & 0xff].slice(0, len);
    const h2 = (v: number) => v.toString(16).toUpperCase().padStart(2, '0');
    return {
      at: rec.pc.toString(16).toUpperCase().padStart(4, '0'),
      code: bytes.map(h2).join(' '),
      instr: rec.decoded.text,
      states: Math.round((rec.t1 - rec.t0) / I8080_STATE_US),
      a: h2(this.A),
      regs: rec.regs
        .filter((r) => r.id !== 'A' && r.id !== 'F')
        .map((r) => `${r.id}=${r.id === 'SP' ? Number(r.after).toString(16).toUpperCase().padStart(4, '0') : h2(Number(r.after))}`)
        .join(' '),
      flags: `${this.fS} ${this.fZ} ${this.fAC} ${this.fP} ${this.fCY}`,
      mem: rec.writes.map((w) => `${w.addr.toString(16).toUpperCase().padStart(4, '0')} ← ${h2(w.after)}`).join(', '),
      note: rec.note ?? '',
    };
  }
}
