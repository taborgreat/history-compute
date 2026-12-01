/**
 * M5 · The abacus and written arithmetic (ancient times to 1202): the
 * headless model.
 *
 *  v1  the counting board: the merchant sets each entry out in counters and
 *      reduces, carrying ten as one; the total is read off the board and
 *      written in Roman numerals.
 *  v2  place-value arithmetic on paper: the board is still there (merchants
 *      kept it for centuries), and beside it the clerk adds the same entries
 *      in writing, column by column, carrying digit by digit, in the new
 *      figures. The Paper lens is his working.
 *
 * Every move of a counter and every digit added or written takes the time a
 * hand and a head take; the totals and the times are the run's own.
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import { STEPS, type Doer, type Message, type StationAdapter, type Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { minutes, type Time } from '../../core/time';
import type { WireTrack } from '../../core/wire';
import { BEAD_STROKE, BeadFrame, BOARD_PACE, CountingBoard, digitsOf, type BeadMove, type BoardMove } from '../../parts/abacus/model';
import { toRoman, writtenUnits } from '../../parts/abacus/roman';
import { LetterRun } from './letter';
import { ACCOUNTS, digitCount, entriesOf, PEN_PACE, PLACE_NAMES, stepTime, total, writtenSteps, writtenTotal, type Entry, type WrittenStep } from './written';

export type M5Version = 'v1' | 'v2';
export type BoardKind = 'lines' | 'beads';

/** A clerk's writing pace for the letter, letters a minute: 750 an hour, as at M3 and M4 (Gullick 1995). */
export const CLERK_CHARS_PER_MINUTE = 12.5;
/** Pisa to Bugia by sea, km (about 900 km in a straight line, past Corsica and Sardinia). */
export const BUGIA_KM = 950;
/** Reading one figure of an entry off the account book, µs (assumed). */
export const READ_DIGIT: Time = 300_000;

export interface M5Config {
  /** 'book' for the merchant's own accounts, or 1–5 for twenty entries of that many digits. */
  entries: 'book' | number;
  board: BoardKind;
}

export interface Anim<M> {
  move: M;
  t0: Time;
  t1: Time;
}

export type Phase = 'idle' | 'working' | 'done';

/** The merchant at the counting board (or the bead frame). */
export class BoardReckoner {
  phase: Phase = 'idle';
  entryIndex = -1;
  startedAt: Time | null = null;
  finishedAt: Time | null = null;
  result: number | null = null;
  moves = 0;
  digitsRead = 0;
  anim: Anim<BoardMove> | null = null;
  beadAnim: Anim<BeadMove> | null = null;
  readonly changed = new Emitter<void>();
  private timers: EventHandle[] = [];

  constructor(
    private readonly ctx: ModelContext,
    readonly board: CountingBoard,
    readonly frame: BeadFrame,
    public kind: BoardKind,
    private readonly hands: WireTrack,
    private readonly running: WireTrack,
    private readonly paper: boolean,
  ) {
    hands.push(0);
    running.push(0);
  }

  get busy(): boolean {
    return this.phase === 'working';
  }

  value(): number {
    return this.kind === 'lines' ? this.board.value() : this.frame.value();
  }

  get carries(): number {
    return this.kind === 'lines' ? this.board.carries : this.frame.carries;
  }

