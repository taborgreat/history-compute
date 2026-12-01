/**
 * The Analytical Engine at diagram level, headless: a store of columns, a mill,
 * and two chains of punched cards read by prisms, as Babbage and Lovelace
 * describe them (Menabrea/Lovelace 1843; Babbage, Passages, 1864):
 *
 *   "The Analytical Engine consists of two parts: 1st. The store in which all
 *   the variables to be operated upon … are placed. 2nd. The mill into which
 *   the quantities about to be operated upon are always brought."
 *   "There are therefore two sets of cards, the first to direct the nature of
 *   the operations to be performed — these are called operation cards: the
 *   other to direct the particular variables on which those cards are required
 *   to operate — these latter are called variable cards." (Passages)
 *
 * Each operation: the operation card is read; variable cards bring two columns
 * of the store into the mill (emptying a column, or leaving it as it was, as
 * the card says); the mill works; a variable card sends the result back to the
 * column (or columns) that receive it. A test operation's result decides the
 * next card: zero ends this Bernoulli number; otherwise, at the end of the
 * cycle, the operation cards are backed to card 13 and the cycle repeats.
 *
 * Times are Babbage's own estimate (Passages, 1864): "Sixty additions or
 * subtractions may be completed and printed in one minute. One multiplication
 * of two numbers, each of fifty figures, in one minute. One division of a
 * number having 100 places of figures by another of 50 in one minute."
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import { CardDeck, CardReader, jacquardFormat, PunchedCard } from '../../parts/punched-card';
import { LOVELACE_MEANT, NOTE_G, runOp, type NoteGOptions, type Op, type RunOp } from './noteg';
import { Q } from './rational';

/** The time the mill takes for one operation (Babbage 1864). */
export const MILL_TIME: Record<Op, Time> = { '+': sec(1), '−': sec(1), '×': sec(60), '÷': sec(60) };

/** Reading a card on a prism (the Bench's figure: a fifth of the second an addition takes, at most). */
export const CARD_READ: Time = ms(100);

/** The Bernoulli numbers in Lovelace's numbering: B1, B3, B5 … (today's B2, B4, B6 …). */
export const BERNOULLI: Q[] = [Q.of(1, 6), Q.of(-1, 30), Q.of(1, 42), Q.of(-1, 30), Q.of(5, 66), Q.of(-691, 2730), Q.of(7, 6), Q.of(-3617, 510)];

/** Her name for the n-th: B1, B3, B5, B7 … */
export const bName = (n: number) => `B${2 * n - 1}`;

/**
 * The Bench's own card layouts (no record gives Babbage's hole positions).
 * Operation card, one row of eight: + − × ÷, then "test the result for zero"
 * and "end of the cycle: back the cards to 13 unless zero".
 * Variable card, two rows of eight: supply to the mill, receive from it, empty
 * the column after supplying, "one column further at each repetition" (her
 * cycle of variable cards for Operations 21 and 24), tens 1 or 2, units 0–9.
 */
export const OP_CARD = jacquardFormat({ hooks: 8, name: 'Operation card (the Bench’s layout)' });
export const VAR_CARD = jacquardFormat({ hooks: 16, name: 'Variable card (the Bench’s layout)' });
const OPS: Op[] = ['+', '−', '×', '÷'];

export function operationCard(op: Op, test: boolean, cycleEnd: boolean, label: string): PunchedCard {
  const c = new PunchedCard(OP_CARD, label);
  c.punch(OPS.indexOf(op), 0);
  if (test) c.punch(4, 0);
  if (cycleEnd) c.punch(5, 0);
  return c;
}

export type VarRole = 'supply' | 'supply-empty' | 'receive';

