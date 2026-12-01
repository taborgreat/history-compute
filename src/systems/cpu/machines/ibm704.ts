/**
 * The IBM 704 (1954; FORTRAN's machine from 1957), as its Manual of Operation
 * (Form 24-6661-2) describes it.
 *
 *  - Core storage of 36-bit words (4,096, 8,192 or 32,768 words; 8,192 here).
 *    A number is a sign (bit S) and a 35-bit magnitude (bits 1–35): not two's
 *    complement. A floating-point number is a sign, an 8-bit characteristic
 *    (the exponent + 128, bits 1–8) and a 27-bit fraction (bits 9–35), kept
 *    normalized (fraction ≥ ½).
 *  - The accumulator (AC) has two extra bits above bit 1, Q and P, that catch
 *    overflow; the multiplier-quotient register (MQ) extends it to the right.
 *  - Three index registers (A, B, C: tags 1, 2, 4). Indexing SUBTRACTS: the
 *    effective address is Y − C(T). TSX puts the 2's complement of its own
 *    location in the index register, so TRA 1,4 returns to the word after it.
 *  - Two instruction forms. Type A (prefix in bits S, 1, 2 = 1, 2, 3, 6, 7:
 *    TXI, TIX, TXH, TNX, TXL) carries a 15-bit decrement; Type B carries a
 *    12-bit operation code (S, 1–11). Both have a tag (18–20) and a 15-bit
 *    address (21–35).
 *  - Time is counted in cycles of 12 µs (one core access): most instructions
 *    take 2 (the I cycle that fetches, then an E cycle), ANA and CAS 3, FAD 7,
 *    FMP 17, FDP 18, MPY and DVP 20. Shifts take another cycle for every 12
 *    places past 9; FAD and FSB more for long alignment or normalizing shifts.
 *
 * Subroutines that the machine itself does not run order by order (the
 * FORTRAN input-output library, in ibm704-fortran.ts) are attached as
 * NATIVE routines at fixed addresses: a TSX to one of them runs it at once,
 * charged with the time it is given, and returns past its parameter words as
 * the real routine's TRA n,4 did. The station names that simplification.
 *
 * Not modelled: tapes, drums, the CRT, the card punch and the on-line 716
 * printer as order-level devices (RDS, WRS, CPY), sense lights and switches,
 * trapping mode, DVH and FDH's halts (they proceed like DVP and FDP), and the
 * unused Type B codes. Multiple tags OR their index registers, as on the 704.
 */
import { Emitter } from '../../../core/emitter';
import type { PaperColumn, PaperValue } from '../../../core/paper';
import type { Time } from '../../../core/time';
import { WordMemory } from '../memory';
import type { CycleRecord, Decoded, Executed, Machine, MemWrite, Phase, Preview, RegChange, RegisterSpec } from '../types';

export const CYCLE_704_US: Time = 12;
export const CORE_704_WORDS = 8192;

const T15 = 2 ** 15;
const T18 = 2 ** 18;
const T27 = 2 ** 27;
const T35 = 2 ** 35;
const T36 = 2 ** 36;
const T37 = 2 ** 37;
const B27 = 1n << 27n;
const B35 = 1n << 35n;
const B54 = 1n << 54n;

// --- fields of a word -----------------------------------------------------------------------------

export const signOf = (w: number): number => (w >= T35 ? 1 : 0);
export const magOf = (w: number): number => w % T35;
export const addrOf = (w: number): number => w % T15;
export const tagOf = (w: number): number => Math.floor(w / T15) % 8;
export const decrOf = (w: number): number => Math.floor(w / T18) % T15;
/** Bits S, 1, 2: a Type A instruction's prefix (0 or 4 for Type B). */
export const prefixOf = (w: number): number => Math.floor(w / 2 ** 33);
/** Bits S, 1–11: a Type B operation code, written in octal with the sign as its top bit (−0500 is 4500). */
export const opcodeOf = (w: number): number => Math.floor(w / 2 ** 24);

export function word(sign: number, mag: number): number {
  return (sign ? T35 : 0) + (((mag % T35) + T35) % T35);
}

/** A 36-bit word in octal as the 704's people wrote it: sign, then 12 octal digits ('+050000000143'). */
export function octal704(w: number): string {
  return (signOf(w) ? '-' : '+') + magOf(w).toString(8).padStart(12, '0');
}

/** A word as twelve octal digits with the sign bit included (the way a core dump printed it). */
export function octal12(w: number): string {
  return w.toString(8).padStart(12, '0');
}

// --- numbers ---------------------------------------------------------------------------------------

/** A FORTRAN fixed-point number as FORTRAN I kept it: the sign, and the magnitude (mod 32,768) in the decrement field. */
export function fixedWord(v: number): number {
  const m = Math.abs(Math.trunc(v)) % T15;
  return word(v < 0 ? 1 : 0, m * T18);
}

/** A fixed-point word's value (decrement field and sign). */
export function fixedValue(w: number): number {
  const m = decrOf(w);
  return signOf(w) && m ? -m : m;
}

/** A number as a normalized 704 floating-point word (the fraction truncated to 27 bits). Out of range: the largest number, or zero. */
export function floatWord(x: number): number {
  if (!Number.isFinite(x) || x === 0) return x === 0 || Number.isNaN(x) ? 0 : word(x < 0 ? 1 : 0, 255 * T27 + (T27 - 1));
  const s = x < 0 ? 1 : 0;
  const a = Math.abs(x);
  let e = Math.floor(Math.log2(a)) + 1;
  let f = a / 2 ** e;
  if (f >= 1) {
    f /= 2;
    e += 1;
  } else if (f < 0.5) {
    f *= 2;
    e -= 1;
  }
  const c = e + 128;
  if (c < 0) return 0;
  if (c > 255) return word(s, 255 * T27 + (T27 - 1));
  const frac = Math.min(T27 - 1, Math.floor(f * T27));
  return word(s, c * T27 + frac);
}

