/**
 * E1 v1: the Manchester Baby on the bench. The machine, its panel and runner
 * (src/systems/cpu/machines/baby.ts), the operator who works the switches,
 * the Wire lens (the beats and the digits the store's pick-up plate reads),
 * and the message: its letters keyed into the store as numbers, one to a line,
 * and read back off the monitor tube by a person.
 */
import { ita2Decoder } from '../../codes/ita2';
import type { ModelContext } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { WireTrack } from '../../core/wire';
import { bit } from '../../systems/cpu/bits';
import { Baby, BabyPanel, DIGIT_PERIODS, babyNumber, type DigitPeriodId } from '../../systems/cpu/machines/baby';
import { KILBURN_ORIGINAL, programImage, SEARCH, SEARCH_FIRST, SEARCH_LAST, searchImage, type BabyProgram } from '../../systems/cpu/machines/baby-programs';
import { CpuRunner } from '../../systems/cpu/runner';
import { trimWire } from '../../systems/cpu/trace';
import type { CycleRecord } from '../../systems/cpu/types';
import { codeOf, decodeCodes, messageUnits, type Detail, type E1Common } from './common';
import { BabyOperator } from './operator';

export interface BabyStats {
  cycles: number;
  /** Simulated time the machine has run, µs. */
  runTime: number;
  halted: boolean;
}

export interface BabyStation extends E1Common {
  readonly kind: 'baby';
  readonly baby: Baby;
  readonly panel: BabyPanel;
  readonly operator: BabyOperator;
  /** The program last loaded (by key or at once), or null. */
  program: BabyProgram | null;
  digitPeriod: DigitPeriodId;
  /** Key a program in bit by bit (the operator), or put it in at once (the bench's shortcut). */
  loadProgram(p: BabyProgram, how: 'key' | 'at-once'): void;
  /** The search: the message's first letters from line 22, the letter to find, keyed in or put in at once. */
  loadSearch(target: string, how: 'key' | 'at-once'): void;
  setDigitPeriod(id: DigitPeriodId): void;
  /** Start from line 1: KCC, CS to Run. */
  startProgram(): void;
  stats(): BabyStats;
  /** Instructions run since the program last started. */
  runFrom: { cycles: number; t: number };
}

const DOES: Record<Step, Doer> = {
  write: 'none', // written before it came to the machine
  encode: 'person', // the operator turns each letter into its five-digit teleprinter code
  send: 'person', // and keys it onto the tube, bit by bit, with the typewriter buttons
  carry: 'none', // nothing travels: one machine in one room
  route: 'none',
  hold: 'machine', // the Williams tube store, regenerated over and over
  deliver: 'none',
  decode: 'person', // a person reads the dots and dashes off the monitor tube
  understand: 'person',
  reply: 'none',
};

