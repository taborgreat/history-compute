/**
 * The Difference Engine, headless: columns of figure wheels (the gear part's
 * DigitWheels with Babbage's 'warned' carriage), a crank, and the four turns
 * of the crank that make one result.
 *
 * One cycle, as Difference Engine No. 2 does it (Swade 2005; Wikipedia,
 * "Difference engine", after the Science Museum's description):
 *   turn 1  every odd difference column is added into the column on its left
 *           (D1 into the table column, D3 into D2, D5 into D4, D7 into D6): each
 *           giving wheel is turned back to zero, and through a sector its
 *           count turns the receiving wheel on. A receiving wheel that passes
 *           from 9 to 0 trips its warning lever: a carry is owed.
 *   turn 2  carriage on those columns: carry arms set in a helix on the
 *           carriage axis sweep up the column from the units, and wherever a
 *           warning is set the wheel above is turned on one; a carry that turns
 *           a 9 to 0 sets that wheel's warning in time for the next arm up
 *           ("successive carriage"). The giving columns are restored.
 *   turn 3  every even difference is added into the odd column on its left
 *           (D2 into D1, D4 into D3, D6 into D5); the table column goes to the
 *           printer (No. 2) or a person copies it (No. 1).
 *   turn 4  carriage on the odd columns; the even columns are restored.
 * Negative numbers are tens complements on the wheels.
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { DigitWheels } from '../../parts/gear';
import { fromWheels, setupValues, toWheels, type Law } from './diff';

export interface DEDesign {
  id: 'de1' | 'de2';
  name: string;
  columns: number;
  digits: number;
  /** Prints the table column (No. 2: 30 places on a paper roll, and a stereotype mould). */
  printer: boolean;
  printPlaces: number;
  /** One turn of the crank, µs. */
  turnUs: Time;
}

/**
 * The 1832 demonstration piece of Difference Engine No. 1: 18 figure wheels in
 * three columns (the table and two differences), six figures each, about 2,000
 * parts (Science Museum). It had no printer. Its pace is ASSUMED from Babbage's
 * first small engine of 1822: "thirty numbers … in two minutes and thirty
 * seconds", 5 s a result, here 4 turns of 1.25 s.
 */
export const DE1: DEDesign = { id: 'de1', name: 'Difference Engine No. 1, the 1832 demonstration piece', columns: 3, digits: 6, printer: false, printPlaces: 0, turnUs: ms(1250) };

/**
 * Difference Engine No. 2, as built by the Science Museum (1985–1991): eight
 * columns of 31 figure wheels (the table and seven differences), four turns of
 * the crank a result, one result every 6 seconds once eased with use; it
 * prints 30 places (Swade 2005).
 */
export const DE2: DEDesign = { id: 'de2', name: 'Difference Engine No. 2 (designed 1847–49, built 1991)', columns: 8, digits: 31, printer: true, printPlaces: 30, turnUs: ms(1500) };

export const TURNS_PER_RESULT = 4;

export interface TableLine {
  /** 1-based line of the table. */
  n: number;
  x: bigint;
  /** The table column as its wheels show it, and read as a signed number. */
  wheels: bigint;
  value: bigint;
  /** When the printer printed it (No. 2) or the copyist began writing it (No. 1). */
  t: Time;
  /** No. 1: when the copyist had written it down. */
  writtenAt: Time;
}

/** A giving column's stroke, for the view: its wheels turn back to zero and are restored. */
export interface GiveStroke {
  column: number;
  digits: number[];
  t0: Time;
  /** One tooth's time (the receiving wheel's step), µs. */
  tooth: Time;
  restoreFrom: Time;
  restoreTo: Time;
}

