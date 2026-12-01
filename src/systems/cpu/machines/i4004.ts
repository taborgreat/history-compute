/**
 * The Intel 4004 (1971): the first microprocessor, a whole CPU on one chip.
 * Four bits wide; 46 instructions (41 of one word, 5 of two); a 740 kHz
 * two-phase clock, eight clock periods to an instruction cycle (10.8 µs), two
 * cycles (21.6 µs) for the two-word instructions and FIN; 12-bit program
 * addresses (4096 bytes of ROM); an address stack of four 12-bit registers,
 * one the program counter and three for return addresses; sixteen 4-bit index
 * registers, used in pairs for 8-bit values; DAA and KBP for decimal and
 * keyboard work. (Intel, MCS-4 Micro Computer Set Users Manual, rev. 1973.)
 *
 * Around it, as in the MCS-4 set: 4001 ROMs (256 × 8 bits of program each,
 * and a 4-line I/O port) and 4002 RAMs (four registers of sixteen 4-bit
 * characters plus four status characters, and a 4-line output port). SRC
 * sends a register pair out as the address the next RAM or I/O instruction
 * uses: for RAM, chip (2 bits), register (2) and character (4); for a ROM
 * port, the ROM chip (the high 4 bits).
 *
 *   const cpu = new I4004();
 *   cpu.rom.load(bytes);                        // the mask-programmed 4001s
 *   cpu.board = { romIn: (chip) => keyRows() };  // what the ports are wired to
 *   const runner = new CpuRunner(sim, cpu, { stepName: 'instruction', lean: true, ahead: ms(2) });  runner.run();
 */
import { Emitter } from '../../../core/emitter';
import type { PaperColumn, PaperValue } from '../../../core/paper';
import type { Time } from '../../../core/time';
import { WordMemory } from '../memory';
import type { CycleRecord, Decoded, Executed, Machine, MemWrite, Phase, Preview, RegChange, RegisterSpec } from '../types';
import { intelHex } from './intel-asm';

/** The 4004's maximum clock (the MCS-4 manual's 740 kHz): one clock period is 1.35 µs. */
export const I4004_CLOCK_HZ = 740_000;
export const I4004_CLOCK_US = 1.35;
/** One instruction cycle: eight clock periods, A1 A2 A3 M1 M2 X1 X2 X3. */
export const I4004_CYCLE_US = 8 * I4004_CLOCK_US;

/** JCN's condition bits C1 C2 C3 C4: C1 inverts; C2 A = 0; C3 carry = 1; C4 TEST pin = 0. Names the bench's assembler accepts. */
export const JCN_CONDITIONS: Record<string, number> = {
  TZ: 0b0001, // TEST = 0
  C1: 0b0010, // carry = 1
  AZ: 0b0100, // A = 0
  TN: 0b1001, // TEST = 1
  C0: 0b1010, // carry = 0
  AN: 0b1100, // A ≠ 0
  NC: 0b1010,
  NZ: 0b1100,
  Z: 0b0100,
  C: 0b0010,
  T: 0b0001,
};

const COND_NAME: Record<number, string> = { 1: 'TZ', 2: 'C1', 4: 'AZ', 9: 'TN', 10: 'C0', 12: 'AN' };

/** The two-word instructions (and FIN, one word in two cycles). */
export function i4004Cycles(op: number): 1 | 2 {
  const hi = op >> 4;
  if (hi === 0x1 || hi === 0x4 || hi === 0x5 || hi === 0x7) return 2; // JCN JUN JMS ISZ
  if (hi === 0x2 && (op & 1) === 0) return 2; // FIM
  if (hi === 0x3 && (op & 1) === 0) return 2; // FIN
  return 1;
}

/** Words (bytes) in the instruction. */
export function i4004Words(op: number): 1 | 2 {
  const hi = op >> 4;
  if (hi === 0x1 || hi === 0x4 || hi === 0x5 || hi === 0x7) return 2;
  if (hi === 0x2 && (op & 1) === 0) return 2;
  return 1;
}

