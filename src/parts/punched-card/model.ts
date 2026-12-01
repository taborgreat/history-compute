/**
 * The punched card (a carried part, spec 1.3): born at C1 with Jacquard's loom,
 * the same object at C3 (Hollerith's census), C4 (IBM's unit-record machines)
 * and F3 (the programmer's deck). Headless, on the sim clock.
 *
 * The rule: a stiff card with holes in fixed positions. A hole lets a needle,
 * a pin or a brush through; no hole stops it. The pattern of holes is the
 * data, or the instruction.
 *
 *   PunchedCard   one card: its format and its holes
 *   CardDeck      cards in order: a deck in a hopper, or laced into a chain (a loom's)
 *   CardPunch     punches holes on the sim: a hole, a line (one column) or a whole card a stroke
 *   CardReader    senses a card: all at once (Jacquard's needles, Hollerith's pins)
 *                 or row by row past brushes (IBM), and feeds a deck at its speed
 */
import { CARD_ROWS, punchCard as punchIbm, readCard, type CardCodeSet } from '../../codes/card';
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { IBM_80, type CardFormat } from './formats';

let nextCardId = 1;

/** One card. Positions are (row, col) as in its format; `index(row, col)` is col × rows + row (a loom card's hook number). */
export class PunchedCard {
  readonly id = nextCardId++;
  readonly holes: Uint8Array;
  /** Holes punched into this card, ever (a patched hole still counts). */
  punchedCount = 0;
  /** Holes covered over with a paper patch (a mistake mended: it reads as card). */
  patches = 0;
  /** Bumped on every change, for views. */
  version = 0;
  readonly changed = new Emitter<void>();

  constructor(
    readonly format: CardFormat,
    public label = '',
  ) {
    this.holes = new Uint8Array(format.rows * format.cols);
  }

  get positions(): number {
    return this.holes.length;
  }

  index(row: number, col: number): number {
    return col * this.format.rows + row;
  }

  /** (row, col) of a position index. */
  rc(i: number): [number, number] {
    return [i % this.format.rows, Math.floor(i / this.format.rows)];
  }

  has(row: number, col: number): boolean {
    return this.inside(row, col) && this.holes[this.index(row, col)] === 1;
  }

  /** By position index (a Jacquard card: the hook number). */
  hasAt(i: number): boolean {
    return this.holes[i] === 1;
  }

  /** Punch a hole. Returns true if it is new. */
  punch(row: number, col: number): boolean {
    if (!this.inside(row, col)) return false;
    const i = this.index(row, col);
    if (this.holes[i]) return false;
    this.holes[i] = 1;
    this.punchedCount++;
    this.touch();
    return true;
  }

  /** Cover a hole with a patch, so it reads as card again. Returns true if there was a hole. */
  patch(row: number, col: number): boolean {
    if (!this.inside(row, col)) return false;
    const i = this.index(row, col);
    if (!this.holes[i]) return false;
    this.holes[i] = 0;
    this.patches++;
    this.touch();
    return true;
  }

  /** Punch or patch to make the position read `on`. */
  set(row: number, col: number, on: boolean): boolean {
    return on ? this.punch(row, col) : this.patch(row, col);
  }

  /** The rows punched in one column (an IBM column's punch list), top first. */
  column(col: number): number[] {
    const out: number[] = [];
    for (let r = 0; r < this.format.rows; r++) if (this.has(r, col)) out.push(r);
    return out;
  }

  /** The columns punched in one row. */
  row(row: number): number[] {
    const out: number[] = [];
    for (let c = 0; c < this.format.cols; c++) if (this.has(row, c)) out.push(c);
    return out;
  }

  /** Every position as a boolean, in index order. */
  pattern(): boolean[] {
    return Array.from(this.holes, (h) => h === 1);
  }

  /** How many holes the card has now. */
  get count(): number {
    let n = 0;
    for (const h of this.holes) n += h;
    return n;
  }

  /** A copy (a repeating machine's duplicate): same holes, counted as punched in the copy. */
  clone(label = this.label): PunchedCard {
    const c = new PunchedCard(this.format, label);
    c.holes.set(this.holes);
    c.punchedCount = c.count;
    return c;
  }

  // --- the IBM card code (src/codes/card.ts) -------------------------------------------------------

