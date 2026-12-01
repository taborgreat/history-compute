/**
 * The office's day of telegrams, the tape programs that tally it, and the
 * people at the machine (headless).
 *
 * The day sheet: each city's telegrams counted by the hour (made up for the
 * bench), with your telegram one more for its city. The tally program totals
 * each city's column and the day's grand total.
 *
 *  - On Zuse's machines a number gets in only from the keyboard: at each Lu the
 *    machine stops, the operator keys the next count, and the program adds it
 *    to the city's word in memory; at each Ld the machine stops with the total
 *    on its lamps (or the Z1's display plates) and the operator types it onto
 *    the tally sheet.
 *  - On the Mark I the counts are set by hand on constant registers before the
 *    run; the program adds them into counters and the machine's own typewriter
 *    types the totals.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import { sec, type Time } from '../../core/time';
import { MISC_7, PRINT_COUNTER_IN, switchCode, TYPEWRITER_I, type MarkLine } from './machine-mark1';
import type { ZuseInstruction } from './machine-zuse';
import { toEntry, type DecimalEntry } from './zuse';

export const CITIES = ['Boston', 'New York', 'Philadelphia'] as const;
export const HOURS = ['9', '10', '11', '12'];
/** Telegrams for each city by the hour (made up for the bench). */
export const COUNTS: number[][] = [
  [7, 12, 9, 5],
  [14, 11, 16, 8],
  [4, 6, 3, 7],
];

/** The people's pace (assumed): keying a number, reading the lamps and typing a total, setting a dial register. */
export const PEOPLE = { perDigit: sec(0.8), release: sec(1.5), readLamps: sec(2.5), perTyped: sec(0.35), setRegister: sec(4), startUp: sec(3) };

export interface SheetEntry {
  city: number;
  label: string;
  value: number;
}

export class DaySheet {
  readonly entries: SheetEntry[] = [];
  /** The totals typed onto the tally sheet, in the program's order (each city, then the day). */
  readonly totals: { label: string; value: number; by: string; at: Time }[] = [];
  readonly changed = new Emitter<void>();
  constructor(readonly telegramCity: number | null) {
    CITIES.forEach((_, c) => COUNTS[c].forEach((v, h) => this.entries.push({ city: c, label: `${CITIES[c]}, ${HOURS[h]} o’clock`, value: v })));
    if (telegramCity !== null) this.entries.push({ city: telegramCity, label: `${CITIES[telegramCity]}: your telegram`, value: 1 });
  }
  byCity(c: number): SheetEntry[] {
    return this.entries.filter((e) => e.city === c);
  }
  /** What each city's total should be, and the day's. */
  expected(): { label: string; value: number }[] {
    const per = CITIES.map((name, c) => ({ label: name, value: this.byCity(c).reduce((s, e) => s + e.value, 0) }));
    return [...per, { label: 'the day', value: per.reduce((s, p) => s + p.value, 0) }];
  }
  type(label: string, value: number, by: string, at: Time): void {
    this.totals.push({ label, value, by, at });
    this.changed.emit();
  }
}

/** A Zuse program with, for each Lu row, the sheet entry it reads, and for each Ld row what it shows. */
export interface ZuseProgram {
  lines: ZuseInstruction[];
  reads: Map<number, SheetEntry>;
  shows: Map<number, string>;
}

/**
 * The tally on Zuse's machine. Each city's running total lives in a word of memory (1, 2, 3):
 *   Lu, Ps c                   the first count into word c
 *   Lu, Pr c, Ls1, Ps c        each further count: keyed into R1, word c into R2, added, stored
 *   Pr c, Ld                   the city's total on the lamps
 * then the day: Pr 1, Pr 2, Ls1, Pr 3, Ls1, Ps 4, Pr 4, Ld.
 */