const IO_OPS = ['WRM', 'WMP', 'WRR', 'WPM', 'WR0', 'WR1', 'WR2', 'WR3', 'SBM', 'RDM', 'RDR', 'ADM', 'RD0', 'RD1', 'RD2', 'RD3'];
const ACC_OPS = ['CLB', 'CLC', 'IAC', 'CMC', 'CMA', 'RAL', 'RAR', 'TCC', 'DAC', 'TCS', 'STC', 'DAA', 'KBP', 'DCL'];

/** The 46 instructions, for the Code lens: mnemonic, form, words, what it does. */
export const I4004_INSTRUCTIONS: { op: string; code: string; words: 1 | 2; does: string }[] = [
  { op: 'NOP', code: '0000 0000', words: 1, does: 'nothing' },
  { op: 'JCN c,a', code: '0001 CCCC  AAAA AAAA', words: 2, does: 'jump within the page if the condition holds (C1 invert, C2 A=0, C3 carry, C4 TEST=0)' },
  { op: 'FIM Pp,d', code: '0010 PPP0  DDDD DDDD', words: 2, does: 'pair p ← 8-bit data' },
  { op: 'SRC Pp', code: '0010 PPP1', words: 1, does: 'send pair p out as the RAM or port address' },
  { op: 'FIN Pp', code: '0011 PPP0', words: 1, does: 'pair p ← the ROM byte this page, at the address in pair 0 (two cycles)' },
  { op: 'JIN Pp', code: '0011 PPP1', words: 1, does: 'jump within the page to the address in pair p' },
  { op: 'JUN a', code: '0100 AAAA  AAAA AAAA', words: 2, does: 'jump to a 12-bit address' },
  { op: 'JMS a', code: '0101 AAAA  AAAA AAAA', words: 2, does: 'call: push the return address, jump' },
  { op: 'INC Rr', code: '0110 RRRR', words: 1, does: 'Rr ← Rr + 1' },
  { op: 'ISZ Rr,a', code: '0111 RRRR  AAAA AAAA', words: 2, does: 'Rr ← Rr + 1; jump within the page unless it became 0' },
  { op: 'ADD Rr', code: '1000 RRRR', words: 1, does: 'A ← A + Rr + carry' },
  { op: 'SUB Rr', code: '1001 RRRR', words: 1, does: 'A ← A + ¬Rr + ¬carry (carry 1: no borrow)' },
  { op: 'LD Rr', code: '1010 RRRR', words: 1, does: 'A ← Rr' },
  { op: 'XCH Rr', code: '1011 RRRR', words: 1, does: 'swap A and Rr' },
  { op: 'BBL d', code: '1100 DDDD', words: 1, does: 'return, and A ← d' },
  { op: 'LDM d', code: '1101 DDDD', words: 1, does: 'A ← d' },
  ...IO_OPS.map((op, i) => ({ op, code: `1110 ${i.toString(2).padStart(4, '0')}`, words: 1 as const, does: ioDoes(op) })),
  ...ACC_OPS.map((op, i) => ({ op, code: `1111 ${i.toString(2).padStart(4, '0')}`, words: 1 as const, does: accDoes(op) })),
];

function ioDoes(op: string): string {
  const d: Record<string, string> = {
    WRM: 'RAM character ← A',
    WMP: 'RAM output port ← A',
    WRR: 'ROM I/O port ← A',
    WPM: 'write program RAM (not fitted here)',
    SBM: 'A ← A + ¬M + ¬carry',
    RDM: 'A ← RAM character',
    RDR: 'A ← ROM I/O port',
    ADM: 'A ← A + M + carry',
  };
  if (/^WR\d/.test(op)) return `RAM status character ${op[2]} ← A`;
  if (/^RD\d/.test(op)) return `A ← RAM status character ${op[2]}`;
  return d[op];
}

