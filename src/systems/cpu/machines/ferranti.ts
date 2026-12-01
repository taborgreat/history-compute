/**
 * The Ferranti Mark 1 (1951): the Manchester design built and sold by
 * Ferranti. Its order code as Turing's Programmers' Handbook gives it.
 *
 *  - Words of 40 digits; instructions of 20 (a "line"), two to a word. The
 *    electronic store: 8 Williams tubes ("pages") of 64 lines each, shown on
 *    the monitor as 2 columns of 32 rows. A 40-digit number at s is lines s
 *    (less significant) and s+1.
 *  - Written in base 32 with the teleprinter's characters, least significant
 *    first: / E @ A : S I U ½ D R J N F C K T Z L W H Y P Q O B G " M X V £ are
 *    0 to 31 (they are ITA2's codes, read with the first unit lowest).
 *  - An instruction: address in digits 0–9, B-line in 10–12, a spare digit 13,
 *    function in 14–19, named by two characters ('/' or 'T', then the top five
 *    digits): 64 function codes, about 48 used.
 *  - The accumulator A holds 80 digits (L the lower 40, M the upper), the
 *    multiplicand register D 40. Eight B-lines (B0–B7, 20 digits) are added to
 *    each instruction before it is obeyed ("B-modification", the first index
 *    registers), except for a few B-exceptional orders.
 *  - Control C holds the line of the instruction last obeyed; a jump sets C to
 *    one less than the line to go to.
 *  - The drum: pages of 64 lines copied to or from a tube by a "magnetic
 *    instruction".
 *  - Timing in beats of 240 µs: arithmetic 5 beats (1.2 ms), multiplication 9
 *    (2.16 ms), the rest 4 (0.96 ms); /W and /@ 24; a page read from the drum
 *    183 beats, a page written 258.
 *
 * Sources: A. M. Turing, Programmers' Handbook for Manchester Electronic
 * Computer Mark II (1st ed., 1951; transcribed by R. S. Thau), and the 2nd
 * edition with R. A. Brooker (1952); the Manchester computer50 Mark 1 order
 * code summary; T. Kilburn, Nature 168, 95 (1951); S. H. Lavington's notes
 * for the Computer Conservation Society (2024).
 */
import { Emitter } from '../../../core/emitter';
import type { PaperColumn, PaperValue } from '../../../core/paper';
import type { Sim } from '../../../core/sim';
import type { Time } from '../../../core/time';
import { WordMemory } from '../memory';
import type { CycleRecord, Decoded, Executed, Machine, MemWrite, Phase, Preview, RegChange, RegisterSpec } from '../types';

/** Turing's base-32 digits, 0 to 31. */
export const B32 = '/E@A:SIU½DRJNFCKTZLWHYPQOBG"MXV£';
export const LINE_BITS = 20;
export const LINES_PER_PAGE = 64;
export const TUBES = 8;
export const STORE_LINES = TUBES * LINES_PER_PAGE;
/** Pages on the drum in this model (the full drum had 512; a quarter were in commission at first). */
export const DRUM_PAGES = 512;
export const BEAT_US: Time = 240;

const M20 = 0xfffff;
const MOD40 = 1n << 40n;
const MOD80 = 1n << 80n;

/** A 20-digit line as four base-32 characters, least significant first. */
export function lineChars(v: number): string {
  let s = '';
  for (let k = 0; k < 4; k++) s += B32[(v >>> (5 * k)) & 31];
  return s;
}

/** Four base-32 characters (least significant first) as a line. '½' may be written '¼', '£' '$', '/' '%'. */
export function charsLine(s: string): number {
  const t = s.replace(/¼/g, '½').replace(/\$/g, '£').replace(/%/g, '/');
  let v = 0;
  [...t].forEach((c, k) => {
    const d = B32.indexOf(c);
    if (d < 0) throw new Error(`'${c}' is not a base-32 digit`);
    v += d * 32 ** k;
  });
  return v;
}