/** A floating-point word's value. */
export function floatValue(w: number): number {
  const m = magOf(w);
  const c = Math.floor(m / T27) % 256;
  const f = m % T27;
  const v = (f / T27) * 2 ** (c - 128);
  return signOf(w) ? -v : v;
}

// --- the operations -----------------------------------------------------------------------------------

export type Timing704 = 'I' | 'II' | 'III' | 'IV';

export interface Op704 {
  name: string;
  /** Type B: the 12-bit code (S, 1–11). Type A: the prefix (1, 2, 3, 6, 7). Sense: 0760 or 4760 with `sense` the address. */
  code: number;
  form: 'A' | 'B' | 'sense';
  /** For sense-type orders: the address that selects them. */
  sense?: number;
  cycles: number;
  timing?: Timing704;
  /** Indexable (false for TSX, LXA, LXD, SXD, PAX, PDX, PXD and the Type A orders). */
  indexable: boolean;
  /** What it does, in the manual's words, shortened. */
  what: string;
}

const B = (name: string, code: number, cycles: number, what: string, opts: Partial<Op704> = {}): Op704 => ({ name, code, form: 'B', cycles, indexable: true, what, ...opts });
const A = (name: string, prefix: number, what: string): Op704 => ({ name, code: prefix, form: 'A', cycles: 2, indexable: false, what });
const S = (name: string, code: number, sense: number, what: string): Op704 => ({ name, code, form: 'sense', sense, cycles: 2, indexable: false, what });

/** The orders this model executes, with their codes and cycle counts from the 704 manual's Appendix E. */
export const OPS_704: readonly Op704[] = [
  B('HTR', 0o0000, 2, 'halt; START goes on from Y'),
  B('TRA', 0o0020, 2, 'transfer to Y'),
  B('TLQ', 0o0040, 2, 'transfer to Y if C(MQ) < C(AC)'),
  B('TSX', 0o0074, 2, 'IR ← 2’s complement of this location; transfer to Y', { indexable: false }),
  B('TZE', 0o0100, 2, 'transfer to Y if C(AC) is zero'),
  B('TNZ', 0o4100, 2, 'transfer to Y if C(AC) is not zero'),
  B('TPL', 0o0120, 2, 'transfer to Y if the AC sign is plus'),
  B('TMI', 0o4120, 2, 'transfer to Y if the AC sign is minus'),
  B('TOV', 0o0140, 2, 'if the AC overflow indicator is on, turn it off and transfer to Y'),
  B('TNO', 0o4140, 2, 'transfer to Y if the AC overflow indicator is off (else turn it off)'),
  B('TQO', 0o0161, 2, 'if the MQ overflow indicator is on, turn it off and transfer to Y'),
  B('TQP', 0o0162, 2, 'transfer to Y if the MQ sign is plus'),
  B('MPY', 0o0200, 20, 'C(Y) × C(MQ): the high 35 bits to the AC, the low 35 to the MQ'),
  B('DVP', 0o0221, 20, 'C(AC, MQ) ÷ C(Y): quotient to the MQ, remainder to the AC'),
  B('DVH', 0o0220, 20, 'as DVP'),
  B('FDP', 0o0241, 18, 'floating C(AC) ÷ C(Y): quotient to the MQ', { timing: 'IV' }),
  B('FDH', 0o0240, 18, 'as FDP', { timing: 'IV' }),
  B('FMP', 0o0260, 17, 'floating C(Y) × C(MQ) to the AC (and MQ)'),
  B('UFM', 0o4260, 17, 'unnormalized floating multiply'),
  B('FAD', 0o0300, 7, 'floating C(AC) + C(Y)', { timing: 'II' }),
  B('UFA', 0o4300, 6, 'unnormalized floating add', { timing: 'II' }),
  B('FSB', 0o0302, 7, 'floating C(AC) − C(Y)', { timing: 'II' }),
  B('UFS', 0o4302, 6, 'unnormalized floating subtract', { timing: 'II' }),
  B('ANS', 0o0320, 4, 'C(Y) ← C(AC) AND C(Y)'),
  B('ANA', 0o4320, 3, 'C(AC) ← C(AC) AND C(Y)'),
  B('CAS', 0o0340, 3, 'compare C(AC) with C(Y): next, skip one, or skip two'),
  B('ADD', 0o0400, 2, 'C(AC) + C(Y)'),
  B('SBM', 0o4400, 2, 'C(AC) − |C(Y)|'),
  B('ADM', 0o0401, 2, 'C(AC) + |C(Y)|'),
  B('SUB', 0o0402, 2, 'C(AC) − C(Y)'),
  B('HPR', 0o0420, 2, 'halt; START goes on to the next instruction'),
  B('CLA', 0o0500, 2, 'clear the AC and add C(Y)'),
  B('CAL', 0o4500, 2, 'clear and add logical word (the sign into P)'),
  B('ORA', 0o4501, 2, 'C(AC) OR C(Y)'),
  B('CLS', 0o0502, 2, 'clear the AC and subtract C(Y)'),
  B('LXA', 0o0534, 2, 'IR ← the address part of C(Y)', { indexable: false }),
  B('LXD', 0o4534, 2, 'IR ← the decrement part of C(Y)', { indexable: false }),
  B('LDQ', 0o0560, 2, 'C(MQ) ← C(Y)'),
  B('STQ', 0o4600, 2, 'C(Y) ← C(MQ)'),
  B('STO', 0o0601, 2, 'C(Y) ← C(AC) sign and bits 1–35'),
  B('SLW', 0o0602, 2, 'C(Y) ← C(AC) P and bits 1–35 (store logical word)'),
  B('ORS', 0o4602, 2, 'C(Y) ← C(AC) OR C(Y)'),
  B('STA', 0o0621, 2, 'the address part of C(Y) ← that of C(AC)'),
  B('STD', 0o0622, 2, 'the decrement part of C(Y) ← that of C(AC)'),
  B('STP', 0o0630, 2, 'the prefix (S, 1, 2) of C(Y) ← C(AC) P, 1, 2'),
  B('SXD', 0o4634, 2, 'the decrement part of C(Y) ← the index register', { indexable: false }),
  B('PAX', 0o0734, 2, 'IR ← the address part of C(AC)', { indexable: false }),
  B('PDX', 0o4734, 2, 'IR ← the decrement part of C(AC)', { indexable: false }),
  B('PXD', 0o4754, 2, 'clear the AC; its decrement ← the index register', { indexable: false }),
  B('NOP', 0o0761, 2, 'no operation'),
  B('LLS', 0o0763, 2, 'long left shift of AC and MQ', { timing: 'I' }),
  B('LGL', 0o4763, 2, 'logical left shift (through the MQ sign)', { timing: 'I' }),
  B('LRS', 0o0765, 2, 'long right shift of AC and MQ', { timing: 'I' }),
  B('ALS', 0o0767, 2, 'accumulator left shift', { timing: 'I' }),
  B('ARS', 0o0771, 2, 'accumulator right shift', { timing: 'I' }),
  B('RQL', 0o4773, 2, 'rotate the MQ left', { timing: 'I' }),
  S('CLM', 0o0760, 0, 'clear the AC magnitude (Q, P, 1–35); the sign stays'),
  S('CHS', 0o0760, 2, 'change the AC sign'),
  S('SSP', 0o0760, 3, 'set the AC sign plus'),
  S('SSM', 0o4760, 3, 'set the AC sign minus'),
  S('COM', 0o0760, 6, 'complement the AC magnitude'),
  A('TXI', 1, 'IR ← IR + D; transfer to Y'),
  A('TIX', 2, 'if IR > D: IR ← IR − D and transfer to Y'),
  A('TXH', 3, 'transfer to Y if IR > D'),
  A('TNX', 6, 'if IR ≤ D transfer to Y; else IR ← IR − D'),
  A('TXL', 7, 'transfer to Y if IR ≤ D'),
];

