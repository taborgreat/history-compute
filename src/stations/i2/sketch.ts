/**
 * Sketchpad's drawing, headless: pictures made of points, line segments and
 * circles, instances of other pictures, and constraints, as Ivan Sutherland
 * stored them in the TX-2's memory (Sketchpad, MIT Lincoln Laboratory TR 296,
 * 1963). Nothing here knows about the screen.
 *
 *  - Points are the only variables. A line segment is two points; a circle is
 *    a centre and a point on its rim. Lines sharing an end point share the
 *    point itself, so moving it moves both (the ring structure kept, for each
 *    point, a ring of everything that used it).
 *  - A picture can be used as a symbol: an INSTANCE of a master picture is
 *    drawn from the master's current shape, moved, turned and scaled. Change
 *    the master and every instance changes with it.
 *  - A constraint relates points: Sketchpad's codes P (two lines parallel; or
 *    perpendicular), M (one distance equal to another), H (a line horizontal
 *    or vertical, chosen by a 45° cut-off), L (three points collinear: a point
 *    on a line), C (a point on a circle). Each has an error subroutine that
 *    computes a number which is zero when the constraint is met, the same
 *    whichever of its points is to be moved.
 *  - Relaxation (TR 296, ch. VIII): choose a variable; re-evaluate it to
 *    reduce the total error of all the constraints on it; choose another and
 *    repeat. Each constraint is linearized about the point's present place and
 *    the new place is the least-mean-squares fit to the linear equations (the
 *    SOLVE macro), the one nearest the old place when they don't fix it. Each
 *    step lowers the total error, so it settles.
 */

export type PictureId = number;

export interface Point {
  id: number;
  picture: PictureId;
  x: number;
  y: number;
  /** FIX: must not move during constraint satisfaction. */
  fixed: boolean;
}

export interface Line {
  id: number;
  picture: PictureId;
  a: number;
  b: number;
}

export interface Circle {
  id: number;
  picture: PictureId;
  /** Centre and a point on the rim. */
  c: number;
  r: number;
}

export interface Instance {
  id: number;
  /** Where it is placed. */
  picture: PictureId;
  /** The picture it shows. */
  master: PictureId;
  x: number;
  y: number;
  scale: number;
  /** Radians. */
  rot: number;
}

/** Sketchpad's constraint codes (TR 296, Appendix A), the ones the bench has. */
export type ConstraintType = 'P' | 'Q' | 'M' | 'H' | 'V' | 'L' | 'C';

export const CONSTRAINT_NAMES: Record<ConstraintType, string> = {
  P: 'parallel',
  Q: 'perpendicular',
  M: 'equal length',
  H: 'horizontal',
  V: 'vertical',
  L: 'point on line',
  C: 'point on circle',
};

export interface Constraint {
  id: number;
  picture: PictureId;
  type: ConstraintType;
  /** The points it relates: P Q M: a b c d (line ab, line cd); H V: a b; L: p a b; C: centre rim p. */
  vars: number[];
}

export type Thing = { kind: 'point'; id: number } | { kind: 'line'; id: number } | { kind: 'circle'; id: number } | { kind: 'instance'; id: number } | { kind: 'constraint'; id: number };

export interface Picture {
  id: PictureId;
  name: string;
}

export class Drawing {
  readonly pictures: Picture[] = [];
  readonly points = new Map<number, Point>();
  readonly lines = new Map<number, Line>();
  readonly circles = new Map<number, Circle>();
  readonly instances = new Map<number, Instance>();
  readonly constraints = new Map<number, Constraint>();
  /** Bumped on every change: the display file is rebuilt when it moves. */
  version = 0;
  private next = 1;

  picture(name: string): PictureId {
    const id = this.pictures.length;
    this.pictures.push({ id, name });
    return id;
  }

  point(picture: PictureId, x: number, y: number): Point {
    const p = { id: this.next++, picture, x, y, fixed: false };
    this.points.set(p.id, p);
    this.version++;
    return p;
  }

  line(picture: PictureId, a: number, b: number): Line {
    const l = { id: this.next++, picture, a, b };
    this.lines.set(l.id, l);
    this.version++;
    return l;
  }