/** The two-character name of a function code (0 → '//', 1 → 'T/', 2 → '/E', …). */
export function functionName(f: number): string {
  return (f & 1 ? 'T' : '/') + B32[(f >> 1) & 31];
}

export function functionCode(name: string): number {
  const n = name.replace(/¼/g, '½').replace(/\$/g, '£');
  const c1 = n[0] === 'T' ? 1 : n[0] === '/' ? 0 : -1;
  const c2 = B32.indexOf(n[1]);
  if (c1 < 0 || c2 < 0) throw new Error(`no function '${name}'`);
  return c1 + 2 * c2;
}

/** An instruction line: function, address, B-line. */
export function ferrantiWord(fn: string, addr = 0, b = 0): number {
  return ((addr & 1023) | ((b & 7) << 10) | (functionCode(fn) << 14)) >>> 0;
}

export interface FerrantiFields {
  addr: number;
  b: number;
  f: number;
  name: string;
}

export function ferrantiFields(word: number): FerrantiFields {
  const f = (word >>> 14) & 63;
  return { addr: word & 1023, b: (word >>> 10) & 7, f, name: functionName(f) };
}

/** B-exceptional orders are not B-modified: digits 14, 18 and 19 all 1 (TO TB TG T" TM TX TV T£). */
export function bExceptional(f: number): boolean {
  return (f & 1) === 1 && (f >> 4) === 3;
}

type Kind = 'arith' | 'mult' | 'other' | 'slow' | 'drum';

interface OrderDef {
  what: string;
  kind: Kind;
}

/** The orders this machine obeys (Turing 1951, Fig. E; Turing & Brooker 1952). */
export const FERRANTI_ORDERS: Readonly<Record<string, OrderDef>> = {
  'T/': { what: "A' = S (unsigned)", kind: 'arith' },
  'T½': { what: "A' = S (signed)", kind: 'arith' },
  TF: { what: "A' = −S", kind: 'arith' },
  'T:': { what: "A' = 0", kind: 'arith' },
  TA: { what: "S' = L, A' = 0", kind: 'arith' },
  '/S': { what: "S' = L", kind: 'arith' },
  '/E': { what: "S' = M", kind: 'arith' },
  '/A': { what: "S' = M, M' = 0", kind: 'arith' },
  '/U': { what: "S' = L, L' = M, M' = 0", kind: 'arith' },
  '/I': { what: 'swap L and M', kind: 'arith' },
  TI: { what: "A' = A + S (unsigned)", kind: 'arith' },
  TC: { what: "A' = A + S (signed)", kind: 'arith' },
  TN: { what: "A' = A − S (signed)", kind: 'arith' },
  '/J': { what: "M' = M + S", kind: 'arith' },
  '/C': { what: "D' = S (unsigned)", kind: 'arith' },
  '/K': { what: "D' = S (signed)", kind: 'arith' },
  '/N': { what: "A' = A + D·S (unsigned)", kind: 'mult' },
  '/F': { what: "A' = A + D·S (signed)", kind: 'mult' },
  '/½': { what: "A' = A − D·S (unsigned)", kind: 'mult' },
  '/D': { what: "A' = A − D·S (signed)", kind: 'mult' },
  TD: { what: "A' = A or S", kind: 'arith' },
  TR: { what: "A' = A and S", kind: 'arith' },
  TJ: { what: "A' = A not-equivalent S", kind: 'arith' },
  '/P': { what: "C' = s", kind: 'other' },
  '/Q': { what: "C' = C + s + 1", kind: 'other' },
  '/H': { what: "if A ≥ 0, C' = s", kind: 'other' },
  '/M': { what: "if A ≥ 0, C' = C + s + 1", kind: 'other' },
  '/T': { what: "if B ≥ 0, C' = s", kind: 'other' },
  '/O': { what: "if B ≥ 0, C' = C + s + 1", kind: 'other' },
  TT: { what: "B' = s", kind: 'other' },
  TO: { what: "B' = s (not B-modified)", kind: 'other' },
  TZ: { what: "s' = B", kind: 'other' },
  TB: { what: "s' = B (not B-modified)", kind: 'other' },
  TL: { what: "B' = B − s", kind: 'other' },
  TG: { what: "B' = B − s (not B-modified)", kind: 'other' },
  TW: { what: "B' = B − s (as TL)", kind: 'other' },
  'T"': { what: "B' = B − s (as TG)", kind: 'other' },
  '/:': { what: 'obey s as a magnetic instruction (drum transfer)', kind: 'drum' },
  '//': { what: 'obey the hand switches as a magnetic instruction', kind: 'drum' },
  '/V': { what: 'hoot: a pulse to the loudspeaker', kind: 'other' },
  '/W': { what: 'random digits into the lower 20 of A', kind: 'slow' },
  '/R': { what: "M' = M + the number of 1s in S (sideways add)", kind: 'arith' },
  '/@': { what: "M' = M + the place of the top 1 in S (standardise)", kind: 'slow' },
  '/Z': { what: "s' = the hand switches", kind: 'other' },
  '/L': { what: 'dummy stop (when its switch is set)', kind: 'other' },
  '/G': { what: 'dummy stop (when its switch is set)', kind: 'other' },
  'T£': { what: 'dummy: does nothing', kind: 'other' },
};

