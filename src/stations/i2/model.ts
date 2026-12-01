/**
 * I2 · Sketchpad and the light pen (1963), headless.
 *
 *   the light pen (the light-pen part) ──▶ pen tracking (the cross) ──▶ the pseudo pen location
 *   the push buttons (DRAW, CIRCLE CENTER, MOVE, DELETE, INSTANCE, STOP, the constraints)
 *        ──▶ the drawing (points, lines, circles, instances, constraints: sketch.ts)
 *        ──▶ relaxation (while the SATISFY toggle is on) ──▶ the display file ──▶ the scope (the crt part)
 *
 * The person holds the pen to the scope; the tracking program follows it with
 * its cross a hundred times a second; the pen's "point of the pencil" (the
 * pseudo pen location) locks onto a point, line or circle it is aimed at.
 * Pressing a button acts on what the pen is aimed at, or attaches something to
 * the pen; pulling the pen away (tracking lost: the termination flick) or STOP
 * leaves it where it is, merged with a point it is aimed at.
 *
 * A side station: it doesn't carry the message; you draw a picture to go with it.
 */
import { decodeAscii, encodeAscii } from '../../codes';
import type { ModelContext, StationModel } from '../../contracts/station';
import type { Doer, StationAdapter, Step } from '../../contracts/thread';
import { Emitter } from '../../core/emitter';
import type { EventHandle } from '../../core/sim';
import { ms, type Time } from '../../core/time';
import { CRT_FACE_UNIT, CrtFace } from '../../parts/crt';
import { LIGHT_PEN_1960S, LightPen } from '../../parts/light-pen';
import { BENCH_ROM, romGlyphRows } from '../../parts/glyphs/rom';
import { AIM_RADIUS, PEN_FIELD_RADIUS, Scope, SPOT_STEP, tagKey, type Spot, type SpotTag } from './display';
import { CONSTRAINT_NAMES, Drawing, type Constraint, type ConstraintType, type PictureId, type RelaxStep, type Thing } from './sketch';

export type ButtonId = 'draw' | 'circle' | 'move' | 'delete' | 'instance' | 'stop' | 'parallel' | 'perpendicular' | 'equal' | 'horv' | 'fix' | 'unfix';

/** The button box (TR 296, Appendix B), the buttons the bench has, with keys on your keyboard. */
export const BUTTONS: { id: ButtonId; label: string; key: string; does: string }[] = [
  { id: 'draw', label: 'DRAW', key: 'd', does: 'a new line from the pen; its far end stays on the pen (after CIRCLE CENTER: a circle)' },
  { id: 'circle', label: 'CIRCLE CENTER', key: 'c', does: 'the centre of a circle where the pen points; DRAW next makes the circle' },
  { id: 'move', label: 'MOVE', key: 'm', does: 'what the pen is aimed at moves with the pen' },
  { id: 'delete', label: 'DELETE', key: 'x', does: 'what the pen is aimed at is removed' },
  { id: 'instance', label: 'INSTANCE', key: 'i', does: 'a new instance of the house master, on the pen' },
  { id: 'stop', label: 'STOP', key: 's', does: 'leave what is moving where it is (as the pen flick does)' },
  { id: 'parallel', label: 'PARALLEL', key: 'p', does: 'aimed at a line: press, then at another line: press again. They stay parallel' },
  { id: 'perpendicular', label: 'PERPENDICULAR', key: 'r', does: 'as PARALLEL, at right angles' },
  { id: 'equal', label: 'EQUAL LENGTH', key: 'e', does: 'as PARALLEL: the two lines stay the same length' },
  { id: 'horv', label: 'HOR / VERT', key: 'h', does: 'the line aimed at stays horizontal or vertical (whichever it is nearer, by a 45° cut-off)' },
  { id: 'fix', label: 'FIX', key: 'f', does: 'the point aimed at must not move when constraints are satisfied' },
  { id: 'unfix', label: 'UNFIX', key: 'u', does: 'every fixed point free again' },
];

export interface Toggles {
  /** Satisfy the constraints (relaxation runs while it is on). */
  satisfy: boolean;
  /** Show the constraints on the drawing, each a small circle with its letter. */
  showConstraints: boolean;
  /** Show the display file in a shuffled order. */
  twinkle: boolean;
  /** Show every eighth spot each pass. */
  interlace: boolean;
}

