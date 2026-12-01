/**
 * IBM System/360 (announced 7 April 1964): a subset of the architecture of the
 * Principles of Operation (A22-6821), run on two models of the family.
 *
 *  - Main storage is a row of 8-bit BYTES, each with its own 24-bit address
 *    (the carried part "the byte" is born here). A halfword is 2 bytes, a
 *    fullword (a word) 4 and a doubleword 8, each on an address that is a
 *    multiple of its length, the most significant byte at the lowest address.
 *    Characters are one byte each, in EBCDIC.
 *  - Sixteen 32-bit general registers; numbers in two's complement.
 *  - The program status word (PSW): system mask, protection key, the AMWP
 *    bits (wait, problem state …), the interruption code, the instruction
 *    length code, the condition code, the program mask, and the 24-bit
 *    instruction address.
 *  - Instructions of 2, 4 or 6 bytes in five formats: RR (op R1 R2), RX (op R1
 *    X2 B2 D2), RS (op R1 R3 B2 D2), SI (op I2 B1 D1) and SS (op L B1 D1 B2
 *    D2). An address is a 12-bit displacement plus a base register (plus an
 *    index register in RX), so programs can be loaded anywhere.
 *  - Input and output go through channels: SIO starts a device on the channel
 *    program (CCWs) the channel address word (CAW, at location 72) points to;
 *    when the device ends, the channel stores the channel status word (CSW, at
 *    64) and, if the PSW's system mask allows, the CPU takes an I/O
 *    interruption: the old PSW is stored at 56 and the new PSW loaded from
 *    120. A program waits for its card or line in the wait state (LPSW of a
 *    PSW with the W bit on).
 *
 * THE INSTRUCTIONS here (with their real operation codes): RR BALR 05,
 * BCTR 06, BCR 07, LTR 12, NR 14, CLR 15, OR 16, XR 17, LR 18, CR 19, AR 1A,
 * SR 1B; RX STH 40, LA 41, STC 42, IC 43, BAL 45, BCT 46, BC 47, LH 48, CH 49,
 * AH 4A, SH 4B, ST 50, N 54, CL 55, O 56, X 57, L 58, C 59, A 5A, S 5B; RS SRL
 * 88, SLL 89, SRA 8A, SLA 8B, STM 90, LM 98; SI LPSW 82, TM 91, MVI 92, NI 94,
 * CLI 95, OI 96, XI 97, SIO 9C, TIO 9D; SS MVC D2, CLC D5, XC D7, TR DC.
 * Others are an operation exception.
 *
 * THE MODELS do the same instructions with the same results; they differ in
 * how long each takes and how many steps it is done in. Their times are
 * IBM's published averages: the Model 30 (GA24-3231-7, 1.5 µs storage, a byte
 * wide) runs each instruction as a sequence of 0.75 µs read-only-storage
 * microinstructions, so its STEPS are ROS cycles; the Model 75 (A22-6889-0,
 * the H75 with two-way interleaved storage, 8 bytes wide) is wired, not
 * microprogrammed, and its STEPS are its 195 ns machine cycles.
 */
import { Emitter } from '../../../core/emitter';
import type { PaperColumn, PaperValue } from '../../../core/paper';
import type { Time } from '../../../core/time';
import { WordMemory } from '../memory';
import type { CycleRecord, Decoded, Executed, Machine, MemWrite, Phase, Preview, RegChange, RegisterSpec } from '../types';

// --- the formats and operations ------------------------------------------------------------------------

export type Format = 'RR' | 'RX' | 'RS' | 'SI' | 'SS';

export interface Op360 {
  name: string;
  code: number;
  format: Format;
  /** Plain words. */
  what: string;
  /** Average time on each model, µs (n: bytes for SS; branch: taken or not). */
  t30: (x: TimeArgs) => number;
  t75: (x: TimeArgs) => number;
}

export interface TimeArgs {
  /** Bytes in an SS operand (L + 1). */
  n: number;
  /** A branch taken. */
  branch: boolean;
  /** Registers loaded or stored (LM, STM). */
  regs: number;
  /** A shift's count. */
  shift: number;
  /** RX with an index register (the Model 30 adds 4.5 µs for the second indexing). */
  indexed: boolean;
}

const K = (v: number) => () => v;
const op = (name: string, code: number, format: Format, what: string, t30: Op360['t30'], t75: Op360['t75']): Op360 => ({ name, code, format, what, t30, t75 });

