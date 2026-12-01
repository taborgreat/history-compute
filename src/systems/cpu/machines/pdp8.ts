/**
 * The DEC PDP-8 (1965), the first mass-produced minicomputer, as DEC's 1966
 * Users Handbook (F-85) and the 1965 pocket reference card describe it.
 *
 *  - Core memory: 4096 words of 12 bits, in 32 pages of 128 words. Bit 0 is
 *    the most significant (DEC numbered bits from the left), so a word is
 *    four octal digits.
 *  - The registers: the accumulator AC (12) and the link L (1), the program
 *    counter PC, the memory address register MA and memory buffer MB, the
 *    3-bit instruction register IR, and the major state: FETCH, DEFER or
 *    EXECUTE. Every one is shown in lamps on the console.
 *  - An instruction: operation in bits 0–2. 0 AND, 1 TAD, 2 ISZ, 3 DCA,
 *    4 JMS, 5 JMP reference memory: bit 3 indirect (I), bit 4 the current
 *    page (1) or page 0 (0), bits 5–11 the word in that page. Locations
 *    0010–0017 addressed indirectly are auto-index registers: read,
 *    incremented, written back, then used. 6 IOT talks to a device (bits 3–8
 *    the device, bits 11, 10, 9 the IOP 1, 2, 4 pulses, a microsecond apart).
 *    7 OPR is microcoded: group 1 (bit 3 = 0) clears, complements, increments
 *    and rotates; group 2 (bit 3 = 1) skips on the AC and L, clears, ORs in
 *    the switch register, halts.
 *  - The machine works in memory cycles of 1.5 µs. A memory reference
 *    instruction takes a FETCH and an EXECUTE cycle (3.0 µs), and a DEFER
 *    cycle between them if indirect (4.5 µs); JMP needs no EXECUTE (1.5 µs,
 *    3.0 indirect); OPR is one FETCH (1.5 µs). An IOT's FETCH cycle is held
 *    up by the PAUSE flip-flop while the IOP generator makes its pulses: 3.75
 *    µs (ION and IOF don't use it: 1.5 µs).
 *  - This model runs one CYCLE per step (the runner's "instruction" is a
 *    memory cycle), so the STOP key and the SINGLE STEP switch stop at the
 *    end of a cycle, as on the machine, and the lamps show MA, MB and the
 *    major state cycle by cycle. It tells the runner which cycles end an
 *    instruction (`endsInstruction`: one Paper row per instruction) and which
 *    go on with one (`continues`: no breakpoint stop on DEFER or EXECUTE).
 *  - The Teletype Model 33 ASR is device 03 (keyboard/reader: KSF KCC KRS
 *    KRB) and 04 (teleprinter/punch: TSF TCF TPC TLS). Its code is ASCII
 *    with the eighth bit always 1 ("ASCII + 200 octal"). Its reader at START
 *    is "operated under program control" (F-85, Table 4): as a character
 *    starts into the TTI the control lets the tape stop after it, and KCC or
 *    KRB (the IOP 2 that clears the flag) "enables advance of the tape feed
 *    mechanism": `port.readerAdvance()` on the Model 33 with readerControl 'host'.
 *  - The program interrupt: with ION given (it takes effect after the next
 *    instruction) a raised device flag interrupts: the PC is stored in
 *    location 0 and the next instruction is taken from location 1, "similar
 *    to a JMS to location 0".
 *  - The console: the switch register (12), LOAD ADDRESS, DEPOSIT (lifted),
 *    EXAMINE, START, CONTINUE, STOP, SINGLE STEP and SINGLE INSTRUCTION.
 *    See Pdp8Console below.
 *
 * Sources: DEC, PDP-8 Users Handbook F-85 (1966): Table 3 "Operator console
 * controls and indicators", the instruction pages (execution times, event
 * times), "Teletype and Control", "Program Interrupt", "Operating
 * Procedures"; DEC, PDP-8 pocket reference card F-86 (5/65), transcribed by
 * D. W. Jones; DEC, PDP-8 brochure F-81 (1965); DEC-08-LRAA, the RIM loader.
 */
import type { Unit } from '../../../contracts/thread';
import { Emitter } from '../../../core/emitter';
import type { PaperColumn, PaperValue } from '../../../core/paper';
import type { Sim } from '../../../core/sim';
import { ms, type Time } from '../../../core/time';
import { PaperTape } from '../../../parts/paper-tape/model';
import type { TerminalPort } from '../../terminal/line';
import { WordMemory } from '../memory';
import type { CpuRunner } from '../runner';
import { SwitchRegister } from '../switches';
import type { CycleRecord, Decoded, Executed, Machine, MemWrite, Phase, Preview, RegChange, RegisterSpec } from '../types';

export const PDP8_WORDS = 4096;
export const PDP8_BITS = 12;
/** The core memory cycle (Users Handbook 1966: "Execution Time: 1.5 microseconds"). */
export const PDP8_CYCLE_US: Time = 1.5;
/** An IOT that uses the IOP generator: its FETCH cycle held by PAUSE (3.75 µs, F-85 "Teletype and Control"). */
export const PDP8_IOT_US: Time = 3.75;
/** One character on the Teletype line: 11 units at 110 baud (used when no Teletype is attached). */
export const TELETYPE_CHAR_US: Time = 1e6 / 10;
/** The auto-index registers: 0010–0017 addressed indirectly. */
export const AUTO_INDEX_FIRST = 0o10;
export const AUTO_INDEX_LAST = 0o17;

export const MRI = ['AND', 'TAD', 'ISZ', 'DCA', 'JMS', 'JMP'] as const;
export const PDP8_OPS = ['AND', 'TAD', 'ISZ', 'DCA', 'JMS', 'JMP', 'IOT', 'OPR'] as const;
export type Pdp8Op = (typeof PDP8_OPS)[number];
export type MajorState = 'F' | 'D' | 'E';
export const STATE_NAMES: Record<MajorState, string> = { F: 'FETCH', D: 'DEFER', E: 'EXECUTE' };

const M12 = 0o7777;

/** A number as octal, padded (DEC wrote every word as four octal digits). */
export function oct(n: number, digits = 4): string {
  return (n >>> 0).toString(8).padStart(digits, '0');
}

/** The direct address of a memory reference instruction at `at`: the instruction's own page (bit 4 = 1) or page 0. */
export function pageAddress(word: number, at: number): number {
  return (word & 0o200 ? at & 0o7600 : 0) | (word & 0o177);
}

// ---- naming instructions (PAL's mnemonics) -------------------------------------------------------------------

/** The IOTs of the basic PDP-8 (interrupt, and the Teletype's two device selectors 03 and 04). */
export const PDP8_IOTS: Readonly<Record<number, { name: string; meaning: string }>> = {
  0o6001: { name: 'ION', meaning: 'turn the interrupt on (after the next instruction)' },
  0o6002: { name: 'IOF', meaning: 'turn the interrupt off' },
  0o6031: { name: 'KSF', meaning: 'skip if the keyboard/reader flag is 1' },
  0o6032: { name: 'KCC', meaning: 'clear the AC and the keyboard/reader flag (and let the reader feed the next row)' },
  0o6034: { name: 'KRS', meaning: 'OR the keyboard buffer into AC 4–11 (static: nothing cleared)' },
  0o6036: { name: 'KRB', meaning: 'clear the AC and the flag, read the keyboard buffer into AC 4–11 (and let the reader feed the next row)' },
  0o6041: { name: 'TSF', meaning: 'skip if the teleprinter/punch flag is 1' },
  0o6042: { name: 'TCF', meaning: 'clear the teleprinter/punch flag' },
  0o6044: { name: 'TPC', meaning: 'load AC 4–11 into the teleprinter buffer, and print/punch it' },
  0o6046: { name: 'TLS', meaning: 'clear the teleprinter flag, load AC 4–11 into its buffer, print/punch it' },
};

