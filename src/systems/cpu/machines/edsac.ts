/**
 * EDSAC as it ran in 1949 (Cambridge, Maurice Wilkes), with Initial Orders 1.
 *
 *  - The store: mercury tanks of 32 short words of 17 bits (18 pulse places:
 *    17 digits and a gap). One battery of 16 tanks, 512 words, was in use from
 *    late May 1949 (addresses 0–511); the design had 32 tanks.
 *  - Two short words at 2n and 2n+1 make a long word of 35 digits: the odd one
 *    is the more significant half, and the gap between them holds the extra
 *    "sandwich" digit.
 *  - Numbers are two's complement fractions (−1 ≤ x < 1). A short number is a
 *    long one with its last 18 digits zero. The accumulator holds 71 digits,
 *    the multiplier register 35.
 *  - An order is 17 digits: function (the letter's teleprinter code) in the top
 *    five, one spare digit, a 10-digit address, and the length digit (S short,
 *    L long). The 18 orders: A S H V N T U C R L E G I O F X Y Z. Codes with
 *    no order stop the machine.
 *  - The starting button puts the 31 Initial Orders in locations 0–30 and
 *    starts at 0: they read the program from paper tape (letter, decimal
 *    address, S or L) into 31 onward, then run it.
 *  - Output lags one character: an O order prints the character set up by the
 *    previous O order and sets up a new one.
 *
 * Timing: about 1½ ms an order, 4 ms a multiplication (Wilkes 1956); the
 * reader 6⅔ rows a second and the Creed teleprinter 6⅔ characters a second in
 * 1949; I and O orders wait for them.
 *
 * Sources: Wilkes, Wheeler & Gill (1951) pp. 3–7, 13, 50 and Appendix A; the
 * Cambridge Mathematical Laboratory report "The EDSAC" (May 1948); Wilkes,
 * Automatic Digital Computers (1956); the EDSAC log, May–June 1949; Initial
 * Orders 1 as listed by M. Richards ("EDSAC Initial Orders and Squares
 * Program") and in Campbell-Kelly's EDSAC simulator documentation.
 */
import { Emitter } from '../../../core/emitter';
import type { PaperColumn, PaperValue } from '../../../core/paper';
import type { Sim } from '../../../core/sim';
import { ms, type Time } from '../../../core/time';
import { PaperTape, TapeReader } from '../../../parts/paper-tape/model';
import { signed } from '../bits';
import { Printer, TapeInput } from '../devices';
import { WordMemory } from '../memory';
import type { CycleRecord, Decoded, Executed, Machine, MemWrite, Phase, Preview, RegChange, RegisterSpec } from '../types';
import { decodeEdsacCodes, EDSAC_LETTERS, edsacCode, edsacFromHoles, edsacHoles, edsacTapeCodes } from './edsac-code';

export const EDSAC_WORDS = 1024;
/** Short words fitted in 1949: one battery of 16 tanks. */
export const EDSAC_INSTALLED_1949 = 512;
export const SHORT_BITS = 17;
export const LONG_BITS = 35;
export const ACC_BITS = 71;

/** Order times (Wilkes 1956: "about 1½ msec … (4 msec for multiplication)"). */
export const EDSAC_ORDER_US: Time = ms(1.5);
export const EDSAC_MULTIPLY_US: Time = ms(4);
/** Tape reader and teleprinter in 1949: 6⅔ a second each (EDSAC 99, "Some EDSAC statistics"). */
export const EDSAC_READER_ROW_US: Time = ms(150);
export const EDSAC_PRINTER_CHAR_US: Time = ms(150);

const ACC_MOD = 1n << 71n;
const ACC_HALF = 1n << 70n;
const MASK17 = 0x1ffff;
const TWO17 = 131072;
const TWO18 = 262144;
const TWO35 = 2 ** 35;

/** Which codes are orders, and their names. */
export const EDSAC_ORDERS: Readonly<Record<string, string>> = {
  A: 'add [n] into the accumulator',
  S: 'subtract [n] from the accumulator',
  H: 'copy [n] into the multiplier register',
  V: 'multiply [n] by the multiplier register and add the product',
  N: 'multiply [n] by the multiplier register and subtract the product',
  T: 'store the accumulator in n and clear it',
  U: 'store the accumulator in n and do not clear it',
  C: 'collate [n] with the multiplier register and add the result',
  R: 'shift the accumulator right',
  L: 'shift the accumulator left',
  E: 'if the accumulator ≥ 0, go to n',
  G: 'if the accumulator < 0, go to n',
  I: 'read the next row of tape into n',
  O: 'print the character set up, and set up the one in [n]',
  F: 'put the character set up on the teleprinter into n',
  X: 'do nothing',
  Y: 'round the accumulator to 34 digits',
  Z: 'stop, and ring the bell',
};