export type Moving =
  | { kind: 'point'; id: number; line?: number }
  | { kind: 'line'; id: number; lastX: number; lastY: number }
  | { kind: 'circle'; id: number; lastX: number; lastY: number }
  | { kind: 'instance'; id: number; lastX: number; lastY: number };

export interface I2Stats {
  lines: number;
  circles: number;
  instances: number;
  constraints: number;
  spots: number;
  /** A full pass through the display file, µs (the flicker period). */
  cycleUs: number;
  /** Relaxation sweeps and steps done, and the worst error now. */
  sweeps: number;
  steps: number;
  worstError: number;
  /** Pen pulses on drawing spots, and tracking crosses read. */
  penHits: number;
  tracks: number;
}

export interface I2Model extends StationModel {
  readonly drawing: Drawing;
  readonly face: CrtFace;
  readonly pen: LightPen<SpotTag>;
  readonly scope: Scope;
  /** The page, and the master picture of a house its instances show. */
  readonly page: PictureId;
  readonly house: PictureId;
  /** Which picture the scope shows. */
  readonly showing: PictureId;
  showPicture(p: PictureId): void;
  readonly toggles: Toggles;
  setToggle(t: keyof Toggles, on: boolean): void;
  /** The person holds the pen to the scope at a point (scope units, −1..1 across the 7-inch square); null takes it away. */
  holdPen(x: number | null, y?: number): void;
  press(b: ButtonId): void;
  /** The pseudo pen location in the picture shown (its own units), or null when not tracking. */
  pseudo(): { x: number; y: number } | null;
  /** What the pen is aimed at, or null. */
  aimedAt(): Thing | null;
  readonly moving: Moving | null;
  /** A line picked for a two-line constraint, waiting for the second. */
  readonly selected: { line: number; type: ConstraintType } | null;
  /** The circle centre left by CIRCLE CENTER, waiting for DRAW. */
  readonly circleCenter: number | null;
  /** Picture units per scope unit for a picture (the master is shown four times as large, as the knobs would). */
  viewScale(p: PictureId): number;
  readonly changed: Emitter<void>;
  /** The last thing the program did, in words (for the HUD). */
  readonly said: string;
  stats(): I2Stats;
  clearPage(): void;
}

/** Face units per scope unit: the 7-inch square on the crt part's face (its ±1 is CRT_FACE_UNIT, 0.46, of a 0.26 m tube's diameter). */
export const TUBE_DIAMETER = 0.26;
export const K = 0.0889 / (CRT_FACE_UNIT * TUBE_DIAMETER);
/** Relaxation: one sweep this often while the SATISFY toggle is on (assumed). */
export const RELAX_EVERY: Time = ms(20);