/** Mnemonics PAL knows, with their values (the basic PDP-8's; EAE and options are not fitted). */
export const PDP8_SYMBOLS: Readonly<Record<string, number>> = {
  AND: 0o0000, TAD: 0o1000, ISZ: 0o2000, DCA: 0o3000, JMS: 0o4000, JMP: 0o5000, IOT: 0o6000, OPR: 0o7000,
  NOP: 0o7000, IAC: 0o7001, RAL: 0o7004, RTL: 0o7006, RAR: 0o7010, RTR: 0o7012, CML: 0o7020, CMA: 0o7040, CIA: 0o7041,
  CLL: 0o7100, STL: 0o7120, CLA: 0o7200, GLK: 0o7204, STA: 0o7240,
  HLT: 0o7402, OSR: 0o7404, SKP: 0o7410, SNL: 0o7420, SZL: 0o7430, SZA: 0o7440, SNA: 0o7450, SMA: 0o7500, SPA: 0o7510, LAS: 0o7604,
  ION: 0o6001, IOF: 0o6002, KSF: 0o6031, KCC: 0o6032, KRS: 0o6034, KRB: 0o6036, TSF: 0o6041, TCF: 0o6042, TPC: 0o6044, TLS: 0o6046,
};

const G1_SPECIAL: Readonly<Record<number, string>> = {
  0o7000: 'NOP',
  0o7041: 'CIA',
  0o7240: 'STA',
  0o7120: 'STL',
  0o7204: 'GLK',
};

/** A group 1 operate word as PAL would write it ('CLA CLL', 'CIA', 'CLL RTL'). */
function group1Name(w: number): string {
  if (G1_SPECIAL[w]) return G1_SPECIAL[w];
  const n: string[] = [];
  if (w & 0o200) n.push('CLA');
  if (w & 0o100) n.push('CLL');
  if (w & 0o040) n.push('CMA');
  if (w & 0o020) n.push('CML');
  if (w & 0o001) n.push('IAC');
  const two = (w & 0o002) !== 0;
  if (w & 0o010) n.push(two ? 'RTR' : 'RAR');
  if (w & 0o004) n.push(two ? 'RTL' : 'RAL');
  if (two && !(w & 0o014)) n.push('(bit 10)');
  return n.length ? n.join(' ') : 'NOP';
}

/** A group 2 operate word as PAL would write it ('SZA CLA', 'SKP', 'LAS', 'HLT'). */
function group2Name(w: number): string {
  if (w === 0o7604) return 'LAS';
  const rev = (w & 0o010) !== 0;
  const n: string[] = [];
  if (w & 0o100) n.push(rev ? 'SPA' : 'SMA');
  if (w & 0o040) n.push(rev ? 'SNA' : 'SZA');
  if (w & 0o020) n.push(rev ? 'SZL' : 'SNL');
  if (rev && !(w & 0o160)) n.push('SKP');
  if (w & 0o200) n.push('CLA');
  if (w & 0o004) n.push('OSR');
  if (w & 0o002) n.push('HLT');
  return n.length ? n.join(' ') : 'NOP';
}

function oprName(w: number): string {
  if (!(w & 0o400)) return group1Name(w);
  if (!(w & 0o001)) return group2Name(w);
  return `${oct(w)} (group 3: the extended arithmetic element, not fitted)`;
}

function oprMeaning(w: number): string {
  if (!(w & 0o400)) {
    const parts: string[] = [];
    if (w & 0o200) parts.push('AC ← 0');
    if (w & 0o100) parts.push('L ← 0');
    if (w & 0o040) parts.push('AC ← ¬AC');
    if (w & 0o020) parts.push('L ← ¬L');
    if (w & 0o001) parts.push('AC ← AC + 1');
    const two = (w & 0o002) !== 0;
    if (w & 0o010) parts.push(`rotate L,AC right ${two ? 'two' : 'one'}`);
    if (w & 0o004) parts.push(`rotate L,AC left ${two ? 'two' : 'one'}`);
    let m = parts.length ? parts.join('; ') : 'nothing: a 1.5 µs delay';
    if (w & 0o001 && w & 0o016) m += ' (IAC with a rotate is not allowed on the PDP-8: both act at event time 2)';
    return m;
  }
  if (w & 0o001) return 'an EAE instruction (option not fitted)';
  const parts: string[] = [];
  const rev = (w & 0o010) !== 0;
  const conds: string[] = [];
  if (w & 0o100) conds.push(rev ? 'AC ≥ 0' : 'AC < 0');
  if (w & 0o040) conds.push(rev ? 'AC ≠ 0' : 'AC = 0');
  if (w & 0o020) conds.push(rev ? 'L = 0' : 'L = 1');
  if (conds.length) parts.push(`skip if ${conds.join(rev ? ' and ' : ' or ')}`);
  else if (rev) parts.push('skip');
  if (w & 0o200) parts.push('AC ← 0');
  if (w & 0o004) parts.push('AC ← AC ∨ SR');
  if (w & 0o002) parts.push('halt');
  return parts.length ? parts.join('; ') : 'nothing';
}

/** Decode a word as the instruction at `at` (addresses shown in octal, page bits resolved). */
export function decodePdp8(word: number, at = 0): Decoded {
  const w = word & M12;
  const op = PDP8_OPS[w >> 9];
  if (w >> 9 <= 5) {
    const ind = (w & 0o400) !== 0;
    const y = pageAddress(w, at);
    const auto = ind && y >= AUTO_INDEX_FIRST && y <= AUTO_INDEX_LAST;
    const Y = ind ? (auto ? `[${oct(y)}]+1` : `[${oct(y)}]`) : oct(y);
    const meaning = {
      AND: `AC ← AC ∧ [${Y}]`,
      TAD: `L,AC ← L,AC + [${Y}]`,
      ISZ: `[${Y}] ← [${Y}] + 1; skip if 0`,
      DCA: `[${Y}] ← AC; AC ← 0`,
      JMS: `[${Y}] ← PC; PC ← ${Y} + 1`,
      JMP: `PC ← ${Y}`,
    }[op as (typeof MRI)[number]];
    const text = `${op}${ind ? ' I' : ''} ${oct(y)}`;
    return { op, text, original: oct(w), addr: y, meaning: auto ? `${meaning} (auto-index: [${oct(y)}] goes up by 1 first)` : meaning };
  }
  if (op === 'IOT') {
    const known = PDP8_IOTS[w];
    if (known) return { op, text: known.name, original: oct(w), meaning: known.meaning };
    const dev = (w >> 3) & 0o77;
    const p = [w & 1 ? 'IOP1' : '', w & 2 ? 'IOP2' : '', w & 4 ? 'IOP4' : ''].filter(Boolean).join(' ');
    return { op, text: `IOT ${oct(w)}`, original: oct(w), meaning: `device ${oct(dev, 2)}${p ? `, ${p}` : ''}${dev === 3 || dev === 4 || dev === 0 ? '' : ' (no such device on this machine)'}` };
  }
  return { op, text: oprName(w), original: oct(w), meaning: oprMeaning(w) };
}

/** How many cycles an instruction takes, and its time (µs). */
export function instructionTime(word: number): { cycles: number; us: Time } {
  const op = (word & M12) >> 9;
  const ind = (word & 0o400) !== 0;
  if (op <= 4) return { cycles: ind ? 3 : 2, us: (ind ? 3 : 2) * PDP8_CYCLE_US };
  if (op === 5) return { cycles: ind ? 2 : 1, us: (ind ? 2 : 1) * PDP8_CYCLE_US };
  if (op === 6) return { cycles: 1, us: usesIop(word) ? PDP8_IOT_US : PDP8_CYCLE_US };
  return { cycles: 1, us: PDP8_CYCLE_US };
}