/** The Model 30's times (GA24-3231-7, Figure 17, for the 1.5 µs storage) and the Model 75H's (A22-6889-0, Group 1). */
export const OPS_360: readonly Op360[] = [
  op('BALR', 0x05, 'RR', 'R1 ← the link (ILC, CC, program mask, next address); branch to R2 (not if R2 is 0)', (x) => (x.branch ? 18 : 15), K(1.02)),
  op('BCTR', 0x06, 'RR', 'R1 ← R1 − 1; branch to R2 if R1 is not 0 (not if R2 is 0)', (x) => (x.branch ? 14 : 19), K(1.02)),
  op('BCR', 0x07, 'RR', 'branch to R2 if the condition code is in the mask M1', (x) => (x.branch ? 9 : 7), K(1.13)),
  op('LTR', 0x12, 'RR', 'R1 ← R2, and the condition code from its sign', K(21), K(0.4)),
  op('NR', 0x14, 'RR', 'R1 ← R1 AND R2', K(23), K(0.6)),
  op('CLR', 0x15, 'RR', 'compare R1 with R2 as unsigned numbers', K(20), K(0.6)),
  op('OR', 0x16, 'RR', 'R1 ← R1 OR R2', K(23), K(0.6)),
  op('XR', 0x17, 'RR', 'R1 ← R1 EXCLUSIVE OR R2', K(23), K(0.6)),
  op('LR', 0x18, 'RR', 'R1 ← R2', K(17), K(0.4)),
  op('CR', 0x19, 'RR', 'compare R1 with R2', K(20), K(0.4)),
  op('AR', 0x1a, 'RR', 'R1 ← R1 + R2', K(22), K(0.4)),
  op('SR', 0x1b, 'RR', 'R1 ← R1 − R2', K(22), K(0.4)),
  op('STH', 0x40, 'RX', 'the halfword at the address ← the low half of R1', (x) => 19 + ix(x), K(1.14)),
  op('LA', 0x41, 'RX', 'R1 ← the address itself', (x) => 17 + ix(x), K(0.6)),
  op('STC', 0x42, 'RX', 'the byte at the address ← the low byte of R1', (x) => 16 + ix(x), K(1.14)),
  op('IC', 0x43, 'RX', 'the low byte of R1 ← the byte at the address', (x) => 16 + ix(x), K(0.9)),
  op('BAL', 0x45, 'RX', 'R1 ← the link; branch to the address', (x) => 23 + ix(x), K(1.02)),
  op('BCT', 0x46, 'RX', 'R1 ← R1 − 1; branch if it is not 0', (x) => (x.branch ? 18 : 23) + ix(x), K(1.02)),
  op('BC', 0x47, 'RX', 'branch to the address if the condition code is in the mask M1', (x) => (x.branch ? 17 : 16) + ix(x), K(1.13)),
  op('LH', 0x48, 'RX', 'R1 ← the halfword at the address, sign extended', (x) => 22 + ix(x), K(0.9)),
  op('CH', 0x49, 'RX', 'compare R1 with the halfword at the address', (x) => 26 + ix(x), K(0.9)),
  op('AH', 0x4a, 'RX', 'R1 ← R1 + the halfword at the address', (x) => 27 + ix(x), K(0.9)),
  op('SH', 0x4b, 'RX', 'R1 ← R1 − the halfword at the address', (x) => 27 + ix(x), K(0.9)),
  op('ST', 0x50, 'RX', 'the word at the address ← R1', (x) => 25 + ix(x), K(0.94)),
  op('N', 0x54, 'RX', 'R1 ← R1 AND the word at the address', (x) => 30 + ix(x), K(0.85)),
  op('CL', 0x55, 'RX', 'compare R1 with the word, unsigned', (x) => 29 + ix(x), K(0.8)),
  op('O', 0x56, 'RX', 'R1 ← R1 OR the word at the address', (x) => 30 + ix(x), K(0.85)),
  op('X', 0x57, 'RX', 'R1 ← R1 EXCLUSIVE OR the word at the address', (x) => 30 + ix(x), K(0.85)),
  op('L', 0x58, 'RX', 'R1 ← the word at the address', (x) => 24 + ix(x), K(0.8)),
  op('C', 0x59, 'RX', 'compare R1 with the word at the address', (x) => 27 + ix(x), K(0.8)),
  op('A', 0x5a, 'RX', 'R1 ← R1 + the word at the address', (x) => 29 + ix(x), K(0.8)),
  op('S', 0x5b, 'RX', 'R1 ← R1 − the word at the address', (x) => 29 + ix(x), K(0.8)),
  op('LPSW', 0x82, 'SI', 'load the PSW from the doubleword at the address', K(28), K(2.38)),
  op('SRL', 0x88, 'RS', 'shift R1 right, zeros in', K(49), (x) => 0.4 + 0.2 * Math.floor(x.shift / 8)),
  op('SLL', 0x89, 'RS', 'shift R1 left, zeros in', K(54), (x) => 0.4 + 0.2 * Math.floor(x.shift / 8)),
  op('SRA', 0x8a, 'RS', 'shift R1 right, the sign in', K(51), (x) => 0.4 + 0.2 * Math.floor(x.shift / 8)),
  op('SLA', 0x8b, 'RS', 'shift R1 left, keeping the sign', K(56), (x) => 0.4 + 0.2 * Math.floor(x.shift / 8)),
  op('STM', 0x90, 'RS', 'store registers R1 to R3 from the address', (x) => 13 + 12 * x.regs, (x) => 1.05 + 0.2 * x.regs),
  op('TM', 0x91, 'SI', 'test the bits of the byte at the address under the mask I2', K(15), K(0.85)),
  op('MVI', 0x92, 'SI', 'the byte at the address ← I2', K(13), K(1.14)),
  op('NI', 0x94, 'SI', 'the byte at the address ← it AND I2', K(15), K(1.75)),
  op('CLI', 0x95, 'SI', 'compare the byte at the address with I2', K(16), K(0.85)),
  op('OI', 0x96, 'SI', 'the byte at the address ← it OR I2', K(16), K(1.75)),
  op('XI', 0x97, 'SI', 'the byte at the address ← it EXCLUSIVE OR I2', K(16), K(1.75)),
  op('LM', 0x98, 'RS', 'load registers R1 to R3 from the address', (x) => 12 + 12 * x.regs, (x) => 1.4 + 0.2 * x.regs),
  op('SIO', 0x9c, 'SI', 'start the device at the address on the channel program the CAW points to', K(90), K(1.17)),
  op('TIO', 0x9d, 'SI', 'test the device at the address', K(83), K(1.17)),
  op('MVC', 0xd2, 'SS', 'move L bytes, left to right, a byte at a time', (x) => 31 + 3 * x.n, (x) => 2.82 + 0.18 * x.n),
  op('CLC', 0xd5, 'SS', 'compare L bytes, unsigned', (x) => 33 + 4 * x.n, (x) => 3.49 + 0.39 * x.n),
  op('XC', 0xd7, 'SS', 'exclusive OR of L bytes', (x) => 33 + 4 * x.n, (x) => 3.09 + 0.39 * x.n),
  op('TR', 0xdc, 'SS', 'translate L bytes through a table', (x) => 31 + 6 * x.n, (x) => 3.38 + 1.2 * x.n),
];

function ix(x: TimeArgs): number {
  return x.indexed ? 4.5 : 0;
}

const BY_CODE = new Map(OPS_360.map((o) => [o.code, o]));
const BY_NAME = new Map(OPS_360.map((o) => [o.name, o]));

export function op360(name: string): Op360 | undefined {
  return BY_NAME.get(name);
}