export function zuseTally(sheet: DaySheet): ZuseProgram {
  const lines: ZuseInstruction[] = [];
  const reads = new Map<number, SheetEntry>();
  const shows = new Map<number, string>();
  CITIES.forEach((city, c) => {
    const z = c + 1;
    sheet.byCity(c).forEach((e, k) => {
      reads.set(lines.length, e);
      lines.push({ op: 'Lu', note: `key ${e.label}: ${e.value}` });
      if (k === 0) lines.push({ op: 'Ps', z, note: `word ${z} holds ${city}'s total so far` });
      else {
        lines.push({ op: 'Pr', z, note: `word ${z} into R2` });
        lines.push({ op: 'Ls1', note: 'R1 + R2 into R1' });
        lines.push({ op: 'Ps', z, note: `back into word ${z}` });
      }
    });
    lines.push({ op: 'Pr', z, note: `${city}'s total into R1` });
    shows.set(lines.length, city);
    lines.push({ op: 'Ld', note: `show ${city}'s total` });
  });
  lines.push({ op: 'Pr', z: 1, note: 'Boston into R1' }, { op: 'Pr', z: 2, note: 'New York into R2' }, { op: 'Ls1', note: 'added' }, { op: 'Pr', z: 3, note: 'Philadelphia into R2' }, { op: 'Ls1', note: 'added' }, { op: 'Ps', z: 4, note: 'the day into word 4' }, { op: 'Pr', z: 4, note: 'the day into R1' });
  shows.set(lines.length, 'the day');
  lines.push({ op: 'Ld', note: 'show the day’s total' });
  return { lines, reads, shows };
}

/** A Mark I program, and which constant register holds which sheet entry. */
export interface MarkProgram {
  lines: MarkLine[];
  switches: SheetEntry[];
  shows: Map<number, string>;
}

/**
 * The tally on the Mark I. Each sheet entry is set on a constant register; each city's total
 * is built in a counter (1, 2, 3), the day's in counter 4:
 *   OUT c  IN c  MISC 7      reset counter c
 *   OUT sw IN c              add a register into it (a blank MISC is plus)
 *   OUT c  IN 7432           read it into the print counter
 *          IN 752 MISC 7     print it on typewriter I
 */
export function markTally(sheet: DaySheet): MarkProgram {
  const lines: MarkLine[] = [];
  const switches: SheetEntry[] = [];
  const shows = new Map<number, string>();
  const print = (c: number, label: string) => {
    lines.push({ out: c, in: PRINT_COUNTER_IN, misc: null, note: `counter ${c} into the print counter` });
    shows.set(lines.length, label);
    lines.push({ out: null, in: TYPEWRITER_I, misc: MISC_7, note: `print ${label}'s total on typewriter I` });
  };
  CITIES.forEach((city, c) => {
    const ctr = c + 1;
    lines.push({ out: ctr, in: ctr, misc: MISC_7, note: `reset counter ${ctr} (${city})` });
    for (const e of sheet.byCity(c)) {
      switches.push(e);
      lines.push({ out: switchCode(switches.length), in: ctr, misc: null, note: `add ${e.label} (register ${switches.length}: ${e.value})` });
    }
    print(ctr, city);
  });
  lines.push({ out: 4, in: 4, misc: MISC_7, note: 'reset counter 4 (the day)' });
  for (const c of [1, 2, 3]) lines.push({ out: c, in: 4, misc: null, note: `add counter ${c} into counter 4` });
  print(4, 'the day');
  return { lines, switches, shows };
}

/**
 * The operator at a Zuse machine: keys each count when the machine stops for one, reads each
 * total off the lamps and types it on the tally sheet, then lets the machine go on.
 */
export class ZuseOperator {
  busy = false;
  doing: 'idle' | 'keying' | 'reading' | 'typing' = 'idle';
  auto = true;
  private timers: EventHandle[] = [];
  readonly changed = new Emitter<void>();
  constructor(
    private readonly sim: Sim,
    private readonly who: string,
  ) {}

  /** Key an entry: four digits, the exponent, the release. */
  key(entry: DecimalEntry, done: (e: DecimalEntry) => void): void {
    this.busy = true;
    this.set('keying');
    const t = PEOPLE.perDigit * 4 + PEOPLE.release;
    this.later(t, () => {
      this.busy = false;
      this.set('idle');
      done(entry);
    }, `${this.who} keys ${entry.digits}`);
  }

  /** Read the lamps and type the total on the sheet. */
  copy(text: string, done: () => void): void {
    this.busy = true;
    this.set('reading');
    this.later(PEOPLE.readLamps, () => {
      this.set('typing');
      this.later(PEOPLE.perTyped * (text.length + 12), () => {
        this.busy = false;
        this.set('idle');
        done();
      }, `${this.who} types the total`);
    }, `${this.who} reads the lamps`);
  }

  private set(d: ZuseOperator['doing']): void {
    this.doing = d;
    this.changed.emit();
  }
  private later(dt: Time, fn: () => void, label: string): void {
    this.timers.push(this.sim.after(dt, fn, label));
  }
  stop(): void {
    for (const h of this.timers) this.sim.cancel(h);
    this.timers = [];
    this.busy = false;
    this.doing = 'idle';
  }
  dispose(): void {
    this.stop();
    this.changed.clear();
  }
}

export { toEntry };