  /** Total the entries: clear the board, then set each entry out and reduce. */
  totalUp(entries: Entry[]): void {
    if (this.busy) return;
    const { sim } = this.ctx;
    this.phase = 'working';
    this.startedAt = sim.now;
    this.finishedAt = null;
    this.result = null;
    this.moves = 0;
    this.digitsRead = 0;
    this.entryIndex = -1;
    if (this.kind === 'lines') this.board.reset();
    else this.frame.reset();
    this.changed.emit();
    let t = sim.now;
    entries.forEach((e, i) => {
      const read = String(e.amount).length * READ_DIGIT;
      const t0 = t;
      this.timers.push(
        sim.at(t0, () => {
          this.entryIndex = i;
          this.changed.emit();
        }, `the merchant reads entry ${i + 1}`),
      );
      t += read;
      t = this.kind === 'lines' ? this.scheduleBoard(e, i, t) : this.scheduleBeads(e, i, t);
      const tEnd = t;
      this.timers.push(
        sim.at(tEnd, () => {
          this.digitsRead += String(e.amount).length;
          this.running.push(this.value());
          this.hands.mark(t0, tEnd, `${i + 1}: ${e.amount}`, 1);
          if (this.paper) {
            this.ctx.paper.row({
              entry: i + 1,
              amount: toRoman(e.amount),
              setout: setOutText(e.amount),
              reduce: `${this.lastReduces} reduce, ${this.lastCarries} carr${this.lastCarries === 1 ? 'y' : 'ies'}`,
              board: toRoman(this.value()),
            });
          }
          this.lastReduces = 0;
          this.lastCarries = 0;
        }, `entry ${i + 1} is on the board`),
      );
    });
    // read the total off the board, place by place
    t += digitsOf(total(entries)).length * READ_DIGIT * 2;
    this.timers.push(sim.at(t, () => this.finish(), 'the merchant reads the total off the board'));
  }

  private lastReduces = 0;
  private lastCarries = 0;

  private scheduleBoard(e: Entry, i: number, t: Time): Time {
    const { sim } = this.ctx;
    // plan on a copy of how the board will stand once the earlier entries are on it
    const scratch = this.planBoard ?? this.board.clone();
    const moves = scratch.planAdd(e.amount);
    for (const m of moves) scratch.apply(m);
    this.planBoard = scratch;
    for (const m of moves) {
      const t0 = t;
      const t1 = t + CountingBoard.moveTime(m, BOARD_PACE);
      this.timers.push(sim.at(t0, () => (this.anim = { move: m, t0, t1 }), 'a hand on the board'));
      this.timers.push(
        sim.at(t1, () => {
          this.board.apply(m);
          this.moves++;
          if (m.kind === 'reduce') this.lastReduces++;
          if (m.kind === 'carry') {
            this.lastCarries++;
            this.hands.mark(t0, t1, 'carry', 0);
          }
          this.hands.push(1, t0);
          this.hands.push(0, t1);
          if (this.anim?.move === m) this.anim = null;
          this.changed.emit();
        }, m.note),
      );
      t = t1;
    }
    void i;
    return t;
  }

  private planBoard: CountingBoard | null = null;
  private planFrame: BeadFrame | null = null;

  private scheduleBeads(e: Entry, i: number, t: Time): Time {
    const { sim } = this.ctx;
    const scratch = this.planFrame ?? this.frame.clone();
    const moves = scratch.planAdd(e.amount);
    for (const m of moves) scratch.apply(m);
    this.planFrame = scratch;
    for (const m of moves) {
      const t0 = t;
      const t1 = t + BEAD_STROKE;
      this.timers.push(sim.at(t0, () => (this.beadAnim = { move: m, t0, t1 }), 'a finger on the beads'));
      this.timers.push(
        sim.at(t1, () => {
          this.frame.apply(m);
          this.moves++;
          if (m.carry) {
            this.lastCarries++;
            this.hands.mark(t0, t1, 'carry', 0);
          }
          this.hands.push(1, t0);
          this.hands.push(0, t1);
          if (this.beadAnim?.move === m) this.beadAnim = null;
          this.changed.emit();
        }, m.note),
      );
      t = t1;
    }
    void i;
    return t;
  }

  private finish(): void {
    this.phase = 'done';
    this.finishedAt = this.ctx.sim.now;
    this.result = this.value();
    this.planBoard = null;
    this.planFrame = null;
    this.entryIndex = -1;
    this.changed.emit();
  }

