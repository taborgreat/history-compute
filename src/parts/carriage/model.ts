/**
 * The carriage and platen: a typewriter's (and a page teleprinter's) way of
 * putting letters on a page in rows. Born at A3b; A5's page printer and A6's
 * CR / LF demonstration use it, and A7's Model 33 uses it with a moving print
 * head instead of a moving paper carriage. Headless, on the sim clock.
 *
 * How it works (the rule on the Inside card):
 *  1. Each character is struck at the printing point, then the ESCAPEMENT lets
 *     the carriage move one letter space (a spring pulls it; the escapement's
 *     dog lets one tooth of the rack pass at each stroke).
 *  2. CARRIAGE RETURN draws the carriage back to the left margin.
 *  3. LINE FEED turns the platen one line, carrying the paper up.
 *  4. These are two separate motions. On the 1874 Sholes & Glidden one pull of
 *     the treadle cord did both: it first rocked the ratchet lever that turns
 *     the platen a line, then drew the carriage back (Clough and Jenne, US
 *     199,263). On a teleprinter they are two separate codes, CR and LF.
 *  5. A bell rings a few spaces before the right margin. At the margin the
 *     carriage can go no further: more letters pile up in the last place.
 *
 * The page keeps every strike where it landed (overstrikes too), so what you
 * typed can be read back line by line.
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { EventHandle, Sim } from '../../core/sim';
import { ms, type Time } from '../../core/time';

export interface CarriageSpec {
  /** Letter spaces from the left margin to the right margin. */
  columns: number;
  /** The escapement's step, mm (2.54 for ten to the inch). */
  pitchMm: number;
  /** One line space, mm (4.23 for six lines to the inch). */
  lineMm: number;
  /** Paper width, mm, and where the left margin sits on it, mm from the paper's left edge. */
  paperWidthMm: number;
  marginMm: number;
  /** Lines on one sheet before it runs out (0: a continuous roll). */
  pageLines: number;
  /** The bell rings as the carriage reaches this column (0-based), or null for no bell. */
  bellAt: number | null;
  /** One letter space of carriage travel, µs. */
  escapeUs: Time;
  /** A carriage return: a fixed part (starting, the knock at the margin stop) plus so much per column travelled, µs. */
  returnFixedUs: Time;
  returnUsPerColumn: Time;
  /** Turning the platen one line, µs. */
  feedUs: Time;
  /** What travels across the line: the paper on its carriage (typewriters, the Model 15) or a print head (the Model 33). */
  moving: 'paper' | 'head';
}

export interface Strike {
  sheet: number;
  line: number;
  column: number;
  ch: string;
  t: Time;
}

export type CarriageEventKind = 'strike' | 'space' | 'backspace' | 'return' | 'feed' | 'bell' | 'margin' | 'sheet';

export interface CarriageEvent {
  kind: CarriageEventKind;
  t: Time;
  column: number;
  line: number;
  ch?: string;
  /** For motions: how long it takes, µs. */
  duration?: Time;
  /** For a return: the column it came back from. */
  from?: number;
}

/**
 * Figures for an 1874 Sholes & Glidden. Ten letters to the inch, six lines to
 * the inch, a 6½-inch line on letter paper and the bell eight spaces before
 * the margin are ASSUMED (no figure for the S&G found); the treadle return and
 * the ratchet-lever line space are from Clough and Jenne (US 199,263), the
 * bell and its trip from Sholes (US 207,559).
 */
export const SHOLES_GLIDDEN_CARRIAGE: CarriageSpec = {
  columns: 65,
  pitchMm: 2.54,
  lineMm: 4.23,
  paperWidthMm: 216,
  marginMm: 25.4,
  pageLines: 54,
  bellAt: 57,
  escapeUs: ms(14),
  returnFixedUs: ms(160),
  returnUsPerColumn: ms(6),
  feedUs: ms(110),
  moving: 'paper',
};

/**
 * A page teleprinter's carriage, after the Teletype Model 15: 72 characters to
 * the line (Teletype's adjustment bulletins speak of a 72 to 76 character
 * range), on a continuous roll. The pitch, line space and the motions' times
 * are assumed; the return is given about one and a half character times at
 * 60 words a minute, the reason operators followed CR with LF and a LTRS.
 */
export const TELEPRINTER_CARRIAGE: CarriageSpec = {
  columns: 72,
  pitchMm: 2.54,
  lineMm: 4.23,
  paperWidthMm: 216,
  marginMm: 17,
  pageLines: 0,
  bellAt: null,
  escapeUs: ms(10),
  returnFixedUs: ms(40),
  returnUsPerColumn: ms(2.8),
  feedUs: ms(60),
  moving: 'paper',
};

export class Carriage {
  readonly partId = 'carriage';
  /** Column the next character will print in (0 = the left margin). */
  column = 0;
  /** Line at the printing point. */
  line = 0;
  /** Sheets put in so far (the first is 0). */
  sheet = 0;
  /** The carriage's place, in columns (continuous: the view reads it every frame). */
  readonly x: Motion;
  /** The platen's turn, in lines (continuous). */
  readonly feed: Motion;
  readonly strikes: Strike[] = [];
  readonly events = new Emitter<CarriageEvent>();
  bells = 0;
  returns = 0;
  feeds = 0;
  /** Times the carriage was at the margin and a letter piled up. */
  pileUps = 0;
  private pendingReturn: EventHandle | null = null;

  constructor(
    private readonly sim: Sim,
    readonly spec: CarriageSpec,
  ) {
    this.x = new Motion(sim, 0);
    this.feed = new Motion(sim, 0);
  }

  /** The sim's time now (for views that animate on sim time). */
  get now(): Time {
    return this.sim.now;
  }

