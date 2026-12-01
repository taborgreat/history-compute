/**
 * Paths and transforms, as PostScript has them: a path is pieces of straight
 * lines and cubic Bézier curves, in one or more closed or open subpaths; a
 * transform is the six numbers [a b c d e f] of the matrix
 *
 *   x' = a·x + c·y + e
 *   y' = b·x + d·y + f
 *
 * (the order PostScript writes them in). Headless: no DOM.
 */

export type Matrix = [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** First m1, then m2 (PostScript's `concat` puts the new matrix first: CTM' = M × CTM). */
export function multiply(m1: Matrix, m2: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [a1 * a2 + b1 * c2, a1 * b2 + b1 * d2, c1 * a2 + d1 * c2, c1 * b2 + d1 * d2, e1 * a2 + f1 * c2 + e2, e1 * b2 + f1 * d2 + f2];
}

export function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** Apply only the linear part (for distances and directions). */
export function applyDelta(m: Matrix, dx: number, dy: number): [number, number] {
  return [m[0] * dx + m[2] * dy, m[1] * dx + m[3] * dy];
}

export function invert(m: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) throw new Error('undefinedresult: the matrix cannot be inverted');
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export const translate = (tx: number, ty: number): Matrix => [1, 0, 0, 1, tx, ty];
export const scaling = (sx: number, sy: number = sx): Matrix => [sx, 0, 0, sy, 0, 0];
export function rotation(deg: number): Matrix {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c, s, -s, c, 0, 0];
}

export type Seg =
  | { op: 'M'; x: number; y: number }
  | { op: 'L'; x: number; y: number }
  | { op: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { op: 'Z' };

/** A path: moveto, lineto, curveto (cubic Bézier), closepath. */
export class Path {
  readonly segs: Seg[] = [];
  private cx: number | null = null;
  private cy: number | null = null;
  private sx = 0;
  private sy = 0;

  get empty(): boolean {
    return this.segs.length === 0;
  }

  /** The current point, or null if there is none (PostScript's `nocurrentpoint`). */
  get currentPoint(): [number, number] | null {
    return this.cx === null || this.cy === null ? null : [this.cx, this.cy];
  }

  moveTo(x: number, y: number): this {
    // a moveto straight after a moveto replaces it
    const last = this.segs[this.segs.length - 1];
    if (last && last.op === 'M') this.segs.pop();
    this.segs.push({ op: 'M', x, y });
    this.cx = this.sx = x;
    this.cy = this.sy = y;
    return this;
  }

  lineTo(x: number, y: number): this {
    if (this.cx === null) throw new Error('nocurrentpoint');
    this.segs.push({ op: 'L', x, y });
    this.cx = x;
    this.cy = y;
    return this;
  }

  curveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): this {
    if (this.cx === null) throw new Error('nocurrentpoint');
    this.segs.push({ op: 'C', x1, y1, x2, y2, x, y });
    this.cx = x;
    this.cy = y;
    return this;
  }

  closePath(): this {
    if (this.cx === null) return this;
    const last = this.segs[this.segs.length - 1];
    if (last && last.op !== 'Z') this.segs.push({ op: 'Z' });
    // after closepath the current point is the subpath's start
    this.cx = this.sx;
    this.cy = this.sy;
    return this;
  }

  /** Add every piece of another path. */
  append(p: Path): this {
    for (const s of p.segs) {
      if (s.op === 'M') this.moveTo(s.x, s.y);
      else if (s.op === 'L') this.lineTo(s.x, s.y);
      else if (s.op === 'C') this.curveTo(s.x1, s.y1, s.x2, s.y2, s.x, s.y);
      else this.closePath();
    }
    return this;
  }

  /** A copy with every point transformed. */
  transformed(m: Matrix): Path {
    const out = new Path();
    for (const s of this.segs) {
      if (s.op === 'M') out.moveTo(...apply(m, s.x, s.y));
      else if (s.op === 'L') out.lineTo(...apply(m, s.x, s.y));
      else if (s.op === 'C') {
        const [x1, y1] = apply(m, s.x1, s.y1);
        const [x2, y2] = apply(m, s.x2, s.y2);
        const [x, y] = apply(m, s.x, s.y);
        out.curveTo(x1, y1, x2, y2, x, y);
      } else out.closePath();
    }
    return out;
  }

  /** Bounds of the points (control points included). */
  bounds(): { x0: number; y0: number; x1: number; y1: number } | null {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const add = (x: number, y: number) => {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    };
    for (const s of this.segs) {
      if (s.op === 'M' || s.op === 'L') add(s.x, s.y);
      else if (s.op === 'C') {
        add(s.x1, s.y1);
        add(s.x2, s.y2);
        add(s.x, s.y);
      }
    }
    return x1 < x0 ? null : { x0, y0, x1, y1 };
  }

  /** Number of subpaths (each moveto starts one). */
  get subpaths(): number {
    return this.segs.filter((s) => s.op === 'M').length;
  }

  /** Number of cubic curves in it. */
  get curves(): number {
    return this.segs.filter((s) => s.op === 'C').length;
  }
}

/** A point on a cubic Bézier at parameter t. */
export function bezierPoint(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, t: number): [number, number] {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3];
}
