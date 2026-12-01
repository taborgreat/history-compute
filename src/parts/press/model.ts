/**
 * The printing press and its type (born at M6). Headless: no DOM, no three.js.
 *
 *  - A SORT is one piece of cast type metal with one letter on its end, cut
 *    backwards (mirror-reversed) so that it prints the right way round. Its
 *    body is as wide as its letter: an i is thin, an m is wide.
 *  - The TYPE CASE holds the sorts in compartments, one letter to a box.
 *  - The COMPOSING STICK is set to the measure (the width of a line). The
 *    compositor picks sorts from the case one by one and sets them in the
 *    stick, left to right, upside down, the nick outward, so the line reads
 *    backwards as he looks at the faces. When the next word will not fit, he
 *    JUSTIFIES the line, sharing the spare width out among the spaces between
 *    the words, and starts the next.
 *  - The lines are made up into a page and LOCKED UP in an iron frame (the
 *    chase) with wedges (quoins): the FORME, which goes on the press.
 *  - The SCREW PRESS. The forme lies on the bed of a carriage that runs in and
 *    out under the platen. A beater inks the type with two ink balls; the
 *    puller lays a damp sheet on the tympan, folds the frisket and tympan down
 *    over the forme, runs the carriage in and pulls the bar: the screw drives
 *    the platen down and presses the sheet onto the inked type. The platen
 *    covers only half the forme, so he runs the carriage on and pulls again:
 *    TWO PULLS print one side of a sheet. Then he runs it out, lifts the
 *    tympan and takes the sheet off.
 *
 * Every impression comes from the same locked forme, so every copy reads the
 * same, letter for letter, until the forme is changed.
 */
import { Motion } from '../../core/motion';
import type { Sim } from '../../core/sim';
import type { Time } from '../../core/time';

// --- type -------------------------------------------------------------------------

export interface Sort {
  /** The letter on its face ('' for a space). */
  ch: string;
  /** Set width, in ems of the body (a space's width changes when the line is justified). */
  width: number;
}

const NARROW = new Set(Array.from("iljt.,:;'!|()[]f-"));
const WIDE = new Set(Array.from('mwMW&'));

/** Set width of a letter in ems (an approximation of a book face's widths). */
export function sortWidth(ch: string): number {
  if (ch === ' ') return 0.33;
  if (NARROW.has(ch)) return 0.3;
  if (WIDE.has(ch)) return 0.9;
  if (/[A-Z]/.test(ch)) return 0.7;
  if (/[0-9]/.test(ch)) return 0.5;
  return 0.52;
}

/** The letters, figures and points the case holds. */
export const CASE_LETTERS =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789' + ".,:;?!'-()&/";

const IN_CASE = new Set(Array.from(CASE_LETTERS));

/**
 * What the compositor sets for one character of the copy: the letter itself,
 * the letter without its accent (the case has no é), a straight quote for a
 * curly one, a space for any break; null when the case has nothing for it.
 */
export function sortFor(ch: string): string | null {
  if (ch === ' ' || ch === '\t' || ch === ' ') return ' ';
  if (ch === '\n' || ch === '\r') return '\n';
  if (IN_CASE.has(ch)) return ch;
  const plain = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (plain.length === 1 && IN_CASE.has(plain)) return plain;
  if ('‘’`´'.includes(ch)) return "'";
  if ('“”"'.includes(ch)) return "'";
  if ('–—'.includes(ch)) return '-';
  if (ch === 'ß') return 's';
  if (ch === '…') return '.';
  return null;
}

/** The copy as the case can set it: each character folded to a sort, or dropped. */
export function settable(text: string): string {
  let out = '';
  for (const ch of Array.from(text)) {
    const s = sortFor(ch);
    if (s !== null) out += s;
  }
  return out;
}

export class TypeCase {
  /** Sorts out of the case (in the stick, the galley or the forme), by letter. */
  readonly out = new Map<string, number>();
  revision = 0;

