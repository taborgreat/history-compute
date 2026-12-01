/**
 * The accounting machine: an IBM 402 (1948), headless. Everything it does is
 * what its control panel (the plugboard part) is wired to do.
 *
 * The card feed: a card goes from the hopper past the SECOND READING brushes
 * and, on the next cycle, past THIRD READING, then to the stacker. On each
 * card cycle the machine:
 *   1. gives out the holes of the card at second reading and of the card at
 *      third reading at their reading hubs, an impulse on every CARD CYCLES
 *      and ALL CYCLES hub, and follows them through the panel;
 *   2. adds into every counter whose COUNTER CONTROL PLUS got an impulse what
 *      reached its COUNTER ENTRY (a wheel starts at the first digit impulse,
 *      9-edge first, and turns until 0-time), and gives out what it added at
 *      its COUNTER EXIT;
 *   3. compares the two sides of every comparing position: where they differ,
 *      COMPARING EXIT gives an impulse;
 *   4. prints a line if LIST got an impulse, each typebar printing what reached
 *      its print entry;
 *   5. if a PROGRAM START got an impulse, stops feeding after this card and
 *      takes a total cycle for each level up to it (minor, then intermediate,
 *      then major): the PROGRAM hubs of that level emit, and every counter
 *      whose TOTAL is impulsed reads out through COUNTER EXIT and resets to 0.
 * After the last card, a FINAL TOTAL cycle if the FINAL TOTAL hubs are wired.
 *
 * Speeds (Wikipedia, "IBM 402"; K. Shirriff, righto.com 2017): cards at up
 * to 150 a minute (400 ms a card cycle) when not listing; printing up to 100
 * lines a minute, so a cycle that prints takes 600 ms.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { PULSE, Plugboard, type HubId, type Routed } from '../../parts/plugboard';
import { CardDeck, type PunchedCard } from '../../parts/punched-card';
import { alphaChar, columnBits, digitOf, numericChar, ROW_MASK, rowBit } from './cards';
import { ALPHA_BARS, COMPARE_POSITIONS, COUNTERS, hub, LEVELS, NUMERIC_BARS, PANEL_402, type Level } from './panel';

/** A card cycle that does not print: 150 cards a minute. */
export const CARD_CYCLE_US: Time = ms(400);
/** A cycle that prints: 100 lines a minute. */
export const PRINT_CYCLE_US: Time = ms(600);

/** The total marks printed at the right of a total line (the Bench's choice: see the Then panel). */
export const TOTAL_MARK: Record<Level, string> = { minor: '*', inter: '**', major: '***', final: '****' };

export interface Counter {
  readonly name: string;
  readonly size: number;
  /** Wheels, high order first. */
  readonly wheels: number[];
  /** Additions so far (for the Inside card), totals read out, carries lost off the top. */
  adds: number;
  readouts: number;
  overflows: number;
}

export interface PrintedLine {
  n: number;
  t: Time;
  /** 88 typebars: 43 alphamerical, then 45 numerical. */
  text: string;
  /** '*' … on a total line. */
  mark: string;
  kind: 'card' | 'total';
  level?: Level;
  /** The card at third reading when it printed (card lines). */
  card?: PunchedCard;
  /** Each typebar's impulse, for tracing a column through the panel. */
  bars: number[];
}

export interface CycleInfo {
  n: number;
  t: Time;
  kind: 'card' | 'total' | 'run-in';
  level?: Level;
  second: PunchedCard | null;
  third: PunchedCard | null;
  /** Counters that added this cycle, and what. */
  added: { counter: string; value: number }[];
  /** Counters read out this cycle, and their totals. */
  readout: { counter: string; value: number }[];
  /** Comparing positions found unequal. */
  unequal: number[];
  /** Program level started by this card cycle (null: none). */
  programStart: Level | null;
  printed: PrintedLine | null;
  duration: Time;
}

export class AccountingMachine {
  readonly board = new Plugboard(PANEL_402);
  readonly counters: Counter[] = COUNTERS.map((c) => ({ name: c.name, size: c.size, wheels: Array.from({ length: c.size }, () => 0), adds: 0, readouts: 0, overflows: 0 }));
  readonly hopper = new CardDeck();
  readonly stacker: PunchedCard[] = [];
  /** The cards under the second and third reading brushes. */
  second: PunchedCard | null = null;
  third: PunchedCard | null = null;
  readonly report: PrintedLine[] = [];
  readonly cycled = new Emitter<CycleInfo>();
  readonly stopped = new Emitter<{ t: Time; why: string }>();
  readonly changed = new Emitter<void>();
  cycles = 0;
  cardsRead = 0;
  running = false;
  /** When the run started and ended (sim time). */
  runStart: Time | null = null;
  runEnd: Time | null = null;
  /** Why it last stopped. */
  why = '';
  /** The cycle under way: what it is and when it started and ends (for the view). */
  cycle: { kind: CycleInfo['kind']; level?: Level; t0: Time; t1: Time } | null = null;
  private pending: Level[] = [];
  private finalDone = false;
  private next: EventHandle | null = null;
  private lineNo = 0;

