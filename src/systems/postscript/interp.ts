/**
 * A small PostScript interpreter: the language Adobe's printers ran (John
 * Warnock and Charles Geschke, 1984; the Apple LaserWriter, 1985). A program
 * is a stream of tokens; numbers, strings and /literal names are pushed on
 * the OPERAND STACK; a name is looked up in the dictionary stack and run, an
 * operator taking its operands off the stack and pushing its results:
 *
 *   /BenchSans findfont 24 scalefont setfont   72 700 moveto   (Hello) show   showpage
 *
 * Painting builds a current path in device space (moveto, lineto, curveto,
 * closepath, arc…) and then `fill`s it (non-zero winding rule; `eofill`
 * even-odd) or `stroke`s it, into page memory. `show` paints each character
 * from its outline at the current font's size, through a font cache (a
 * letter is filled once per size, then copied), and moves the current point
 * on by its width. `showpage` sends the page to the engine.
 *
 * The subset: numbers, strings, names, procedures {…}, arrays […]; stack
 * (pop exch dup copy index roll clear count mark cleartomark counttomark);
 * arithmetic (add sub mul div idiv mod neg abs sqrt round truncate floor
 * ceiling sin cos atan); logic and control (eq ne gt ge lt le not and or
 * true false if ifelse repeat for loop exit exec quit); dictionaries (def
 * load dict begin end); coordinates (translate scale rotate); graphics
 * state (gsave grestore setlinewidth setlinecap setlinejoin setmiterlimit
 * setgray setrgbcolor currentpoint); paths (newpath moveto rmoveto lineto
 * rlineto curveto rcurveto closepath arc arcn); painting (fill eofill stroke
 * erasepage showpage); text (findfont scalefont setfont show stringwidth);
 * output (= == print); and length. Errors stop the job and are reported the
 * way the LaserWriter sent them back: %%[ Error: undefined; OffendingCommand: … ]%%
 *
 * Headless. Time is not kept here: each step reports the work it did (dots
 * filled, letters rasterized or copied from the cache) for the machine
 * around it to turn into time.
 */
import { Emitter } from '../../core/emitter';
import { bitblt, Bitmap } from '../../parts/glyphs/bitmap';
import { BENCH_SANS, outlineGlyph, type OutlineFont } from '../../parts/glyphs/outline';
import { apply, applyDelta, invert, type Matrix, multiply, Path, rotation, scaling, translate } from '../../parts/glyphs/path';
import { fillPath, type FillRule, matrixScale, strokeOutline } from '../../parts/glyphs/raster';
import type { PageDevice } from './device';
import { SyntaxError, tokenize, type Token } from './lexer';

// --- objects --------------------------------------------------------------------------------------

export interface PSName {
  type: 'name';
  name: string;
  literal: boolean;
}
export interface PSString {
  type: 'string';
  value: string;
}
export interface PSProc {
  type: 'proc';
  body: PSItem[];
}
export interface PSArray {
  type: 'array';
  items: PSValue[];
}
export interface PSDict {
  type: 'dict';
  map: Map<string, PSValue>;
}
export interface PSMark {
  type: 'mark';
}
export interface PSOperator {
  type: 'operator';
  name: string;
  fn: (ps: Interpreter) => void;
}
export interface PSFont {
  type: 'font';
  name: string;
  outline: OutlineFont;
  /** Font units (1/1000 em) to user space: [size/1000 0 0 size/1000 0 0] after scalefont. */
  matrix: Matrix;
}
export type PSValue = number | boolean | PSName | PSString | PSProc | PSArray | PSDict | PSMark | PSOperator | PSFont | { type: 'null' };

/** An object in the program, with the line it came from. */
export interface PSItem {
  v: PSValue;
  line: number;
  text: string;
}

export class PSError extends Error {
  constructor(
    readonly errorName: string,
    readonly command: string,
  ) {
    super(`${errorName}: ${command}`);
  }
}

export interface GState {
  ctm: Matrix;
  /** The current path, in device space. */
  path: Path;
  lineWidth: number;
  lineCap: 0 | 1 | 2;
  lineJoin: 0 | 1 | 2;
  miterLimit: number;
  /** 0 black … 1 white. */
  gray: number;
  font: PSFont | null;
}

/** What one step did, for the machine to turn into time. */
export interface Work {
  /** Operators run (an operator, a procedure call, a push). */
  ops: number;
  /** Dots whose centres were tested inside a filled shape. */
  dotsFilled: number;
  /** Letters filled from their outlines (cache misses). */
  glyphsRasterized: number;
  /** Letters copied from the font cache. */
  glyphsCached: number;
  /** Characters painted by show. */
  chars: number;
}

export interface StepInfo {
  line: number;
  text: string;
  work: Work;
}

