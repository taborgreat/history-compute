/**
 * The glyphs part's faces for views: canvas drawing of bit arrays (screens,
 * pages, a font's strike), magnified dot grids (a ROM's 8 × 10 grid, a
 * bitmap letter), and outlines with their Bézier control points and the
 * pixel centres a fill tests. For any station's surfaces (stage.surface) and
 * Inside views. DOM only (canvas 2D), no three.js.
 */
import type { Bitmap, Rect } from './bitmap';
import type { Path } from './path';

let scratch: HTMLCanvasElement | null = null;

/**
 * Draw a bit array (or a rectangle of it) onto a canvas, each dot `scale`
 * canvas pixels across (`scaleY` down), crisp. `on` and `off` are CSS colours;
 * off null leaves the background.
 */
export function paintBitmap(
  ctx: CanvasRenderingContext2D,
  b: Bitmap,
  o: { x?: number; y?: number; scale?: number; scaleY?: number; on?: string; off?: string | null; src?: Rect } = {},
): void {
  const src = o.src ?? { x: 0, y: 0, w: b.width, h: b.height };
  if (src.w <= 0 || src.h <= 0) return;
  scratch ??= document.createElement('canvas');
  scratch.width = src.w;
  scratch.height = src.h;
  const sctx = scratch.getContext('2d')!;
  const img = sctx.createImageData(src.w, src.h);
  const on = rgba(o.on ?? '#000');
  const off = o.off === null ? [0, 0, 0, 0] : rgba(o.off ?? '#fff');
  const d = img.data;
  for (let y = 0; y < src.h; y++)
    for (let x = 0; x < src.w; x++) {
      const c = b.get(src.x + x, src.y + y) ? on : off;
      const i = (y * src.w + x) * 4;
      d[i] = c[0];
      d[i + 1] = c[1];
      d[i + 2] = c[2];
      d[i + 3] = c[3];
    }
  sctx.putImageData(img, 0, 0);
  const s = o.scale ?? 1;
  const sy = o.scaleY ?? s;
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(scratch, o.x ?? 0, o.y ?? 0, src.w * s, src.h * sy);
  ctx.imageSmoothingEnabled = smooth;
}

/**
 * Draw a bit array scaled DOWN with each canvas pixel the average of the dots
 * under it (a printed page seen at less than its resolution).
 */
export function paintBitmapReduced(ctx: CanvasRenderingContext2D, b: Bitmap, factor: number, o: { x?: number; y?: number; ink?: [number, number, number]; paper?: [number, number, number] } = {}): void {
  const w = Math.ceil(b.width / factor);
  const h = Math.ceil(b.height / factor);
  const img = ctx.createImageData(w, h);
  const ink = o.ink ?? [20, 18, 16];
  const paper = o.paper ?? [244, 240, 228];
  const d = img.data;
  // most of a page is blank: walk its words, and only count where there is ink
  for (let i = 0; i < w * h; i++) {
    d[i * 4] = paper[0];
    d[i * 4 + 1] = paper[1];
    d[i * 4 + 2] = paper[2];
    d[i * 4 + 3] = 255;
  }
  const counts = new Float32Array(w * h);
  for (let y = 0; y < b.height; y++) {
    const row = y * b.rowWords;
    for (let c = 0; c < b.rowWords; c++) {
      const word = b.words[row + c];
      if (!word) continue;
      for (let k = 0; k < 16; k++) if (word & (0x8000 >> k)) counts[Math.floor(y / factor) * w + Math.floor((c * 16 + k) / factor)]++;
    }
  }
  const full = factor * factor;
  for (let i = 0; i < w * h; i++) {
    if (!counts[i]) continue;
    const a = Math.min(1, counts[i] / full);
    d[i * 4] = paper[0] + (ink[0] - paper[0]) * a;
    d[i * 4 + 1] = paper[1] + (ink[1] - paper[1]) * a;
    d[i * 4 + 2] = paper[2] + (ink[2] - paper[2]) * a;
  }
  ctx.putImageData(img, o.x ?? 0, o.y ?? 0);
}

/**
 * A magnified grid of dots: `get(col, row)` 0/1 for cols × rows cells of
 * `cell` pixels, drawn as round lamps (a ROM, a CRT) or square dots (memory).
 * A highlighted row gets a band behind it.
 */