  constructor(private readonly sim: Sim) {}

  counter(name: string): Counter | undefined {
    return this.counters.find((c) => c.name === name);
  }

  /** A counter's value now. */
  value(name: string): number {
    const c = this.counter(name);
    return c ? c.wheels.reduce((v, d) => v * 10 + d, 0) : 0;
  }

  /** Put cards in the hopper (behind what is there). */
  load(cards: readonly PunchedCard[]): void {
    this.hopper.addAll([...cards]);
    this.changed.emit();
  }

  /** Clear the counters to 0, the paper to a fresh form, and the cards back out (a new run). */
  reset(): void {
    this.stop('reset');
    for (const c of this.counters) {
      c.wheels.fill(0);
      c.adds = c.readouts = c.overflows = 0;
    }
    this.report.length = 0;
    this.lineNo = 0;
    this.second = this.third = null;
    this.pending = [];
    this.finalDone = false;
    this.runStart = this.runEnd = null;
    this.changed.emit();
  }

  /** Press START: the feed runs until the hopper is empty and the last totals are taken. */
  start(): void {
    if (this.running) return;
    if (!this.board.panel) {
      this.why = 'no control panel in the machine';
      this.stopped.emit({ t: this.sim.now, why: this.why });
      return;
    }
    if (!this.hopper.length && !this.second && !this.third && !this.pending.length) return;
    this.running = true;
    this.finalDone = false;
    this.why = '';
    this.runStart ??= this.sim.now;
    this.runEnd = null;
    this.schedule(0);
    this.changed.emit();
  }

  stop(why = 'stopped'): void {
    this.sim.cancel(this.next);
    this.next = null;
    if (this.running) {
      this.running = false;
      this.why = why;
      this.cycle = null;
      this.stopped.emit({ t: this.sim.now, why });
      this.changed.emit();
    }
  }

  dispose(): void {
    this.sim.cancel(this.next);
    this.cycled.clear();
    this.stopped.clear();
    this.changed.clear();
  }

  private schedule(after: Time): void {
    this.next = this.sim.after(after, () => this.step(), 'the accounting machine takes a cycle');
  }

  private step(): void {
    this.next = null;
    if (!this.running) return;
    if (!this.board.panel) {
      this.stop('the control panel was taken out');
      return;
    }
    let info: CycleInfo;
    if (this.pending.length) info = this.totalCycle(this.pending.shift()!);
    else {
      // the feed: the card at third reading goes to the stacker, the next one moves up
      if (this.third) this.stacker.push(this.third);
      this.third = this.second;
      this.second = this.hopper.length ? this.hopper.remove(0) : null;
      if (!this.third && !this.second) {
        if (!this.finalDone && this.finalWired()) {
          this.finalDone = true;
          info = this.totalCycle('final');
        } else {
          this.running = false;
          this.cycle = null;
          this.runEnd = this.sim.now;
          this.why = 'the last card is through';
          this.stopped.emit({ t: this.sim.now, why: this.why });
          this.changed.emit();
          return;
        }
      } else info = this.cardCycle();
    }
    this.cycles++;
    this.cycle = { kind: info.kind, level: info.level, t0: this.sim.now, t1: this.sim.now + info.duration };
    this.cycled.emit(info);
    this.changed.emit();
    this.schedule(info.duration);
  }

  private finalWired(): boolean {
    const p = this.board.panel;
    return !!p && p.wires.some((w) => w.a.startsWith('final.') || w.b.startsWith('final.'));
  }

