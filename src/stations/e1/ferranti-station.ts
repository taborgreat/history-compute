/**
 * E1 v3: the Ferranti Mark 1 (1951) on the bench: eight Williams tubes of
 * 64 lines, the drum, the hooter. The message: punched in teleprinter code
 * (which IS Turing's base 32), read in by the photo-electric reader four
 * characters to a line, kept on the drum by a real two-order program (a page
 * written to the drum and read back), and printed on the teleprinter.
 *
 * Turing's input and print routines (INPUT and PERM, kept on the drum's first
 * tracks) are not run order by order: the bench does their work at the
 * reader's and the teleprinter's real speeds (a named simplification).
 */
import { ita2Decoder } from '../../codes/ita2';
import type { ModelContext } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import { ms, sec, type Time } from '../../core/time';
import { PaperTape, TapePunch, TapeReader } from '../../parts/paper-tape/model';
import { Printer } from '../../systems/cpu/devices';
import { B32, FerrantiMk1, ferrantiWord, lineChars, loadHootLoop, magneticWord, LINES_PER_PAGE } from '../../systems/cpu/machines/ferranti';
import { CpuRunner } from '../../systems/cpu/runner';
import { trimWire } from '../../systems/cpu/trace';
import { codeOf, decodeCodes, messageUnits, type Detail, type E1Common } from './common';
import { THREAD_TAPE_US, TYPIST_CHAR_US } from './edsac-station';

/** The photo-electric reader: 200 characters a second (Kilburn 1951). */
export const MK1_READER_ROW_US: Time = ms(5);
/** Print and/or punch, 140 ms a character (Turing & Brooker 1952). */
export const MK1_PRINT_US: Time = ms(140);
/** Tube 2 takes the message as it is read in; tube 3 gets it back from the drum. */
export const IN_TUBE = 2;
export const OUT_TUBE = 3;
export const MESSAGE_TRACK = 7;

export interface FerrantiStation extends E1Common {
  readonly kind: 'ferranti';
  readonly mk1: FerrantiMk1;
  readonly reader: TapeReader;
  readonly punch: TapePunch;
  readonly printer: Printer;
  /** The page shown on the monitor (0–7). */
  monitorTube: number;
  status: string;
  /** Load the hoot loop (Turing's handbook) and run it. */
  hoot(): void;
  /** Load the drum program (tube 2 to the drum and back into tube 3) at line 0. */
  loadDrumProgram(): void;
  run(fromLine: number): void;
  stop(): void;
  /** Printed so far. */
  printed: string;
}

const DOES: Record<Step, Doer> = {
  write: 'none',
  encode: 'person', // a typist punches it at the keyboard perforator, in teleprinter code
  send: 'machine', // the photo-electric reader
  carry: 'none',
  route: 'none',
  hold: 'machine', // a Williams tube page, then the drum
  deliver: 'person', // the operator tears off the printout
  decode: 'machine', // the teleprinter
  understand: 'person',
  reply: 'none',
};