export function variableCard(role: VarRole, column: number, advances: boolean, label: string): PunchedCard {
  const c = new PunchedCard(VAR_CARD, label);
  const at = (i: number) => c.punch(...c.rc(i));
  at(role === 'receive' ? 1 : 0);
  if (role === 'supply-empty') at(2);
  if (advances) at(3);
  const tens = Math.floor(column / 10);
  if (tens === 1) at(4);
  if (tens === 2) at(5);
  at(6 + (column % 10));
  return c;
}

/** Read a variable card back: what it does and which column. */
export function readVariableCard(c: PunchedCard): { role: VarRole; column: number; advances: boolean } {
  const h = c.pattern();
  const units = h.slice(6, 16).indexOf(true);
  return { role: h[1] ? 'receive' : h[2] ? 'supply-empty' : 'supply', column: (h[5] ? 20 : h[4] ? 10 : 0) + Math.max(0, units), advances: h[3] };
}

export function readOperationCard(c: PunchedCard): { op: Op; test: boolean; cycleEnd: boolean } {
  const h = c.pattern();
  return { op: OPS[Math.max(0, h.slice(0, 4).indexOf(true))], test: h[4], cycleEnd: h[5] };
}

export interface Executed {
  /** Count of operations executed so far (1-based). */
  k: number;
  /** The table's operation number (1–25), and the pass through 13–23. */
  n: number;
  pass: number;
  /** The n of the Bernoulli number being computed (B_{2n−1}). */
  forN: number;
  op: Op;
  a: number;
  b: number;
  av: Q;
  bv: Q;
  result: Q;
  recv: number[];
  zeroed: number[];
  t0: Time;
  t1: Time;
  /** What the test decided, for 7, 12 and 23. */
  then?: string;
}

export interface MillState {
  op: Op | null;
  /** The two ingress axes and the egress (the result). */
  a: Q | null;
  b: Q | null;
  result: Q | null;
  /** The columns being read and written. */
  from: [number | null, number | null];
  to: number[];
  /** 'idle' · 'cards' (reading) · 'working' · 'returning' */
  stage: 'idle' | 'cards' | 'working' | 'returning';
}

export class AnalyticalEngine {
  readonly store = new Map<number, Q>();
  /** The 25 operation cards, laced in order. */
  readonly opChain = new CardDeck({ laced: true });
  /** The variable cards: three or four to an operation, laced in order. */
  readonly varChain = new CardDeck({ laced: true });
  /** Where each operation's variable cards begin in the chain. */
  readonly varStart: number[] = [];
  readonly opReader: CardReader;
  readonly varReader: CardReader;
  options: NoteGOptions;
  /** The next table operation (1–25) and the pass through 13–23. */
  next = 1;
  pass = 0;
  readonly mill: MillState = { op: null, a: null, b: null, result: null, from: [null, null], to: [], stage: 'idle' };
  readonly log: Executed[] = [];
  /** Every Bernoulli number computed: on which column, its value. */
  readonly results: { n: number; column: number; value: Q; t: Time; options: NoteGOptions }[] = [];
  readonly executed = new Emitter<Executed>();
  readonly changed = new Emitter<void>();
  /** The highest n to go on to after a Bernoulli number is done (successive computation), or 0 to stop. */
  continueTo = 0;
  private busyUntil = 0;
  private toRun = 0;
  private onDone: (() => void) | null = null;
  private events: EventHandle[] = [];
  /** Which variable card of the current operation is on the prism (for the view). */
  varPosition = 0;

  constructor(
    readonly sim: Sim,
    options: NoteGOptions = LOVELACE_MEANT,
  ) {
    this.options = { ...options };
    this.opReader = new CardReader(sim, { mode: 'all-at-once', senseUs: CARD_READ, cycleUs: CARD_READ * 2 });
    this.varReader = new CardReader(sim, { mode: 'all-at-once', senseUs: CARD_READ, cycleUs: CARD_READ * 2 });
    this.punchCards();
    this.load(4);
  }

  /** The column's value (zero if nothing is on it). */
  value(v: number): Q {
    return this.store.get(v) ?? Q.ZERO;
  }

