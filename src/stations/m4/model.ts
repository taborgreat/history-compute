/**
 * M4 · Computus and the water clock (from the 700s): the headless model.
 *
 * Jarrow, 11 November 725, the afternoon. Three things go on at once, all of
 * them done by people:
 *  - the computist (Bede) works out Easter for a year by the rules of the
 *    computus, step by step, setting the numbers out on a counting board
 *    (computus.ts), or reads it from the Easter table;
 *  - a letter is written out letter by letter and walked to another house
 *    (letter.ts): the shared message travels this way;
 *  - the water clock is filled at sunset and keeps the night's hours until the
 *    alarm wakes the sacristan for the night office (clock.ts, waterclock.ts).
 */
import type { ModelContext, StationModel } from '../../contracts/station';
import { STEPS, type Doer, type Message, type StationAdapter, type Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { minutes, sec, type Time } from '../../core/time';
import { BOARD_PACE, CountingBoard, type BoardMove } from '../../parts/abacus/model';
import { writtenUnits } from '../../parts/abacus/roman';
import { WaterClockRun, type ClockConfig } from './clock';
import { answerText, computusSteps, easter, plainDate, type ComputusMethod, type ComputusStep, type EasterResult } from './computus';
import { LetterRun } from './letter';

/** The scene: Jarrow, the afternoon of 11 November 725 (Julian), in the winter half of the year. */
export const START = { year: 725, month: 11, day: 11, hour: 14.5 };

/**
 * A scribe's pace, letters a minute: 25 lines of about 30 letters an hour,
 * 750 letters (the calligrapher Donald Jackson's pace in a book hand, in
 * Gullick 1995), the same pace as M3's copyist. Spaces take no time.
 */
export const SCRIBE_CHARS_PER_MINUTE = 12.5;

/** Lindisfarne by road from Jarrow, km (about 80 km in a straight line). */
export const LINDISFARNE_KM = 90;

export interface M4Config extends ClockConfig {
  method: ComputusMethod;
  /** The year the computist works out when asked. */
  year: number;
}

export const DEFAULT_CONFIG: M4Config = { method: 'rule', year: 726, vessel: 'straight', marks: 'even', alarm: 8 };

export type ComputistPhase = 'idle' | 'working' | 'done';

export interface BoardAnim {
  move: BoardMove;
  t0: Time;
  t1: Time;
}

export class Computist {
  phase: ComputistPhase = 'idle';
  year = 0;
  method: ComputusMethod = 'rule';
  steps: ComputusStep[] = [];
  /** The step being worked (index into steps), −1 before the first. */
  index = -1;
  stepStartedAt: Time = 0;
  startedAt: Time | null = null;
  finishedAt: Time | null = null;
  result: EasterResult | null = null;
  /** Years worked out so far, with what came out. */
  readonly done: { year: number; method: ComputusMethod; easter: string; took: Time }[] = [];
  boardAnim: BoardAnim | null = null;
  readonly changed = new Emitter<void>();
  private timers: EventHandle[] = [];

  constructor(
    private readonly ctx: ModelContext,
    readonly board: CountingBoard,
    private readonly track: import('../../core/wire').WireTrack,
  ) {
    track.push(0);
  }

  get busy(): boolean {
    return this.phase === 'working';
  }

  get step(): ComputusStep | null {
    return this.steps[this.index] ?? null;
  }

  /** Work out Easter for `year`, one step after another. */
  work(year: number, method: ComputusMethod): void {
    if (this.busy) return;
    const { sim } = this.ctx;
    this.year = year;
    this.method = method;
    this.steps = computusSteps(year, method);
    this.index = -1;
    this.result = null;
    this.phase = 'working';
    this.startedAt = sim.now;
    this.finishedAt = null;
    this.track.push(1);
    this.changed.emit();
    this.next();
  }

  private next(): void {
    const { sim, paper } = this.ctx;
    this.index++;
    const s = this.steps[this.index];
    if (!s) {
      this.finish();
      return;
    }
    this.stepStartedAt = sim.now;
    // the board: clear what was set out, then set out this step's number
    let t = sim.now;
    if (s.board !== null) {
      const moves = [...this.board.planClear()];
      const scratch = this.board.clone();
      for (const m of moves) scratch.apply(m);
      moves.push(...scratch.planAdd(s.board));
      for (const m of moves) {
        const t0 = t;
        const t1 = t + CountingBoard.moveTime(m, BOARD_PACE);
        this.timers.push(sim.at(t0, () => (this.boardAnim = { move: m, t0, t1 }), 'a hand on the board'));
        this.timers.push(
          sim.at(t1, () => {
            this.board.apply(m);
            if (this.boardAnim?.move === m) this.boardAnim = null;
          }, m.note),
        );
        t = t1;
      }
    }
    const ends = Math.max(sim.now + s.us, t + sec(3));
    this.changed.emit();
    this.timers.push(
      sim.at(ends, () => {
        paper.row({ what: s.label, rule: s.rule, working: s.working, result: s.result });
        this.track.mark(this.stepStartedAt, sim.now, `${s.key}: ${s.result.split(' (')[0]}`, 1);
        this.next();
      }, `the computist: ${s.label}`),
    );
  }

  private finish(): void {
    const { sim } = this.ctx;
    this.phase = 'done';
    this.finishedAt = sim.now;
    this.result = easter(this.year);
    this.track.push(0);
    this.done.push({ year: this.year, method: this.method, easter: plainDate(this.result.easter), took: sim.now - (this.startedAt ?? sim.now) });
    this.changed.emit();
  }

  dispose(): void {
    for (const t of this.timers) this.ctx.sim.cancel(t);
  }
}

export interface Question {
  year: number;
  /** The letter that asked it. */
  messageId: string | null;
  answered: boolean;
}

export interface M4Model extends StationModel {
  readonly config: Readonly<M4Config>;
  configure(patch: Partial<M4Config>): void;
  readonly changed: Emitter<void>;
  readonly computist: Computist;
  readonly board: CountingBoard;
  readonly clock: WaterClockRun;
  readonly letter: LetterRun;
  readonly question: Question | null;
  /** A letter asks for Easter in `year` (the mission). */
  setQuestion(year: number): void;
  /** The computist works out Easter for the configured year (or `year`). */
  compute(year?: number): void;
  /** Answer the question with the computed date: the answer becomes the message. */
  answer(): Message | null;
  /** Write the message out and send it. */
  sendLetter(maxChars?: number): void;
  /** The answer letter reached the other house. */
  readonly answerDelivered: boolean;
}

export function createM4(ctx: ModelContext): M4Model {
  const { sim, courier, wire, paper } = ctx;
  sim.clockStart = START.hour;
  const p = ctx.params;
  const config: M4Config = { ...DEFAULT_CONFIG };
  for (const k of ['year', 'alarm'] as const) if (typeof p[k] === 'number') config[k] = p[k] as number;
  if (p.method === 'rule' || p.method === 'table') config.method = p.method;
  if (p.vessel === 'straight' || p.vessel === 'tapered') config.vessel = p.vessel;
  if (p.marks === 'even' || p.marks === 'sundial') config.marks = p.marks;

  wire.span = minutes(18 * 60);
  paper.define('The computist’s working, and the night’s hours', [
    { key: 'what', label: 'Step', predict: false },
    { key: 'rule', label: 'Rule', predict: false },
    { key: 'working', label: 'Working', predict: false },
    { key: 'result', label: 'Result', hint: 'What the rule gives: predict it, then let the computist check you' },
  ]);

  const changed = new Emitter<void>();
  const board = new CountingBoard(4);
  const computist = new Computist(ctx, board, wire.track({ id: 'computist', label: 'The computist', kind: 'digital', high: 'working', low: 'idle' }));
  const clock = new WaterClockRun(sim, START, config, paper, wire);
  const letter = new LetterRun(sim, courier, {
    writer: 'Bede',
    from: 'Jarrow',
    to: 'Lindisfarne',
    km: LINDISFARNE_KM,
    by: 'foot',
    reader: 'a monk of Lindisfarne',
    recipient: 'the abbot of Lindisfarne',
    charsPerMinute: typeof p.charsPerMinute === 'number' ? (p.charsPerMinute as number) : SCRIBE_CHARS_PER_MINUTE,
    sealTime: minutes(2),
    setOutHour: 8,
    numerals: 'roman',
  });
  letter.attachPen(wire.track({ id: 'pen', label: 'Bede’s pen', kind: 'digital', high: 'writing', low: 'lifted' }));
  const road = wire.track({ id: 'road', label: 'The messenger', kind: 'digital', high: 'on the road', low: 'at a house' });
  road.push(0);
  letter.changed.on((ph) => {
    if (ph === 'on the road' && letter.journey) {
      road.push(1);
      road.mark(letter.journey.departsAt, letter.journey.arrivesAt, `${letter.journey.from} → ${letter.journey.to}`, 1);
    }
    if (ph === 'delivered') {
      road.push(0);
      paper.row({ what: 'The letter arrives', rule: 'carried on foot', working: `${letter.opts.km} km from Jarrow`, result: `delivered at Lindisfarne after ${Math.round(((letter.deliveredAt ?? 0) - (letter.journey?.departsAt ?? 0)) / 3.6e9)} h on the road` });
    }
    if (ph === 'sealing') paper.row({ what: 'The letter is written', rule: `${SCRIBE_CHARS_PER_MINUTE} letters a minute`, working: `${Array.from(letter.written).length} letters`, result: `sealed for Lindisfarne` });
    changed.emit();
  });
  computist.changed.on(() => changed.emit());
  clock.changed.on(() => changed.emit());

  let question: Question | null = null;

  const compute = (year?: number) => {
    const y = Math.max(1, Math.min(3999, Math.round(year ?? config.year)));
    computist.work(y, config.method);
  };

  const answer = (): Message | null => {
    const r = computist.result;
    if (!question || question.answered || !r || r.year !== question.year) return null;
    question.answered = true;
    const m = courier.reply(answerText(question.year), 'person', 'Bede');
    changed.emit();
    return m;
  };

  /** Auto-carry: as the house really did it. Asked a question: work it out, answer, write and send. Otherwise write the letter out. */
  const carry = (opts: { maxChars?: number } = {}) => {
    if (question && !question.answered) {
      const go = () => {
        answer();
        letter.write(opts.maxChars ?? Infinity);
      };
      if (computist.result?.year === question.year) go();
      else {
        if (!computist.busy) compute(question.year);
        const off = computist.changed.on(() => {
          if (computist.phase === 'done') {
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
    code: 'Latin letters, numbers in Roman numerals',
    encode: (text) => writtenUnits(text, 'roman'),
    decode: (units) => units.map((u) => u.char).join(''),
    carry,
  };

  const model: M4Model = {
    adapter,
    config,
    changed,
    computist,
    board,
    clock,
    letter,
    get question() {
      return question;
    },
    setQuestion(year) {
      const m = courier.message;
      question = { year, messageId: m?.id ?? null, answered: false };
      config.year = year;
      if (m) {
        // the question has come by messenger: read and understood here
        courier.record('deliver', 'person', 'a messenger from Lindisfarne', 'a sealed letter, handed in at the gate');
        courier.record('decode', 'person', 'Bede', m.text);
        courier.record('understand', 'person', 'Bede', m.text);
      }
      changed.emit();
    },
    configure(patch) {
      Object.assign(config, patch);
      if (patch.vessel || patch.marks) clock.configure({ ...(patch.vessel ? { vessel: patch.vessel } : {}), ...(patch.marks ? { marks: patch.marks } : {}) });
      if (patch.alarm !== undefined) clock.setAlarm(patch.alarm);
      changed.emit();
    },
    compute,
    answer,
    sendLetter: (maxChars) => carry({ maxChars }),
    get answerDelivered() {
      const m = courier.message;
      return !!m && !!m.replyTo && m.received.length > 0 && m.trail.some((t) => t.station === 'm4' && t.step === 'deliver');
    },
    state() {
      const r = computist.result;
      const hour = clock.hourOfNight();
      const rise = clock.lastRising;
      return {
        computist: computist.phase === 'working' ? `working: ${computist.step?.label ?? ''}` : computist.phase,
        'Easter worked out for': r ? `${r.year}: ${plainDate(r.easter)}` : '—',
        'water level (cm)': +(clock.level() * 100).toFixed(1),
        'mark reached': clock.markReached(),
        'hour of the night': hour === null ? 'day' : +hour.toFixed(2),
        'alarm at mark': clock.current.alarm,
        'brothers rose at hour': rise ? +rise.hour.toFixed(2) : '—',
        letter: letter.phase,
      };
    },
    dispose() {
      computist.dispose();
    },
  };
  return model;
}