const BY_NAME = new Map(OPS_704.map((o) => [o.name, o]));
const BY_B = new Map(OPS_704.filter((o) => o.form === 'B').map((o) => [o.code, o]));
const BY_A = new Map(OPS_704.filter((o) => o.form === 'A').map((o) => [o.code, o]));
const BY_SENSE = new Map(OPS_704.filter((o) => o.form === 'sense').map((o) => [`${o.code}:${o.sense}`, o]));

export function op704(name: string): Op704 {
  const o = BY_NAME.get(name);
  if (!o) throw new Error(`no 704 order ${name}`);
  return o;
}

/** Assemble one instruction: i704('CLA', 0o143), i704('TXL', 0o200, 1, 50), i704('CHS'). Addresses and decrements are 15 bits. */
export function i704(name: string, addr = 0, tag = 0, decr = 0): number {
  const o = op704(name);
  const y = ((addr % T15) + T15) % T15;
  if (o.form === 'A') return o.code * 2 ** 33 + (decr % T15) * T18 + tag * T15 + y;
  if (o.form === 'sense') return o.code * 2 ** 24 + tag * T15 + (o.sense ?? 0);
  return o.code * 2 ** 24 + tag * T15 + y;
}

export interface Decoded704 extends Decoded {
  o: Op704 | null;
  y: number;
  tag: number;
  decr: number;
}

const TAG_NAME: Record<number, string> = { 1: 'A', 2: 'B', 4: 'C' };

/** Decode a word as an instruction. Addresses are shown in octal, as 704 listings printed them. */
export function decode704(w: number): Decoded704 {
  const pre = prefixOf(w);
  const y = addrOf(w);
  const tag = tagOf(w);
  const decr = decrOf(w);
  let o: Op704 | null = null;
  if (pre === 0 || pre === 4) {
    const code = opcodeOf(w);
    o = BY_B.get(code) ?? (code === 0o0760 || code === 0o4760 ? (BY_SENSE.get(`${code}:${y}`) ?? null) : null);
  } else o = BY_A.get(pre) ?? null;
  const yo = y.toString(8);
  if (!o) return { op: '???', text: `??? ${octal12(w)}`, o: null, y, tag, decr, meaning: 'not an order this model knows: the machine stops' };
  let text: string;
  if (o.form === 'A') text = `${o.name} ${yo},${tag},${decr}`;
  else if (o.form === 'sense') text = o.name;
  else text = tag ? `${o.name} ${yo},${tag}` : `${o.name} ${yo}`;
  const meaning = o.what + (tag && o.indexable ? ` (Y − index ${TAG_NAME[tag] ?? tag})` : '');
  return { op: o.name, text, original: octal12(w), addr: y, o, y, tag, decr, meaning };
}