/** ION and IOF are handled in the processor and don't start the IOP generator. */
function usesIop(word: number): boolean {
  return ((word >> 3) & 0o77) !== 0;
}

// ---- the machine ------------------------------------------------------------------------------------------------

export interface Pdp8Options {
  /** Words of core fitted (default 4096). */
  words?: number;
  /** Run a two-instruction wait loop (KSF or TSF, JMP .-1) as one step up to the next event (default true). */
  fastIdle?: boolean;
  /** The longest stretch of wait loops taken as one step, µs (default 2 ms). */
  idleSliceUs?: Time;
}

/** What the lamps show at a moment (the in-flight wait loop taken into account). */
export interface Pdp8Lamps {
  PC: number;
  MA: number;
  MB: number;
  AC: number;
  L: number;
  IR: number;
  state: MajorState;
  run: boolean;
  ion: boolean;
  pause: boolean;
  /** The data and instruction field (0 on a 4K machine with no memory extension). */
  DF: number;
  IF: number;
}

/** A completed instruction, for the Paper sheet and the views. */
export interface Pdp8Instruction {
  at: number;
  word: number;
  decoded: Decoded;
  /** Cycles it took (FETCH, DEFER, EXECUTE), and µs. */
  cycles: MajorState[];
  t0: Time;
  t1: Time;
  /** Every word its cycles wrote, in order (a DEFER's auto-index, then an EXECUTE's DCA, ISZ or JMS). */
  writes: MemWrite[];
  /** I/O and other notes from all its cycles ('sends 310 (H) to the teleprinter', a DEFER's auto-index). */
  note?: string;
  skipped: boolean;
  /** A run of wait loops taken as one step: how many times round. */
  loops?: number;
  /** The program interrupt (a forced JMS 0). */
  interrupt?: boolean;
}

/** A run of wait loops taken as one step (KSF or TSF, JMP back), planned by preview(). */
export interface IdlePlan {
  t0: Time;
  loops: number;
  /** Address of the skip IOT; the JMP is at the next word. */
  at: number;
  skipWord: number;
  jmpWord: number;
  flag: 'keyboard' | 'teleprinter';
}

/** The PDP-8's preview: a run of wait loops carries its plan, which the runner hands back to execute(). */
export interface Pdp8Preview extends Preview {
  idle?: IdlePlan;
}

/**
 * The PDP-8. Cycle-level: `preview()` and `execute()` take one memory cycle
 * (FETCH, DEFER, EXECUTE, or the interrupt's forced JMS 0), so the runner's
 * "instruction" is a cycle. `instructions` counts whole instructions, and
 * `completed` fires as each one ends.
 */
export class Pdp8 implements Machine {
  readonly name = 'PDP-8 (1965)';
  readonly paperTitle = 'PDP-8: one row per instruction';
  readonly core: WordMemory;
  readonly memories: WordMemory[];
  readonly registers: RegisterSpec[] = [
    { id: 'PC', label: 'Program counter', bits: 12 },
    { id: 'MA', label: 'Memory address', bits: 12 },
    { id: 'MB', label: 'Memory buffer', bits: 12 },
    { id: 'L', label: 'Link', bits: 1 },
    { id: 'AC', label: 'Accumulator', bits: 12 },
    { id: 'IR', label: 'Instruction register (the operation)', bits: 3 },
  ];
  readonly changed = new Emitter<void>();
  /** Fires as each whole instruction completes. */
  readonly completed = new Emitter<Pdp8Instruction>();
  /** The console's switch register: 12 toggles, bit 0 the most significant (the framework's SwitchRegister: bit k there is 2^k). */
  readonly sr = new SwitchRegister(12);

  AC = 0;
  L = 0;
  PC = 0;
  MA = 0;
  MB = 0;
  /** The operation code (0–7) of the instruction under way. */
  IR = 0;
  /** The major state of the NEXT cycle (while stopped, what CONTINUE will do). */
  state: MajorState = 'F';
  /** The RUN flip-flop. */
  run = false;
  /** INT. ENABLE. */
  IE = false;
  /** ION's delay: the interrupt is enabled when this reaches 0 (counted in completed instructions). */
  private ionCountdown = 0;

  // the instruction under way
  inst = 0;
  instAddr = 0;
  /** The effective address being worked on (the pointer in DEFER, the operand in EXECUTE). */
  ea = 0;

  // the console switches that act on the run
  singleStep = false;
  singleInst = false;
  /** STOP pressed: RUN is cleared at the end of the cycle in progress. */
  stopPending = false;
  private reason: string | null = 'not started';

  // the Teletype control: TTI (keyboard/reader, device 03) and TTO (teleprinter/punch, device 04)
  /** The keyboard buffer: the last 8-bit character assembled from the line. */
  tti = 0;
  kbFlag = false;
  /** The teleprinter buffer. */
  tto = 0;
  ttFlag = false;
  /** A character is going out to the Teletype. */
  ttoBusy = false;
  private port: TerminalPort | null = null;
  private portOffs: (() => void)[] = [];
  /** Fires when a flag changes (for the Wire lens). */
  readonly flags = new Emitter<{ kb: boolean; tt: boolean; t: Time }>();
  /** Every character sent to the Teletype (TLS/TPC), and every one read (KRB/KRS). */
  readonly io = new Emitter<{ dir: 'out' | 'in'; byte: number; t: Time; op: string }>();

  /** Memory cycles and whole instructions since power on. */
  cycles = 0;
  instructions = 0;
  /** Run two-instruction wait loops as one step (exact: the same loops, time and registers). */
  fastIdle: boolean;
  readonly idleSliceUs: Time;
  /** The instruction under way, as it is being worked through. */
  private cur: { t0: Time; cycles: MajorState[]; writes: MemWrite[]; notes: string[]; skipped: boolean; interrupt: boolean } | null = null;
  /** The last cycle completed: its state and whether it ended an instruction (for the views). */
  lastCycle: { state: MajorState | 'INT'; ended: boolean; t: Time } | null = null;
  /** The last whole instruction completed (its Paper row is written from it). */
  lastInstruction: Pdp8Instruction | null = null;

  constructor(
    readonly sim: Sim,
    opts: Pdp8Options = {},
  ) {
    this.core = new WordMemory('core', PDP8_WORDS, PDP8_BITS);
    this.core.installed = opts.words ?? PDP8_WORDS;
    this.memories = [this.core];
    this.fastIdle = opts.fastIdle ?? true;
    this.idleSliceUs = opts.idleSliceUs ?? ms(2);
    this.sr.changed.on(() => this.changed.emit());
  }

  // ---- the Machine interface ---------------------------------------------------------------------------------------

  get halted(): boolean {
    return !this.run;
  }

  get haltReason(): string | null {
    return this.run ? null : this.reason;
  }

  reg(id: string): number {
    switch (id) {
      case 'PC':
        return this.PC;
      case 'MA':
        return this.MA;
      case 'MB':
        return this.MB;
      case 'L':
        return this.L;
      case 'AC':
        return this.AC;
      case 'IR':
        return this.IR;
      default:
        return 0;
    }
  }

  /** CONTINUE: set RUN and go on in the state the lamps show. */
  resume(): void {
    if (this.run) return;
    this.run = true;
    this.reason = null;
    this.changed.emit();
  }

  /** The switch register as a 12-bit word (switch 0, the leftmost, is the most significant bit). */
  get switches(): number {
    return this.sr.value;
  }

  // ---- the Teletype --------------------------------------------------------------------------------------------------

