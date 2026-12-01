/**
 * I2's Done-when list, headless: "Moving a master shape moves all its
 * instances; constrained lines stay parallel." Plus the light pen finding
 * things by timing, pen tracking and its termination, drawing, relaxation,
 * and the mission.
 */
import { describe, expect, it } from 'vitest';
import { ms, sec } from '../../core/time';
import { mountHeadless } from '../../testing/harness';
import { PEN_FIELD_RADIUS } from './display';
import station from './index';
import type { I2Model } from './model';
import { Drawing, solve2 } from './sketch';

type B = ReturnType<typeof mountHeadless<I2Model>>;

/** Hold the pen at a scope point and let the tracking program find it. */
function touch(b: B, x: number, y: number) {
  b.model.holdPen(x, y);
  b.sim.runFor(ms(120));
}

/** Move the pen smoothly (a person's hand: about one scope unit a second) and let tracking follow. */
function glide(b: B, x0: number, y0: number, x1: number, y1: number, speed = 1) {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.ceil(d / (speed * 0.004)));
  for (let i = 1; i <= n; i++) {
    b.model.holdPen(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
    b.sim.runFor(ms(4));
  }
  b.sim.runFor(ms(80));
}

function lift(b: B) {
  b.model.holdPen(null);
  b.sim.runFor(ms(60));
}

describe('Done when: moving a master shape moves all its instances', () => {
  it('the house master’s roof moved with the light pen: every house on the page changes', () => {
    const b = mountHeadless(station);
    const m = b.model;
    const d = m.drawing;
    const insts = [...d.instances.values()].filter((i) => i.picture === m.page);
    expect(insts.length).toBe(3);
    // the master's peak (the roof's top point), and where each instance shows it now
    const peak = [...d.points.values()].find((p) => p.picture === m.house && p.y > 0.1)!;
    const shownPeak = () => insts.map((inst) => d.place(inst, peak.x, peak.y));
    const before = shownPeak();
    // show the master (four times as large), hold the pen on the peak, MOVE it up and right
    m.showPicture(m.house);
    const s = 1 / m.viewScale(m.house);
    touch(b, peak.x * s, peak.y * s);
    expect(m.aimedAt()).toEqual({ kind: 'point', id: peak.id });
    m.press('move');
    glide(b, peak.x * s, peak.y * s, 0.2, 0.62);
    lift(b);
    expect(m.moving).toBeNull();
    // where the pen is, to within the tracking cross's resolution (half its spot spacing)
    const res = PEN_FIELD_RADIUS / 5;
    expect(Math.abs(peak.x - 0.2 / s)).toBeLessThan(res / s);
    expect(Math.abs(peak.y - 0.62 / s)).toBeLessThan(res / s);
    // every instance shows the new peak, moved, turned and scaled as that instance is
    const after = shownPeak();
    insts.forEach((inst, i) => {
      const want = d.place(inst, peak.x, peak.y);
      expect(after[i].x).toBeCloseTo(want.x, 9);
      expect(Math.hypot(after[i].x - before[i].x, after[i].y - before[i].y)).toBeGreaterThan(0.04 * inst.scale);
    });
    // and the page's display file draws them there: spots tagged with each instance lie on its new roof line
    m.showPicture(m.page);
    b.sim.runFor(ms(10));
    for (const inst of insts) {
      const tip = d.place(inst, peak.x, peak.y);
      const near = m.scope.file.filter((sp) => sp.tag.kind === 'instance' && sp.tag.id === inst.id && Math.hypot(sp.x - tip.x, sp.y - tip.y) < 0.005);
      expect(near.length).toBeGreaterThan(0);
    }
    b.dispose();
  });

  it('a master changed directly (no pen) changes its instances the same way', () => {
    const d = new Drawing();
    const page = d.picture('page');
    const sym = d.picture('symbol');
    const sq = d.polyline(sym, [
      [0, 0],
      [0.1, 0],
      [0.1, 0.1],
    ]);
    const a = d.instance(page, sym, 0.5, 0.5, 2, Math.PI / 2);
    const b2 = d.instance(page, sym, -0.5, 0, 1, 0);
    d.move(sq.points[1].id, 0.2, 0);
    const lines = d.elements(page).filter((e) => e.kind === 'line');
    expect(lines.some((e) => e.tag.kind === 'instance' && e.tag.id === a.id && Math.abs(e.x1! - 0.5) < 1e-9 && Math.abs(e.y1! - 0.9) < 1e-9)).toBe(true);
    expect(lines.some((e) => e.tag.kind === 'instance' && e.tag.id === b2.id && Math.abs(e.x1! - -0.3) < 1e-9 && Math.abs(e.y1!) < 1e-9)).toBe(true);
  });
});