export function op360Code(code: number): Op360 | undefined {
  return BY_CODE.get(code);
}

/** Instruction length from the first two bits of the operation code: 00 → 2 bytes, 01 and 10 → 4, 11 → 6. */
export function instLength(opcode: number): 2 | 4 | 6 {
  const top = opcode >> 6;
  return top === 0 ? 2 : top === 3 ? 6 : 4;
}

// --- the models ------------------------------------------------------------------------------------------

export interface ModelSpec {
  id: '30' | '75';
  name: string;
  /** Microprogrammed (the Model 30) or wired (the Model 75). */
  microcoded: boolean;
  /** One step, µs: a ROS cycle (0.75 on the Model 30) or a machine cycle (0.195 on the 75). */
  stepUs: number;
  stepName: string;
  /** Storage: cycle, µs, and bytes fetched at a time. */
  storageUs: number;
  storageWidth: number;
  /** Bytes of main storage on the bench. */
  storage: number;
  /** An I/O interruption: old PSW stored, new PSW loaded, CSW formed (µs). */
  interruptUs: number;
  /** The machine's speed as IBM sold it (instructions a second, a typical mix). */
  speedNote: string;
}

export const MODEL_30: ModelSpec = {
  id: '30',
  name: 'System/360 Model 30',
  microcoded: true,
  stepUs: 0.75,
  stepName: 'ROS cycles (microinstructions)',
  storageUs: 1.5,
  storageWidth: 1,
  storage: 8192,
  interruptUs: 78,
  speedNote: 'about 34,000 instructions a second',
};

export const MODEL_75: ModelSpec = {
  id: '75',
  name: 'System/360 Model 75',
  microcoded: false,
  stepUs: 0.195,
  stepName: 'machine cycles',
  storageUs: 0.75,
  storageWidth: 8,
  storage: 262144,
  interruptUs: 5.3,
  speedNote: 'about 1,000,000 instructions a second',
};

// --- the PSW -----------------------------------------------------------------------------------------------

export interface Psw {
  sysMask: number;
  key: number;
  /** The A, M, W, P bits (bits 12–15). */
  amwp: number;
  intCode: number;
  ilc: number;
  cc: number;
  progMask: number;
  ia: number;
}

export const W_BIT = 0b0010;

export function pswBytes(p: Psw): number[] {
  return [p.sysMask & 0xff, ((p.key & 15) << 4) | (p.amwp & 15), (p.intCode >> 8) & 0xff, p.intCode & 0xff, ((p.ilc & 3) << 6) | ((p.cc & 3) << 4) | (p.progMask & 15), (p.ia >> 16) & 0xff, (p.ia >> 8) & 0xff, p.ia & 0xff];
}

export function pswFrom(b: readonly number[]): Psw {
  return { sysMask: b[0], key: b[1] >> 4, amwp: b[1] & 15, intCode: (b[2] << 8) | b[3], ilc: b[4] >> 6, cc: (b[4] >> 4) & 3, progMask: b[4] & 15, ia: (b[5] << 16) | (b[6] << 8) | b[7] };
}

export function pswHex(p: Psw): string {
  return pswBytes(p)
    .map((x) => x.toString(16).toUpperCase().padStart(2, '0'))
    .join('')
    .replace(/(.{8})/, '$1 ');
}

// --- channels and devices ----------------------------------------------------------------------------------

/** Unit status bits in the CSW. */
export const STATUS = { attention: 0x80, modifier: 0x40, cue: 0x20, busy: 0x10, channelEnd: 0x08, deviceEnd: 0x04, unitCheck: 0x02, unitException: 0x01 } as const;

export interface Ccw {
  cmd: number;
  addr: number;
  flags: number;
  count: number;
}

/** CCW flags (bits 32–36). */
export const CCW_FLAGS = { CD: 0x80, CC: 0x40, SLI: 0x20, SKIP: 0x10, PCI: 0x08 } as const;

/** A device on a channel. The channel calls `exec` for each CCW and waits for `done`. */
export interface Device360 {
  /** Channel and unit: X'00C'. */
  readonly address: number;
  readonly name: string;
  readonly busy: boolean;
  /**
   * Do one command. For a read, `put` stores up to `count` bytes; for a write,
   * `bytes` are the data. `done` gets the unit status and the bytes moved.
   */
  exec(cmd: number, io: { count: number; bytes: number[]; put(i: number, b: number): void }, done: (r: { status: number; moved: number }) => void): void;
}

// --- the machine ---------------------------------------------------------------------------------------------

export interface Decoded360 extends Decoded {
  o: Op360 | null;
  len: 2 | 4 | 6;
  bytes: number[];
  r1: number;
  r2: number;
  x2: number;
  b1: number;
  d1: number;
  b2: number;
  d2: number;
  i2: number;
  l: number;
}

/** Decode the instruction in these bytes (2, 4 or 6 of them). Operands are shown as the assembler writes them. */
export function decode360(bytes: readonly number[]): Decoded360 {
  const opc = bytes[0] ?? 0;
  const len = instLength(opc);
  const o = op360Code(opc) ?? null;
  const b = [...bytes.slice(0, len)];
  while (b.length < len) b.push(0);
  const r1 = b[1] >> 4;
  const r2 = b[1] & 15;
  const d = (hi: number, lo: number) => ((hi & 15) << 8) | lo;
  const base = { o, len, bytes: b, r1, r2, x2: 0, b1: 0, d1: 0, b2: 0, d2: 0, i2: 0, l: 0 };
  const hex = b.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join('');
  if (!o) return { ...base, op: '???', text: `DC X'${hex}'`, original: hex, meaning: 'not an instruction this model knows: an operation exception' };
  let text = o.name;
  let x2 = 0;
  let b1 = 0;
  let d1 = 0;
  let b2 = 0;
  let d2 = 0;
  let i2 = 0;
  let l = 0;
  switch (o.format) {
    case 'RR':
      text = `${o.name} ${r1},${r2}`;
      break;
    case 'RX':
      x2 = r2;
      b2 = b[2] >> 4;
      d2 = d(b[2], b[3]);
      text = `${o.name} ${r1},${d2}(${x2},${b2})`;
      break;
    case 'RS':
      b2 = b[2] >> 4;
      d2 = d(b[2], b[3]);
      text = o.name.startsWith('S') && o.name.length === 3 ? `${o.name} ${r1},${d2}(${b2})` : `${o.name} ${r1},${r2},${d2}(${b2})`;
      break;
    case 'SI':
      i2 = b[1];
      b1 = b[2] >> 4;
      d1 = d(b[2], b[3]);
      text = o.name === 'LPSW' || o.name === 'SIO' || o.name === 'TIO' ? `${o.name} ${d1}(${b1})` : `${o.name} ${d1}(${b1}),X'${i2.toString(16).toUpperCase().padStart(2, '0')}'`;
      break;
    case 'SS':
      l = b[1];
      b1 = b[2] >> 4;
      d1 = d(b[2], b[3]);
      b2 = b[4] >> 4;
      d2 = d(b[4], b[5]);
      text = `${o.name} ${d1}(${l + 1},${b1}),${d2}(${b2})`;
      break;
  }
  return { ...base, op: o.name, text, original: hex, meaning: o.what, x2, b1, d1, b2, d2, i2, l };
}