  /** Connect the Teletype's line (a TerminalPort: the computer's end of the current loops). */
  attachTeletype(port: TerminalPort): void {
    for (const off of this.portOffs) off();
    this.port = port;
    this.portOffs = [
      port.received.on((c) => {
        // the TTI shift register has assembled a character: the keyboard flag rises
        this.tti = c.byte & 0xff;
        this.setFlags(true, this.ttFlag);
      }),
      port.sentByte.on(() => {
        // the last unit has gone to the teleprinter: the TTO is free again
        this.ttoBusy = false;
        this.setFlags(this.kbFlag, true);
      }),
    ];
  }

  private setFlags(kb: boolean, tt: boolean): void {
    if (kb === this.kbFlag && tt === this.ttFlag) return;
    this.kbFlag = kb;
    this.ttFlag = tt;
    this.flags.emit({ kb, tt, t: this.sim.now });
    this.changed.emit();
  }

  /** An interrupt is wanted before the next FETCH. */
  get interruptPending(): boolean {
    return this.IE && (this.kbFlag || this.ttFlag);
  }

  // ---- the console's operations (the keys; see Pdp8Console for when they work) -------------------------------------

  /** LOAD ADDRESS: SR → PC. */
  loadAddress(): void {
    this.PC = this.switches;
    this.changed.emit();
  }

  /** DEPOSIT (lifted): SR → MB and core at PC (a forced DCA in the EXECUTE state); PC + 1. */
  deposit(by = 'switches'): void {
    this.MA = this.PC;
    this.MB = this.switches;
    this.IR = 3;
    this.core.write(this.MA, this.MB, by);
    this.PC = (this.PC + 1) & M12;
    this.state = 'F';
    this.changed.emit();
  }

  /** EXAMINE: core at PC → MB and AC (the AC cleared and a forced TAD); PC + 1. */
  examine(): void {
    this.MA = this.PC;
    this.MB = this.core.read(this.MA);
    this.AC = this.MB;
    this.IR = 1;
    this.PC = (this.PC + 1) & M12;
    this.state = 'F';
    this.changed.emit();
  }

  /** START: the interrupt off; AC, L, MB and IR cleared; FETCH; PC → MA; RUN. */
  startKey(): void {
    this.IE = false;
    this.ionCountdown = 0;
    this.AC = 0;
    this.L = 0;
    this.MB = 0;
    this.IR = 0;
    this.state = 'F';
    this.MA = this.PC;
    this.stopPending = false;
    this.cur = null;
    this.run = true;
    this.reason = null;
    this.changed.emit();
  }

  /** STOP: RUN is cleared at the end of the cycle in progress (or now, if none is). */
  stopKey(cycleInFlight: boolean): void {
    if (!this.run) return;
    if (cycleInFlight) this.stopPending = true;
    else {
      this.run = false;
      this.reason = 'STOP';
      this.changed.emit();
    }
  }

  /**
   * The lamps at sim time t. With the cycle in flight given (the runner's
   * `current`): inside a run of wait loops, the instruction under way at t;
   * PAUSE lights while an IOT's pulses are being made.
   */
  lampsAt(t: Time = this.sim.now, inFlight?: { t0: Time; t1: Time; preview: Preview } | null): Pdp8Lamps {
    const base: Pdp8Lamps = { PC: this.PC, MA: this.MA, MB: this.MB, AC: this.AC, L: this.L, IR: this.IR, state: this.state, run: this.run, ion: this.IE, pause: false, DF: 0, IF: 0 };
    const p = (inFlight?.preview as Pdp8Preview | undefined)?.idle;
    const loopUs = PDP8_IOT_US + PDP8_CYCLE_US;
    if (p && this.run && t >= p.t0 && t < p.t0 + p.loops * loopUs) {
      const into = (t - p.t0) % loopUs;
      if (into < PDP8_IOT_US) return { ...base, PC: (p.at + 1) & M12, MA: p.at, MB: p.skipWord, IR: 6, state: 'F', pause: into > 0.75 };
      return { ...base, PC: p.at, MA: (p.at + 1) & M12, MB: p.jmpWord, IR: 5, state: 'F' };
    }
    if (inFlight && inFlight.preview.word >> 9 === 6 && this.state === 'F' && usesIop(inFlight.preview.word)) {
      const dt = t - inFlight.t0;
      base.pause = dt > 0.75 && dt < inFlight.t1 - inFlight.t0;
    }
    return base;
  }

  // ---- the cycle ---------------------------------------------------------------------------------------------------------

  /**
   * The next memory cycle, without changing the machine. A run of wait loops
   * it plans travels in the preview (`idle`): the runner hands the preview
   * back to `execute()` at the end of the time it gave.
   */
  preview(): Pdp8Preview | null {
    if (!this.run) return null;
    if (this.state === 'F' && this.interruptPending) {
      return {
        pc: this.PC,
        word: 0o4000,
        decoded: { op: 'JMS', text: 'interrupt: JMS 0', original: '4000', addr: 0, meaning: 'the program interrupt: [0000] ← PC; PC ← 0001; the interrupt off' },
        duration: PDP8_CYCLE_US,
        phases: [{ name: 'EXECUTE', kind: 'execute', at: 0, dur: PDP8_CYCLE_US, addr: 0, label: 'the interrupt: the PC into location 0, then on from location 1' }],
      };
    }
    if (this.state === 'F') {
      const pc = this.PC;
      const word = this.core.read(pc);
      const plan = this.planIdle(pc, word);
      if (plan) {
        const dur = plan.loops * (PDP8_IOT_US + PDP8_CYCLE_US);
        const skip = decodePdp8(word, pc);
        return {
          pc,
          word,
          decoded: { ...skip, text: `${skip.text} · JMP ${oct(pc)} ×${plan.loops}`, meaning: `waiting: the ${plan.flag} flag is 0, so ${skip.text} doesn’t skip and the JMP goes back` },
          duration: dur,
          phases: [{ name: 'FETCH', kind: 'wait', at: 0, dur, addr: pc, label: `${skip.text}; JMP ${oct(pc)}: round and round, ${plan.loops} times, waiting for the ${plan.flag} flag` }],
          idle: plan,
        };
      }
      const op = word >> 9;
      const decoded = decodePdp8(word, pc);
      const dur = op === 6 && usesIop(word) ? PDP8_IOT_US : PDP8_CYCLE_US;
      const phases: Phase[] = [{ name: 'FETCH', kind: 'fetch', at: 0, dur: 0.75, addr: pc, label: `MA ← PC (${oct(pc)}); read core: MB ← ${oct(word)}; IR ← ${op} (${PDP8_OPS[op]}); PC ← PC + 1` }];
      if (op === 7) {
        phases.push({ name: 'event 1', kind: 'execute', at: 0.75, dur: 0.375, label: 'event time 1: clear, complement, skip tests, halt' });
        phases.push({ name: 'event 2', kind: 'execute', at: 1.125, dur: 0.375, label: 'event time 2: increment, rotate, OR the switches' });
      } else if (op === 6) {
        if (usesIop(word)) {
          phases.push({ name: 'PAUSE', kind: 'wait', at: 0.75, dur: 0.25, label: 'PAUSE: the timing waits while the IOP generator works' });
          phases.push({ name: 'IOP 1', kind: 'execute', at: 1.0, dur: 1.0, label: word & 1 ? 'IOP 1: the device may skip' : 'IOP 1 (not used)' });
          phases.push({ name: 'IOP 2', kind: 'execute', at: 2.0, dur: 1.0, label: word & 2 ? 'IOP 2: the device clears its flag (and maybe the AC)' : 'IOP 2 (not used)' });
          phases.push({ name: 'IOP 4', kind: 'execute', at: 3.0, dur: 0.75, label: word & 4 ? 'IOP 4: data between the device and the AC' : 'IOP 4 (not used)' });
        } else phases.push({ name: 'interrupt control', kind: 'execute', at: 0.75, dur: 0.75, label: decoded.meaning });
      } else if (op === 5 && !(word & 0o400)) {
        phases.push({ name: 'jump', kind: 'execute', at: 0.75, dur: 0.75, label: `PC ← ${oct(pageAddress(word, pc))}` });
      } else {
        phases.push({ name: 'address', kind: 'decode', at: 0.75, dur: 0.75, label: `the address: ${word & 0o200 ? 'this page' : 'page 0'}, word ${oct(word & 0o177, 3)} → ${oct(pageAddress(word, pc))}${word & 0o400 ? '; indirect: DEFER next' : op === 5 ? '' : '; EXECUTE next'}` });
      }
      return { pc, word, decoded, duration: dur, phases };
    }
    const decoded = decodePdp8(this.inst, this.instAddr);
    if (this.state === 'D') {
      const auto = this.ea >= AUTO_INDEX_FIRST && this.ea <= AUTO_INDEX_LAST;
      return {
        pc: this.instAddr,
        word: this.inst,
        decoded,
        duration: PDP8_CYCLE_US,
        continues: true,
        phases: [
          { name: 'DEFER', kind: 'fetch', at: 0, dur: 0.75, addr: this.ea, label: `MA ← ${oct(this.ea)}; read the address stored there` },
          { name: auto ? 'auto-index' : 'address', kind: 'decode', at: 0.75, dur: 0.75, addr: this.ea, label: auto ? `auto-index: [${oct(this.ea)}] + 1 written back, and used` : 'the word read is the address to use' },
        ],
      };
    }
    return {
      pc: this.instAddr,
      word: this.inst,
      decoded,
      duration: PDP8_CYCLE_US,
      continues: true,
      phases: [
        { name: 'EXECUTE', kind: 'execute', at: 0, dur: 0.75, addr: this.ea, label: `MA ← ${oct(this.ea)}; read core` },
        { name: decoded.op, kind: 'execute', at: 0.75, dur: 0.75, addr: this.ea, label: decoded.meaning },
      ],
    };
  }