  /** An IBM card with `text` punched one character a column, from column 1 (no lower case; unknown characters dropped). */
  static ibm(text: string, set: CardCodeSet = '029', label = text.trim()): PunchedCard {
    const card = new PunchedCard(IBM_80, label);
    punchIbm(text, set).forEach((punches, c) => {
      for (const p of punches) card.punch(CARD_ROWS.indexOf(p), c);
    });
    return card;
  }

  /** The punch names (12, 11, 0 … 9) in an IBM column. */
  ibmColumn(col: number): number[] {
    return this.column(col).map((r) => CARD_ROWS[r]);
  }

  /** Read an IBM card's 80 columns as text (unknown combinations as U+FFFD). */
  ibmText(set: CardCodeSet = '029'): string {
    if (this.format.kind !== 'ibm') return '';
    return readCard(
      Array.from({ length: this.format.cols }, (_, c) => this.ibmColumn(c)),
      set,
    );
  }

  private inside(row: number, col: number): boolean {
    return row >= 0 && col >= 0 && row < this.format.rows && col < this.format.cols;
  }

  private touch(): void {
    this.version++;
    this.changed.emit();
  }
}

/**
 * Cards in order. A deck sits in a hopper and goes through a reader once; a
 * Jacquard chain is laced, card to card, so its order is fixed until it is
 * re-laced, and laced end to end (`loop`) it repeats for as long as you weave.
 */
export class CardDeck {
  readonly cards: PunchedCard[] = [];
  /** Laced into a chain (a loom's): the order is held by the lacing. */
  laced: boolean;
  /** A chain laced end to end: after the last card comes the first again. */
  loop: boolean;
  version = 0;
  readonly changed = new Emitter<void>();

  constructor(opts: { laced?: boolean; loop?: boolean; cards?: PunchedCard[] } = {}) {
    this.laced = opts.laced ?? false;
    this.loop = opts.loop ?? false;
    if (opts.cards) this.cards.push(...opts.cards);
  }

  get length(): number {
    return this.cards.length;
  }

  at(i: number): PunchedCard | undefined {
    if (!this.cards.length) return undefined;
    if (this.loop) return this.cards[((i % this.cards.length) + this.cards.length) % this.cards.length];
    return this.cards[i];
  }

  indexOf(card: PunchedCard): number {
    return this.cards.indexOf(card);
  }

  add(card: PunchedCard, at = this.cards.length): void {
    this.cards.splice(Math.max(0, Math.min(this.cards.length, at)), 0, card);
    this.touch();
  }

  addAll(cards: PunchedCard[]): void {
    this.cards.push(...cards);
    this.touch();
  }

  remove(i: number): PunchedCard | null {
    if (i < 0 || i >= this.cards.length) return null;
    const [c] = this.cards.splice(i, 1);
    this.touch();
    return c;
  }

  replace(i: number, card: PunchedCard): void {
    if (i < 0 || i >= this.cards.length) return;
    this.cards[i] = card;
    this.touch();
  }

  /** Take the card at `from` out and lace it back in at `to`. */
  move(from: number, to: number): void {
    if (from < 0 || from >= this.cards.length) return;
    const [c] = this.cards.splice(from, 1);
    this.cards.splice(Math.max(0, Math.min(this.cards.length, to)), 0, c);
    this.touch();
  }

  swap(i: number, j: number): void {
    if (i === j || i < 0 || j < 0 || i >= this.cards.length || j >= this.cards.length) return;
    [this.cards[i], this.cards[j]] = [this.cards[j], this.cards[i]];
    this.touch();
  }

  reverse(): void {
    this.cards.reverse();
    this.touch();
  }

  /** Put the cards in the order of `order` (indices into the current order). */
  reorder(order: number[]): void {
    const old = [...this.cards];
    this.cards.length = 0;
    for (const i of order) if (old[i]) this.cards.push(old[i]);
    this.touch();
  }

  clear(): void {
    this.cards.length = 0;
    this.touch();
  }

  setLoop(loop: boolean): void {
    this.loop = loop;
    this.touch();
  }

  /** Total holes now in the deck. */
  get holes(): number {
    return this.cards.reduce((n, c) => n + c.count, 0);
  }

  touch(): void {
    this.version++;
    this.changed.emit();
  }
}

// --- the punch --------------------------------------------------------------------------------------

export type PunchMode = 'hole' | 'line' | 'card';