describe('Done when: constrained lines stay parallel', () => {
  it('drag one street’s end with the pen: relaxation turns the other to stay parallel, all the way', () => {
    const b = mountHeadless(station);
    const m = b.model;
    const d = m.drawing;
    const p = [...d.constraints.values()].find((c) => c.type === 'P')!;
    // the opening drawing's streets aren't parallel yet: SATISFY is on, and relaxation makes them so
    expect(Math.abs(d.error(p))).toBeGreaterThan(1e-3);
    b.sim.runFor(sec(1));
    expect(Math.abs(d.error(p))).toBeLessThan(1e-4);
    const end = d.p(p.vars[1]);
    touch(b, end.x, end.y);
    expect(m.aimedAt()).toEqual({ kind: 'point', id: end.id });
    m.press('move');
    // drag the end up through 0.4 units, checking the angle between the streets as it goes
    const angle = () => {
      const [a, bb, c, dd] = p.vars.map((v) => d.p(v));
      const t1 = Math.atan2(bb.y - a.y, bb.x - a.x);
      const t2 = Math.atan2(dd.y - c.y, dd.x - c.x);
      return Math.abs(Math.atan2(Math.sin(t1 - t2), Math.cos(t1 - t2)));
    };
    const x0 = end.x;
    const y0 = end.y;
    const worst: number[] = [];
    for (let k = 1; k <= 8; k++) {
      glide(b, x0, y0 + ((k - 1) * 0.4) / 8, x0, y0 + (k * 0.4) / 8, 0.8);
      worst.push(angle());
    }
    lift(b);
    b.sim.runFor(ms(300));
    expect(Math.abs(end.y - (y0 + 0.4))).toBeLessThan(PEN_FIELD_RADIUS / 5);
    // the other street turned with it, and they are parallel to within a hundredth of a degree once settled
    expect(angle()).toBeLessThan((0.01 * Math.PI) / 180);
    // and stayed parallel as the end moved (relaxation keeps up, sweep by sweep)
    expect(Math.max(...worst)).toBeLessThan((0.5 * Math.PI) / 180);
    // the Paper lens shows relaxation steps, each lowering the total error
    expect(b.paper.rows.length).toBeGreaterThan(5);
    b.dispose();
  });

  it('relaxation: each step lowers the total error; a square of constraints settles', () => {
    const d = new Drawing();
    const pg = d.picture('page');
    const q = d.polyline(pg, [
      [0, 0],
      [0.5, 0.05],
      [0.55, 0.45],
      [-0.05, 0.5],
    ], true);
    const [l0, l1, l2, l3] = q.lines;
    d.points.get(q.points[0].id)!.fixed = true;
    d.constrain('H', [l0.a, l0.b]);
    d.constrain('P', [l0.a, l0.b, l2.a, l2.b]);
    d.constrain('Q', [l0.a, l0.b, l1.a, l1.b]);
    d.constrain('M', [l0.a, l0.b, l1.a, l1.b]);
    d.constrain('P', [l1.a, l1.b, l3.a, l3.b]);
    let last = d.totalError();
    for (let i = 0; i < 300; i++) {
      for (const st of d.relaxSweep()) expect(st.totalAfter).toBeLessThanOrEqual(st.totalBefore + 1e-15);
      const now = d.totalError();
      expect(now).toBeLessThanOrEqual(last + 1e-12);
      last = now;
    }
    expect(d.worstError()).toBeLessThan(1e-5);
    // the fixed point never moved
    expect([d.p(q.points[0].id).x, d.p(q.points[0].id).y]).toEqual([0, 0]);
  });

  it('SOLVE: the least-squares move, and the smallest one when the equations leave the point free', () => {
    expect(solve2(1, 0, 1, 2, 3)).toEqual([2, 3]);
    // one equation x + y = 2 (as A = g gᵀ, b = 2 g): the smallest move is (1, 1)
    const [dx, dy] = solve2(1, 1, 1, 2, 2);
    expect(dx).toBeCloseTo(1, 9);
    expect(dy).toBeCloseTo(1, 9);
  });
});