  /**
   * Can the coming FETCH be taken as a run of wait loops? A KSF or TSF whose
   * flag is 0, followed by a JMP back to it: until the next event on the clock
   * nothing can raise the flag, so the loops that fit before it are certain.
   */
  private planIdle(pc: number, word: number): IdlePlan | null {
    const loopUs = PDP8_IOT_US + PDP8_CYCLE_US;
    const now = this.sim.now;
    if (!this.fastIdle || this.singleStep || this.singleInst || this.stopPending) return null;
    if (word !== 0o6031 && word !== 0o6041) return null;
    if (word === 0o6031 ? this.kbFlag : this.ttFlag) return null;
    const next = (pc + 1) & M12;
    const jmp = this.core.read(next);
    if (jmp >> 9 !== 5 || jmp & 0o400 || pageAddress(jmp, next) !== pc) return null;
    const nextEvent = this.sim.peek();
    const window = Math.min(this.idleSliceUs, nextEvent === null ? this.idleSliceUs : nextEvent - now);
    const loops = Math.floor(window / loopUs + 1e-9);
    if (loops < 2) return null;
    return { t0: now, loops, at: pc, skipWord: word, jmpWord: jmp, flag: word === 0o6031 ? 'keyboard' : 'teleprinter' };
  }

  /** One memory cycle. Given the runner's preview, a run of wait loops planned there is done as one step. */
  execute(preview?: Preview): Executed {
    const regs0 = { AC: this.AC, L: this.L };
    const t = this.sim.now;
    const writes: MemWrite[] = [];
    const notes: string[] = [];
    let ended = false;
    let hlt = false;
    let cycleState: MajorState | 'INT' = this.state;
    const write = (addr: number, value: number, by: string) => {
      const before = this.core.read(addr);
      const after = this.core.write(addr, value, by);
      writes.push({ memory: 'core', addr, before, after });
    };

    // a run of wait loops planned by preview(), ending now
    const loopUs = PDP8_IOT_US + PDP8_CYCLE_US;
    const p = (preview as Pdp8Preview | undefined)?.idle;
    if (p && this.state === 'F' && !this.interruptPending && this.PC === p.at && Math.abs(p.t0 + p.loops * loopUs - t) < 1e-6) {
      // every loop ran: the last JMP leaves the PC at the skip instruction, and MA and MB as it left them
      this.cur = { t0: p.t0, cycles: ['F', 'F'], writes, notes, skipped: false, interrupt: false };
      this.inst = p.skipWord;
      this.instAddr = p.at;
      this.MA = (p.at + 1) & M12;
      this.MB = p.jmpWord;
      this.IR = 5;
      this.cycles += p.loops * 2;
      this.instructions += p.loops * 2 - 1; // the last JMP is counted as it finishes
      if (this.ionCountdown > 1) this.ionCountdown = 1;
      notes.push(`waiting for the ${p.flag} flag: ${p.loops.toLocaleString('en-GB')} times round`);
      this.finishInstruction(t, p.loops);
      return this.wrapUp(regs0, writes, true, false, 'F', p.loops);
    }

    if (this.state === 'F' && this.interruptPending) {
      // the program interrupt: a JMS to location 0, and the interrupt off
      cycleState = 'INT';
      this.cur = { t0: t - PDP8_CYCLE_US, cycles: ['E'], writes: [], notes: [], skipped: false, interrupt: true };
      this.inst = 0o4000;
      this.instAddr = this.PC;
      this.IR = 4;
      this.MA = 0;
      this.MB = this.PC;
      write(0, this.PC, 'interrupt');
      this.PC = 1;
      this.IE = false;
      this.ionCountdown = 0;
      notes.push(`the interrupt (keyboard flag ${this.kbFlag ? 1 : 0}, teleprinter flag ${this.ttFlag ? 1 : 0}): PC saved in 0000`);
      ended = true;
    } else if (this.state === 'F') {
      this.MA = this.PC;
      this.MB = this.core.read(this.MA);
      this.inst = this.MB;
      this.instAddr = this.MA;
      this.IR = this.MB >> 9;
      this.PC = (this.PC + 1) & M12;
      const op = this.IR;
      const dur = op === 6 && usesIop(this.MB) ? PDP8_IOT_US : PDP8_CYCLE_US;
      this.cur = { t0: t - dur, cycles: ['F'], writes: [], notes: [], skipped: false, interrupt: false };
      if (op <= 5) {
        this.ea = pageAddress(this.MB, this.MA);
        if (this.MB & 0o400) this.state = 'D';
        else if (op === 5) {
          this.PC = this.ea;
          ended = true;
        } else this.state = 'E';
      } else if (op === 6) {
        this.iot(this.MB, notes);
        ended = true;
      } else {
        hlt = this.opr(this.MB, notes);
        ended = true;
      }
    } else if (this.state === 'D') {
      this.cur?.cycles.push('D');
      this.MA = this.ea;
      let ptr = this.core.read(this.MA);
      if (this.MA >= AUTO_INDEX_FIRST && this.MA <= AUTO_INDEX_LAST) {
        ptr = (ptr + 1) & M12;
        write(this.MA, ptr, 'auto-index');
        notes.push(`auto-index: ${oct(this.MA)} now holds ${oct(ptr)}`);
      }
      this.MB = ptr;
      this.ea = ptr;
      if (this.IR === 5) {
        this.PC = ptr;
        this.state = 'F';
        ended = true;
      } else this.state = 'E';
    } else {
      this.cur?.cycles.push('E');
      this.MA = this.ea;
      const by = decodePdp8(this.inst, this.instAddr).text;
      switch (this.IR) {
        case 0:
          this.MB = this.core.read(this.MA);
          this.AC &= this.MB;
          break;
        case 1: {
          this.MB = this.core.read(this.MA);
          const sum = this.AC + this.MB;
          if (sum > M12) this.L ^= 1;
          this.AC = sum & M12;
          break;
        }
        case 2:
          this.MB = (this.core.read(this.MA) + 1) & M12;
          write(this.MA, this.MB, by);
          if (this.MB === 0) {
            this.PC = (this.PC + 1) & M12;
            if (this.cur) this.cur.skipped = true;
          }
          break;
        case 3:
          this.MB = this.AC;
          write(this.MA, this.AC, by);
          this.AC = 0;
          break;
        case 4:
          this.MB = this.PC;
          write(this.MA, this.PC, by);
          this.PC = (this.MA + 1) & M12;
          break;
      }
      this.state = 'F';
      ended = true;
    }
    // the instruction keeps what each of its cycles wrote and noted (its FETCH's, DEFER's and EXECUTE's), for its
    // Paper row; the cycle's own record keeps its own
    if (this.cur) {
      for (const w of writes) this.cur.writes.push(w);
      for (const n of notes) this.cur.notes.push(n);
    }
    this.cycles++;
    if (ended) this.finishInstruction(t, 0);
    return this.wrapUp(regs0, writes, ended, hlt, cycleState, 0);
  }

