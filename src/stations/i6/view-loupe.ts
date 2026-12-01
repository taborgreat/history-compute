/**
 * One letter, magnified, at each stage (spec: "one letter magnified at each
 * stage"): the character ROM's 8 × 10 grid and the cell it lights on the
 * screen; the bitmap font's pictures at 12 and 24 point and the 24-point ones
 * stretched to 48; and the outline at 48 dots to the em, with the dot centres
 * its fill tests. The bitmap and outline panels are drawn at the same scale,
 * so the stretched 48-point bitmap and the filled 48-point outline can be
 * compared dot for dot. Inside, each stage animates from the model's clock.
 */
import { Bitmap } from '../../parts/glyphs/bitmap';
import { benchBitmapFamily, bitmapGlyphPicture, chooseBitmapFont } from '../../parts/glyphs/bitmapfont';
import { BENCH_SANS, glyphMatrix, outlineGlyph } from '../../parts/glyphs/outline';
import { fillPath } from '../../parts/glyphs/raster';
import { BENCH_ROM, romAddress, romByte, romCodeFor, videoDots } from '../../parts/glyphs/rom';
import { paintDotGrid, paintOutline } from '../../parts/glyphs/view';
import type { I6Version } from './common';

export const LOUPE_W = 1650;
export const LOUPE_H = 600;

export interface LoupeState {
  ch: string;
  version: I6Version;
  inside: boolean;
  /** v1: the ROM row being read now, or null. */
  romRow: number | null;
  stretch: boolean;
  /** v2: how much of the last letter's BitBLT is done (0–1), and at what size, or null. */
  blit: { progress: number; size: number } | null;
  /** v3: how far the fill of a letter has got (0–1), or null. */
  fill: number | null;
}

const INK = '#1d1a16';
const DIM = 'rgba(29,26,22,0.45)';
const PAPER = '#f3eee2';
const ACCENT = '#c2410c';

export function drawLoupe(ctx: CanvasRenderingContext2D, s: LoupeState): void {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, LOUPE_W, LOUPE_H);
  ctx.fillStyle = INK;
  ctx.font = '600 40px Georgia, serif';
  ctx.fillText(`One letter, three ways: “${s.ch}”`, 24, 50);
  const panels: [I6Version, number, number][] = [
    ['v1', 14, 430],
    ['v2', 456, 590],
    ['v3', 1058, 580],
  ];
  for (const [v, x, w] of panels) {
    const active = v === s.version;
    ctx.globalAlpha = active ? 1 : 0.42;
    ctx.strokeStyle = active ? ACCENT : 'rgba(0,0,0,0.25)';
    ctx.lineWidth = active ? 5 : 2;
    ctx.strokeRect(x, 68, w, LOUPE_H - 80);
    if (v === 'v1') romPanel(ctx, s, x, w);
    else if (v === 'v2') bitmapPanel(ctx, s, x, w);
    else outlinePanel(ctx, s, x, w);
    ctx.globalAlpha = 1;
  }
}

function heading(ctx: CanvasRenderingContext2D, x: number, title: string, sub: string): void {
  ctx.fillStyle = INK;
  ctx.font = '600 30px system-ui, sans-serif';
  ctx.fillText(title, x + 16, 106);
  ctx.font = '21px system-ui, sans-serif';
  ctx.fillStyle = DIM;
  ctx.fillText(sub, x + 16, 136);
}

function romPanel(ctx: CanvasRenderingContext2D, s: LoupeState, x: number, _w: number): void {
  const code = romCodeFor(s.ch) ?? 0x3f;
  heading(ctx, x, '1 · Character ROM', `code 0x${code.toString(16).toUpperCase()} → ROM 0x${romAddress(code, 0).toString(16).toUpperCase()}–0x${romAddress(code, 9).toString(16).toUpperCase()}`);
  const cell = 24;
  const gx = x + 20;
  const gy = 156;
  paintDotGrid(ctx, 8, 10, (c, r) => (romByte(BENCH_ROM, code, r) >> (7 - c)) & 1, { x: gx, y: gy, cell, round: true, on: INK, off: 'rgba(0,0,0,0.1)', highlightRow: s.romRow, grid: null });
  ctx.fillStyle = DIM;
  ctx.font = '19px ui-monospace, monospace';
  for (let r = 0; r < 10; r++) ctx.fillText(romByte(BENCH_ROM, code, r).toString(2).padStart(8, '0'), gx + 8 * cell + 8, gy + r * cell + 18);
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillText('in the ROM: 8 × 10', gx, gy + 10 * cell + 30);
  // the cell it lights on the screen: dots stretched, scans 2½ times as tall as a dot is wide
  const sx = x + 296;
  const dw = 12;
  const dh = 27;
  for (let r = 0; r < 10; r++) {
    const dots = videoDots(romByte(BENCH_ROM, code, r), { stretch: s.stretch });
    if (s.romRow === r) {
      ctx.fillStyle = 'rgba(255,200,97,0.35)';
      ctx.fillRect(sx - 3, gy + r * dh * 0.84, 10 * dw + 6, dh * 0.84);
    }
    dots.forEach((d, i) => {
      ctx.fillStyle = d ? '#2b6e3c' : 'rgba(0,0,0,0.07)';
      ctx.fillRect(sx + i * dw, gy + r * dh * 0.84 + 3, dw - 1, dh * 0.84 - 8);
    });
  }
  ctx.fillStyle = DIM;
  ctx.fillText('on the screen', sx, gy + 10 * dh * 0.84 + 30);
}

