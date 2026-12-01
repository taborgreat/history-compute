/**
 * F1 · front panels and machine code: the DEC PDP-8 (1965) with its
 * Teletype Model 33 ASR, headless (src/systems/cpu/machines/pdp8-rig.ts).
 *
 * You put a program in by hand: the address on the switch register, LOAD ADD;
 * a word on the switches, DEP (the address steps on); and so on. Usually you
 * toggled in only DEC's RIM loader, which then read the real program from a
 * RIM-format tape in the Teletype's reader.
 *
 * The message: the programmer looks up each letter's code (ASCII + 200, in
 * octal), the operator deposits the codes one to a word from 0300 by the
 * switches beside a small print program, and starts it at 0200; the program
 * sends each code down the line, and the Teletype prints the letters.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { Time } from '../../core/time';
import type { PaperTape } from '../../parts/paper-tape/model';
import { oct, rimTape, RIM_LOADER, RIM_LOADER_START, teletypeText, teletypeUnits, type Pdp8 } from '../../systems/cpu/machines/pdp8';
import { HI, MESSAGE, MESSAGE_AT, programWords, runsOf, type Pdp8Program } from '../../systems/cpu/machines/pdp8-programs';
import { Pdp8Rig, type Pdp8Detail } from '../../systems/cpu/machines/pdp8-rig';
import type { Pdp8Operator } from '../../systems/cpu/machines/pdp8-operator';
import type { Model33 } from '../../systems/terminal/model33';

export interface F1Stats {
  /** Words deposited at the console, switch flips, and corrections (a word deposited again at the same address). */
  deposits: number;
  flips: number;
  redeposits: number;
  keyPresses: number;
  /** From the first switch or key touched to the last character printed, µs (null before anything printed). */
  handTime: Time | null;
  /** Words that came in from tape (through a loader), and by the bench's shortcut. */
  tapeWords: number;
  shortcutWords: number;
  printed: string;
  instructions: number;
}

export interface F1Model extends StationModel {
  readonly rig: Pdp8Rig;
  readonly m: Pdp8;
  readonly tty: Model33;
  readonly operator: Pdp8Operator;
  readonly changed: Emitter<void>;
  /** The program shown on the coding sheet (and last toggled in). */
  program: Pdp8Program;
  /** The operator toggles a program in by hand, run by run (LOAD ADDRESS, then DEP for every word). */
  toggleIn(p: Pdp8Program): void;
  /** The bench's shortcut (not the machine's): every word in at once. */
  putInAtOnce(p: Pdp8Program): void;
  /** The operator: toggles in the RIM loader (if it isn't in core already), threads the tape, runs the loader until the tape has gone through, and stops it. */
  loadWithRim(tape: PaperTape, then?: () => void): void;
  /** The operator: the address on the switches, LOAD ADD, START. */
  runAt(addr: number): void;
  /** Thread a tape into the Teletype's reader (the operator). */
  threadTape(tape: PaperTape): void;
  /** A RIM-format tape of a program (as DEC's tapes were punched). */
  rimTapeOf(p: Pdp8Program): PaperTape;
  setDetail(d: Pdp8Detail, simPerWall?: number): void;
  stats(): F1Stats;
  /** Is the RIM loader in core? */
  readonly rimInCore: boolean;
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it came to the machine
  encode: 'person', // the programmer looks up each letter's code (ASCII + 200) and writes it in octal
  send: 'person', // the operator deposits each code into core with the switch register and DEP
  carry: 'machine', // the program sends each code down the 20 mA line to the Teletype
  route: 'none',
  hold: 'machine', // core memory, one character to a 12-bit word
  deliver: 'none', // the printout is beside the machine
  decode: 'machine', // the Teletype's typing unit prints the letters from the codes
  understand: 'person',
  reply: 'none',
};