function accDoes(op: string): string {
  return {
    CLB: 'A ← 0, carry ← 0',
    CLC: 'carry ← 0',
    IAC: 'A ← A + 1',
    CMC: 'carry ← ¬carry',
    CMA: 'A ← ¬A',
    RAL: 'rotate A left through carry',
    RAR: 'rotate A right through carry',
    TCC: 'A ← carry, carry ← 0',
    DAC: 'A ← A − 1',
    TCS: 'A ← 9 or 10 (carry 0 or 1), carry ← 0: for decimal subtraction',
    STC: 'carry ← 1',
    DAA: 'A ← A + 6 if A > 9 or carry (decimal adjust)',
    KBP: 'one key of four → its number (0, 1–4, or 15 for more than one)',
    DCL: 'choose the RAM bank from A',
  }[op]!;
}

const DECODED = new Map<number, Decoded>();

/** Decode an instruction (and its second word, if any). Cached: treat the result as read-only. */
export function decode4004(op: number, second = 0, at = 0): Decoded {
  const words = i4004Words(op);
  const key = op | ((words === 2 ? second : 0) << 8) | (((at + words) & 0xf00) << 8);
  let d = DECODED.get(key);
  if (!d) {
    if (DECODED.size > 50_000) DECODED.clear();
    d = decodeNow(op, words === 2 ? second : 0, at);
    DECODED.set(key, d);
  }
  return d;
}

function decodeNow(op: number, second: number, at: number): Decoded {
  const hi = op >> 4;
  const lo = op & 15;
  const p = lo >> 1;
  const nextPage = (at + i4004Words(op)) & 0xf00;
  const hx = (v: number, d = 2) => intelHex(v, d);
  switch (hi) {
    case 0x0:
      return { op: 'NOP', text: lo ? `NOP (${hx(op)} is not a 4004 instruction)` : 'NOP', meaning: 'nothing' };
    case 0x1: {
      const c = COND_NAME[lo] ?? String(lo);
      return { op: 'JCN', text: `JCN ${c},${hx(nextPage | second, 3)}`, addr: nextPage | second, meaning: `jump if ${condText(lo)}` };
    }
    case 0x2:
      return lo & 1
        ? { op: 'SRC', text: `SRC P${p}`, meaning: `send P${p} out as the address` }
        : { op: 'FIM', text: `FIM P${p},${hx(second)}`, meaning: `P${p} ← ${hx(second)}` };
    case 0x3:
      return lo & 1 ? { op: 'JIN', text: `JIN P${p}`, meaning: `PC ← P${p} (this page)` } : { op: 'FIN', text: `FIN P${p}`, meaning: `P${p} ← ROM[P0] (this page)` };
    case 0x4:
      return { op: 'JUN', text: `JUN ${hx((lo << 8) | second, 3)}`, addr: (lo << 8) | second, meaning: 'jump' };
    case 0x5:
      return { op: 'JMS', text: `JMS ${hx((lo << 8) | second, 3)}`, addr: (lo << 8) | second, meaning: 'call' };
    case 0x6:
      return { op: 'INC', text: `INC R${lo}`, meaning: `R${lo} ← R${lo} + 1` };
    case 0x7:
      return { op: 'ISZ', text: `ISZ R${lo},${hx(nextPage | second, 3)}`, addr: nextPage | second, meaning: `R${lo} + 1; jump unless 0` };
    case 0x8:
      return { op: 'ADD', text: `ADD R${lo}`, meaning: `A ← A + R${lo} + C` };
    case 0x9:
      return { op: 'SUB', text: `SUB R${lo}`, meaning: `A ← A − R${lo} − borrow` };
    case 0xa:
      return { op: 'LD', text: `LD R${lo}`, meaning: `A ← R${lo}` };
    case 0xb:
      return { op: 'XCH', text: `XCH R${lo}`, meaning: `A ↔ R${lo}` };
    case 0xc:
      return { op: 'BBL', text: `BBL ${lo}`, meaning: `return, A ← ${lo}` };
    case 0xd:
      return { op: 'LDM', text: `LDM ${lo}`, meaning: `A ← ${lo}` };
    case 0xe:
      return { op: IO_OPS[lo], text: IO_OPS[lo], meaning: ioDoes(IO_OPS[lo]) };
    default:
      return lo < ACC_OPS.length ? { op: ACC_OPS[lo], text: ACC_OPS[lo], meaning: accDoes(ACC_OPS[lo]) } : { op: 'NOP', text: `NOP (${hx(op)} is not a 4004 instruction)`, meaning: 'nothing' };
  }
}