  /** n of the Bernoulli number being computed (V3). */
  get n(): number {
    return Number(this.value(3).n);
  }

  get busy(): boolean {
    return this.sim.now < this.busyUntil;
  }

  get running(): boolean {
    return this.toRun > 0 || this.busy;
  }

  /** The operation the engine will do next, as it will do it. */
  nextOp(): RunOp {
    return runOp(this.next, this.pass, this.n, this.options);
  }

  /**
   * Set the columns for computing B_{2n−1}: V1 = 1, V2 = 2, V3 = n, the earlier
   * Bernoulli numbers on V21, V22, … (by default the true ones), all else zero.
   */
  load(n: number, given: Q[] = BERNOULLI.slice(0, Math.max(0, n - 1))): void {
    this.stop();
    // whatever operation is under way is abandoned: the columns are set afresh
    for (const e of this.events) this.sim.cancel(e);
    this.events = [];
    this.busyUntil = this.sim.now;
    this.store.clear();
    this.store.set(1, Q.ONE);
    this.store.set(2, Q.of(2));
    this.store.set(3, Q.of(n));
    given.forEach((b, i) => this.store.set(21 + i, b));
    this.next = 1;
    this.pass = 0;
    this.opChain.touch();
    Object.assign(this.mill, { op: null, a: null, b: null, result: null, from: [null, null], to: [], stage: 'idle' });
    this.changed.emit();
  }

  setOptions(o: Partial<NoteGOptions>): void {
    this.options = { ...this.options, ...o };
    this.punchCards();
    this.changed.emit();
  }

  /** Run the next operation. Returns when it ends. */
  step(): Time {
    if (this.busy) return this.busyUntil;
    const r = this.nextOp();
    const forN = this.n;
    const T = MILL_TIME[r.op];
    const t0 = this.sim.now;
    const card = Math.min(CARD_READ, T * 0.1);
    const back = Math.min(CARD_READ, T * 0.1);
    this.busyUntil = t0 + T;
    const opCard = this.opChain.at(r.n - 1)!;
    const vs = this.varStart[r.n - 1];
    // the operation card, then the two variable cards that bring the numbers in
    this.mill.stage = 'cards';
    this.mill.op = r.op;
    this.mill.result = null;
    this.mill.from = [r.a, r.b];
    this.mill.to = r.recv;
    this.opReader.read(opCard);
    this.varPosition = vs;
    let av = Q.ZERO;
    let bv = Q.ZERO;
    this.later(t0 + card, () => {
      av = this.value(r.a);
      this.mill.a = av;
      this.varPosition = vs;
      this.varReader.read(this.varChain.at(vs)!);
      if (r.zero.includes(r.a) && r.a !== r.b) this.store.set(r.a, Q.ZERO);
      this.changed.emit();
    }, `variable card: V${r.a} to the mill`);
    this.later(t0 + card * 2, () => {
      bv = this.value(r.b);
      this.mill.b = bv;
      this.varPosition = vs + 1;
      this.varReader.read(this.varChain.at(vs + 1)!);
      for (const z of r.zero) if (z === r.b || (z !== r.a && !r.recv.includes(z))) this.store.set(z, Q.ZERO);
      this.mill.stage = 'working';
      this.changed.emit();
    }, `variable card: V${r.b} to the mill`);
    // the mill's answer goes back to the store
    this.later(t0 + T - back, () => {
      const result = compute(r.op, av, bv);
      this.mill.result = result;
      this.mill.stage = 'returning';
      this.varPosition = vs + 2;
      this.varReader.read(this.varChain.at(vs + 2)!);
      for (const c of r.recv) this.store.set(c, result);
      this.changed.emit();
    }, `variable card: the result to V${r.recv.join(', V')}`);
    this.later(t0 + T, () => {
      const result = this.mill.result ?? Q.ZERO;
      const e: Executed = { k: this.log.length + 1, n: r.n, pass: this.pass, forN, op: r.op, a: r.a, b: r.b, av, bv, result, recv: r.recv, zeroed: r.zero, t0, t1: this.sim.now };
      // what comes next: the cards follow on, are backed, or skip to 24
      if (r.test && result.isZero) {
        e.then = `zero: ${bName(forN)} is complete, on to card 24`;
        this.next = 24;
      } else if (r.n === 23) {
        e.then = `not zero: the cards are backed to 13 for another pass`;
        this.next = 13;
        this.pass++;
      } else if (r.n === 25) {
        this.next = 1;
        this.pass = 0;
      } else this.next = r.n + 1;
      if (r.n === 24) this.results.push({ n: forN, column: r.recv[0], value: result, t: this.sim.now, options: { ...this.options } });
      if (r.n === 25) this.mill.stage = 'idle';
      this.log.push(e);
      this.executed.emit(e);
      this.changed.emit();
      // keep going?
      if (this.toRun > 0) {
        const doneWithB = r.n === 25;
        if (doneWithB && (this.continueTo === 0 || this.n > this.continueTo)) {
          this.toRun = 0;
          this.finish();
        } else this.step();
      }
    }, `the mill: ${r.op}`);
    this.changed.emit();
    return t0 + T;
  }