describe('the light pen', () => {
  it('the pen names what it is aimed at by timing: the tag of the spot being shown when its pulse came', () => {
    const b = mountHeadless(station);
    const m = b.model;
    const d = m.drawing;
    const line = [...d.lines.values()].find((l) => l.picture === m.page)!;
    const a = d.p(line.a);
    const c = d.p(line.b);
    touch(b, (a.x + c.x) / 2, (a.y + c.y) / 2);
    expect(m.aimedAt()).toEqual({ kind: 'line', id: line.id });
    // the pulses came during the display of that line's spots
    expect(m.pen.lastHit).not.toBeNull();
    b.dispose();
  });

  it('tracking follows a hand at a normal pace, and loses a pen jerked away (the termination flick)', () => {
    const b = mountHeadless(station, { params: { empty: true } });
    const m = b.model;
    touch(b, 0, 0);
    expect(m.scope.tracking).not.toBeNull();
    glide(b, 0, 0, 0.5, 0.3);
    expect(Math.hypot(m.scope.tracking!.x - 0.5, m.scope.tracking!.y - 0.3)).toBeLessThan(PEN_FIELD_RADIUS / 3);
    let lost = 0;
    m.scope.lost.on(() => lost++);
    lift(b);
    expect(lost).toBe(1);
    expect(m.scope.tracking).toBeNull();
    b.dispose();
  });

  it('DRAW: a line whose far end follows the pen; DRAW again goes on from its end; lifting the pen leaves it', () => {
    const b = mountHeadless(station, { params: { empty: true } });
    const m = b.model;
    touch(b, -0.5, -0.5);
    m.press('draw');
    glide(b, -0.5, -0.5, 0.2, -0.5);
    m.press('draw');
    glide(b, 0.2, -0.5, 0.2, 0.3);
    lift(b);
    const lines = [...m.drawing.lines.values()].filter((l) => l.picture === m.page);
    expect(lines.length).toBe(2);
    // the second line starts where the first ends: one shared point
    expect(lines[1].a).toBe(lines[0].b);
    const end = m.drawing.p(lines[1].b);
    expect(end.x).toBeCloseTo(0.2, 1);
    expect(end.y).toBeCloseTo(0.3, 1);
    // CIRCLE CENTER then DRAW: a circle whose rim follows the pen
    touch(b, 0.5, 0.5);
    m.press('circle');
    m.press('draw');
    glide(b, 0.5, 0.5, 0.65, 0.5);
    lift(b);
    const c = [...m.drawing.circles.values()].filter((k) => k.picture === m.page)[0];
    expect(m.drawing.radius(c)).toBeCloseTo(0.15, 1);
    b.dispose();
  });
});

describe('the mission: a map to your house', () => {
  it('four streets, two kept parallel, a house and a landmark', () => {
    const b = mountHeadless(station, { mission: 'map-to-your-house' });
    const run = b.mission('map-to-your-house');
    const m = b.model;
    expect(m.stats().lines).toBe(0);
    const street = (x0: number, y0: number, x1: number, y1: number) => {
      touch(b, x0, y0);
      m.press('draw');
      glide(b, x0, y0, x1, y1, 1.5);
      lift(b);
    };
    street(-0.8, -0.5, 0.6, -0.55);
    street(-0.8, 0.0, 0.6, 0.1);
    street(-0.4, -0.7, -0.35, 0.5);
    street(0.4, -0.7, 0.45, 0.5);
    // parallel: aim at the first street, press, aim at the second, press
    touch(b, -0.1, -0.525);
    m.press('parallel');
    lift(b);
    touch(b, -0.1, 0.05);
    m.press('parallel');
    lift(b);
    // the house, and a circle
    touch(b, 0.7, 0.3);
    m.press('instance');
    lift(b);
    touch(b, -0.7, 0.6);
    m.press('circle');
    m.press('draw');
    glide(b, -0.7, 0.6, -0.6, 0.6);
    lift(b);
    b.sim.runFor(sec(1));
    run.check();
    expect(run.state.goals).toEqual([true, true, true, true]);
    const wall = station.missions![0].wall.text!({ thread: b.thread, courier: b.courier, message: b.message, sim: b.sim, model: m });
    expect(wall).toMatch(/spots in the display file/);
    expect(wall).toContain('one machine in one lab');
    b.dispose();
  });
});