export interface System360Options {
  /** Bytes of storage (default: the model's). */
  storage?: number;
}

export class System360 implements Machine {
  readonly name: string;
  readonly paperTitle: string;
  /** Main storage: one entry per byte. */
  readonly storage: WordMemory;
  readonly memories: WordMemory[];
  readonly registers: RegisterSpec[];
  readonly changed = new Emitter<void>();
  /** Sixteen general registers, as unsigned 32-bit numbers. */
  readonly gr = new Array<number>(16).fill(0);
  psw: Psw = { sysMask: 0, key: 0, amwp: 0, intCode: 0, ilc: 0, cc: 0, progMask: 0, ia: 0 };
  /** Instructions done, and steps (ROS cycles or machine cycles) they took. */
  instructions = 0;
  steps = 0;
  /** Time the CPU spent on instructions (not waiting), µs. */
  busyUs = 0;
  /** Devices by address. */
  readonly devices = new Map<number, Device360>();
  /** Fires when an I/O interruption becomes pending (it ends a wait). */
  readonly ioWake = new Emitter<void>();
  private pendingIo: { device: number; csw: number[] }[] = [];
  private stopped = true;
  private reason: string | null = 'not started';

  constructor(
    readonly model: ModelSpec,
    opts: System360Options = {},
  ) {
    this.name = `IBM ${model.name}`;
    this.paperTitle = `${model.name}: one row per instruction (addresses in hex)`;
    this.storage = new WordMemory('main storage', opts.storage ?? model.storage, 8);
    this.memories = [this.storage];
    this.registers = [...Array.from({ length: 16 }, (_, i) => ({ id: `R${i}`, label: `General register ${i}`, bits: 32 })), { id: 'PSW', label: 'Program status word (instruction address)', bits: 24 }];
  }

  get halted(): boolean {
    return this.stopped;
  }

  get haltReason(): string | null {
    return this.stopped ? this.reason : null;
  }

  get waiting(): boolean {
    return !this.stopped && (this.psw.amwp & W_BIT) !== 0;
  }

  reg(id: string): number {
    if (id === 'PSW') return this.psw.ia;
    return this.gr[Number(id.slice(1))] ?? 0;
  }

  attach(d: Device360): void {
    this.devices.set(d.address, d);
  }

  // --- storage --------------------------------------------------------------------------------------------------
  byte(a: number): number {
    return this.storage.read(a & 0xffffff);
  }

  half(a: number): number {
    return (this.byte(a) << 8) | this.byte(a + 1);
  }

  word(a: number): number {
    return ((this.byte(a) << 24) | (this.byte(a + 1) << 16) | (this.byte(a + 2) << 8) | this.byte(a + 3)) >>> 0;
  }

  /** Bytes from `a`. */
  bytes(a: number, n: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(this.byte(a + i));
    return out;
  }

  putByte(a: number, v: number, by: string, writes?: MemWrite[]): void {
    const addr = a & 0xffffff;
    const before = this.storage.read(addr);
    const after = this.storage.write(addr, v & 0xff, by);
    if (writes && before !== after) writes.push({ memory: 'main storage', addr, before, after });
  }

  putWord(a: number, v: number, by: string, writes?: MemWrite[]): void {
    for (let i = 0; i < 4; i++) this.putByte(a + i, (v >>> (24 - 8 * i)) & 0xff, by, writes);
  }

  /** Put bytes in storage (a loader, the IPL). */
  load(bytes: readonly number[], at: number, by = 'load'): void {
    bytes.forEach((b, i) => this.storage.write(at + i, b, by));
    this.changed.emit();
  }

  // --- control ----------------------------------------------------------------------------------------------------
  /** Load a PSW and run (as the operator's PSW RESTART, or after an IPL). */
  start(psw: Psw): void {
    this.psw = { ...psw };
    this.stopped = false;
    this.reason = null;
    this.changed.emit();
  }

  resume(): void {
    if (!this.stopped || this.reason === 'not started') return;
    this.stopped = false;
    this.reason = null;
    this.changed.emit();
  }

  halt(reason: string): void {
    this.stopped = true;
    this.reason = reason;
    this.changed.emit();
  }

  private timeArgs(d: Decoded360, branch: boolean): TimeArgs {
    const regs = d.o?.name === 'LM' || d.o?.name === 'STM' ? ((d.r2 - d.r1 + 16) % 16) + 1 : 0;
    const shift = d.o?.format === 'RS' && d.o.name.length === 3 ? this.addrRS(d) & 63 : 0;
    return { n: d.l + 1, branch, regs, shift, indexed: d.o?.format === 'RX' && d.x2 !== 0 };
  }

