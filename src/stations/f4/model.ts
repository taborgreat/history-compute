/**
 * F4 · IBM System/360 and the byte (1964): the headless bench.
 *
 * Two models of one family side by side, each with its own 2540 card reader
 * and 1403 printer: the Model 30 (small, microprogrammed, an 8-bit data flow)
 * and the Model 75 (large, wired, 8 bytes at a time). The same mailing
 * program (machines/s360-programs.ts) is loaded into both, byte for byte,
 * and the same deck read: the letter, a line to a card, then a name card for
 * each person. They print the same letters; the Model 30 takes many more
 * steps (ROS cycles) for every instruction.
 *
 * The message: the keypunch operator punches the letter onto cards in the
 * 029 code (encode); the operator loads the deck into the 2540 (send); the
 * channel puts each card into main storage as EBCDIC bytes, one byte a
 * character (hold); the program prints a letter for each name (route) on the
 * 1403 (decode); the operator tears off the printout (deliver).
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { ebcdicChar, encodeEbcdic, decodeEbcdic } from '../../codes/ebcdic';
import { Emitter } from '../../core/emitter';
import { ms, sec, type Time } from '../../core/time';
import { wordAt } from '../../parts/byte';
import { PunchedCard } from '../../parts/punched-card';
import { CpuRunner } from '../../systems/cpu/runner';
import { trimWire } from '../../systems/cpu/trace';
import { MODEL_30, MODEL_75, System360, hex6, type ModelSpec } from '../../systems/cpu/machines/s360';
import { mailer, MAILER_LINE, MAILER_MAX_LINES, startPsw } from '../../systems/cpu/machines/s360-programs';
import { Printer1403, Reader2540 } from '../../systems/cpu/machines/s360-devices';
import type { Assembly } from '../../systems/cpu/machines/s360-asm';
import { NAMES } from './names';

/** The keypunch operator at an IBM 029, from a written sheet (assumed: 0.36 s a column, a second a card). */
export const KEY_US: Time = ms(360);
export const CARD_US: Time = sec(1);
/** The operator puts the deck in the reader's hopper and presses START on the console (assumed). */
export const LOAD_US: Time = sec(20);

const DOES: Record<Step, Doer> = {
  write: 'none',
  encode: 'person', // the keypunch operator punches the letter, a column a key, in the 029 code
  send: 'person', // the operator loads the deck into the 2540
  carry: 'none', // reader, CPU and printer stand in one room, joined by the channel
  route: 'machine', // the program prints one letter for each name card
  hold: 'machine', // main storage: one byte a character, in EBCDIC
  deliver: 'person', // the operator tears the printout off the 1403
  decode: 'machine', // the 1403 prints the EBCDIC bytes as characters
  understand: 'person',
  reply: 'none',
};

export interface Run360 {
  model: '30' | '75';
  t0: Time;
  t1: Time | null;
  /** The program's bytes as loaded (to show it was not changed). */
  program: number[];
  /** What the run printed: every line as the channel's EBCDIC bytes. */
  records: number[][];
  instructions: number;
  steps: number;
  /** CPU time on instructions and interruptions (not waiting), µs. */
  busyUs: number;
  letters: number;
  done: boolean;
}

export interface Rig {
  readonly spec: ModelSpec;
  readonly cpu: System360;
  readonly runner: CpuRunner<System360>;
  readonly reader: Reader2540;
  readonly printer: Printer1403;
  readonly runs: Run360[];
  /** The program in storage now (null before the first load). */
  loaded: number[] | null;
}

export interface WordBytes {
  /** The word's address (a multiple of 4). */
  address: number;
  bytes: { address: number; value: number; bits: string; char: string }[];
  /** The four bytes as one 32-bit number. */
  value: number;
}

export interface F4Model extends StationModel {
  readonly program: Assembly;
  readonly m30: Rig;
  readonly m75: Rig;
  readonly rigs: Rig[];
  readonly changed: Emitter<void>;
  /** The data deck: the letter's cards, the /* card, the name cards. */
  readonly deck: string[];
  /** Load the program into a model's storage and the deck into its reader, and start it. */
  run(which: '30' | '75'): boolean;
  runBoth(): void;
  stop(which: '30' | '75'): void;
  /** Are the two models' last runs byte for byte the same? */
  compare(): { both: boolean; identical: boolean; sameProgram: boolean; instr: [number, number]; steps: [number, number]; busyUs: [number, number]; elapsed: [number, number] } | null;
  /** A word of a model's storage as its four addressed bytes. */
  word(which: '30' | '75', address: number): WordBytes;
  /** Change a byte of the program in one model's storage (a patch): the run is no longer the same program. */
  patch(which: '30' | '75', address: number, value: number): void;
  status(which: '30' | '75'): string;
  setTrace(on: boolean): void;
}

