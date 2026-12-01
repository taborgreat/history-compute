/**
 * The Paper recorder: a desk-check sheet. One row per step, every part's state
 * in a column, the way engineers walked a machine by hand. Stations define the
 * columns and add rows from their headless model; the Paper lens shows them,
 * and lets you fill the next row yourself and check it against the machine.
 */
import { Emitter } from './emitter';
import type { Sim } from './sim';
import type { Time } from './time';

export interface PaperColumn {
  key: string;
  label: string;
  /** Short explanation shown on hover. */
  hint?: string;
  /** If false, the desk-check mode never asks you to predict this column (e.g. the time). */
  predict?: boolean;
}

export interface PaperRow {
  /** Row number, from 1. */
  n: number;
  t: Time;
  cells: Record<string, string>;
  note?: string;
}

export type PaperValue = string | number | boolean | null | undefined;

export function formatCell(v: PaperValue): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(+v.toFixed(4));
  return v;
}

const MAX_ROWS = 20_000;

export class PaperRecorder {
  title = '';
  columns: PaperColumn[] = [];
  readonly rows: PaperRow[] = [];
  readonly added = new Emitter<PaperRow>();
  readonly reset = new Emitter<void>();
  private count = 0;

  constructor(readonly sim: Sim) {}

  /** Define the sheet. Call once (again if the version changes what is tracked). */
  define(title: string, columns: PaperColumn[]): void {
    this.title = title;
    this.columns = columns;
    this.clear();
  }

  /** Add a row at sim.now. Values are formatted to strings (booleans as 1/0). */
  row(values: Record<string, PaperValue>, note?: string): PaperRow {
    const cells: Record<string, string> = {};
    for (const c of this.columns) cells[c.key] = formatCell(values[c.key]);
    const r: PaperRow = { n: ++this.count, t: this.sim.now, cells, note };
    this.rows.push(r);
    // trim in batches (a quarter over the limit), so a CPU writing a row per cycle stays fast
    if (this.rows.length > MAX_ROWS * 1.25) this.rows.splice(0, this.rows.length - MAX_ROWS);
    this.added.emit(r);
    return r;
  }

  clear(): void {
    this.rows.length = 0;
    this.count = 0;
    this.reset.emit();
  }

  get last(): PaperRow | undefined {
    return this.rows[this.rows.length - 1];
  }
}