  circle(picture: PictureId, c: number, r: number): Circle {
    const k = { id: this.next++, picture, c, r };
    this.circles.set(k.id, k);
    this.version++;
    return k;
  }

  instance(picture: PictureId, master: PictureId, x: number, y: number, scale = 1, rot = 0): Instance {
    const i = { id: this.next++, picture, master, x, y, scale, rot };
    this.instances.set(i.id, i);
    this.version++;
    return i;
  }

  constrain(type: ConstraintType, vars: number[]): Constraint {
    const p = this.points.get(vars[0]);
    const c = { id: this.next++, picture: p?.picture ?? 0, type, vars };
    this.constraints.set(c.id, c);
    this.version++;
    return c;
  }

  /** A polyline of new points joined by line segments (closed: back to the first). */
  polyline(picture: PictureId, xy: [number, number][], closed = false): { points: Point[]; lines: Line[] } {
    const pts = xy.map(([x, y]) => this.point(picture, x, y));
    const lines: Line[] = [];
    for (let i = 0; i + 1 < pts.length; i++) lines.push(this.line(picture, pts[i].id, pts[i + 1].id));
    if (closed && pts.length > 2) lines.push(this.line(picture, pts[pts.length - 1].id, pts[0].id));
    return { points: pts, lines };
  }

  /** Move a point (the pen, or relaxation). */
  move(id: number, x: number, y: number): void {
    const p = this.points.get(id);
    if (!p || (p.x === x && p.y === y)) return;
    p.x = x;
    p.y = y;
    this.version++;
  }

  /** Remove a thing, and whatever can't stand without it (a point takes its lines, circles and constraints). */
  remove(t: Thing): void {
    if (t.kind === 'line') this.lines.delete(t.id);
    else if (t.kind === 'circle') this.circles.delete(t.id);
    else if (t.kind === 'instance') this.instances.delete(t.id);
    else if (t.kind === 'constraint') this.constraints.delete(t.id);
    else {
      this.points.delete(t.id);
      for (const [k, l] of this.lines) if (l.a === t.id || l.b === t.id) this.lines.delete(k);
      for (const [k, c] of this.circles) if (c.c === t.id || c.r === t.id) this.circles.delete(k);
    }
    // constraints whose points are gone, and points nothing uses any more
    for (const [k, c] of this.constraints) if (c.vars.some((v) => !this.points.has(v)) || !this.constraintStillApplies(c)) this.constraints.delete(k);
    for (const [k, p] of this.points) if (!this.used(k) && t.kind !== 'point' && p) this.points.delete(k);
    this.version++;
  }

  /** A constraint on lines only stands while its lines do. */
  private constraintStillApplies(c: Constraint): boolean {
    const hasLine = (a: number, b: number) => [...this.lines.values()].some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
    if (c.type === 'P' || c.type === 'Q' || c.type === 'M') return hasLine(c.vars[0], c.vars[1]) && hasLine(c.vars[2], c.vars[3]);
    if (c.type === 'H' || c.type === 'V') return hasLine(c.vars[0], c.vars[1]);
    return true;
  }

  /** Is anything built on this point? */
  used(id: number): boolean {
    for (const l of this.lines.values()) if (l.a === id || l.b === id) return true;
    for (const c of this.circles.values()) if (c.c === id || c.r === id) return true;
    return false;
  }

  /** The points of a picture. */
  pointsOf(picture: PictureId): Point[] {
    return [...this.points.values()].filter((p) => p.picture === picture);
  }

  /** The ring of everything that uses a point: its lines, circles and constraints (what the ring structure kept). */
  ringOf(id: number): { lines: Line[]; circles: Circle[]; constraints: Constraint[] } {
    return {
      lines: [...this.lines.values()].filter((l) => l.a === id || l.b === id),
      circles: [...this.circles.values()].filter((c) => c.c === id || c.r === id),
      constraints: [...this.constraints.values()].filter((c) => c.vars.includes(id)),
    };
  }

