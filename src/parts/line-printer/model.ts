/**
 * The line printer (born at F3): an IBM 1403-style chain printer, headless, on
 * the sim clock. It prints a whole line at a time: a chain of type slugs runs
 * across the paper behind an inked ribbon, and the hammer behind each print
 * position strikes the paper against the chain the instant the right
 * character passes it. Then the paper spaces, or skips to the next form.
 *
 *   const lp = new LinePrinter(sim, IBM_1403_MODEL_2);
 *   lp.printControlled(' HELLO');      // FORTRAN carriage control: ' ' space 1, '0' space 2, '1' new page, '+' none
 *   lp.print('TOTAL', { before: 1 });  // or say it directly: lines to space before (or skip: 'form')
 *   lp.printed.on(({ text, page, line }) => …);  lp.busy, lp.wake (for a computer waiting on it)
 *   lp.pages / lp.tearOff()            the fanfold paper, page by page
 *
 * Real figures (IBM 1403 Printer Component Description, A24-3073): 600 lines
 * a minute single spaced (Models 1 and 2); 132 print positions (Model 2; 100
 * on Model 1), 10 to the inch; six or eight lines to the inch; the chain is
 * five sections of 48 characters (240 slugs) travelling at 7.5 ft a second,
 * slugs 0.1505 in apart; skipping about 33 in a second, 75 in a second on
 * skips of more than eight lines. A character the chain does not carry is
 * left blank.
 *
 * How a line's time is spent here: printing takes the rest of the rated line
 * time after a single space (60 s / lines-a-minute − one space), so single-
 * spaced lines come out at exactly the rated speed; the hammers fire inside
 * that time, each when its character comes round. The carriage-control tape
 * is reduced to its channel 1 (the top of the form).
 */
import { Emitter } from '../../core/emitter';
import { Motion } from '../../core/motion';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';

export interface LinePrinterSpec {
  /** 'IBM 1403 Model 2' */
  name: string;
  /** Rated single-spaced lines a minute. */
  linesPerMinute: number;
  /** Print positions across the line. */
  positions: number;
  /** The characters of one chain section (each printed as itself); anything else prints as a blank. */
  chainSet: string;
  /** Slugs on the whole chain (sections × characters). */
  slugs: number;
  /** Chain speed, inches a second. */
  chainInchesPerSecond: number;
  /** Distance between slugs on the chain, inches. */
  slugPitch: number;
  /** Lines to the inch (6 or 8). */
  linesPerInch: number;
  /** Lines on one form (66: an 11-inch form at six lines to the inch). */
  formLines: number;
  /** Spacing and short skips, inches a second; long skips (more than `fastAfter` lines). */
  skipInchesPerSecond: number;
  fastSkipInchesPerSecond: number;
  fastAfter: number;
}

/** The 1403's H (FORTRAN) arrangement as far as this Bench knows it: 26 letters, 10 digits and 11 of its 12 specials. */
export const CHAIN_H = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+-*/=().,$\'';
/** The A (commercial, BCD) arrangement's characters known here. */
export const CHAIN_A = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ&-*/#@.,$%¤';

export const IBM_1403_MODEL_2: LinePrinterSpec = {
  name: 'IBM 1403 Model 2',
  linesPerMinute: 600,
  positions: 132,
  chainSet: CHAIN_H,
  slugs: 240,
  chainInchesPerSecond: 90,
  slugPitch: 0.1505,
  linesPerInch: 6,
  formLines: 66,
  skipInchesPerSecond: 33,
  fastSkipInchesPerSecond: 75,
  fastAfter: 8,
};

export interface PrintedLine {
  /** What came out (characters the chain lacks are blanks). */
  text: string;
  /** Page (from 1) and line on it (from 1). */
  page: number;
  line: number;
  /** When the hammers fired (start and end of the print scan). */
  t0: Time;
  t1: Time;
  /** Anything the caller wants to keep with the line (a job number). */
  tag?: string;
}

export interface PrintOrder {
  text: string;
  /** Lines to space before printing (0: overprint), or 'form' to skip to the top of the next form. */
  before: number | 'form';
  tag?: string;
}

interface Job extends PrintOrder {
  done?: (l: PrintedLine) => void;
}

