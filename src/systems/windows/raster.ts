/**
 * RasterOp: the one drawing operation a bitmapped screen needs (the Alto's
 * BITBLT, I4), as Sun's pixrect library named it (Pixrect Reference
 * Manual, Sun, 1986): pr_rop(dst, dx, dy, w, h, op, src, sx, sy) combines a
 * rectangle of a source pixrect with a rectangle of the destination by one
 * of the sixteen boolean functions of two bits.
 *
 * The function is in bits 1–4 of `op`, built from two masks: PIX_SRC
 * (0x18) and PIX_DST (0x14), and PIX_NOT(op) = 0x1E & ~op:
 *
 *   PIX_SRC                   copy                       (the Alto's Replace)
 *   PIX_SRC | PIX_DST         paint: OR                  (Paint)
 *   PIX_SRC ^ PIX_DST         invert where the source is (Invert)
 *   PIX_NOT(PIX_SRC) & PIX_DST erase where the source is  (Erase)
 *   PIX_NOT(PIX_SRC)          copy reversed
 *   PIX_NOT(PIX_DST)          invert the destination (no source: a highlight, a caret)
 *   PIX_CLR, PIX_SET          all 0s, all 1s (no source)
 *
 * The bits are moved by the glyphs part's word-at-a-time engine (the Alto's
 * BITBLT, which keeps overlapping blocks whole by choosing its order), so
 * every rop here is real work on real words; patterns (pr_replrop: the grey
 * behind the windows) are its gray source.
 *
 * Time: on a Sun the processor does every rasterop itself (the Sun-3/50's
 * screen is in its main memory). How long one takes comes from a
 * `RasterSpeed`: a set-up, a cost per scan line and per 32-bit word moved
 * (more when source and destination don't line up and every word must be
 * shifted). The figures are estimates for the machine (systems/sun names
 * them). `RasterQueue` runs the rops one after another on the sim clock, a
 * few scan lines at a time, as I4's screen does, so in slow motion the band
 * of moved lines can be watched; every rop is logged.
 */
import { Emitter } from '../../core/emitter';
import type { EventHandle, Sim } from '../../core/sim';
import type { Time } from '../../core/time';
import { AltoBitBlt, type AltoOperation, type AltoSourceType, type BltOrder } from '../../parts/glyphs/altoblt';
import { Bitmap, type Rect } from '../../parts/glyphs/bitmap';

export const PIX_SRC = 0x18;
export const PIX_DST = 0x14;
export const PIX_NOT = (op: number) => 0x1e & ~op;
export const PIX_CLR = PIX_SRC & PIX_NOT(PIX_SRC);
export const PIX_SET = PIX_SRC | PIX_NOT(PIX_SRC);

/** The ops this engine does, by their pixrect value (bits 1–4). */
const OPS: Record<number, { operation: AltoOperation; source: 'block' | 'complement' | 'pattern' | 'none'; words: string }> = {
  [PIX_SRC]: { operation: 'replace', source: 'block', words: 'PIX_SRC' },
  [PIX_SRC | PIX_DST]: { operation: 'paint', source: 'block', words: 'PIX_SRC | PIX_DST' },
  [PIX_SRC ^ PIX_DST]: { operation: 'invert', source: 'block', words: 'PIX_SRC ^ PIX_DST' },
  [PIX_NOT(PIX_SRC) & PIX_DST]: { operation: 'erase', source: 'block', words: 'PIX_NOT(PIX_SRC) & PIX_DST' },
  [PIX_NOT(PIX_SRC)]: { operation: 'replace', source: 'complement', words: 'PIX_NOT(PIX_SRC)' },
  [PIX_NOT(PIX_DST)]: { operation: 'invert', source: 'none', words: 'PIX_NOT(PIX_DST)' },
  [PIX_CLR]: { operation: 'replace', source: 'none', words: 'PIX_CLR' },
  [PIX_SET]: { operation: 'replace', source: 'none', words: 'PIX_SET' },
};

/** An op's name as a programmer wrote it ('PIX_SRC | PIX_DST'). */
export function opWords(op: number): string {
  return OPS[op & 0x1e]?.words ?? `0x${op.toString(16)}`;
}

/** A pattern for pr_replrop: four 16-bit words, one a scan line, repeating. */
export type Pattern = readonly [number, number, number, number];
const ONES: Pattern = [0xffff, 0xffff, 0xffff, 0xffff];
const ZEROS: Pattern = [0, 0, 0, 0];