function condText(c: number): string {
  const parts: string[] = [];
  if (c & 4) parts.push('A = 0');
  if (c & 2) parts.push('carry = 1');
  if (c & 1) parts.push('TEST = 0');
  const s = parts.length ? parts.join(' or ') : 'never';
  return c & 8 ? (parts.length ? `not (${s})` : 'always') : s;
}

/** KBP: a keyboard row's one-of-four lines into the key's number (MCS-4 manual): 0 none, 1–4, 15 for two or more. */
export function kbp(a: number): number {
  switch (a & 15) {
    case 0:
      return 0;
    case 1:
      return 1;
    case 2:
      return 2;
    case 4:
      return 3;
    case 8:
      return 4;
    default:
      return 15;
  }
}

/** What the chips around the 4004 are wired to. */
export interface I4004Board {
  /** RDR: the four lines into ROM chip `chip`'s I/O port (wired as inputs). */
  romIn?(chip: number): number;
  /** The TEST pin (true = high). Tied low if not given. */
  test?(): boolean;
  /** Does a write to this port reach the world outside the board at once (a line to a Teletype), so it must happen at its exact time? */
  outside?(port: I4004Port): boolean;
}

export interface I4004Port {
  kind: 'rom' | 'ram';
  chip: number;
  bank: number;
}

export interface PortWrite extends I4004Port {
  value: number;
  t: Time;
}

const NO_REGS: RegChange[] = [];
const NO_WRITES: MemWrite[] = [];

export class I4004 implements Machine {
  readonly name = 'Intel 4004';
  readonly paperTitle = 'Intel 4004: one row per instruction';
  /** Program store: sixteen 4001s of 256 bytes (the bench fits what the program needs). */
  readonly rom = new WordMemory('ROM', 4096, 8);
  /** Bank 0's four 4002s: chip × 64 + register × 16 + character, four bits each. */
  readonly ram = new WordMemory('RAM', 256, 4);
  /** Their status characters: chip × 16 + register × 4 + n. */
  readonly status = new WordMemory('RAM status', 64, 4);
  readonly memories = [this.rom, this.ram, this.status];
  readonly registers: RegisterSpec[] = [
    { id: 'PC', label: 'Program counter', bits: 12 },
    { id: 'A', label: 'Accumulator', bits: 4 },
    { id: 'C', label: 'Carry', bits: 1 },
    ...Array.from({ length: 16 }, (_, i) => ({ id: `R${i}`, label: `Index register ${i}`, bits: 4 })),
  ];
  readonly changed = new Emitter<void>();
  /** Every output port written (value and time). */
  readonly portWritten = new Emitter<PortWrite>();
  board: I4004Board = {};

  A = 0;
  C = 0;
  /** The sixteen index registers. */
  readonly R = new Array<number>(16).fill(0);
  /** The address stack: four 12-bit registers; `sp` says which holds the program counter. */
  readonly stack = [0, 0, 0, 0];
  sp = 0;
  /** The last address sent by SRC (8 bits), and the RAM bank chosen by DCL. */
  srcAddr = 0;
  bank = 0;
  /** Output port latches: the 4001s' (for lines wired as outputs) and bank 0's 4002s'. */
  readonly romPort = new Array<number>(16).fill(0);
  readonly ramPort = new Array<number>(4).fill(0);
  halted = false;
  haltReason: string | null = null;
  /** Instructions completed and instruction cycles used. */
  instructions = 0;
  cycles = 0;
  /** Set by the runner: when the instruction being executed ends. */
  execTime: Time = 0;

  get PC(): number {
    return this.stack[this.sp];
  }

  set PC(v: number) {
    this.stack[this.sp] = v & 0xfff;
  }

  /** The return addresses, newest first. */
  get returns(): number[] {
    return [1, 2, 3].map((k) => this.stack[(this.sp - k + 4) & 3]);
  }

  pair(p: number): number {
    return (this.R[p * 2] << 4) | this.R[p * 2 + 1];
  }