/** A letter `show` painted: for a magnified view and for checking the page. */
export interface ShownGlyph {
  char: string;
  font: string;
  /** Size in points (user units per em). */
  size: number;
  /** Device position of the glyph origin (rounded, as the cache places it). */
  x: number;
  y: number;
  /** The cached picture, and its origin within it. */
  picture: Bitmap;
  ox: number;
  oy: number;
  /** Whether it was filled from the outline this time, or copied from the cache. */
  rasterized: boolean;
  line: number;
  /** Font units to device dots (no translation): rasterizeGlyph(outline, ch, matrix) makes the same picture. */
  matrix: Matrix;
  /** How far the current point moved on, device dots (x, y). */
  advance: [number, number];
}

type Frame =
  | { kind: 'items'; items: PSItem[]; i: number }
  | { kind: 'repeat'; n: number; proc: PSProc }
  | { kind: 'for'; v: number; inc: number; limit: number; proc: PSProc }
  | { kind: 'loop'; proc: PSProc };

export interface InterpreterOptions {
  device: PageDevice;
  /** Fonts by name; findfont of any other name substitutes `defaultFont`. */
  fonts?: Map<string, OutlineFont>;
  defaultFont?: string;
  /** Steps before a job is stopped with a timeout error (default 250,000). */
  stepLimit?: number;
}

const MAX_STACK = 500;

export class Interpreter {
  readonly stack: PSValue[] = [];
  /** What the printer sends back: errors, font substitutions, = and == output. */
  readonly messages: string[] = [];
  readonly message = new Emitter<string>();
  /** Every letter shown, in order (since load). */
  readonly shown: ShownGlyph[] = [];
  /** The error that stopped the job, if any. */
  error: { name: string; command: string; line: number } | null = null;
  gs: GState;
  readonly device: PageDevice;
  private readonly fonts: Map<string, OutlineFont>;
  private readonly defaultFont: string;
  private readonly gstack: GState[] = [];
  private readonly dicts: PSDict[];
  private readonly userdict: PSDict;
  private exec: Frame[] = [];
  private work: Work = blankWork();
  private line = 0;
  private current = '';
  private readonly cache = new Map<string, { picture: Bitmap; ox: number; oy: number }>();
  /** Steps run since load. */
  steps = 0;
  /** A job longer than this many steps is stopped with a timeout error. */
  stepLimit: number;

  constructor(o: InterpreterOptions) {
    this.device = o.device;
    this.stepLimit = o.stepLimit ?? 250_000;
    this.fonts = o.fonts ?? new Map([[BENCH_SANS.name, BENCH_SANS]]);
    this.defaultFont = o.defaultFont ?? [...this.fonts.keys()][0];
    this.gs = this.initialGState();
    const systemdict: PSDict = { type: 'dict', map: new Map() };
    for (const [name, fn] of Object.entries(OPERATORS)) systemdict.map.set(name, { type: 'operator', name, fn });
    systemdict.map.set('true', true);
    systemdict.map.set('false', false);
    this.userdict = { type: 'dict', map: new Map() };
    this.dicts = [systemdict, this.userdict];
  }

  private initialGState(): GState {
    return { ctm: this.device.defaultMatrix, path: new Path(), lineWidth: 1, lineCap: 0, lineJoin: 0, miterLimit: 10, gray: 0, font: null };
  }

  /** Start a job: the program text. A syntax error ends it at once. */
  load(source: string): void {
    this.exec = [];
    this.error = null;
    this.stack.length = 0;
    this.shown.length = 0;
    this.steps = 0;
    let tokens: Token[];
    try {
      tokens = tokenize(source);
      this.exec.push({ kind: 'items', items: build(tokens), i: 0 });
    } catch (e) {
      const line = e instanceof SyntaxError ? e.line : 1;
      this.fail('syntaxerror', e instanceof Error ? e.message.replace(/^syntaxerror: /, '') : String(e), line);
    }
  }

  get done(): boolean {
    return this.exec.length === 0;
  }

  /** The line the next step will run, or null when the job is done. */
  get nextLine(): number | null {
    for (let k = this.exec.length - 1; k >= 0; k--) {
      const f = this.exec[k];
      if (f.kind === 'items' && f.i < f.items.length) return f.items[f.i].line;
      if (f.kind !== 'items') return null;
    }
    return null;
  }

  /** Run one object of the program. Returns what ran, or null when the job is over. */
  step(): StepInfo | null {
    this.work = blankWork();
    let spins = 0;
    for (;;) {
      const f = this.exec[this.exec.length - 1];
      if (!f) return null;
      // a job that never ends (an empty loop, a runaway program) is stopped, as a printer's job timeout did
      if (++spins > 100_000 || this.steps >= this.stepLimit) {
        this.fail('timeout', this.current || 'loop', this.line);
        return this.finish(this.line, this.current);
      }
      try {
        if (f.kind === 'items') {
          if (f.i >= f.items.length) {
            this.exec.pop();
            continue;
          }
          const item = f.items[f.i++];
          this.line = item.line;
          this.current = item.text;
          this.run(item.v, true);
          return this.finish(item.line, item.text);
        }
        if (f.kind === 'repeat') {
          if (f.n <= 0) {
            this.exec.pop();
            continue;
          }
          f.n--;
          this.call(f.proc);
          continue;
        }
        if (f.kind === 'for') {
          if (f.inc > 0 ? f.v > f.limit : f.v < f.limit) {
            this.exec.pop();
            continue;
          }
          this.push(f.v);
          f.v += f.inc;
          this.call(f.proc);
          continue;
        }
        // loop
        this.call(f.proc);
      } catch (e) {
        if (e instanceof PSError) this.fail(e.errorName, e.command, this.line);
        else this.fail('unregistered', e instanceof Error ? e.message : String(e), this.line);
        return this.finish(this.line, this.current);
      }
    }
  }