  get took(): Time | null {
    return this.startedAt !== null && this.finishedAt !== null ? this.finishedAt - this.startedAt : null;
  }

  /** Back to idle, for new entries. */
  reset(): void {
    this.phase = 'idle';
    this.startedAt = this.finishedAt = this.result = null;
    this.moves = 0;
    this.digitsRead = 0;
    this.entryIndex = -1;
    this.changed.emit();
  }

  dispose(): void {
    for (const t of this.timers) this.ctx.sim.cancel(t);
  }
}

/** '1 in D, 1 on C, 2 on X…': the counters an amount is set out with. */
export function setOutText(n: number): string {
  const b = new CountingBoard(8);
  return b
    .planSetOut(n)
    .map((m) => m.note.replace(/ \(\d[\d,]*\)$/, '').replace(/^one counter in the (\S+) space$/, '1 in $1').replace(/^(\d) on the (\S+) line$/, '$1 on $2'))
    .join(', ');
}

/** The clerk adding in writing (v2). */
export class PenReckoner {
  phase: Phase = 'idle';
  steps: WrittenStep[] = [];
  /** Steps done so far. */
  done = 0;
  startedAt: Time | null = null;
  finishedAt: Time | null = null;
  result: number | null = null;
  /** The figures written under the columns so far, by place. */
  readonly written = new Map<number, number>();
  /** The carries noted over the columns, by place. */
  readonly carried = new Map<number, number>();
  /** Bumps on every stroke of the pen. */
  strokes = 0;
  readonly changed = new Emitter<void>();
  private timers: EventHandle[] = [];

  constructor(
    private readonly ctx: ModelContext,
    private readonly pen: WireTrack,
  ) {
    pen.push(0);
  }

  get busy(): boolean {
    return this.phase === 'working';
  }

  get step(): WrittenStep | null {
    return this.steps[this.done] ?? null;
  }

  totalUp(entries: Entry[]): void {
    if (this.busy) return;
    const { sim, paper } = this.ctx;
    this.steps = writtenSteps(entries);
    this.done = 0;
    this.written.clear();
    this.carried.clear();
    this.phase = 'working';
    this.startedAt = sim.now;
    this.finishedAt = null;
    this.result = null;
    this.changed.emit();
    const digits = digitCount(entries);
    let t = sim.now;
    this.steps.forEach((s, i) => {
      const t0 = t;
      t += stepTime(s, PEN_PACE, digits);
      const t1 = t;
      this.timers.push(
        sim.at(t1, () => {
          this.done = i + 1;
          if (s.kind === 'write' || s.kind === 'write-carry') {
            this.written.set(s.place, s.write!);
            if (s.carry) this.carried.set(s.place + 1, s.carry);
            this.strokes++;
            this.pen.push(1, t0);
            this.pen.push(0, t1);
            this.pen.mark(t0, t1, String(s.write), 1);
          } else this.pen.mark(t0, t1, s.kind === 'add' ? `+${s.digit}` : s.kind === 'carry-in' ? `c${s.sum}` : '✓9', 0);
          paper.row({
            column: s.place >= 0 ? PLACE_NAMES[s.place] : 'check',
            line: s.line ?? (s.kind === 'carry-in' ? 'carried' : s.kind === 'check' ? '' : '—'),
            digit: s.digit,
            sum: s.kind === 'check' ? '' : s.sum,
            write: s.write,
            carry: s.kind === 'write' || s.kind === 'write-carry' ? (s.carry ?? 0) : null,
          }, s.note);
          this.changed.emit();
          if (i === this.steps.length - 1) this.finish();
        }, `the clerk: ${s.note}`),
      );
    });
  }

  private finish(): void {
    this.phase = 'done';
    this.finishedAt = this.ctx.sim.now;
    this.result = writtenTotal(this.steps);
    this.changed.emit();
  }