export class LinePrinter {
  readonly partId = 'line-printer';
  /** Every line, as it is printed. */
  readonly printed = new Emitter<PrintedLine>();
  /** Fires whenever the printer becomes idle (its queue empty). */
  readonly wake = new Emitter<void>();
  /** The fanfold paper so far: pages of lines ('' for a blank line). */
  readonly pages: string[][] = [[]];
  /** Every printed line, in order. */
  readonly lines: PrintedLine[] = [];
  /** The paper's travel, in lines (continuous: the view moves the paper by it). */
  readonly paper: Motion;
  /** The line being printed now (for the hammers), or null. */
  current: { text: string; t0: Time; t1: Time; fires: Float64Array } | null = null;
  /** Lines printed, pages started, and characters the chain did not have. */
  count = 0;
  missing = 0;
  private readonly queue: Job[] = [];
  private busyFlag = false;
  private pending: EventHandle | null = null;
  /** Where the paper is: the line on the current form that the next print lands on (0-based). */
  private lineOnForm = 0;
  private readonly onChain: Set<string>;

  constructor(
    readonly sim: Sim,
    readonly spec: LinePrinterSpec = IBM_1403_MODEL_2,
  ) {
    this.paper = new Motion(sim, 0);
    this.onChain = new Set([...spec.chainSet]);
  }

  /** The time to print one line (the hammer scan), µs. */
  get printUs(): Time {
    return 60e6 / this.spec.linesPerMinute - this.spaceUs(1);
  }

  /** The time to space `n` lines (or skip that far), µs. */
  spaceUs(n: number): Time {
    if (n <= 0) return 0;
    const inches = n / this.spec.linesPerInch;
    if (n > this.spec.fastAfter) return (inches / this.spec.fastSkipInchesPerSecond) * 1e6 + 15_000;
    return (inches / this.spec.skipInchesPerSecond) * 1e6;
  }

  get busy(): boolean {
    return this.busyFlag;
  }

  /** Lines waiting (and the one printing). */
  get queued(): number {
    return this.queue.length + (this.busyFlag ? 1 : 0);
  }

  /** What a line comes out as: characters the chain lacks are blanks, and it stops at the last position. */
  visible(text: string): string {
    let s = '';
    for (const ch of text.slice(0, this.spec.positions)) s += this.onChain.has(ch) || ch === ' ' ? ch : ' ';
    return s.replace(/\s+$/, '');
  }

  /** Print a line after spacing `before` lines (default 1), or after skipping to the next form. */
  print(text: string, opts: { before?: number | 'form'; tag?: string; done?: (l: PrintedLine) => void } = {}): void {
    this.queue.push({ text, before: opts.before ?? 1, tag: opts.tag, done: opts.done });
    if (!this.busyFlag) this.next();
  }

  /** Print a line whose first character is FORTRAN carriage control (' ' 1, '0' 2, '-' 3, '1' new form, '+' no space). */
  printControlled(line: string, opts: { tag?: string; done?: (l: PrintedLine) => void } = {}): void {
    const cc = line[0] ?? ' ';
    const before: number | 'form' = cc === '1' ? 'form' : cc === '0' ? 2 : cc === '-' ? 3 : cc === '+' ? 0 : 1;
    this.print(line.slice(1), { ...opts, before });
  }

  /** How long the queue will take from now (µs). */
  get backlogUs(): Time {
    let t = 0;
    for (const j of this.queue) t += this.printUs + this.spaceUs(j.before === 'form' ? this.spec.formLines : j.before);
    return t + (this.pendingEnd() ?? 0);
  }

  /** Tear the paper off: the pages printed so far, and a fresh page to go on with. */
  tearOff(): string[][] {
    const out = this.pages.splice(0, this.pages.length).filter((p, i, a) => p.length || i < a.length - 1);
    this.pages.push([]);
    this.lineOnForm = 0;
    return out;
  }