const BEATS: Record<Kind, number> = { arith: 5, mult: 9, other: 4, slow: 24, drum: 4 };
/** Drum page transfers, beats (Turing 1951: writing 258, reading and checking 183 each). */
export const DRUM_READ_BEATS = 183;
export const DRUM_WRITE_BEATS = 258;

export interface MagneticOrder {
  page: number;
  tube: number;
  write: boolean;
}

/** A magnetic instruction (Turing & Brooker 1952): track in digits 0–9, right half in 10, write in 13, tube in 16–19. */
export function magneticFields(v: number): MagneticOrder {
  const track = v & 1023;
  const right = (v >>> 10) & 1;
  return { page: (track * 2 + right) % DRUM_PAGES, tube: (v >>> 16) & 15, write: ((v >>> 13) & 1) === 1 };
}

export function magneticWord(m: { track: number; right?: boolean; write?: boolean; tube: number }): number {
  return ((m.track & 1023) | ((m.right ? 1 : 0) << 10) | ((m.write ? 1 : 0) << 13) | ((m.tube & 15) << 16)) >>> 0;
}

export function decodeFerranti(word: number): Decoded {
  const { addr, b, name } = ferrantiFields(word);
  const o = FERRANTI_ORDERS[name];
  const chars = lineChars(word);
  return {
    op: name,
    text: `${name} ${addr}${b ? ` (B${b})` : ''}`,
    original: chars,
    addr,
    meaning: o ? o.what.replace(/\bs\b/g, String(addr)) : 'not an order: the machine stops',
  };
}

export interface FerrantiOptions {
  /** Hand switches (20 digits). */
  hand?: number;
  /** The dummy-stop switches for /L and /G (on: they stop). */
  stopSwitches?: boolean;
}

export class FerrantiMk1 implements Machine {
  readonly name = 'Ferranti Mark 1, 1951';
  readonly paperTitle = 'The Ferranti Mark 1: one row per instruction';
  /** The electronic store: 8 tubes of 64 lines. */
  readonly store = new WordMemory('store', STORE_LINES, LINE_BITS);
  readonly bTube = new WordMemory('B-lines', 8, LINE_BITS);
  readonly memories = [this.store, this.bTube];
  readonly registers: RegisterSpec[] = [
    { id: 'A', label: 'Accumulator (M:L, 80 digits)', bits: 80 },
    { id: 'D', label: 'Multiplicand register D', bits: 40 },
    { id: 'C', label: 'Control C', bits: 10 },
    { id: 'Q', label: 'B sign flip-flop', bits: 1 },
  ];
  readonly changed = new Emitter<void>();
  /** Every hoot (time), for the loudspeaker. */
  readonly hooted = new Emitter<Time>();
  /** Drum pages (64 lines each), kept only when written. */
  readonly drum = new Map<number, number[]>();
  A = 0n;
  D = 0n;
  C = 1023;
  Q = 0;
  hand: number;
  stopSwitches: boolean;
  lastHoot: Time | null = null;
  private stopped = false;
  private reason: string | null = null;

