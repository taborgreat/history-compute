/**
 * Filling outlines with dots: the rasterizer. A path in device space (x to the
 * right, y DOWN, one unit = one dot; dot (i, j) is the square [i, i+1) ×
 * [j, j+1)) is flattened into straight pieces, and every dot whose CENTRE
 * (i + ½, j + ½) lies inside it is set.
 *
 * Inside is decided by the non-zero winding rule (PostScript's `fill`): from
 * the point, run a ray to infinity and count the outline's crossings, +1 one
 * way and −1 the other; a total of 0 is outside, anything else inside. So
 * overlapping pieces drawn the same way round join into one shape, and a ring
 * drawn the other way round makes a hole. The even-odd rule (`eofill`) counts
 * crossings instead: odd is inside.
 *
 * Headless: no DOM. (A real PostScript printer painted any dot the shape so
 * much as touched, and filled characters with a separate hinted rasterizer;
 * see src/stations/i6/then.ts. Pixel centres are the rule TrueType and most
 * rasterizers since use.)
 */
import type { Bitmap } from './bitmap';
import { applyDelta, bezierPoint, type Matrix, Path } from './path';

export type FillRule = 'nonzero' | 'evenodd';

/** A closed polygon as flat [x0, y0, x1, y1, …]. */
export type Polygon = number[];

/**
 * Flatten a path into polygons (each subpath closed for filling). Curves are
 * split until they are within `tolerance` dots of straight.
 */
export function flatten(path: Path, tolerance = 0.2): Polygon[] {
  const out: Polygon[] = [];
  let cur: Polygon | null = null;
  let x = 0;
  let y = 0;
  const flush = () => {
    if (cur && cur.length >= 4) out.push(cur);
    cur = null;
  };
  for (const s of path.segs) {
    if (s.op === 'M') {
      flush();
      cur = [s.x, s.y];
      x = s.x;
      y = s.y;
    } else if (s.op === 'L') {
      if (!cur) cur = [x, y];
      cur.push(s.x, s.y);
      x = s.x;
      y = s.y;
    } else if (s.op === 'C') {
      if (!cur) cur = [x, y];
      flattenCubic(x, y, s.x1, s.y1, s.x2, s.y2, s.x, s.y, tolerance, cur, 0);
      x = s.x;
      y = s.y;
    } else {
      flush();
    }
  }
  flush();
  return out;
}

function flattenCubic(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, tol: number, out: number[], depth: number): void {
  // flat enough when both control points are within tol of the chord
  const dx = x3 - x0;
  const dy = y3 - y0;
  const len = Math.hypot(dx, dy);
  let d1: number;
  let d2: number;
  if (len < 1e-9) {
    d1 = Math.hypot(x1 - x0, y1 - y0);
    d2 = Math.hypot(x2 - x0, y2 - y0);
  } else {
    d1 = Math.abs((x1 - x0) * dy - (y1 - y0) * dx) / len;
    d2 = Math.abs((x2 - x0) * dy - (y2 - y0) * dx) / len;
  }
  if ((d1 <= tol && d2 <= tol) || depth >= 12) {
    out.push(x3, y3);
    return;
  }
  // de Casteljau at t = ½
  const x01 = (x0 + x1) / 2;
  const y01 = (y0 + y1) / 2;
  const x12 = (x1 + x2) / 2;
  const y12 = (y1 + y2) / 2;
  const x23 = (x2 + x3) / 2;
  const y23 = (y2 + y3) / 2;
  const xa = (x01 + x12) / 2;
  const ya = (y01 + y12) / 2;
  const xb = (x12 + x23) / 2;
  const yb = (y12 + y23) / 2;
  const xm = (xa + xb) / 2;
  const ym = (ya + yb) / 2;
  flattenCubic(x0, y0, x01, y01, xa, ya, xm, ym, tol, out, depth + 1);
  flattenCubic(xm, ym, xb, yb, x23, y23, x3, y3, tol, out, depth + 1);
}

interface Edge {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** +1 going down the page, −1 going up. */
  dir: number;
}