  /** Run to the end (bounded). */
  runAll(maxSteps = 1_000_000): void {
    for (let i = 0; i < maxSteps && this.step(); i++);
  }

  private finish(line: number, text: string): StepInfo {
    this.steps++;
    this.work.ops++;
    return { line, text, work: this.work };
  }

  private fail(name: string, command: string, line: number): void {
    this.error = { name, command, line };
    this.exec = [];
    this.say(`%%[ Error: ${name}; OffendingCommand: ${command} ]%%`);
    this.say('%%[ Flushing: rest of job (to end-of-file) will be ignored ]%%');
  }

  say(text: string): void {
    this.messages.push(text);
    if (this.messages.length > 200) this.messages.splice(0, this.messages.length - 200);
    this.message.emit(text);
  }

  // --- the machinery the operators use ----------------------------------------------------------

  push(v: PSValue): void {
    if (this.stack.length >= MAX_STACK) throw new PSError('stackoverflow', this.current);
    this.stack.push(v);
  }

  pop(): PSValue {
    if (!this.stack.length) throw new PSError('stackunderflow', this.current);
    return this.stack.pop()!;
  }

  num(): number {
    const v = this.pop();
    if (typeof v !== 'number') throw new PSError('typecheck', this.current);
    return v;
  }

  int(): number {
    const v = this.num();
    if (!Number.isInteger(v)) throw new PSError('typecheck', this.current);
    return v;
  }

  bool(): boolean {
    const v = this.pop();
    if (typeof v !== 'boolean') throw new PSError('typecheck', this.current);
    return v;
  }

  proc(): PSProc {
    const v = this.pop();
    if (typeof v !== 'object' || v.type !== 'proc') throw new PSError('typecheck', this.current);
    return v;
  }

  str(): PSString {
    const v = this.pop();
    if (typeof v !== 'object' || v.type !== 'string') throw new PSError('typecheck', this.current);
    return v;
  }

  /** Run a value as PostScript does when the scanner meets it (`direct`) or when a name names it. */
  run(v: PSValue, direct: boolean): void {
    if (typeof v !== 'object') return this.push(v);
    if (v.type === 'name' && !v.literal) {
      const found = this.lookup(v.name);
      if (found === undefined) throw new PSError('undefined', v.name);
      if (typeof found === 'object' && found.type === 'operator') return found.fn(this);
      if (typeof found === 'object' && found.type === 'proc') return this.call(found);
      return this.push(found);
    }
    if (v.type === 'proc' && !direct) return this.call(v);
    this.push(v);
  }

  call(p: PSProc): void {
    if (this.exec.length > 250) throw new PSError('execstackoverflow', this.current);
    this.exec.push({ kind: 'items', items: p.body, i: 0 });
  }

  pushFrame(f: Frame): void {
    this.exec.push(f);
  }

  /** `exit`: leave the innermost repeat, for or loop. */
  exitLoop(): void {
    while (this.exec.length) {
      const f = this.exec.pop()!;
      if (f.kind !== 'items') return;
    }
    throw new PSError('invalidexit', 'exit');
  }

  quit(): void {
    this.exec = [];
  }

  lookup(name: string): PSValue | undefined {
    for (let k = this.dicts.length - 1; k >= 0; k--) {
      const v = this.dicts[k].map.get(name);
      if (v !== undefined) return v;
    }
    return undefined;
  }

  define(name: string, v: PSValue): void {
    this.dicts[this.dicts.length - 1].map.set(name, v);
  }

  beginDict(d: PSDict): void {
    if (this.dicts.length > 20) throw new PSError('dictstackoverflow', this.current);
    this.dicts.push(d);
  }

  endDict(): void {
    if (this.dicts.length <= 2) throw new PSError('dictstackunderflow', this.current);
    this.dicts.pop();
  }

  addWork(w: Partial<Work>): void {
    for (const [k, v] of Object.entries(w) as [keyof Work, number][]) this.work[k] += v;
  }

  /** A point in user space to device space. */
  toDevice(x: number, y: number): [number, number] {
    return apply(this.gs.ctm, x, y);
  }

