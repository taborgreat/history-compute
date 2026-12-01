/**
 * The screen and the BITBLT that draws on it.
 *
 * Screen memory is a bit map: one bit a dot, 16 dots a word, the leftmost
 * dot in the top bit (the glyphs part's Bitmap is laid out the same way).
 * The display hardware shows whatever is there, sixty fields a second; the
 * cursor is not in it: the hardware lays its own 16 × 16 bits over the
 * picture as the beam passes.
 *
 * Everything the program draws goes through BITBLT (src/parts/glyphs/altoblt):
 * a letter copied from a font's strike, a window's picture put on the
 * screen, a window moved, the grey behind them. The program issues each one
 * and they run one after another, a scan line at a time, taking the time the
 * machine took (see bltCycles and MachineSpeed), so in slow motion you can watch
 * the band of copied lines grow. Every BITBLT is kept in a log with its table.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { AltoBitBlt, type AltoOperation, type AltoSourceType, type BltOrder, GRAY_HALF } from '../../parts/glyphs/altoblt';
import { Bitmap, type Rect } from '../../parts/glyphs/bitmap';

/**
 * BITBLT's work in Alto microinstruction cycles, from the Alto Hardware
 * Manual's "Timing details" (May 1979, §3): about 240 cycles to set up; 14–21
 * a scan line "depending on source/dest alignment" (14 when they line up in
 * their words, 21 when not), 6 more "if function uses gray"; for each word,
 * 23 to "move block" or 13 to "store constant" (the gray alone, replacing),
 * 6 more "if skew not zero", 7 more "if source not zero" (taken as: the source
 * type is not a plain block), 6 more "if function not store" (Paint, Invert,
 * Erase), and 13 more for the "1st or last word" of a line. These "do not
 * include any degradation due to competing tasks, such as the display".
 */
export function bltCycles(o: { lines: number; wordsPerLine: number; sourceType: AltoSourceType; operation: AltoOperation; skew: boolean }): number {
  if (o.lines <= 0 || o.wordsPerLine <= 0) return 0;
  const gray = o.sourceType === 'gray' || o.sourceType === 'and-gray';
  const constant = o.sourceType === 'gray' && o.operation === 'replace';
  const perWord = (constant ? 13 : 23) + (o.skew ? 6 : 0) + (o.sourceType !== 'block' && o.sourceType !== 'gray' ? 7 : 0) + (o.operation !== 'replace' ? 6 : 0);
  const perLine = (o.skew ? 21 : 14) + (gray ? 6 : 0) + o.wordsPerLine * perWord + Math.min(2, o.wordsPerLine) * 13;
  return 240 + o.lines * perLine;
}

/**
 * How fast a machine runs those cycles. The Alto: 170 ns a cycle, and while a
 * full-screen picture is shown "displaying it consumes about 60% of the
 * cycles" (Thacker et al. 1979), so BITBLT gets the other 40%. The Star's
 * Dandelion: "three times an Alto" (Lampson 1986), with a double-ported
 * memory, so "refreshing the display does not appreciably slow down CPU
 * memory access" (Smith et al. 1982): an ESTIMATE, the Alto's cycles at a
 * third of the time.
 */
export interface MachineSpeed {
  /** µs a cycle. */
  cycleUs: number;
  /** The share of the cycles the program gets while the display runs. */
  share: number;
  name: string;
}

export const ALTO_SPEED: MachineSpeed = { cycleUs: 0.17, share: 0.4, name: 'the Alto (170 ns cycles, 60% of them to the display)' };
export const STAR_SPEED: MachineSpeed = { cycleUs: 0.17 / 3, share: 1, name: 'the Star’s Dandelion (about three times an Alto)' };

/** Lines done in one step of the simulation: about a quarter of a millisecond of work. */
const CHUNK: Time = 250;

export type BltPurpose = 'move' | 'repair' | 'front' | 'glyph' | 'erase' | 'caret' | 'rule' | 'show' | 'icon' | 'picture';

export interface BltRecord {
  /** Its number, from 1. */
  n: number;
  purpose: BltPurpose;
  /** In words: 'move the Letter window', 'the letter H'. */
  label: string;
  /** The FUNCTION word, and what it means. */
  fn: number;
  operation: AltoOperation;
  sourceType: AltoSourceType;
  /** Which bit maps: 'screen', 'the Letter window’s picture', 'the 12-point font’s strike', 'gray'. */
  from: string;
  to: string;
  /** The rectangles, after clipping. */
  src: Rect | null;
  dst: Rect;
  toScreen: boolean;
  wordsPerLine: number;
  lines: number;
  /** Filled in as it runs. */
  words: number;
  changed: number;
  order: BltOrder;
  /** Issued, started, finished (−1 until then). */
  issued: Time;
  t0: Time;
  t1: Time;
  /** The time it takes, µs, and the Alto cycles of work it is (HW79's table). */
  dur: Time;
  cycles: number;
}