  /** The instruction's time on this model, µs, and its steps. */
  timeOf(d: Decoded360, branch: boolean): { us: number; steps: number } {
    if (!d.o) return { us: this.model.stepUs * 4, steps: 4 };
    const us = this.model.id === '30' ? d.o.t30(this.timeArgs(d, branch)) : d.o.t75(this.timeArgs(d, branch));
    const steps = Math.max(1, Math.round(us / this.model.stepUs));
    return { us: steps * this.model.stepUs, steps };
  }

  /** Would this instruction branch (read only, for the time)? */
  private branches(d: Decoded360): boolean {
    switch (d.o?.name) {
      case 'BC':
        return ((d.r1 >> (3 - this.psw.cc)) & 1) === 1;
      case 'BCR':
        return d.r2 !== 0 && ((d.r1 >> (3 - this.psw.cc)) & 1) === 1;
      case 'BALR':
        return d.r2 !== 0;
      case 'BCTR':
        return d.r2 !== 0 && ((this.gr[d.r1] - 1) >>> 0) !== 0;
      case 'BCT':
        return ((this.gr[d.r1] - 1) >>> 0) !== 0;
      default:
        return true;
    }
  }

  private addrRX(d: Decoded360): number {
    return ((d.x2 ? this.gr[d.x2] : 0) + (d.b2 ? this.gr[d.b2] : 0) + d.d2) & 0xffffff;
  }

  private addrRS(d: Decoded360): number {
    return ((d.b2 ? this.gr[d.b2] : 0) + d.d2) & 0xffffff;
  }

  private addr1(d: Decoded360): number {
    return ((d.b1 ? this.gr[d.b1] : 0) + d.d1) & 0xffffff;
  }

  private addr2(d: Decoded360): number {
    return ((d.b2 ? this.gr[d.b2] : 0) + d.d2) & 0xffffff;
  }

  /** The phases of one instruction: the Model 30's byte-at-a-time steps, or the Model 75's units. */
  phasesOf(d: Decoded360, steps: number): Phase[] {
    const s = this.model.stepUs;
    const ia = this.psw.ia;
    if (!this.model.microcoded) {
      const iu = Math.max(1, Math.min(steps - 1, 2));
      return [
        { name: 'I unit', kind: 'fetch', at: 0, dur: iu * s, addr: ia, label: `${d.len} bytes from the instruction buffer (fetched 8 at a time, ahead); decode; base + index + displacement in one add` },
        { name: 'E unit', kind: 'execute', at: iu * s, dur: (steps - iu) * s, label: `${d.meaning ?? ''}: 32 or 64 bits at once` },
      ];
    }
    // the Model 30: an 8-bit data flow; storage gives one byte per 1.5 µs read-write cycle (two ROS cycles)
    const fetch = Math.min(steps, d.len * 2);
    let operand = 0;
    let exec = 0;
    const o = d.o;
    if (o) {
      if (o.format === 'RR') operand = 8;
      else if (o.format === 'RX') operand = 6 + (o.name === 'LA' || o.name.startsWith('B') ? 0 : o.name === 'IC' || o.name === 'STC' ? 2 : o.name.endsWith('H') ? 4 : 8);
      else if (o.format === 'RS') operand = 6;
      else if (o.format === 'SI') operand = 6;
      else operand = 12 + 2 * (d.l + 1);
      operand = Math.min(operand, steps - fetch);
      exec = Math.max(0, steps - fetch - operand);
    }
    const ph: Phase[] = [{ name: 'I-fetch', kind: 'fetch', at: 0, dur: fetch * s, addr: ia, label: `${d.len} instruction bytes, one a storage cycle (${fetch} ROS cycles)` }];
    if (operand) ph.push({ name: 'operands', kind: 'decode', at: fetch * s, dur: operand * s, label: `registers from local storage and the address, a byte at a time (${operand} ROS cycles)` });
    if (exec) ph.push({ name: 'execute', kind: 'execute', at: (fetch + operand) * s, dur: exec * s, label: `${o?.what ?? ''}: through the 8-bit adder, a byte at a time (${exec} ROS cycles)` });
    return ph;
  }

  preview(): Preview | null {
    if (this.stopped) return null;
    const ia = this.psw.ia;
    const enabledIo = this.pendingIo.length > 0 && this.enabledFor(this.pendingIo[0].device);
    if (enabledIo) {
      const steps = Math.max(1, Math.round(this.model.interruptUs / this.model.stepUs));
      const dur = steps * this.model.stepUs;
      const p = this.pendingIo[0];
      return {
        pc: ia,
        word: 0,
        decoded: { op: 'I/O interruption', text: `I/O interruption (${hex3(p.device)})`, meaning: 'the CSW is stored at 64; the old PSW at 56; the new PSW is loaded from 120' },
        duration: dur,
        phases: [{ name: 'interruption', kind: 'other', at: 0, dur, addr: 56, label: 'old PSW to 56, new PSW from 120, CSW to 64' }],
      };
    }
    if (this.waiting) {
      return {
        pc: ia,
        word: 0,
        decoded: { op: 'WAIT', text: 'wait state', meaning: 'the CPU waits for an I/O interruption' },
        duration: 0,
        phases: [],
        blocked: { reason: 'the wait state: waiting for the device to end', wake: this.ioWake },
      };
    }
    const d = decode360(this.bytes(ia, 6));
    const { us, steps } = this.timeOf(d, this.branches(d));
    const word = this.word(ia & ~3);
    return { pc: ia, word, decoded: d, duration: us, phases: this.phasesOf(d, steps) };
  }