  private finishInstruction(t: Time, loops: number): void {
    this.instructions++;
    // ION's delay: the interrupt is enabled once the instruction after ION has been done
    if (this.ionCountdown > 0 && --this.ionCountdown === 0) this.IE = true;
    const c = this.cur;
    this.cur = null;
    if (!c) return;
    const decoded: Decoded = c.interrupt
      ? { op: 'JMS', text: 'interrupt: JMS 0', original: '4000', addr: 0, meaning: 'the program interrupt' }
      : decodePdp8(this.inst, this.instAddr);
    this.lastInstruction = {
      at: this.instAddr,
      word: this.inst,
      decoded: loops ? { ...decoded, text: `${decoded.text} · JMP ${oct(this.instAddr)} ×${loops.toLocaleString('en-GB')}` } : decoded,
      cycles: c.cycles,
      t0: c.t0,
      t1: t,
      writes: c.writes,
      note: c.notes.length ? c.notes.join('; ') : undefined,
      skipped: c.skipped,
      loops: loops || undefined,
      interrupt: c.interrupt || undefined,
    };
    this.completed.emit(this.lastInstruction);
  }

  /** The cycle's record for the runner. Its notes are its instruction's (the Paper row's "Teletype and notes" column), not a row note. */
  private wrapUp(regs0: { AC: number; L: number }, writes: MemWrite[], ended: boolean, hlt: boolean, cycleState: MajorState | 'INT', loops: number): Executed {
    // RUN is cleared at the end of this cycle by HLT, STOP or SINGLE STEP, or at an instruction's end by SINGLE INSTRUCTION
    let reason: string | null = null;
    if (hlt) reason = 'HLT';
    else if (this.stopPending) reason = 'STOP';
    else if (this.singleStep) reason = 'SINGLE STEP';
    else if (this.singleInst && ended) reason = 'SINGLE INSTRUCTION';
    this.stopPending = false;
    if (reason) {
      this.run = false;
      this.reason = reason;
    }
    this.lastCycle = { state: cycleState, ended, t: this.sim.now };
    const regs: RegChange[] = [];
    if (this.AC !== regs0.AC) regs.push({ id: 'AC', before: regs0.AC, after: this.AC });
    if (this.L !== regs0.L) regs.push({ id: 'L', before: regs0.L, after: this.L });
    const d: Decoded = cycleState === 'INT' ? { op: 'JMS', text: 'interrupt: JMS 0', original: '4000', addr: 0 } : decodePdp8(this.inst, this.instAddr);
    return {
      pc: this.instAddr,
      word: this.inst,
      decoded: loops ? { ...d, text: `${d.text} · JMP ${oct(this.instAddr)} ×${loops}` } : d,
      regs,
      writes,
      halt: reason ?? undefined,
      endsInstruction: ended,
    };
  }

  /** An IOT: the IOP pulses, in the order 1, 2, 4, to the device selected by bits 3–8. */
  private iot(w: number, notes: string[]): void {
    const dev = (w >> 3) & 0o77;
    const p1 = (w & 1) !== 0;
    const p2 = (w & 2) !== 0;
    const p4 = (w & 4) !== 0;
    const skip = () => {
      this.PC = (this.PC + 1) & M12;
      if (this.cur) this.cur.skipped = true;
    };
    if (dev === 0) {
      // the interrupt control, inside the processor (no IOP generator)
      if (p1 && !this.IE && this.ionCountdown === 0) {
        this.ionCountdown = 2;
        notes.push('the interrupt goes on after the next instruction');
      }
      if (p2) {
        this.IE = false;
        this.ionCountdown = 0;
        notes.push('the interrupt is off');
      }
      return;
    }
    if (dev === 0o03) {
      if (p1 && this.kbFlag) skip();
      if (p2) {
        this.AC = 0;
        this.setFlags(false, this.ttFlag);
        // KCC and KRB also let the reader's tape feed on: the control "enables advance of the tape feed mechanism" (F-85, Keyboard/Reader)
        this.port?.readerAdvance?.();
      }
      if (p4) {
        this.AC = (this.AC | this.tti) & M12;
        notes.push(`reads ${oct(this.tti, 3)}${printable(this.tti)} from the keyboard/reader`);
        this.io.emit({ dir: 'in', byte: this.tti, t: this.sim.now, op: decodePdp8(w).text });
      }
    } else if (dev === 0o04) {
      if (p1 && this.ttFlag) skip();
      if (p2) this.setFlags(this.kbFlag, false);
      if (p4) {
        this.tto = this.AC & 0xff;
        this.ttoBusy = true;
        notes.push(`sends ${oct(this.tto, 3)}${printable(this.tto)} to the teleprinter`);
        this.io.emit({ dir: 'out', byte: this.tto, t: this.sim.now, op: decodePdp8(w).text });
        // the TTO shifts it out to the Teletype at the line's speed; the flag rises when the last unit has gone
        if (this.port) this.port.send(this.tto);
        else
          this.sim.after(TELETYPE_CHAR_US, () => {
            this.ttoBusy = false;
            this.setFlags(this.kbFlag, true);
          }, 'the teleprinter control sends a character (no Teletype attached)');
      }
    }
  }

  /** An operate instruction. Returns true when it halts. */
  private opr(w: number, notes: string[]): boolean {
    if (!(w & 0o400)) {
      // group 1. Event time 1: CLA, CLL, CMA, CML. Event time 2: IAC and the rotates (which the PDP-8 does not allow together).
      if (w & 0o200) this.AC = 0;
      if (w & 0o100) this.L = 0;
      if (w & 0o040) this.AC ^= M12;
      if (w & 0o020) this.L ^= 1;
      if (w & 0o001) {
        const s = this.AC + 1;
        if (s > M12) this.L ^= 1;
        this.AC = s & M12;
      }
      const n = w & 0o002 ? 2 : 1;
      if (w & 0o010 && !(w & 0o004)) for (let i = 0; i < n; i++) this.rotateRight();
      else if (w & 0o004 && !(w & 0o010)) for (let i = 0; i < n; i++) this.rotateLeft();
      else if (w & 0o014) notes.push('RAR and RAL together: not defined on the PDP-8; the bench does neither');
      return false;
    }
    if (w & 0o001) {
      // group 3: the extended arithmetic element is not fitted; its CLA bit still clears
      if (w & 0o200) this.AC = 0;
      notes.push('an EAE instruction: the option is not fitted');
      return false;
    }
    // group 2. Event time 1: the skip test (on the AC before it is cleared), CLA, HLT. Event time 2: OSR.
    const neg = (this.AC & 0o4000) !== 0;
    const zero = this.AC === 0;
    const link = this.L === 1;
    let cond: boolean;
    if (w & 0o010) cond = (!(w & 0o100) || !neg) && (!(w & 0o040) || !zero) && (!(w & 0o020) || !link);
    else cond = (!!(w & 0o100) && neg) || (!!(w & 0o040) && zero) || (!!(w & 0o020) && link);
    if (cond) {
      this.PC = (this.PC + 1) & M12;
      if (this.cur) this.cur.skipped = true;
    }
    if (w & 0o200) this.AC = 0;
    if (w & 0o004) this.AC = (this.AC | this.switches) & M12;
    return (w & 0o002) !== 0;
  }