  setPair(p: number, v: number): void {
    this.R[p * 2] = (v >> 4) & 15;
    this.R[p * 2 + 1] = v & 15;
  }

  reg(id: string): number {
    if (id === 'PC') return this.PC;
    if (id === 'A') return this.A;
    if (id === 'C') return this.C;
    const m = /^R(\d+)$/.exec(id);
    return m ? this.R[Number(m[1])] : 0;
  }

  /** The RAM character SRC points at (bank 0 only is fitted). */
  ramIndex(addr = this.srcAddr): number {
    return ((addr >> 6) & 3) * 64 + ((addr >> 4) & 3) * 16 + (addr & 15);
  }

  /** Reset (the RESET pin): every register and the stack cleared, bank 0. */
  reset(): void {
    this.A = 0;
    this.C = 0;
    this.R.fill(0);
    this.stack.fill(0);
    this.sp = 0;
    this.srcAddr = 0;
    this.bank = 0;
    this.halted = false;
    this.haltReason = null;
    this.changed.emit();
  }

  resume(): void {
    this.halted = false;
    this.haltReason = null;
    this.changed.emit();
  }

  /** Does this instruction write a port the board says reaches the outside? */
  touchesOutside(p: Preview): boolean {
    return this.portOutside(p.word >> 8);
  }

  private portOutside(op: number): boolean {
    if (op !== 0xe1 && op !== 0xe2) return false;
    if (!this.board.outside) return true;
    const port: I4004Port = op === 0xe1 ? { kind: 'ram', chip: (this.srcAddr >> 6) & 3, bank: this.bank } : { kind: 'rom', chip: this.srcAddr >> 4, bank: 0 };
    return this.board.outside(port);
  }

  private readonly nextInfo = { pc: 0, duration: 0, outside: false };

  /** For running ahead: the next instruction's address and real time, and whether it writes a port that reaches outside. */
  peekNext(): { pc: number; duration: Time; outside: boolean } | null {
    if (this.halted) return null;
    const pc = this.PC;
    const op = this.rom.words[pc];
    const n = this.nextInfo;
    n.pc = pc;
    n.duration = i4004Cycles(op) * I4004_CYCLE_US;
    n.outside = this.portOutside(op);
    return n;
  }

  preview(): Preview | null {
    if (this.halted) return null;
    const pc = this.PC;
    const op = this.rom.read(pc);
    const words = i4004Words(op);
    const second = words === 2 ? this.rom.read((pc + 1) & 0xfff) : 0;
    const decoded = decode4004(op, second, pc);
    const n = i4004Cycles(op);
    const T = I4004_CLOCK_US;
    const phases: Phase[] = [];
    for (let k = 0; k < n; k++) {
      const at = k * I4004_CYCLE_US;
      const fetchAddr = k === 0 ? pc : op >> 4 === 3 ? ((pc + 1) & 0xf00) | this.pair(0) : (pc + 1) & 0xfff;
      phases.push(
        { name: 'A1 A2 A3', kind: 'fetch', at, dur: 3 * T, addr: fetchAddr, label: k === 0 ? 'the address goes out on the 4-bit bus, a nibble at a time' : op >> 4 === 3 ? 'the data address (pair 0, this page) goes out' : 'the address of the second word goes out' },
        { name: 'M1 M2', kind: 'fetch', at: at + 3 * T, dur: 2 * T, addr: fetchAddr, label: k === 0 ? 'the ROM sends the instruction back: OPR, then OPA' : 'the ROM sends the byte back' },
        { name: 'X1 X2 X3', kind: k === n - 1 ? 'execute' : 'decode', at: at + 5 * T, dur: 3 * T, label: k === n - 1 ? decoded.meaning : 'held for the second cycle' },
      );
    }
    return { pc, word: (op << 8) | second, decoded, phases, duration: n * I4004_CYCLE_US };
  }

