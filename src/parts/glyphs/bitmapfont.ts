/**
 * Bitmap fonts: each character a small picture, one set of pictures for each
 * size. Laid out the way the Macintosh's font resources held them (Inside
 * Macintosh, "The Font Manager"): every picture of a size side by side in one
 * long bit image, the "strike", as tall as the font (ascent + descent); a
 * location table giving where each character's picture starts in the strike;
 * and for each character an offset (from the pen to the picture's left edge)
 * and a width (how far the pen moves on). A character the font lacks draws
 * the font's missing symbol.
 *
 * Drawing a character (QuickDraw's job) is a BitBLT: copy the picture's
 * rectangle from the strike into screen memory at the pen, combined by OR
 * (text's usual mode), then move the pen. A size the font has no pictures for
 * is made by the Font Manager's rule (Inside Macintosh: Text, "The Scaling
 * Process for a Bitmapped Font"): use the size twice as big and scale it
 * down, else half as big and scale it up, else the next larger, else the next
 * smaller; QuickDraw stretches the pictures, so a dot scaled ×2 becomes a
 * 2 × 2 block.
 *
 * BENCH_BITMAP has two sizes: 12 point, drawn by hand (bench12.ts), and 24
 * point, made once from the bench's own outlines (outline.ts) filled at 24
 * dots to the em and kept as pictures. On a 72-dot-per-inch screen a point is
 * a dot.
 */
import { BENCH12, BENCH12_ASCENT, BENCH12_DESCENT, BENCH12_LEADING, BENCH12_ROWS, BENCH12_SPACE } from './bench12';
import { bitblt, Bitmap, type BltOp, type Rect, stretchBits } from './bitmap';
import { BENCH_SANS, glyphMatrix, type OutlineFont } from './outline';
import { fillPath } from './raster';

export interface BitmapGlyph {
  code: number;
  /** Where its picture starts in the strike, dots. */
  strikeX: number;
  /** The picture's width, dots (0 for a blank glyph like the space). */
  width: number;
  /** From the pen to the picture's left edge, dots (negative: it reaches back, a kern). */
  offset: number;
  /** How far the pen moves on, dots. */
  advance: number;
}

export interface BitmapFont {
  family: string;
  /** Point size: dots to the em on a 72-dpi screen. */
  size: number;
  /** Dots above the baseline and below it; the strike is ascent + descent tall. */
  ascent: number;
  descent: number;
  leading: number;
  /** All the pictures side by side. */
  strike: Bitmap;
  /** Start of each glyph's picture in the strike, by code (the FONT resource's location table). */
  locTable: ReadonlyMap<number, number>;
  glyphs: ReadonlyMap<number, BitmapGlyph>;
  /** Drawn for any character the font lacks. */
  missing: BitmapGlyph;
  /** Bytes the font takes: the strike plus its tables (two bytes an entry, offset/width a byte each). */
  bytes: number;
}

export interface BitmapFamily {
  name: string;
  /** The sizes it has pictures for, smallest first. */
  sizes: ReadonlyMap<number, BitmapFont>;
}

/** A glyph picture to put in a font: its rows top-down from the font's top (ascent above the baseline). */
interface GlyphPicture {
  code: number;
  picture: Bitmap;
  offset: number;
  advance: number;
}

/** Build a font record (strike, tables) from separate glyph pictures, all `ascent + descent` tall. */
export function buildBitmapFont(family: string, size: number, ascent: number, descent: number, leading: number, pics: GlyphPicture[], missing: GlyphPicture): BitmapFont {
  const all = [...pics, missing];
  const total = all.reduce((s, g) => s + g.picture.width, 0);
  const strike = new Bitmap(Math.max(1, total), ascent + descent);
  const glyphs = new Map<number, BitmapGlyph>();
  const loc = new Map<number, number>();
  let x = 0;
  let missingGlyph: BitmapGlyph | null = null;
  for (const g of all) {
    bitblt(g.picture, 0, 0, g.picture.width, ascent + descent, strike, x, 0, 'copy');
    const bg: BitmapGlyph = { code: g.code, strikeX: x, width: g.picture.width, offset: g.offset, advance: g.advance };
    if (g === missing) missingGlyph = bg;
    else {
      glyphs.set(g.code, bg);
      loc.set(g.code, x);
    }
    x += g.picture.width;
  }
  const tableBytes = (glyphs.size + 2) * 2 * 2;
  return { family, size, ascent, descent, leading, strike, locTable: loc, glyphs, missing: missingGlyph!, bytes: strike.bytes + tableBytes };
}