  private rotateLeft(): void {
    const v = (this.L << 12) | this.AC;
    const r = ((v << 1) | (v >> 12)) & 0o17777;
    this.L = r >> 12;
    this.AC = r & M12;
  }

  private rotateRight(): void {
    const v = (this.L << 12) | this.AC;
    const r = ((v >> 1) | ((v & 1) << 12)) & 0o17777;
    this.L = r >> 12;
    this.AC = r & M12;
  }

  // ---- the Paper sheet: one row per instruction (the runner writes it at the cycle that ends one) ----------------------

  paperColumns(): PaperColumn[] {
    return [
      { key: 'at', label: 'at', hint: 'Where the instruction is (octal)' },
      { key: 'code', label: 'word', hint: 'The instruction word (octal)' },
      { key: 'instr', label: 'instruction', hint: 'In PAL’s names' },
      { key: 'cycles', label: 'cycles', hint: 'FETCH, DEFER, EXECUTE' },
      { key: 'ac', label: 'AC', hint: 'The accumulator afterwards (octal)' },
      { key: 'l', label: 'L', hint: 'The link afterwards' },
      { key: 'pc', label: 'PC', hint: 'Where the next instruction comes from (octal)' },
      { key: 'mem', label: 'core changed', hint: 'Each word written, in order: address ← value (octal); an auto-index register first' },
      { key: 'io', label: 'Teletype and notes', predict: false },
    ];
  }

  /** The row for the instruction that has just ended (the runner calls it at the cycle that ends one). */
  paperRow(rec: CycleRecord): Record<string, PaperValue> {
    const ins = this.lastInstruction;
    if (!ins) return { instr: rec.decoded.text, ac: oct(this.AC), l: this.L, pc: oct(this.PC) };
    return {
      at: oct(ins.at),
      code: oct(ins.word),
      instr: ins.decoded.text,
      cycles: ins.interrupt ? 'INT' : ins.loops ? `F F ×${ins.loops}` : ins.cycles.join(' '),
      ac: oct(this.AC),
      l: this.L,
      pc: oct(this.PC),
      mem: ins.writes.map((w) => `${oct(w.addr)} ← ${oct(w.after)}`).join(', '),
      io: [ins.skipped ? 'skips' : '', ins.note ?? ''].filter(Boolean).join('; '),
    };
  }

  dispose(): void {
    for (const off of this.portOffs) off();
    this.portOffs = [];
    this.changed.clear();
    this.completed.clear();
    this.flags.clear();
    this.io.clear();
  }
}

function printable(byte: number): string {
  const c = byte & 0x7f;
  if (c >= 0x20 && c < 0x7f) return ` (${String.fromCharCode(c)})`;
  if (c === 0x0d) return ' (CR)';
  if (c === 0x0a) return ' (LF)';
  if (c === 0x07) return ' (BELL)';
  if (byte === 0o200) return ' (leader)';
  return '';
}

// ---- the console ---------------------------------------------------------------------------------------------------

export type Pdp8Key = 'start' | 'load-add' | 'dep' | 'exam' | 'cont' | 'stop';

export const PDP8_KEY_LABELS: Record<Pdp8Key, string> = {
  start: 'START',
  'load-add': 'LOAD ADD',
  dep: 'DEP',
  exam: 'EXAM',
  cont: 'CONT',
  stop: 'STOP',
};

/** What the console's keys do (F-85, Table 3), in plain words. */
export const PDP8_KEY_RULES: Record<Pdp8Key, string> = {
  start: 'Turns the interrupt off; clears the AC, L, MB and IR; sets FETCH, puts the PC into the MA and sets RUN: the word at the address in the PC is the first instruction.',
  'load-add': 'Sets the switch register into the PC.',
  dep: 'Lifted: sets the switch register into the MB and into core at the address in the PC (a forced DCA), then adds 1 to the PC, ready for the next word.',
  exam: 'Sets the word in core at the address in the PC into the MB and the AC (the AC cleared and a forced TAD), then adds 1 to the PC.',
  cont: 'Sets RUN: the program goes on in the state and instruction the lamps show, from the address in the PC.',
  stop: 'Clears RUN at the end of the cycle in progress.',
};

export interface ConsoleStats {
  /** Switch register flips (each lever moved). */
  flips: number;
  /** Key presses that did something. */
  keys: Record<Pdp8Key, number>;
  /** Words deposited, and how many of them went into an address already deposited (a correction). */
  deposits: number;
  redeposits: number;
  /** When the first switch or key was touched, and the last. */
  firstTouch: Time | null;
  lastTouch: Time | null;
}

/**
 * The operator console: keys and switches acting on the machine and its
 * runner. LOAD ADD, DEP, EXAM, START and CONT do nothing while the machine
 * runs (press STOP first); with PANEL LOCK on, only the switch register works.
 */
export class Pdp8Console {
  readonly changed = new Emitter<void>();
  /** Every key press: which, when, and whether it did anything. */
  readonly pressed = new Emitter<{ key: Pdp8Key; t: Time; ok: boolean; why?: string }>();
  panelLock = false;
  readonly stats: ConsoleStats = { flips: 0, keys: { start: 0, 'load-add': 0, dep: 0, exam: 0, cont: 0, stop: 0 }, deposits: 0, redeposits: 0, firstTouch: null, lastTouch: null };
  private readonly deposited = new Set<number>();
  private readonly offs: (() => void)[] = [];

  constructor(
    readonly sim: Sim,
    readonly m: Pdp8,
    readonly runner: CpuRunner<Pdp8>,
  ) {
    this.offs.push(m.changed.on(() => this.changed.emit()));
    this.offs.push(runner.changed.on(() => this.changed.emit()));
  }

  private touch(): void {
    this.stats.firstTouch ??= this.sim.now;
    this.stats.lastTouch = this.sim.now;
  }

  /** Flip switch-register switch i (0 = the leftmost, the most significant bit). */
  flip(i: number): void {
    this.setSwitch(i, !this.isUp(i));
  }

  isUp(i: number): boolean {
    return this.m.sr.isUp(11 - i);
  }

  /** Set switch i (0 = the leftmost) up or down. */
  setSwitch(i: number, up: boolean): void {
    if (this.isUp(i) === up) return;
    this.touch();
    this.stats.flips++;
    this.m.sr.set(11 - i, up);
    this.changed.emit();
  }

  /** The SINGLE STEP and SINGLE INSTRUCTION switches. */
  setSingleStep(on: boolean): void {
    if (this.panelLock || this.m.singleStep === on) return;
    this.touch();
    this.m.singleStep = on;
    this.changed.emit();
  }

  setSingleInst(on: boolean): void {
    if (this.panelLock || this.m.singleInst === on) return;
    this.touch();
    this.m.singleInst = on;
    this.changed.emit();
  }