export function createFerrantiStation(ctx: ModelContext): FerrantiStation {
  const { sim, courier, wire, paper } = ctx;
  sim.calendar = { year: 1951, month: 2, day: 12 };
  const mk1 = new FerrantiMk1(sim);
  const runner = new CpuRunner(sim, mk1, { paper });
  const changed = new Emitter<void>();
  mk1.changed.on(() => changed.emit());
  runner.changed.on(() => changed.emit());
  const reader = new TapeReader(sim, { senseUs: MK1_READER_ROW_US, motionUs: ms(2) });
  const punch = new TapePunch(sim, new PaperTape(5, 'message tape'), { cycleUs: TYPIST_CHAR_US });
  const printer = new Printer(sim, { charUs: MK1_PRINT_US });

  // --- the Wire lens ------------------------------------------------------------------------------
  wire.span = ms(40);
  const orders = wire.track({ id: 'orders', label: 'Orders obeyed', kind: 'digital', high: 'order', low: '' });
  const hooter = wire.track({ id: 'hooter', label: 'Hooter', kind: 'digital', high: 'pulse', low: '' });
  const drum = wire.track({ id: 'drum', label: 'Drum transfer', kind: 'digital', high: 'page', low: '' });
  const tty = wire.track({ id: 'tty', label: 'Teleprinter', kind: 'digital', high: 'printing', low: '' });
  for (const t of [orders, hooter, drum, tty]) t.push(0, 0);
  let detail: Detail = 'full';
  let sinceTrim = 0;
  runner.cycle.on((rec) => {
    if (detail === 'quiet') return;
    orders.push(1, rec.t0);
    orders.push(0, rec.t1);
    orders.mark(rec.t0, rec.t1, `${rec.decoded.op}`, 0);
    if (rec.decoded.op === '/:' || rec.decoded.op === '//') {
      drum.push(1, rec.t0);
      drum.push(0, rec.t1);
      drum.mark(rec.t0, rec.t1, rec.note ?? 'page', 1);
    }
    if (++sinceTrim > 400) {
      sinceTrim = 0;
      trimWire(wire);
    }
  });
  mk1.hooted.on((t) => {
    if (detail === 'quiet') return;
    hooter.push(1, t);
    hooter.push(0, t + 120);
  });
  printer.printed.on(({ code, t }) => {
    tty.push(1, t - MK1_PRINT_US);
    tty.push(0, t);
    tty.mark(t - MK1_PRINT_US, t, B32[code], 0);
  });

  // --- the message ----------------------------------------------------------------------------------
  let carrying = false;
  /** Characters still to carry in this auto-carry. */
  let left = Infinity;
  const carry = (opts: { maxChars?: number } = {}) => {
    if (carrying) return;
    carrying = true;
    left = opts.maxChars ?? Infinity;
    const units = messageUnits(courier.remaining());
    const take: typeof units = [];
    let chars = 0;
    for (const u of units) {
      if (take.length >= LINES_PER_PAGE * 4) break;
      if (u.char) {
        if (chars >= left) break;
        chars += Array.from(u.char).length;
      }
      take.push(u);
    }
    if (!take.length) {
      carrying = false;
      return;
    }
    const tape = new PaperTape(5, 'the message tape');
    punch.load(tape);
    model.status = 'the typist punches the message';
    changed.emit();
    let i = 0;
    let typed = '';
    const off = punch.punched.on(({ code }) => {
      const u = take[i++];
      if (u?.char) {
        const n = Array.from(u.char).length;
        courier.advance(n);
        left -= n;
      }
      typed += B32[code];
      courier.record('encode', 'person', 'a typist at the keyboard perforator', typed);
      if (i >= take.length) {
        off();
        sim.after(THREAD_TAPE_US, () => readIn(tape, take.length), 'the operator threads the tape');
      }
    });
    for (const u of take) punch.punch(codeOf(u));
  };

  /** The input routine's work: each row into tube 2, four characters to a line. */
  const readIn = (tape: PaperTape, n: number) => {
    model.status = 'the reader reads it in, four characters to a line';
    for (let l = 0; l < LINES_PER_PAGE; l++) mk1.store.write(IN_TUBE * LINES_PER_PAGE + l, 0, 'input');
    let k = 0;
    reader.load(tape);
    reader.start((code) => {
      const line = IN_TUBE * LINES_PER_PAGE + Math.floor(k / 4);
      const cur = mk1.store.read(line);
      mk1.store.write(line, cur + code * 32 ** (k % 4), 'input');
      k++;
      courier.record('send', 'machine', 'the photo-electric reader', `${k} characters into tube ${IN_TUBE}, four to a line`);
      if (k >= n) {
        reader.stop();
        sim.after(ms(10), () => {
          model.loadDrumProgram();
          model.status = 'a page to the drum and back';
          courier.record('hold', 'machine', 'the drum', `tube ${IN_TUBE} written to drum track ${MESSAGE_TRACK}, read back into tube ${OUT_TUBE}`);
          model.run(0);
          const offHalt = runner.changed.on((s) => {
            if (s !== 'halted') return;
            offHalt();
            printOut(n);
          });
        }, 'the input routine hands over to the program');
      } else reader.ready();
    });
  };

  /** The print routine's work: tube 3's characters to the teleprinter. */
  const printOut = (n: number) => {
    model.status = 'the teleprinter prints it';
    const codes: number[] = [];
    for (let k = 0; k < n; k++) {
      const line = mk1.store.read(OUT_TUBE * LINES_PER_PAGE + Math.floor(k / 4));
      codes.push(Math.floor(line / 32 ** (k % 4)) % 32);
    }
    const dec = ita2Decoder({ shift: 'letters' });
    let sent = 0;
    model.printed = '';
    const offP = printer.printed.on(({ code }) => {
      sent++;
      const ch = dec.push(code);
      if (ch) {
        model.printed += ch;
        courier.receive(ch);
      }
      courier.record('decode', 'machine', 'the teleprinter', model.printed);
      if (sent >= codes.length) {
        offP();
        sim.after(sec(5), () => {
          carrying = false;
          model.status = 'printed';
          courier.record('deliver', 'person', 'the operator', 'the printed sheet');
          courier.record('understand', 'person', 'your friend', courier.message?.received ?? '');
          changed.emit();
          if (courier.remaining() && left > 0) carry({ maxChars: left });
        }, 'the operator tears off the printout');
      }
    });
    for (const c of codes) printer.print(c);
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'teleprinter code (Turing’s base 32)',
    encode: (text) => messageUnits(text),
    decode: (units) => decodeCodes(units.map(codeOf)),
    carry,
  };

  const model: FerrantiStation = {
    version: 'v3',
    kind: 'ferranti',
    machine: mk1,
    runner,
    mk1,
    reader,
    punch,
    printer,
    changed,
    adapter,
    monitorTube: 0,
    status: '',
    printed: '',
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
    hoot() {
      runner.abort();
      loadHootLoop(mk1, 2);
      model.monitorTube = 0;
      model.run(2);
    },
    loadDrumProgram() {
      const at = (l: number, v: number) => mk1.store.write(l, v, 'load');
      at(0, ferrantiWord('/:', 10));
      at(1, ferrantiWord('/:', 11));
      at(2, ferrantiWord('/L', 0));
      at(10, magneticWord({ track: MESSAGE_TRACK, write: true, tube: IN_TUBE }));
      at(11, magneticWord({ track: MESSAGE_TRACK, tube: OUT_TUBE }));
      changed.emit();
    },
    run(fromLine) {
      runner.abort();
      mk1.startAt(fromLine);
      runner.run();
      changed.emit();
    },
    stop() {
      runner.stop();
      mk1.halt('stopped by the operator');
      changed.emit();
    },
    state() {
      return {
        version: 'v3',
        machine: mk1.name,
        C: mk1.C,
        A: mk1.Asigned.toString(),
        cycles: runner.count,
        running: runner.running,
        halted: mk1.halted,
        printed: model.printed,
        status: model.status,
        monitor: lineChars(mk1.store.read(0)),
      };
    },
    dispose() {
      runner.dispose();
      reader.dispose();
      punch.dispose();
      printer.dispose();
      changed.clear();
    },
  };
  model.loadDrumProgram();
  return model;
}