export function createF1(ctx: ModelContext): F1Model {
  const { sim, courier, wire, paper } = ctx;
  sim.dateStart = '1965';
  const rig = new Pdp8Rig(sim, { wire, paper });
  const { m, tty, operator } = rig;
  const changed = new Emitter<void>();
  const offs: (() => void)[] = [];
  offs.push(rig.changed.on(() => changed.emit()));

  // ---- the message ---------------------------------------------------------------------------------------------
  let carrying = false;
  let printedFrom = 0;
  let codesSoFar: string[] = [];
  const carry = (opts: { maxChars?: number } = {}) => {
    if (carrying) return;
    const rest = [...courier.remaining()];
    if (!rest.length) return;
    carrying = true;
    const take = rest.slice(0, Math.min(opts.maxChars ?? Infinity, rest.length));
    // the print program, by hand, unless it is already in core
    const prog = programWords(MESSAGE);
    if (!prog.every((w) => m.core.read(w.addr) === w.value)) {
      for (const r of runsOf(prog)) operator.toggleIn(r.at, r.values);
    }
    // the message: one character to a word from 0300, then a zero word
    operator.loadAddress(MESSAGE_AT);
    codesSoFar = [];
    for (const ch of take) {
      const units = teletypeUnits(ch);
      if (!units.length) {
        operator.then(() => courier.advance(1));
        continue;
      }
      units.forEach((u, k) => {
        operator.deposit([parseInt(u.code, 8)]);
        operator.then(() => {
          codesSoFar.push(u.code);
          courier.record('encode', 'person', 'the programmer, with the code card (ASCII + 200, in octal)', codesSoFar.slice(-24).join(' '));
          if (k === units.length - 1) {
            courier.advance(1);
            courier.record('send', 'person', 'the operator, at the switch register', `deposited by hand from ${oct(MESSAGE_AT)}: ${codesSoFar.length} words`);
          }
        });
      });
    }
    operator.deposit([0]);
    operator.then(() => {
      printedFrom = rig.printed.length;
      courier.record('hold', 'machine', 'core memory', `one character to a 12-bit word, ${oct(MESSAGE_AT)}–${oct(MESSAGE_AT + codesSoFar.length)}`);
    });
    operator.startAt(0o200);
    operator.waitFor(() => !m.run, 'the program prints the message and halts');
    operator.then(() => {
      carrying = false;
      courier.record('understand', 'person', 'your friend, reading the printout', rig.printedText().slice(printedFrom).replace(/\n/g, ' ').trim());
      changed.emit();
    });
  };
  // what the Teletype prints is what the far end receives
  offs.push(
    tty.acted.on((c) => {
      if (!carrying) return;
      const ch = c.action.kind === 'print' ? c.action.ch! : c.action.kind === 'space' ? ' ' : c.action.kind === 'lf' ? '\n' : '';
      if (!ch) return;
      courier.receive(ch);
      courier.record('carry', 'machine', 'the PDP-8’s Teletype control, down the 20 mA line', '11 units a character at 110 baud: start, 8 bits (the eighth always 1), 2 stops');
      courier.record('decode', 'machine', 'the Teletype’s typing unit', rig.printedText().slice(printedFrom));
    }),
  );

  const adapter: StationAdapter = {
    does: DOES,
    code: 'ASCII + 200 (the PDP-8’s Teletype code), capitals only',
    encode: teletypeUnits,
    decode: teletypeText,
    carry,
  };

  // ---- loading -----------------------------------------------------------------------------------------------------
  const rimInCore = () => RIM_LOADER.every((w) => m.core.read(w.at) === w.word);
  const model: F1Model = {
    rig,
    m,
    tty,
    operator,
    changed,
    adapter,
    program: HI,
    toggleIn(p) {
      model.program = p;
      for (const r of runsOf(programWords(p))) operator.toggleIn(r.at, r.values);
      changed.emit();
    },
    putInAtOnce(p) {
      model.program = p;
      rig.loadAtOnce(programWords(p));
      changed.emit();
    },
    loadWithRim(tape, then) {
      if (!rimInCore()) operator.toggleIn(RIM_LOADER_START, RIM_LOADER.map((w) => w.word));
      operator.threadTape(tape);
      operator.startAt(RIM_LOADER_START);
      operator.readerLever('start');
      operator.waitFor(() => !tty.readerRunning, 'the tape goes through the reader');
      operator.stop();
      if (then) operator.then(then);
      changed.emit();
    },
    runAt(addr) {
      operator.startAt(addr);
    },
    threadTape(tape) {
      operator.threadTape(tape);
    },
    rimTapeOf(p) {
      return rimTape(programWords(p), `${p.title} (RIM)`);
    },
    setDetail(d, simPerWall) {
      rig.setDetail(d, simPerWall);
    },
    get rimInCore() {
      return rimInCore();
    },
    stats() {
      const s = rig.console.stats;
      const last = rig.printed[rig.printed.length - 1];
      return {
        deposits: s.deposits,
        flips: s.flips,
        redeposits: s.redeposits,
        keyPresses: Object.values(s.keys).reduce((a, b) => a + b, 0),
        handTime: last && s.firstTouch !== null ? last.t - s.firstTouch : null,
        tapeWords: rig.tapeWords,
        shortcutWords: rig.shortcutWords,
        printed: rig.printedText(),
        instructions: m.instructions,
      };
    },
    state() {
      return {
        machine: m.name,
        PC: oct(m.PC),
        AC: oct(m.AC),
        L: m.L,
        MA: oct(m.MA),
        MB: oct(m.MB),
        state: m.state,
        running: m.run,
        halted: m.haltReason,
        switches: oct(m.switches),
        instructions: m.instructions,
        printed: rig.printedText(),
        reader: tty.reader?.tape ? `${tty.readerLever}, row ${tty.reader.position} of ${tty.reader.tape.length}` : 'empty',
        operator: operator.doing,
        rimInCore: rimInCore(),
        program: model.program.id,
      };
    },
    dispose() {
      for (const off of offs) off();
      rig.dispose();
      changed.clear();
    },
  };
  return model;
}
