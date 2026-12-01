/**
 * The bit grid beside the screen: screen memory as bits, live.
 *
 *   left    the whole bit map (each dot a bit), with the last BITBLT that
 *           wrote to the screen outlined: its source in amber, its destination
 *           in green, and, while it runs, the band of scan lines copied so far
 *   right   a magnified piece of memory: three words across (48 bits) by 30
 *           scan lines, each bit a square, the words' boundaries drawn, each
 *           line's three words in octal; it follows the BITBLT's destination
 *           corner (or the cursor when nothing is moving)
 *   below   that BITBLT's table: what it is, FUNCTION, the rectangles, words
 *           a line, lines, cycles, and how far it has got
 * Canvas only, from the model's state; no DOM besides the canvas.
 */
import type { Bitmap, Rect } from '../../parts/glyphs/bitmap';
import type { I4Model } from './model';
import type { BltRecord } from './screen';

export const BITS_W = 1200;
export const BITS_H = 1000;

const INK = '#1b1a17';
const PAPER = '#efe9da';
const BG = '#14181c';
const FG = '#e8e4d8';
const DIM = '#9aa3a8';
const SRC = '#ffb347';
const DST = '#7ee081';

let overview: HTMLCanvasElement | null = null;
let overviewData: ImageData | null = null;

/** The whole bit map into an offscreen canvas, one pixel a dot. */
function paintOverview(b: Bitmap): HTMLCanvasElement {
  if (!overview || overview.width !== b.width || overview.height !== b.height) {
    overview = document.createElement('canvas');
    overview.width = b.width;
    overview.height = b.height;
    overviewData = null;
  }
  const c = overview.getContext('2d')!;
  overviewData ??= c.createImageData(b.width, b.height);
  const d = overviewData.data;
  const on = [0x1b, 0x1a, 0x17];
  const off = [0xef, 0xe9, 0xda];
  let i = 0;
  for (let y = 0; y < b.height; y++) {
    const row = y * b.rowWords;
    for (let x = 0; x < b.width; x++) {
      const v = (b.words[row + (x >> 4)] >> (15 - (x & 15))) & 1;
      const col = v ? on : off;
      d[i] = col[0];
      d[i + 1] = col[1];
      d[i + 2] = col[2];
      d[i + 3] = 255;
      i += 4;
    }
  }
  c.putImageData(overviewData, 0, 0);
  return overview;
}

export interface BitsView {
  /** The magnified piece's top-left (dot, scan line): it follows what is happening. */
  zoom: { x: number; y: number };
}

/** Choose where the magnified piece looks: the corner of the BITBLT's destination, word-aligned, or near the cursor. */
export function zoomFor(m: I4Model, r: BltRecord | null): { x: number; y: number } {
  const W = m.screen.memory.width;
  const H = m.screen.memory.height;
  const at = r ? { x: r.dst.x, y: r.dst.y } : { x: m.screen.cursor.x, y: m.screen.cursor.y };
  const x = Math.max(0, Math.min(Math.floor((W - 1) / 16) * 16 - 32, Math.floor(at.x / 16) * 16 - 16));
  const y = Math.max(0, Math.min(H - 30, at.y - 6));
  return { x, y };
}