export interface BltRequest {
  operation: AltoOperation;
  sourceType?: AltoSourceType;
  source?: Bitmap | null;
  sx?: number;
  sy?: number;
  dest: Bitmap;
  dx: number;
  dy: number;
  w: number;
  h: number;
  gray?: readonly number[];
  purpose: BltPurpose;
  label: string;
  from: string;
  to: string;
}

interface Job {
  blt: AltoBitBlt;
  rec: BltRecord;
}

export class Screen {
  readonly memory: Bitmap;
  /** Bumped whenever screen memory changes (views redraw then). */
  version = 0;
  /** The last few hundred BITBLTs, oldest first; totals since the start. */
  readonly log: BltRecord[] = [];
  readonly totals = { blts: 0, words: 0, toScreen: 0, moves: 0 };
  /** The one running now, and how far it has got. */
  running: { rec: BltRecord; blt: AltoBitBlt } | null = null;
  /** A BITBLT finished; the queue ran dry. */
  readonly finished = new Emitter<BltRecord>();
  readonly idle = new Emitter<void>();
  /** The cursor: where the hardware lays it, and its 16 × 16 bits. */
  cursor = { x: 0, y: 0 };
  readonly cursorBits: Bitmap;
  private readonly queue: Job[] = [];
  private timer: EventHandle | null = null;
  private count = 0;

  constructor(
    private readonly sim: Sim,
    width: number,
    height: number,
    cursorBits: Bitmap,
    private readonly names: { screen: string },
    readonly speed: MachineSpeed = ALTO_SPEED,
  ) {
    this.memory = new Bitmap(width, height);
    this.cursorBits = cursorBits;
  }

  get busy(): boolean {
    return this.running !== null || this.queue.length > 0;
  }

  /** BITBLTs waiting to run. */
  get waiting(): number {
    return this.queue.length;
  }

  /** µs for a number of cycles on this machine. */
  cyclesToTime(cycles: number): Time {
    return (cycles * this.speed.cycleUs) / this.speed.share;
  }

  /** Issue a BITBLT: it runs after the ones before it. Returns its record (filled in as it runs). */
  blt(r: BltRequest): BltRecord {
    const blt = new AltoBitBlt({
      operation: r.operation,
      sourceType: r.sourceType ?? 'block',
      source: r.source ?? null,
      slx: r.sx ?? 0,
      sty: r.sy ?? 0,
      dest: r.dest,
      dlx: r.dx,
      dty: r.dy,
      dw: r.w,
      dh: r.h,
      gray: r.gray ?? GRAY_HALF,
    });
    const rec: BltRecord = {
      n: ++this.count,
      purpose: r.purpose,
      label: r.label,
      fn: blt.fn,
      operation: r.operation,
      sourceType: r.sourceType ?? 'block',
      from: r.sourceType === 'gray' ? 'the gray words' : r.from,
      to: r.to,
      src: blt.src,
      dst: blt.dst,
      toScreen: r.dest === this.memory,
      wordsPerLine: blt.wordsPerLine,
      lines: blt.lines,
      words: 0,
      changed: 0,
      order: blt.order,
      issued: this.sim.now,
      t0: -1,
      t1: -1,
      dur: 0,
      cycles: 0,
    };
    const skew = !!blt.src && ((blt.src.x - blt.dst.x) % 16 + 16) % 16 !== 0;
    rec.cycles = bltCycles({ lines: blt.lines, wordsPerLine: blt.wordsPerLine, sourceType: rec.sourceType, operation: rec.operation, skew });
    rec.dur = this.cyclesToTime(rec.cycles);
    if (blt.lines <= 0 || blt.wordsPerLine <= 0) {
      // nothing left after clipping: it costs nothing and is not kept
      return rec;
    }
    this.queue.push({ blt, rec });
    if (!this.running && !this.timer) this.timer = this.sim.after(0, () => this.start(), 'the program’s next BITBLT');
    return rec;
  }

  /** Run a BITBLT at once, outside time (setting the screen up before the machine is shown). */
  now(r: Omit<BltRequest, 'purpose' | 'label' | 'from' | 'to'>): void {
    new AltoBitBlt({ operation: r.operation, sourceType: r.sourceType ?? 'block', source: r.source ?? null, slx: r.sx ?? 0, sty: r.sy ?? 0, dest: r.dest, dlx: r.dx, dty: r.dy, dw: r.w, dh: r.h, gray: r.gray ?? GRAY_HALF }).run();
    if (r.dest === this.memory) this.version++;
  }

