/**
 * Outline fonts: each letter as closed curves (straight lines and cubic
 * Bézier curves), in units of 1/1000 of the type size, y up from the
 * baseline, the way a PostScript Type 1 font held them. To draw a letter at
 * any size, scale the curves and fill them (raster.ts).
 *
 * BENCH_SANS is this bench's own face, made by program, not copied from any
 * foundry's: a plain geometric sans whose letters are built from strokes
 * (stems, bars, diagonals, and elliptical arcs turned into Bézier curves),
 * each stroke a closed outline drawn the same way round. Where strokes
 * overlap, the non-zero winding rule joins them; a ring drawn with its inner
 * curve the other way round leaves its counter open. A–Z, a–z, 0–9 and the
 * printable ASCII punctuation; anything else draws the .notdef box.
 */
import { type Matrix, Path } from './path';

export interface OutlineGlyph {
  char: string;
  /** Advance width, font units (1000 = the type size). */
  advance: number;
  path: Path;
}

export interface OutlineFont {
  name: string;
  /** PostScript's FontMatrix scales these to 1 unit = the type size. */
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  xHeight: number;
  glyphs: ReadonlyMap<string, OutlineGlyph>;
  notdef: OutlineGlyph;
}

/** The glyph for a character, or the font's .notdef box. */
export function outlineGlyph(font: OutlineFont, ch: string): OutlineGlyph {
  return font.glyphs.get(ch) ?? font.notdef;
}

/** Width of a string at a size (same units as `size`). */
export function outlineWidth(font: OutlineFont, text: string, size: number): number {
  let w = 0;
  for (const ch of text) w += outlineGlyph(font, ch).advance;
  return (w * size) / font.unitsPerEm;
}

/**
 * The matrix taking a glyph's font units to a device: `size` device units per
 * em, the glyph's origin at (x, y) in the device, y down (a screen or a page
 * bitmap) when `yDown` is true.
 */
export function glyphMatrix(font: OutlineFont, size: number, x: number, y: number, yDown = true): Matrix {
  const s = size / font.unitsPerEm;
  return [s, 0, 0, yDown ? -s : s, x, y];
}

// --- the stroke kit --------------------------------------------------------------------------------

/** Builds one glyph's outline from strokes; every stroke is drawn counter-clockwise (y up). */
class Pen {
  readonly path = new Path();

  /** A closed polygon, turned counter-clockwise if it was not. */
  poly(pts: number[]): this {
    let area = 0;
    const n = pts.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      area += pts[2 * i] * pts[2 * j + 1] - pts[2 * j] * pts[2 * i + 1];
    }
    const idx = [...Array(n).keys()];
    if (area < 0) idx.reverse();
    idx.forEach((i, k) => (k ? this.path.lineTo(pts[2 * i], pts[2 * i + 1]) : this.path.moveTo(pts[2 * i], pts[2 * i + 1])));
    this.path.closePath();
    return this;
  }

  rect(x0: number, y0: number, x1: number, y1: number): this {
    return this.poly([x0, y0, x1, y0, x1, y1, x0, y1]);
  }

  /** A diagonal stroke `w` thick from (xb, yb) up to (xt, yt), cut level at both ends. */
  diag(xb: number, yb: number, xt: number, yt: number, w: number): this {
    const dx = xt - xb;
    const dy = yt - yb;
    const hw = ((w / 2) * Math.hypot(dx, dy)) / Math.abs(dy);
    return this.poly([xb - hw, yb, xb + hw, yb, xt + hw, yt, xt - hw, yt]);
  }

  /** A straight stroke `w` thick, cut square across at both ends. */
  line(x0: number, y0: number, x1: number, y1: number, w: number): this {
    const l = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = (-(y1 - y0) / l) * (w / 2);
    const ny = ((x1 - x0) / l) * (w / 2);
    return this.poly([x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny]);
  }

  /** A filled ellipse. */
  dot(cx: number, cy: number, r: number, ry = r): this {
    this.path.moveTo(cx + r, cy);
    arcTo(this.path, cx, cy, r, ry, 0, 360);
    this.path.closePath();
    return this;
  }

  /** A whole ring: centre-line radii rx, ry; tx thick at the sides, ty at top and bottom. */
  ring(cx: number, cy: number, rx: number, ry: number, tx: number, ty: number): this {
    const ox = rx + tx / 2;
    const oy = ry + ty / 2;
    const ix = rx - tx / 2;
    const iy = ry - ty / 2;
    this.path.moveTo(cx + ox, cy);
    arcTo(this.path, cx, cy, ox, oy, 0, 360);
    this.path.closePath();
    // the counter, the other way round
    this.path.moveTo(cx + ix, cy);
    arcTo(this.path, cx, cy, ix, iy, 360, 0);
    this.path.closePath();
    return this;
  }

  /** Part of a ring, from angle a0 round to a1 (degrees, counter-clockwise from 3 o'clock, a1 > a0), cut across its ends. */
  arc(cx: number, cy: number, rx: number, ry: number, tx: number, ty: number, a0: number, a1: number): this {
    const ox = rx + tx / 2;
    const oy = ry + ty / 2;
    const ix = rx - tx / 2;
    const iy = ry - ty / 2;
    const r0 = (a0 * Math.PI) / 180;
    const r1 = (a1 * Math.PI) / 180;
    this.path.moveTo(cx + ox * Math.cos(r0), cy + oy * Math.sin(r0));
    arcTo(this.path, cx, cy, ox, oy, a0, a1);
    this.path.lineTo(cx + ix * Math.cos(r1), cy + iy * Math.sin(r1));
    arcTo(this.path, cx, cy, ix, iy, a1, a0);
    this.path.closePath();
    return this;
  }

  /** Another pen's strokes, mirrored left to right about x = axis / 2 (for (, ), {, }). */
  static mirrored(src: Pen, width: number): Pen {
    const p = new Pen();
    // mirroring turns every contour round; drawing them all turned keeps the non-zero union intact
    p.path.append(src.path.transformed([-1, 0, 0, 1, width, 0]));
    return p;
  }
}