export function paintDotGrid(
  ctx: CanvasRenderingContext2D,
  cols: number,
  rows: number,
  get: (c: number, r: number) => number,
  o: { x: number; y: number; cell: number; on?: string; off?: string; grid?: string | null; round?: boolean; highlightRow?: number | null; band?: string; highlightCol?: number | null },
): void {
  const { x, y, cell } = o;
  if (o.highlightRow !== null && o.highlightRow !== undefined) {
    ctx.fillStyle = o.band ?? 'rgba(255,200,97,0.28)';
    ctx.fillRect(x - 2, y + o.highlightRow * cell, cols * cell + 4, cell);
  }
  if (o.highlightCol !== null && o.highlightCol !== undefined) {
    ctx.fillStyle = o.band ?? 'rgba(255,200,97,0.28)';
    ctx.fillRect(x + o.highlightCol * cell, y - 2, cell, rows * cell + 4);
  }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const v = get(c, r);
      ctx.fillStyle = v ? (o.on ?? '#1a1a1a') : (o.off ?? 'rgba(0,0,0,0.06)');
      if (o.round) {
        ctx.beginPath();
        ctx.arc(x + (c + 0.5) * cell, y + (r + 0.5) * cell, cell * (v ? 0.42 : 0.18), 0, Math.PI * 2);
        ctx.fill();
      } else ctx.fillRect(x + c * cell + 0.5, y + r * cell + 0.5, cell - 1, cell - 1);
    }
  if (o.grid) {
    ctx.strokeStyle = o.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= cols; c++) {
      ctx.moveTo(x + c * cell + 0.5, y);
      ctx.lineTo(x + c * cell + 0.5, y + rows * cell);
    }
    for (let r = 0; r <= rows; r++) {
      ctx.moveTo(x, y + r * cell + 0.5);
      ctx.lineTo(x + cols * cell, y + r * cell + 0.5);
    }
    ctx.stroke();
  }
}

/**
 * Stroke a path (in canvas pixels already: transform it first), and with
 * `controls`, its Bézier control points and handles: the curve's "on" points
 * as squares, the "off" points as circles, as type designers drew them.
 */
export function paintOutline(ctx: CanvasRenderingContext2D, path: Path, o: { stroke?: string; width?: number; fill?: string | null; controls?: boolean; handle?: string; point?: string } = {}): void {
  ctx.beginPath();
  let sx = 0;
  let sy = 0;
  for (const s of path.segs) {
    if (s.op === 'M') {
      ctx.moveTo(s.x, s.y);
      sx = s.x;
      sy = s.y;
    } else if (s.op === 'L') ctx.lineTo(s.x, s.y);
    else if (s.op === 'C') ctx.bezierCurveTo(s.x1, s.y1, s.x2, s.y2, s.x, s.y);
    else {
      ctx.closePath();
      ctx.moveTo(sx, sy);
    }
  }
  if (o.fill) {
    ctx.fillStyle = o.fill;
    ctx.fill('nonzero');
  }
  ctx.strokeStyle = o.stroke ?? '#e04a2a';
  ctx.lineWidth = o.width ?? 2;
  ctx.stroke();
  if (!o.controls) return;
  let px = 0;
  let py = 0;
  ctx.lineWidth = 1;
  for (const s of path.segs) {
    if (s.op === 'M' || s.op === 'L') {
      px = s.x;
      py = s.y;
      ctx.fillStyle = o.point ?? '#e04a2a';
      ctx.fillRect(s.x - 3, s.y - 3, 6, 6);
    } else if (s.op === 'C') {
      ctx.strokeStyle = o.handle ?? 'rgba(80,120,200,0.8)';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(s.x1, s.y1);
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
      ctx.fillStyle = o.handle ?? 'rgba(80,120,200,0.9)';
      for (const [hx, hy] of [
        [s.x1, s.y1],
        [s.x2, s.y2],
      ]) {
        ctx.beginPath();
        ctx.arc(hx, hy, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = o.point ?? '#e04a2a';
      ctx.fillRect(s.x - 3, s.y - 3, 6, 6);
      px = s.x;
      py = s.y;
    }
  }
}

function rgba(css: string): [number, number, number, number] {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(css);
  if (m) {
    const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 255];
  }
  const r = /^rgba?\(([^)]+)\)$/.exec(css);
  if (r) {
    const p = r[1].split(',').map((x) => parseFloat(x));
    return [p[0], p[1], p[2], Math.round((p[3] ?? 1) * 255)];
  }
  return [0, 0, 0, 255];
}