  has(ch: string): boolean {
    return ch === ' ' || IN_CASE.has(ch);
  }

  /** Take a sort from its box. */
  take(ch: string): Sort {
    this.out.set(ch, (this.out.get(ch) ?? 0) + 1);
    this.revision++;
    return { ch: ch === ' ' ? '' : ch, width: sortWidth(ch) };
  }

  /** Distribute sorts back into their boxes. */
  distribute(sorts: Sort[]): void {
    for (const s of sorts) {
      const ch = s.ch === '' ? ' ' : s.ch;
      const n = (this.out.get(ch) ?? 0) - 1;
      if (n > 0) this.out.set(ch, n);
      else this.out.delete(ch);
    }
    this.revision++;
  }

  get sortsOut(): number {
    let n = 0;
    for (const v of this.out.values()) n += v;
    return n;
  }
}

/** One line of type. */
export interface TypeLine {
  sorts: Sort[];
  /** True once the spaces have been widened to fill the measure. */
  justified: boolean;
}

/** The text of a line, as it prints. */
export function lineText(l: TypeLine): string {
  return l.sorts.map((s) => (s.ch === '' ? ' ' : s.ch)).join('').trimEnd();
}

/** The width of a line as set, ems. */
export function lineWidth(l: TypeLine): number {
  return l.sorts.reduce((w, s) => w + s.width, 0);
}

/**
 * Break the copy into lines that fit the measure (ems), word by word, the way
 * the compositor does as he sets: a word that will not fit starts the next
 * line; a word longer than the whole measure is broken. No hyphens.
 */
export function planLines(text: string, measure: number): string[] {
  const out: string[] = [];
  for (const para of settable(text).split('\n')) {
    let line = '';
    let w = 0;
    for (const word of para.split(' ').filter((x) => x.length)) {
      const ww = Array.from(word).reduce((a, c) => a + sortWidth(c), 0);
      const need = line ? sortWidth(' ') + ww : ww;
      if (line && w + need > measure) {
        out.push(line);
        line = '';
        w = 0;
      }
      if (!line && ww > measure) {
        // a word longer than the measure: break it
        let piece = '';
        let pw = 0;
        for (const c of Array.from(word)) {
          if (pw + sortWidth(c) > measure && piece) {
            out.push(piece);
            piece = '';
            pw = 0;
          }
          piece += c;
          pw += sortWidth(c);
        }
        line = piece;
        w = pw;
        continue;
      }
      line += line ? ' ' + word : word;
      w += need;
    }
    if (line || !out.length) out.push(line);
  }
  return out;
}

export class ComposingStick {
  /** The line being set. */
  line: TypeLine = { sorts: [], justified: false };
  revision = 0;

  constructor(
    /** The measure, ems (the stick is set to it). */
    readonly measure: number,
  ) {}

  /** Set one sort at the end of the line. */
  set(s: Sort): void {
    this.line.sorts.push(s);
    this.revision++;
  }

  get width(): number {
    return lineWidth(this.line);
  }

  /**
   * Justify: share the spare width out among the spaces between words, so the
   * line fills the measure exactly. The last line of a paragraph is filled
   * out with blank quads at the end instead (`last`).
   */
  justify(last = false): void {
    const l = this.line;
    while (l.sorts.length && l.sorts[l.sorts.length - 1].ch === '') l.sorts.pop();
    const spare = this.measure - lineWidth(l);
    const spaces = l.sorts.filter((s) => s.ch === '');
    if (!last && spaces.length && spare > 0) for (const s of spaces) s.width += spare / spaces.length;
    else if (spare > 0) l.sorts.push({ ch: '', width: spare });
    l.justified = true;
    this.revision++;
  }

  /** Empty the justified line out of the stick (into the galley). */
  empty(): TypeLine {
    const l = this.line;
    this.line = { sorts: [], justified: false };
    this.revision++;
    return l;
  }
}

/** A page of lines, locked up in its chase. */
export class Forme {
  readonly lines: TypeLine[] = [];
  locked = false;
  revision = 0;