  execute(): Executed {
    const pc = this.PC;
    const op = this.rom.read(pc);
    const words = i4004Words(op);
    const second = words === 2 ? this.rom.read((pc + 1) & 0xfff) : 0;
    const decoded = decode4004(op, second, pc);
    const next = (pc + words) & 0xfff;
    const page = next & 0xf00;
    const hi = op >> 4;
    const lo = op & 15;
    const A0 = this.A;
    const C0 = this.C;
    let regs: RegChange[] = NO_REGS;
    let writes: MemWrite[] = NO_WRITES;
    let note: string | undefined;
    const setR = (r: number, v: number) => {
      const before = this.R[r];
      v &= 15;
      if (before === v) return;
      this.R[r] = v;
      if (regs === NO_REGS) regs = [];
      regs.push({ id: `R${r}`, before, after: v });
    };
    const write = (mem: WordMemory, addr: number, v: number) => {
      const before = mem.read(addr);
      mem.write(addr, v, decoded.text);
      if (before !== (v & 15)) {
        if (writes === NO_WRITES) writes = [];
        writes.push({ memory: mem.name, addr, before, after: v & 15 });
      }
    };
    this.PC = next;
    switch (hi) {
      case 0x0:
        break;
      case 0x1: {
        const t = this.board.test ? this.board.test() : false;
        let jump = ((lo & 4) !== 0 && this.A === 0) || ((lo & 2) !== 0 && this.C === 1) || ((lo & 1) !== 0 && !t);
        if (lo & 8) jump = !jump;
        if (jump) this.PC = page | second;
        else note = 'no jump';
        break;
      }
      case 0x2:
        if (lo & 1) this.srcAddr = this.pair(lo >> 1);
        else {
          setR((lo >> 1) * 2, second >> 4);
          setR((lo >> 1) * 2 + 1, second);
        }
        break;
      case 0x3:
        if (lo & 1) this.PC = page | this.pair(lo >> 1);
        else {
          const v = this.rom.read(page | this.pair(0));
          setR((lo >> 1) * 2, v >> 4);
          setR((lo >> 1) * 2 + 1, v);
        }
        break;
      case 0x4:
        this.PC = (lo << 8) | second;
        break;
      case 0x5:
        this.sp = (this.sp + 1) & 3;
        this.PC = (lo << 8) | second;
        break;
      case 0x6:
        setR(lo, this.R[lo] + 1);
        break;
      case 0x7:
        setR(lo, this.R[lo] + 1);
        if (this.R[lo] !== 0) this.PC = page | second;
        else note = 'reached 0: no jump';
        break;
      case 0x8:
        this.add(this.R[lo], this.C);
        break;
      case 0x9:
        this.add(~this.R[lo] & 15, this.C ? 0 : 1);
        break;
      case 0xa:
        this.A = this.R[lo];
        break;
      case 0xb: {
        const r = this.R[lo];
        setR(lo, this.A);
        this.A = r;
        break;
      }
      case 0xc:
        this.sp = (this.sp + 3) & 3;
        this.A = lo;
        break;
      case 0xd:
        this.A = lo;
        break;
      case 0xe: {
        const chip = (this.srcAddr >> 6) & 3;
        const reg = (this.srcAddr >> 4) & 3;
        const mi = this.ramIndex();
        const fitted = this.bank === 0;
        const M = fitted ? this.ram.read(mi) : 0;
        switch (lo) {
          case 0x0:
            if (fitted) write(this.ram, mi, this.A);
            break;
          case 0x1:
            if (fitted) {
              this.ramPort[chip] = this.A;
              this.portWritten.emit({ kind: 'ram', chip, bank: this.bank, value: this.A, t: this.execTime });
            }
            break;
          case 0x2: {
            const rc = this.srcAddr >> 4;
            this.romPort[rc] = this.A;
            this.portWritten.emit({ kind: 'rom', chip: rc, bank: 0, value: this.A, t: this.execTime });
            break;
          }
          case 0x3:
            note = 'WPM: no program RAM is fitted';
            break;
          case 0x4:
          case 0x5:
          case 0x6:
          case 0x7:
            if (fitted) write(this.status, chip * 16 + reg * 4 + (lo - 4), this.A);
            break;
          case 0x8:
            this.add(~M & 15, this.C ? 0 : 1);
            break;
          case 0x9:
            this.A = M;
            break;
          case 0xa:
            this.A = (this.board.romIn ? this.board.romIn(this.srcAddr >> 4) : 0) & 15;
            break;
          case 0xb:
            this.add(M, this.C);
            break;
          default:
            this.A = fitted ? this.status.read(chip * 16 + reg * 4 + (lo - 12)) : 0;
        }
        break;
      }
      default:
        switch (lo) {
          case 0x0:
            this.A = 0;
            this.C = 0;
            break;
          case 0x1:
            this.C = 0;
            break;
          case 0x2:
            this.add(1, 0);
            break;
          case 0x3:
            this.C ^= 1;
            break;
          case 0x4:
            this.A = ~this.A & 15;
            break;
          case 0x5: {
            const c = this.A >> 3;
            this.A = ((this.A << 1) | this.C) & 15;
            this.C = c;
            break;
          }
          case 0x6: {
            const c = this.A & 1;
            this.A = (this.A >> 1) | (this.C << 3);
            this.C = c;
            break;
          }
          case 0x7:
            this.A = this.C;
            this.C = 0;
            break;
          case 0x8:
            this.add(15, 0);
            break;
          case 0x9:
            this.A = this.C ? 10 : 9;
            this.C = 0;
            break;
          case 0xa:
            this.C = 1;
            break;
          case 0xb:
            if (this.A > 9 || this.C) {
              const s = this.A + 6;
              this.A = s & 15;
              if (s > 15) this.C = 1;
            }
            break;
          case 0xc:
            this.A = kbp(this.A);
            break;
          case 0xd:
            this.bank = this.A & 7;
            break;
          default:
            break;
        }
    }
    this.instructions++;
    this.cycles += i4004Cycles(op);
    if (this.A !== A0 || this.C !== C0) {
      if (regs === NO_REGS) regs = [];
      if (this.A !== A0) regs.push({ id: 'A', before: A0, after: this.A });
      if (this.C !== C0) regs.push({ id: 'C', before: C0, after: this.C });
    }
    return { pc, word: (op << 8) | second, decoded, regs, writes, note };
  }