  execute(): Executed {
    const regs: RegChange[] = [];
    const writes: MemWrite[] = [];
    const before = [...this.gr];
    const ia = this.psw.ia;
    // an I/O interruption between instructions
    if (this.pendingIo.length && this.enabledFor(this.pendingIo[0].device)) {
      const p = this.pendingIo.shift()!;
      p.csw.forEach((b, i) => this.putByte(64 + i, b, 'the channel stores the CSW', writes));
      const old = { ...this.psw, intCode: p.device, amwp: this.psw.amwp & ~W_BIT };
      pswBytes(old).forEach((b, i) => this.putByte(56 + i, b, 'I/O old PSW', writes));
      this.psw = pswFrom(this.bytes(120, 8));
      const steps = Math.max(1, Math.round(this.model.interruptUs / this.model.stepUs));
      this.steps += steps;
      this.busyUs += steps * this.model.stepUs;
      this.checkWaitStop();
      return { pc: ia, word: 0, decoded: { op: 'I/O interruption', text: `I/O interruption (${hex3(p.device)})`, meaning: 'old PSW to 56, new PSW from 120' }, regs, writes, note: `device ${hex3(p.device)} ended: status ${hex2(p.csw[4])}`, halt: this.stopped ? (this.reason ?? 'stop') : undefined, steps };
    }
    const d = decode360(this.bytes(ia, 6));
    const branch = this.branches(d);
    const { steps } = this.timeOf(d, branch);
    this.steps += steps;
    this.busyUs += steps * this.model.stepUs;
    this.instructions++;
    let next = (ia + d.len) & 0xffffff;
    let note: string | undefined;
    const ccBefore = this.psw.cc;
    const sgn = (v: number) => v | 0;
    const setArith = (r: number, sum: number) => {
      const res = sum | 0;
      const ovf = sum !== res;
      this.gr[r] = res >>> 0;
      this.psw.cc = ovf ? 3 : res === 0 ? 0 : res < 0 ? 1 : 2;
      if (ovf && this.psw.progMask & 8) return this.programCheck(8, d, 'fixed-point overflow', steps);
      return null;
    };
    const cmp = (a: number, b: number) => (this.psw.cc = a === b ? 0 : a < b ? 1 : 2);
    const align = (a: number, n: number) => (a % n !== 0 ? this.programCheck(6, d, `the operand at ${hex6(a)} is not on a ${n}-byte boundary`, steps) : null);
    const link = () => (((d.len / 2) << 30) | (this.psw.cc << 28) | (this.psw.progMask << 24) | next) >>> 0;
    const o = d.o;
    if (!o) return this.programCheck(1, d, `operation code ${hex2(this.byte(ia))} is not one this model has`, steps)!;
    if (ia % 2) return this.programCheck(6, d, 'an instruction on an odd address', steps)!;
    let ex: Executed | null = null;
    switch (o.name) {
      // --- RR ---
      case 'BALR':
        this.gr[d.r1] = link();
        if (d.r2) next = before[d.r2] & 0xffffff;
        break;
      case 'BCTR':
        this.gr[d.r1] = (this.gr[d.r1] - 1) >>> 0;
        if (d.r2 && this.gr[d.r1] !== 0) next = before[d.r2] & 0xffffff;
        break;
      case 'BCR':
        if (d.r2 && branch) next = this.gr[d.r2] & 0xffffff;
        break;
      case 'LTR': {
        const v = sgn(this.gr[d.r2]);
        this.gr[d.r1] = v >>> 0;
        this.psw.cc = v === 0 ? 0 : v < 0 ? 1 : 2;
        break;
      }
      case 'NR':
      case 'OR':
      case 'XR': {
        const a = this.gr[d.r1];
        const b = this.gr[d.r2];
        const v = (o.name === 'NR' ? a & b : o.name === 'OR' ? a | b : a ^ b) >>> 0;
        this.gr[d.r1] = v;
        this.psw.cc = v === 0 ? 0 : 1;
        break;
      }
      case 'CLR':
        cmp(this.gr[d.r1], this.gr[d.r2]);
        break;
      case 'LR':
        this.gr[d.r1] = this.gr[d.r2];
        break;
      case 'CR':
        cmp(sgn(this.gr[d.r1]), sgn(this.gr[d.r2]));
        break;
      case 'AR':
        ex = setArith(d.r1, sgn(this.gr[d.r1]) + sgn(this.gr[d.r2]));
        break;
      case 'SR':
        ex = setArith(d.r1, sgn(this.gr[d.r1]) - sgn(this.gr[d.r2]));
        break;
      // --- RX ---
      case 'LA':
        this.gr[d.r1] = this.addrRX(d);
        break;
      case 'STC':
        this.putByte(this.addrRX(d), this.gr[d.r1] & 0xff, d.text, writes);
        break;
      case 'IC':
        this.gr[d.r1] = ((this.gr[d.r1] & 0xffffff00) | this.byte(this.addrRX(d))) >>> 0;
        break;
      case 'BAL':
        this.gr[d.r1] = link();
        // the address is formed from the registers as they were before the link went in
        next = ((d.x2 ? before[d.x2] : 0) + (d.b2 ? before[d.b2] : 0) + d.d2) & 0xffffff;
        break;
      case 'BCT': {
        const target = ((d.x2 ? before[d.x2] : 0) + (d.b2 ? before[d.b2] : 0) + d.d2) & 0xffffff;
        this.gr[d.r1] = (this.gr[d.r1] - 1) >>> 0;
        if (this.gr[d.r1] !== 0) next = target;
        break;
      }
      case 'BC':
        if (branch) next = this.addrRX(d);
        break;
      case 'STH':
      case 'LH':
      case 'CH':
      case 'AH':
      case 'SH': {
        const a = this.addrRX(d);
        ex = align(a, 2);
        if (ex) break;
        if (o.name === 'STH') {
          this.putByte(a, (this.gr[d.r1] >> 8) & 0xff, d.text, writes);
          this.putByte(a + 1, this.gr[d.r1] & 0xff, d.text, writes);
          break;
        }
        const h = (this.half(a) << 16) >> 16;
        if (o.name === 'LH') this.gr[d.r1] = h >>> 0;
        else if (o.name === 'CH') cmp(sgn(this.gr[d.r1]), h);
        else ex = setArith(d.r1, sgn(this.gr[d.r1]) + (o.name === 'AH' ? h : -h));
        break;
      }
      case 'ST':
      case 'N':
      case 'CL':
      case 'O':
      case 'X':
      case 'L':
      case 'C':
      case 'A':
      case 'S': {
        const a = this.addrRX(d);
        ex = align(a, 4);
        if (ex) break;
        if (o.name === 'ST') {
          this.putWord(a, this.gr[d.r1], d.text, writes);
          break;
        }
        const w = this.word(a);
        switch (o.name) {
          case 'L':
            this.gr[d.r1] = w;
            break;
          case 'C':
            cmp(sgn(this.gr[d.r1]), sgn(w));
            break;
          case 'CL':
            cmp(this.gr[d.r1], w);
            break;
          case 'A':
            ex = setArith(d.r1, sgn(this.gr[d.r1]) + sgn(w));
            break;
          case 'S':
            ex = setArith(d.r1, sgn(this.gr[d.r1]) - sgn(w));
            break;
          default: {
            const v = (o.name === 'N' ? this.gr[d.r1] & w : o.name === 'O' ? this.gr[d.r1] | w : this.gr[d.r1] ^ w) >>> 0;
            this.gr[d.r1] = v;
            this.psw.cc = v === 0 ? 0 : 1;
          }
        }
        break;
      }
      // --- RS ---
      case 'SRL':
      case 'SLL':
      case 'SRA':
      case 'SLA': {
        const n = this.addrRS(d) & 63;
        const v = this.gr[d.r1];
        if (o.name === 'SRL') this.gr[d.r1] = n >= 32 ? 0 : v >>> n;
        else if (o.name === 'SLL') this.gr[d.r1] = n >= 32 ? 0 : (v << n) >>> 0;
        else if (o.name === 'SRA') {
          const r = n >= 32 ? (sgn(v) < 0 ? -1 : 0) : sgn(v) >> n;
          this.gr[d.r1] = r >>> 0;
          this.psw.cc = r === 0 ? 0 : r < 0 ? 1 : 2;
        } else {
          const s = sgn(v);
          let r = s;
          let ovf = false;
          for (let k = 0; k < n; k++) {
            const nr = (r << 1) | 0;
            if ((nr < 0) !== (s < 0)) ovf = true;
            r = nr;
          }
          r = (r & 0x7fffffff) | (s < 0 ? 0x80000000 : 0);
          this.gr[d.r1] = r >>> 0;
          this.psw.cc = ovf ? 3 : (r | 0) === 0 ? 0 : (r | 0) < 0 ? 1 : 2;
        }
        break;
      }
      case 'STM':
      case 'LM': {
        const a = this.addrRS(d);
        ex = align(a, 4);
        if (ex) break;
        for (let k = 0, r = d.r1; ; k++, r = (r + 1) % 16) {
          if (o.name === 'STM') this.putWord(a + 4 * k, this.gr[r], d.text, writes);
          else this.gr[r] = this.word(a + 4 * k);
          if (r === d.r2) break;
        }
        break;
      }
      // --- SI ---
      case 'LPSW': {
        const a = this.addr1(d);
        ex = align(a, 8);
        if (ex) break;
        this.psw = pswFrom(this.bytes(a, 8));
        next = this.psw.ia;
        note = this.waiting ? ((this.psw.sysMask & 0xff) !== 0 ? 'the wait state, enabled for I/O interruptions' : 'a disabled wait: the machine stops') : 'new PSW';
        this.checkWaitStop();
        break;
      }
      case 'TM': {
        const v = this.byte(this.addr1(d)) & d.i2;
        this.psw.cc = d.i2 === 0 || v === 0 ? 0 : v === d.i2 ? 3 : 1;
        break;
      }
      case 'MVI':
        this.putByte(this.addr1(d), d.i2, d.text, writes);
        break;
      case 'NI':
      case 'OI':
      case 'XI': {
        const a = this.addr1(d);
        const b = this.byte(a);
        const v = o.name === 'NI' ? b & d.i2 : o.name === 'OI' ? b | d.i2 : b ^ d.i2;
        this.putByte(a, v, d.text, writes);
        this.psw.cc = v === 0 ? 0 : 1;
        break;
      }
      case 'CLI':
        cmp(this.byte(this.addr1(d)), d.i2);
        break;
      case 'SIO':
        note = this.startIo(this.addr1(d) & 0xfff, writes);
        break;
      case 'TIO': {
        const dev = this.devices.get(this.addr1(d) & 0xfff);
        const pend = this.pendingIo.findIndex((p) => p.device === (this.addr1(d) & 0xfff));
        if (!dev) this.psw.cc = 3;
        else if (pend >= 0) {
          const p = this.pendingIo.splice(pend, 1)[0];
          p.csw.forEach((b, i) => this.putByte(64 + i, b, 'TIO stores the CSW', writes));
          this.psw.cc = 1;
        } else this.psw.cc = dev.busy ? 2 : 0;
        break;
      }
      // --- SS ---
      case 'MVC': {
        const a1 = this.addr1(d);
        const a2 = this.addr2(d);
        // one byte at a time, left to right: an overlapping move propagates (the classic way to clear a line)
        for (let k = 0; k <= d.l; k++) this.putByte(a1 + k, this.byte(a2 + k), d.text, writes);
        break;
      }
      case 'CLC': {
        const a1 = this.addr1(d);
        const a2 = this.addr2(d);
        let cc = 0;
        for (let k = 0; k <= d.l && cc === 0; k++) {
          const x = this.byte(a1 + k);
          const y = this.byte(a2 + k);
          if (x !== y) cc = x < y ? 1 : 2;
        }
        this.psw.cc = cc;
        break;
      }
      case 'XC': {
        const a1 = this.addr1(d);
        const a2 = this.addr2(d);
        let any = 0;
        for (let k = 0; k <= d.l; k++) {
          const v = this.byte(a1 + k) ^ this.byte(a2 + k);
          any |= v;
          this.putByte(a1 + k, v, d.text, writes);
        }
        this.psw.cc = any ? 1 : 0;
        break;
      }
      case 'TR': {
        const a1 = this.addr1(d);
        const a2 = this.addr2(d);
        for (let k = 0; k <= d.l; k++) this.putByte(a1 + k, this.byte(a2 + this.byte(a1 + k)), d.text, writes);
        break;
      }
    }
    if (ex) return ex;
    if (o.name !== 'LPSW') {
      this.psw.ia = next;
      this.psw.ilc = d.len / 2;
    }
    this.gr.forEach((v, i) => v !== before[i] && regs.push({ id: `R${i}`, before: before[i], after: v }));
    if (this.psw.cc !== ccBefore) note = note ? `${note}; CC ${this.psw.cc}` : `CC ${this.psw.cc}`;
    return { pc: ia, word: this.word(ia & ~3), decoded: d, regs, writes, note, halt: this.stopped ? (this.reason ?? 'stop') : undefined, steps };
  }