  constructor(
    readonly sim: Sim,
    opts: FerrantiOptions = {},
  ) {
    this.hand = opts.hand ?? 0;
    this.stopSwitches = opts.stopSwitches ?? true;
  }

  get halted(): boolean {
    return this.stopped;
  }

  get haltReason(): string | null {
    return this.stopped ? this.reason : null;
  }

  reg(id: string): number | bigint {
    return id === 'A' ? this.A : id === 'D' ? this.D : id === 'C' ? this.C : id === 'Q' ? this.Q : 0;
  }

  get L(): bigint {
    return this.A % MOD40;
  }

  get M(): bigint {
    return this.A >> 40n;
  }

  /** A signed (the top digit of M is the sign). */
  get Asigned(): bigint {
    return BigInt.asIntN(80, this.A);
  }

  /** Start obeying at `line` (C is set one less). */
  startAt(line: number): void {
    this.C = (line - 1 + 1024) % 1024;
    this.stopped = false;
    this.reason = null;
    this.changed.emit();
  }

  resume(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.reason = null;
    this.changed.emit();
  }

  halt(reason = 'stopped'): void {
    this.stopped = true;
    this.reason = reason;
    this.changed.emit();
  }

  /** The 40-digit number at line s (s and the next line of the same page). */
  read40(s: number): bigint {
    const a = s % STORE_LINES;
    const next = (a & ~63) | ((a + 1) & 63);
    return BigInt(this.store.read(a)) + (BigInt(this.store.read(next)) << 20n);
  }

  private write40(s: number, v: bigint, by: string, writes: MemWrite[]): void {
    const a = s % STORE_LINES;
    const next = (a & ~63) | ((a + 1) & 63);
    const u = ((v % MOD40) + MOD40) % MOD40;
    this.writeLine(a, Number(u & 0xfffffn), by, writes);
    this.writeLine(next, Number(u >> 20n), by, writes);
  }

  private writeLine(a: number, v: number, by: string, writes: MemWrite[]): void {
    const before = this.store.read(a);
    const after = this.store.write(a, v, by);
    if (before !== after) writes.push({ memory: 'store', addr: a, before, after });
  }

  /** The instruction that will be obeyed from line C+1: the presumptive one, B-modified. */
  private actual(): { line: number; presumptive: number; word: number } {
    const line = (this.C + 1) % 1024;
    const presumptive = this.store.read(line % STORE_LINES);
    const f = (presumptive >>> 14) & 63;
    const b = (presumptive >>> 10) & 7;
    const word = bExceptional(f) ? presumptive : (presumptive + this.bTube.read(b)) & M20;
    return { line, presumptive, word };
  }

  private beatsFor(word: number): number {
    const { name, addr } = ferrantiFields(word);
    const o = FERRANTI_ORDERS[name];
    if (!o) return 4;
    if (o.kind === 'drum') {
      const m = magneticFields(name === '//' ? this.hand : this.store.read(addr % STORE_LINES));
      return m.write ? DRUM_WRITE_BEATS : DRUM_READ_BEATS;
    }
    return BEATS[o.kind];
  }

  preview(): Preview | null {
    if (this.stopped) return null;
    const { line, word } = this.actual();
    const decoded = decodeFerranti(word);
    const beats = this.beatsFor(word);
    const dur = beats * BEAT_US;
    const phases: Phase[] = [
      { name: 'fetch', kind: 'fetch', at: 0, dur: BEAT_US, addr: line, label: `line ${line} → the presumptive instruction` },
      { name: 'B-modify', kind: 'decode', at: BEAT_US, dur: BEAT_US, label: 'add the B-line' },
      { name: 'execute', kind: 'execute', at: 2 * BEAT_US, dur: dur - 2 * BEAT_US, addr: decoded.addr, label: decoded.meaning },
    ];
    return { pc: line, word, decoded, phases, duration: dur };
  }