  constructor(
    readonly measure: number,
    /** Lines the page holds. */
    readonly depth: number,
  ) {}

  add(l: TypeLine): void {
    if (this.locked) throw new Error('the forme is locked up');
    this.lines.push(l);
    this.revision++;
  }

  lock(): void {
    this.locked = true;
    this.revision++;
  }

  unlock(): void {
    this.locked = false;
    this.revision++;
  }

  /** What the forme prints, line by line. */
  text(): string[] {
    return this.lines.map(lineText);
  }

  /** The lines as the faces of the type read, looking down at the forme: every line backwards. */
  mirrored(): string[] {
    return this.text().map((t) => Array.from(t).reverse().join(''));
  }

  get sorts(): Sort[] {
    return this.lines.flatMap((l) => l.sorts);
  }

  get full(): boolean {
    return this.lines.length >= this.depth;
  }
}

// --- the press ---------------------------------------------------------------------

export type PressStep = 'ink' | 'lay' | 'fold' | 'run-in' | 'pull-1' | 'run-on' | 'pull-2' | 'run-out' | 'lift';

export interface PressStepDef {
  step: PressStep;
  /** Who does it: the beater inks; the puller does everything else. */
  who: 'beater' | 'puller';
  /** How long it takes, µs. */
  us: Time;
  label: string;
}

/**
 * One copy, step by step. The steps add up to 14.4 s, which is 250 impressions
 * an hour: the pressmen's "token", reckoned an hour's work for two men at one
 * press (Moxon 1683: "ten Quires is an Hour", 240 sheets). How the 14.4 s
 * splits between the steps is assumed. Inking and laying the sheet go on at
 * once, by two men, so they share one span.
 */
export const PRESS_CYCLE: PressStepDef[] = [
  { step: 'ink', who: 'beater', us: 4_400_000, label: 'beat the forme with the ink balls' },
  { step: 'lay', who: 'puller', us: 4_400_000, label: 'lay a damp sheet on the tympan' },
  { step: 'fold', who: 'puller', us: 1_000_000, label: 'fold the frisket and tympan down' },
  { step: 'run-in', who: 'puller', us: 1_200_000, label: 'run the carriage in (the rounce)' },
  { step: 'pull-1', who: 'puller', us: 2_000_000, label: 'first pull: the half under the platen' },
  { step: 'run-on', who: 'puller', us: 800_000, label: 'run the carriage on' },
  { step: 'pull-2', who: 'puller', us: 2_000_000, label: 'second pull: the other half' },
  { step: 'run-out', who: 'puller', us: 1_200_000, label: 'run the carriage out' },
  { step: 'lift', who: 'puller', us: 1_800_000, label: 'lift the tympan, take the sheet off' },
];

/** One copy on the press, µs: 14.4 s (the ink and the sheet go on together). */
export const COPY_TIME: Time = PRESS_CYCLE.filter((s) => s.step !== 'ink').reduce((t, s) => t + s.us, 0);

export interface PrintedSheet {
  /** Copy number, from 1. */
  n: number;
  /** What it reads, line by line. */
  lines: string[];
  /** Which halves took ink (first pull, second pull): a half pulled on un-inked type prints faint. */
  inked: [boolean, boolean];
  /** When it came off the press. */
  t: Time;
}

export interface PressState {
  carriage: 'out' | 'near half' | 'far half';
  tympan: 'open' | 'down';
  bar: 'home' | 'pulled';
  ink: number;
  sheet: 'none' | 'laid' | 'printed half' | 'printed';
  copies: number;
}