export interface CardPunchSpec {
  /**
   * 'hole': one hole a stroke (a hand punch through steel plates, Hollerith's pantograph);
   * 'line': every hole of one column a stroke (a keypunch column; a piano machine's row of eight);
   * 'card': the whole card in one stroke (a repeating machine, a dobby card punch).
   */
  mode: PunchMode;
  /** One stroke: the punch through the card and back, µs. */
  strokeUs: Time;
  /** Lining up the next position between strokes, µs. */
  moveUs: Time;
  /** Putting a blank card in and taking the punched card out, µs. */
  loadUs: Time;
}

export interface PunchStroke {
  card: PunchedCard;
  /** Positions punched in this stroke, [row, col]. */
  positions: [number, number][];
  t: Time;
}

interface PunchJob {
  card: PunchedCard;
  strokes: [number, number][][];
  done?: (card: PunchedCard) => void;
  load: boolean;
}

/**
 * A card punch on the sim clock. Jobs are punched in the order given, one
 * stroke at a time; the view reads `head` (0 up, 1 through the card) and
 * `aim` (the position the head is over).
 */
export class CardPunch {
  readonly partId = 'card-punch';
  /** The card in the punch now (or null between cards). */
  card: PunchedCard | null = null;
  readonly head: Motion;
  /** [row, col] the head is over (continuous while it moves). */
  readonly aimRow: Motion;
  readonly aimCol: Motion;
  readonly punched = new Emitter<PunchStroke>();
  readonly cardDone = new Emitter<{ card: PunchedCard; t: Time }>();
  /** Counts: holes, strokes, cards finished. */
  holes = 0;
  strokes = 0;
  cards = 0;
  private readonly jobs: PunchJob[] = [];
  private busy = false;
  private pending: EventHandle | null = null;

  constructor(
    private readonly sim: Sim,
    public spec: CardPunchSpec,
  ) {
    this.head = new Motion(sim, 0);
    this.aimRow = new Motion(sim, 0);
    this.aimCol = new Motion(sim, 0);
  }

  get idle(): boolean {
    return !this.busy && this.jobs.length === 0;
  }

  /** Cards still waiting (and the one in the punch). */
  get queued(): number {
    return this.jobs.length + (this.busy ? 1 : 0);
  }