  setPanelLock(on: boolean): void {
    this.panelLock = on;
    this.changed.emit();
  }

  /**
   * Stopped at a breakpoint (the bench's, on the runner): RUN is still set, but
   * the runner has stopped before the instruction at the PC. The console takes
   * the machine as stopped there: CONT goes on from the PC (the instruction at
   * the breakpoint first), and the other keys work as they do after STOP.
   */
  get atBreakpoint(): boolean {
    return this.m.run && this.runner.state === 'stopped';
  }

  /** Why a key would do nothing now (null if it would work). */
  blocked(k: Pdp8Key): string | null {
    if (this.panelLock) return 'PANEL LOCK is on: only the switch register works';
    if (k !== 'stop' && this.m.run && !this.atBreakpoint) return 'the machine is running: press STOP first';
    return null;
  }

  /** Press a key. Returns whether it did anything. */
  key(k: Pdp8Key): boolean {
    const why = this.blocked(k);
    this.touch();
    if (why) {
      this.pressed.emit({ key: k, t: this.sim.now, ok: false, why });
      return false;
    }
    const m = this.m;
    switch (k) {
      case 'load-add':
        m.loadAddress();
        break;
      case 'dep':
        this.stats.deposits++;
        if (this.deposited.has(m.PC)) this.stats.redeposits++;
        this.deposited.add(m.PC);
        m.deposit();
        break;
      case 'exam':
        m.examine();
        break;
      case 'start':
        this.runner.abort();
        m.startKey();
        this.runner.run();
        break;
      case 'cont':
        m.resume();
        this.runner.run();
        break;
      case 'stop':
        if (!m.run) {
          this.pressed.emit({ key: k, t: this.sim.now, ok: false, why: 'it is not running' });
          return false;
        }
        m.stopKey(this.runner.current !== null);
        if (!m.run) this.runner.stop();
        break;
    }
    this.stats.keys[k]++;
    this.pressed.emit({ key: k, t: this.sim.now, ok: true });
    this.changed.emit();
    return true;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.changed.clear();
    this.pressed.clear();
  }
}

// ---- loaders and tapes ------------------------------------------------------------------------------------------------

/** The RIM loader for the Teletype's reader (DEC-08-LRAA; F-85 Appendix 6), toggled in at 7756–7775; 7776 is its pointer. */
export const RIM_LOADER_START = 0o7756;

export const RIM_LOADER: readonly { at: number; word: number; pal: string; note: string }[] = [
  { at: 0o7756, word: 0o6032, pal: 'KCC', note: 'clear the AC and the keyboard flag' },
  { at: 0o7757, word: 0o6031, pal: 'KSF', note: 'a character in?' },
  { at: 0o7760, word: 0o5357, pal: 'JMP .-1', note: 'no: wait' },
  { at: 0o7761, word: 0o6036, pal: 'KRB', note: 'read it (and clear the flag)' },
  { at: 0o7762, word: 0o7106, pal: 'CLL RTL', note: 'rotate it left …' },
  { at: 0o7763, word: 0o7006, pal: 'RTL', note: '… four places: channel 8 into the sign' },
  { at: 0o7764, word: 0o7510, pal: 'SPA', note: 'channel 8 punched (leader, 200)?' },
  { at: 0o7765, word: 0o5357, pal: 'JMP 7757', note: 'yes: skip it, wait for the next' },
  { at: 0o7766, word: 0o7006, pal: 'RTL', note: 'two more: the six bits into AC 0–5, channel 7 into the link' },
  { at: 0o7767, word: 0o6031, pal: 'KSF', note: 'the second character in?' },
  { at: 0o7770, word: 0o5367, pal: 'JMP .-1', note: 'no: wait' },
  { at: 0o7771, word: 0o6034, pal: 'KRS', note: 'OR its six bits into AC 6–11' },
  { at: 0o7772, word: 0o7420, pal: 'SNL', note: 'link set (channel 7: an address)?' },
  { at: 0o7773, word: 0o3776, pal: 'DCA I 7776', note: 'no, data: store it where 7776 points' },
  { at: 0o7774, word: 0o3376, pal: 'DCA 7776', note: 'an address: keep it in 7776' },
  { at: 0o7775, word: 0o5356, pal: 'JMP 7756', note: 'back for the next pair' },
];

/** Leader and trailer: channel 8 alone (200 octal). */
export const RIM_LEADER = 0o200;

/**
 * Frames of a RIM-format tape (F-85 Appendix 6): blank leader of 200s, then
 * for every word its address (two frames, the first with channel 7 punched)
 * and the word (two frames of six bits), then trailer.
 */
export function rimFrames(words: readonly { addr: number; value: number }[], opts: { leader?: number; trailer?: number } = {}): number[] {
  const out: number[] = [];
  for (let i = 0; i < (opts.leader ?? 30); i++) out.push(RIM_LEADER);
  for (const { addr, value } of words) {
    out.push(0o100 | ((addr >> 6) & 0o77), addr & 0o77, (value >> 6) & 0o77, value & 0o77);
  }
  for (let i = 0; i < (opts.trailer ?? 30); i++) out.push(RIM_LEADER);
  return out;
}

/** A RIM-format tape on eight-hole paper tape (the shared part). */
export function rimTape(words: readonly { addr: number; value: number }[], label = 'RIM tape', opts: { leader?: number; trailer?: number } = {}): PaperTape {
  const tape = new PaperTape(8, label);
  for (const f of rimFrames(words, opts)) tape.append(f);
  return tape;
}

/** Read a RIM tape's frames back into words (as the RIM loader would; for checking and the Code lens). */
export function readRim(frames: readonly number[]): { addr: number; value: number }[] {
  const out: { addr: number; value: number }[] = [];
  let addr = 0;
  let i = 0;
  const next = (): number | null => {
    while (i < frames.length && frames[i] & 0o200) i++;
    return i < frames.length ? frames[i++] : null;
  };
  for (;;) {
    const a = next();
    if (a === null) break;
    const b = next();
    if (b === null) break;
    const word = ((a & 0o77) << 6) | (b & 0o77);
    if (a & 0o100) addr = word;
    else {
      out.push({ addr, value: word });
      addr = 0;
    }
  }
  return out;
}

/** The DEC Teletype code of a character: ASCII + 200 octal (F-85, "Teletype and Control"). */
export function teletypeCode(ch: string): number | null {
  const c = ch.toUpperCase().charCodeAt(0);
  if (ch === '\n') return 0o212;
  if (ch === '\r') return 0o215;
  if (c >= 0x20 && c <= 0x5f) return c | 0o200;
  return null;
}

/** Text as the PDP-8's Teletype code: ASCII + 200, a new line as CR LF, capitals only (the Model 33 had no lower case). */
export function teletypeUnits(text: string): Unit[] {
  const units: Unit[] = [];
  for (const raw of text) {
    if (raw === '\r') continue;
    const codes = raw === '\n' ? [0o215, 0o212] : [teletypeCode(raw)];
    codes.forEach((c, k) => {
      if (c === null) return;
      const bits = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => (c >> b) & 1);
      units.push({ char: raw === '\n' ? (k === 1 ? '\n' : '') : raw.toUpperCase(), code: oct(c, 3), bits, kind: c < 0o240 ? 'control' : 'char' });
    });
  }
  return units;
}

/** Teletype-code units back into text (what the Teletype prints: capitals; CR dropped, LF a new line). */
export function teletypeText(units: Unit[]): string {
  let s = '';
  for (const u of units) {
    const c = parseInt(u.code, 8) & 0x7f;
    if (c === 0x0a) s += '\n';
    else if (c >= 0x20 && c < 0x60) s += String.fromCharCode(c);
  }
  return s;
}