  /** The BITBLT running now, how far along: 0–1 (null when none runs). */
  progress(): number | null {
    const r = this.running;
    if (!r) return null;
    return r.rec.lines ? r.blt.work.lines / r.rec.lines : 1;
  }

  /**
   * The BITBLT worth showing now: the one running, else a window or icon move that finished in the last
   * quarter second (the repairs after it are small), else the last to write to the screen.
   */
  showing(): { rec: BltRecord; running: boolean } | null {
    if (this.running?.rec.toScreen) return { rec: this.running.rec, running: true };
    for (let i = this.log.length - 1; i >= 0 && i >= this.log.length - 40; i--) {
      const r = this.log[i];
      if (r.purpose === 'move' && this.sim.now - r.t1 < 250_000) return { rec: r, running: false };
    }
    const last = this.lastToScreen();
    return last ? { rec: last, running: false } : null;
  }

  /** The last BITBLT that wrote to the screen (running or done). */
  lastToScreen(): BltRecord | null {
    if (this.running?.rec.toScreen) return this.running.rec;
    for (let i = this.log.length - 1; i >= 0; i--) if (this.log[i].toScreen) return this.log[i];
    return null;
  }

  private start(): void {
    this.timer = null;
    const job = this.queue.shift();
    if (!job) {
      this.idle.emit();
      return;
    }
    job.rec.t0 = this.sim.now;
    this.running = job;
    this.chunk();
  }

  private chunk(): void {
    const job = this.running!;
    const { rec, blt } = job;
    // the setup comes first, then the lines, each taking an equal share of the rest
    const setup = this.cyclesToTime(240);
    const lineTime = (rec.dur - setup) / rec.lines;
    const n = Math.max(1, Math.floor(CHUNK / lineTime));
    const first = blt.work.lines === 0;
    const dt = (first ? setup : 0) + Math.min(n, rec.lines - blt.work.lines) * lineTime;
    this.timer = this.sim.after(dt, () => {
      this.timer = null;
      blt.step(n);
      rec.words = blt.work.words;
      rec.changed = blt.work.changed;
      if (rec.toScreen) this.version++;
      if (!blt.done) {
        this.chunk();
        return;
      }
      rec.t1 = this.sim.now;
      this.running = null;
      this.log.push(rec);
      if (this.log.length > 600) this.log.splice(0, this.log.length - 400);
      this.totals.blts++;
      this.totals.words += rec.words;
      if (rec.toScreen) this.totals.toScreen++;
      if (rec.purpose === 'move') this.totals.moves++;
      this.finished.emit(rec);
      if (this.queue.length) this.start();
      else this.idle.emit();
    }, rec.lines > n ? 'BITBLT: the next scan lines' : 'BITBLT: the last scan lines');
  }

  dispose(): void {
    this.sim.cancel(this.timer);
    this.timer = null;
    this.queue.length = 0;
    this.running = null;
    this.finished.clear();
    this.idle.clear();
  }

  get screenName(): string {
    return this.names.screen;
  }
}

/** The Alto's arrow: the bench's own 16 × 16 drawing. */
export const ARROW = [
  '#...............',
  '##..............',
  '#.#.............',
  '#..#............',
  '#...#...........',
  '#....#..........',
  '#.....#.........',
  '#......#........',
  '#.......#.......',
  '#....#####......',
  '#..#..#.........',
  '#.#...#.........',
  '##.....#........',
  '#......#........',
  '........#.......',
  '........#.......',
];

/** Rectangle helpers. */
export function intersect(a: Rect, b: Rect): Rect | null {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** a minus b: up to four rectangles (a band above, below, and the two sides between). */
export function subtract(a: Rect, b: Rect): Rect[] {
  const i = intersect(a, b);
  if (!i) return [a];
  const out: Rect[] = [];
  if (i.y > a.y) out.push({ x: a.x, y: a.y, w: a.w, h: i.y - a.y });
  if (i.y + i.h < a.y + a.h) out.push({ x: a.x, y: i.y + i.h, w: a.w, h: a.y + a.h - (i.y + i.h) });
  if (i.x > a.x) out.push({ x: a.x, y: i.y, w: i.x - a.x, h: i.h });
  if (i.x + i.w < a.x + a.w) out.push({ x: i.x + i.w, y: i.y, w: a.x + a.w - (i.x + i.w), h: i.h });
  return out;
}

export function inRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}