  /** At the last column (the next letter prints there and the carriage cannot move on). */
  get atMargin(): boolean {
    return this.column >= this.spec.columns - 1;
  }

  /** Is the carriage or the platen still moving? */
  get moving(): boolean {
    return this.x.moving || this.feed.moving;
  }

  /** Where the printing point is on the line now, in columns (between two during a return). */
  position(t: Time = this.sim.now): number {
    return this.x.at(t);
  }

  /** Strike a letter where the carriage stands now, then let it escape one space. */
  strike(ch: string): Strike {
    const s = this.print(ch);
    this.advance();
    return s;
  }

  /** Strike a letter without escaping (the escapement is worked separately, by the key coming up). */
  print(ch: string): Strike {
    const col = Math.max(0, Math.min(this.spec.columns - 1, Math.round(this.x.at())));
    const s: Strike = { sheet: this.sheet, line: this.line, column: col, ch, t: this.sim.now };
    this.strikes.push(s);
    if (this.strikes.length > 50_000) this.strikes.splice(0, this.strikes.length - 50_000);
    this.emit('strike', { ch, column: col });
    return s;
  }

  /** The escapement: one letter space to the left of the paper (the printing point moves right). */
  advance(): void {
    if (this.atMargin) {
      this.pileUps++;
      this.emit('margin');
      return;
    }
    this.column++;
    this.x.go(this.column, this.spec.escapeUs, 'out');
    if (this.spec.bellAt !== null && this.column === this.spec.bellAt) {
      this.bells++;
      this.emit('bell');
    }
  }

  /** The space bar: escape without printing. */
  space(): void {
    this.advance();
    this.emit('space');
  }

  backspace(): void {
    if (this.column <= 0) return;
    this.column--;
    this.x.go(this.column, this.spec.escapeUs, 'out');
    this.emit('backspace');
  }

  /** Draw the carriage back to the left margin (one motion). Returns how long it takes. */
  carriageReturn(): Time {
    this.sim.cancel(this.pendingReturn);
    this.pendingReturn = null;
    const from = this.x.at();
    const d = this.spec.returnFixedUs + this.spec.returnUsPerColumn * from;
    this.x.go(0, d, 'inOut');
    this.column = 0;
    this.returns++;
    this.emit('return', { duration: d, from: Math.round(from) });
    return d;
  }

  /** Turn the platen n lines (the other motion). Returns how long it takes. */
  lineFeed(n = 1): Time {
    this.line += n;
    const d = this.spec.feedUs * n;
    this.feed.go(this.line, d, 'inOut');
    this.feeds += n;
    this.emit('feed', { duration: d });
    return d;
  }

  /**
   * The typewriter's return: the line space first (the ratchet lever), then the
   * carriage drawn back to the margin. Two motions, one after the other.
   * Returns when both are done, µs from now.
   */
  returnAndFeed(): Time {
    const f = this.lineFeed(1);
    this.sim.cancel(this.pendingReturn);
    const from = this.x.at();
    this.pendingReturn = this.sim.after(
      f,
      () => {
        this.pendingReturn = null;
        this.carriageReturn();
      },
      'the carriage is drawn back',
    );
    return f + this.spec.returnFixedUs + this.spec.returnUsPerColumn * from;
  }

  /** A fresh sheet in the machine (a typewriter), at the top line and the left margin. */
  newSheet(): void {
    this.sim.cancel(this.pendingReturn);
    this.pendingReturn = null;
    this.sheet++;
    this.line = 0;
    this.column = 0;
    this.x.set(0);
    this.feed.set(0);
    this.emit('sheet');
  }

  /** Is the sheet full (a typewriter's page)? */
  get sheetFull(): boolean {
    return this.spec.pageLines > 0 && this.line >= this.spec.pageLines;
  }

  /** The lines of a sheet as text: each strike in its column (the last strike in a place shows), spaces between. */
  lines(sheet: number = this.sheet): string[] {
    const rows: string[][] = [];
    for (const s of this.strikes) {
      if (s.sheet !== sheet) continue;
      const r = (rows[s.line] ??= []);
      while (r.length < s.column) r.push(' ');
      r[s.column] = s.ch;
    }
    const out: string[] = [];
    for (let i = 0; i < rows.length; i++) out.push((rows[i] ?? []).map((c) => c ?? ' ').join('').replace(/\s+$/, ''));
    return out;
  }

  /** The sheet as text, lines joined with '\n', trailing empty lines dropped. */
  text(sheet: number = this.sheet): string {
    const ls = this.lines(sheet);
    while (ls.length && ls[ls.length - 1] === '') ls.pop();
    return ls.join('\n');
  }

  /** Every strike on a sheet, in order (for drawing the page). */
  strikesOn(sheet: number = this.sheet): Strike[] {
    return this.strikes.filter((s) => s.sheet === sheet);
  }

  state(): Record<string, string | number | boolean> {
    const pos = this.x.at();
    return {
      column: `${this.column + 1} of ${this.spec.columns}`,
      line: this.line + 1,
      carriage: this.x.moving ? (this.x.target < pos ? 'returning' : 'escaping') : 'at rest',
      platen: this.feed.moving ? 'turning' : 'at rest',
      'letter space': `${this.spec.pitchMm} mm`,
      'line space': `${this.spec.lineMm} mm`,
      'bell rung': this.bells,
      returns: this.returns,
      'line feeds': this.feeds,
    };
  }

  dispose(): void {
    this.sim.cancel(this.pendingReturn);
    this.events.clear();
  }

  private emit(kind: CarriageEventKind, extra: Partial<CarriageEvent> = {}): void {
    this.events.emit({ kind, t: this.sim.now, column: this.column, line: this.line, ...extra });
  }
}

export function createCarriage(sim: Sim, spec: CarriageSpec): Carriage {
  return new Carriage(sim, spec);
}
