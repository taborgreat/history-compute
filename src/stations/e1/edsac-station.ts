/**
 * E1 v2: EDSAC (1949) on the bench. Initial Orders 1 read a program from
 * paper tape (the reader is the parts library's, src/parts/paper-tape); the
 * teleprinter prints, one character behind. The message: a typist punches it
 * on tape behind a small print routine; EDSAC reads it into its mercury tanks
 * and prints it.
 */
import type { ModelContext } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { ms, sec, type Time } from '../../core/time';
import { PaperTape, TapePunch } from '../../parts/paper-tape/model';
import { Edsac, edsacTape } from '../../systems/cpu/machines/edsac';
import { decodeEdsacText, EDSAC_LETTERS, edsacHoles, encodeEdsacText } from '../../systems/cpu/machines/edsac-code';
import { MESSAGE, SQUARES, type EdsacProgram } from '../../systems/cpu/machines/edsac-tapes';
import { CpuRunner } from '../../systems/cpu/runner';
import { trimWire } from '../../systems/cpu/trace';
import type { Detail, E1Common } from './common';

/** A typist at the keyboard perforator (assumed: two characters a second). */
export const TYPIST_CHAR_US: Time = ms(500);
/** Threading a tape into the reader and pressing Start (assumed). */
export const THREAD_TAPE_US: Time = sec(20);

export interface EdsacStation extends E1Common {
  readonly kind: 'edsac';
  readonly edsac: Edsac;
  /** The tape in the reader, or null. */
  tape: PaperTape | null;
  /** The keyboard perforator the typist punches the message with. */
  readonly punch: TapePunch;
  program: EdsacProgram | null;
  /** Thread a program tape (from the library) into the reader. */
  loadTape(p: EdsacProgram, extraCodes?: number[]): void;
  /** The starting button: Initial Orders into 0–30, and go. */
  start(): void;
  stop(): void;
  /** What is happening with the message (for the HUD). */
  status: string;
}

const DOES: Record<Step, Doer> = {
  write: 'none',
  encode: 'person', // a typist punches it in EDSAC's code at the keyboard perforator
  send: 'machine', // the tape reader, under the program's I orders
  carry: 'none', // nothing travels: reader, tanks and teleprinter are in one room
  route: 'none',
  hold: 'machine', // the mercury tanks
  deliver: 'person', // the operator tears off the printout
  decode: 'machine', // the teleprinter prints letters from the codes
  understand: 'person',
  reply: 'none',
};