/** How fast a machine's processor does rasterops. */
export interface RasterSpeed {
  name: string;
  /** µs to set one up: the call, the clipping, the loops' set-up. */
  setupUs: number;
  /** µs for each scan line's loop. */
  lineUs: number;
  /** µs per 32-bit word moved when source and destination line up in their words, and when every word must be shifted. */
  longUs: number;
  longShiftUs: number;
  /** µs per 32-bit word of a constant or a pattern. */
  fillLongUs: number;
  /** µs per character drawn by pr_text (each one a small rop from the font), beyond the words it moves. */
  glyphUs: number;
}

/** The time one rop takes on a machine. */
export function ropTime(s: RasterSpeed, o: { lines: number; wordsPerLine: number; shifted: boolean; fill: boolean }): Time {
  if (o.lines <= 0 || o.wordsPerLine <= 0) return 0;
  const longs = Math.ceil(o.wordsPerLine / 2);
  const perLong = o.fill ? s.fillLongUs : o.shifted ? s.longShiftUs : s.longUs;
  return s.setupUs + o.lines * (s.lineUs + longs * perLong);
}

export type RopPurpose = 'move' | 'repair' | 'front' | 'show' | 'text' | 'scroll' | 'clear' | 'frame' | 'invert' | 'cursor' | 'picture';

export interface RopRecord {
  n: number;
  purpose: RopPurpose;
  /** In words: 'move the shell window', 'the text "ls -l"'. */
  label: string;
  op: number;
  /** 'PIX_SRC'… */
  opWords: string;
  /** Which pixrects: 'screen', "the shell window's picture", 'the font', 'a pattern'. */
  from: string;
  to: string;
  src: Rect | null;
  dst: Rect;
  toScreen: boolean;
  /** 16-bit words a scan line touches, and the scan lines. */
  wordsPerLine: number;
  lines: number;
  /** Characters, for a text rop. */
  glyphs: number;
  words: number;
  changed: number;
  order: BltOrder;
  issued: Time;
  t0: Time;
  t1: Time;
  dur: Time;
}

/** A rop to make. */
export interface RopRequest {
  op: number;
  dest: Bitmap;
  dx: number;
  dy: number;
  w: number;
  h: number;
  source?: Bitmap | null;
  sx?: number;
  sy?: number;
  pattern?: Pattern;
  purpose: RopPurpose;
  label: string;
  from: string;
  to: string;
}

/** One character of a text rop: where its picture is in the font, and where it goes. */
export interface GlyphRop {
  sx: number;
  sy: number;
  w: number;
  h: number;
  dx: number;
  dy: number;
}

export interface TextRequest {
  op: number;
  dest: Bitmap;
  font: Bitmap;
  glyphs: GlyphRop[];
  /** The area the text covers (for the record and the lenses). */
  area: Rect;
  label: string;
  to: string;
}

/** Make the bit engine's table for a rop (clipped; may have nothing left to do). */
function bltFor(r: Pick<RopRequest, 'op' | 'dest' | 'dx' | 'dy' | 'w' | 'h' | 'source' | 'sx' | 'sy' | 'pattern'>): AltoBitBlt {
  const k = OPS[r.op & 0x1e];
  if (!k) throw new Error(`rasterop: op ${opWords(r.op)} is not built here`);
  let sourceType: AltoSourceType;
  let gray: Pattern = ZEROS;
  if (k.source === 'none') {
    sourceType = 'gray';
    gray = (r.op & 0x1e) === PIX_CLR ? ZEROS : ONES;
  } else if (r.pattern) {
    sourceType = 'gray';
    gray = r.pattern;
  } else sourceType = k.source === 'complement' ? 'complement' : 'block';
  return new AltoBitBlt({ operation: k.operation, sourceType, source: sourceType === 'gray' ? null : (r.source ?? null), slx: r.sx ?? 0, sty: r.sy ?? 0, dest: r.dest, dlx: r.dx, dty: r.dy, dw: r.w, dh: r.h, gray });
}

/** Do a rop at once (setting a picture up, outside time). Returns the dots changed. */
export function ropNow(r: Pick<RopRequest, 'op' | 'dest' | 'dx' | 'dy' | 'w' | 'h' | 'source' | 'sx' | 'sy' | 'pattern'>): number {
  return bltFor(r).run().changed;
}

/** Steps of work the queue runs: a whole rop a few lines at a time, or a text a few characters at a time. */
interface Job {
  rec: RopRecord;
  /** The next piece of work: how long it takes, and doing it (at the end of that time). True when the job is finished. */
  next(budget: Time): { dur: Time; run: () => boolean };
  /** Lines done (for the band the lenses draw), null for text. */
  band(): { from: number; to: number } | null;
}

