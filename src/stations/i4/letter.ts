/**
 * The letter: a document of paragraphs, each with its looks (a size of the
 * bench's bitmap face, centred or not, underlined or not), laid out into
 * lines that break between words, and drawn into a window's picture one
 * letter at a time: each letter is a BITBLT from the font's strike (Paint:
 * ORed in), as an Alto editor drew text. Editing redraws from the first line
 * that changed; typing at the end of a line draws only the new letter.
 *
 * The editor is the bench's own, in the spirit of Bravo (Lampson and
 * Simonyi, 1974), the first editor to show text on the screen as it would
 * print: what is drawn here, at the screen's 72 or so dots an inch, is what
 * the printer prints at its own resolution.
 */
import type { Rect } from '../../parts/glyphs/bitmap';
import type { Bitmap } from '../../parts/glyphs/bitmap';
import { GRAY_BLACK, GRAY_WHITE } from '../../parts/glyphs/altoblt';
import { benchBitmapFamily, charAdvance, chooseBitmapFont, type FontChoice } from '../../parts/glyphs/bitmapfont';
import type { Screen } from './screen';

export type Size = 12 | 24;

export interface Looks {
  size: Size;
  align: 'left' | 'centre';
  underline: boolean;
}

export type ParaRole = 'heading' | 'greeting' | 'body' | 'closing';

export interface Para {
  role: ParaRole;
  text: string;
  looks: Looks;
}

export interface Line {
  para: number;
  /** Character range in the paragraph's text (code units: the text is ASCII). */
  start: number;
  end: number;
  text: string;
  /** Left of the first letter and the baseline, in the content area's dots. */
  x: number;
  baseline: number;
  /** Top and height of the line's band. */
  top: number;
  height: number;
  width: number;
  size: Size;
  underline: boolean;
}

/** The fonts: the bench's bitmap face at the two sizes it has pictures for. */
export function fontFor(size: Size): FontChoice {
  return chooseBitmapFont(benchBitmapFamily(), size);
}

export function lineMetrics(size: Size): { ascent: number; descent: number; height: number } {
  const f = fontFor(size).font;
  return { ascent: f.ascent, descent: f.descent, height: f.ascent + f.descent + f.leading };
}

export function textWidth(text: string, size: Size): number {
  const c = fontFor(size);
  let w = 0;
  for (const ch of text) w += charAdvance(c, ch);
  return w;
}

/** Space left between paragraphs, dots. */
const PARA_GAP = 6;

/** Lay the paragraphs out in a column `width` dots wide, from `top` down. */
export function layout(paras: readonly Para[], width: number, top = 4): Line[] {
  const out: Line[] = [];
  let y = top;
  paras.forEach((p, pi) => {
    const m = lineMetrics(p.looks.size);
    const text = p.text;
    // break into lines: at newlines, and between words where a word would run past the edge
    const pieces: { start: number; end: number }[] = [];
    let lineStart = 0;
    let lastBreak = -1;
    let w = 0;
    const c = fontFor(p.looks.size);
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '\n') {
        pieces.push({ start: lineStart, end: i });
        lineStart = i + 1;
        lastBreak = -1;
        w = 0;
        continue;
      }
      const a = charAdvance(c, ch);
      if (ch === ' ') lastBreak = i;
      if (w + a > width && ch !== ' ' && i > lineStart) {
        if (lastBreak >= lineStart) {
          pieces.push({ start: lineStart, end: lastBreak });
          lineStart = lastBreak + 1;
          w = 0;
          for (let k = lineStart; k <= i; k++) w += charAdvance(c, text[k]);
          lastBreak = -1;
          continue;
        }
        // a word longer than the line: break it where it runs over
        pieces.push({ start: lineStart, end: i });
        lineStart = i;
        w = 0;
      }
      w += a;
    }
    pieces.push({ start: lineStart, end: text.length });
    for (const piece of pieces) {
      const s = text.slice(piece.start, piece.end);
      const lw = textWidth(s.replace(/\s+$/, ''), p.looks.size);
      const x = p.looks.align === 'centre' ? Math.max(0, Math.round((width - lw) / 2)) : 0;
      out.push({ para: pi, start: piece.start, end: piece.end, text: s, x, baseline: y + m.ascent, top: y, height: m.height, width: lw, size: p.looks.size, underline: p.looks.underline });
      y += m.height;
    }
    y += PARA_GAP;
  });
  return out;
}

function sameLine(a: Line, b: Line): boolean {
  return a.para === b.para && a.text === b.text && a.x === b.x && a.top === b.top && a.size === b.size && a.underline === b.underline;
}