  /** Where hammer `col` strikes for a line printed from t0 (µs after t0), or -1 if its character is not on the chain. */
  fireTime(ch: string, col: number, t0: Time): number {
    const s = this.spec;
    const set = s.chainSet;
    const k = set.indexOf(ch);
    if (k < 0) return -1;
    // the slug for character k in each section is at k + 48·j; the chain moves left at v; column c sits c·0.1 in along
    const slugUs = (s.slugPitch / s.chainInchesPerSecond) * 1e6;
    const travel0 = ((t0 / slugUs) % s.slugs) * s.slugPitch;
    const len = s.slugs * s.slugPitch;
    let best = Infinity;
    for (let j = 0; j < s.slugs / set.length; j++) {
      const pos = (k + j * set.length) * s.slugPitch;
      // the slug is in front of the column when pos - travel ≡ col·0.1 (mod len)
      let d = (pos - travel0 - col * 0.1) % len;
      if (d < 0) d += len;
      best = Math.min(best, (d / s.chainInchesPerSecond) * 1e6);
    }
    return best;
  }

  /** The chain's position at time t, in slugs (for the view: the chain runs continuously). */
  chainAt(t: Time = this.sim.now): number {
    const s = this.spec;
    return ((t / ((s.slugPitch / s.chainInchesPerSecond) * 1e6)) % s.slugs + s.slugs) % s.slugs;
  }

  dispose(): void {
    this.sim.cancel(this.pending);
    this.queue.length = 0;
    this.printed.clear();
    this.wake.clear();
  }

  private pendingEnd(): Time | null {
    return this.current ? Math.max(0, this.current.t1 - this.sim.now) : null;
  }

  private next(): void {
    const job = this.queue.shift();
    if (!job) {
      this.busyFlag = false;
      this.current = null;
      this.wake.emit();
      return;
    }
    this.busyFlag = true;
    const s = this.spec;
    // space or skip first
    let lines = 0;
    let newPage = false;
    if (job.before === 'form') {
      newPage = this.lineOnForm > 0 || this.pages[this.pages.length - 1].length > 0;
      lines = newPage ? s.formLines - this.lineOnForm : 0;
    } else lines = job.before;
    const spaceUs = this.spaceUs(lines);
    const t0 = this.sim.now + spaceUs;
    if (lines) this.paper.go(this.paper.target + lines, spaceUs, 'inOut');
    // the paper moves under the print line: blank lines fill the page; a form boundary starts a new page
    if (job.before === 'form') {
      if (newPage) {
        this.pages.push([]);
        this.lineOnForm = 0;
      }
    } else for (let i = 1; i < lines; i++) this.advanceLine('');
    const text = this.visible(job.text);
    for (const ch of job.text.slice(0, s.positions)) if (ch !== ' ' && !this.onChain.has(ch)) this.missing++;
    const t1 = t0 + this.printUs;
    const fires = new Float64Array(s.positions).fill(-1);
    for (let c = 0; c < Math.min(text.length, s.positions); c++) if (text[c] !== ' ') fires[c] = t0 + this.fireTime(text[c], c, t0);
    this.pending = this.sim.at(
      t0,
      () => {
        this.current = { text, t0, t1, fires };
        this.pending = this.sim.at(
          t1,
          () => {
            this.pending = null;
            const page = this.pages.length;
            const sheet = this.pages[page - 1];
            if (job.before === 0 && sheet.length) {
              // no space: the hammers strike the same line again, over what is there
              const old = sheet.pop()!;
              this.lineOnForm--;
              let merged = '';
              for (let c = 0; c < Math.max(old.length, text.length); c++) merged += text[c] && text[c] !== ' ' ? text[c] : (old[c] ?? ' ');
              this.advanceLine(merged.replace(/\s+$/, ''));
            } else this.advanceLine(text);
            const line = this.pages[this.pages.length - 1].length;
            this.count++;
            const pl: PrintedLine = { text, page, line, t0, t1, tag: job.tag };
            this.lines.push(pl);
            this.printed.emit(pl);
            job.done?.(pl);
            this.next();
          },
          'the hammers strike the line',
        );
      },
      lines ? `the paper spaces ${lines} line${lines > 1 ? 's' : ''}` : 'the chain comes round',
    );
  }

  private advanceLine(text: string): void {
    const s = this.spec;
    if (this.lineOnForm >= s.formLines) {
      this.pages.push([]);
      this.lineOnForm = 0;
    }
    this.pages[this.pages.length - 1].push(text);
    this.lineOnForm++;
  }
}