// --- native subroutines ---------------------------------------------------------------------------------

/** A subroutine run natively at a fixed address (see the file header). */
export interface Native704 {
  /** As listings named it: '(RDF)'. */
  name: string;
  what: string;
  /** Parameter words after the TSX: the routine returns past them. */
  params: number;
  /** Waiting for a device: the runner waits for `wake`. Null to run now. */
  blocked?(cpu: Ibm704, args: number[]): { reason: string; wake: Emitter<void> } | null;
  /** Its time (µs), read before it runs (pure). */
  time(cpu: Ibm704, args: number[]): Time;
  /**
   * Do it. `halt` stops the machine (an end of file, the end of the job);
   * `again` keeps the machine at this entry (it went as far as it could and
   * started a device: it runs again when the device is ready).
   */
  run(cpu: Ibm704, args: number[]): { note?: string; halt?: string; again?: boolean };
}

// --- floating point, as the manual's step lists describe ----------------------------------------------------

interface FloatResult {
  acS: number;
  acM: number;
  mqS: number;
  mqM: number;
  acOv: boolean;
  mqOv: boolean;
  /** Places shifted to line up the characteristics, and to normalize (for the timing). */
  align: number;
  norm: number;
}

function chr(m: number): number {
  return Math.floor(m / T27) % 256;
}

/** FAD, FSB, UFA, UFS (steps 1–11 of the manual), on a 54-bit AC–MQ fraction. */
export function floatAdd(acS: number, acM: number, y: number, negate: boolean, normalize: boolean): FloatResult {
  let sS = signOf(y) ^ (negate ? 1 : 0);
  let sC = chr(magOf(y));
  let sF = magOf(y) % T27;
  let aS = acS;
  let aC = chr(acM);
  let aF = acM % T27;
  // 3: the smaller characteristic goes into the AC
  if (sC < aC) {
    [sS, aS] = [aS, sS];
    [sC, aC] = [aC, sC];
    [sF, aF] = [aF, sF];
  }
  const align = sC - aC;
  // 5: the AC fraction shifted right into the MQ (bits past MQ 35 are lost)
  const A = align >= 54 ? 0n : (BigInt(aF) << 27n) >> BigInt(align);
  const Bv = BigInt(sF) << 27n;
  let rS: number;
  let R: bigint;
  if (aS === sS) {
    R = A + Bv;
    rS = sS;
  } else if (Bv >= A) {
    R = Bv - A;
    rS = Bv === A ? aS : sS;
  } else {
    R = A - Bv;
    rS = aS;
  }
  let c = sC;
  let acOv = false;
  let mqOv = false;
  // 8: a carry out of the fraction
  if (R >= B54) {
    R >>= 1n;
    c += 1;
  }
  let norm = 0;
  if (normalize) {
    // 9a: a zero fraction in the AC gives a normal zero
    if (R >> 27n === 0n) {
      const zs = align === 0 ? acS : aS;
      return { acS: zs, acM: 0, mqS: zs, mqM: 0, acOv: false, mqOv: false, align, norm: 0 };
    }
    // 9b: shift left until bit 9 of the AC is a one
    while (R < B54 >> 1n) {
      R <<= 1n;
      c -= 1;
      norm++;
    }
  }
  if (c > 255 || c < 0) acOv = true;
  const mc = c - 27;
  if (mc < 0 || mc > 255) mqOv = true;
  const acFrac = Number(R >> 27n);
  const mqFrac = Number(R & (B27 - 1n));
  const acM2 = (((c % 1024) + 1024) % 1024) * T27 + acFrac;
  const mqM2 = (((mc % 256) + 256) % 256) * T27 + mqFrac;
  return { acS: rS, acM: acM2 % T37, mqS: rS, mqM: mqM2, acOv, mqOv, align, norm };
}

/** FMP and UFM (steps 1–6). */
export function floatMultiply(mqS: number, mqM: number, y: number, normalize: boolean): FloatResult {
  const s = signOf(y) ^ mqS;
  const yC = chr(magOf(y));
  const yF = BigInt(magOf(y) % T27);
  const qC = chr(mqM);
  const qF = BigInt(mqM % T27);
  let c = yC + qC - 128;
  let P = yF * qF; // 54 bits
  let norm = 0;
  if (normalize) {
    if (P >> 27n === 0n) return { acS: s, acM: 0, mqS: s, mqM: 0, acOv: false, mqOv: false, align: 0, norm: 0 };
    if (P < B54 >> 1n) {
      P <<= 1n;
      c -= 1;
      norm = 1;
    }
  }
  const acOv = c < 0 || c > 255;
  const mc = c - 27;
  const mqOv = mc < 0 || mc > 255;
  const acM = (((c % 1024) + 1024) % 1024) * T27 + Number(P >> 27n);
  const mqM2 = (((mc % 256) + 256) % 256) * T27 + Number(P & (B27 - 1n));
  return { acS: s, acM: acM % T37, mqS: s, mqM: mqM2, acOv, mqOv, align: 0, norm };
}

