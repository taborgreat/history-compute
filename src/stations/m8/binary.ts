/**
 * Binary arithmetic as Leibniz set it out in the Mémoires of the Académie
 * royale des sciences for 1703 ("Explication de l'Arithmétique Binaire", dated
 * 5 May 1703): only 0 and 1; "deux s'écrit ici par 10". A person works it on
 * paper: each number written in binary by halving (keep the remainder, halve
 * the rest), then added column by column with the same carry rule as decimal,
 * with two digits instead of ten: 1 + 1 makes 10, write 0 and carry 1. Leibniz
 * marked each carry with a dot under the column; so does this sheet.
 *
 * Headless: the sheet's lines, timed by the hand that writes them.
 */
import { Emitter } from '../../core/emitter';
import type { PaperRecorder } from '../../core/paper';
import type { Sim } from '../../core/sim';
import { ms, sec, type Time } from '../../core/time';
import type { WireRecorder, WireTrack } from '../../core/wire';
import { addBinary, fromBinary, group, halving, toBinary, type BinaryColumn } from './arith';

/** ASSUMED paces (no period figure): writing with a pen, working each step in the head. */
export const BIN_PACE = {
  /** Halving a number in the head and writing the half and the remainder. */
  halve: sec(3),
  /** One column of an addition: two digits and the carry, write the digit, dot the carry. */
  column: ms(1500),
  /** Ruling a line, writing a label. */
  rule: sec(2),
};

export interface SheetLine {
  kind: 'title' | 'halving' | 'number' | 'operand' | 'sum' | 'rule' | 'check' | 'note';
  /** The text as written so far. */
  text: string;
  /** For binary rows, right-aligned in columns. */
  bits?: string;
  /** Decimal beside it, as Leibniz printed his examples. */
  dec?: string;
  /** Columns (places from the right) carrying a dot. */
  dots?: number[];
  /** True while the pen is on this line. */
  writing?: boolean;
}

export interface BinaryStats {
  entries: number;
  halvings: number;
  columns: number;
  carries: number;
  startedAt: Time | null;
  finishedAt: Time | null;
}

export class BinaryDesk {
  readonly lines: SheetLine[] = [];
  /** The running total, in binary, once at least one entry is in. */
  total: string | null = null;
  doing = '';
  readonly changed = new Emitter<void>();
  readonly finished = new Emitter<string>();
  stats: BinaryStats = { entries: 0, halvings: 0, columns: 0, carries: 0, startedAt: null, finishedAt: null };
  private busyUntil: Time;
  private carryTrack: WireTrack | null = null;
  private sumTrack: WireTrack | null = null;

  constructor(
    readonly sim: Sim,
    private readonly paper: PaperRecorder | null = null,
    wire: WireRecorder | null = null,
  ) {
    this.busyUntil = sim.now;
    if (wire) {
      this.sumTrack = wire.track({ id: 'bit', label: 'Digit written', kind: 'digital', high: '1', low: '0' });
      this.carryTrack = wire.track({ id: 'carry', label: 'Carry', kind: 'digital', high: 'carry 1', low: 'no carry' });
      this.sumTrack.push(false);
      this.carryTrack.push(false);
    }
  }

  get busy(): boolean {
    return this.sim.now < this.busyUntil;
  }

  /** The running total in decimal (what the binary says). */
  totalValue(): bigint {
    return this.total ? fromBinary(this.total) : 0n;
  }

  /** Write a number in binary by halving it. Returns its binary numeral (also when it is written later). */
  convert(n: number, label = `${group(n)} in binary`): string {
    const steps = halving(n);
    const bits = toBinary(n);
    let t = this.start();
    this.line(t, { kind: 'title', text: label });
    t += BIN_PACE.rule;
    const shown: string[] = [];
    steps.forEach((s, i) => {
      t += BIN_PACE.halve;
      const at = t;
      this.sim.at(at, () => {
        shown.push(`${group(s.n)} = 2 × ${group(s.q)} + ${s.r}`);
        this.stats.halvings++;
        this.sumTrack?.push(s.r === 1);
        this.sumTrack?.mark(at - BIN_PACE.halve, at, String(s.r), 0);
        this.setLast({ kind: 'halving', text: shown.slice(-3).join('   ·   '), writing: i < steps.length - 1 });
      });
    });
    t += BIN_PACE.rule;
    this.sim.at(t, () => {
      this.setLast({ kind: 'halving', text: 'remainders, read upward:', writing: false });
      this.lines.push({ kind: 'number', text: bits, bits, dec: group(n) });
      this.changed.emit();
    });
    this.busyUntil = t + 1;
    return bits;
  }

  /** How many numbers have been planned into the total (written now or later). */
  private planned = 0;
  /** The total as it will stand once everything planned is written. */
  private plannedTotal: string | null = null;