/** Work done in one step of the simulation: about a quarter of a millisecond. */
const CHUNK: Time = 250;

/**
 * The screen (a bit map in memory) and the processor's drawing on it: rops
 * run one after another on the sim clock, logged. `screen` is the frame
 * buffer: what the monitor shows. The cursor is laid over it by the view.
 */
export class RasterQueue {
  readonly screen: Bitmap;
  /** Bumped whenever the screen's bits change (views redraw then). */
  version = 0;
  readonly log: RopRecord[] = [];
  readonly totals = { rops: 0, words: 0, toScreen: 0, moves: 0, glyphs: 0, busy: 0 };
  readonly finished = new Emitter<RopRecord>();
  readonly idle = new Emitter<void>();
  private readonly queue: Job[] = [];
  private running: Job | null = null;
  private timer: EventHandle | null = null;
  private count = 0;

  constructor(
    private readonly sim: Sim,
    width: number,
    height: number,
    public speed: RasterSpeed,
  ) {
    this.screen = new Bitmap(width, height);
  }

  get busy(): boolean {
    return this.running !== null || this.queue.length > 0;
  }

  /** Rops waiting behind the one running. */
  get waiting(): number {
    return this.queue.length;
  }

  /** The rop running now, and how far along it is (0–1). */
  current(): { rec: RopRecord; progress: number; band: { from: number; to: number } | null } | null {
    const j = this.running;
    if (!j) return null;
    const b = j.band();
    return { rec: j.rec, progress: j.rec.lines ? (b ? (b.to - b.from) / j.rec.lines : 0) : 0, band: b };
  }

  /** The rop worth showing: the one running, a window moved in the last quarter second, else the last to the screen. */
  showing(): { rec: RopRecord; running: boolean; band: { from: number; to: number } | null } | null {
    const c = this.current();
    if (c?.rec.toScreen) return { rec: c.rec, running: true, band: c.band };
    for (let i = this.log.length - 1; i >= 0 && i >= this.log.length - 60; i--) {
      const r = this.log[i];
      if (r.purpose === 'move' && this.sim.now - r.t1 < 250_000) return { rec: r, running: false, band: null };
    }
    for (let i = this.log.length - 1; i >= 0; i--) if (this.log[i].toScreen) return { rec: this.log[i], running: false, band: null };
    return null;
  }

  /** Do a rop at once, outside time (setting the screen up before anyone looks). */
  now(r: Pick<RopRequest, 'op' | 'dest' | 'dx' | 'dy' | 'w' | 'h' | 'source' | 'sx' | 'sy' | 'pattern'>): void {
    ropNow(r);
    if (r.dest === this.screen) this.version++;
  }

  private record(o: { purpose: RopPurpose; label: string; op: number; from: string; to: string; src: Rect | null; dst: Rect; dest: Bitmap; wordsPerLine: number; lines: number; glyphs: number; order: BltOrder; dur: Time }): RopRecord {
    return {
      n: ++this.count,
      purpose: o.purpose,
      label: o.label,
      op: o.op,
      opWords: opWords(o.op),
      from: o.from,
      to: o.to,
      src: o.src,
      dst: o.dst,
      toScreen: o.dest === this.screen,
      wordsPerLine: o.wordsPerLine,
      lines: o.lines,
      glyphs: o.glyphs,
      words: 0,
      changed: 0,
      order: o.order,
      issued: this.sim.now,
      t0: -1,
      t1: -1,
      dur: o.dur,
    };
  }

  /** Queue a rop: it runs after the ones before it. Returns its record (filled in as it runs), or null if clipping left nothing. */
  rop(r: RopRequest): RopRecord | null {
    const blt = bltFor(r);
    if (blt.lines <= 0 || blt.wordsPerLine <= 0) return null;
    const k = OPS[r.op & 0x1e];
    const fill = k.source === 'none' || !!r.pattern;
    const shifted = !fill && !!blt.src && ((((blt.src.x - blt.dst.x) % 16) + 16) % 16 !== 0 || (blt.src.x % 32 !== 0) !== (blt.dst.x % 32 !== 0));
    const dur = ropTime(this.speed, { lines: blt.lines, wordsPerLine: blt.wordsPerLine, shifted, fill });
    const rec = this.record({ purpose: r.purpose, label: r.label, op: r.op, from: fill ? (r.pattern ? 'a pattern' : 'none') : r.from, to: r.to, src: blt.src, dst: blt.dst, dest: r.dest, wordsPerLine: blt.wordsPerLine, lines: blt.lines, glyphs: 0, order: blt.order, dur });
    const perLine = (dur - this.speed.setupUs) / blt.lines;
    let setupLeft = this.speed.setupUs;
    const dest = r.dest;
    this.push({
      rec,
      next: (budget) => {
        const setup = setupLeft;
        setupLeft = 0;
        const n = Math.min(blt.lines - blt.work.lines, Math.max(1, Math.floor((budget - setup) / Math.max(1e-6, perLine))));
        return {
          dur: setup + n * perLine,
          run: () => {
            blt.step(n);
            rec.words = blt.work.words;
            rec.changed = blt.work.changed;
            if (dest === this.screen) this.version++;
            return blt.done;
          },
        };
      },
      band: () => blt.doneRows(),
    });
    return rec;
  }