/** FDP (steps 1–8). Returns null for a divide check (the dividend is left alone). */
export function floatDivide(acS: number, acM: number, y: number): (FloatResult & { zero: boolean }) | null {
  const yF = BigInt(magOf(y) % T27);
  const yC = chr(magOf(y));
  let aF = BigInt(acM % T27);
  let aC = chr(acM);
  const qs = signOf(y) ^ acS;
  if (aF >= 2n * yF) return null;
  if (aF === 0n) return { acS, acM: 0, mqS: qs, mqM: 0, acOv: false, mqOv: false, align: 0, norm: 0, zero: true };
  let low = 0n;
  if (aF >= yF) {
    low = (aF & 1n) << 26n;
    aF >>= 1n;
    aC += 1;
  }
  const qc = aC - yC + 128;
  const dividend = (aF << 27n) | low;
  const q = dividend / yF;
  const r = dividend % yF;
  const rc = aC - 27;
  const acOv = rc < 0 || rc > 255;
  const mqOv = qc < 0 || qc > 255;
  return {
    acS,
    acM: (((rc % 1024) + 1024) % 1024) * T27 + Number(r),
    mqS: qs,
    mqM: (((qc % 256) + 256) % 256) * T27 + Number(q),
    acOv,
    mqOv,
    align: 0,
    norm: 0,
    zero: false,
  };
}

// --- the machine -----------------------------------------------------------------------------------------

export interface Ibm704Options {
  words?: number;
  /** One cycle, µs (12 on the 704). */
  cycleUs?: Time;
}

export class Ibm704 implements Machine {
  readonly name = 'IBM 704';
  readonly paperTitle = 'IBM 704: one row per instruction (addresses in octal)';
  readonly core: WordMemory;
  readonly memories: WordMemory[];
  readonly registers: RegisterSpec[] = [
    { id: 'AC', label: 'Accumulator (sign, Q, P, 1–35)', bits: 38 },
    { id: 'MQ', label: 'Multiplier-quotient', bits: 36 },
    { id: 'A', label: 'Index register A (tag 1)', bits: 15 },
    { id: 'B', label: 'Index register B (tag 2)', bits: 15 },
    { id: 'C', label: 'Index register C (tag 4)', bits: 15 },
    { id: 'ILC', label: 'Instruction location counter', bits: 15 },
  ];
  readonly changed = new Emitter<void>();
  /** The AC: its sign, and its 37-bit magnitude (Q, P and bits 1–35). */
  acS = 0;
  acM = 0;
  mqS = 0;
  mqM = 0;
  /** Index registers A, B, C (tags 1, 2, 4). */
  readonly ir = [0, 0, 0];
  ilc = 0;
  acOverflow = false;
  mqOverflow = false;
  divideCheck = false;
  readonly natives = new Map<number, Native704>();
  readonly cycleUs: Time;
  private stopped = true;
  private reason: string | null = 'not started';

  constructor(opts: Ibm704Options = {}) {
    this.core = new WordMemory('core', opts.words ?? CORE_704_WORDS, 36);
    this.memories = [this.core];
    this.cycleUs = opts.cycleUs ?? CYCLE_704_US;
  }

  get halted(): boolean {
    return this.stopped;
  }

  get haltReason(): string | null {
    return this.stopped ? this.reason : null;
  }

  /** The AC as a word (sign and bits 1–35; Q and P dropped). */
  get acWord(): number {
    return word(this.acS, this.acM % T35);
  }

  get mqWord(): number {
    return word(this.mqS, this.mqM);
  }

  reg(id: string): number {
    switch (id) {
      case 'AC':
        return this.acS * T37 + this.acM;
      case 'MQ':
        return this.mqWord;
      case 'A':
        return this.ir[0];
      case 'B':
        return this.ir[1];
      case 'C':
        return this.ir[2];
      default:
        return this.ilc;
    }
  }

  /** The index register(s) a tag names, ORed. */
  index(tag: number): number {
    let v = 0;
    if (tag & 1) v |= this.ir[0];
    if (tag & 2) v |= this.ir[1];
    if (tag & 4) v |= this.ir[2];
    return v;
  }

  private setIndex(tag: number, v: number): void {
    const x = ((v % T15) + T15) % T15;
    if (tag & 1) this.ir[0] = x;
    if (tag & 2) this.ir[1] = x;
    if (tag & 4) this.ir[2] = x;
  }

  /** Set the AC from a word (Q and P cleared). */
  setAc(w: number): void {
    this.acS = signOf(w);
    this.acM = magOf(w);
  }

  setMq(w: number): void {
    this.mqS = signOf(w);
    this.mqM = magOf(w);
  }

  /** Clear the registers and start at `at` (the loader's transfer). */
  start(at: number): void {
    this.acS = this.acM = this.mqS = this.mqM = 0;
    this.ir.fill(0);
    this.acOverflow = this.mqOverflow = this.divideCheck = false;
    this.ilc = at % T15;
    this.stopped = false;
    this.reason = null;
    this.changed.emit();
  }

  /** The START key after a halt: go on (from the HTR's address, or the instruction after HPR). */
  resume(): void {
    if (!this.stopped || this.reason === 'not started') return;
    this.stopped = false;
    this.reason = null;
    this.changed.emit();
  }

  /** Stop from outside (the operator, the end of a job). */
  halt(reason: string): void {
    this.stopped = true;
    this.reason = reason;
    this.changed.emit();
  }

  /** The effective address: Y, less the tagged index register(s) for an indexable order. */
  effective(d: Decoded704): number {
    if (!d.o || !d.o.indexable || !d.tag) return d.y;
    return (((d.y - this.index(d.tag)) % T15) + T15) % T15;
  }