  private add(v: number, carryIn: number): void {
    const s = this.A + v + carryIn;
    this.A = s & 15;
    this.C = s > 15 ? 1 : 0;
  }

  paperColumns(): PaperColumn[] {
    return [
      { key: 'at', label: 'at', hint: 'Where the instruction is (hex)' },
      { key: 'code', label: 'code', hint: 'Its one or two bytes (hex)' },
      { key: 'instr', label: 'instruction' },
      { key: 'a', label: 'A', hint: 'The accumulator afterwards' },
      { key: 'c', label: 'C', hint: 'The carry afterwards' },
      { key: 'regs', label: 'registers changed' },
      { key: 'ram', label: 'RAM changed', hint: 'chip.register.character ← value' },
      { key: 'note', label: 'notes', predict: false },
    ];
  }

  paperRow(rec: CycleRecord): Record<string, PaperValue> {
    const words = i4004Words(rec.word >> 8);
    const ram = rec.writes
      .map((w) => (w.memory === 'RAM' ? `${w.addr >> 6}.${(w.addr >> 4) & 3}.${w.addr & 15} ← ${w.after}` : `status ${w.addr >> 4}.${(w.addr >> 2) & 3}.${w.addr & 3} ← ${w.after}`))
      .join(', ');
    return {
      at: rec.pc.toString(16).toUpperCase().padStart(3, '0'),
      code: words === 2 ? `${(rec.word >> 8).toString(16).toUpperCase().padStart(2, '0')} ${(rec.word & 0xff).toString(16).toUpperCase().padStart(2, '0')}` : (rec.word >> 8).toString(16).toUpperCase().padStart(2, '0'),
      instr: rec.decoded.text,
      a: this.A,
      c: this.C,
      regs: rec.regs.filter((r) => r.id.startsWith('R')).map((r) => `${r.id}=${r.after}`).join(' '),
      ram,
      note: rec.note ?? '',
    };
  }
}