  /** The current point in user space. */
  currentPoint(): [number, number] {
    const cp = this.gs.path.currentPoint;
    if (!cp) throw new PSError('nocurrentpoint', this.current);
    return apply(invert(this.gs.ctm), cp[0], cp[1]);
  }

  gsave(): void {
    if (this.gstack.length > 30) throw new PSError('limitcheck', 'gsave');
    this.gstack.push({ ...this.gs, path: new Path().append(this.gs.path) });
  }

  grestore(): void {
    const g = this.gstack.pop();
    if (g) this.gs = g;
  }

  initgraphics(): void {
    this.gs = { ...this.initialGState(), font: this.gs.font };
  }

  /** Paint the current path into page memory, then clear it. */
  paint(rule: FillRule): void {
    const n = fillPath(this.device.bitmap, this.gs.path, { rule, value: this.gs.gray < 0.5 ? 1 : 0 });
    this.addWork({ dotsFilled: n });
    this.gs.path = new Path();
  }

  stroke(): void {
    const w = Math.max(this.gs.lineWidth * matrixScale(this.gs.ctm), 1);
    const outline = strokeOutline(this.gs.path, { width: w, cap: this.gs.lineCap, join: this.gs.lineJoin, miterLimit: this.gs.miterLimit });
    const n = fillPath(this.device.bitmap, outline, { rule: 'nonzero', value: this.gs.gray < 0.5 ? 1 : 0 });
    this.addWork({ dotsFilled: n });
    this.gs.path = new Path();
  }

  findFont(name: string): PSFont {
    let outline = this.fonts.get(name);
    if (!outline) {
      outline = this.fonts.get(this.defaultFont)!;
      this.say(`%%[ Font ${name} not found, using ${this.defaultFont} ]%%`);
    }
    return { type: 'font', name: outline.name, outline, matrix: [0.001, 0, 0, 0.001, 0, 0] };
  }

  /** Paint a string at the current point in the current font, moving the point on. */
  show(text: string): void {
    const font = this.gs.font;
    if (!font) throw new PSError('invalidfont', 'show');
    const cp = this.gs.path.currentPoint;
    if (!cp) throw new PSError('nocurrentpoint', 'show');
    let [x, y] = cp;
    const lin = multiply(font.matrix, [this.gs.ctm[0], this.gs.ctm[1], this.gs.ctm[2], this.gs.ctm[3], 0, 0]);
    const size = Math.abs(font.matrix[3] * 1000);
    for (const ch of text) {
      const g = outlineGlyph(font.outline, ch);
      const key = `${font.name}|${lin.map((v) => v.toFixed(6)).join(',')}|${ch}`;
      let entry = this.cache.get(key);
      const rasterized = !entry;
      if (!entry) {
        // fill the letter once at this size, at a whole-dot origin, and keep it
        const r = rasterizeGlyph(font.outline, ch, lin);
        this.addWork({ dotsFilled: r.dots });
        entry = { picture: r.picture, ox: r.ox, oy: r.oy };
        this.cache.set(key, entry);
        this.addWork({ glyphsRasterized: 1 });
      } else this.addWork({ glyphsCached: 1 });
      const px = Math.round(x);
      const py = Math.round(y);
      if (entry.picture.width) bitblt(entry.picture, 0, 0, entry.picture.width, entry.picture.height, this.device.bitmap, px - entry.ox, py - entry.oy, this.gs.gray < 0.5 ? 'or' : 'bic');
      const [dx, dy] = applyDelta(lin, g.advance, 0);
      this.shown.push({ char: ch, font: font.name, size, x: px, y: py, picture: entry.picture, ox: entry.ox, oy: entry.oy, rasterized, line: this.line, matrix: lin, advance: [dx, dy] });
      if (this.shown.length > 5000) this.shown.splice(0, this.shown.length - 5000);
      x += dx;
      y += dy;
      this.addWork({ chars: 1 });
    }
    // the point moves on (show leaves it after the last letter)
    this.gs.path.moveTo(x, y);
  }

  stringWidth(text: string): [number, number] {
    const font = this.gs.font;
    if (!font) throw new PSError('invalidfont', 'stringwidth');
    let w = 0;
    for (const ch of text) w += outlineGlyph(font.outline, ch).advance;
    return [w * font.matrix[0], w * font.matrix[1]];
  }