/**
 * Draws a document into a picture (a window's own bit map) through the
 * screen's BITBLT. It remembers what it drew, so an edit redraws only from
 * the first line that changed.
 */
export class LetterDrawing {
  drawn: Line[] = [];
  /** The caret: after which character of which paragraph (drawn by Invert, so drawing it again takes it off). */
  private caretAt: { x: number; top: number; height: number } | null = null;

  constructor(
    private readonly screen: Screen,
    /** The window's picture, and the content area within it. */
    private readonly picture: Bitmap,
    private readonly area: Rect,
    private readonly name: string,
  ) {}

  /**
   * Bring the picture up to date with the document; `caret` is the paragraph
   * whose end the caret sits at (null: none). Returns the band of the picture
   * that changed (null if nothing did), to be put on the screen.
   */
  update(paras: readonly Para[], caret: number | null, opts: { immediate?: boolean } = {}): Rect | null {
    const lines = layout(paras, this.area.w - 8, 4);
    let first = 0;
    while (first < lines.length && first < this.drawn.length && sameLine(lines[first], this.drawn[first])) first++;
    const oldCaret = this.caretAt;
    const newCaret = caretPlace(lines, paras, caret);
    const caretMoved = !oldCaret !== !newCaret || (oldCaret && newCaret && (oldCaret.x !== newCaret.x || oldCaret.top !== newCaret.top));
    if (first === lines.length && first === this.drawn.length && !caretMoved) return null;
    let band: Rect | null = null;
    const grow = (r: Rect) => {
      band = band ? unionRect(band, r) : r;
    };
    const blt = (r: Parameters<Screen['blt']>[0]) => (opts.immediate ? this.screen.now(r) : this.screen.blt(r));
    // the caret comes off first (Invert again), so it is never copied with a line
    if (oldCaret) {
      blt({ operation: 'invert', sourceType: 'gray', gray: GRAY_BLACK, dest: this.picture, dx: this.area.x + 4 + oldCaret.x, dy: this.area.y + oldCaret.top, w: 1, h: oldCaret.height, purpose: 'caret', label: 'the caret off', from: 'gray', to: this.name });
      grow({ x: this.area.x + 4 + oldCaret.x, y: this.area.y + oldCaret.top, w: 1, h: oldCaret.height });
      this.caretAt = null;
    }
    const prev = this.drawn[first];
    const next = lines[first];
    // only one line changed (the same number of lines, every other one as it was)
    const oneLine = !!prev && !!next && lines.length === this.drawn.length && lines.every((l, i) => i <= first || sameLine(l, this.drawn[i])) && next.top === prev.top && next.height === prev.height;
    if (oneLine && next.para === prev.para && next.x === prev.x && next.size === prev.size && !next.underline && !prev.underline && next.text.startsWith(prev.text)) {
      // it only grew at its end: draw the new letters
      const pen = this.area.x + 4 + next.x + textWidth(prev.text, next.size);
      grow(this.drawText(next.text.slice(prev.text.length), next.size, pen, this.area.y + next.baseline, blt));
    } else if (oneLine && next.para === prev.para && next.x === prev.x && next.size === prev.size && !next.underline && !prev.underline) {
      // the same start: clear from the first letter that differs to the end of the line, and draw from there
      let k = 0;
      while (k < prev.text.length && k < next.text.length && prev.text[k] === next.text[k]) k++;
      // one letter back, in case the one before reaches over its width
      k = Math.max(0, k - 1);
      const pen = this.area.x + 4 + next.x + textWidth(next.text.slice(0, k), next.size);
      const r = { x: pen, y: this.area.y + next.top, w: this.area.x + this.area.w - pen, h: next.height };
      blt({ operation: 'replace', sourceType: 'gray', gray: GRAY_WHITE, dest: this.picture, dx: r.x, dy: r.y, w: r.w, h: r.h, purpose: 'erase', label: 'clear the line from where it changed', from: 'gray', to: this.name });
      grow(r);
      this.drawText(next.text.slice(k), next.size, pen, this.area.y + next.baseline, blt);
    } else if (oneLine) {
      // clear that line's band and draw it again
      const r = { x: this.area.x, y: this.area.y + next.top, w: this.area.w, h: next.height };
      blt({ operation: 'replace', sourceType: 'gray', gray: GRAY_WHITE, dest: this.picture, dx: r.x, dy: r.y, w: r.w, h: r.h, purpose: 'erase', label: 'clear the line that changed', from: 'gray', to: this.name });
      grow(r);
      this.drawText(next.text, next.size, this.area.x + 4 + next.x, this.area.y + next.baseline, blt);
      if (next.underline && next.width > 0) blt({ operation: 'paint', sourceType: 'gray', gray: GRAY_BLACK, dest: this.picture, dx: this.area.x + 4 + next.x, dy: this.area.y + next.baseline + 2, w: next.width, h: 1, purpose: 'rule', label: 'underline', from: 'gray', to: this.name });
    } else if (first < Math.max(lines.length, this.drawn.length)) {
      // erase from the first changed line down, then draw every line from there
      const top = first < this.drawn.length ? this.drawn[first].top : first < lines.length ? lines[first].top : 0;
      const bottom = this.area.h;
      const r = { x: this.area.x, y: this.area.y + top, w: this.area.w, h: Math.max(0, bottom - top) };
      blt({ operation: 'replace', sourceType: 'gray', gray: GRAY_WHITE, dest: this.picture, dx: r.x, dy: r.y, w: r.w, h: r.h, purpose: 'erase', label: 'clear the lines below the change', from: 'gray', to: this.name });
      grow(r);
      for (let i = first; i < lines.length; i++) {
        const l = lines[i];
        if (l.top + l.height > this.area.h) break;
        this.drawText(l.text, l.size, this.area.x + 4 + l.x, this.area.y + l.baseline, blt);
        if (l.underline && l.width > 0) blt({ operation: 'paint', sourceType: 'gray', gray: GRAY_BLACK, dest: this.picture, dx: this.area.x + 4 + l.x, dy: this.area.y + l.baseline + 2, w: l.width, h: 1, purpose: 'rule', label: 'underline', from: 'gray', to: this.name });
      }
    }
    this.drawn = lines;
    if (newCaret && newCaret.top + newCaret.height <= this.area.h) {
      blt({ operation: 'invert', sourceType: 'gray', gray: GRAY_BLACK, dest: this.picture, dx: this.area.x + 4 + newCaret.x, dy: this.area.y + newCaret.top, w: 1, h: newCaret.height, purpose: 'caret', label: 'the caret on', from: 'gray', to: this.name });
      grow({ x: this.area.x + 4 + newCaret.x, y: this.area.y + newCaret.top, w: 1, h: newCaret.height });
      this.caretAt = newCaret;
    }
    return band;
  }

