/**
 * F2 v1: EDSAC's initial orders (Cambridge, 1949) as the first assembler.
 * The programmer wrote each order as a letter, a decimal address and S or L
 * ("A 40 S": add the short word at 40); the tape was punched just so; and
 * Initial Orders 1, put into the store by the starting button, read it row
 * by row, turned each letter into its function digits and each decimal
 * address into binary (multiplying by ten as each digit came in), and stored
 * the orders from location 32. The machine is E1's EDSAC, from the
 * stored-program framework (src/systems/cpu/machines/edsac.ts).
 */
import type { ModelContext } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import { ms, sec, type Time } from '../../core/time';
import { PaperTape, TapePunch } from '../../parts/paper-tape/model';
import { CpuRunner } from '../../systems/cpu/runner';
import { PaperSheets, trimWire } from '../../systems/cpu/trace';
import { Edsac, edsacOrderFields, edsacOrderText, edsacParse, edsacTape } from '../../systems/cpu/machines/edsac';
import { decodeEdsacText, EDSAC_LETTERS, edsacHoles, encodeEdsacText } from '../../systems/cpu/machines/edsac-code';
import { MESSAGE_LISTING } from '../../systems/cpu/machines/edsac-tapes';
import type { F2Common } from './common';

/** A typist at the keyboard perforator (assumed: two characters a second). */
export const PERFORATOR_CHAR_US: Time = ms(500);
/** Threading the tape and pressing Start (assumed). */
export const THREAD_US: Time = sec(20);

export interface OrderLine {
  line: number;
  text: string;
  /** The order as punched ('A40S'), or null for a blank or comment line. */
  order: string | null;
  word: number | null;
  error?: string;
}

export interface AssembledOrder {
  /** Where Initial Orders stored it. */
  at: number;
  word: number;
  t: Time;
  /** Orders Initial Orders obeyed to read and store it. */
  obeyed: number;
}

export interface EdsacOrdersStation extends F2Common {
  readonly kind: 'edsac';
  readonly edsac: Edsac;
  readonly runner: CpuRunner<Edsac>;
  readonly punch: TapePunch;
  /** The coding sheet: one order to a line, letter, decimal address, S or L. */
  source: string;
  lines: OrderLine[];
  setSource(text: string): void;
  /** The tape in the reader, or null. */
  tape: PaperTape | null;
  /** Punch the coding sheet (at once: the bench's shortcut) and thread it, with any codes after it. */
  threadSource(extra?: number[]): void;
  /** The starting button: Initial Orders 1 into 0–30, and go. */
  start(): void;
  stop(): void;
  /** Every order Initial Orders has stored so far, from 32 on. */
  readonly assembled: AssembledOrder[];
  status: string;
}

/** The message routine (written for the bench in the 1949 order code; see edsac-tapes.ts), one order to a line. */
export const MESSAGE_SHEET = MESSAGE_LISTING.map((l) => `${l.order.replace(/^([A-Z#@!&*.])(\d*)([SL])$/, (_m, a, n, s) => `${a}${n ? ` ${n}` : ''} ${s}`).padEnd(10, ' ')}${l.note ? `[${l.note}]` : ''}`).join('\n');