/** The 12-point face from its hand-drawn rows. */
function buildBench12(): BitmapFont {
  const pics: GlyphPicture[] = [];
  const parse = (spec: string): Bitmap => {
    const toks = spec.trim() ? spec.trim().split(/\s+/) : [];
    const w = toks.reduce((m, t) => (t === '-' ? m : Math.max(m, t.length)), 0);
    const rows = toks.map((t) => (t === '-' ? '.'.repeat(w) : t.padEnd(w, '.')));
    while (rows.length < BENCH12_ROWS) rows.push('.'.repeat(w));
    const b = new Bitmap(w, BENCH12_ROWS);
    rows.slice(0, BENCH12_ROWS).forEach((r, y) => {
      for (let i = 0; i < r.length; i++) if (r[i] === '#') b.set(i, y, 1);
    });
    return b;
  };
  pics.push({ code: 0x20, picture: new Bitmap(0, BENCH12_ROWS), offset: 0, advance: BENCH12_SPACE + 1 });
  for (const [ch, spec] of Object.entries(BENCH12)) {
    const picture = parse(spec);
    pics.push({ code: ch.charCodeAt(0), picture, offset: 0, advance: picture.width + 1 });
  }
  pics.sort((a, b) => a.code - b.code);
  const missing = parse('##### #...# #...# #...# #...# #...# #...# #...# #####');
  return buildBitmapFont('Bench', 12, BENCH12_ASCENT, BENCH12_DESCENT, BENCH12_LEADING, pics, { code: -1, picture: missing, offset: 0, advance: 6 });
}

/**
 * Pictures for one size made by filling an outline font's letters at that
 * many dots to the em (pixel centres, non-zero rule), each cropped to its ink.
 */
export function bitmapFontFromOutlines(outline: OutlineFont, family: string, size: number, chars: Iterable<string>): BitmapFont {
  const ascent = Math.ceil((outline.ascent * size) / outline.unitsPerEm) + 1;
  const descent = Math.ceil((-outline.descent * size) / outline.unitsPerEm) + 1;
  const height = ascent + descent;
  const render = (path: import('./path').Path, adv: number, code: number): GlyphPicture => {
    const advPx = Math.round((adv * size) / outline.unitsPerEm);
    const pad = Math.ceil(size / 2);
    const canvas = new Bitmap(advPx + 2 * pad, height);
    fillPath(canvas, path, { matrix: glyphMatrix(outline, size, pad, ascent) });
    const bb = canvas.bounds();
    if (!bb) return { code, picture: new Bitmap(0, height), offset: 0, advance: advPx };
    return { code, picture: canvas.crop(bb.x, 0, bb.w, height), offset: bb.x - pad, advance: advPx };
  };
  const pics: GlyphPicture[] = [];
  for (const ch of chars) {
    const g = outline.glyphs.get(ch);
    if (g) pics.push(render(g.path, g.advance, ch.charCodeAt(0)));
  }
  pics.sort((a, b) => a.code - b.code);
  const missing = render(outline.notdef.path, outline.notdef.advance, -1);
  return buildBitmapFont(family, size, ascent, descent, Math.round(size / 8), pics, missing);
}

const PRINTABLE = Array.from({ length: 95 }, (_, i) => String.fromCharCode(0x20 + i));

let family: BitmapFamily | null = null;
/** The bench's bitmap family: 12 point (drawn by hand) and 24 point (made once from the outlines). Built on first use. */
export function benchBitmapFamily(): BitmapFamily {
  family ??= {
    name: 'Bench',
    sizes: new Map([
      [12, buildBench12()],
      [24, bitmapFontFromOutlines(BENCH_SANS, 'Bench', 24, PRINTABLE)],
    ]),
  };
  return family;
}

// --- the Font Manager's choice ----------------------------------------------------------------------

export interface FontChoice {
  /** The pictures used. */
  font: BitmapFont;
  /** The size asked for. */
  requested: number;
  /** requested / font.size: 1 when the size is there, else what QuickDraw stretches by. */
  scale: number;
  /** Which rule picked it. */
  how: 'exact' | 'twice the size' | 'half the size' | 'next larger' | 'next smaller';
}

/** Which pictures QuickDraw draws a size with, and how much it must stretch them. */
export function chooseBitmapFont(fam: BitmapFamily, size: number): FontChoice {
  const have = (s: number) => fam.sizes.get(s);
  const pick = (f: BitmapFont, how: FontChoice['how']): FontChoice => ({ font: f, requested: size, scale: size / f.size, how });
  const exact = have(size);
  if (exact) return pick(exact, 'exact');
  const twice = have(size * 2);
  if (twice) return pick(twice, 'twice the size');
  const half = have(size / 2);
  if (half) return pick(half, 'half the size');
  const sizes = [...fam.sizes.keys()].sort((a, b) => a - b);
  const larger = sizes.find((s) => s > size);
  if (larger !== undefined) return pick(fam.sizes.get(larger)!, 'next larger');
  return pick(fam.sizes.get(sizes[sizes.length - 1])!, 'next smaller');
}

// --- QuickDraw: drawing characters -------------------------------------------------------------------

export type TextStyle = 'plain' | 'outline';