export class DifferenceEngine {
  readonly columns: DigitWheels[];
  /** The crank's angle in turns (continuous). */
  readonly crank: Motion;
  /** Which quarter of the cycle the next turn does (0–3). */
  phase = 0;
  turns = 0;
  results = 0;
  readonly lines: TableLine[] = [];
  /** The law and the first x the wheels are set for (null until set up). */
  table: { f: Law; x0: bigint; label: string } | null = null;
  readonly giving = new Map<number, GiveStroke>();
  /** Per column: when its carriage sweep began (for the helix), or null. */
  readonly carriageAt: (Time | null)[];
  readonly turned = new Emitter<{ phase: number; t: Time }>();
  readonly printed = new Emitter<TableLine>();
  readonly cycled = new Emitter<{ n: number; t: Time }>();
  readonly changed = new Emitter<void>();
  /** The copyist's pace (No. 1): a figure every 1.4 s, ASSUMED from Babbage's 1822 letter (his friend kept up until the numbers had four figures). */
  copyPerFigure: Time = ms(1400);
  private copyFreeAt = 0;
  /** When a setup waiting for the wheels to rest will happen, or null. */
  private setupAt: Time | null = null;
  private busyUntil = 0;
  private toTurn = 0;
  private onDone: (() => void) | null = null;
  private events: EventHandle[] = [];

  readonly design: DEDesign;

  constructor(
    readonly sim: Sim,
    design: DEDesign,
  ) {
    this.design = { ...design };
    const sweep = (design.turnUs * 0.9) / design.digits;
    this.columns = Array.from(
      { length: design.columns },
      (_, j) =>
        new DigitWheels(sim, {
          name: j === 0 ? 'table column' : `difference ${j}`,
          wheels: design.digits,
          carry: 'warned',
          timing: { kick: sweep * 0.6, sweep },
          labels: Array.from({ length: design.digits }, (_, i) => `10^${i}`),
        }),
    );
    this.crank = new Motion(sim, 0);
    this.carriageAt = this.columns.map(() => null);
  }

  get turnUs(): Time {
    return this.design.turnUs;
  }

  /** A faster or slower hand on the crank: the carriage sweep still fits in one turn. */
  setTurn(us: Time): void {
    this.design.turnUs = Math.max(1000, us);
    const sweep = (this.design.turnUs * 0.9) / this.design.digits;
    for (const c of this.columns) {
      c.timing.sweep = sweep;
      c.timing.kick = sweep * 0.6;
    }
    this.changed.emit();
  }

  /** True while the crank is turning. */
  get busy(): boolean {
    return this.sim.now < this.busyUntil;
  }

  get running(): boolean {
    return this.toTurn > 0 || this.busy;
  }

  /** A column's value, signed (tens complement read back). */
  value(col: number): bigint {
    return fromWheels(this.columns[col].valueBig(), this.design.digits);
  }

  /** The next x the engine will give. */
  get nextX(): bigint | null {
    return this.table ? this.table.x0 + BigInt(this.results) : null;
  }

  /** Every carry the columns have made, the longest ripple, and carries lost off the top. */
  carryStats(): { carries: number; longest: number; overflows: number } {
    return {
      carries: this.columns.reduce((s, c) => s + c.carries, 0),
      longest: Math.max(0, ...this.columns.map((c) => c.longestRipple)),
      overflows: this.columns.reduce((s, c) => s + c.overflows, 0),
    };
  }

  /**
   * Set the columns by hand (the locks off) for the table of f from x0: the
   * engine's next result will be f(x0). Values too big for the wheels wrap
   * (only the lowest figures are kept).
   */
  setup(f: Law, x0: number | bigint, label: string): void {
    this.stop();
    // never set wheels that are still turning: wait for the crank and the carriage to come to rest
    const quiet = Math.max(this.busyUntil, ...this.columns.map((c) => c.settledAt));
    if (this.sim.now < quiet) {
      this.setupAt = quiet;
      this.later(quiet, () => this.setup(f, x0, label), 'the columns set by hand');
      return;
    }
    this.setupAt = null;
    const vals = setupValues(f, this.design.columns, x0);
    this.columns.forEach((c, j) => c.setValue(toWheels(vals[j], this.design.digits)));
    this.table = { f, x0: BigInt(x0), label };
    this.phase = 0;
    this.results = 0;
    // a new table: a fresh sheet (No. 2's paper roll; No. 1's copyist starts a new page)
    this.lines.length = 0;
    this.copyFreeAt = this.sim.now;
    this.giving.clear();
    this.carriageAt.fill(null);
    this.changed.emit();
  }