  /** Cycles an instruction takes, from the manual's table and its timing types. */
  cyclesFor(d: Decoded704, ea: number): number {
    const o = d.o;
    if (!o) return 2;
    if (o.timing === 'I') {
      const n = d.y % 256;
      return n <= 9 ? 2 : 2 + Math.ceil((n - 9) / 12);
    }
    if (o.timing === 'II') {
      const y = this.core.read(ea);
      const r = floatAdd(this.acS, this.acM, y, o.name === 'FSB' || o.name === 'UFS', o.name === 'FAD' || o.name === 'FSB');
      let c = o.cycles;
      if (r.align > 10) c += Math.ceil((r.align - 10) / 12);
      if (r.norm > 4) c += Math.ceil((r.norm - 4) / 4);
      return c;
    }
    if (o.timing === 'IV' && this.acM % T27 === 0) return 3;
    return o.cycles;
  }

  // --- the cycle ------------------------------------------------------------------------------------------
  preview(): Preview | null {
    if (this.stopped) return null;
    const pc = this.ilc;
    const nat = this.natives.get(pc);
    if (nat) {
      const args = this.nativeArgs(nat);
      const blocked = nat.blocked?.(this, args) ?? undefined;
      const dur = Math.max(this.cycleUs, nat.time(this, args));
      const decoded: Decoded = { op: nat.name, text: nat.name, meaning: nat.what };
      return {
        pc,
        word: this.core.read(pc),
        decoded,
        duration: dur,
        blocked: blocked ?? undefined,
        phases: [{ name: 'library', kind: 'execute', at: 0, dur, addr: pc, label: `${nat.name}: ${nat.what}` }],
      };
    }
    const w = this.core.read(pc);
    const d = decode704(w);
    const ea = this.effective(d);
    const cycles = d.o ? this.cyclesFor(d, ea) : 1;
    const dur = cycles * this.cycleUs;
    const phases: Phase[] = [{ name: 'I', kind: 'fetch', at: 0, dur: this.cycleUs, addr: pc, label: `instruction from ${pc.toString(8)} into the instruction register` }];
    if (cycles > 1) phases.push({ name: 'E', kind: 'execute', at: this.cycleUs, dur: dur - this.cycleUs, addr: d.o?.form === 'B' ? ea : undefined, label: d.meaning });
    return { pc, word: w, decoded: d, phases, duration: dur };
  }

  private nativeArgs(nat: Native704): number[] {
    const a: number[] = [];
    // the caller's TSX left the 2's complement of its location in index C
    const caller = (T15 - this.ir[2]) % T15;
    for (let i = 0; i < nat.params; i++) a.push(this.core.read(caller + 1 + i));
    return a;
  }