  /** Run on to the end of this Bernoulli number (card 25); with `continueTo`, on through the next ones. */
  run(then?: () => void): void {
    this.toRun = 1;
    this.onDone = then ?? null;
    if (!this.busy) this.step();
  }

  stop(): void {
    this.toRun = 0;
    this.onDone = null;
  }

  dispose(): void {
    for (const e of this.events) this.sim.cancel(e);
    this.opReader.dispose();
    this.varReader.dispose();
    this.executed.clear();
    this.changed.clear();
  }

  /** Operations by kind, and the time they take at Babbage's rates. */
  tally(log: Executed[] = this.log): { add: number; mul: number; div: number; ops: number; time: Time } {
    let add = 0;
    let mul = 0;
    let div = 0;
    let time = 0;
    for (const e of log) {
      if (e.op === '×') mul++;
      else if (e.op === '÷') div++;
      else add++;
      time += e.t1 - e.t0;
    }
    return { add, mul, div, ops: log.length, time };
  }

  private finish(): void {
    const fn = this.onDone;
    this.onDone = null;
    fn?.();
  }

  /** Punch the two chains for the table as it will be run (operation 4 and 24 follow the options). */
  private punchCards(): void {
    this.opChain.clear();
    this.varChain.clear();
    this.varStart.length = 0;
    const cards: PunchedCard[] = [];
    const vars: PunchedCard[] = [];
    for (const g of NOTE_G) {
      const r = runOp(g.n, 0, 4, this.options);
      cards.push(operationCard(r.op, r.test, g.n === 23, String(g.n)));
      this.varStart.push(vars.length);
      vars.push(variableCard(r.zero.includes(r.a) ? 'supply-empty' : 'supply', r.a, g.n === 24 && this.options.sign === 'engine', `${g.n}a`));
      vars.push(variableCard(r.zero.includes(r.b) ? 'supply-empty' : 'supply', r.b, g.n === 21, `${g.n}b`));
      r.recv.forEach((c, i) => vars.push(variableCard('receive', c, g.n === 24, `${g.n}${'rst'[i] ?? 'r'}`)));
    }
    this.opChain.addAll(cards);
    this.varChain.addAll(vars);
  }

  private later(t: Time, fn: () => void, label: string): void {
    const h = this.sim.at(t, () => {
      this.events = this.events.filter((x) => x !== h);
      fn();
    }, label);
    this.events.push(h);
  }
}

function compute(op: Op, a: Q, b: Q): Q {
  switch (op) {
    case '+':
      return a.add(b);
    case '−':
      return a.sub(b);
    case '×':
      return a.mul(b);
    case '÷':
      return a.div(b);
  }
}