export function createI2(ctx: ModelContext): I2Model {
  const { sim, wire, paper, courier } = ctx;
  const changed = new Emitter<void>();
  const drawing = new Drawing();
  const page = drawing.picture('the page');
  const house = drawing.picture('house (a master)');
  buildHouse(drawing, house);
  const face = new CrtFace(sim, { mode: 'points', persistenceUs: ms(120), maxPoints: 12000 });
  const pen = new LightPen<SpotTag>(sim, { ...LIGHT_PEN_1960S, aperture: PEN_FIELD_RADIUS * K });

  // ---- Wire lens: the deflection, what is being shown, the pen ----------------------------------------------
  wire.span = ms(3);
  const wx = wire.track({ id: 'x', label: 'Horizontal deflection (a spot every 20 µs)', kind: 'analog', min: -1, max: 1, color: '#7ee081', interp: 'step' });
  const wy = wire.track({ id: 'y', label: 'Vertical deflection', kind: 'analog', min: -1, max: 1, color: '#6fd3ff', interp: 'step' });
  const wpen = wire.track({ id: 'pen', label: 'Light pen photocell (a pulse when the beam strikes under it)', kind: 'digital', high: 'pulse', low: '—', color: '#ffb347' });
  wpen.bind(pen.photocell);
  const scope = new Scope(sim, face, pen, K, wx, wy, wx);

  // ---- state -------------------------------------------------------------------------------------------------------
  let showing: PictureId = page;
  const toggles: Toggles = { satisfy: true, showConstraints: true, twinkle: false, interlace: false };
  let moving: Moving | null = null;
  let selected: { line: number; type: ConstraintType } | null = null;
  let circleCenter: number | null = null;
  let held = false;
  let said = 'Hold the light pen to the scope.';
  let pseudoPos: { x: number; y: number } | null = null;
  let aimed: Thing | null = null;
  let sweeps = 0;
  let steps = 0;
  let penHits = 0;
  let tracks = 0;
  const offs: (() => void)[] = [];
  const say = (s: string) => {
    said = s;
    changed.emit();
  };
  const viewScale = (p: PictureId) => (p === page ? 1 : 0.25);
  /** scope units → the shown picture's units, and back */
  const toPic = (x: number, y: number) => ({ x: x * viewScale(showing), y: y * viewScale(showing) });
  const toScope = (x: number, y: number) => ({ x: x / viewScale(showing), y: y / viewScale(showing) });

  // ---- the display file -----------------------------------------------------------------------------------------------
  let fileVersion = -1;
  /** Everything that moves with the moving thing: the thing, and the lines and circles built on its points. */
  const movingKeys = (): Set<string> => {
    const keys = new Set<string>();
    const m = moving;
    if (!m) return keys;
    keys.add(tagKey(tagOfMoving(m)));
    if (m.kind === 'instance') return keys;
    const pts: number[] = [];
    if (m.kind === 'point') pts.push(m.id);
    else if (m.kind === 'line') {
      const l = drawing.lines.get(m.id);
      if (l) pts.push(l.a, l.b);
    } else {
      const c = drawing.circles.get(m.id);
      if (c) pts.push(c.c, c.r);
    }
    for (const id of pts) {
      keys.add(`point:${id}`);
      const ring = drawing.ringOf(id);
      for (const l of ring.lines) keys.add(`line:${l.id}`);
      for (const c of ring.circles) keys.add(`circle:${c.id}`);
    }
    return keys;
  };
  const rebuild = () => {
    const spots: Spot[] = [];
    const s = viewScale(showing);
    const step = SPOT_STEP * s;
    const add = (x: number, y: number, tag: SpotTag) => spots.push({ x: x / s, y: y / s, tag });
    const hidden = movingKeys();
    for (const e of drawing.elements(showing)) {
      // what is moving is shown, but tagged so the pen can't see it (moving parts are invisible to the pen)
      const tag: SpotTag = hidden.has(tagKey(e.tag)) ? { kind: 'pseudo' } : e.tag;
      if (e.kind === 'line') {
        const len = Math.hypot(e.x1! - e.x0, e.y1! - e.y0);
        const n = Math.max(1, Math.round(len / step));
        for (let i = 0; i <= n; i++) add(e.x0 + ((e.x1! - e.x0) * i) / n, e.y0 + ((e.y1! - e.y0) * i) / n, tag);
      } else {
        const n = Math.max(8, Math.round((2 * Math.PI * e.r!) / step));
        for (let i = 0; i < n; i++) add(e.x0 + e.r! * Math.cos((2 * Math.PI * i) / n), e.y0 + e.r! * Math.sin((2 * Math.PI * i) / n), tag);
      }
    }
    // the line picked for a two-line constraint shows twice as bright (shown twice each pass)
    if (selected) {
      const l = drawing.lines.get(selected.line);
      if (l && l.picture === showing) {
        const a = drawing.p(l.a);
        const b = drawing.p(l.b);
        const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
        for (let i = 0; i <= n; i++) add(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n, { kind: 'line', id: l.id });
      }
    }
    if (toggles.showConstraints) for (const c of drawing.constraints.values()) if (c.picture === showing) constraintMark(drawing, c, s, add);
    // the pseudo pen location: a bright dot, the point of the pencil
    if (pseudoPos) for (let i = 0; i < 4; i++) add(pseudoPos.x, pseudoPos.y, { kind: 'pseudo' });
    if (toggles.twinkle) {
      for (let i = spots.length - 1; i > 0; i--) {
        const j = Math.floor(sim.rng.next() * (i + 1));
        [spots[i], spots[j]] = [spots[j], spots[i]];
      }
    }
    scope.file = spots;
    scope.interlace = toggles.interlace;
    fileVersion = drawing.version;
  };
  const refresh = () => {
    rebuild();
    changed.emit();
  };

  // ---- aiming: what the pen sees, and the pseudo pen location ---------------------------------------------------------
  const computeAim = () => {
    const tr = scope.tracking;
    if (!tr) {
      pseudoPos = null;
      aimed = null;
      return;
    }
    const at = toPic(tr.x, tr.y);
    const r = AIM_RADIUS * viewScale(showing);
    const hidden = movingKeys();
    // the parts seen in the last pass of the display (from the tags of the spots the pen pulsed on)
    const things = new Map<string, Thing>();
    for (const s of scope.seenLastCycle) {
      const t = s.tag;
      if (t.kind === 'cross' || t.kind === 'pseudo' || t.kind === 'mark') continue;
      if (hidden.has(tagKey(t))) continue;
      things.set(tagKey(t), t);
    }
    let best: { thing: Thing; x: number; y: number; d: number; rank: number } | null = null;
    const consider = (thing: Thing, rank: number) => {
      const n = drawing.nearest(thing, at.x, at.y);
      if (!n || n.d > r) return;
      if (!best || rank < best.rank || (rank === best.rank && n.d < best.d)) best = { thing, x: n.x, y: n.y, d: n.d, rank };
    };
    for (const t of things.values()) {
      // the end points of a line or a circle's centre and rim are points to lock onto, before the line itself
      if (t.kind === 'line') {
        const l = drawing.lines.get(t.id);
        if (l) for (const p of [l.a, l.b]) if (!hidden.has(`point:${p}`)) consider({ kind: 'point', id: p }, 0);
        consider(t, 1);
      } else if (t.kind === 'circle') {
        const c = drawing.circles.get(t.id);
        if (c) for (const p of [c.c, c.r]) if (!hidden.has(`point:${p}`)) consider({ kind: 'point', id: p }, 0);
        consider(t, 1);
      } else consider(t, 2);
    }
    const b = best as { thing: Thing; x: number; y: number } | null;
    aimed = b ? b.thing : null;
    pseudoPos = b ? { x: b.x, y: b.y } : at;
  };

  // pen tracking: follow the pen; whatever is attached to it follows the pseudo pen location
  offs.push(
    scope.tracked.on(() => {
      tracks++;
      computeAim();
      const p = pseudoPos;
      if (p && moving) {
        if (moving.kind === 'point') drawing.move(moving.id, p.x, p.y);
        else {
          const dx = p.x - moving.lastX;
          const dy = p.y - moving.lastY;
          moving.lastX = p.x;
          moving.lastY = p.y;
          if (moving.kind === 'line') {
            const l = drawing.lines.get(moving.id);
            if (l) for (const id of [l.a, l.b]) drawing.move(id, drawing.p(id).x + dx, drawing.p(id).y + dy);
          } else if (moving.kind === 'circle') {
            const c = drawing.circles.get(moving.id);
            if (c) for (const id of [c.c, c.r]) drawing.move(id, drawing.p(id).x + dx, drawing.p(id).y + dy);
          } else {
            const inst = drawing.instances.get(moving.id);
            if (inst) {
              inst.x += dx;
              inst.y += dy;
              drawing.version++;
            }
          }
        }
      }
      refresh();
    }),
    scope.lost.on(() => {
      // the termination flick: leave what is moving where it is
      terminate('the pen moved off too fast (the flick): what was moving stays where it is');
      pseudoPos = null;
      aimed = null;
      // a person still holding the pen to the screen inks up again where it is (assumed)
      if (held && pen.aim) scope.inkUp(pen.aim.x / K, pen.aim.y / K);
      refresh();
    }),
    pen.hit.on((h) => {
      if (h.item && h.item.kind !== 'cross') penHits++;
    }),
  );

  /** Leave the moving thing; merge a moved point with the point it is aimed at. */
  const terminate = (why: string) => {
    const m = moving;
    if (!m) return;
    moving = null;
    if (m.kind === 'point' && aimed?.kind === 'point' && aimed.id !== m.id && drawing.points.get(aimed.id)?.picture === drawing.points.get(m.id)?.picture) {
      merge(m.id, aimed.id);
      say(`${why}; merged with the point it was aimed at`);
    } else say(why);
    // a line drawn to nothing is dropped
    for (const [id, l] of drawing.lines) {
      const a = drawing.points.get(l.a);
      const b = drawing.points.get(l.b);
      if (l.a === l.b || (a && b && Math.hypot(a.x - b.x, a.y - b.y) < 1e-6)) drawing.remove({ kind: 'line', id });
    }
    refresh();
  };

  /** Point `from` becomes point `into` everywhere (Sketchpad merged a dropped point with one it was aimed at). */
  const merge = (from: number, into: number) => {
    for (const l of drawing.lines.values()) {
      if (l.a === from) l.a = into;
      if (l.b === from) l.b = into;
    }
    for (const c of drawing.circles.values()) {
      if (c.c === from) c.c = into;
      if (c.r === from) c.r = into;
    }
    for (const c of drawing.constraints.values()) c.vars = c.vars.map((v) => (v === from ? into : v));
    drawing.points.delete(from);
    drawing.version++;
  };

  // ---- relaxation while SATISFY is on ---------------------------------------------------------------------------------------
  paper.define('Relaxation: one variable at a time', [
    { key: 'point', label: 'Variable', hint: 'the point re-evaluated this step', predict: false },
    { key: 'cons', label: 'Constraints on it', hint: 'every constraint whose error depends on this point', predict: false },
    { key: 'before', label: 'Errors before', hint: 'each constraint’s error (zero when met), in inches' },
    { key: 'move', label: 'Moved by', hint: 'the least-mean-squares fit to the linearized constraints, in inches' },
    { key: 'after', label: 'Errors after', hint: 'the same constraints’ errors at the new place' },
    { key: 'total', label: 'Total error', hint: 'sum of the squared errors of every constraint in the picture (inches²)' },
  ]);
  const inch = (v: number) => v / (2 / 7);
  const heldSet = (): Set<number> => {
    const s = new Set<number>();
    if (moving?.kind === 'point') s.add(moving.id);
    if (moving?.kind === 'line') {
      const l = drawing.lines.get(moving.id);
      if (l) s.add(l.a).add(l.b);
    }
    if (moving?.kind === 'circle') {
      const c = drawing.circles.get(moving.id);
      if (c) s.add(c.c).add(c.r);
    }
    return s;
  };
  const relax = () => {
    if (!toggles.satisfy || !drawing.constraints.size) return;
    for (const pic of [page, house]) {
      if (drawing.worstError(pic) < 1e-6) continue;
      const done: RelaxStep[] = drawing.relaxSweep(heldSet(), pic);
      sweeps++;
      steps += done.length;
      const total = drawing.totalError(pic);
      for (const st of done) {
        if (Math.abs(st.dx) + Math.abs(st.dy) < 1e-7) continue;
        paper.row({
          point: `point ${st.point}`,
          cons: st.constraints.map((id) => `${drawing.constraints.get(id)?.type ?? '?'}${id}`).join(' '),
          before: st.before.map((e) => inch(e).toFixed(3)).join(' '),
          move: `${inch(st.dx).toFixed(3)}, ${inch(st.dy).toFixed(3)}`,
          after: st.after.map((e) => inch(e).toFixed(3)).join(' '),
          total: (total / (INCH2 * 1)).toFixed(5),
        });
      }
    }
    if (drawing.version !== fileVersion) refresh();
  };
  const stopRelax = sim.every(RELAX_EVERY, relax, 'Sketchpad relaxes the constraints');

  // ---- buttons ------------------------------------------------------------------------------------------------------------
  const pseudoOrNull = () => pseudoPos;
  const press = (b: ButtonId) => {
    const p = pseudoOrNull();
    const need = (what: string): boolean => {
      if (p) return true;
      say(`${what}: hold the light pen to the scope first`);
      return false;
    };
    switch (b) {
      case 'draw': {
        if (!need('DRAW')) return;
        // DRAW while drawing a line: leave its end there, and the new line goes on from it
        const cont = moving?.kind === 'point' && moving.line !== undefined ? moving.id : null;
        const into = aimed?.kind === 'point' ? aimed.id : null;
        if (moving) terminate('DRAW: the last line is left where it is');
        const q = pseudoPos!;
        if (circleCenter !== null && drawing.points.has(circleCenter)) {
          const rim = drawing.point(showing, q.x, q.y);
          const c = drawing.circle(showing, circleCenter, rim.id);
          circleCenter = null;
          moving = { kind: 'point', id: rim.id };
          say(`DRAW: circle ${c.id}; its rim follows the pen until you lift the pen or press STOP`);
        } else {
          const start = cont !== null ? (drawing.points.has(cont) ? cont : (into ?? drawing.point(showing, q.x, q.y).id)) : aimed?.kind === 'point' ? aimed.id : drawing.point(showing, q.x, q.y).id;
          const end = drawing.point(showing, q.x, q.y);
          const l = drawing.line(showing, start, end.id);
          moving = { kind: 'point', id: end.id, line: l.id };
          say(`DRAW: line ${l.id}; its far end follows the pen until you lift the pen or press STOP (DRAW again goes on from there)`);
        }
        break;
      }
      case 'circle': {
        if (!need('CIRCLE CENTER')) return;
        circleCenter = aimed?.kind === 'point' ? aimed.id : drawing.point(showing, p!.x, p!.y).id;
        say('CIRCLE CENTER: the centre is left here. Now DRAW: the circle’s rim follows the pen');
        break;
      }
      case 'move': {
        if (!need('MOVE')) return;
        const a = aimed;
        if (!a) return say('MOVE: the pen isn’t aimed at anything');
        if (a.kind === 'point') moving = { kind: 'point', id: a.id };
        else if (a.kind === 'line' || a.kind === 'circle' || a.kind === 'instance') moving = { kind: a.kind, id: a.id, lastX: p!.x, lastY: p!.y };
        else return;
        say(`MOVE: ${a.kind} ${a.id} moves with the pen`);
        break;
      }
      case 'delete': {
        const a = aimed;
        if (!a) return say('DELETE: the pen isn’t aimed at anything');
        drawing.remove(a);
        if (selected && !drawing.lines.has(selected.line)) selected = null;
        aimed = null;
        say(`DELETE: ${a.kind} ${a.id} removed`);
        break;
      }
      case 'instance': {
        if (!need('INSTANCE')) return;
        if (showing === house) return say('INSTANCE: a picture can’t contain an instance of itself');
        if (moving) terminate('INSTANCE: the last thing is left where it is');
        const inst = drawing.instance(showing, house, p!.x, p!.y, 1, 0);
        moving = { kind: 'instance', id: inst.id, lastX: p!.x, lastY: p!.y };
        say(`INSTANCE: instance ${inst.id} of the house; it moves with the pen until you lift it or press STOP`);
        break;
      }
      case 'stop':
        terminate('STOP: left where it is');
        break;
      case 'parallel':
      case 'perpendicular':
      case 'equal': {
        const type: ConstraintType = b === 'parallel' ? 'P' : b === 'perpendicular' ? 'Q' : 'M';
        const a = aimed;
        if (a?.kind !== 'line') return say(`${b.toUpperCase()}: aim the pen at a line`);
        if (!selected || selected.type !== type) {
          selected = { line: a.id, type };
          say(`${CONSTRAINT_NAMES[type].toUpperCase()}: line ${a.id} picked; now aim at the other line and press again`);
          break;
        }
        if (selected.line === a.id) return say('That is the same line: aim at the other one');
        const l1 = drawing.lines.get(selected.line);
        const l2 = drawing.lines.get(a.id)!;
        selected = null;
        if (!l1) return;
        const c = drawing.constrain(type, [l1.a, l1.b, l2.a, l2.b]);
        say(`${CONSTRAINT_NAMES[type]}: constraint ${type}${c.id} between lines ${l1.id} and ${l2.id}${toggles.satisfy ? '; relaxation satisfies it' : ' (turn SATISFY on to satisfy it)'}`);
        break;
      }
      case 'horv': {
        const a = aimed;
        if (a?.kind !== 'line') return say('HOR / VERT: aim the pen at a line');
        const l = drawing.lines.get(a.id)!;
        const pa = drawing.p(l.a);
        const pb = drawing.p(l.b);
        const type: ConstraintType = Math.abs(pb.x - pa.x) >= Math.abs(pb.y - pa.y) ? 'H' : 'V';
        drawing.constrain(type, [l.a, l.b]);
        say(`HOR / VERT: line ${l.id} is to stay ${CONSTRAINT_NAMES[type]}`);
        break;
      }
      case 'fix': {
        const a = aimed;
        const ids = a?.kind === 'point' ? [a.id] : a?.kind === 'line' ? [drawing.lines.get(a.id)!.a, drawing.lines.get(a.id)!.b] : [];
        if (!ids.length) return say('FIX: aim the pen at a point or a line');
        for (const id of ids) drawing.points.get(id)!.fixed = true;
        drawing.version++;
        say(`FIX: point${ids.length > 1 ? 's' : ''} ${ids.join(', ')} will not move during constraint satisfaction`);
        break;
      }
      case 'unfix':
        for (const pt of drawing.points.values()) pt.fixed = false;
        drawing.version++;
        say('UNFIX: every point is free again');
        break;
    }
    refresh();
  };

  // ---- the adapter (a side station: it shows the message, it doesn't carry it) ----------------------------------------------
  const does: Record<Step, Doer> = {
    write: 'person', // you draw a picture to go with the message
    encode: 'none',
    send: 'none',
    carry: 'none',
    route: 'none',
    hold: 'none',
    deliver: 'none',
    decode: 'none',
    understand: 'none',
    reply: 'none',
  };
  const adapter: StationAdapter = {
    does,
    code: 'none: the drawing is points, lines, circles and constraints in the TX-2’s memory',
    encode: (t) => encodeAscii(t, { version: 1967 }),
    decode: (u) => decodeAscii(u, { version: 1967 }),
  };
  void courier;

  // ---- the opening drawing: two streets kept parallel, a roundabout, three houses -------------------------------------------
  const seedPage = () => {
    const s1 = drawing.polyline(page, [
      [-0.75, -0.35],
      [0.7, -0.45],
    ]);
    const s2 = drawing.polyline(page, [
      [-0.7, 0.2],
      [0.75, 0.05],
    ]);
    drawing.constrain('P', [s1.points[0].id, s1.points[1].id, s2.points[0].id, s2.points[1].id]);
    const c = drawing.point(page, 0.45, 0.55);
    const r = drawing.point(page, 0.6, 0.55);
    drawing.circle(page, c.id, r.id);
    drawing.instance(page, house, -0.45, -0.05, 1, 0);
    drawing.instance(page, house, 0.0, -0.1, 1, 0);
    drawing.instance(page, house, -0.1, 0.5, 1.4, 0.15);
    // not yet satisfied: with SATISFY on, the streets turn parallel in the first moments, relaxation step by step (the Paper lens)
  };
  if (ctx.params.empty !== true) seedPage();
  rebuild();

  const model: I2Model = {
    drawing,
    face,
    pen,
    scope,
    page,
    house,
    get showing() {
      return showing;
    },
    showPicture(p: PictureId) {
      if (p === showing) return;
      terminate('the scope changes picture: what was moving stays');
      selected = null;
      circleCenter = null;
      showing = p;
      say(p === house ? 'The scope shows the house master, four times as large: change it, and every instance changes' : 'The scope shows the page');
      refresh();
    },
    toggles,
    setToggle(t: keyof Toggles, on: boolean) {
      toggles[t] = on;
      refresh();
    },
    holdPen(x: number | null, y?: number) {
      if (x === null) {
        held = false;
        pen.aimAt(null);
        return;
      }
      held = true;
      pen.aimAt(x * K, (y ?? 0) * K);
      // touching the scope inks up where the pen is (Sketchpad needed it touched to a spot of the drawing)
      if (!scope.tracking) {
        scope.inkUp(x, y ?? 0);
        computeAim();
        refresh();
      }
    },
    press,
    pseudo: () => pseudoPos,
    aimedAt: () => aimed,
    get moving() {
      return moving;
    },
    get selected() {
      return selected;
    },
    get circleCenter() {
      return circleCenter;
    },
    viewScale,
    changed,
    get said() {
      return said;
    },
    stats(): I2Stats {
      return {
        lines: [...drawing.lines.values()].filter((l) => l.picture === page).length,
        circles: [...drawing.circles.values()].filter((c) => c.picture === page).length,
        instances: [...drawing.instances.values()].filter((i) => i.picture === page).length,
        constraints: [...drawing.constraints.values()].filter((c) => c.picture === page).length,
        spots: scope.file.length,
        cycleUs: scope.cycleUs(),
        sweeps,
        steps,
        worstError: drawing.worstError(),
        penHits,
        tracks,
      };
    },
    clearPage() {
      moving = null;
      selected = null;
      circleCenter = null;
      for (const l of [...drawing.lines.values()]) if (l.picture === page) drawing.remove({ kind: 'line', id: l.id });
      for (const c of [...drawing.circles.values()]) if (c.picture === page) drawing.remove({ kind: 'circle', id: c.id });
      for (const i of [...drawing.instances.values()]) if (i.picture === page) drawing.remove({ kind: 'instance', id: i.id });
      for (const p of [...drawing.points.values()]) if (p.picture === page) drawing.points.delete(p.id);
      drawing.version++;
      refresh();
    },
    adapter,
    state: () => ({
      showing: showing === page ? 'the page' : 'the house master',
      tracking: !!scope.tracking,
      pseudo: pseudoPos ? `${pseudoPos.x.toFixed(3)}, ${pseudoPos.y.toFixed(3)}` : '—',
      aimed: aimed ? `${aimed.kind} ${aimed.id}` : '—',
      moving: moving ? `${moving.kind} ${moving.id}` : '—',
      ...model.stats(),
    }),
    dispose() {
      stopRelax();
      for (const off of offs) off();
      scope.dispose();
      pen.dispose();
      changed.clear();
    },
  };
  return model;
}