  /** Append an arc (centre, radius, angles in degrees, user space) to the current path. */
  arc(cx: number, cy: number, r: number, a0: number, a1: number, negative: boolean): void {
    let sweep = a1 - a0;
    if (!negative) while (sweep < 0) sweep += 360;
    else while (sweep > 0) sweep -= 360;
    const startX = cx + r * Math.cos((a0 * Math.PI) / 180);
    const startY = cy + r * Math.sin((a0 * Math.PI) / 180);
    const [sx, sy] = this.toDevice(startX, startY);
    if (this.gs.path.currentPoint) this.gs.path.lineTo(sx, sy);
    else this.gs.path.moveTo(sx, sy);
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / 90 - 1e-9));
    const step = ((sweep / n) * Math.PI) / 180;
    const k = (4 / 3) * Math.tan(step / 4);
    let t = (a0 * Math.PI) / 180;
    for (let i = 0; i < n; i++) {
      const t2 = t + step;
      const p1 = this.toDevice(cx + r * (Math.cos(t) - k * Math.sin(t)), cy + r * (Math.sin(t) + k * Math.cos(t)));
      const p2 = this.toDevice(cx + r * (Math.cos(t2) + k * Math.sin(t2)), cy + r * (Math.sin(t2) - k * Math.cos(t2)));
      const p3 = this.toDevice(cx + r * Math.cos(t2), cy + r * Math.sin(t2));
      this.gs.path.curveTo(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
      t = t2;
    }
  }
}

/**
 * A letter as the font cache holds it: its outline filled through `lin` (font
 * units to device dots, no translation) into a picture just big enough, with
 * the glyph's origin at dot (ox, oy) of the picture. `dots` is how many dots
 * were filled.
 */
export function rasterizeGlyph(outline: OutlineFont, ch: string, lin: Matrix): { picture: Bitmap; ox: number; oy: number; dots: number } {
  const g = outlineGlyph(outline, ch);
  const b = g.path.bounds();
  if (!b) return { picture: new Bitmap(0, 0), ox: 0, oy: 0, dots: 0 };
  const corners = [apply(lin, b.x0, b.y0), apply(lin, b.x1, b.y0), apply(lin, b.x0, b.y1), apply(lin, b.x1, b.y1)];
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const ox = Math.ceil(-Math.min(...xs)) + 1;
  const oy = Math.ceil(-Math.min(...ys)) + 1;
  const w = Math.ceil(Math.max(...xs)) + ox + 1;
  const h = Math.ceil(Math.max(...ys)) + oy + 1;
  const picture = new Bitmap(Math.max(0, w), Math.max(0, h));
  const dots = fillPath(picture, g.path, { matrix: [lin[0], lin[1], lin[2], lin[3], ox, oy] });
  return { picture, ox, oy, dots };
}

/** The device matrix for letters of `font` at a CTM's linear part (what show uses). */
export function glyphDeviceMatrix(font: PSFont, ctm: Matrix): Matrix {
  return multiply(font.matrix, [ctm[0], ctm[1], ctm[2], ctm[3], 0, 0]);
}

function blankWork(): Work {
  return { ops: 0, dotsFilled: 0, glyphsRasterized: 0, glyphsCached: 0, chars: 0 };
}

/** Tokens into program objects: procedures are gathered at scan time, as PostScript does. */
function build(tokens: Token[]): PSItem[] {
  const stack: PSItem[][] = [[]];
  const opens: Token[] = [];
  for (const t of tokens) {
    const top = stack[stack.length - 1];
    switch (t.kind) {
      case 'number':
        top.push({ v: t.value, line: t.line, text: t.text });
        break;
      case 'string':
        top.push({ v: { type: 'string', value: t.value }, line: t.line, text: t.text.length > 40 ? t.text.slice(0, 38) + '…)' : t.text });
        break;
      case 'literal':
        top.push({ v: { type: 'name', name: t.value, literal: true }, line: t.line, text: t.text });
        break;
      case 'name':
        top.push({ v: { type: 'name', name: t.value, literal: false }, line: t.line, text: t.text });
        break;
      case 'bracket':
        top.push({ v: { type: 'name', name: t.value, literal: false }, line: t.line, text: t.text });
        break;
      case 'open':
        opens.push(t);
        stack.push([]);
        break;
      case 'close': {
        if (stack.length < 2) throw new SyntaxError('syntaxerror: } with no {', t.line);
        const body = stack.pop()!;
        const open = opens.pop()!;
        stack[stack.length - 1].push({ v: { type: 'proc', body }, line: open.line, text: '{…}' });
        break;
      }
    }
  }
  if (stack.length > 1) throw new SyntaxError('syntaxerror: { is never closed', opens[opens.length - 1].line);
  return stack[0];
}

function isNum(v: PSValue): v is number {
  return typeof v === 'number';
}