/** Append an elliptical arc as cubic Béziers (each at most 90°) from angle a0 to a1, degrees. */
function arcTo(path: Path, cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): void {
  const sweep = a1 - a0;
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / 90 - 1e-9));
  const step = ((sweep / n) * Math.PI) / 180;
  const k = (4 / 3) * Math.tan(step / 4);
  let t = (a0 * Math.PI) / 180;
  for (let i = 0; i < n; i++) {
    const t2 = t + step;
    const c1 = Math.cos(t);
    const s1 = Math.sin(t);
    const c2 = Math.cos(t2);
    const s2 = Math.sin(t2);
    path.curveTo(cx + rx * (c1 - k * s1), cy + ry * (s1 + k * c1), cx + rx * (c2 + k * s2), cy + ry * (s2 - k * c2), cx + rx * c2, cy + ry * s2);
    t = t2;
  }
}

// --- BENCH_SANS --------------------------------------------------------------------------------------

/** Stem (vertical) and bar (horizontal) thickness; rounds are a little heavier at the sides. */
const S = 88;
const B = 78;
const TX = 96;
const TY = 80;
const CAP = 700;
const XH = 500;
const ASC = 730;
const DSC = -210;

type Def = [advance: number, draw: (p: Pen) => void];

/** A bowl on the right of a stem: two bars and a half ring (B, D, P, R). */
function bowl(p: Pen, xs: number, yBot: number, yTop: number, xc: number, xOut: number): void {
  const ry = (yTop - yBot - B) / 2;
  const rx = xOut - xc - TX / 2;
  p.rect(xs, yTop - B, xc, yTop);
  p.rect(xs, yBot, xc, yBot + B);
  p.arc(xc, (yTop + yBot) / 2, rx, ry, TX, B, -90, 90);
}

/** An S from two stacked arcs meeting at the spine. */
function sShape(p: Pen, cx: number, yBot: number, yTop: number, spine: number, rxTop: number, rxBot: number, ty = TY, tx = TX): void {
  const cy1 = (yTop - ty / 2 + spine) / 2;
  const ry1 = yTop - ty / 2 - cy1;
  const cy2 = (spine + yBot + ty / 2) / 2;
  const ry2 = spine - cy2;
  p.arc(cx, cy1, rxTop, ry1, tx, ty, 12, 270);
  p.arc(cx, cy2, rxBot, ry2, tx, ty, 192, 450);
}