const INCH2 = (2 / 7) ** 2;

function tagOfMoving(m: Moving): SpotTag {
  if (m.kind === 'point') return m.line !== undefined ? { kind: 'line', id: m.line } : { kind: 'point', id: m.id };
  return { kind: m.kind, id: m.id };
}

/** The house master: a square, a roof, a door. In its own units (the instance's scale makes it bigger or smaller). */
function buildHouse(d: Drawing, pic: PictureId): void {
  const wall = d.polyline(pic, [
    [-0.06, -0.06],
    [0.06, -0.06],
    [0.06, 0.04],
    [-0.06, 0.04],
  ], true);
  const peak = d.point(pic, 0, 0.11);
  d.line(pic, wall.points[3].id, peak.id);
  d.line(pic, peak.id, wall.points[2].id);
  d.polyline(pic, [
    [-0.015, -0.06],
    [-0.015, -0.01],
    [0.015, -0.01],
    [0.015, -0.06],
  ]);
}

/** A constraint shown on the drawing: a small circle with its letter in it, from the character ROM's dots. */
function constraintMark(d: Drawing, c: Constraint, s: number, add: (x: number, y: number, tag: SpotTag) => void): void {
  const pts = c.vars.map((v) => d.points.get(v)).filter((p) => !!p);
  if (!pts.length) return;
  // beside the middle of its first line (or its point)
  let x = pts[0]!.x;
  let y = pts[0]!.y;
  if (pts.length >= 2 && c.type !== 'L' && c.type !== 'C') {
    x = (pts[0]!.x + pts[1]!.x) / 2;
    y = (pts[0]!.y + pts[1]!.y) / 2;
  }
  const R = 0.035 * s;
  x += R * 1.4;
  y += R * 1.4;
  const tag: SpotTag = { kind: 'mark', id: c.id };
  for (let i = 0; i < 24; i++) add(x + R * Math.cos((i / 24) * 2 * Math.PI), y + R * Math.sin((i / 24) * 2 * Math.PI), tag);
  const letter = c.type === 'Q' ? 'P' : c.type === 'V' ? 'H' : c.type;
  const rows = romGlyphRows(BENCH_ROM, letter.charCodeAt(0));
  const dot = (R * 1.2) / 8;
  rows.forEach((row, r) => {
    for (let k = 0; k < 8; k++) if (row[k] === '#') add(x + (k - 3.5) * dot, y + (4.5 - r) * dot, tag);
  });
}