export function createEdsacStation(ctx: ModelContext): EdsacStation {
  const { sim, courier, wire, paper } = ctx;
  sim.calendar = { year: 1949, month: 5, day: 6 };
  const edsac = new Edsac(sim);
  const runner = new CpuRunner(sim, edsac, { paper });
  const changed = new Emitter<void>();
  edsac.changed.on(() => changed.emit());
  runner.changed.on(() => changed.emit());

  // --- the Wire lens: the reader, the teleprinter, the orders ---------------------------------------------
  wire.span = sec(3);
  const orders = wire.track({ id: 'orders', label: 'Orders obeyed', kind: 'digital', high: 'order', low: '' });
  const reader = wire.track({ id: 'reader', label: 'Tape reader', kind: 'digital', high: 'row', low: '' });
  const tty = wire.track({ id: 'tty', label: 'Teleprinter', kind: 'digital', high: 'printing', low: '' });
  orders.push(0, 0);
  reader.push(0, 0);
  tty.push(0, 0);
  let detail: Detail = 'full';
  let sinceTrim = 0;
  runner.cycle.on((rec) => {
    if (detail === 'quiet') return;
    orders.push(1, rec.t0);
    orders.push(0, rec.t1);
    orders.mark(rec.t0, rec.t1, rec.decoded.text, 0);
    if (++sinceTrim > 400) {
      sinceTrim = 0;
      trimWire(wire);
    }
  });
  edsac.input.reader.sensed.on(({ code, t }) => {
    reader.push(1, t);
    reader.push(0, t + ms(20));
    const c = (code ^ 16) & 31;
    reader.mark(t, t + ms(20), EDSAC_LETTERS[c], 0);
  });
  edsac.printer.printed.on(({ code, t }) => {
    tty.push(1, t - edsac.printer.spec.charUs);
    tty.push(0, t);
    tty.mark(t - edsac.printer.spec.charUs, t, EDSAC_LETTERS[code], 0);
  });

  // the keyboard perforator, punching onto the tape that will go in the reader
  const punch = new TapePunch(sim, new PaperTape(5, 'message tape'), { cycleUs: TYPIST_CHAR_US });

  // --- the message --------------------------------------------------------------------------------
  let carrying = false;
  let printedBefore = 0;
  edsac.printer.printed.on(() => {
    if (!carrying) return;
    const text = edsac.printedText;
    const fresh = text.slice(printedBefore);
    printedBefore = text.length;
    if (fresh) {
      courier.receive(fresh);
      courier.record('hold', 'machine', 'the mercury tanks', 'each character in a word, circulating as pulses of sound');
      courier.record('decode', 'machine', 'the teleprinter', text);
    }
  });
  runner.changed.on((s) => {
    if (!carrying || s !== 'halted') return;
    // the routine stopped at the blank tape: the last character prints, then the operator tears off the sheet
    sim.after(edsac.printer.spec.charUs + sec(5), () => {
      carrying = false;
      model.status = 'printed; the operator tears off the sheet';
      courier.record('deliver', 'person', 'the operator', 'the printed sheet, torn off the teleprinter');
      courier.record('understand', 'person', 'your friend', courier.message?.received ?? '');
      changed.emit();
    }, 'the operator tears off the printout');
  });

  const carry = (opts: { maxChars?: number } = {}) => {
    if (carrying) return;
    carrying = true;
    let left = opts.maxChars ?? Infinity;
    // the print routine, from the library tape, with the message to be punched behind it
    const tape = edsacTape(MESSAGE.tape, [], 'the message tape');
    punch.load(tape);
    model.program = MESSAGE;
    const units = encodeEdsacText(courier.remaining());
    const take: typeof units = [];
    let chars = 0;
    for (const u of units) {
      if (u.char) {
        if (chars >= left) break;
        chars += Array.from(u.char).length;
      }
      take.push(u);
    }
    let punchedSoFar = '';
    let punchIndex = 0;
    model.status = 'the typist punches the message';
    changed.emit();
    const off = punch.punched.on(({ code }) => {
      const u = take[punchIndex++];
      if (!u) return;
      if (u.char) {
        const n = Array.from(u.char).length;
        courier.advance(n);
        left -= n;
      }
      punchedSoFar += EDSAC_LETTERS[(code ^ 16) & 31];
      courier.record('encode', 'person', 'a typist at the keyboard perforator', punchedSoFar);
      if (punchIndex >= take.length) {
        off();
        punch.feedBlank(6);
        sim.after(TYPIST_CHAR_US * 6 + THREAD_TAPE_US, () => {
          model.status = 'Initial Orders read the routine; it reads the message and prints it';
          printedBefore = edsac.printedText.length;
          model.loadTapeObject(tape);
          courier.record('send', 'machine', 'the tape reader, under I orders', 'rows of holes, 6⅔ a second');
          model.start();
          changed.emit();
        }, 'the operator threads the tape and presses Start');
      }
    });
    for (const u of take) punch.punch(edsacHoles(Number(u.code)));
    if (!take.length) carrying = false;
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'EDSAC teleprinter code',
    encode: (text) => encodeEdsacText(text),
    decode: (units) => decodeEdsacText(units),
    carry,
  };

  const model: EdsacStation & { loadTapeObject(t: PaperTape): void } = {
    version: 'v2',
    kind: 'edsac',
    machine: edsac,
    runner,
    edsac,
    punch,
    changed,
    adapter,
    tape: null,
    program: null,
    status: '',
    get detail() {
      return detail;
    },
    set detail(d: Detail) {
      model.setDetail(d);
    },
    setDetail(d) {
      detail = d;
      runner.trace = d !== 'quiet';
    },
    loadTape(p, extra = []) {
      const t = edsacTape(p.tape, extra, p.title);
      t.blank(6);
      model.program = p;
      model.loadTapeObject(t);
    },
    loadTapeObject(t) {
      runner.abort();
      model.tape = t;
      edsac.loadTape(t);
      changed.emit();
    },
    start() {
      runner.abort();
      edsac.start();
      runner.resetCount();
      runner.run();
      changed.emit();
    },
    stop() {
      runner.stop();
      edsac.halt('stopped by the operator');
      changed.emit();
    },
    state() {
      return {
        version: 'v2',
        machine: edsac.name,
        SCT: edsac.SCT,
        acc: edsac.accShort,
        cycles: runner.count,
        running: runner.running,
        halted: edsac.halted,
        reason: edsac.haltReason,
        printed: edsac.printedText,
        program: model.program?.id ?? null,
        status: model.status,
      };
    },
    dispose() {
      runner.dispose();
      punch.dispose();
      edsac.input.dispose();
      edsac.printer.dispose();
      changed.clear();
    },
  };
  // a fresh bench: the squares program's tape in the reader, ready to start
  if (ctx.params.empty !== true) model.loadTape(SQUARES);
  return model;
}