/** Read the coding sheet: each line an order (letter, decimal address, S or L), [notes] in brackets left off the tape. */
export function parseSheet(text: string): OrderLine[] {
  return text.split(/\r?\n/).map((raw, i) => {
    const t = raw.replace(/\[[^\]]*\]?/g, '').trim();
    if (!t) return { line: i + 1, text: raw, order: null, word: null };
    const m = /^([A-Za-z#@!&*.])\s*(\d*)\s*([SLsl])$/.exec(t);
    if (!m) return { line: i + 1, text: raw, order: null, word: null, error: 'an order is a letter, a decimal address and S or L (A 40 S)' };
    const letter = m[1].toUpperCase();
    const n = m[2] ? Number(m[2]) : 0;
    if (n > 2047) return { line: i + 1, text: raw, order: null, word: null, error: `address ${n} is too big: 1023 at most (2047 for a shift)` };
    const order = `${letter}${m[2] ?? ''}${m[3].toUpperCase()}`;
    try {
      return { line: i + 1, text: raw, order, word: edsacParse(order) };
    } catch {
      return { line: i + 1, text: raw, order: null, word: null, error: `no order letter ${letter}` };
    }
  });
}

/** An order word as binary, the fields apart: function (5), spare (1), address (10), length (1). */
export function orderBinary(word: number): string {
  const b = (v: number, n: number) => v.toString(2).padStart(n, '0');
  return `${b((word >> 12) & 31, 5)} ${(word >> 11) & 1} ${b((word >> 1) & 1023, 10)} ${word & 1}`;
}

const DOES: Record<Step, Doer> = {
  write: 'none',
  encode: 'person', // a typist punches it in EDSAC's teleprinter code at the keyboard perforator
  send: 'machine', // the tape reader, under the routine's I orders
  carry: 'none', // reader, store and teleprinter are in one room
  route: 'none',
  hold: 'machine', // the mercury tanks
  deliver: 'person', // the operator tears off the printout
  decode: 'machine', // the teleprinter prints letters from the codes
  understand: 'person',
  reply: 'none',
};

export function createEdsacOrdersStation(ctx: ModelContext): EdsacOrdersStation {
  const { sim, courier, wire, paper } = ctx;
  sim.calendar = { year: 1949, month: 5, day: 6 };
  const edsac = new Edsac(sim);
  const runner = new CpuRunner(sim, edsac);
  const changed = new Emitter<void>();
  const punch = new TapePunch(sim, new PaperTape(5, 'the message tape'), { cycleUs: PERFORATOR_CHAR_US });
  edsac.changed.on(() => changed.emit());
  runner.changed.on(() => changed.emit());
  let detail: 'full' | 'instructions' | 'quiet' = 'instructions';

  // ---- the Paper sheet: one row for every order Initial Orders stores ---------------------------------------------
  const sheets = new PaperSheets(paper as PaperRecorder, 3000);
  sheets.define('Initial Orders 1: one row for each order read and stored', [
    { key: 'at', label: 'stored at', hint: 'Where Initial Orders put it (decimal)' },
    { key: 'order', label: 'on the tape', hint: 'Letter, decimal address, S or L, as punched' },
    { key: 'function', label: 'function', hint: 'The letter’s five-digit code: the order’s top five digits' },
    { key: 'address', label: 'address in binary', hint: 'The decimal address, made binary while it was read' },
    { key: 'length', label: 'S/L', hint: 'The last digit: 0 for S (short), 1 for L (long)' },
    { key: 'obeyed', label: 'orders obeyed', hint: 'How many of its own orders Initial Orders obeyed to read and store this one', predict: false },
  ]);
  let obeyedSince = 0;
  const assembled: AssembledOrder[] = [];

  // ---- the Wire lens: the reader, the orders obeyed, the teleprinter ---------------------------------------------------
  wire.span = sec(3);
  const orders = wire.track({ id: 'orders', label: 'Orders obeyed', kind: 'digital', high: 'order', low: '' });
  const reader = wire.track({ id: 'reader', label: 'Tape reader (6⅔ rows a second)', kind: 'digital', high: 'row', low: '' });
  const tty = wire.track({ id: 'tty', label: 'Teleprinter', kind: 'digital', high: 'printing', low: '' });
  const stored = wire.track({ id: 'stored', label: 'Orders stored by Initial Orders', kind: 'digital', high: 'stored', low: '' });
  for (const t of [orders, reader, tty, stored]) t.push(0, 0);
  let sinceTrim = 0;
  runner.cycle.on((rec) => {
    obeyedSince++;
    if (detail !== 'quiet') {
      orders.push(1, rec.t0);
      orders.push(0, rec.t1);
      orders.mark(rec.t0, rec.t1, rec.decoded.text, 0);
    }
    // the order at 25 is Initial Orders' T 31 S, its address raised by one each time: it stores each order read
    if (rec.pc === 25 && rec.decoded.op === 'T' && rec.decoded.addr !== undefined) {
      // (a word stored over an equal one makes no write, so read the store itself)
      const at = rec.decoded.addr;
      const word = edsac.readShort(at);
      const f = edsacOrderFields(word);
      assembled.push({ at, word, t: sim.now, obeyed: obeyedSince });
      sheets.row({ at, order: edsacOrderText(word).replace(/ /g, ''), function: `${f.letter} ${((word >> 12) & 31).toString(2).padStart(5, '0')}`, address: `${f.addr} → ${f.addr.toString(2).padStart(10, '0')}`, length: word & 1, obeyed: obeyedSince });
      stored.push(1, rec.t0);
      stored.push(0, rec.t1);
      stored.mark(rec.t0, rec.t1, `${at}: ${edsacOrderText(word)}`, 1);
      obeyedSince = 0;
      changed.emit();
    }
    if (++sinceTrim > 400) {
      sinceTrim = 0;
      trimWire(wire);
    }
  });
  edsac.input.reader.sensed.on(({ code, t }) => {
    reader.push(1, t);
    reader.push(0, t + ms(20));
    reader.mark(t, t + ms(20), EDSAC_LETTERS[(code ^ 16) & 31], 0);
  });
  edsac.printer.printed.on(({ code, t }) => {
    tty.push(1, t - edsac.printer.spec.charUs);
    tty.push(0, t);
    tty.mark(t - edsac.printer.spec.charUs, t, EDSAC_LETTERS[code], 0);
  });

  // ---- the message ----------------------------------------------------------------------------------------------------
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
    model.setSource(MESSAGE_SHEET);
    const left = opts.maxChars ?? Infinity;
    // the routine, from the coding sheet, with the message punched behind it by the typist
    const tape = edsacTape(model.lines.filter((l) => l.order).map((l) => l.order!).join(''), [], 'the message tape');
    punch.load(tape);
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
    let k = 0;
    model.status = 'the typist punches the message behind the routine';
    changed.emit();
    const off = punch.punched.on(({ code }) => {
      const u = take[k++];
      if (!u) return;
      if (u.char) courier.advance(Array.from(u.char).length);
      punchedSoFar += EDSAC_LETTERS[(code ^ 16) & 31];
      courier.record('encode', 'person', 'a typist at the keyboard perforator', punchedSoFar);
      if (k >= take.length) {
        off();
        punch.feedBlank(6);
        sim.after(PERFORATOR_CHAR_US * 6 + THREAD_US, () => {
          model.status = 'Initial Orders read the routine into the store; it reads the message and prints it';
          printedBefore = edsac.printedText.length;
          runner.abort();
          model.tape = tape;
          edsac.loadTape(tape);
          courier.record('send', 'machine', 'the tape reader, under I orders', 'rows of holes, 6⅔ a second');
          model.start();
        }, 'the operator threads the tape and presses Start');
      }
    });
    for (const u of take) punch.punch(edsacHoles(Number(u.code)));
    if (!take.length) carrying = false;
  };

  const adapter: StationAdapter = { does: DOES, code: 'EDSAC teleprinter code', encode: (t) => encodeEdsacText(t), decode: (u) => decodeEdsacText(u), carry };

  const model: EdsacOrdersStation = {
    version: 'v1',
    kind: 'edsac',
    edsac,
    runner,
    punch,
    changed,
    adapter,
    source: MESSAGE_SHEET,
    lines: parseSheet(MESSAGE_SHEET),
    tape: null,
    assembled,
    status: '',
    get detail() {
      return detail;
    },
    setDetail(d) {
      detail = d;
    },
    setSource(text) {
      model.source = text;
      model.lines = parseSheet(text);
      changed.emit();
    },
    threadSource(extra = []) {
      const ordersText = model.lines.filter((l) => l.order).map((l) => l.order!).join('');
      const t = edsacTape(ordersText, extra, 'the coding sheet, punched');
      t.blank(6);
      runner.abort();
      model.tape = t;
      edsac.loadTape(t);
      model.status = 'the tape is in the reader: press Start';
      changed.emit();
    },
    start() {
      runner.abort();
      if (!carrying) model.status = '';
      assembled.length = 0;
      obeyedSince = 0;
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
        version: 'v1',
        machine: edsac.name,
        SCT: edsac.SCT,
        running: runner.running,
        halted: edsac.halted,
        reason: edsac.haltReason,
        assembled: assembled.length,
        printed: edsac.printedText,
        errors: model.lines.filter((l) => l.error).map((l) => `${l.line}: ${l.error}`),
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
  // a fresh bench: the coding sheet punched and in the reader, ready for Start
  if (ctx.params.empty !== true) model.threadSource(encodeEdsacText('HELLO').map((u) => Number(u.code)));
  return model;
}