  /** Back to idle, for new entries. */
  reset(): void {
    this.phase = 'idle';
    this.steps = [];
    this.done = 0;
    this.written.clear();
    this.carried.clear();
    this.startedAt = this.finishedAt = this.result = null;
    this.changed.emit();
  }

  get took(): Time | null {
    return this.startedAt !== null && this.finishedAt !== null ? this.finishedAt - this.startedAt : null;
  }

  dispose(): void {
    for (const t of this.timers) this.ctx.sim.cancel(t);
  }
}

export interface Question {
  messageId: string | null;
  answered: boolean;
}

export interface M5Model extends StationModel {
  readonly version: M5Version;
  readonly config: Readonly<M5Config>;
  readonly entries: Entry[];
  /** Change the entries or the board (only while nobody is working). */
  configure(patch: Partial<M5Config>): void;
  readonly board: CountingBoard;
  readonly frame: BeadFrame;
  readonly reckoner: BoardReckoner;
  /** The clerk with the pen (v2 only). */
  readonly pen: PenReckoner | null;
  readonly letter: LetterRun;
  readonly question: Question | null;
  readonly changed: Emitter<void>;
  /** Total the entries on the board (or the bead frame). */
  totalOnBoard(): void;
  /** Total them again in writing (v2). */
  totalOnPaper(): void;
  /** A letter asks for the total (the mission). */
  setQuestion(): void;
  /** Answer with the total: the answer becomes the message. */
  answer(): Message | null;
  sendLetter(maxChars?: number): void;
  readonly answerDelivered: boolean;
  /** A hand on the board (the Use lens): put a counter on a spot, or take one off. */
  put(place: number, spot: 'line' | 'space'): void;
  take(place: number, spot: 'line' | 'space'): void;
  /** Reduce the board by hand: the merchant does the moves. */
  reduce(): void;
}