/** The letter's cards: the message in lines of at most 60 characters (029 keys, capitals), at most ten. */
export function letterCards(text: string): string[] {
  const words = foldEbcdic(text).split(' ').filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (let w of words) {
    while (w.length > MAILER_LINE) {
      if (cur) lines.push(cur);
      lines.push(w.slice(0, MAILER_LINE));
      w = w.slice(MAILER_LINE);
      cur = '';
    }
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= MAILER_LINE) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, MAILER_MAX_LINES);
}

/** Text as the 029 keypunch can punch it: capitals, the characters it has keys for. */
export function foldEbcdic(text: string): string {
  return decodeEbcdic(encodeEbcdic(text.toUpperCase().replace(/\s+/g, ' ')));
}

export function createF4(ctx: ModelContext): F4Model {
  const { sim, courier, wire, paper } = ctx;
  sim.clockStart = 9;
  sim.calendar = { year: 1966, month: 3, day: 14 };
  const changed = new Emitter<void>();
  const program = mailer();

  // --- the two rigs ------------------------------------------------------------------------------------------
  const rig = (spec: ModelSpec, withPaper: boolean): Rig => {
    const cpu = new System360(spec);
    const reader = new Reader2540(sim);
    const printer = new Printer1403(sim);
    cpu.attach(reader);
    cpu.attach(printer);
    const runner = new CpuRunner(sim, cpu, withPaper ? { paper } : {});
    return { spec, cpu, runner, reader, printer, runs: [], loaded: null };
  };
  const m30 = rig(MODEL_30, true);
  const m75 = rig(MODEL_75, false);
  const rigs = [m30, m75];
  const rigOf = (w: '30' | '75') => (w === '30' ? m30 : m75);

  // --- the deck: the letter, /*, the names ---------------------------------------------------------------------
  const start = courier.remaining() || courier.message?.text || 'MEET ME AT NOON.';
  let letter = letterCards(start);
  const deck: string[] = [...letter, '/*', ...NAMES];

  // --- the Wire lens: each model's instructions, the channel's traffic --------------------------------------------
  wire.span = sec(2);
  const tracks = rigs.map((r) => ({
    cpu: wire.track({ id: `cpu${r.spec.id}`, label: `Model ${r.spec.id}: CPU busy`, kind: 'digital', high: 'busy', low: 'wait' }),
    chan: wire.track({ id: `chan${r.spec.id}`, label: `Model ${r.spec.id}: channel`, kind: 'digital', high: 'device', low: '' }),
  }));
  const bytesLog = wire.bytes({ id: 'storage', label: 'Card bytes into storage (Model 30), EBCDIC' });
  tracks.forEach((t) => {
    t.cpu.push(0, 0);
    t.chan.push(0, 0);
  });
  let detail = true;
  let since = 0;
  rigs.forEach((r, k) => {
    const t = tracks[k];
    r.runner.cycle.on((rec) => {
      if (!detail) return;
      // the CPU was busy only for the instruction's own time: a wait before it (the wait state) is the channel's
      const t0 = rec.t0 + (rec.waitUs ?? 0);
      t.cpu.push(1, t0);
      t.cpu.push(0, rec.t1);
      if (rec.decoded.op !== 'WAIT') t.cpu.mark(t0, rec.t1, rec.decoded.op === 'I/O interruption' ? 'I/O' : rec.decoded.op, 0);
      if (++since > 500) {
        since = 0;
        trimWire(wire);
      }
    });
    r.reader.reader.sensed.on(({ card, t: when }) => {
      t.chan.push(1, when - ms(40));
      t.chan.push(0, when);
      t.chan.mark(when - ms(40), when, (card.label || '').slice(0, 14), 1);
      if (k === 0) bytesLog.push(card.ibmText('029').trimEnd() + '\n', 'rx', when);
    });
    r.printer.printer.printed.on((l) => {
      t.chan.push(1, l.t0);
      t.chan.push(0, l.t1);
      t.chan.mark(l.t0, l.t1, l.text.slice(0, 14) || '(blank)', 1);
    });
    r.runner.changed.on((s) => {
      const run = r.runs[r.runs.length - 1];
      if (s === 'halted' && run && !run.done) {
        run.done = true;
        run.t1 = sim.now;
        run.records = r.printer.records.map((x) => [...x]);
        run.instructions = r.cpu.instructions;
        run.steps = r.cpu.steps;
        run.busyUs = r.cpu.busyUs;
        run.letters = r.printer.records.filter((x) => x.length && decodeEbcdic(x).startsWith('DEAR FRIEND')).length;
        finished(r, run);
      }
      changed.emit();
    });
  });

  // --- the message ------------------------------------------------------------------------------------------------
  let carrying: { chars: number; text: string; rig: Rig } | null = null;
  const finished = (r: Rig, run: Run360) => {
    if (!carrying || carrying.rig !== r) return;
    const lines = run.records.map((x) => decodeEbcdic(x).trimEnd());
    const at = lines.findIndex((l) => l === 'DEAR FRIEND,');
    if (at < 0) return;
    const body = lines.slice(at + 1, at + 1 + letter.length).join(' ');
    const got = (/^\s/.test(carrying.text) ? ' ' : '') + body + (/\s$/.test(carrying.text) && body ? ' ' : '');
    courier.receive(got);
    courier.record('hold', 'machine', `main storage of the Model ${r.spec.id}`, `the letter as EBCDIC bytes at ${hex6(program.symbols.get('TEXT')!.value)}: ${letter.map((l) => l.slice(0, 12)).join(' / ')}…`);
    courier.record('route', 'machine', 'the mailing program', `${run.letters} letters, one for each name card`);
    courier.record('decode', 'machine', `the 1403 on the Model ${r.spec.id}`, got.trim());
    sim.after(sec(30), () => {
      courier.record('deliver', 'person', 'the operator', 'the printout torn off the 1403', `${run.letters} letters`);
      courier.record('understand', 'person', 'your friend', got.trim());
      changed.emit();
    }, 'the operator tears off the printout');
    carrying = null;
  };

  const runOn = (which: '30' | '75'): boolean => {
    const r = rigOf(which);
    if (r.runner.running) return false;
    r.runner.abort();
    // the program into storage (from the object deck, as the IPL would put it), the deck into the hopper
    r.cpu.load(program.bytes, program.origin, 'loader');
    r.loaded = [...program.bytes];
    r.reader.clear();
    r.reader.load(deck.map((t) => PunchedCard.ibm(t, '029', t)));
    r.cpu.instructions = 0;
    r.cpu.steps = 0;
    r.cpu.busyUs = 0;
    r.printer.records.length = 0;
    r.printer.printer.tearOff();
    r.cpu.start(startPsw(program.entry));
    r.runs.push({ model: which, t0: sim.now, t1: null, program: r.cpu.bytes(program.origin, program.bytes.length), records: [], instructions: 0, steps: 0, busyUs: 0, letters: 0, done: false });
    // a deck whose letter is the rest of the message carries it
    const rem = courier.remaining();
    if (!carrying && rem && letterCards(rem).join(' ') === letter.join(' ')) {
      const n = Array.from(rem).length;
      courier.advance(n);
      courier.record('send', 'person', 'the operator', `the deck in the 2540's hopper: ${letter.length} letter cards, /*, ${NAMES.length} names`);
      carrying = { chars: n, text: rem, rig: r };
    }
    r.runner.resetCount();
    r.runner.run();
    changed.emit();
    return true;
  };

  const carry = (opts: { maxChars?: number } = {}) => {
    const rem = Array.from(courier.remaining());
    if (!rem.length || carrying) return;
    const n = Math.min(rem.length, opts.maxChars ?? rem.length);
    const text = rem.slice(0, n).join('');
    letter = letterCards(text);
    deck.splice(0, deck.length, ...letter, '/*', ...NAMES);
    // the keypunch operator punches the letter, card by card, at a person's pace
    let t = 0;
    const chars = Array.from(text);
    const perChar = KEY_US;
    let punched = '';
    chars.forEach((ch, i) => {
      t += perChar;
      sim.after(t, () => {
        punched += ch;
        courier.advance(1);
        courier.record('encode', 'person', 'the keypunch operator at an IBM 029', foldEbcdic(punched));
      }, 'a key on the 029');
      if (i === chars.length - 1) t += CARD_US * letter.length;
    });
    const r = m30;
    carrying = { chars: n, text, rig: r };
    sim.after(t + LOAD_US, () => {
      courier.record('send', 'person', 'the operator', `the deck in the 2540’s hopper: ${letter.length} letter cards, /*, ${NAMES.length} names`);
      runOn('30');
    }, 'the operator loads the deck and presses START');
  };

  // the program is in both models' storage from the start (the operator loaded it), the deck in each reader
  for (const r of rigs) {
    r.cpu.load(program.bytes, program.origin, 'loader');
    r.loaded = [...program.bytes];
  }

  const adapter: StationAdapter = {
    does: DOES,
    code: 'EBCDIC (one byte a character), punched in the 029 card code',
    encode: (text) => encodeEbcdic(text.toUpperCase()),
    decode: (units) => decodeEbcdic(units),
    carry,
  };

  const lastRun = (r: Rig) => r.runs[r.runs.length - 1] ?? null;

  const model: F4Model = {
    adapter,
    program,
    m30,
    m75,
    rigs,
    changed,
    deck,
    run: runOn,
    runBoth() {
      runOn('30');
      runOn('75');
    },
    stop(which) {
      const r = rigOf(which);
      r.runner.stop();
      r.cpu.halt('stopped by the operator');
      changed.emit();
    },
    compare() {
      const a = lastRun(m30);
      const b = lastRun(m75);
      if (!a || !b || !a.done || !b.done) return null;
      const same = (x: number[][], y: number[][]) => x.length === y.length && x.every((l, i) => l.length === y[i].length && l.every((v, j) => v === y[i][j]));
      const sameProgram = a.program.length === b.program.length && a.program.every((v, i) => v === b.program[i]);
      return {
        both: true,
        identical: same(a.records, b.records),
        sameProgram,
        instr: [a.instructions, b.instructions],
        steps: [a.steps, b.steps],
        busyUs: [a.busyUs, b.busyUs],
        elapsed: [(a.t1 ?? 0) - a.t0, (b.t1 ?? 0) - b.t0],
      };
    },
    word(which, address) {
      // a fullword: four bytes on a boundary of four, the most significant first (the byte part's rule)
      const cpu = rigOf(which).cpu;
      return wordAt({ read: (a) => cpu.byte(a) }, address, { size: 4, endian: 'big', align: true, charOf: ebcdicChar });
    },
    patch(which, address, value) {
      rigOf(which).cpu.putByte(address, value, 'a patch on the console');
      changed.emit();
    },
    status(which) {
      const r = rigOf(which);
      const run = lastRun(r);
      if (!run) return 'idle: no program loaded';
      if (r.runner.state === 'waiting') return `running: in the wait state for the ${r.reader.busy ? '2540' : '1403'} (${r.cpu.instructions.toLocaleString('en-US')} instructions so far)`;
      if (r.runner.running) return `running: ${r.cpu.instructions.toLocaleString('en-US')} instructions, ${r.cpu.steps.toLocaleString('en-US')} ${r.spec.microcoded ? 'ROS cycles' : 'cycles'}`;
      if (run.done) return `done: ${run.letters} letters, ${run.instructions.toLocaleString('en-US')} instructions in ${run.steps.toLocaleString('en-US')} ${r.spec.microcoded ? 'ROS cycles' : 'cycles'}`;
      return r.cpu.haltReason ?? 'stopped';
    },
    setTrace(on) {
      detail = on;
      m30.runner.trace = on;
    },
    state() {
      const c = model.compare();
      return {
        m30: model.status('30'),
        m75: model.status('75'),
        runs30: m30.runs.length,
        runs75: m75.runs.length,
        identical: c?.identical ?? null,
        sameProgram: c?.sameProgram ?? null,
        steps: c?.steps ?? null,
        instructions: c?.instr ?? null,
        letter,
      };
    },
    dispose() {
      for (const r of rigs) {
        r.runner.dispose();
        r.reader.dispose();
        r.printer.dispose();
      }
      changed.clear();
    },
  };
  return model;
}