  /**
   * Punch a whole card: load it, punch `positions` in the punch's mode (by
   * column, then row), and hand it over to `done`. Positions already holed
   * are skipped. `load: false` punches a card already in the punch.
   */
  cut(card: PunchedCard, positions: [number, number][], done?: (card: PunchedCard) => void, opts: { load?: boolean } = {}): void {
    const todo = positions.filter(([r, c]) => !card.has(r, c)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    let strokes: [number, number][][];
    if (this.spec.mode === 'hole') strokes = todo.map((p) => [p]);
    else if (this.spec.mode === 'card') strokes = todo.length ? [todo] : [];
    else {
      const byCol = new Map<number, [number, number][]>();
      for (const p of todo) byCol.set(p[1], [...(byCol.get(p[1]) ?? []), p]);
      strokes = [...byCol.values()];
    }
    this.jobs.push({ card, strokes, done, load: opts.load ?? true });
    if (!this.busy) this.next();
  }

  /** One hole by hand, in a card already in the punch (queued behind any work). */
  punchHole(card: PunchedCard, row: number, col: number): void {
    this.cut(card, [[row, col]], undefined, { load: false });
  }

  /** One column (a keypunch keystroke): every row in `rows` at once. */
  punchColumn(card: PunchedCard, col: number, rows: number[]): void {
    const stroke = rows.filter((r) => !card.has(r, col)).map((r) => [r, col] as [number, number]);
    this.jobs.push({ card, strokes: stroke.length ? [stroke] : [], load: false });
    if (!this.busy) this.next();
  }

  /** Stop and forget every job not yet begun. */
  cancel(): void {
    this.jobs.length = 0;
  }

  dispose(): void {
    this.sim.cancel(this.pending);
    this.jobs.length = 0;
    this.punched.clear();
    this.cardDone.clear();
  }

  private next(): void {
    const job = this.jobs.shift();
    if (!job) {
      this.busy = false;
      return;
    }
    this.busy = true;
    this.card = job.card;
    const s = this.spec;
    let t = this.sim.now + (job.load ? s.loadUs / 2 : 0);
    for (const stroke of job.strokes) {
      const [r0, c0] = stroke[0];
      const tMove = t;
      this.sim.at(tMove, () => {
        this.aimRow.go(r0, s.moveUs, 'inOut');
        this.aimCol.go(c0, s.moveUs, 'inOut');
      }, 'punch lines up');
      t += s.moveUs;
      const tDown = t;
      this.sim.at(tDown, () => this.head.go(1, s.strokeUs * 0.45, 'in'), 'punch comes down');
      t += s.strokeUs * 0.5;
      this.sim.at(t, () => {
        let n = 0;
        for (const [r, c] of stroke) if (job.card.punch(r, c)) n++;
        this.holes += n;
        this.strokes++;
        this.punched.emit({ card: job.card, positions: stroke, t: this.sim.now });
        this.head.go(0, s.strokeUs * 0.45, 'out');
      }, 'punch through the card');
      t += s.strokeUs * 0.5;
    }
    t += job.load ? s.loadUs / 2 : 0;
    this.pending = this.sim.at(t, () => {
      this.pending = null;
      if (job.load) {
        this.cards++;
        this.cardDone.emit({ card: job.card, t: this.sim.now });
      }
      job.done?.(job.card);
      this.card = null;
      this.next();
    }, 'card out of the punch');
  }
}

// --- the reader ----------------------------------------------------------------------------------------

export type ReadMode = 'all-at-once' | 'row-by-row';

export interface CardReaderSpec {
  /**
   * 'all-at-once': every position sensed at one instant (a Jacquard cylinder pressing the card
   * to the needles; Hollerith's press bringing its pins down);
   * 'row-by-row': the card passes a line of brushes and each row is sensed in turn (IBM).
   */
  mode: ReadMode;
  /** All-at-once: the pins (or the card) coming into contact. Row-by-row: the card passing all the brushes. µs. */
  senseUs: Time;
  /** One whole card cycle when feeding a deck (feed, sense, eject), µs: 60e6 / cards a minute. */
  cycleUs: Time;
  /** Row-by-row: the order rows pass the brushes (IBM_NINE_EDGE_FIRST for IBM's readers). Default: top row first. */
  rowOrder?: number[];
  /**
   * How long `read()` takes to bring a card on one place (`travel` + 1) when nothing has fed it
   * already (run() feeds its own cards, and a station may still move `travel` itself), µs.
   * Default 0.4 × senseUs: the card arrives early in its sensing.
   */
  travelUs?: Time;
}

export interface SensedCard {
  card: PunchedCard;
  /** Every position: true where a hole let the pin through. */
  holes: boolean[];
  t: Time;
}

export interface SensedRow {
  card: PunchedCard;
  row: number;
  label: string;
  /** Columns with a hole in this row. */
  cols: number[];
  t: Time;
}

/**
 * A card reader on the sim clock. `read(card)` senses one card now; `run(deck)`
 * feeds a deck through at the reader's speed. Sensing reads the holes as they
 * are at that instant (a patched hole reads as card).
 */
export class CardReader {
  readonly partId = 'card-reader';
  readonly sensed = new Emitter<SensedCard>();
  readonly rowSensed = new Emitter<SensedRow>();
  readonly deckOut = new Emitter<{ t: Time; count: number }>();
  /** 0: clear of the card; 1: pins pressed (all-at-once) or brushes on the card. */
  readonly pins: Motion;
  /**
   * Cards fed so far, continuous: the view slides cards by it. run() moves it on as it feeds each
   * card; read() moves it on for a card nothing has fed yet (see `travelUs`).
   */
  readonly travel: Motion;
  /** The card being read now. */
  current: PunchedCard | null = null;
  /** The positions found on the last card read. */
  last: boolean[] | null = null;
  count = 0;
  private pending: EventHandle[] = [];
  private runToken = 0;
  private _running = false;
  private _remaining = 0;
  /** `travel`'s target when the last card was read: further on, the next card has been fed already. */
  private fedTo = 0;

  constructor(
    private readonly sim: Sim,
    public spec: CardReaderSpec,
  ) {
    this.pins = new Motion(sim, 0);
    this.travel = new Motion(sim, 0);
  }

  get running(): boolean {
    return this._running;
  }

  /**
   * Cards of the run (run()) not yet read: one fewer as each card is read, Infinity for an
   * endless chain; still counted after stop() (they are still in the hopper); 0 once a run ends.
   */
  get remaining(): number {
    return this._remaining;
  }