const DEFS: Record<string, Def> = {
  ' ': [270, () => {}],
  // --- capitals ---
  A: [660, (p) => p.diag(86, 0, 330, CAP, S).diag(574, 0, 330, CAP, S).rect(170, 200, 490, 278)],
  B: [610, (p) => {
    p.rect(80, 0, 80 + S, CAP);
    bowl(p, 80, 350, CAP, 320, 515);
    bowl(p, 80, 0, 350 + B, 330, 550);
  }],
  C: [680, (p) => p.arc(375, 350, 272, 320, TX, TY, 48, 312)],
  D: [690, (p) => {
    p.rect(80, 0, 80 + S, CAP);
    bowl(p, 80, 0, CAP, 300, 625);
  }],
  E: [570, (p) => p.rect(80, 0, 80 + S, CAP).rect(80, CAP - B, 510, CAP).rect(80, 315, 470, 315 + B).rect(80, 0, 520, B)],
  F: [540, (p) => p.rect(80, 0, 80 + S, CAP).rect(80, CAP - B, 500, CAP).rect(80, 315, 460, 315 + B)],
  G: [740, (p) => p.arc(380, 350, 270, 320, TX, TY, 40, 360).rect(400, 300, 698, 300 + B)],
  H: [700, (p) => p.rect(80, 0, 80 + S, CAP).rect(532, 0, 532 + S, CAP).rect(80, 315, 620, 315 + B)],
  I: [250, (p) => p.rect(81, 0, 81 + S, CAP)],
  J: [490, (p) => p.rect(332, 230, 332 + S, CAP).arc(226, 230, 150, 200, S, TY, 200, 360)],
  K: [630, (p) => p.rect(80, 0, 80 + S, CAP).diag(150, 230, 580, CAP, S).diag(600, 0, 290, 420, S)],
  L: [530, (p) => p.rect(80, 0, 80 + S, CAP).rect(80, 0, 500, B)],
  M: [820, (p) => p.rect(80, 0, 80 + S, CAP).rect(652, 0, 652 + S, CAP).diag(410, 0, 124, CAP, S).diag(410, 0, 696, CAP, S)],
  N: [700, (p) => p.rect(80, 0, 80 + S, CAP).rect(532, 0, 532 + S, CAP).diag(576, 0, 124, CAP, S)],
  O: [760, (p) => p.ring(380, 350, 272, 320, TX, TY)],
  P: [590, (p) => {
    p.rect(80, 0, 80 + S, CAP);
    bowl(p, 80, 300, CAP, 310, 545);
  }],
  Q: [760, (p) => p.ring(380, 350, 272, 320, TX, TY).line(450, 150, 680, -60, S)],
  R: [610, (p) => {
    p.rect(80, 0, 80 + S, CAP);
    bowl(p, 80, 320, CAP, 310, 540);
    p.diag(560, 0, 320, 360, S);
  }],
  S: [600, (p) => sShape(p, 300, -10, 710, 370, 180, 200)],
  T: [620, (p) => p.rect(40, CAP - B, 580, CAP).rect(266, 0, 266 + S, CAP)],
  U: [700, (p) => p.rect(80, 230, 80 + S, CAP).rect(532, 230, 532 + S, CAP).arc(350, 230, 226, 200, S, TY, 180, 360)],
  V: [660, (p) => p.diag(330, 0, 86, CAP, S).diag(330, 0, 574, CAP, S)],
  W: [940, (p) => p.diag(250, 0, 70, CAP, S).diag(250, 0, 470, CAP, S).diag(690, 0, 470, CAP, S).diag(690, 0, 870, CAP, S)],
  X: [650, (p) => p.diag(90, 0, 560, CAP, S).diag(560, 0, 90, CAP, S)],
  Y: [640, (p) => p.diag(320, 330, 80, CAP, S).diag(320, 330, 560, CAP, S).rect(276, 0, 276 + S, 360)],
  Z: [610, (p) => p.rect(70, CAP - B, 540, CAP).rect(60, 0, 560, B).diag(95, 60, 505, 640, S)],
  // --- small letters ---
  a: [560, (p) => p.ring(265, 250, 168, 220, TX, TY).rect(389, 0, 389 + S, XH)],
  b: [560, (p) => p.rect(70, 0, 70 + S, ASC).ring(298, 250, 168, 220, TX, TY)],
  c: [510, (p) => p.arc(280, 250, 196, 220, TX, TY, 45, 315)],
  d: [560, (p) => p.ring(262, 250, 168, 220, TX, TY).rect(386, 0, 386 + S, ASC)],
  e: [550, (p) => p.arc(275, 250, 200, 220, TX, TY, 0, 325).rect(40, 212, 523, 290)],
  f: [350, (p) => p.rect(110, 0, 110 + S, 590).arc(274, 590, 120, 100, S, TY, 40, 180).rect(40, 422, 320, XH)],
  g: [560, (p) => p.ring(262, 260, 168, 210, TX, TY).rect(386, -40, 386 + S, XH).arc(250, -40, 180, 130, S, TY, 200, 360)],
  h: [570, (p) => p.rect(70, 0, 70 + S, ASC).arc(284, 300, 170, 170, S, TY, 0, 180).rect(410, 0, 410 + S, 300)],
  i: [250, (p) => p.rect(81, 0, 81 + S, XH).dot(125, 650, 55)],
  j: [270, (p) => p.rect(101, -100, 101 + S, XH).arc(55, -100, 90, 70, S, TY, 250, 360).dot(145, 650, 55)],
  k: [520, (p) => p.rect(70, 0, 70 + S, ASC).diag(150, 160, 460, XH, S).diag(480, 0, 260, 300, S)],
  l: [250, (p) => p.rect(81, 0, 81 + S, ASC)],
  m: [760, (p) => p.rect(70, 0, 70 + S, XH).arc(244, 300, 130, 170, S, TY, 0, 180).rect(330, 0, 330 + S, 300).arc(504, 300, 130, 170, S, TY, 0, 180).rect(590, 0, 590 + S, 300)],
  n: [570, (p) => p.rect(70, 0, 70 + S, XH).arc(284, 300, 170, 170, S, TY, 0, 180).rect(410, 0, 410 + S, 300)],
  o: [560, (p) => p.ring(280, 250, 180, 220, TX, TY)],
  p: [560, (p) => p.rect(70, DSC, 70 + S, XH).ring(298, 250, 168, 220, TX, TY)],
  q: [560, (p) => p.ring(262, 250, 168, 220, TX, TY).rect(386, DSC, 386 + S, XH)],
  r: [360, (p) => p.rect(70, 0, 70 + S, XH).arc(284, 300, 170, 170, S, TY, 70, 180)],
  s: [470, (p) => sShape(p, 235, -10, 510, 265, 140, 155, 76, 90)],
  t: [360, (p) => p.rect(120, 0, 120 + S, 640).rect(40, 422, 320, XH)],
  u: [570, (p) => p.rect(70, 200, 70 + S, XH).rect(410, 0, 410 + S, XH).arc(284, 200, 170, 170, S, TY, 180, 360)],
  v: [520, (p) => p.diag(260, 0, 80, XH, S).diag(260, 0, 440, XH, S)],
  w: [760, (p) => p.diag(205, 0, 65, XH, S).diag(205, 0, 380, XH, S).diag(555, 0, 380, XH, S).diag(555, 0, 695, XH, S)],
  x: [520, (p) => p.diag(85, 0, 435, XH, S).diag(435, 0, 85, XH, S)],
  y: [530, (p) => p.diag(270, 0, 85, XH, S).diag(165, DSC, 450, XH, S)],
  z: [500, (p) => p.rect(60, XH - B, 440, XH).rect(55, 0, 455, B).diag(95, 55, 410, 445, S)],
  // --- figures ---
  '0': [580, (p) => p.ring(290, 350, 180, 320, TX, TY)],
  '1': [580, (p) => p.rect(300, 0, 300 + S, CAP).line(344, 680, 170, 560, 80)],
  '2': [580, (p) => p.arc(285, 505, 175, 155, TX, TY, -30, 165).line(437, 427, 110, 60, S).rect(80, 0, 510, B)],
  '3': [580, (p) => p.arc(285, 527, 160, 133, TX, TY, 270, 510).arc(285, 210, 185, 184, TX, TY, 210, 450)],
  '4': [580, (p) => p.diag(70, 180, 400, CAP, S).rect(50, 160, 540, 160 + B).rect(380, 0, 380 + S, CAP)],
  '5': [580, (p) => p.rect(150, CAP - B, 500, CAP).rect(150, 360, 150 + S, CAP).arc(290, 225, 190, 195, TX, TY, 215, 505)],
  '6': [580, (p) => p.ring(290, 235, 185, 205, TX, TY).diag(130, 290, 360, CAP, S)],
  '7': [580, (p) => p.rect(70, CAP - B, 520, CAP).diag(190, 0, 480, 650, S)],
  '8': [580, (p) => p.ring(290, 205, 190, 175, TX, TY).ring(290, 530, 160, 140, TX, TY)],
  '9': [580, (p) => p.ring(290, 470, 185, 200, TX, TY).diag(220, 0, 450, 410, S)],
  // --- punctuation ---
  '.': [270, (p) => p.dot(135, 58, 58)],
  ',': [270, (p) => p.dot(135, 58, 58).line(172, 50, 100, -120, 56)],
  ':': [270, (p) => p.dot(135, 58, 58).dot(135, 442, 58)],
  ';': [270, (p) => p.dot(135, 58, 58).line(172, 50, 100, -120, 56).dot(135, 442, 58)],
  '!': [290, (p) => p.rect(101, 220, 101 + S, CAP).dot(145, 58, 58)],
  '?': [520, (p) => p.arc(260, 525, 165, 135, TX, TY, 270, 520).rect(216, 220, 216 + S, 400).dot(260, 58, 58)],
  "'": [275, (p) => p.rect(100, 470, 175, ASC)],
  '"': [400, (p) => p.rect(90, 470, 165, ASC).rect(235, 470, 310, ASC)],
  '-': [420, (p) => p.rect(60, 250, 360, 330)],
  '(': [340, (p) => p.arc(370, 280, 260, 470, 84, 84, 128, 232)],
  ')': [340, (p) => p.arc(-30, 280, 260, 470, 84, 84, -52, 52)],
  '/': [420, (p) => p.diag(40, -100, 380, ASC, 80)],
  '\\': [420, (p) => p.diag(380, -100, 40, ASC, 80)],
  '&': [680, (p) => p.ring(240, 555, 105, 120, 86, 76).arc(265, 215, 185, 195, TX, TY, 125, 390).diag(600, 0, 300, 470, S)],
  '@': [900, (p) => p.ring(450, 300, 125, 150, 80, 70).rect(535, 150, 605, 440).arc(450, 300, 360, 370, 80, 70, -30, 300)],
  '#': [660, (p) => p.diag(170, 0, 260, CAP, 74).diag(390, 0, 480, CAP, 74).rect(70, 210, 590, 284).rect(90, 416, 610, 490)],
  $: [600, (p) => {
    sShape(p, 300, -10, 710, 370, 180, 200);
    p.rect(266, -90, 334, 790);
  }],
  '%': [740, (p) => p.ring(180, 560, 92, 115, 70, 60).ring(560, 140, 92, 115, 70, 60).diag(130, 0, 610, CAP, 74)],
  '*': [520, (p) => p.line(260, 430, 260, 690, 64).line(147, 495, 373, 625, 64).line(147, 625, 373, 495, 64)],
  '+': [580, (p) => p.rect(60, 290, 520, 290 + B).rect(251, 100, 251 + B, 558)],
  '=': [580, (p) => p.rect(70, 190, 510, 264).rect(70, 394, 510, 468)],
  '<': [580, (p) => p.line(490, 600, 95, 330, 76).line(95, 330, 490, 60, 76).dot(100, 330, 38)],
  '>': [580, (p) => p.line(90, 600, 485, 330, 76).line(485, 330, 90, 60, 76).dot(480, 330, 38)],
  '[': [340, (p) => p.rect(100, -120, 180, 760).rect(100, 682, 300, 760).rect(100, -120, 300, -42)],
  ']': [340, (p) => p.rect(160, -120, 240, 760).rect(40, 682, 240, 760).rect(40, -120, 240, -42)],
  '^': [540, (p) => p.diag(90, 380, 270, CAP, 74).diag(450, 380, 270, CAP, 74)],
  _: [520, (p) => p.rect(0, -150, 520, -80)],
  '`': [360, (p) => p.line(130, 740, 230, 600, 70)],
  '{': [380, (p) => p.rect(152, 360, 228, 620).arc(320, 620, 130, 110, 76, 76, 90, 180).rect(152, 0, 228, 260).arc(320, 0, 130, 110, 76, 76, 180, 270).line(190, 360, 90, 310, 70).line(90, 310, 190, 260, 70)],
  '|': [520, (p) => p.rect(225, -150, 295, 760)],
  '~': [540, (p) => p.arc(170, 300, 100, 80, 70, 64, 0, 180).arc(370, 300, 100, 80, 70, 64, 180, 360)],
};

function build(): OutlineFont {
  const glyphs = new Map<string, OutlineGlyph>();
  for (const [ch, [advance, draw]] of Object.entries(DEFS)) {
    const p = new Pen();
    draw(p);
    glyphs.set(ch, { char: ch, advance, path: p.path });
  }
  // the closing brace is the opening one, mirrored
  const open = DEFS['{'];
  const op = new Pen();
  open[1](op);
  glyphs.set('}', { char: '}', advance: open[0], path: Pen.mirrored(op, open[0]).path });
  const nd = new Pen();
  nd.rect(60, 0, 440, CAP);
  // the box's inside, the other way round
  nd.path.moveTo(120, 60).lineTo(120, CAP - 60).lineTo(380, CAP - 60).lineTo(380, 60).closePath();
  return {
    name: 'BenchSans',
    unitsPerEm: 1000,
    ascent: ASC,
    descent: DSC,
    capHeight: CAP,
    xHeight: XH,
    glyphs,
    notdef: { char: '', advance: 500, path: nd.path },
  };
}

/** This bench's own outline face: a geometric sans, made by program from strokes. */
export const BENCH_SANS: OutlineFont = build();