  private cardCycle(): CycleInfo {
    const second = this.second;
    const third = this.third;
    const n = this.cycles + 1;
    const src: [HubId, number][] = [];
    if (second) for (let c = 1; c <= 80; c++) src.push([hub.second(c), columnBits(second, c)]);
    if (third) {
      for (let c = 1; c <= 80; c++) src.push([hub.third(c), columnBits(third, c)]);
      // CARD CYCLES and ALL CYCLES emit while a card passes third reading (not on the run-in, when the
      // first card has only reached second reading)
      for (let k = 1; k <= 8; k++) src.push([hub.cardCycles(k), PULSE]);
      for (let k = 1; k <= 4; k++) src.push([hub.allCycles(k), PULSE]);
      this.cardsRead++;
    }
    const r1 = this.board.route(src);
    // counters told to add
    const added: CycleInfo['added'] = [];
    const echo: [HubId, number][] = [];
    if (third)
      for (const c of this.counters) {
        if (!r1.live(hub.plus(c.name))) continue;
        let value = 0;
        let any = false;
        const digits: (number | null)[] = [];
        for (let p = 1; p <= c.size; p++) {
          const d = digitOf(r1.at(hub.entry(c.name, p)));
          digits.push(d);
          if (d !== null) {
            any = true;
            echo.push([hub.exit(c.name, p), rowBit(d)]);
          }
          value = value * 10 + (d ?? 0);
        }
        if (any) {
          this.add(c, value);
          added.push({ counter: c.name, value });
        }
      }
    // comparing: the two sides of each position
    const unequal: number[] = [];
    if (third)
      for (let p = 1; p <= COMPARE_POSITIONS; p++) {
        const a = r1.at(hub.cmpA(p)) & ROW_MASK;
        const b = r1.at(hub.cmpB(p)) & ROW_MASK;
        if (a !== b) {
          unequal.push(p);
          echo.push([hub.cmpExit(p), PULSE]);
        }
      }
    const r2 = echo.length ? this.board.route([...src, ...echo]) : r1;
    let start: Level | null = null;
    if (third) for (const l of LEVELS) if (r2.live(hub.pstart(l as Exclude<Level, 'final'>))) start = l;
    if (start) this.pending = LEVELS.slice(0, LEVELS.indexOf(start) + 1);
    const printed = r2.live(hub.list()) ? this.print(r2, 'card', undefined, third ?? undefined) : null;
    return {
      n,
      t: this.sim.now,
      kind: third ? 'card' : 'run-in',
      second,
      third,
      added,
      readout: [],
      unequal,
      programStart: start,
      printed,
      duration: printed ? PRINT_CYCLE_US : CARD_CYCLE_US,
    };
  }

  private totalCycle(level: Level): CycleInfo {
    const n = this.cycles + 1;
    const src: [HubId, number][] = [];
    for (let k = 1; k <= 4; k++) src.push([hub.allCycles(k), PULSE]);
    if (level === 'final') for (let k = 1; k <= 4; k++) src.push([hub.final(k), PULSE]);
    else for (let k = 1; k <= 4; k++) src.push([hub.program(level, k), PULSE]);
    const r1 = this.board.route(src);
    const readout: CycleInfo['readout'] = [];
    const out: [HubId, number][] = [];
    for (const c of this.counters) {
      if (!r1.live(hub.total(c.name))) continue;
      const value = c.wheels.reduce((v, d) => v * 10 + d, 0);
      c.wheels.forEach((d, i) => out.push([hub.exit(c.name, i + 1), rowBit(d)]));
      c.wheels.fill(0);
      c.readouts++;
      readout.push({ counter: c.name, value });
    }
    const r2 = out.length ? this.board.route([...src, ...out]) : r1;
    const printed = r2.live(hub.list()) ? this.print(r2, 'total', level) : null;
    return { n, t: this.sim.now, kind: 'total', level, second: this.second, third: this.third, added: [], readout, unequal: [], programStart: null, printed, duration: PRINT_CYCLE_US };
  }

  private add(c: Counter, value: number): void {
    c.adds++;
    let carry = 0;
    let v = value;
    for (let i = c.size - 1; i >= 0; i--) {
      const s = c.wheels[i] + (v % 10) + carry;
      v = Math.floor(v / 10);
      c.wheels[i] = s % 10;
      carry = s >= 10 ? 1 : 0;
    }
    if (carry || v > 0) c.overflows++;
  }

  private print(r: Routed, kind: PrintedLine['kind'], level?: Level, card?: PunchedCard): PrintedLine {
    const bars: number[] = [];
    let text = '';
    for (let k = 1; k <= ALPHA_BARS; k++) {
      const v = r.at(hub.alpha(k));
      bars.push(v);
      text += alphaChar(v);
    }
    // numerical typebars: zeros to the left of a field's first significant digit are not printed
    const nums: string[] = [];
    for (let k = 1; k <= NUMERIC_BARS; k++) {
      const v = r.at(hub.num(k));
      bars.push(v);
      nums.push(numericChar(v));
    }
    let lead = true;
    for (let k = 0; k < nums.length; k++) {
      if (nums[k] === ' ') {
        lead = true;
        continue;
      }
      const last = k === nums.length - 1 || nums[k + 1] === ' ';
      if (lead && nums[k] === '0' && !last) nums[k] = ' ';
      else lead = false;
    }
    text += nums.join('');
    const line: PrintedLine = { n: ++this.lineNo, t: this.sim.now, text, mark: level ? TOTAL_MARK[level] : '', kind, level, card, bars };
    this.report.push(line);
    return line;
  }
}

/** A printed line as it reads on the form: the 88 typebars and the total mark. */
export function lineText(l: PrintedLine): string {
  return (l.text + ' ' + l.mark).trimEnd();
}

/** The numbers printed in a run of numerical typebars (1-based, inclusive), as a number (NaN if blank). */
export function numberAt(l: PrintedLine, from: number, to: number): number {
  const s = l.text.slice(ALPHA_BARS + from - 1, ALPHA_BARS + to).trim();
  return s ? Number(s) : NaN;
}