  execute(): Executed {
    const regs: RegChange[] = [];
    const writes: MemWrite[] = [];
    const { line, word } = this.actual();
    const { addr, b, name } = ferrantiFields(word);
    const decoded = decodeFerranti(word);
    const A0 = this.A;
    const D0 = this.D;
    const C0 = this.C;
    this.C = line;
    const s = addr;
    const S = () => this.read40(s);
    const Ssigned = () => BigInt.asIntN(40, S());
    const sLine = () => this.store.read(s % STORE_LINES);
    let note: string | undefined;
    let halt: string | undefined;
    const setA = (v: bigint) => (this.A = ((v % MOD80) + MOD80) % MOD80);
    const setB = (k: number, v: number) => {
      const nv = this.bTube.write(k, v, decoded.text);
      this.Q = (nv >>> 19) & 1;
    };
    const jump = (to: number) => (this.C = to & 1023);
    switch (name) {
      case 'T/': setA(S()); break;
      case 'T½': setA(Ssigned()); break;
      case 'TF': setA(-Ssigned()); break;
      case 'T:': setA(0n); break;
      case 'TA': this.write40(s, this.L, decoded.text, writes); setA(0n); break;
      case '/S': this.write40(s, this.L, decoded.text, writes); break;
      case '/E': this.write40(s, this.M, decoded.text, writes); break;
      case '/A': this.write40(s, this.M, decoded.text, writes); setA(this.L); break;
      case '/U': this.write40(s, this.L, decoded.text, writes); setA(this.M); break;
      case '/I': setA((this.L << 40n) + this.M); break;
      case 'TI': setA(this.A + S()); break;
      case 'TC': setA(this.Asigned + Ssigned()); break;
      case 'TN': setA(this.Asigned - Ssigned()); break;
      case '/J': setA((((this.M + S()) % MOD40) << 40n) + this.L); break;
      case '/C': case '/K': this.D = S(); break;
      case '/N': setA(this.A + this.D * S()); break;
      case '/½': setA(this.A - this.D * S()); break;
      case '/F': setA(this.Asigned + BigInt.asIntN(40, this.D) * Ssigned()); break;
      case '/D': setA(this.Asigned - BigInt.asIntN(40, this.D) * Ssigned()); break;
      case 'TD': setA(this.A | BigInt.asUintN(80, Ssigned())); break;
      case 'TR': setA(this.A & BigInt.asUintN(80, Ssigned())); break;
      case 'TJ': setA(this.A ^ BigInt.asUintN(80, Ssigned())); break;
      case '/P': jump(sLine()); break;
      case '/Q': jump(this.C + sLine() + 1); break;
      case '/H': if (this.Asigned >= 0n) jump(sLine()); break;
      case '/M': if (this.Asigned >= 0n) jump(this.C + sLine() + 1); break;
      case '/T': if (this.Q === 0) jump(sLine()); break;
      case '/O': if (this.Q === 0) jump(this.C + sLine() + 1); break;
      case 'TT': case 'TO': setB(b, sLine()); break;
      case 'TZ': case 'TB': this.writeLine(s % STORE_LINES, this.bTube.read(b), decoded.text, writes); break;
      case 'TL': case 'TG': case 'TW': case 'T"': setB(b, (this.bTube.read(b) - sLine()) & M20); break;
      case '/:': case '//': {
        const m = magneticFields(name === '//' ? this.hand : sLine());
        note = this.magnetic(m, writes);
        break;
      }
      case '/V':
        this.lastHoot = this.sim.now;
        this.hooted.emit(this.sim.now);
        note = 'hoot';
        break;
      case '/W': {
        const r = BigInt(Math.floor(this.sim.rng.next() * 0x100000));
        setA((this.A & ~0xfffffn) | r);
        break;
      }
      case '/R': {
        let v = S();
        let n = 0n;
        while (v) {
          n += v & 1n;
          v >>= 1n;
        }
        setA((((this.M + n) % MOD40) << 40n) + this.L);
        break;
      }
      case '/@': {
        const v = S();
        const top = v === 0n ? 0 : v.toString(2).length - 1;
        setA((((this.M + BigInt(top)) % MOD40) << 40n) + this.L);
        break;
      }
      case '/Z': this.writeLine(s % STORE_LINES, this.hand, decoded.text, writes); break;
      case '/L': case '/G':
        if (this.stopSwitches) {
          this.stopped = true;
          this.reason = `dummy stop ${name}`;
          halt = 'stop';
          note = `${name}: dummy stop`;
        }
        break;
      case 'T£': break;
      default:
        this.stopped = true;
        this.reason = `${name} is not an order`;
        halt = 'unassigned order';
        note = this.reason;
    }
    if (this.A !== A0) regs.push({ id: 'A', before: A0, after: this.A });
    if (this.D !== D0) regs.push({ id: 'D', before: D0, after: this.D });
    if (this.C !== C0) regs.push({ id: 'C', before: C0, after: this.C });
    return { pc: line, word, decoded, regs, writes, halt, note };
  }