export function drawBits(ctx: CanvasRenderingContext2D, m: I4Model, opts: { inside: boolean }): void {
  const mem = m.screen.memory;
  const W = mem.width;
  const H = mem.height;
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, BITS_W, BITS_H);
  // ---- the heading -----------------------------------------------------------------------------------------
  ctx.fillStyle = FG;
  ctx.font = '600 34px system-ui, sans-serif';
  ctx.fillText('Screen memory', 28, 48);
  ctx.font = '22px system-ui, sans-serif';
  ctx.fillStyle = DIM;
  const words = mem.words.length;
  ctx.fillText(
    m.version === 'v1'
      ? `${W} × ${H} dots · ${mem.rowWords} words a scan line · ${words.toLocaleString('en-US')} words of the Alto’s 65,536`
      : `${W} × ${H} dots · ${mem.rowWords} words a scan line · ${words.toLocaleString('en-US')} words (about 100 KB)`,
    28,
    82,
  );

  // ---- the last BITBLT to the screen ---------------------------------------------------------------------------
  const shown = m.screen.showing();
  const running = shown?.running ? m.screen.running : null;
  const r: BltRecord | null = shown?.rec ?? null;
  const band = running ? running.blt.doneRows() : null;

  // ---- left: the whole bit map ----------------------------------------------------------------------------------
  const boxW = 470;
  const boxH = 700;
  const scale = Math.min(boxW / W, boxH / H);
  const ox = 28;
  const oy = 110;
  const pw = Math.round(W * scale);
  const ph = Math.round(H * scale);
  const img = paintOverview(mem);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, ox, oy, pw, ph);
  ctx.strokeStyle = '#4b5258';
  ctx.lineWidth = 2;
  ctx.strokeRect(ox - 1, oy - 1, pw + 2, ph + 2);
  const toBox = (rr: Rect) => ({ x: ox + rr.x * scale, y: oy + rr.y * scale, w: rr.w * scale, h: rr.h * scale });
  if (r) {
    if (r.src && r.from === 'screen') {
      const s = toBox(r.src);
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = SRC;
      ctx.lineWidth = 3;
      ctx.strokeRect(s.x, s.y, s.w, s.h);
      ctx.setLineDash([]);
    }
    const d = toBox(r.dst);
    if (band) {
      ctx.fillStyle = 'rgba(126,224,129,0.35)';
      ctx.fillRect(d.x, oy + band.from * scale, d.w, (band.to - band.from) * scale);
    }
    ctx.strokeStyle = DST;
    ctx.lineWidth = 3;
    ctx.strokeRect(d.x, d.y, d.w, d.h);
  }
  // where the magnified piece is
  const z = zoomFor(m, r);
  const ZW = 48;
  const ZH = 30;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.strokeRect(ox + z.x * scale, oy + z.y * scale, ZW * scale, ZH * scale);
  ctx.fillStyle = DIM;
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillText('the whole screen, each dot a bit', ox, oy + ph + 28);

  // ---- right: the bits ------------------------------------------------------------------------------------------
  const cell = 12;
  const gx = 610;
  const gy = 130;
  ctx.fillStyle = DIM;
  ctx.font = '19px ui-monospace, Consolas, monospace';
  const wordAt = (x: number, y: number) => y * mem.rowWords + (x >> 4);
  ctx.fillText(`dots ${z.x}–${z.x + ZW - 1}: words ${z.x >> 4}–${(z.x >> 4) + 2} of each line`, gx - 70, gy - 16);
  for (let j = 0; j < ZH; j++) {
    const y = z.y + j;
    const inBand = band && y >= band.from && y < band.to && r && y >= r.dst.y && y < r.dst.y + r.dst.h;
    for (let i = 0; i < ZW; i++) {
      const x = z.x + i;
      const v = x < W && y < H ? mem.get(x, y) : 0;
      const inDst = r && x >= r.dst.x && x < r.dst.x + r.dst.w && y >= r.dst.y && y < r.dst.y + r.dst.h;
      ctx.fillStyle = v ? INK : PAPER;
      ctx.fillRect(gx + i * cell, gy + j * cell, cell - 1, cell - 1);
      if (inDst) {
        ctx.fillStyle = inBand ? 'rgba(126,224,129,0.55)' : 'rgba(126,224,129,0.22)';
        ctx.fillRect(gx + i * cell, gy + j * cell, cell - 1, cell - 1);
      }
    }
    // the line's number and its three words in octal
    ctx.fillStyle = y === r?.dst.y ? DST : DIM;
    ctx.font = '15px ui-monospace, Consolas, monospace';
    ctx.fillText(String(y).padStart(3, ' '), gx - 46, gy + j * cell + 11);
    if (j % 2 === 0 || ZH <= 16) {
      const ws = [0, 1, 2].map((k) => {
        const idx = wordAt(z.x + k * 16, y);
        return idx < mem.words.length ? mem.words[idx].toString(8).padStart(6, '0') : '      ';
      });
      ctx.fillStyle = DIM;
      ctx.fillText(ws.join(' '), gx + ZW * cell + 12, gy + j * cell + 11);
    }
  }
  // word boundaries
  ctx.strokeStyle = '#d24b3a';
  ctx.lineWidth = 2;
  for (let k = 0; k <= 3; k++) {
    const x = gx + k * 16 * cell - 0.5;
    ctx.beginPath();
    ctx.moveTo(x, gy - 4);
    ctx.lineTo(x, gy + ZH * cell + 4);
    ctx.stroke();
  }
  // the source rectangle's edge, where it falls in the piece
  if (r?.src && r.from === 'screen') {
    ctx.strokeStyle = SRC;
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    const sx = gx + (r.src.x - z.x) * cell;
    const sy = gy + (r.src.y - z.y) * cell;
    ctx.save();
    ctx.beginPath();
    ctx.rect(gx, gy, ZW * cell, ZH * cell);
    ctx.clip();
    ctx.strokeRect(sx, sy, r.src.w * cell, r.src.h * cell);
    ctx.restore();
    ctx.setLineDash([]);
  }

  // ---- below: the BITBLT ------------------------------------------------------------------------------------------
  const ty = 860;
  ctx.fillStyle = FG;
  ctx.font = '600 24px system-ui, sans-serif';
  if (!r) {
    ctx.fillText('No BITBLT has written to the screen yet.', 28, ty);
  } else {
    const state = running ? `running: ${Math.round((m.screen.progress() ?? 0) * 100)}% of its lines` : 'done';
    ctx.fillText(`BITBLT #${r.n}: ${r.label} (${state})`, 28, ty);
    ctx.font = '21px ui-monospace, Consolas, monospace';
    ctx.fillStyle = DIM;
    const fn = `FUNCTION ${r.fn.toString(8).padStart(2, '0')}: ${r.operation}, ${r.sourceType}`;
    const rects = r.src ? `from ${r.src.x},${r.src.y} to ${r.dst.x},${r.dst.y}` : `at ${r.dst.x},${r.dst.y}`;
    ctx.fillText(`${fn} · ${rects} · ${r.dst.w} × ${r.dst.h} dots`, 28, ty + 36);
    ctx.fillText(
      `${r.wordsPerLine} words a line × ${r.lines} lines = ${(r.wordsPerLine * r.lines).toLocaleString('en-US')} words · ${r.cycles.toLocaleString('en-US')} cycles · ${(r.dur / 1000).toFixed(2)} ms · ${r.order.vertical === 'up' ? 'bottom line first' : 'top line first'}`,
      28,
      ty + 70,
    );
  }
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillStyle = SRC;
  ctx.fillText('▭ source', 610, gy + ZH * cell + 40);
  ctx.fillStyle = DST;
  ctx.fillText('▭ destination', 720, gy + ZH * cell + 40);
  ctx.fillStyle = '#d24b3a';
  ctx.fillText('| a 16-bit word', 870, gy + ZH * cell + 40);
  if (opts.inside) {
    ctx.fillStyle = DIM;
    ctx.fillText('Slow the clock to watch the copied band grow, a scan line at a time.', 610, gy + ZH * cell + 72);
  }
}