function edgesOf(polys: Polygon[]): Edge[] {
  const edges: Edge[] = [];
  for (const p of polys) {
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const ax = p[2 * i];
      const ay = p[2 * i + 1];
      const j = (i + 1) % n;
      const bx = p[2 * j];
      const by = p[2 * j + 1];
      if (ay === by) continue; // horizontal pieces never cross a horizontal ray
      edges.push({ x0: ax, y0: ay, x1: bx, y1: by, dir: by > ay ? 1 : -1 });
    }
  }
  return edges;
}

/** The crossings of a horizontal line y = yc with the edges, sorted along x. */
function crossings(edges: Edge[], yc: number): { x: number; dir: number }[] {
  const xs: { x: number; dir: number }[] = [];
  for (const e of edges) {
    const lo = Math.min(e.y0, e.y1);
    const hi = Math.max(e.y0, e.y1);
    // half-open, so a vertex shared by two edges is counted once
    if (yc < lo || yc >= hi) continue;
    xs.push({ x: e.x0 + ((yc - e.y0) * (e.x1 - e.x0)) / (e.y1 - e.y0), dir: e.dir });
  }
  xs.sort((a, b) => a.x - b.x);
  return xs;
}

function inside(winding: number, rule: FillRule): boolean {
  return rule === 'nonzero' ? winding !== 0 : (winding & 1) === 1;
}

/** The winding number of the polygons around the point (x, y): 0 is outside. */
export function windingAt(polys: Polygon[], x: number, y: number): number {
  let w = 0;
  for (const c of crossings(edgesOf(polys), y)) if (c.x > x) w += c.dir;
  return w;
}

export interface FillOptions {
  rule?: FillRule;
  /** Transform applied to the path first (font units → dots, page points → dots). */
  matrix?: Matrix;
  /** How close to straight a curve's pieces must be, in dots. */
  tolerance?: number;
  /** Set the dots (1, the default) or clear them (0). */
  value?: 0 | 1;
  /** Called for each row of dots tested, in order (for a live Inside view). */
  onRow?: (row: number, spans: [number, number][]) => void;
}

/**
 * Fill a path: set every dot whose centre is inside it. Returns the number of
 * dots whose centres were inside (set or already set).
 */
export function fillPath(target: Bitmap, path: Path, opts: FillOptions = {}): number {
  const p = opts.matrix ? path.transformed(opts.matrix) : path;
  return fillPolygons(target, flatten(p, opts.tolerance ?? 0.2), opts);
}

export function fillPolygons(target: Bitmap, polys: Polygon[], opts: FillOptions = {}): number {
  const rule = opts.rule ?? 'nonzero';
  const value = opts.value ?? 1;
  const edges = edgesOf(polys);
  if (!edges.length) return 0;
  let ymin = Infinity;
  let ymax = -Infinity;
  for (const e of edges) {
    ymin = Math.min(ymin, e.y0, e.y1);
    ymax = Math.max(ymax, e.y0, e.y1);
  }
  const j0 = Math.max(0, Math.floor(ymin - 0.5));
  const j1 = Math.min(target.height - 1, Math.ceil(ymax));
  let count = 0;
  for (let j = j0; j <= j1; j++) {
    const xs = crossings(edges, j + 0.5);
    const spans: [number, number][] = [];
    let w = 0;
    for (let k = 0; k < xs.length - 1; k++) {
      w += xs[k].dir;
      if (!inside(w, rule)) continue;
      // dots whose centre i + ½ lies in [x_k, x_k+1)
      const i0 = Math.max(0, Math.ceil(xs[k].x - 0.5));
      const i1 = Math.min(target.width, Math.ceil(xs[k + 1].x - 0.5));
      if (i1 <= i0) continue;
      spans.push([i0, i1]);
      for (let i = i0; i < i1; i++) target.set(i, j, value);
      count += i1 - i0;
    }
    opts.onRow?.(j, spans);
  }
  return count;
}

// --- strokes -----------------------------------------------------------------------------------