export class HandPress {
  /** 0 out, 0.5 under the platen for the near half, 1 for the far half. */
  readonly carriage: Motion;
  /** The bar: 0 home, 1 pulled (the platen down on the sheet). */
  readonly bar: Motion;
  /** Tympan and frisket: 0 folded down over the forme, 1 lifted open. */
  readonly tympan: Motion;
  /** The ink balls: 0 at rest, 1 beating the forme. */
  readonly balls: Motion;
  forme: Forme | null = null;
  /** Ink on the type, 0–1: the beater lays it on, each pull takes most of it. */
  ink = 0;
  /** The sheet on the tympan, if any: which halves have been printed, and whether they took ink. */
  sheet: { halves: [boolean, boolean]; inked: [boolean, boolean] } | null = null;
  readonly printed: PrintedSheet[] = [];
  /** Pulls of the bar in all. */
  pulls = 0;
  revision = 0;

  constructor(readonly sim: Sim) {
    this.carriage = new Motion(sim, 0);
    this.bar = new Motion(sim, 0);
    this.tympan = new Motion(sim, 1);
    this.balls = new Motion(sim, 0);
  }

  /** Put a locked forme on the bed. */
  load(f: Forme): void {
    if (!f.locked) throw new Error('lock the forme up before it goes on the press');
    this.forme = f;
    this.ink = 0;
    this.revision++;
  }

  unload(): Forme | null {
    const f = this.forme;
    this.forme = null;
    this.revision++;
    return f;
  }

  /**
   * Do one step over `us` of sim time: the parts move now, and the step's
   * effect (ink on the type, an impression on the sheet, a copy on the heap)
   * lands when it ends. Calls `done` then.
   */
  run(step: PressStep, us: Time, done?: () => void): void {
    const sim = this.sim;
    switch (step) {
      case 'ink':
        this.balls.go(1, us * 0.15, 'out');
        sim.after(us * 0.85, () => this.balls.go(0, us * 0.15, 'in'));
        break;
      case 'lay':
        this.tympan.go(1, us * 0.2);
        break;
      case 'fold':
        this.tympan.go(0, us);
        break;
      case 'run-in':
        this.carriage.go(0.5, us);
        break;
      case 'run-on':
        this.carriage.go(1, us);
        break;
      case 'run-out':
        this.carriage.go(0, us);
        break;
      case 'pull-1':
      case 'pull-2':
        this.bar.go(1, us * 0.45, 'in');
        sim.after(us * 0.55, () => this.bar.go(0, us * 0.45, 'out'));
        break;
      case 'lift':
        this.tympan.go(1, us * 0.4);
        break;
    }
    sim.after(us, () => {
      this.finish(step);
      done?.();
    }, `press: ${step}`);
  }

  private finish(step: PressStep): void {
    switch (step) {
      case 'ink':
        if (this.forme) this.ink = 1;
        break;
      case 'lay':
        this.sheet = { halves: [false, false], inked: [false, false] };
        break;
      case 'pull-1':
      case 'pull-2': {
        this.pulls++;
        const half = step === 'pull-1' ? 0 : 1;
        if (this.sheet && this.forme) {
          this.sheet.halves[half] = true;
          this.sheet.inked[half] = this.ink > 0.25;
        }
        // each half of the forme gives up its ink to the sheet
        this.ink = Math.max(0, this.ink - 0.5);
        break;
      }
      case 'lift':
        if (this.sheet && this.forme && this.sheet.halves[0] && this.sheet.halves[1]) {
          this.printed.push({ n: this.printed.length + 1, lines: this.forme.text(), inked: [...this.sheet.inked] as [boolean, boolean], t: this.sim.now });
        }
        this.sheet = null;
        break;
      default:
        break;
    }
    this.revision++;
  }

  state(): PressState {
    const c = this.carriage.target;
    return {
      carriage: c < 0.25 ? 'out' : c < 0.75 ? 'near half' : 'far half',
      tympan: this.tympan.target > 0.5 ? 'open' : 'down',
      bar: this.bar.target > 0.5 ? 'pulled' : 'home',
      ink: +this.ink.toFixed(2),
      sheet: !this.sheet ? 'none' : this.sheet.halves[1] ? 'printed' : this.sheet.halves[0] ? 'printed half' : 'laid',
      copies: this.printed.length,
    };
  }
}