  /** A program interruption: the old PSW to 40, the new from 104. A new PSW that is a disabled wait stops the machine. `steps`: the instruction's, which it took before the check. */
  private programCheck(code: number, d: Decoded360, why: string, steps?: number): Executed {
    const ia = this.psw.ia;
    const writes: MemWrite[] = [];
    const old = { ...this.psw, intCode: code, ilc: d.len / 2, ia: (ia + d.len) & 0xffffff };
    pswBytes(old).forEach((b, i) => this.putByte(40 + i, b, 'program old PSW', writes));
    this.psw = pswFrom(this.bytes(104, 8));
    this.checkWaitStop(`program check ${code}: ${why}`);
    return { pc: ia, word: this.word(ia & ~3), decoded: d, regs: [], writes, note: `program interruption, code ${code}: ${why}`, halt: this.stopped ? (this.reason ?? 'program check') : undefined, steps };
  }

  /** The system mask bit for a device's channel (bit 0 for channel 0, the multiplexor). */
  enabledFor(device: number): boolean {
    return (this.psw.sysMask & (0x80 >> ((device >> 8) & 7))) !== 0;
  }

  /** A wait with every interruption masked off can never end: the machine stops (the operator sees the WAIT light). */
  private checkWaitStop(why = 'a disabled wait: the program has ended'): void {
    if ((this.psw.amwp & W_BIT) && (this.psw.sysMask & 0xff) === 0) this.halt(why);
  }