export interface StrokeOptions {
  /** Line width in the path's units (PostScript `setlinewidth`). */
  width: number;
  /** 0 butt (PostScript's default), 1 round, 2 projecting square. */
  cap?: 0 | 1 | 2;
  /** 0 miter (PostScript's default), 1 round, 2 bevel. */
  join?: 0 | 1 | 2;
  miterLimit?: number;
  tolerance?: number;
}

/**
 * The outline of a stroke along a path, as a path of closed pieces to fill
 * with the non-zero rule: a rectangle along each straight piece, the joins and
 * the caps. Every piece is drawn the same way round, so where they overlap
 * they join. Work in device space (after the transform), so a curve is
 * flattened finely enough.
 */
export function strokeOutline(path: Path, o: StrokeOptions): Path {
  const hw = Math.max(o.width, 0) / 2;
  const out = new Path();
  if (hw <= 0) return out;
  const cap = o.cap ?? 0;
  const join = o.join ?? 0;
  const limit = o.miterLimit ?? 10;
  const add = (pts: number[]) => {
    // all pieces the same way round (positive area in y-down device space)
    let area = 0;
    const n = pts.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      area += pts[2 * i] * pts[2 * j + 1] - pts[2 * j] * pts[2 * i + 1];
    }
    const order = area >= 0 ? [...Array(n).keys()] : [...Array(n).keys()].reverse();
    order.forEach((i, k) => (k === 0 ? out.moveTo(pts[2 * i], pts[2 * i + 1]) : out.lineTo(pts[2 * i], pts[2 * i + 1])));
    out.closePath();
  };
  const disc = (x: number, y: number) => {
    const n = Math.max(8, Math.ceil(hw * 2));
    const pts: number[] = [];
    for (let i = 0; i < n; i++) pts.push(x + hw * Math.cos((2 * Math.PI * i) / n), y + hw * Math.sin((2 * Math.PI * i) / n));
    add(pts);
  };
  // subpaths, flattened, remembering which are closed
  const subs: { pts: number[]; closed: boolean }[] = [];
  {
    let cur: number[] | null = null;
    let x = 0;
    let y = 0;
    for (const s of path.segs) {
      if (s.op === 'M') {
        if (cur) subs.push({ pts: cur, closed: false });
        cur = [s.x, s.y];
        x = s.x;
        y = s.y;
      } else if (s.op === 'L') {
        cur ??= [x, y];
        cur.push(s.x, s.y);
        x = s.x;
        y = s.y;
      } else if (s.op === 'C') {
        cur ??= [x, y];
        flattenCubic(x, y, s.x1, s.y1, s.x2, s.y2, s.x, s.y, o.tolerance ?? 0.2, cur, 0);
        x = s.x;
        y = s.y;
      } else if (cur) {
        subs.push({ pts: cur, closed: true });
        x = cur[0];
        y = cur[1];
        cur = null;
      }
    }
    if (cur) subs.push({ pts: cur, closed: false });
  }
  for (const sub of subs) {
    // drop repeated points
    const p: number[] = [];
    for (let i = 0; i < sub.pts.length; i += 2) {
      const n = p.length;
      if (n && Math.abs(p[n - 2] - sub.pts[i]) < 1e-9 && Math.abs(p[n - 1] - sub.pts[i + 1]) < 1e-9) continue;
      p.push(sub.pts[i], sub.pts[i + 1]);
    }
    if (sub.closed && p.length >= 4 && Math.abs(p[0] - p[p.length - 2]) < 1e-9 && Math.abs(p[1] - p[p.length - 1]) < 1e-9) p.splice(-2, 2);
    const n = p.length / 2;
    if (n === 1) {
      // a lone point: a round cap draws a dot; butt caps draw nothing
      if (cap === 1) disc(p[0], p[1]);
      continue;
    }
    const segCount = sub.closed ? n : n - 1;
    const normal = (i: number): [number, number] => {
      const j = (i + 1) % n;
      const dx = p[2 * j] - p[2 * i];
      const dy = p[2 * j + 1] - p[2 * i + 1];
      const l = Math.hypot(dx, dy) || 1;
      return [(-dy / l) * hw, (dx / l) * hw];
    };
    for (let i = 0; i < segCount; i++) {
      const j = (i + 1) % n;
      const [nx, ny] = normal(i);
      add([p[2 * i] + nx, p[2 * i + 1] + ny, p[2 * j] + nx, p[2 * j + 1] + ny, p[2 * j] - nx, p[2 * j + 1] - ny, p[2 * i] - nx, p[2 * i + 1] - ny]);
    }
    // joins
    const joinAt = (v: number, a: number, b: number) => {
      const x = p[2 * v];
      const y = p[2 * v + 1];
      if (join === 1) return disc(x, y);
      const [n1x, n1y] = normal(a);
      const [n2x, n2y] = normal(b);
      // the outer side is where the two offset lines open apart
      const cross = n1x * n2y - n1y * n2x;
      const s = cross > 0 ? -1 : 1;
      const p1x = x + s * n1x;
      const p1y = y + s * n1y;
      const p2x = x + s * n2x;
      const p2y = y + s * n2y;
      const cosT = (n1x * n2x + n1y * n2y) / (hw * hw);
      const miterLen = 1 / Math.sqrt(Math.max(1e-12, (1 + cosT) / 2));
      if (join === 0 && miterLen <= limit && Math.abs(cross) > 1e-9) {
        const mx = (n1x + n2x) / 2;
        const my = (n1y + n2y) / 2;
        const ml = Math.hypot(mx, my) || 1;
        const tipx = x + s * (mx / ml) * hw * miterLen;
        const tipy = y + s * (my / ml) * hw * miterLen;
        add([x, y, p1x, p1y, tipx, tipy, p2x, p2y]);
      } else add([x, y, p1x, p1y, p2x, p2y]);
    };
    if (sub.closed) for (let v = 0; v < n; v++) joinAt(v, (v - 1 + n) % n, v);
    else for (let v = 1; v < n - 1; v++) joinAt(v, v - 1, v);
    // caps
    if (!sub.closed) {
      const ends: [number, number, number][] = [
        [0, 1, -1],
        [n - 1, n - 2, 1],
      ];
      for (const [e, o2] of ends) {
        const x = p[2 * e];
        const y = p[2 * e + 1];
        if (cap === 1) disc(x, y);
        else if (cap === 2) {
          const dx = x - p[2 * o2];
          const dy = y - p[2 * o2 + 1];
          const l = Math.hypot(dx, dy) || 1;
          const ux = (dx / l) * hw;
          const uy = (dy / l) * hw;
          const nx = -uy;
          const ny = ux;
          add([x + nx, y + ny, x + nx + ux, y + ny + uy, x - nx + ux, y - ny + uy, x - nx, y - ny]);
        }
      }
    }
  }
  return out;
}

