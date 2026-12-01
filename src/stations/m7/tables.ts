/**
 * v1 · the computer at the tables (headless). A product of two numbers worked
 * by logarithms, the way a computer did it with a seven-figure table:
 *
 *   1. find log a: open the book at the page for its first five figures, read the entry
 *   2. take the difference D to the next entry, add the proportional part for the next two figures
 *   3. the same for b
 *   4. add the two logarithms
 *   5. find the antilogarithm: the entry just below the mantissa, then two more figures by proportion
 *   6. place the decimal point by the characteristic and write the product
 *
 * Each step is a person's work, timed; the Paper lens is the worksheet.
 */
import { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import type { Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import type { WireRecorder, WireTrack } from '../../core/wire';
import { LogTable, type AntilogWork, type LogWork } from './logtable';

/** ASSUMED times (no period figure found) for a practised computer with a seven-figure table. */
export const TABLE_TIMES = {
  /** Opening the book at the page and finding the line and column. */
  find: sec(14),
  /** Taking the difference, working the proportional part, writing the logarithm. */
  interpolate: sec(18),
  /** Adding two seven-figure logarithms. */
  add: sec(10),
  /** Searching the columns for the mantissa (harder than finding a number). */
  findAnti: sec(18),
  /** The next two figures by proportion. */
  interpolateAnti: sec(14),
  /** Placing the point and writing the product. */
  point: sec(8),
};

export type TableStepId = 'find-a' | 'interp-a' | 'find-b' | 'interp-b' | 'add' | 'find-anti' | 'interp-anti' | 'point';

export const TABLE_STEPS: { id: TableStepId; label: string; time: Time }[] = [
  { id: 'find-a', label: 'find log a in the table', time: TABLE_TIMES.find },
  { id: 'interp-a', label: 'add the proportional part: log a', time: TABLE_TIMES.interpolate },
  { id: 'find-b', label: 'find log b in the table', time: TABLE_TIMES.find },
  { id: 'interp-b', label: 'add the proportional part: log b', time: TABLE_TIMES.interpolate },
  { id: 'add', label: 'add the two logarithms', time: TABLE_TIMES.add },
  { id: 'find-anti', label: 'find the sum’s mantissa in the table', time: TABLE_TIMES.findAnti },
  { id: 'interp-anti', label: 'the last two figures by proportion', time: TABLE_TIMES.interpolateAnti },
  { id: 'point', label: 'place the point: the product', time: TABLE_TIMES.point },
];

export interface TableJob {
  a: number;
  b: number;
  la: LogWork;
  lb: LogWork;
  sum: number;
  anti: AntilogWork;
  /** Steps done so far (0–8). */
  done: number;
  product: number | null;
  startedAt: Time;
  finishedAt: Time | null;
}

/** Where the book lies open and what the computer's finger is on. */
export interface OpenAt {
  page: number;
  row: number;
  col: number;
  /** Looking at the neighbouring entry too (for the difference). */
  both: boolean;
}

export class TablesComputer {
  readonly table: LogTable;
  job: TableJob | null = null;
  open: OpenAt | null = null;
  doing = '';
  /** The step in progress and when it ends. */
  current: { step: TableStepId; from: Time; to: Time } | null = null;
  readonly changed = new Emitter<void>();
  readonly finished = new Emitter<TableJob>();
  private queued = 0;
  private track: WireTrack | null = null;

  constructor(
    readonly sim: Sim,
    figures: 5 | 7,
    private readonly paper: PaperRecorder | null,
    wire: WireRecorder | null,
  ) {
    this.table = new LogTable({ figures });
    if (wire) {
      this.track = wire.track({ id: 'computer', label: 'The computer', kind: 'digital', high: 'working', low: 'waiting' });
      this.track.push(false);
    }
  }

  get busy(): boolean {
    return this.current !== null;
  }

  /** Begin a product. */
  start(a: number, b: number): TableJob {
    const w = this.table.multiply(a, b);
    this.job = { a, b, la: w.la, lb: w.lb, sum: w.sum, anti: w.anti, done: 0, product: null, startedAt: this.sim.now, finishedAt: null };
    this.queued = 0;
    this.open = null;
    this.changed.emit();
    return this.job;
  }

  /** Do the next step (queued if one is under way). */
  next(): void {
    if (!this.job) return;
    if (this.job.done + this.queued >= TABLE_STEPS.length) return;
    this.queued++;
    if (!this.current) this.run();
  }

  /** Work every step that is left. */
  all(): void {
    if (!this.job) return;
    this.queued = TABLE_STEPS.length - this.job.done - (this.current ? 1 : 0);
    if (!this.current) this.run();
  }

  private run(): void {
    const job = this.job;
    if (!job || this.queued <= 0 || job.done >= TABLE_STEPS.length) return;
    this.queued--;
    const s = TABLE_STEPS[job.done];
    const t0 = this.sim.now;
    this.current = { step: s.id, from: t0, to: t0 + s.time };
    this.doing = s.label;
    this.track?.push(true);
    // the book opens as the step begins
    if (s.id === 'find-a') this.open = { ...job.la.place, both: false };
    if (s.id === 'interp-a') this.open = { ...job.la.place, both: true };
    if (s.id === 'find-b') this.open = { ...job.lb.place, both: false };
    if (s.id === 'interp-b') this.open = { ...job.lb.place, both: true };
    if (s.id === 'find-anti') this.open = { ...job.anti.place, both: false };
    if (s.id === 'interp-anti') this.open = { ...job.anti.place, both: true };
    this.changed.emit();
    this.sim.at(t0 + s.time, () => {
      job.done++;
      this.track?.push(false);
      this.track?.mark(t0, t0 + s.time, SHORT[s.id], 1);
      this.writeRow(job, s.id);
      if (s.id === 'point') {
        job.product = job.anti.value;
        job.finishedAt = this.sim.now;
        this.finished.emit(job);
      }
      this.current = null;
      this.doing = '';
      this.changed.emit();
      this.run();
    }, s.label);
  }

  private writeRow(job: TableJob, id: TableStepId): void {
    const t = this.table;
    const f = (n: number) => String(n).padStart(t.figures, '0');
    const look = (w: LogWork, which: string) => ({ step: `log ${which}: ${fmt(w.x)}`, page: `p. ${w.place.page}, ${w.place.row} col ${w.place.col}` });
    switch (id) {
      case 'find-a':
        this.paper?.row({ ...look(job.la, 'a'), entry: f(job.la.entry), D: '', pp: '', result: '' });
        return;
      case 'interp-a':
        this.paper?.row({ step: `+ ${job.la.restDigits} hundredths of D`, page: '', entry: f(job.la.next), D: job.la.D, pp: job.la.pp, result: job.la.text });
        return;
      case 'find-b':
        this.paper?.row({ ...look(job.lb, 'b'), entry: f(job.lb.entry), D: '', pp: '', result: '' });
        return;
      case 'interp-b':
        this.paper?.row({ step: `+ ${job.lb.restDigits} hundredths of D`, page: '', entry: f(job.lb.next), D: job.lb.D, pp: job.lb.pp, result: job.lb.text });
        return;
      case 'add':
        this.paper?.row({ step: 'log a + log b', page: '', entry: '', D: '', pp: '', result: t.logText(job.sum) });
        return;
      case 'find-anti':
        this.paper?.row({ step: `find ${f(job.anti.mantissa)} in the table`, page: `p. ${job.anti.place.page}, ${job.anti.place.row} col ${job.anti.place.col}`, entry: f(job.anti.entry), D: '', pp: '', result: String(job.anti.N) });
        return;
      case 'interp-anti':
        this.paper?.row({ step: `(${f(job.anti.mantissa)} − ${f(job.anti.entry)}) ÷ D`, page: '', entry: f(job.anti.next), D: job.anti.D, pp: String(job.anti.extra).padStart(2, '0'), result: job.anti.digits });
        return;
      case 'point':
        this.paper?.row({ step: `characteristic ${job.anti.characteristic}: place the point`, page: '', entry: '', D: '', pp: '', result: fmt(job.anti.value) });
        return;
    }
  }

  static paperColumns() {
    return [
      { key: 'step', label: 'Step', predict: false },
      { key: 'page', label: 'Page · line · column', predict: false },
      { key: 'entry', label: 'Table entry', hint: 'The printed mantissa (its last seven figures)' },
      { key: 'D', label: 'D', hint: 'Tabular difference: the next entry less this one' },
      { key: 'pp', label: 'Prop. part', hint: 'D × the figures beyond the table, ÷ 100' },
      { key: 'result', label: 'Result' },
    ];
  }

  state(): Record<string, string | number> {
    const j = this.job;
    return {
      table: `${this.table.figures}-figure common logarithms`,
      job: j ? `${fmt(j.a)} × ${fmt(j.b)}` : 'none',
      'steps done': j ? `${j.done} of ${TABLE_STEPS.length}` : '0',
      product: j?.product !== null && j ? fmt(j.product!) : '',
      'open at': this.open ? `page ${this.open.page}, line ${this.open.row}` : 'closed',
    };
  }
}

const SHORT: Record<TableStepId, string> = {
  'find-a': 'find a',
  'interp-a': 'log a',
  'find-b': 'find b',
  'interp-b': 'log b',
  add: 'add',
  'find-anti': 'find sum',
  'interp-anti': 'figures',
  point: 'point',
};

/** A number for the worksheet: thin spaces between thousands, up to seven figures after the point. */
export function fmt(n: number): string {
  const s = Number(n.toPrecision(12)).toString();
  const [i, d] = s.split('.');
  const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return d ? `${int}.${d}` : int;
}