  /**
   * Sense one card now; `done` gets its holes when the last row has been sensed. Returns that
   * time. The card comes on one place (`travel` + 1, over `travelUs`) unless it has been fed
   * already (by run(), or by a station that moved `travel` itself).
   */
  read(card: PunchedCard, done?: (s: SensedCard) => void): Time {
    return this.sense(card, done, false);
  }

  private sense(card: PunchedCard, done: ((s: SensedCard) => void) | undefined, fromRun: boolean): Time {
    const s = this.spec;
    const t0 = this.sim.now;
    this.current = card;
    if (!fromRun && this.travel.target <= this.fedTo) this.travel.go(this.travel.target + 1, s.travelUs ?? s.senseUs * 0.4, 'inOut');
    this.fedTo = this.travel.target;
    if (s.mode === 'all-at-once') {
      this.pins.go(1, s.senseUs, 'in');
      this.later(t0 + s.senseUs, () => {
        const holes = card.pattern();
        this.finish(card, holes, done, fromRun);
        this.pins.go(0, s.senseUs * 0.6, 'out');
      }, 'pins meet the card');
      return t0 + s.senseUs;
    }
    const order = s.rowOrder ?? Array.from({ length: card.format.rows }, (_, i) => i);
    const step = s.senseUs / Math.max(1, order.length);
    this.pins.go(1, step * 0.5, 'in');
    order.forEach((row, k) => {
      this.later(t0 + (k + 1) * step, () => {
        this.rowSensed.emit({ card, row, label: card.format.rowLabels[row] ?? String(row), cols: card.row(row), t: this.sim.now });
        if (k === order.length - 1) {
          this.pins.go(0, step * 0.5, 'out');
          this.finish(card, card.pattern(), done, fromRun);
        }
      }, `brushes on row ${card.format.rowLabels[row] ?? row}`);
    });
    return t0 + s.senseUs;
  }

  /** Feed `deck` through, one card a cycle, from card `from`. `onCard` after each card is sensed. */
  run(deck: CardDeck, opts: { from?: number; count?: number; onCard?: (s: SensedCard, i: number) => void; onEnd?: () => void } = {}): void {
    this.stop();
    const token = ++this.runToken;
    this._running = true;
    let i = opts.from ?? 0;
    let left = opts.count ?? (deck.loop ? Infinity : deck.length - i);
    this._remaining = deck.loop ? left : Math.max(0, Math.min(left, deck.length - i));
    const feed = () => {
      if (token !== this.runToken) return;
      const card = deck.at(i);
      if (!card || left <= 0) {
        this._running = false;
        this._remaining = 0;
        this.current = null;
        this.deckOut.emit({ t: this.sim.now, count: this.count });
        opts.onEnd?.();
        return;
      }
      const s = this.spec;
      const feedUs = Math.max(0, s.cycleUs - s.senseUs) / 2;
      this.travel.go(this.travel.target + 1, feedUs, 'inOut');
      const index = i;
      this.later(this.sim.now + feedUs, () => {
        this.sense(card, (sc) => opts.onCard?.(sc, index), true);
      }, 'card under the pins');
      i++;
      left--;
      this.later(this.sim.now + s.cycleUs, feed, 'next card');
    };
    feed();
  }

  stop(): void {
    this.runToken++;
    for (const h of this.pending) this.sim.cancel(h);
    this.pending = [];
    if (this._running) {
      this._running = false;
      this.pins.go(0, this.spec.senseUs * 0.5, 'out');
    }
  }

  dispose(): void {
    this.stop();
    this.sensed.clear();
    this.rowSensed.clear();
    this.deckOut.clear();
  }

  private finish(card: PunchedCard, holes: boolean[], done: ((s: SensedCard) => void) | undefined, fromRun: boolean): void {
    this.count++;
    if (fromRun && this._remaining > 0) this._remaining--;
    this.last = holes;
    const s: SensedCard = { card, holes, t: this.sim.now };
    this.sensed.emit(s);
    done?.(s);
  }

  private later(t: Time, fn: () => void, label: string): void {
    const h = this.sim.at(t, () => {
      this.pending = this.pending.filter((x) => x !== h);
      fn();
    }, label);
    this.pending.push(h);
  }
}