  /** One turn of the crank: the next quarter of the cycle. Returns when it ends (or now if already turning). */
  turn(): Time {
    if (this.busy) return this.busyUntil;
    const T = this.design.turnUs;
    const t0 = this.sim.now;
    const ph = this.phase;
    this.crank.go(Math.round(this.crank.target) + 1, T, 'linear');
    this.busyUntil = t0 + T;
    const n = this.design.columns;
    if (ph === 0 || ph === 2) {
      // addition: odd into even (turn 1), even into odd (turn 3)
      for (let j = ph === 0 ? 1 : 2; j < n; j += 2) {
        const give = this.columns[j].digits();
        this.giving.set(j, { column: j, digits: give, t0, tooth: T / 2 / 10, restoreFrom: t0 + T, restoreTo: t0 + 2 * T });
        this.columns[j - 1].add(give, { duration: T });
      }
      if (ph === 2) this.output(t0);
    } else {
      // carriage on the columns that just received; the givers are restored
      for (let c = ph === 1 ? 0 : 1; c < n; c += 2) {
        if (c % 2 === (ph === 1 ? 0 : 1) && this.receives(c)) {
          this.carriageAt[c] = t0;
          this.columns[c].sweep();
        }
      }
    }
    this.later(t0 + T, () => {
      this.turns++;
      this.phase = (ph + 1) % TURNS_PER_RESULT;
      if (ph === 1 || ph === 3) for (const [j, g] of this.giving) if (g.restoreTo <= this.sim.now) this.giving.delete(j);
      if (this.phase === 0) {
        this.results++;
        this.cycled.emit({ n: this.results, t: this.sim.now });
      }
      this.turned.emit({ phase: ph, t: this.sim.now });
      this.changed.emit();
      if (this.toTurn > 0) {
        this.toTurn--;
        if (this.toTurn > 0) this.turn();
        else this.finish();
      }
    }, `crank turn ${ph + 1} of 4`);
    this.changed.emit();
    return t0 + T;
  }

  /** Turn on until `results` more results are made (finishing any cycle under way first). */
  run(results: number, then?: () => void): void {
    if (this.setupAt !== null) {
      // the columns are about to be set: start once they are
      const at = this.setupAt;
      this.later(at, () => this.run(results, then), 'start turning');
      return;
    }
    const turnsLeftInCycle = (TURNS_PER_RESULT - this.phase) % TURNS_PER_RESULT;
    this.toTurn = turnsLeftInCycle + Math.max(0, Math.round(results)) * TURNS_PER_RESULT;
    this.onDone = then ?? null;
    if (this.toTurn === 0) return this.finish();
    if (!this.busy) this.turn();
  }

  /** Turn on to the end of the cycle under way (if any). */
  finishCycle(then?: () => void): void {
    this.run(0, then);
  }

  stop(): void {
    this.toTurn = 0;
    this.onDone = null;
  }

  dispose(): void {
    for (const e of this.events) this.sim.cancel(e);
    this.printed.clear();
    this.turned.clear();
    this.cycled.clear();
    this.changed.clear();
  }

  /** A column receives additions (every column but the highest difference). */
  private receives(c: number): boolean {
    return c < this.design.columns - 1;
  }

  private finish(): void {
    const fn = this.onDone;
    this.onDone = null;
    fn?.();
  }

  /** Turn 3: the table column goes to the printer, or to the copyist. */
  private output(t: Time): void {
    if (!this.table) return;
    const wheels = this.columns[0].valueBig();
    const value = fromWheels(wheels, this.design.digits);
    const n = this.lines.length + 1;
    const x = this.table.x0 + BigInt(this.results);
    let writtenAt = t;
    if (!this.design.printer) {
      const figures = value.toString().replace('-', '').length;
      const start = Math.max(t, this.copyFreeAt);
      writtenAt = start + figures * this.copyPerFigure;
      this.copyFreeAt = writtenAt;
    }
    const line: TableLine = { n, x, wheels, value, t, writtenAt };
    this.lines.push(line);
    this.later(writtenAt, () => this.printed.emit(line), this.design.printer ? 'the printer prints a line' : 'the copyist writes a number');
  }

  /** When the copyist will have caught up (No. 1). */
  get copyistDoneAt(): Time {
    return this.copyFreeAt;
  }

  private later(t: Time, fn: () => void, label: string): void {
    const h = this.sim.at(t, () => {
      this.events = this.events.filter((x) => x !== h);
      fn();
    }, label);
    this.events.push(h);
  }
}