function bitmapPanel(ctx: CanvasRenderingContext2D, s: LoupeState, x: number, _w: number): void {
  heading(ctx, x, '2 · Bitmap font', 'a picture for each size; a size with no pictures is stretched');
  const fam = benchBitmapFamily();
  const dot = 7;
  const base = 470;
  let px = x + 24;
  for (const size of [12, 24, 48]) {
    const choice = chooseBitmapFont(fam, size);
    const g = bitmapGlyphPicture(choice, s.ch);
    const top = base - g.ascent * dot;
    const blitting = s.blit && s.blit.size === size ? s.blit.progress : null;
    paintDotGrid(ctx, g.picture.width, g.picture.height, (c, r) => g.picture.get(c, r), {
      x: px,
      y: top,
      cell: dot,
      on: INK,
      off: 'rgba(0,0,0,0.05)',
      grid: null,
      highlightRow: blitting !== null ? Math.min(g.picture.height - 1, Math.floor(blitting * g.picture.height)) : null,
    });
    ctx.fillStyle = choice.scale === 1 ? DIM : ACCENT;
    ctx.font = '21px system-ui, sans-serif';
    ctx.fillText(`${size} pt`, px, base + 62);
    ctx.fillText(choice.scale === 1 ? 'its own picture' : `24 pt ×${choice.scale}`, px, base + 88);
    px += Math.max(g.picture.width * dot, 110) + 34;
  }
  // the baseline
  ctx.strokeStyle = 'rgba(194,65,12,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 10, base + 0.5);
  ctx.lineTo(x + 580, base + 0.5);
  ctx.stroke();
}

function outlinePanel(ctx: CanvasRenderingContext2D, s: LoupeState, x: number, _w: number): void {
  heading(ctx, x, '3 · Outline (PostScript)', 'curves, filled at any size: here 48 dots to the em');
  const size = 48;
  const dot = 7;
  const base = 470;
  const g = outlineGlyph(BENCH_SANS, s.ch);
  const cols = Math.ceil((g.advance * size) / 1000) + 4;
  const rows = Math.ceil(size * 1.05);
  const ascent = Math.ceil(size * 0.8);
  const ox = x + 30;
  const top = base - ascent * dot;
  const pic = new Bitmap(cols, rows);
  fillPath(pic, g.path, { matrix: glyphMatrix(BENCH_SANS, size, 2, ascent) });
  // how far the fill has got (rows decided), when it is running
  const doneRows = s.fill === null ? rows : Math.floor(s.fill * rows);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const cx = ox + c * dot;
      const cy = top + r * dot;
      if (r < doneRows) {
        if (pic.get(c, r)) {
          ctx.fillStyle = INK;
          ctx.fillRect(cx, cy, dot, dot);
        } else {
          ctx.fillStyle = 'rgba(0,0,0,0.12)';
          ctx.fillRect(cx + dot / 2 - 0.5, cy + dot / 2 - 0.5, 1.2, 1.2);
        }
      } else if (r === doneRows) {
        ctx.fillStyle = 'rgba(255,200,97,0.5)';
        ctx.fillRect(cx, cy, dot, dot);
      }
    }
  // the outline itself, scaled to the panel
  const p = g.path.transformed(glyphMatrix(BENCH_SANS, size * dot, ox + 2 * dot, base));
  paintOutline(ctx, p, { stroke: ACCENT, width: 2.2, controls: s.inside });
  ctx.fillStyle = DIM;
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillText(s.inside ? 'squares: the curve’s points · circles: its control points' : 'a dot is set where its centre falls inside', ox, base + 88);
}