  execute(): Executed {
    const pc = this.ilc;
    const regs: RegChange[] = [];
    const writes: MemWrite[] = [];
    const acBefore = this.reg('AC');
    const mqBefore = this.mqWord;
    const irBefore = [...this.ir];
    const nat = this.natives.get(pc);
    if (nat) {
      const args = this.nativeArgs(nat);
      const caller = (T15 - this.ir[2]) % T15;
      const r = nat.run(this, args);
      if (!r.again) this.ilc = (caller + 1 + nat.params) % T15;
      if (r.halt) this.halt(r.halt);
      this.noteRegs(regs, acBefore, mqBefore, irBefore);
      return { pc, word: this.core.read(pc), decoded: { op: nat.name, text: nat.name, meaning: nat.what }, regs, writes, halt: r.halt, note: r.note };
    }
    const w = this.core.read(pc);
    const d = decode704(w);
    const ea = this.effective(d);
    let next = (pc + 1) % T15;
    let halt: string | undefined;
    let note: string | undefined;
    const st = (addr: number, v: number) => {
      const before = this.core.read(addr);
      const after = this.core.write(addr, v, d.text);
      if (after !== before) writes.push({ memory: 'core', addr: this.core.wrap(addr), before, after });
    };
    const y = () => this.core.read(ea);
    const add = (s: number, m: number) => {
      const wasP = this.acM >= T35;
      let rs: number;
      let rm: number;
      if (this.acS === s) {
        rs = s;
        rm = this.acM + m;
      } else if (this.acM >= m) {
        rs = this.acS;
        rm = this.acM - m;
      } else {
        rs = s;
        rm = m - this.acM;
      }
      if (!wasP && rm >= T35) this.acOverflow = true;
      this.acS = rs;
      this.acM = rm % T37;
    };
    const o = d.o;
    if (!o) {
      halt = 'an order this model does not know';
      this.halt(`no order at ${pc.toString(8)}: the machine stops`);
      return { pc, word: w, decoded: d, regs, writes, halt, note: this.reason ?? undefined };
    }
    switch (o.name) {
      case 'HTR':
        this.halt(`halt and transfer: START goes on from ${ea.toString(8)}`);
        next = ea;
        halt = 'stop';
        break;
      case 'HPR':
        this.halt(`halt and proceed (${d.y.toString(8)})`);
        halt = 'stop';
        break;
      case 'NOP':
        break;
      case 'TRA':
        next = ea;
        break;
      case 'TZE':
        if (this.acM === 0) next = ea;
        break;
      case 'TNZ':
        if (this.acM !== 0) next = ea;
        break;
      case 'TPL':
        if (!this.acS) next = ea;
        break;
      case 'TMI':
        if (this.acS) next = ea;
        break;
      case 'TOV':
        if (this.acOverflow) {
          this.acOverflow = false;
          next = ea;
        }
        break;
      case 'TNO':
        if (!this.acOverflow) next = ea;
        else this.acOverflow = false;
        break;
      case 'TQO':
        if (this.mqOverflow) {
          this.mqOverflow = false;
          next = ea;
        }
        break;
      case 'TQP':
        if (!this.mqS) next = ea;
        break;
      case 'TLQ': {
        const mq = this.mqS ? -this.mqM : this.mqM;
        const ac = this.acS ? -this.acM : this.acM;
        if (mq < ac) next = ea;
        break;
      }
      case 'TSX':
        this.setIndex(d.tag, T15 - pc);
        next = d.y;
        break;
      case 'TXI':
        this.setIndex(d.tag, this.index(d.tag) + d.decr);
        next = d.y;
        break;
      case 'TIX':
        if (this.index(d.tag) > d.decr) {
          this.setIndex(d.tag, this.index(d.tag) - d.decr);
          next = d.y;
        }
        break;
      case 'TNX':
        if (this.index(d.tag) <= d.decr) next = d.y;
        else this.setIndex(d.tag, this.index(d.tag) - d.decr);
        break;
      case 'TXH':
        if (this.index(d.tag) > d.decr) next = d.y;
        break;
      case 'TXL':
        if (this.index(d.tag) <= d.decr) next = d.y;
        break;
      case 'CLA':
        this.setAc(y());
        break;
      case 'CLS': {
        const v = y();
        this.acS = signOf(v) ^ 1;
        this.acM = magOf(v);
        break;
      }
      case 'CAL':
        this.acS = 0;
        this.acM = magOf(y()) + signOf(y()) * T35;
        break;
      case 'ADD':
        add(signOf(y()), magOf(y()));
        break;
      case 'SUB':
        add(signOf(y()) ^ 1, magOf(y()));
        break;
      case 'ADM':
        add(0, magOf(y()));
        break;
      case 'SBM':
        add(1, magOf(y()));
        break;
      case 'LDQ':
        this.setMq(y());
        break;
      case 'STQ':
        st(ea, this.mqWord);
        break;
      case 'STO':
        st(ea, word(this.acS, this.acM % T35));
        break;
      case 'SLW':
        st(ea, this.acM % T36);
        break;
      case 'STA': {
        const old = y();
        st(ea, old - addrOf(old) + (this.acM % T15));
        break;
      }
      case 'STD': {
        const old = y();
        st(ea, old - decrOf(old) * T18 + (Math.floor(this.acM / T18) % T15) * T18);
        break;
      }
      case 'STP': {
        const old = y();
        st(ea, (old % 2 ** 33) + (Math.floor(this.acM / 2 ** 33) % 8) * 2 ** 33);
        break;
      }
      case 'SXD': {
        const old = this.core.read(d.y);
        const v = this.index(d.tag);
        const before = old;
        const after = old - decrOf(old) * T18 + v * T18;
        const stored = this.core.write(d.y, after, d.text);
        if (stored !== before) writes.push({ memory: 'core', addr: this.core.wrap(d.y), before, after: stored });
        break;
      }
      case 'LXA':
        this.setIndex(d.tag, addrOf(this.core.read(d.y)));
        break;
      case 'LXD':
        this.setIndex(d.tag, decrOf(this.core.read(d.y)));
        break;
      case 'PAX':
        this.setIndex(d.tag, this.acM % T15);
        break;
      case 'PDX':
        this.setIndex(d.tag, Math.floor(this.acM / T18) % T15);
        break;
      case 'PXD':
        this.acS = 0;
        this.acM = this.index(d.tag) * T18;
        break;
      case 'ORA': {
        const v = y();
        this.acM = or37(this.acM, (magOf(v) + signOf(v) * T35) % T36);
        break;
      }
      case 'ORS': {
        const v = y();
        const acw = this.acM % T36;
        st(ea, Number(BigInt(acw) | BigInt(v)));
        break;
      }
      case 'ANA': {
        const v = y();
        this.acM = Number(BigInt(this.acM % T36) & BigInt((magOf(v) + signOf(v) * T35) % T36));
        this.acS = 0;
        break;
      }
      case 'ANS': {
        const v = y();
        st(ea, Number(BigInt(this.acM % T36) & BigInt(v)));
        break;
      }
      case 'CAS': {
        const v = y();
        const yv = signOf(v) ? -magOf(v) - 0.5 * (magOf(v) === 0 ? 1 : 0) : magOf(v);
        const av = this.acS ? -this.acM - 0.5 * (this.acM === 0 ? 1 : 0) : this.acM;
        if (yv === av) next = (pc + 2) % T15;
        else if (yv > av) next = (pc + 3) % T15;
        break;
      }
      case 'MPY': {
        const p = BigInt(magOf(y())) * BigInt(this.mqM);
        const s = signOf(y()) ^ this.mqS;
        this.acM = Number(p >> 35n);
        this.mqM = Number(p & (B35 - 1n));
        this.acS = this.mqS = s;
        break;
      }
      case 'DVP':
      case 'DVH': {
        const v = magOf(y());
        if (v > this.acM) {
          const dvd = (BigInt(this.acM) << 35n) | BigInt(this.mqM);
          const q = dvd / BigInt(v);
          const r = dvd % BigInt(v);
          this.mqS = signOf(y()) ^ this.acS;
          this.mqM = Number(q);
          this.acM = Number(r);
        } else {
          this.divideCheck = true;
          note = 'divide check: the divisor is not larger than the AC';
        }
        break;
      }
      case 'FAD':
      case 'FSB':
      case 'UFA':
      case 'UFS': {
        const r = floatAdd(this.acS, this.acM, y(), o.name === 'FSB' || o.name === 'UFS', o.name === 'FAD' || o.name === 'FSB');
        this.acS = r.acS;
        this.acM = r.acM;
        this.mqS = r.mqS;
        this.mqM = r.mqM;
        if (r.acOv) this.acOverflow = true;
        if (r.mqOv) this.mqOverflow = true;
        break;
      }
      case 'FMP':
      case 'UFM': {
        const r = floatMultiply(this.mqS, this.mqM, y(), o.name === 'FMP');
        this.acS = r.acS;
        this.acM = r.acM;
        this.mqS = r.mqS;
        this.mqM = r.mqM;
        if (r.acOv) this.acOverflow = true;
        if (r.mqOv) this.mqOverflow = true;
        break;
      }
      case 'FDP':
      case 'FDH': {
        const r = floatDivide(this.acS, this.acM, y());
        if (!r) {
          this.divideCheck = true;
          note = 'divide check: the divisor is too small (or zero)';
          break;
        }
        this.acS = r.acS;
        this.acM = r.acM;
        this.mqS = r.mqS;
        this.mqM = r.mqM;
        if (r.acOv) this.acOverflow = true;
        if (r.mqOv) this.mqOverflow = true;
        break;
      }
      case 'ALS': {
        const n = d.y % 256;
        const low = BigInt(this.acM % T35);
        if (n && (low << BigInt(n)) >= B35) this.acOverflow = true;
        this.acM = Number((BigInt(this.acM) << BigInt(n)) & ((1n << 37n) - 1n));
        break;
      }
      case 'ARS':
        this.acM = Math.floor(this.acM / 2 ** (d.y % 256));
        break;
      case 'LLS': {
        const n = BigInt(d.y % 256);
        const all = (BigInt(this.acM) << 35n) | BigInt(this.mqM);
        const low70 = all & ((1n << 70n) - 1n);
        if (n && low70 << n >= 1n << 70n) this.acOverflow = true;
        const r = (all << n) & ((1n << 72n) - 1n);
        this.acM = Number(r >> 35n);
        this.mqM = Number(r & (B35 - 1n));
        this.acS = this.mqS;
        break;
      }
      case 'LRS': {
        const n = BigInt(d.y % 256);
        const all = (BigInt(this.acM) << 35n) | BigInt(this.mqM);
        const r = all >> n;
        this.acM = Number(r >> 35n);
        this.mqM = Number(r & (B35 - 1n));
        this.mqS = this.acS;
        break;
      }
      case 'LGL': {
        const n = BigInt(d.y % 256);
        const all = (BigInt(this.acM) << 36n) | (BigInt(this.mqS) << 35n) | BigInt(this.mqM);
        const r = (all << n) & ((1n << 73n) - 1n);
        if (n && ((all & ((1n << 71n) - 1n)) << n) >= 1n << 71n) this.acOverflow = true;
        this.acM = Number(r >> 36n);
        this.mqS = Number((r >> 35n) & 1n);
        this.mqM = Number(r & (B35 - 1n));
        break;
      }
      case 'RQL': {
        const n = (d.y % 256) % 36;
        const v = BigInt(this.mqWord);
        const r = ((v << BigInt(n)) | (v >> BigInt(36 - n))) & ((1n << 36n) - 1n);
        this.setMq(Number(r));
        break;
      }
      case 'CLM':
        this.acM = 0;
        break;
      case 'CHS':
        this.acS ^= 1;
        break;
      case 'SSP':
        this.acS = 0;
        break;
      case 'SSM':
        this.acS = 1;
        break;
      case 'COM':
        this.acM = T37 - 1 - this.acM;
        break;
    }
    this.ilc = next % T15;
    this.noteRegs(regs, acBefore, mqBefore, irBefore);
    return { pc, word: w, decoded: d, regs, writes, halt, note };
  }