export interface EdsacOrder {
  /** The letter (teleprinter code of the function digits). */
  letter: string;
  f: number;
  addr: number;
  long: boolean;
  /** The 12 low digits (spare, address, length): a shift order's count is read from them. */
  low12: number;
}

export function edsacOrderFields(word: number): EdsacOrder {
  const f = (word >>> 12) & 31;
  return { letter: EDSAC_LETTERS[f], f, addr: (word >>> 1) & 1023, long: (word & 1) === 1, low12: word & 0xfff };
}

/** An order word from its letter, address and length. */
export function edsacWord(letter: string, addr = 0, long = false): number {
  const f = edsacCode(letter);
  if (f === null) throw new Error(`no EDSAC code for '${letter}'`);
  return ((f << 12) + addr * 2 + (long ? 1 : 0)) & MASK17;
}

/** Parse 'A 40 S', 'T0L', 'PS', 'P10000S' into an order word (addresses up to 2047 reach the spare digit, as Initial Orders allowed). */
export function edsacParse(src: string): number {
  const t = src.replace(/\s+/g, '').toUpperCase();
  const m = /^([A-Z#*.@!&])(\d*)([SL])$/.exec(t);
  if (!m) throw new Error(`not an EDSAC order: '${src}'`);
  return edsacWord(m[1], m[2] ? Number(m[2]) : 0, m[3] === 'L');
}

/** The shift an R or L order gives: one more than the place of the lowest 1 among its last 12 digits (none: R 15, L 13). */
export function shiftCount(order: EdsacOrder): number {
  const v = order.low12;
  if (v === 0) return order.letter === 'R' ? 15 : 13;
  let k = 0;
  while (((v >> k) & 1) === 0) k++;
  return k + 1;
}

export function edsacOrderText(word: number): string {
  const o = edsacOrderFields(word);
  const addr = (word >>> 1) & 2047; // shift orders may use the spare digit
  return `${o.letter} ${addr} ${o.long ? 'L' : 'S'}`;
}

export function decodeEdsac(word: number): Decoded {
  const o = edsacOrderFields(word);
  const text = edsacOrderText(word);
  const what = EDSAC_ORDERS[o.letter];
  const meaning = what
    ? o.letter === 'R' || o.letter === 'L'
      ? `${what} ${shiftCount(o)} place${shiftCount(o) > 1 ? 's' : ''}`
      : what.replace(/\[n\]|\bn\b/g, (s) => (s === 'n' ? String(o.addr) : `[${o.addr}]`))
    : 'no such order: the machine stops';
  return { op: o.letter, text, original: text, addr: o.addr, meaning };
}

/** Initial Orders 1 (May 1949), in locations 0–30. */
export const INITIAL_ORDERS_1: readonly string[] = [
  'T0S', 'H2S', 'T0S', 'E6S', 'P1S', 'P5S', 'T0S', 'I0S', 'A0S', 'R16S', 'T0L',
  'I2S', 'A2S', 'S5S', 'E21S', 'T3S', 'V1S', 'L8S', 'A2S', 'T1S', 'E11S',
  'R4S', 'A1S', 'L0L', 'A0S', 'T31S', 'A25S', 'A4S', 'U25S', 'S31S', 'G6S',
];

/** Comments on Initial Orders 1 (Campbell-Kelly's EDSAC simulator documentation). */
export const INITIAL_ORDERS_1_NOTES: readonly string[] = [
  'clear the accumulator',
  'multiplier register := word 2 (the T0S pattern is 10/32)',
  '',
  'jump to 6: words 0–3 become working space',
  'constant 2 (adds 1 to an address)',
  'constant 10',
  'main loop: clear the accumulator',
  'read the function letter',
  '',
  'shift right 6',
  'the letter into the function digits of word 0; word 1 := 0',
  'read the next character',
  '',
  'character − 10',
  '≥ 0: S or L, the end of the order',
  'clear the accumulator (3 is a rubbish dump)',
  'address × 10/32',
  'shift left 5: address × 10',
  '+ the digit',
  '',
  'next character',
  'S gives length digit 0, L gives 1',
  'add the address',
  'shift left 1',
  '+ the function digits: the whole order',
  'store the order (this address goes up by 1 each time)',
  '',
  '',
  '',
  'compare with the T n S held in 31',
  'more orders: back to 6; else on into 31',
];

export interface EdsacOptions {
  /** Short words fitted (default 512, as from late May 1949). */
  installed?: number;
  orderUs?: Time;
  multiplyUs?: Time;
  readerRowUs?: Time;
  printerCharUs?: Time;
}

export class Edsac implements Machine {
  readonly name = 'EDSAC, 1949';
  readonly paperTitle = 'EDSAC: one row per order';
  readonly store = new WordMemory('store', EDSAC_WORDS, SHORT_BITS);
  readonly memories = [this.store];
  readonly registers: RegisterSpec[] = [
    { id: 'acc', label: 'Accumulator', bits: ACC_BITS },
    { id: 'R', label: 'Multiplier register', bits: LONG_BITS },
    { id: 'SCT', label: 'Sequence control (next order)', bits: 10 },
  ];
  readonly changed = new Emitter<void>();
  /** The sandwich digit of each long word (between 2n and 2n+1). */
  readonly sandwich: Uint8Array;
  /** The accumulator, 71 digits, as an unsigned BigInt. */
  acc = 0n;
  /** The multiplier register, 35 digits, unsigned. */
  R = 0;
  /** The sequence control tank: where the next order comes from. */
  SCT = 0;
  /** The order last obeyed (the order tank). */
  orderTank = 0;
  /** The character set up on the teleprinter, waiting for the next O order, or null. */
  setUp: number | null = null;
  stopped = false;
  private reason: string | null = null;

  readonly input: TapeInput;
  readonly printer: Printer;
  /** Every character the teleprinter printed, as codes. */
  readonly printed: number[] = [];
  /** Text printed so far (as the teleprinter's shifts make it). */
  printedText = '';
  readonly orderUs: Time;
  readonly multiplyUs: Time;

  constructor(
    readonly sim: Sim,
    opts: EdsacOptions = {},
  ) {
    this.store.installed = opts.installed ?? EDSAC_INSTALLED_1949;
    this.sandwich = new Uint8Array(EDSAC_WORDS / 2);
    this.orderUs = opts.orderUs ?? EDSAC_ORDER_US;
    this.multiplyUs = opts.multiplyUs ?? EDSAC_MULTIPLY_US;
    this.input = new TapeInput(sim, new TapeReader(sim, { senseUs: opts.readerRowUs ?? EDSAC_READER_ROW_US, motionUs: ms(25) }));
    this.printer = new Printer(sim, { charUs: opts.printerCharUs ?? EDSAC_PRINTER_CHAR_US });
    this.printer.printed.on(({ code }) => {
      this.printed.push(code);
      this.printedText = decodeEdsacCodes(this.printed);
    });
    this.stopped = true;
    this.reason = 'not started';
  }

  get halted(): boolean {
    return this.stopped;
  }

  get haltReason(): string | null {
    return this.stopped ? this.reason : null;
  }

  reg(id: string): number | bigint {
    return id === 'acc' ? this.acc : id === 'R' ? this.R : id === 'SCT' ? this.SCT : 0;
  }

  /** The accumulator as a signed BigInt. */
  get accSigned(): bigint {
    return this.acc >= ACC_HALF ? this.acc - ACC_MOD : this.acc;
  }

  /** The accumulator's top 17 digits, as T n S would store them, read as a signed integer. */
  get accShort(): number {
    return signed(Number((this.acc >> 54n) & 0x1ffffn), SHORT_BITS);
  }

  // --- the store -------------------------------------------------------------------------------
  readShort(n: number): number {
    return this.store.read(n & 1023);
  }

  readLong(n: number): number {
    const a = n & 1022;
    return this.store.read(a + 1) * TWO18 + this.sandwich[a >> 1] * TWO17 + this.store.read(a);
  }

  private writeShort(n: number, v: number, by: string, writes: MemWrite[]): void {
    const a = n & 1023;
    const before = this.store.read(a);
    const after = this.store.write(a, v, by);
    if (before !== after) writes.push({ memory: 'store', addr: a, before, after });
  }

  private writeLong(n: number, v: number, by: string, writes: MemWrite[]): void {
    const a = n & 1022;
    const u = ((v % TWO35) + TWO35) % TWO35;
    this.writeShort(a, u % TWO17, by, writes);
    if (a < this.store.installed) this.sandwich[a >> 1] = Math.floor(u / TWO17) % 2;
    this.writeShort(a + 1, Math.floor(u / TWO18) % TWO17, by, writes);
  }

  /** The operand as a 35-digit signed integer (a short one with 18 zero digits under it). */
  private operand35(o: EdsacOrder): bigint {
    if (o.long) return BigInt(signed(this.readLong(o.addr), LONG_BITS));
    return BigInt(signed(this.readShort(o.addr), SHORT_BITS)) << 18n;
  }

  private addToAcc(x35: bigint): void {
    this.acc = mod71(this.acc + (x35 << 36n));
  }

  // --- the buttons ----------------------------------------------------------------------------
  /** The starting button: Initial Orders 1 into 0–30, and go from 0. */
  start(): void {
    INITIAL_ORDERS_1.forEach((src, i) => this.store.write(i, edsacParse(src), 'initial orders'));
    this.SCT = 0;
    this.stopped = false;
    this.reason = null;
    this.changed.emit();
  }

  /** Thread a tape into the reader. */
  loadTape(tape: PaperTape): void {
    this.input.load(tape);
    this.changed.emit();
  }

  /** Clear the store (all tanks to zero). */
  clearStore(): void {
    this.store.clear('clear');
    this.sandwich.fill(0);
    this.changed.emit();
  }

  /** The machine was stopped by a Z order; carry on with the next order (the operator's restart). */
  resume(): void {
    if (!this.stopped || this.reason === 'not started') return;
    this.stopped = false;
    this.reason = null;
    this.changed.emit();
  }

  /** Stop the machine from outside (the stop button). */
  halt(reason = 'stopped by the operator'): void {
    this.stopped = true;
    this.reason = reason;
    this.changed.emit();
  }

  // --- the cycle --------------------------------------------------------------------------------
  preview(): Preview | null {
    if (this.stopped) return null;
    const pc = this.SCT & 1023;
    const word = this.readShort(pc);
    const o = edsacOrderFields(word);
    const decoded = decodeEdsac(word);
    const dur = o.letter === 'V' || o.letter === 'N' ? this.multiplyUs : this.orderUs;
    let blocked: Preview['blocked'];
    if (o.letter === 'I' && !this.input.ready) blocked = { reason: 'waiting for the next row of tape', wake: this.input.wake };
    if (o.letter === 'O' && this.printer.busy) blocked = { reason: 'waiting for the teleprinter', wake: this.printer.wake };
    const third = dur / 3;
    const phases: Phase[] = [
      { name: 'fetch', kind: 'fetch', at: 0, dur: third, addr: pc, label: `order from ${pc} into the order tank` },
      { name: 'decode', kind: 'decode', at: third, dur: third / 2, label: `${o.letter}: ${EDSAC_ORDERS[o.letter] ?? 'no such order'}` },
      { name: 'execute', kind: 'execute', at: third * 1.5, dur: dur - third * 1.5, addr: o.addr, label: decoded.meaning },
    ];
    return { pc, word, decoded, phases, duration: dur, blocked };
  }

  execute(): Executed {
    const regs: RegChange[] = [];
    const writes: MemWrite[] = [];
    const pc = this.SCT & 1023;
    const word = this.readShort(pc);
    const o = edsacOrderFields(word);
    const decoded = decodeEdsac(word);
    const acc0 = this.acc;
    const R0 = this.R;
    this.orderTank = word;
    this.SCT = (pc + 1) & 1023;
    let note: string | undefined;
    let halt: string | undefined;
    const n = o.addr;
    switch (o.letter) {
      case 'A':
        this.addToAcc(this.operand35(o));
        break;
      case 'S':
        this.addToAcc(-this.operand35(o));
        break;
      case 'H':
        this.R = Number(BigInt.asUintN(35, this.operand35(o)));
        break;
      case 'V':
      case 'N': {
        const p = this.operand35(o) * BigInt(signed(this.R, LONG_BITS)) * 4n;
        this.acc = mod71(this.acc + (o.letter === 'V' ? p : -p));
        break;
      }
      case 'T':
      case 'U':
        if (o.long) this.writeLong(n, Number((this.acc >> 36n) & 0x7ffffffffn), decoded.text, writes);
        else this.writeShort(n, Number((this.acc >> 54n) & 0x1ffffn), decoded.text, writes);
        if (o.letter === 'T') this.acc = 0n;
        break;
      case 'C': {
        const x = BigInt.asUintN(35, this.operand35(o)) & BigInt(this.R);
        this.addToAcc(BigInt.asIntN(35, x));
        break;
      }
      case 'R':
        this.acc = mod71(this.accSigned >> BigInt(shiftCount(o)));
        break;
      case 'L':
        this.acc = mod71(this.acc << BigInt(shiftCount(o)));
        break;
      case 'E':
        if (this.accSigned >= 0n) this.SCT = n;
        break;
      case 'G':
        if (this.accSigned < 0n) this.SCT = n;
        break;
      case 'I': {
        const code = edsacFromHoles(this.input.take());
        this.writeShort(n, code, 'tape', writes);
        note = `read ${EDSAC_LETTERS[code]} (${code}) from the tape`;
        break;
      }
      case 'O': {
        const code = (this.readShort(n) >>> 12) & 31;
        if (this.setUp !== null) this.printer.print(this.setUp);
        note = `${this.setUp !== null ? `prints ${EDSAC_LETTERS[this.setUp]}; ` : ''}sets up ${EDSAC_LETTERS[code]}`;
        this.setUp = code;
        break;
      }
      case 'F':
        this.writeShort(n, (this.setUp ?? 0) << 12, decoded.text, writes);
        break;
      case 'X':
        break;
      case 'Y':
        this.acc = mod71(this.acc + (1n << 35n));
        break;
      case 'Z':
        this.stopped = true;
        this.reason = 'stop (Z): the bell rings';
        halt = 'stop';
        note = 'Z: stop, and the bell rings';
        break;
      default:
        this.stopped = true;
        this.reason = `no order ${o.letter}: the machine stops`;
        halt = 'unassigned order';
        note = this.reason;
    }
    if (this.acc !== acc0) regs.push({ id: 'acc', before: acc0, after: this.acc });
    if (this.R !== R0) regs.push({ id: 'R', before: R0, after: this.R });
    return { pc, word, decoded, regs, writes, halt, note };
  }

  // --- the Paper sheet ----------------------------------------------------------------------------
  paperColumns(): PaperColumn[] {
    return [
      { key: 'at', label: 'order at', hint: 'Where the order came from (the sequence control tank)' },
      { key: 'order', label: 'order', hint: 'Letter, decimal address, S (short) or L (long), as Initial Orders read it' },
      { key: 'acc', label: 'accumulator', hint: 'Its top 17 digits as a signed integer (what T n S would store)' },
      { key: 'mem', label: 'store changed', hint: 'A word written: address ← new value (as an order and a number)' },
      { key: 'next', label: 'next', hint: 'Where the next order comes from' },
      { key: 'io', label: 'tape / teleprinter', predict: false },
    ];
  }

  paperRow(rec: CycleRecord): Record<string, PaperValue> {
    const w = rec.writes[rec.writes.length - 1];
    const o = edsacOrderFields(rec.word);
    return {
      at: rec.pc,
      order: rec.decoded.text,
      acc: this.accShort,
      mem: w ? `${w.addr} ← ${edsacOrderText(w.after)} (${signed(w.after, SHORT_BITS)})` : '',
      next: this.SCT,
      io: o.letter === 'I' || o.letter === 'O' ? (rec.note ?? '') : '',
    };
  }
}

function mod71(v: bigint): bigint {
  const r = v % ACC_MOD;
  return r < 0n ? r + ACC_MOD : r;
}

/**
 * A tape punched for EDSAC: orders and numbers as Initial Orders read them
 * ('T123S E84S PS …'), then any message codes. Holes follow EDSAC's rule (the
 * most significant digit punched when 0).
 */
export function edsacTape(text: string, extraCodes: readonly number[] = [], label = 'EDSAC tape'): PaperTape {
  const tape = new PaperTape(5, label);
  for (const c of edsacTapeCodes(text)) tape.append(edsacHoles(c));
  for (const c of extraCodes) tape.append(edsacHoles(c));
  return tape;
}