export function createBabyStation(ctx: ModelContext): BabyStation {
  const { sim, courier, wire, paper } = ctx;
  sim.calendar = { year: 1948, month: 6, day: 21 };
  const digitPeriod: DigitPeriodId = (ctx.params.digitPeriod as DigitPeriodId) ?? 'reference';
  const baby = new Baby({ digitUs: DIGIT_PERIODS[digitPeriod] });
  const runner = new CpuRunner(sim, baby, { paper });
  const panel = new BabyPanel(baby, runner);
  const operator = new BabyOperator(sim, baby, panel);
  const changed = new Emitter<void>();
  baby.changed.on(() => changed.emit());
  panel.changed.on(() => changed.emit());
  operator.changed.on(() => changed.emit());

  // --- the Wire lens: the beats and the digits the pick-up plate reads --------------------------------
  wire.span = baby.barUs * 4;
  const beats = wire.track({ id: 'beats', label: 'Beats', kind: 'digital', high: 'action', low: 'scan' });
  const pickup = wire.track({ id: 'pickup', label: 'Store: pick-up', kind: 'digital', high: 'dash 1', low: 'dot 0' });
  const writes = wire.track({ id: 'writes', label: 'Store written', kind: 'digital', high: 'write', low: '' });
  beats.push(0, 0);
  pickup.push(0, 0);
  writes.push(0, 0);

  let detail: Detail = 'full';
  let sinceTrim = 0;
  const digitTrain = (tr: WireTrack, t0: number, word: number) => {
    const d = baby.digitUs;
    let last = -1;
    for (let k = 0; k < 32; k++) {
      const v = bit(word, k);
      if (v !== last) tr.push(v, t0 + k * d);
      last = v;
    }
    tr.push(0, t0 + 32 * d);
  };
  runner.cycle.on((rec: CycleRecord) => {
    if (detail === 'quiet') return;
    const b = baby.beatUs;
    const t0 = rec.t0;
    beats.push(0, t0);
    beats.push(1, t0 + b);
    beats.push(0, t0 + 2 * b);
    beats.push(1, t0 + 3 * b);
    beats.push(0, rec.t1);
    beats.mark(t0, t0 + b, 'S1', 0);
    beats.mark(t0 + b, t0 + 2 * b, 'A1', 0);
    beats.mark(t0 + 2 * b, t0 + 3 * b, 'S2', 0);
    beats.mark(t0 + 3 * b, rec.t1, 'A2', 0);
    beats.mark(t0, rec.t1, rec.decoded.text, 1);
    if (detail === 'full') {
      digitTrain(pickup, t0 + b, rec.word);
      pickup.mark(t0 + b, t0 + 2 * b, `line ${rec.pc}`, 0);
      if (rec.decoded.addr !== undefined) {
        const w = rec.writes.find((x) => x.addr === rec.decoded.addr);
        digitTrain(pickup, t0 + 3 * b, w ? w.after : baby.store.read(rec.decoded.addr));
        pickup.mark(t0 + 3 * b, rec.t1, `line ${rec.decoded.addr}`, 0);
      }
    }
    for (const w of rec.writes) {
      writes.push(1, t0 + 3 * b);
      writes.push(0, rec.t1);
      writes.mark(t0 + 3 * b, rec.t1, `${w.addr} ← ${babyNumber(w.after)}`, 1);
    }
    if (++sinceTrim > 400) {
      sinceTrim = 0;
      trimWire(wire);
    }
  });

  // --- the message ---------------------------------------------------------------------------------
  let carrying = false;
  const carry = (opts: { maxChars?: number } = {}) => {
    if (carrying) return;
    carrying = true;
    let left = opts.maxChars ?? Infinity;
    const lines = SEARCH_LAST - SEARCH_FIRST + 1;
    const decoder = ita2Decoder({ shift: 'letters' });
    let encodedSoFar = '';
    let readSoFar = '';
    const batch = () => {
      const rest = courier.remaining();
      if (!rest || left <= 0) {
        carrying = false;
        return;
      }
      // up to ten units into lines 22–31, but no more characters than asked for
      const units = messageUnits(rest);
      const take: typeof units = [];
      let chars = 0;
      for (const u of units) {
        if (take.length >= lines) break;
        if (u.char) {
          if (chars >= left) break;
          chars += Array.from(u.char).length;
        }
        take.push(u);
      }
      operator.keyLines(
        take.map((u, i) => ({ line: SEARCH_FIRST + i, value: codeOf(u) })),
        {},
      );
      take.forEach((u, i) => {
        operator.then(() => {
          if (u.char) {
            courier.advance(Array.from(u.char).length);
            left -= Array.from(u.char).length;
          }
          encodedSoFar += (encodedSoFar ? ' ' : '') + u.code;
          courier.record('encode', 'person', 'the operator, with the code card', encodedSoFar);
          courier.record('send', 'person', 'the operator, at the typewriter buttons', `line ${SEARCH_FIRST + i}: ${u.code} (least significant digit first)`);
          courier.record('hold', 'machine', 'the Williams tube store', `dots and dashes on lines ${SEARCH_FIRST}–${SEARCH_FIRST + i}`);
        });
      });
      // a person reads them back off the monitor
      take.forEach((_, i) => {
        operator.readLine(SEARCH_FIRST + i, (value) => {
          const ch = decoder.push(value & 31);
          if (ch) {
            courier.receive(ch);
            readSoFar += ch;
            courier.record('decode', 'person', 'a reader at the monitor tube', readSoFar);
            courier.record('understand', 'person', 'your friend', courier.message?.received ?? readSoFar);
          }
        });
      });
      operator.then(batch);
    };
    batch();
  };

  const adapter: StationAdapter = {
    does: DOES,
    code: 'teleprinter code (ITA2), one letter to a line',
    encode: (text) => messageUnits(text),
    decode: (units) => decodeCodes(units.map(codeOf)),
    carry,
  };

  const runFrom = { cycles: 0, t: 0 };
  runner.changed.on((s) => {
    if (s === 'running' && baby.CI === 0) {
      runFrom.cycles = runner.count;
      runFrom.t = sim.now;
    }
  });

  const model: BabyStation = {
    version: 'v1',
    kind: 'baby',
    machine: baby,
    runner,
    baby,
    panel,
    operator,
    changed,
    adapter,
    program: null,
    digitPeriod,
    runFrom,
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
    loadProgram(p, how) {
      model.program = p;
      const img = programImage(p);
      if (how === 'key') operator.keyImage(img);
      else {
        operator.cancel();
        panel.setCS('stop');
        runner.abort();
        baby.loadImage(img);
        baby.kcc();
        baby.stopFF = false;
      }
      changed.emit();
    },
    loadSearch(target, how) {
      const codes = messageUnits(courier.message?.text ?? '').map(codeOf).slice(0, SEARCH_LAST - SEARCH_FIRST + 1);
      const t = messageUnits(target.toUpperCase().slice(0, 1)).filter((u) => u.char).map(codeOf)[0] ?? 0;
      const img = searchImage(codes, t);
      model.program = SEARCH;
      if (how === 'key') operator.keyImage(img);
      else {
        operator.cancel();
        panel.setCS('stop');
        runner.abort();
        baby.loadImage(img);
        baby.kcc();
        baby.stopFF = false;
      }
      changed.emit();
    },
    setDigitPeriod(id) {
      model.digitPeriod = id;
      baby.digitUs = DIGIT_PERIODS[id];
      wire.span = baby.barUs * 4;
      changed.emit();
    },
    startProgram() {
      operator.start();
    },
    stats() {
      return { cycles: runner.count, runTime: runner.count * baby.barUs, halted: baby.halted };
    },
    state() {
      return {
        version: 'v1',
        machine: baby.name,
        CI: baby.CI,
        A: babyNumber(baby.A),
        PI: baby.PI,
        cycles: runner.count,
        running: runner.running,
        stopped: baby.stopFF,
        neon: baby.stopFF,
        stat: baby.stat,
        cs: panel.cs,
        program: model.program?.id ?? null,
        operator: operator.doing,
        digitUs: baby.digitUs,
      };
    },
    dispose() {
      operator.cancel();
      runner.dispose();
      changed.clear();
    },
  };
  // the bench opens with Kilburn's first program in the store, as the operator left it, ready to run
  if (ctx.params.empty !== true) {
    baby.loadImage(programImage(KILBURN_ORIGINAL));
    model.program = KILBURN_ORIGINAL;
  }
  return model;
}


/** The first program, for tests and the Code lens. */
export const FIRST_PROGRAM = KILBURN_ORIGINAL;
