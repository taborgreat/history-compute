/**
 * v3 · Prony's table factory (Bureau du Cadastre, Paris, 1790s), headless.
 *
 * Three sections, as Prony organized them after Adam Smith's pin factory:
 *  1. a few mathematicians choose the formulas: the function, the range, the
 *     decimals, how many orders of differences, how long each interval is;
 *  2. planners turn them into numbers: for each interval (one sheet) the
 *     starting value and its differences, worked from the formula to more
 *     places than will be printed, and the value at the interval's end to check
 *     against; they also check the finished sheets;
 *  3. many workers, who need only add, fill each sheet row by row: the new
 *     value is the old value plus the first difference, the first difference
 *     gains the second, and so on (the method of differences).
 *
 * Workers slip at a human rate. A planner checks every sheet by DIFFERENCES:
 * a sheet filled without a slip is exactly a polynomial, so its column's
 * differences of one order higher than were used are all zero; the first row
 * where they are not shows where a slip came in. The worker adds the sheet
 * again from there. Its last value must also agree with the planners' check.
 *
 * The Bench's job: logarithms of 10,000 to 10,199 (a sliver of Prony's table of
 * 1 to 200,000), worked to 14 places as Prony's were, printed to 7, in sheets
 * of 25 rows with three orders of differences.
 */
import { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import type { Sim } from '../../core/sim';
import { hours, minutes, sec, type Time } from '../../core/time';
import type { SequenceTrack, WireRecorder, WireTrack } from '../../core/wire';

export type Rank = 'mathematician' | 'planner' | 'worker';

export interface WorkshopConfig {
  mathematicians: number;
  planners: number;
  workers: number;
  /** Chance that one addition (or subtraction) goes wrong. */
  errorRate: number;
  /** The table: logarithms of first … first + rows − 1. */
  first: number;
  rows: number;
  /** Rows per sheet (one interval). */
  sheetRows: number;
  /** Orders of differences the workers add (the last is constant on a sheet). */
  order: number;
}

export const DEFAULT_WORKSHOP: WorkshopConfig = {
  mathematicians: 2,
  planners: 3,
  workers: 8,
  errorRate: 0.01,
  first: 10000,
  rows: 200,
  sheetRows: 25,
  order: 3,
};

/** Human error rates per operation, from human-reliability tables (Kirwan 1994; Park 1987). */
export const ERROR_RATES = [
  { value: 0.001, label: '1 in 1000: a simple routine operation (Kirwan)' },
  { value: 0.01, label: '1 in 100: a routine operation needing care (Kirwan)' },
  { value: 0.03, label: '3 in 100: simple arithmetic, checked only by its doer (Park)' },
  { value: 0, label: 'never (no one is so careful)' },
] as const;

export const WORK = {
  /** One addition by a worker: "around 700 calculations a day" (Wikipedia, citing Grier 2005), over an 8-hour day. */
  addition: sec(41),
  /** One subtraction by a planner differencing a sheet: the same pace. ASSUMED. */
  subtraction: sec(41),
  /** The first section's choice of formulas, for one mathematician. ASSUMED. */
  formulas: hours(3),
  /** A planner works out one sheet's starting value, differences and check value from the formula. ASSUMED. */
  prepare: hours(1),
  /** Comparing a sheet's last value with the planners' check value. ASSUMED. */
  closure: minutes(2),
  /** Copying the finished table out fair: one value. ASSUMED. */
  copy: sec(10),
  /** The working day. ASSUMED. */
  dayStart: 8,
  dayEnd: 18,
};

/** Places the work is carried to (Prony: 14 for the logarithms of numbers) and printed to. */
export const WORKING = 14;
export const PRINTED = 7;
const SCALE = 10n ** BigInt(WORKING);
const PRINT_DIV = 10n ** BigInt(WORKING - PRINTED);
/** How far a sheet's last value may stand from the formula's for the method alone (worked out for this table: under 5.2 × 10⁻¹¹). */
export const CLOSURE_TOLERANCE = 10n ** BigInt(WORKING - 10);

export interface Slip {
  id: number;
  sheet: number;
  /** The row being worked out when the slip happened (1…rows) and the column (0 = the value, 1 = Δ1 …). */
  row: number;
  col: number;
  error: bigint;
  at: Time;
  worker: number;
  /** A slip in a difference on the sheet's last rows never reaches a value: it cannot matter. */
  harmless: boolean;
  foundAt: Time | null;
}

export type SheetStatus = 'to prepare' | 'preparing' | 'ready' | 'adding' | 'to check' | 'checking' | 'to redo' | 'redoing' | 'done';

export interface Sheet {
  index: number;
  x0: number;
  rows: number;
  /** The planners' starting value and differences: f, Δ1 … Δorder, in units of 10⁻¹⁴. */
  start: bigint[] | null;
  /** f(x0 + rows) worked from the formula. */
  check: bigint | null;
  /** Rows as written: [f, Δ1 … Δ(order−1)] for row 0…rows. */
  written: bigint[][];
  status: SheetStatus;
  /** The row a redo starts from. */
  from: number;
  worker: number | null;
  task: { kind: 'prepare' | 'add' | 'check'; from: Time; to: Time; row0: number; person: number } | null;
  checks: number;
  redos: number;
  /** What the last check found: the first non-zero difference of order+1, or null. */
  found: { row: number; value: bigint } | null;
}

export interface Person {
  id: number;
  rank: Rank;
  name: string;
  task: { kind: 'formulas' | 'prepare' | 'add' | 'check' | 'copy'; sheet: number; from: Time; to: Time } | null;
  /** Additions or subtractions done. */
  ops: number;
}

export interface WorkshopStats {
  additions: number;
  subtractions: number;
  slips: number;
  harmless: number;
  found: number;
  redos: number;
  startedAt: Time | null;
  finishedAt: Time | null;
}

export type Phase = 'not begun' | 'formulas' | 'sheets' | 'fair copy' | 'done';

/** log10 x in units of 10⁻¹⁴, from the formula (here, the double-precision logarithm, good to about 10⁻¹⁶). */
export function logUnits(x: number): bigint {
  const c = Math.floor(Math.log10(x));
  return BigInt(c) * SCALE + BigInt(Math.round(Math.log10(x / 10 ** c) * 1e14));
}

/** The k-th forward difference at x0 from exact values. */
function differences(x0: number, order: number): bigint[] {
  const v = Array.from({ length: order + 1 }, (_, i) => logUnits(x0 + i));
  const out: bigint[] = [v[0]];
  let row = v;
  for (let k = 1; k <= order; k++) {
    row = row.slice(1).map((y, i) => y - row[i]);
    out.push(row[0]);
  }
  return out;
}

/** The (n)-th differences of a column. */
export function diffs(col: bigint[], n: number): bigint[] {
  let row = col;
  for (let k = 0; k < n; k++) row = row.slice(1).map((y, i) => y - row[i]);
  return row;
}

/** Units of 10⁻¹⁴ as a decimal ('4.00004342727686', '−0.00000000434294'). */
export function fmtUnits(u: bigint, places = WORKING): string {
  const neg = u < 0n;
  const a = neg ? -u : u;
  const scale = 10n ** BigInt(WORKING);
  let int = a / scale;
  let frac = a % scale;
  if (places < WORKING) {
    const div = 10n ** BigInt(WORKING - places);
    let q = (frac + div / 2n) / div;
    if (q >= 10n ** BigInt(places)) {
      int += 1n;
      q -= 10n ** BigInt(places);
    }
    frac = q;
  }
  return `${neg ? '−' : ''}${int}.${String(frac).padStart(places, '0')}`;
}

/** A printed value: the logarithm rounded to 7 places, in units of 10⁻⁷. */
export function printed(u: bigint): bigint {
  return (u + PRINT_DIV / 2n) / PRINT_DIV;
}

const NAMES: Record<Rank, string[]> = {
  mathematician: ['Legendre', 'Carnot', 'a geometer', 'an astronomer', 'a professor', 'an engineer'],
  planner: ['a planner'],
  worker: ['a hairdresser', 'a wigmaker', 'a clerk', 'a hairdresser', 'a hairdresser', 'a former lackey', 'a hairdresser', 'a clerk'],
};

export class Workshop {
  readonly config: WorkshopConfig;
  readonly sheets: Sheet[] = [];
  readonly people: Person[] = [];
  readonly slips: Slip[] = [];
  phase: Phase = 'not begun';
  stats: WorkshopStats = { additions: 0, subtractions: 0, slips: 0, harmless: 0, found: 0, redos: 0, startedAt: null, finishedAt: null };
  readonly changed = new Emitter<void>();
  readonly finished = new Emitter<void>();
  /** Values copied fair so far. */
  copied = 0;
  private waking = false;
  private slipSeq = 0;
  private busyTracks: Record<Rank, WireTrack> | null = null;
  private seq: SequenceTrack | null = null;

  constructor(
    readonly sim: Sim,
    config: Partial<WorkshopConfig> = {},
    private readonly paper: PaperRecorder | null = null,
    wire: WireRecorder | null = null,
  ) {
    this.config = { ...DEFAULT_WORKSHOP, ...config };
    const c = this.config;
    c.mathematicians = clampInt(c.mathematicians, 1, 6);
    c.planners = clampInt(c.planners, 1, 8);
    c.workers = clampInt(c.workers, 1, 16);
    c.sheetRows = clampInt(c.sheetRows, 5, 50);
    c.order = clampInt(c.order, 2, 4);
    this.staff();
    if (wire) {
      this.busyTracks = {
        mathematician: wire.track({ id: 'first', label: 'First section busy', kind: 'analog', min: 0, max: 6 }),
        planner: wire.track({ id: 'second', label: 'Second section busy', kind: 'analog', min: 0, max: 8 }),
        worker: wire.track({ id: 'third', label: 'Third section busy', kind: 'analog', min: 0, max: 16 }),
      };
      for (const t of Object.values(this.busyTracks)) t.push(0);
      this.seq = wire.sequence({ id: 'sheets', label: 'Sheets', lanes: ['Mathematicians', 'Planners', 'Workers'] });
    }
  }

  /** Change the ranks (before the work begins). */
  assign(c: Partial<Pick<WorkshopConfig, 'mathematicians' | 'planners' | 'workers' | 'errorRate'>>): void {
    if (this.phase !== 'not begun') return;
    Object.assign(this.config, c);
    this.config.mathematicians = clampInt(this.config.mathematicians, 1, 6);
    this.config.planners = clampInt(this.config.planners, 1, 8);
    this.config.workers = clampInt(this.config.workers, 1, 16);
    this.staff();
    this.changed.emit();
  }

  private staff(): void {
    this.people.length = 0;
    const add = (rank: Rank, n: number) => {
      for (let i = 0; i < n; i++) this.people.push({ id: this.people.length, rank, name: NAMES[rank][i % NAMES[rank].length], task: null, ops: 0 });
    };
    add('mathematician', this.config.mathematicians);
    add('planner', this.config.planners);
    add('worker', this.config.workers);
  }

  get busy(): boolean {
    return this.phase === 'formulas' || this.phase === 'sheets' || this.phase === 'fair copy';
  }

  /** Begin: the first section chooses the formulas. */
  begin(): void {
    if (this.phase !== 'not begun') return;
    this.sim.clockStart ??= WORK.dayStart;
    this.stats.startedAt = this.sim.now;
    this.phase = 'formulas';
    const maths = this.people.filter((p) => p.rank === 'mathematician');
    const dur = Math.max(minutes(45), WORK.formulas / maths.length);
    const t0 = this.whenOpen(this.sim.now);
    this.sim.at(t0, () => {
      for (const m of maths) m.task = { kind: 'formulas', sheet: -1, from: this.sim.now, to: this.sim.now + dur };
      this.busy$('mathematician');
      this.changed.emit();
    });
    this.sim.at(t0 + dur, () => {
      for (const m of maths) m.task = null;
      this.busy$('mathematician');
      const c = this.config;
      for (let s = 0; s * c.sheetRows < c.rows; s++) {
        const rows = Math.min(c.sheetRows, c.rows - s * c.sheetRows);
        this.sheets.push({ index: s, x0: c.first + s * c.sheetRows, rows, start: null, check: null, written: [], status: 'to prepare', from: 0, worker: null, task: null, checks: 0, redos: 0, found: null });
      }
      this.seq?.send({ t0, t1: this.sim.now, from: 'Mathematicians', to: 'Planners', label: `formulas: log x, ${c.order} differences, ${c.sheetRows} rows a sheet` });
      this.phase = 'sheets';
      this.changed.emit();
      this.dispatch();
    }, 'the formulas are chosen');
  }

  /** The table as printed (7 places, units of 10⁻⁷), once done; or the error-free table for comparison. */
  table(): bigint[] {
    return this.sheets.flatMap((s, k) => s.written.slice(k === 0 ? 0 : 1).map((r) => printed(r[0]))).slice(0, this.config.rows);
  }

  /** What a slip-free room would print with the same formulas. */
  ideal(): bigint[] {
    const out: bigint[] = [];
    for (const s of this.planSheets()) {
      const rows = this.addRows(s.start, 0, s.rows, null);
      out.push(...rows.slice(out.length === 0 ? 0 : 1).map((r) => printed(r[0])));
    }
    return out.slice(0, this.config.rows);
  }

  /** The values a sheet's x run over (x0 … x0 + rows). */
  xs(s: Sheet): number[] {
    return Array.from({ length: s.rows + 1 }, (_, r) => s.x0 + r);
  }

  // --- the work ------------------------------------------------------------------------------

  private planSheets(): { x0: number; rows: number; start: bigint[] }[] {
    const c = this.config;
    const out: { x0: number; rows: number; start: bigint[] }[] = [];
    for (let s = 0; s * c.sheetRows < c.rows; s++) {
      const x0 = c.first + s * c.sheetRows;
      out.push({ x0, rows: Math.min(c.sheetRows, c.rows - s * c.sheetRows), start: differences(x0, c.order) });
    }
    return out;
  }

  /** Is the room open at t? If not, when does it open? */
  private whenOpen(t: Time): Time {
    const tod = this.sim.timeOfDay(t);
    if (tod === null) return t;
    if (tod >= WORK.dayStart && tod < WORK.dayEnd) return t;
    const hoursUntil = tod < WORK.dayStart ? WORK.dayStart - tod : 24 - tod + WORK.dayStart;
    return t + hours(hoursUntil);
  }

  private dispatch(): void {
    if (this.phase !== 'sheets') return;
    const now = this.sim.now;
    const open = this.whenOpen(now);
    if (open > now) {
      if (!this.waking) {
        this.waking = true;
        this.sim.at(open, () => {
          this.waking = false;
          this.dispatch();
        }, 'the room opens');
      }
      return;
    }
    for (const p of this.people) {
      if (p.task) continue;
      if (p.rank === 'planner') {
        const toCheck = this.sheets.find((s) => s.status === 'to check');
        if (toCheck) {
          this.check(p, toCheck);
          continue;
        }
        const toPrep = this.sheets.find((s) => s.status === 'to prepare');
        if (toPrep) this.prepare(p, toPrep);
      } else if (p.rank === 'worker') {
        const sheet = this.sheets.find((s) => s.status === 'to redo') ?? this.sheets.find((s) => s.status === 'ready');
        if (sheet) this.add(p, sheet);
      }
    }
    this.busy$('planner');
    this.busy$('worker');
    if (this.sheets.length && this.sheets.every((s) => s.status === 'done')) this.fairCopy();
    this.changed.emit();
  }

  private prepare(p: Person, s: Sheet): void {
    const t0 = this.sim.now;
    const t1 = t0 + WORK.prepare;
    s.status = 'preparing';
    s.task = { kind: 'prepare', from: t0, to: t1, row0: 0, person: p.id };
    p.task = { kind: 'prepare', sheet: s.index, from: t0, to: t1 };
    this.sim.at(t1, () => {
      s.start = differences(s.x0, this.config.order);
      s.check = logUnits(s.x0 + s.rows);
      s.written = [this.rowFromStart(s.start)];
      s.status = 'ready';
      s.task = null;
      p.task = null;
      this.seq?.send({ t0, t1, from: 'Planners', to: 'Workers', label: `sheet ${s.index + 1} ready: log ${s.x0} and its differences` });
      if (s.index === 0) this.paperRow(s, 0, `planners: log ${s.x0} and its differences, from the formula`);
      this.dispatch();
    }, `sheet ${s.index + 1} prepared`);
  }

  private rowFromStart(start: bigint[]): bigint[] {
    return start.slice(0, this.config.order);
  }

  /**
   * Fill rows r0+1 … rows from row r0. Each row is `order` additions; each may
   * slip. Returns all rows 0 … rows (rows before r0 kept from `prev`).
   */
  private addRows(start: bigint[], r0: number, rows: number, slipFor: ((row: number, col: number, v: bigint) => bigint) | null, prev?: bigint[][]): bigint[][] {
    const order = this.config.order;
    const top = start[order];
    const out: bigint[][] = prev ? prev.slice(0, r0 + 1).map((r) => r.slice()) : [this.rowFromStart(start)];
    for (let r = r0 + 1; r <= rows; r++) {
      const p = out[r - 1];
      const next: bigint[] = [];
      for (let c = 0; c < order; c++) {
        let v = p[c] + (c + 1 < order ? p[c + 1] : top);
        if (slipFor) v = slipFor(r, c, v);
        next.push(v);
      }
      out.push(next);
    }
    return out;
  }

  private add(p: Person, s: Sheet): void {
    const redo = s.status === 'to redo';
    const r0 = redo ? s.from : 0;
    const order = this.config.order;
    const t0 = this.sim.now;
    const per = WORK.addition * order;
    const t1 = t0 + (s.rows - r0) * per;
    s.status = redo ? 'redoing' : 'adding';
    s.worker = p.id;
    s.task = { kind: 'add', from: t0, to: t1, row0: r0, person: p.id };
    p.task = { kind: 'add', sheet: s.index, from: t0, to: t1 };
    const rng = this.sim.rng;
    const rate = this.config.errorRate;
    const newSlips: Slip[] = [];
    const written = this.addRows(
      s.start!,
      r0,
      s.rows,
      (row, col, v) => {
        if (!(rate > 0) || !rng.chance(rate)) return v;
        // a wrong figure: one digit off by 1–9, anywhere in the number
        const digits = (v < 0n ? -v : v).toString().length;
        const pos = rng.int(digits);
        const k = BigInt(1 + rng.int(9)) * (rng.chance(0.5) ? 1n : -1n);
        const err = k * 10n ** BigInt(pos);
        newSlips.push({ id: this.slipSeq++, sheet: s.index, row, col, error: err, at: t0 + (row - r0 - 1) * per + (col + 1) * WORK.addition, worker: p.id, harmless: row + col > s.rows, foundAt: null });
        return v + err;
      },
      s.written,
    );
    // the rows appear as they are written
    for (let r = r0 + 1; r <= s.rows; r++) {
      const at = t0 + (r - r0) * per;
      this.sim.at(at, () => {
        s.written[r] = written[r];
        s.written.length = r + 1;
        p.ops += order;
        this.stats.additions += order;
        for (const sl of newSlips) if (sl.row === r) {
          this.slips.push(sl);
          this.stats.slips++;
          if (sl.harmless) this.stats.harmless++;
        }
        if (s.index === 0) this.paperRow(s, r, '');
        this.changed.emit();
      });
    }
    this.sim.at(t1, () => {
      s.status = 'to check';
      s.task = null;
      p.task = null;
      this.seq?.send({ t0, t1, from: 'Workers', to: 'Planners', label: `sheet ${s.index + 1} ${redo ? `added again from row ${r0}` : 'added'}` });
      this.dispatch();
    }, `sheet ${s.index + 1} added`);
  }

  /** A planner checks a sheet: its last value against the check value, and its differences one order higher than were used. */
  private check(p: Person, s: Sheet): void {
    const order = this.config.order;
    const n = order + 1;
    // re-difference from a few rows before any redo
    const from = Math.max(0, s.from - n);
    const vals = s.written.length - from;
    let subs = 0;
    for (let k = 1; k <= n; k++) subs += Math.max(0, vals - k);
    const t0 = this.sim.now;
    const t1 = t0 + WORK.closure + subs * WORK.subtraction;
    s.status = 'checking';
    s.task = { kind: 'check', from: t0, to: t1, row0: from, person: p.id };
    p.task = { kind: 'check', sheet: s.index, from: t0, to: t1 };
    this.sim.at(t1, () => {
      p.ops += subs;
      this.stats.subtractions += subs;
      s.checks++;
      const col = s.written.map((r) => r[0]);
      const d = diffs(col, n);
      const j = d.findIndex((v) => v !== 0n);
      const last = col[col.length - 1];
      const closes = s.check !== null && (last > s.check ? last - s.check : s.check - last) <= CLOSURE_TOLERANCE;
      s.task = null;
      p.task = null;
      if (j < 0 && closes) {
        s.found = null;
        s.status = 'done';
        this.seq?.send({ t0, t1, from: 'Planners', to: 'Planners', label: `sheet ${s.index + 1}: differences all zero, closes` });
        if (s.index === 0) this.paperRow(s, -1, `checked: ${n}th differences all zero; last value agrees with the formula`);
      } else {
        // the first non-zero difference: every row up to it is good
        const row = Math.max(0, j);
        s.found = { row, value: j >= 0 ? d[j] : 0n };
        for (const sl of this.slips) if (sl.sheet === s.index && !sl.harmless && sl.foundAt === null && sl.row > row) {
          sl.foundAt = this.sim.now;
          this.stats.found++;
        }
        s.from = row;
        s.redos++;
        this.stats.redos++;
        s.written.length = row + 1;
        s.status = 'to redo';
        this.seq?.send({ t0, t1, from: 'Planners', to: 'Workers', label: `sheet ${s.index + 1}: a ${n}th difference is ${fmtUnits(s.found.value).replace(/^(−?)0\.0*/, '$1')} at row ${row}: add again from there`, color: '#ff5a5a' });
        if (s.index === 0) this.paperRow(s, -1, `checked: a ${n}th difference is not zero at row ${row}; add again from row ${row}`);
      }
      this.dispatch();
    }, `sheet ${s.index + 1} checked`);
  }

  private fairCopy(): void {
    if (this.phase !== 'sheets') return;
    this.phase = 'fair copy';
    const p = this.people.find((x) => x.rank === 'planner')!;
    const t0 = this.sim.now;
    const n = this.config.rows;
    const t1 = t0 + n * WORK.copy;
    p.task = { kind: 'copy', sheet: -1, from: t0, to: t1 };
    for (let i = 1; i <= n; i++) this.sim.at(t0 + i * WORK.copy, () => (this.copied = i));
    this.sim.at(t1, () => {
      p.task = null;
      this.phase = 'done';
      this.stats.finishedAt = this.sim.now;
      this.busy$('planner');
      this.changed.emit();
      this.finished.emit();
    }, 'the table is copied fair');
  }

  private busy$(rank: Rank): void {
    this.busyTracks?.[rank].push(this.people.filter((p) => p.rank === rank && p.task).length);
  }

  private paperRow(s: Sheet, r: number, note: string): void {
    if (!this.paper) return;
    if (r < 0) {
      this.paper.row({ x: '', f: '', d1: '', d2: '', d3: '' }, note);
      return;
    }
    const row = s.written[r];
    if (!row) return;
    this.paper.row({ x: s.x0 + r, f: fmtUnits(row[0]), d1: fmtUnits(row[1]), d2: row[2] !== undefined ? fmtUnits(row[2]) : '', d3: fmtUnits(s.start![this.config.order]) }, note || undefined);
  }

  static paperColumns() {
    return [
      { key: 'x', label: 'x', predict: false },
      { key: 'f', label: 'log x (14 places)', hint: 'The row above plus its Δ1' },
      { key: 'd1', label: 'Δ1', hint: 'The row above plus its Δ2' },
      { key: 'd2', label: 'Δ2', hint: 'The row above plus Δ3' },
      { key: 'd3', label: 'Δ3 (constant)', predict: false },
    ];
  }

  /** Every slip that could reach the table, and whether a check found it. */
  harmful(): Slip[] {
    return this.slips.filter((s) => !s.harmless);
  }

  state(): Record<string, string | number> {
    const done = this.sheets.filter((s) => s.status === 'done').length;
    return {
      phase: this.phase,
      ranks: `${this.config.mathematicians} mathematicians · ${this.config.planners} planners · ${this.config.workers} workers`,
      sheets: this.sheets.length ? `${done} of ${this.sheets.length} done` : 'not yet planned',
      additions: this.stats.additions,
      slips: `${this.stats.slips} (${this.stats.harmless} harmless)`,
      'found by differences': this.stats.found,
      'sheets added again': this.stats.redos,
    };
  }
}

function clampInt(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(Number.isFinite(v) ? v : lo)));
}