  private noteRegs(regs: RegChange[], ac: number, mq: number, ir: number[]): void {
    const acNow = this.reg('AC');
    if (acNow !== ac) regs.push({ id: 'AC', before: ac, after: acNow });
    if (this.mqWord !== mq) regs.push({ id: 'MQ', before: mq, after: this.mqWord });
    ['A', 'B', 'C'].forEach((id, i) => {
      if (this.ir[i] !== ir[i]) regs.push({ id, before: ir[i], after: this.ir[i] });
    });
  }

  // --- the desk-check sheet -------------------------------------------------------------------------------
  paperColumns(): PaperColumn[] {
    return [
      { key: 'loc', label: 'location', hint: 'Where the instruction came from (octal)' },
      { key: 'order', label: 'instruction', hint: 'Operation, address (octal), tag, decrement' },
      { key: 'ac', label: 'AC', hint: 'Sign and 12 octal digits (bits 1–35); a Q or P bit shows as +Q / +P' },
      { key: 'mq', label: 'MQ', hint: 'Sign and 12 octal digits' },
      { key: 'ir', label: 'A B C', hint: 'The three index registers (octal)' },
      { key: 'mem', label: 'core changed', hint: 'Location ← word (octal)' },
      { key: 'note', label: 'note', predict: false },
    ];
  }

  paperRow(rec: CycleRecord): Record<string, PaperValue> {
    const w = rec.writes[rec.writes.length - 1];
    const pq = this.acM >= T36 ? ' Q' : this.acM >= T35 ? ' P' : '';
    return {
      loc: rec.pc.toString(8).padStart(5, '0'),
      order: rec.decoded.text,
      ac: octal704(word(this.acS, this.acM % T35)) + pq,
      mq: octal704(this.mqWord),
      ir: this.ir.map((x) => x.toString(8)).join(' '),
      mem: w ? `${w.addr.toString(8).padStart(5, '0')} ← ${octal12(w.after)}` : '',
      note: rec.note ?? '',
    };
  }
}

function or37(a: number, b: number): number {
  return Number(BigInt(a) | BigInt(b)) % T37;
}