export function createM5(ctx: ModelContext): M5Model {
  const { sim, courier, wire, paper } = ctx;
  sim.clockStart = 9;
  const version: M5Version = ctx.version === 'v1' ? 'v1' : 'v2';
  const p = ctx.params;
  const config: M5Config = {
    entries: typeof p.digits === 'number' ? Math.max(1, Math.min(5, Math.round(p.digits as number))) : 'book',
    board: p.board === 'beads' ? 'beads' : 'lines',
  };
  const entries: Entry[] = [...(Array.isArray(p.entries) ? (p.entries as Entry[]) : config.entries === 'book' ? ACCOUNTS : entriesOf(config.entries))];
  const changed = new Emitter<void>();

  wire.span = minutes(5);
  if (version === 'v1')
    paper.define('The merchant’s board, entry by entry', [
      { key: 'entry', label: 'Entry', predict: false },
      { key: 'amount', label: 'Amount (as written)', predict: false },
      { key: 'setout', label: 'Set out', hint: 'the counters put down for it' },
      { key: 'reduce', label: 'Reduced', hint: 'five on a line → one in the space above; two in a space → one on the next line', predict: false },
      { key: 'board', label: 'The board reads', hint: 'the running total, as a Roman numeral' },
    ]);
  else
    paper.define('Adding in writing: the method, step by step', [
      { key: 'column', label: 'Column', predict: false },
      { key: 'line', label: 'Line', predict: false, hint: 'which entry the digit comes from' },
      { key: 'digit', label: 'Digit', predict: false },
      { key: 'sum', label: 'Column sum', hint: 'the sum so far, in the head' },
      { key: 'write', label: 'Write', hint: 'the units digit of the column’s sum, written under it' },
      { key: 'carry', label: 'Carry', hint: 'the tens, carried to the next column' },
    ]);

  // room for twenty entries of up to five figures: a total of up to seven
  const places = Math.max(7, digitsOf(total(entries)).length + 1);
  const board = new CountingBoard(places);
  const frame = new BeadFrame(Math.max(6, places));
  const reckoner = new BoardReckoner(
    ctx,
    board,
    frame,
    config.board,
    wire.track({ id: 'hands', label: config.board === 'lines' ? 'Hands on the board' : 'Fingers on the beads', kind: 'digital', high: 'moving', low: 'still' }),
    wire.track({ id: 'board', label: 'The board’s total', kind: 'analog', interp: 'step', min: 0, max: Math.max(1, total(entries)) }),
    version === 'v1',
  );
  const pen = version === 'v2' ? new PenReckoner(ctx, wire.track({ id: 'pen', label: 'The clerk’s pen', kind: 'digital', high: 'writing', low: 'adding' })) : null;
  const numerals = version === 'v1' ? 'roman' : 'arabic';
  const letter = new LetterRun(sim, courier, {
    writer: version === 'v1' ? 'the merchant' : 'the clerk',
    from: 'Pisa',
    to: 'Bugia',
    km: BUGIA_KM,
    by: 'ship',
    reader: 'the partner’s clerk at Bugia',
    recipient: 'the partner at Bugia',
    charsPerMinute: typeof p.charsPerMinute === 'number' ? (p.charsPerMinute as number) : CLERK_CHARS_PER_MINUTE,
    sealTime: minutes(2),
    setOutHour: 8,
    numerals,
    carrier: 'the master of a Pisan ship',
    route: 'by sea from Porto Pisano, past Corsica and Sardinia, to Bugia',
  });
  letter.attachPen(wire.track({ id: 'letter', label: 'The letter', kind: 'digital', high: 'writing', low: 'lifted' }));
  for (const e of [reckoner.changed, letter.changed, pen?.changed]) e?.on(() => changed.emit());

  let question: Question | null = null;
  const theTotal = () => (pen?.result ?? reckoner.result);

  const answerText = (n: number) =>
    version === 'v1'
      ? `The twenty entries come to ${n} bezants, reckoned on the board.`
      : `The twenty entries come to ${n} bezants, reckoned on the board and again in figures on paper.`;

  const answer = (): Message | null => {
    const n = theTotal();
    if (!question || question.answered || n === null) return null;
    if (version === 'v2' && (pen?.result ?? null) === null) return null;
    question.answered = true;
    const m = courier.reply(answerText(n), 'person', version === 'v1' ? 'the merchant' : 'the clerk');
    changed.emit();
    return m;
  };

  const carry = (opts: { maxChars?: number } = {}) => {
    if (question && !question.answered) {
      // as the house would: total it (on the board, and in v2 again on paper), answer, write, send
      const go = () => {
        answer();
        letter.write(opts.maxChars ?? Infinity);
      };
      const ready = () => reckoner.phase === 'done' && (!pen || pen.phase === 'done');
      if (ready()) go();
      else {
        if (reckoner.phase === 'idle') reckoner.totalUp(entries);
        const off = changed.on(() => {
          if (reckoner.phase === 'done' && pen && pen.phase === 'idle') pen.totalUp(entries);
          if (ready()) {
            off();
            go();
          }
        });
      }
      return;
    }
    letter.write(opts.maxChars ?? Infinity);
  };

  const does = Object.fromEntries(STEPS.map((s) => [s, 'person'])) as Record<Step, Doer>;
  const adapter: StationAdapter = {
    does,
    code: version === 'v1' ? 'Latin letters, numbers in Roman numerals' : 'Latin letters, numbers in the Hindu figures',
    encode: (text) => writtenUnits(text, numerals),
    decode: (units) => units.map((u) => u.char).join(''),
    carry,
  };

  /** A hand on the board, timed: the move lands after the hand has made it. */
  const handMove = (m: BoardMove | null) => {
    if (!m) return;
    const t0 = sim.now;
    const t1 = t0 + CountingBoard.moveTime(m, BOARD_PACE);
    reckoner.anim = { move: m, t0, t1 };
    sim.at(t1, () => {
      if (reckoner.anim?.move === m) reckoner.anim = null;
    }, 'the hand lets go');
    changed.emit();
  };

  return {
    adapter,
    version,
    config,
    entries,
    board,
    frame,
    reckoner,
    pen,
    letter,
    changed,
    get question() {
      return question;
    },
    configure(patch) {
      if (reckoner.busy || pen?.busy) return;
      if (patch.board && patch.board !== config.board) {
        config.board = patch.board;
        reckoner.kind = patch.board;
      }
      if (patch.entries !== undefined && patch.entries !== config.entries) {
        config.entries = patch.entries;
        entries.splice(0, entries.length, ...(patch.entries === 'book' ? ACCOUNTS : entriesOf(patch.entries)));
      }
      board.reset();
      frame.reset();
      reckoner.reset();
      pen?.reset();
      changed.emit();
    },
    totalOnBoard: () => reckoner.totalUp(entries),
    totalOnPaper: () => pen?.totalUp(entries),
    setQuestion() {
      const m = courier.message;
      question = { messageId: m?.id ?? null, answered: false };
      if (m) {
        courier.record('deliver', 'person', 'the master of a ship from Bugia', 'a sealed letter, handed in at the counting-house');
        courier.record('decode', 'person', 'the merchant', m.text);
        courier.record('understand', 'person', 'the merchant', m.text);
      }
      changed.emit();
    },
    answer,
    sendLetter: (maxChars) => carry({ maxChars }),
    get answerDelivered() {
      const m = courier.message;
      return !!m && !!m.replyTo && m.received.length > 0 && m.trail.some((t) => t.station === 'm5' && t.step === 'deliver');
    },
    put(place, spot) {
      if (reckoner.busy || config.board !== 'lines') return;
      if (place >= board.places || (spot === 'space' && place >= board.places - 1)) return;
      // the counter lands when the hand has put it down
      const m: BoardMove = { kind: 'set', changes: [{ place, spot, delta: 1 }], counters: 1, note: 'one counter, by hand' };
      handMove(m);
      sim.after(CountingBoard.moveTime(m), () => {
        board.apply(m);
        changed.emit();
      }, 'a counter put down by hand');
    },
    take(place, spot) {
      if (reckoner.busy || config.board !== 'lines') return;
      const arr = spot === 'line' ? board.lines : board.spaces;
      if (!arr[place]) return;
      const m: BoardMove = { kind: 'take', changes: [{ place, spot, delta: -1 }], counters: 1, note: 'one counter, taken up by hand' };
      handMove(m);
      sim.after(CountingBoard.moveTime(m), () => {
        board.apply(m);
        changed.emit();
      }, 'a counter taken up by hand');
    },
    reduce() {
      if (reckoner.busy || config.board !== 'lines') return;
      let t = sim.now;
      for (const m of board.planReduce()) {
        const t0 = t;
        const t1 = t + CountingBoard.moveTime(m);
        sim.at(t0, () => (reckoner.anim = { move: m, t0, t1 }), 'a hand on the board');
        sim.at(t1, () => {
          board.apply(m);
          if (reckoner.anim?.move === m) reckoner.anim = null;
          changed.emit();
        }, m.note);
        t = t1;
      }
    },
    state() {
      return {
        version,
        entries: entries.length,
        digits: digitCount(entries),
        'true total': total(entries),
        'board reads': reckoner.value(),
        'board total': reckoner.result ?? '—',
        'board time': reckoner.took !== null ? `${(reckoner.took / 1e6).toFixed(1)} s` : '—',
        'paper total': pen?.result ?? '—',
        'paper time': pen?.took != null ? `${(pen.took / 1e6).toFixed(1)} s` : '—',
        letter: letter.phase,
      };
    },
    dispose() {
      reckoner.dispose();
      pen?.dispose();
    },
  };
}

/** Seconds per digit, for the readouts. */
export function perDigit(took: Time | null, digits: number): string {
  return took === null || !digits ? '—' : `${(took / 1e6 / digits).toFixed(2)} s a digit`;
}