  /** Queue a text: each character a small rop from the font's picture (pixrect's pr_text). */
  text(t: TextRequest): RopRecord | null {
    if (!t.glyphs.length) return null;
    const blts = t.glyphs.map((g) => bltFor({ op: t.op, dest: t.dest, dx: g.dx, dy: g.dy, w: g.w, h: g.h, source: t.font, sx: g.sx, sy: g.sy })).filter((b) => b.lines > 0);
    if (!blts.length) return null;
    const lines = blts.reduce((s, b) => s + b.lines, 0);
    const words = blts.reduce((s, b) => s + b.lines * b.wordsPerLine, 0);
    const per = blts.map((b) => this.speed.glyphUs + ropTime({ ...this.speed, setupUs: 0 }, { lines: b.lines, wordsPerLine: b.wordsPerLine, shifted: true, fill: false }));
    const dur = this.speed.setupUs + per.reduce((s, x) => s + x, 0);
    const rec = this.record({ purpose: 'text', label: t.label, op: t.op, from: 'the font', to: t.to, src: null, dst: t.area, dest: t.dest, wordsPerLine: Math.ceil(words / Math.max(1, lines)), lines, glyphs: blts.length, order: { vertical: 'down', horizontal: 'right' }, dur });
    let i = 0;
    let setupLeft = this.speed.setupUs;
    const dest = t.dest;
    this.push({
      rec,
      next: (budget) => {
        let dur = setupLeft;
        setupLeft = 0;
        const from = i;
        let to = i;
        do dur += per[to++];
        while (to < blts.length && dur < budget);
        return {
          dur,
          run: () => {
            for (let k = from; k < to; k++) {
              const w = blts[k].run();
              rec.words += w.words;
              rec.changed += w.changed;
            }
            i = to;
            if (dest === this.screen) this.version++;
            return i >= blts.length;
          },
        };
      },
      band: () => null,
    });
    return rec;
  }

  private push(j: Job): void {
    this.queue.push(j);
    if (!this.running && !this.timer) this.timer = this.sim.after(0, () => this.start(), 'the processor’s next rasterop');
  }

  private start(): void {
    this.timer = null;
    const j = this.queue.shift();
    if (!j) {
      this.idle.emit();
      return;
    }
    j.rec.t0 = this.sim.now;
    this.running = j;
    this.chunk();
  }

  private chunk(): void {
    const j = this.running!;
    // the next piece takes its time, and its bits are there at the end of it
    const piece = j.next(CHUNK);
    this.timer = this.sim.after(
      Math.max(0, piece.dur),
      () => {
        this.timer = null;
        const done = piece.run();
        if (!done) return this.chunk();
        const rec = j.rec;
        rec.t1 = this.sim.now;
        this.running = null;
        this.log.push(rec);
        if (this.log.length > 800) this.log.splice(0, this.log.length - 500);
        this.totals.rops++;
        this.totals.words += rec.words;
        this.totals.glyphs += rec.glyphs;
        this.totals.busy += rec.t1 - rec.t0;
        if (rec.toScreen) this.totals.toScreen++;
        if (rec.purpose === 'move') this.totals.moves++;
        this.finished.emit(rec);
        if (this.queue.length) this.start();
        else this.idle.emit();
      },
      'rasterop: the next scan lines',
    );
  }

  /** Drop everything waiting (the machine was switched off). */
  clear(): void {
    this.sim.cancel(this.timer);
    this.timer = null;
    this.queue.length = 0;
    this.running = null;
  }

  dispose(): void {
    this.clear();
    this.finished.clear();
    this.idle.clear();
  }
}

// ---- rectangles -----------------------------------------------------------------------------------------------------------------

export function intersect(a: Rect, b: Rect): Rect | null {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** a minus b: up to four rectangles. */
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

export type { Rect };
export { Bitmap };