  // --- input and output --------------------------------------------------------------------------------------------
  private startIo(address: number, writes: MemWrite[]): string {
    const dev = this.devices.get(address);
    if (!dev) {
      this.psw.cc = 3;
      return `SIO ${hex3(address)}: not operational`;
    }
    if (dev.busy || this.pendingIo.some((p) => p.device === address)) {
      this.psw.cc = 2;
      return `SIO ${hex3(address)}: busy`;
    }
    const caw = this.word(72);
    let ccwAt = caw & 0xffffff;
    this.psw.cc = 0;
    void writes;
    const run = () => {
      const b = this.bytes(ccwAt, 8);
      const ccw: Ccw = { cmd: b[0], addr: (b[1] << 16) | (b[2] << 8) | b[3], flags: b[4], count: (b[6] << 8) | b[7] };
      ccwAt += 8;
      const kind = ccw.cmd & 3; // 1 write, 2 read, 3 control
      const data = kind === 1 ? this.bytes(ccw.addr, ccw.count) : [];
      dev.exec(ccw.cmd, { count: ccw.count, bytes: data, put: (i, v) => i < ccw.count && this.storage.write((ccw.addr + i) & 0xffffff, v & 0xff, `${dev.name} via the channel`) }, (r) => {
        const residual = Math.max(0, ccw.count - r.moved);
        if (ccw.flags & CCW_FLAGS.CC && !(r.status & (STATUS.unitException | STATUS.unitCheck))) return run();
        const chanStatus = residual && !(ccw.flags & CCW_FLAGS.SLI) && (kind === 1 || kind === 2) ? 0x40 : 0; // incorrect length
        const csw = [0, (ccwAt >> 16) & 0xff, (ccwAt >> 8) & 0xff, ccwAt & 0xff, r.status, chanStatus, (residual >> 8) & 0xff, residual & 0xff];
        this.pendingIo.push({ device: address, csw });
        this.ioWake.emit();
      });
    };
    run();
    return `SIO ${hex3(address)}: started (CC 0)`;
  }

  // --- the desk-check sheet ---------------------------------------------------------------------------------------
  paperColumns(): PaperColumn[] {
    return [
      { key: 'at', label: 'address', hint: 'The PSW’s instruction address (hex)' },
      { key: 'hex', label: 'instruction', hint: 'Its 2, 4 or 6 bytes (hex)' },
      { key: 'asm', label: 'as written', hint: 'Operation and operands: D(X,B) addresses' },
      { key: 'cc', label: 'CC', hint: 'The condition code after it' },
      { key: 'regs', label: 'registers changed' },
      { key: 'mem', label: 'storage changed', hint: 'Address ← bytes (hex)' },
      { key: 'steps', label: this.model.microcoded ? 'ROS cycles' : 'cycles', predict: false },
      { key: 'note', label: 'note', predict: false },
    ];
  }

  paperRow(rec: CycleRecord): Record<string, PaperValue> {
    const d = rec.decoded as Decoded360;
    const w = rec.writes;
    let mem = '';
    if (w.length) {
      const first = w[0].addr;
      mem = `${hex6(first)} ← ${w
        .slice(0, 8)
        .map((x) => hex2(x.after))
        .join(' ')}${w.length > 8 ? ` … (${w.length} bytes)` : ''}`;
    }
    const steps = rec.steps;
    return {
      at: hex6(rec.pc),
      hex: d.original ?? '',
      asm: rec.decoded.text,
      cc: this.psw.cc,
      regs: rec.regs.map((r) => `${r.id}=${hex8(Number(r.after))}`).join(' '),
      mem,
      steps: d.o ? steps : rec.decoded.op === 'I/O interruption' ? steps : '',
      note: rec.note ?? '',
    };
  }
}

export function hex2(v: number): string {
  return (v & 0xff).toString(16).toUpperCase().padStart(2, '0');
}
export function hex3(v: number): string {
  return v.toString(16).toUpperCase().padStart(3, '0');
}
export function hex6(v: number): string {
  return v.toString(16).toUpperCase().padStart(6, '0');
}
export function hex8(v: number): string {
  return (v >>> 0).toString(16).toUpperCase().padStart(8, '0');
}