function compare(ps: Interpreter, op: (c: number) => boolean): void {
  const b = ps.pop();
  const a = ps.pop();
  if (isNum(a) && isNum(b)) return ps.push(op(a - b));
  if (typeof a === 'object' && typeof b === 'object' && a.type === 'string' && b.type === 'string') return ps.push(op(a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
  throw new PSError('typecheck', 'compare');
}

function equal(a: PSValue, b: PSValue): boolean {
  if (typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (a.type === 'string' && b.type === 'string') return a.value === b.value;
  if (a.type === 'name' && b.type === 'name') return a.name === b.name;
  return a === b;
}

/** How a value prints with == (and = for strings and names, without the brackets). */
export function repr(v: PSValue, plain = false): string {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(+v.toPrecision(6));
  if (typeof v === 'boolean') return String(v);
  switch (v.type) {
    case 'name':
      return plain ? v.name : (v.literal ? '/' : '') + v.name;
    case 'string':
      return plain ? v.value : `(${v.value})`;
    case 'proc':
      return '{…}';
    case 'array':
      return `[${v.items.map((x) => repr(x)).join(' ')}]`;
    case 'dict':
      return '-dict-';
    case 'mark':
      return '-mark-';
    case 'operator':
      return `--${v.name}--`;
    case 'font':
      return '-fontdict-';
    case 'null':
      return 'null';
  }
}

/** The user-space point and its device form. */
function moveTo(ps: Interpreter, x: number, y: number): void {
  const [dx, dy] = ps.toDevice(x, y);
  ps.gs.path.moveTo(dx, dy);
}
function lineTo(ps: Interpreter, x: number, y: number): void {
  if (!ps.gs.path.currentPoint) throw new PSError('nocurrentpoint', 'lineto');
  const [dx, dy] = ps.toDevice(x, y);
  ps.gs.path.lineTo(dx, dy);
}
function curveTo(ps: Interpreter, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void {
  if (!ps.gs.path.currentPoint) throw new PSError('nocurrentpoint', 'curveto');
  const a = ps.toDevice(x1, y1);
  const b = ps.toDevice(x2, y2);
  const c = ps.toDevice(x3, y3);
  ps.gs.path.curveTo(a[0], a[1], b[0], b[1], c[0], c[1]);
}
function transformBy(ps: Interpreter, m: Matrix): void {
  ps.gs.ctm = multiply(m, ps.gs.ctm);
}

const OPERATORS: Record<string, (ps: Interpreter) => void> = {
  // --- the operand stack ---
  pop: (ps) => void ps.pop(),
  exch: (ps) => {
    const b = ps.pop();
    const a = ps.pop();
    ps.push(b);
    ps.push(a);
  },
  dup: (ps) => {
    const a = ps.pop();
    ps.push(a);
    ps.push(a);
  },
  copy: (ps) => {
    const n = ps.int();
    if (n < 0 || n > ps.stack.length) throw new PSError('rangecheck', 'copy');
    ps.stack.push(...ps.stack.slice(ps.stack.length - n));
  },
  index: (ps) => {
    const n = ps.int();
    if (n < 0 || n >= ps.stack.length) throw new PSError('rangecheck', 'index');
    ps.push(ps.stack[ps.stack.length - 1 - n]);
  },
  roll: (ps) => {
    const j = ps.int();
    const n = ps.int();
    if (n < 0 || n > ps.stack.length) throw new PSError('rangecheck', 'roll');
    if (n === 0) return;
    const part = ps.stack.splice(ps.stack.length - n, n);
    const k = ((j % n) + n) % n;
    ps.stack.push(...part.slice(n - k), ...part.slice(0, n - k));
  },
  clear: (ps) => void (ps.stack.length = 0),
  count: (ps) => ps.push(ps.stack.length),
  mark: (ps) => ps.push({ type: 'mark' }),
  cleartomark: (ps) => {
    for (;;) {
      const v = ps.pop();
      if (typeof v === 'object' && v.type === 'mark') return;
    }
  },
  counttomark: (ps) => {
    for (let k = ps.stack.length - 1; k >= 0; k--) {
      const v = ps.stack[k];
      if (typeof v === 'object' && v.type === 'mark') return ps.push(ps.stack.length - 1 - k);
    }
    throw new PSError('unmatchedmark', 'counttomark');
  },
  '[': (ps) => ps.push({ type: 'mark' }),
  ']': (ps) => {
    const items: PSValue[] = [];
    for (;;) {
      const v = ps.pop();
      if (typeof v === 'object' && v.type === 'mark') break;
      items.unshift(v);
    }
    ps.push({ type: 'array', items });
  },
  // --- arithmetic ---
  add: (ps) => {
    const b = ps.num();
    ps.push(ps.num() + b);
  },
  sub: (ps) => {
    const b = ps.num();
    ps.push(ps.num() - b);
  },
  mul: (ps) => {
    const b = ps.num();
    ps.push(ps.num() * b);
  },
  div: (ps) => {
    const b = ps.num();
    const a = ps.num();
    if (b === 0) throw new PSError('undefinedresult', 'div');
    ps.push(a / b);
  },
  idiv: (ps) => {
    const b = ps.int();
    const a = ps.int();
    if (b === 0) throw new PSError('undefinedresult', 'idiv');
    ps.push(Math.trunc(a / b));
  },
  mod: (ps) => {
    const b = ps.int();
    const a = ps.int();
    if (b === 0) throw new PSError('undefinedresult', 'mod');
    ps.push(a % b);
  },
  neg: (ps) => ps.push(-ps.num()),
  abs: (ps) => ps.push(Math.abs(ps.num())),
  sqrt: (ps) => {
    const a = ps.num();
    if (a < 0) throw new PSError('rangecheck', 'sqrt');
    ps.push(Math.sqrt(a));
  },
  round: (ps) => ps.push(Math.floor(ps.num() + 0.5)),
  truncate: (ps) => ps.push(Math.trunc(ps.num())),
  floor: (ps) => ps.push(Math.floor(ps.num())),
  ceiling: (ps) => ps.push(Math.ceil(ps.num())),
  sin: (ps) => ps.push(Math.sin((ps.num() * Math.PI) / 180)),
  cos: (ps) => ps.push(Math.cos((ps.num() * Math.PI) / 180)),
  atan: (ps) => {
    const den = ps.num();
    const numr = ps.num();
    let a = (Math.atan2(numr, den) * 180) / Math.PI;
    if (a < 0) a += 360;
    ps.push(a);
  },
  // --- logic and control ---
  eq: (ps) => {
    const b = ps.pop();
    ps.push(equal(ps.pop(), b));
  },
  ne: (ps) => {
    const b = ps.pop();
    ps.push(!equal(ps.pop(), b));
  },
  gt: (ps) => compare(ps, (c) => c > 0),
  ge: (ps) => compare(ps, (c) => c >= 0),
  lt: (ps) => compare(ps, (c) => c < 0),
  le: (ps) => compare(ps, (c) => c <= 0),
  not: (ps) => {
    const a = ps.pop();
    if (typeof a === 'boolean') ps.push(!a);
    else if (typeof a === 'number' && Number.isInteger(a)) ps.push(~a);
    else throw new PSError('typecheck', 'not');
  },
  and: (ps) => {
    const b = ps.pop();
    const a = ps.pop();
    if (typeof a === 'boolean' && typeof b === 'boolean') ps.push(a && b);
    else if (isNum(a) && isNum(b)) ps.push(a & b);
    else throw new PSError('typecheck', 'and');
  },
  or: (ps) => {
    const b = ps.pop();
    const a = ps.pop();
    if (typeof a === 'boolean' && typeof b === 'boolean') ps.push(a || b);
    else if (isNum(a) && isNum(b)) ps.push(a | b);
    else throw new PSError('typecheck', 'or');
  },
  if: (ps) => {
    const p = ps.proc();
    if (ps.bool()) ps.call(p);
  },
  ifelse: (ps) => {
    const no = ps.proc();
    const yes = ps.proc();
    ps.call(ps.bool() ? yes : no);
  },
  repeat: (ps) => {
    const p = ps.proc();
    const n = ps.int();
    if (n < 0) throw new PSError('rangecheck', 'repeat');
    ps.pushFrame({ kind: 'repeat', n, proc: p });
  },
  for: (ps) => {
    const p = ps.proc();
    const limit = ps.num();
    const inc = ps.num();
    const v = ps.num();
    if (inc === 0) throw new PSError('rangecheck', 'for');
    ps.pushFrame({ kind: 'for', v, inc, limit, proc: p });
  },
  loop: (ps) => ps.pushFrame({ kind: 'loop', proc: ps.proc() }),
  exit: (ps) => ps.exitLoop(),
  exec: (ps) => ps.run(ps.pop(), false),
  quit: (ps) => ps.quit(),
  // --- dictionaries ---
  def: (ps) => {
    const v = ps.pop();
    const k = ps.pop();
    if (typeof k !== 'object' || (k.type !== 'name' && k.type !== 'string')) throw new PSError('typecheck', 'def');
    ps.define(k.type === 'name' ? k.name : k.value, v);
  },
  load: (ps) => {
    const k = ps.pop();
    if (typeof k !== 'object' || k.type !== 'name') throw new PSError('typecheck', 'load');
    const v = ps.lookup(k.name);
    if (v === undefined) throw new PSError('undefined', k.name);
    ps.push(v);
  },
  dict: (ps) => {
    ps.int();
    ps.push({ type: 'dict', map: new Map() });
  },
  begin: (ps) => {
    const d = ps.pop();
    if (typeof d !== 'object' || d.type !== 'dict') throw new PSError('typecheck', 'begin');
    ps.beginDict(d);
  },
  end: (ps) => ps.endDict(),
  length: (ps) => {
    const v = ps.pop();
    if (typeof v === 'object' && v.type === 'string') return ps.push(v.value.length);
    if (typeof v === 'object' && v.type === 'array') return ps.push(v.items.length);
    if (typeof v === 'object' && v.type === 'proc') return ps.push(v.body.length);
    if (typeof v === 'object' && v.type === 'dict') return ps.push(v.map.size);
    throw new PSError('typecheck', 'length');
  },
  // --- coordinates and the graphics state ---
  translate: (ps) => {
    const ty = ps.num();
    transformBy(ps, translate(ps.num(), ty));
  },
  scale: (ps) => {
    const sy = ps.num();
    transformBy(ps, scaling(ps.num(), sy));
  },
  rotate: (ps) => transformBy(ps, rotation(ps.num())),
  gsave: (ps) => ps.gsave(),
  grestore: (ps) => ps.grestore(),
  setlinewidth: (ps) => void (ps.gs.lineWidth = Math.abs(ps.num())),
  setlinecap: (ps) => {
    const c = ps.int();
    if (c < 0 || c > 2) throw new PSError('rangecheck', 'setlinecap');
    ps.gs.lineCap = c as 0 | 1 | 2;
  },
  setlinejoin: (ps) => {
    const j = ps.int();
    if (j < 0 || j > 2) throw new PSError('rangecheck', 'setlinejoin');
    ps.gs.lineJoin = j as 0 | 1 | 2;
  },
  setmiterlimit: (ps) => {
    const m = ps.num();
    if (m < 1) throw new PSError('rangecheck', 'setmiterlimit');
    ps.gs.miterLimit = m;
  },
  setgray: (ps) => void (ps.gs.gray = Math.min(1, Math.max(0, ps.num()))),
  setrgbcolor: (ps) => {
    const b = ps.num();
    const g = ps.num();
    const r = ps.num();
    ps.gs.gray = Math.min(1, Math.max(0, 0.3 * r + 0.59 * g + 0.11 * b));
  },
  currentpoint: (ps) => {
    const [x, y] = ps.currentPoint();
    ps.push(x);
    ps.push(y);
  },
  // --- paths ---
  newpath: (ps) => void (ps.gs.path = new Path()),
  moveto: (ps) => {
    const y = ps.num();
    moveTo(ps, ps.num(), y);
  },
  rmoveto: (ps) => {
    const dy = ps.num();
    const dx = ps.num();
    const [x, y] = ps.currentPoint();
    moveTo(ps, x + dx, y + dy);
  },
  lineto: (ps) => {
    const y = ps.num();
    lineTo(ps, ps.num(), y);
  },
  rlineto: (ps) => {
    const dy = ps.num();
    const dx = ps.num();
    const [x, y] = ps.currentPoint();
    lineTo(ps, x + dx, y + dy);
  },
  curveto: (ps) => {
    const y3 = ps.num();
    const x3 = ps.num();
    const y2 = ps.num();
    const x2 = ps.num();
    const y1 = ps.num();
    const x1 = ps.num();
    curveTo(ps, x1, y1, x2, y2, x3, y3);
  },
  rcurveto: (ps) => {
    const y3 = ps.num();
    const x3 = ps.num();
    const y2 = ps.num();
    const x2 = ps.num();
    const y1 = ps.num();
    const x1 = ps.num();
    const [x, y] = ps.currentPoint();
    curveTo(ps, x + x1, y + y1, x + x2, y + y2, x + x3, y + y3);
  },
  closepath: (ps) => void ps.gs.path.closePath(),
  arc: (ps) => {
    const a1 = ps.num();
    const a0 = ps.num();
    const r = ps.num();
    const y = ps.num();
    ps.arc(ps.num(), y, r, a0, a1, false);
  },
  arcn: (ps) => {
    const a1 = ps.num();
    const a0 = ps.num();
    const r = ps.num();
    const y = ps.num();
    ps.arc(ps.num(), y, r, a0, a1, true);
  },
  // --- painting ---
  fill: (ps) => ps.paint('nonzero'),
  eofill: (ps) => ps.paint('evenodd'),
  stroke: (ps) => ps.stroke(),
  erasepage: (ps) => ps.device.erase(),
  showpage: (ps) => {
    ps.device.showpage();
    ps.initgraphics();
  },
  // --- text ---
  findfont: (ps) => {
    const k = ps.pop();
    if (typeof k !== 'object' || (k.type !== 'name' && k.type !== 'string')) throw new PSError('typecheck', 'findfont');
    ps.push(ps.findFont(k.type === 'name' ? k.name : k.value));
  },
  scalefont: (ps) => {
    const s = ps.num();
    const f = ps.pop();
    if (typeof f !== 'object' || f.type !== 'font') throw new PSError('typecheck', 'scalefont');
    ps.push({ ...f, matrix: multiply(f.matrix, scaling(s)) });
  },
  setfont: (ps) => {
    const f = ps.pop();
    if (typeof f !== 'object' || f.type !== 'font') throw new PSError('typecheck', 'setfont');
    ps.gs.font = f;
  },
  show: (ps) => ps.show(ps.str().value),
  stringwidth: (ps) => {
    const [wx, wy] = ps.stringWidth(ps.str().value);
    ps.push(wx);
    ps.push(wy);
  },
  // --- output back to the computer ---
  '=': (ps) => ps.say(repr(ps.pop(), true)),
  '==': (ps) => ps.say(repr(ps.pop())),
  print: (ps) => ps.say(ps.str().value),
};

/** The operators this interpreter knows (for documentation and the Code lens). */
export const OPERATOR_NAMES: readonly string[] = Object.keys(OPERATORS);