export interface CharDraw {
  ch: string;
  code: number;
  /** The glyph used (the missing symbol for a character the font lacks). */
  glyph: BitmapGlyph;
  missing: boolean;
  /** Pen position before, and its baseline. */
  penX: number;
  baseline: number;
  /** The picture's rectangle in the strike, and where it went on the screen. */
  src: Rect;
  dst: Rect;
  /** How far the pen moved. */
  advance: number;
  /** Dots of screen memory that changed. */
  changed: number;
}

function glyphFor(font: BitmapFont, ch: string): { g: BitmapGlyph; missing: boolean } {
  const g = font.glyphs.get(ch.charCodeAt(0));
  return g ? { g, missing: false } : { g: font.missing, missing: true };
}

/** The pen advance for a character at a choice of font (scaled widths are rounded, as QuickDraw's were). */
export function charAdvance(choice: FontChoice, ch: string): number {
  return Math.round(glyphFor(choice.font, ch).g.advance * choice.scale);
}

export function bitmapStringWidth(choice: FontChoice, text: string): number {
  let w = 0;
  for (const ch of text) w += charAdvance(choice, ch);
  return w;
}

/**
 * Draw one character at the pen (penX, baseline): BitBLT its picture from the
 * strike into `dst` (stretched if the size was scaled), combined by `op`.
 * 'outline' style is QuickDraw's: the picture ORed in at its four neighbours,
 * then the picture itself XORed out, leaving its edge.
 */
export function drawBitmapChar(dst: Bitmap, choice: FontChoice, ch: string, penX: number, baseline: number, op: BltOp = 'or', style: TextStyle = 'plain'): CharDraw {
  const { font, scale } = choice;
  const { g, missing } = glyphFor(font, ch);
  const src: Rect = { x: g.strikeX, y: 0, w: g.width, h: font.ascent + font.descent };
  const dx = penX + Math.round(g.offset * scale);
  const dy = baseline - Math.round(font.ascent * scale);
  const dw = Math.round(g.width * scale);
  const dh = Math.round((font.ascent + font.descent) * scale);
  const dstRect: Rect = { x: dx, y: dy, w: dw, h: dh };
  let changed = 0;
  const put = (x: number, y: number, o: BltOp) =>
    scale === 1 ? bitblt(font.strike, src.x, src.y, src.w, src.h, dst, x, y, o) : stretchBits(font.strike, src, dst, { x, y, w: dw, h: dh }, o);
  if (g.width > 0) {
    if (style === 'outline') {
      const pic = new Bitmap(dw + 2, dh + 2);
      const plain = new Bitmap(dw + 2, dh + 2);
      for (const [ox, oy] of [
        [0, 1],
        [2, 1],
        [1, 0],
        [1, 2],
      ])
        scale === 1 ? bitblt(font.strike, src.x, src.y, src.w, src.h, pic, ox, oy, 'or') : stretchBits(font.strike, src, pic, { x: ox, y: oy, w: dw, h: dh }, 'or');
      scale === 1 ? bitblt(font.strike, src.x, src.y, src.w, src.h, plain, 1, 1, 'copy') : stretchBits(font.strike, src, plain, { x: 1, y: 1, w: dw, h: dh }, 'copy');
      bitblt(plain, 0, 0, dw + 2, dh + 2, pic, 0, 0, 'bic');
      changed = bitblt(pic, 0, 0, dw + 2, dh + 2, dst, dx - 1, dy - 1, op);
    } else changed = put(dx, dy, op);
  }
  return { ch, code: ch.charCodeAt(0), glyph: g, missing, penX, baseline, src, dst: dstRect, advance: Math.round(g.advance * scale), changed };
}

/** Draw a string from the pen; returns each character's draw, in order. */
export function drawBitmapString(dst: Bitmap, choice: FontChoice, text: string, x: number, baseline: number, op: BltOp = 'or', style: TextStyle = 'plain'): CharDraw[] {
  const out: CharDraw[] = [];
  let pen = x;
  for (const ch of text) {
    const d = drawBitmapChar(dst, choice, ch, pen, baseline, op, style);
    out.push(d);
    pen += d.advance;
  }
  return out;
}

/** A glyph's picture alone (scaled as QuickDraw would), for a magnified view. */
export function bitmapGlyphPicture(choice: FontChoice, ch: string): { picture: Bitmap; offset: number; ascent: number } {
  const { font, scale } = choice;
  const { g } = glyphFor(font, ch);
  const dw = Math.max(0, Math.round(g.width * scale));
  const dh = Math.round((font.ascent + font.descent) * scale);
  const pic = new Bitmap(dw, dh);
  if (g.width > 0) {
    if (scale === 1) bitblt(font.strike, g.strikeX, 0, g.width, font.ascent + font.descent, pic, 0, 0, 'copy');
    else stretchBits(font.strike, { x: g.strikeX, y: 0, w: g.width, h: font.ascent + font.descent }, pic, { x: 0, y: 0, w: dw, h: dh }, 'copy');
  }
  return { picture: pic, offset: Math.round(g.offset * scale), ascent: Math.round(font.ascent * scale) };
}