/** The linear scale of a matrix (for line widths in device dots). */
export function matrixScale(m: Matrix): number {
  const [ax, ay] = applyDelta(m, 1, 0);
  const [bx, by] = applyDelta(m, 0, 1);
  return Math.sqrt(Math.abs(ax * by - ay * bx));
}

/** Sample points along a path (for drawing a curve and its control points in an Inside view). */
export function samplePath(path: Path, perCurve = 16): number[][] {
  const out: number[][] = [];
  let cur: number[] | null = null;
  let x = 0;
  let y = 0;
  for (const s of path.segs) {
    if (s.op === 'M') {
      if (cur) out.push(cur);
      cur = [s.x, s.y];
      x = s.x;
      y = s.y;
    } else if (s.op === 'L') {
      cur ??= [x, y];
      cur.push(s.x, s.y);
      x = s.x;
      y = s.y;
    } else if (s.op === 'C') {
      cur ??= [x, y];
      for (let k = 1; k <= perCurve; k++) cur.push(...bezierPoint(x, y, s.x1, s.y1, s.x2, s.y2, s.x, s.y, k / perCurve));
      x = s.x;
      y = s.y;
    } else if (cur) {
      cur.push(cur[0], cur[1]);
      out.push(cur);
      x = cur[0];
      y = cur[1];
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out;
}