  /** Write a number in binary and add it into the running total, column by column (the first starts the total). */
  addIn(n: number, label?: string): void {
    this.stats.startedAt ??= this.sim.now;
    const bits = this.convert(n, label ?? `entry ${this.planned + 1}: ${group(n)}`);
    this.planned++;
    const t = this.busyUntil;
    if (this.plannedTotal === null) {
      this.plannedTotal = bits;
      this.sim.at(t, () => {
        this.stats.entries++;
        this.total = bits;
        this.lines.push({ kind: 'note', text: 'the first entry starts the total' });
        this.changed.emit();
      });
      this.busyUntil = t + 1;
      return;
    }
    this.sumInto(bits, n, t);
  }

  /** Add every entry, then check the total by its powers of two. */
  addAll(entries: number[]): void {
    for (const e of entries) this.addIn(e);
    this.check();
  }

  /** How many numbers are written or planned. */
  get plannedCount(): number {
    return this.planned;
  }

  private sumInto(bits: string, n: number, t0: Time): void {
    const before = this.plannedTotal ?? '0';
    const sum = addBinary(before, bits);
    this.plannedTotal = sum.result;
    let t = t0;
    this.sim.at(t, () => {
      this.doing = `add ${bits} to the total`;
      this.lines.push({ kind: 'operand', text: before, bits: before, dec: group(fromBinary(before)) });
      this.lines.push({ kind: 'operand', text: bits, bits, dec: group(n) });
      this.lines.push({ kind: 'rule', text: '' });
      this.lines.push({ kind: 'sum', text: '', bits: '', dots: [], writing: true });
      this.changed.emit();
    });
    sum.columns.forEach((col, i) => {
      const at = t + (i + 1) * BIN_PACE.column;
      this.sim.at(at, () => this.writeColumn(col, sum.columns.length, at, `${group(fromBinary(before))} + ${group(n)}`));
    });
    t += sum.columns.length * BIN_PACE.column + BIN_PACE.rule;
    this.sim.at(t, () => {
      const last = this.lines[this.lines.length - 1];
      last.writing = false;
      last.dec = group(fromBinary(sum.result));
      this.total = sum.result;
      this.stats.entries++;
      this.stats.carries += sum.carries;
      this.changed.emit();
    });
    this.busyUntil = t + 1;
  }

  /** Read the total back as a sum of powers of two, to check it. */
  check(): void {
    let t = this.start();
    this.sim.at(t, () => {
      const bits = this.total ?? '0';
      const powers = [...bits]
        .reverse()
        .map((b, i) => (b === '1' ? 2n ** BigInt(i) : 0n))
        .filter((p) => p > 0n)
        .reverse();
      this.doing = 'read the total back as powers of two';
      this.lines.push({ kind: 'check', text: `${bits} = ${powers.map((p) => group(p)).join(' + ')} = ${group(fromBinary(bits))}` });
      this.changed.emit();
    });
    t += BIN_PACE.rule * 3;
    this.sim.at(t, () => {
      this.stats.finishedAt = this.sim.now;
      this.doing = '';
      this.finished.emit(this.total ?? '0');
      this.changed.emit();
    });
    this.busyUntil = t + 1;
  }

  private writeColumn(col: BinaryColumn, n: number, at: Time, what: string): void {
    const last = this.lines[this.lines.length - 1];
    last.bits = String(col.sum) + (last.bits ?? '');
    last.text = last.bits;
    if (col.carryOut) last.dots = [...(last.dots ?? []), col.place + 1];
    this.stats.columns++;
    this.sumTrack?.push(col.sum === 1);
    this.sumTrack?.mark(at - BIN_PACE.column, at, String(col.sum), 0);
    this.carryTrack?.push(col.carryOut === 1);
    if (col.place === 0) this.carryTrack?.mark(at - BIN_PACE.column, at + (n - 1) * BIN_PACE.column, what, 1);
    this.paper?.row({
      sum: what,
      place: `2^${col.place}`,
      a: col.a,
      b: col.b,
      carryIn: col.carryIn,
      digit: col.sum,
      carryOut: col.carryOut,
    });
    this.changed.emit();
  }

  private start(): Time {
    return Math.max(this.sim.now, this.busyUntil);
  }

  private line(t: Time, l: SheetLine): void {
    this.sim.at(t, () => {
      this.doing = l.text;
      this.lines.push(l);
      this.lines.push({ kind: 'halving', text: '', writing: true });
      this.changed.emit();
    });
  }

  private setLast(l: SheetLine): void {
    this.lines[this.lines.length - 1] = l;
    this.changed.emit();
  }

  static paperColumns() {
    return [
      { key: 'sum', label: 'Adding', predict: false },
      { key: 'place', label: 'Column', predict: false },
      { key: 'a', label: 'Top', predict: false },
      { key: 'b', label: 'Under', predict: false },
      { key: 'carryIn', label: 'Carried in', predict: false },
      { key: 'digit', label: 'Write', hint: 'Top + under + carried in: 0 or 1 is written, 2 writes 0 and carries 1, 3 writes 1 and carries 1' },
      { key: 'carryOut', label: 'Carry', hint: 'A dot under the next column' },
    ];
  }

  state(): Record<string, string | number> {
    return {
      total: this.total ? `${this.total} (${group(this.totalValue())})` : 'not begun',
      'entries in': this.stats.entries,
      'columns added': this.stats.columns,
      carries: this.stats.carries,
    };
  }
}