  /** Each letter a BITBLT from the font's strike, Paint; returns the rectangle the letters cover. */
  private drawText(text: string, size: Size, penX: number, baseline: number, blt: (r: Parameters<Screen['blt']>[0]) => unknown): Rect {
    const c = fontFor(size);
    const f = c.font;
    let pen = penX;
    for (const ch of text) {
      const code = ch.charCodeAt(0);
      const g = f.glyphs.get(code) ?? f.missing;
      if (g.width > 0 && ch !== ' ')
        blt({ operation: 'paint', source: f.strike, sx: g.strikeX, sy: 0, dest: this.picture, dx: pen + g.offset, dy: baseline - f.ascent, w: g.width, h: f.ascent + f.descent, purpose: 'glyph', label: `the letter ${ch}`, from: `the ${size}-point font’s strike`, to: this.name });
      pen += g.advance;
    }
    return { x: penX, y: baseline - f.ascent, w: Math.max(1, pen - penX), h: f.ascent + f.descent };
  }

  /** Where each character of the document was drawn (for hit testing and the printer). */
  charAt(x: number, y: number): { para: number; index: number } | null {
    for (const l of this.drawn) {
      if (y < l.top || y >= l.top + l.height) continue;
      let pen = l.x;
      const c = fontFor(l.size);
      for (let i = 0; i < l.text.length; i++) {
        const a = charAdvance(c, l.text[i]);
        if (x < pen + a) return { para: l.para, index: l.start + i };
        pen += a;
      }
      return { para: l.para, index: l.end };
    }
    return null;
  }

  /** The paragraph whose lines are at height y (content dots), or the nearest above. */
  paraAt(y: number): number | null {
    let best: number | null = null;
    for (const l of this.drawn) if (l.top <= y) best = l.para;
    return best;
  }
}

function caretPlace(lines: Line[], paras: readonly Para[], caret: number | null): { x: number; top: number; height: number } | null {
  if (caret === null || !paras[caret]) return null;
  const mine = lines.filter((l) => l.para === caret);
  const last = mine[mine.length - 1];
  if (!last) return null;
  const text = paras[caret].text;
  // after a newline at the very end, the caret is at the start of an empty line
  const x = last.x + textWidth(last.text, last.size) + (text.endsWith('\n') ? 0 : 1);
  return { x: Math.max(0, x), top: last.top, height: last.height - 1 };
}

export function unionRect(a: Rect, b: Rect): Rect {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.w, b.x + b.w);
  const y1 = Math.max(a.y + a.h, b.y + b.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