  /** A drum transfer: a page between the drum and a tube. */
  private magnetic(m: MagneticOrder, writes: MemWrite[]): string {
    if (m.tube >= TUBES) return `tube ${m.tube} is not fitted`;
    const base = m.tube * LINES_PER_PAGE;
    if (m.write) {
      const page = Array.from({ length: LINES_PER_PAGE }, (_, i) => this.store.read(base + i));
      this.drum.set(m.page, page);
      return `tube ${m.tube} written to drum page ${m.page}`;
    }
    const page = this.drum.get(m.page) ?? new Array<number>(LINES_PER_PAGE).fill(0);
    page.forEach((v, i) => this.writeLine(base + i, v, 'drum', writes));
    return `drum page ${m.page} read into tube ${m.tube}`;
  }

  // --- the Paper sheet ----------------------------------------------------------------------------
  paperColumns(): PaperColumn[] {
    return [
      { key: 'c', label: 'C', hint: 'The line the instruction came from' },
      { key: 'instr', label: 'instruction', hint: 'Its four base-32 characters, least significant first (after B-modification)' },
      { key: 'order', label: 'order', hint: 'Function, address and B-line' },
      { key: 'a', label: 'A (M:L)', hint: 'The accumulator, signed' },
      { key: 'mem', label: 'store changed', hint: 'A line written: line ← its four characters' },
      { key: 'note', label: 'note', predict: false },
    ];
  }

  paperRow(rec: CycleRecord): Record<string, PaperValue> {
    const w = rec.writes[rec.writes.length - 1];
    return {
      c: rec.pc,
      instr: lineChars(rec.word),
      order: rec.decoded.text,
      a: this.Asigned.toString(),
      mem: w ? `${w.addr} ← ${lineChars(w.after)}${rec.writes.length > 1 ? ` (+${rec.writes.length - 1})` : ''}` : '',
      note: rec.note ?? '',
    };
  }
}

/** A tiny listing helper: [line, function, address, b?] into the store. */
export function loadFerranti(m: FerrantiMk1, lines: readonly (readonly [number, string, number, number?])[]): void {
  for (const [line, fn, addr, b] of lines) m.store.write(line, ferrantiWord(fn, addr, b ?? 0), 'load');
}

/** The hoot loop of Turing's handbook: /V then a jump back; 8 beats a pulse, 1.92 ms, 521 cycles a second. */
export function loadHootLoop(m: FerrantiMk1, at = 2): void {
  m.store.write(at, ferrantiWord('/V', 0), 'load');
  m.store.write(at + 1, ferrantiWord('/P', at + 4), 'load');
  m.store.write(at + 4, at - 1, 'load'); // control transfer number: one less than the line to jump to
}