  p(id: number): Point {
    return this.points.get(id)!;
  }

  radius(c: Circle): number {
    const a = this.p(c.c);
    const b = this.p(c.r);
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  // --- constraints ------------------------------------------------------------------------------------

  /** A constraint's error: zero when it is met. In page units (a length), whichever point moves. */
  error(c: Constraint, at?: { id: number; x: number; y: number }): number {
    const P = (id: number) => (at && at.id === id ? at : this.p(id));
    const [v0, v1, v2, v3] = c.vars;
    switch (c.type) {
      case 'P':
      case 'Q': {
        const a = P(v0);
        const b = P(v1);
        const cc = P(v2);
        const d = P(v3);
        const ux = b.x - a.x;
        const uy = b.y - a.y;
        const vx = d.x - cc.x;
        const vy = d.y - cc.y;
        const lu = Math.hypot(ux, uy) || 1e-9;
        const lv = Math.hypot(vx, vy) || 1e-9;
        // the sine (parallel) or cosine (perpendicular) of the angle between them, times their mean length
        const s = c.type === 'P' ? (ux * vy - uy * vx) / (lu * lv) : (ux * vx + uy * vy) / (lu * lv);
        return (s * (lu + lv)) / 2;
      }
      case 'M': {
        const a = P(v0);
        const b = P(v1);
        const cc = P(v2);
        const d = P(v3);
        return Math.hypot(b.x - a.x, b.y - a.y) - Math.hypot(d.x - cc.x, d.y - cc.y);
      }
      case 'H':
        return P(v1).y - P(v0).y;
      case 'V':
        return P(v1).x - P(v0).x;
      case 'L': {
        const p = P(v0);
        const a = P(v1);
        const b = P(v2);
        const l = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;
        return ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / l;
      }
      case 'C': {
        const cc = P(v0);
        const r = P(v1);
        const p = P(v2);
        return Math.hypot(p.x - cc.x, p.y - cc.y) - Math.hypot(r.x - cc.x, r.y - cc.y);
      }
    }
  }

  /** The total error: the sum of the squared errors of every constraint in a picture. */
  totalError(picture?: PictureId): number {
    let s = 0;
    for (const c of this.constraints.values()) if (picture === undefined || c.picture === picture) s += this.error(c) ** 2;
    return s;
  }

  /** The largest error of any constraint. */
  worstError(picture?: PictureId): number {
    let m = 0;
    for (const c of this.constraints.values()) if (picture === undefined || c.picture === picture) m = Math.max(m, Math.abs(this.error(c)));
    return m;
  }

  /** Points that constraints apply to, in a fixed order (the order relaxation visits them). */
  variables(picture?: PictureId): number[] {
    const ids = new Set<number>();
    for (const c of this.constraints.values()) if (picture === undefined || c.picture === picture) for (const v of c.vars) ids.add(v);
    return [...ids].sort((a, b) => a - b);
  }

  /**
   * One relaxation step on one variable: linearize every constraint on it
   * about its present place, and move it to the least-mean-squares fit of the
   * linear equations (the smallest such move when they leave it free).
   * Returns what it did, or null if the point is fixed, held, or has no constraints.
   */
  relaxPoint(id: number, held: ReadonlySet<number> = new Set()): RelaxStep | null {
    const p = this.points.get(id);
    if (!p || p.fixed || held.has(id)) return null;
    const cs = [...this.constraints.values()].filter((c) => c.vars.includes(id));
    if (!cs.length) return null;
    const h = 1e-6;
    let a11 = 0;
    let a12 = 0;
    let a22 = 0;
    let b1 = 0;
    let b2 = 0;
    const before = cs.map((c) => this.error(c));
    cs.forEach((c, i) => {
      const e = before[i];
      // the linearized constraint: e + gx dx + gy dy = 0
      const gx = (this.error(c, { id, x: p.x + h, y: p.y }) - this.error(c, { id, x: p.x - h, y: p.y })) / (2 * h);
      const gy = (this.error(c, { id, x: p.x, y: p.y + h }) - this.error(c, { id, x: p.x, y: p.y - h })) / (2 * h);
      a11 += gx * gx;
      a12 += gx * gy;
      a22 += gy * gy;
      b1 -= e * gx;
      b2 -= e * gy;
    });
    // solve A d = b with A symmetric 2×2; where A is singular, take the smallest d (the pseudo-inverse)
    const [dx, dy] = solve2(a11, a12, a22, b1, b2);
    const x0 = p.x;
    const y0 = p.y;
    this.move(id, x0 + dx, y0 + dy);
    let after = cs.map((c) => this.error(c));
    // the linearization can overshoot on a sharply curved error: halve the step until the error falls
    let sum0 = before.reduce((s, e) => s + e * e, 0);
    let sum1 = after.reduce((s, e) => s + e * e, 0);
    let k = 0;
    while (sum1 > sum0 && k < 6) {
      const f = 0.5 ** (k + 1);
      this.move(id, x0 + dx * f, y0 + dy * f);
      after = cs.map((c) => this.error(c));
      sum1 = after.reduce((s, e) => s + e * e, 0);
      k++;
    }
    if (sum1 > sum0) {
      this.move(id, x0, y0);
      after = before;
      sum1 = sum0;
    }
    return { point: id, constraints: cs.map((c) => c.id), before, after, dx: this.p(id).x - x0, dy: this.p(id).y - y0, totalBefore: sum0, totalAfter: sum1 };
  }

  /** One sweep: every variable once, in order. */
  relaxSweep(held: ReadonlySet<number> = new Set(), picture?: PictureId): RelaxStep[] {
    const steps: RelaxStep[] = [];
    for (const v of this.variables(picture)) {
      const s = this.relaxPoint(v, held);
      if (s) steps.push(s);
    }
    return steps;
  }

  /** Relax until the worst error is under `tol`, or `maxSweeps` sweeps. Returns the sweeps taken. */
  satisfy(tol = 1e-5, maxSweeps = 200, held: ReadonlySet<number> = new Set(), picture?: PictureId): number {
    let n = 0;
    while (n < maxSweeps && this.worstError(picture) > tol) {
      this.relaxSweep(held, picture);
      n++;
    }
    return n;
  }

  // --- what an instance shows -----------------------------------------------------------------------------

  /** Where a master's point is drawn in an instance. */
  place(inst: Instance, x: number, y: number): { x: number; y: number } {
    const c = Math.cos(inst.rot) * inst.scale;
    const s = Math.sin(inst.rot) * inst.scale;
    return { x: inst.x + c * x - s * y, y: inst.y + s * x + c * y };
  }

  /**
   * Everything a picture shows, as drawing elements in its own coordinates:
   * its own lines and circles, and its instances' (from their masters' present
   * shapes, transformed), each tagged with the thing a light pen would pick.
   */
  elements(picture: PictureId, depth = 0): DrawElement[] {
    const out: DrawElement[] = [];
    for (const l of this.lines.values()) {
      if (l.picture !== picture) continue;
      const a = this.p(l.a);
      const b = this.p(l.b);
      out.push({ kind: 'line', x0: a.x, y0: a.y, x1: b.x, y1: b.y, tag: { kind: 'line', id: l.id } });
    }
    for (const c of this.circles.values()) {
      if (c.picture !== picture) continue;
      const a = this.p(c.c);
      out.push({ kind: 'circle', x0: a.x, y0: a.y, r: this.radius(c), tag: { kind: 'circle', id: c.id } });
    }
    if (depth < 4) {
      for (const inst of this.instances.values()) {
        if (inst.picture !== picture) continue;
        // an instance's spots all carry the instance's tag: it is picked as a whole
        for (const e of this.elements(inst.master, depth + 1)) {
          if (e.kind === 'line') {
            const a = this.place(inst, e.x0, e.y0);
            const b = this.place(inst, e.x1!, e.y1!);
            out.push({ kind: 'line', x0: a.x, y0: a.y, x1: b.x, y1: b.y, tag: { kind: 'instance', id: inst.id } });
          } else {
            const a = this.place(inst, e.x0, e.y0);
            out.push({ kind: 'circle', x0: a.x, y0: a.y, r: e.r! * inst.scale, tag: { kind: 'instance', id: inst.id } });
          }
        }
      }
    }
    return out;
  }

  /** The nearest point of a thing to (x, y), and how far it is; null for a thing with no geometry here. */
  nearest(t: Thing, x: number, y: number): { x: number; y: number; d: number } | null {
    if (t.kind === 'point') {
      const p = this.points.get(t.id);
      return p ? { x: p.x, y: p.y, d: Math.hypot(p.x - x, p.y - y) } : null;
    }
    if (t.kind === 'line') {
      const l = this.lines.get(t.id);
      if (!l) return null;
      return nearestOnSegment(this.p(l.a), this.p(l.b), x, y);
    }
    if (t.kind === 'circle') {
      const c = this.circles.get(t.id);
      if (!c) return null;
      const o = this.p(c.c);
      const r = this.radius(c);
      const d = Math.hypot(x - o.x, y - o.y) || 1e-9;
      return { x: o.x + ((x - o.x) / d) * r, y: o.y + ((y - o.y) / d) * r, d: Math.abs(d - r) };
    }
    if (t.kind === 'instance') {
      const inst = this.instances.get(t.id);
      if (!inst) return null;
      let best: { x: number; y: number; d: number } | null = null;
      for (const e of this.elements(inst.picture).filter((e) => e.tag.kind === 'instance' && e.tag.id === inst.id)) {
        const n = e.kind === 'line' ? nearestOnSegment({ x: e.x0, y: e.y0 }, { x: e.x1!, y: e.y1! }, x, y) : (() => {
          const d = Math.hypot(x - e.x0, y - e.y0) || 1e-9;
          return { x: e.x0 + ((x - e.x0) / d) * e.r!, y: e.y0 + ((y - e.y0) / d) * e.r!, d: Math.abs(d - e.r!) };
        })();
        if (!best || n.d < best.d) best = n;
      }
      return best;
    }
    return null;
  }
}

export interface DrawElement {
  kind: 'line' | 'circle';
  x0: number;
  y0: number;
  x1?: number;
  y1?: number;
  r?: number;
  tag: Thing;
}

export interface RelaxStep {
  point: number;
  constraints: number[];
  before: number[];
  after: number[];
  dx: number;
  dy: number;
  totalBefore: number;
  totalAfter: number;
}

function nearestOnSegment(a: { x: number; y: number }, b: { x: number; y: number }, x: number, y: number): { x: number; y: number; d: number } {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const L = ux * ux + uy * uy || 1e-12;
  const t = Math.max(0, Math.min(1, ((x - a.x) * ux + (y - a.y) * uy) / L));
  const px = a.x + t * ux;
  const py = a.y + t * uy;
  return { x: px, y: py, d: Math.hypot(x - px, y - py) };
}

/** Least squares with the smallest change: solve [a11 a12; a12 a22] d = [b1 b2] by the pseudo-inverse. */
export function solve2(a11: number, a12: number, a22: number, b1: number, b2: number): [number, number] {
  const tr = a11 + a22;
  const det = a11 * a22 - a12 * a12;
  const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l1 = tr / 2 + disc;
  const l2 = tr / 2 - disc;
  if (l1 <= 1e-14) return [0, 0];
  // eigenvectors of the symmetric matrix
  let e1x: number;
  let e1y: number;
  if (Math.abs(a12) > 1e-14) {
    e1x = l1 - a22;
    e1y = a12;
  } else if (a11 >= a22) {
    e1x = 1;
    e1y = 0;
  } else {
    e1x = 0;
    e1y = 1;
  }
  const n1 = Math.hypot(e1x, e1y);
  e1x /= n1;
  e1y /= n1;
  const e2x = -e1y;
  const e2y = e1x;
  const p1 = (e1x * b1 + e1y * b2) / l1;
  const p2 = l2 > l1 * 1e-9 ? (e2x * b1 + e2y * b2) / l2 : 0;
  return [p1 * e1x + p2 * e2x, p1 * e1y + p2 * e2y];
}
