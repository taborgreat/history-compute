/**
 * One column of the relay adder drawn as its contact network, live: every
 * contact of relays A, B and C (the carry in) in its place, open or closed as
 * it stands now, and the path of closed contacts from + to the sum lamp and to
 * the carry drawn in current's colour. For the Code lens and the Inside view.
 */
import { drawContact } from '../../parts/logic/symbol';
import type { RelayAdder, WiredContact } from '../../parts/logic/relay-face';

type P = [number, number];

/** Where each point of the recipes sits, in a 640 × 360 drawing. '+' is drawn once per network. */
const FULL: Record<string, P> = { '+s': [44, 70], p0: [200, 40], p1: [200, 100], q0: [380, 40], q1: [380, 100], sum: [548, 70], '+c': [44, 252], r1: [200, 212], r0: [200, 292], t: [380, 252], carry: [548, 212] };
const HALF: Record<string, P> = { '+s': [44, 70], w0: [250, 40], w1: [250, 100], sum: [500, 70], '+c': [44, 252], k: [280, 252], carry: [500, 252] };
const SUM_POINTS = new Set(['p0', 'p1', 'q0', 'q1', 'w0', 'w1', 'sum']);

export interface SchematicOptions {
  /** Column number, for the relay names (A2, B2, C2). */
  column: number;
  /** Width and height to draw into (the layout is scaled from 640 × 360). */
  w: number;
  h: number;
  /** What the carry goes to: 'carry relay C3' or 'lamp S4'. */
  carryTo: string;
  title?: string;
}

const INK = '#e9e1cf';
const DIM = '#8f877a';
const LIVE = '#ffb347';

export function drawColumn(ctx: CanvasRenderingContext2D, adder: RelayAdder, o: SchematicOptions): void {
  const s = Math.min(o.w / 640, o.h / 360);
  const L = adder.half ? HALF : FULL;
  ctx.save();
  ctx.fillStyle = '#17150f';
  ctx.fillRect(0, 0, o.w, o.h);
  ctx.scale(s, s);
  const live = new Set<WiredContact>([...adder.network.path('sum'), ...adder.network.path('carry')]);
  const names = ['A', 'B', 'C'].map((x) => `${x}${o.column}`);
  const pos = (c: WiredContact, end: 'from' | 'to'): P => {
    const p = c.spec[end];
    if (p !== '+') return L[p];
    const other = end === 'from' ? c.spec.to : c.spec.from;
    return SUM_POINTS.has(other) ? L['+s'] : L['+c'];
  };
  // contacts, each along its segment
  for (const c of adder.network.contacts) {
    const a = pos(c, 'from');
    const b = pos(c, 'to');
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    ctx.save();
    ctx.translate(a[0], a[1]);
    ctx.rotate(ang);
    const isLive = live.has(c);
    ctx.strokeStyle = isLive ? LIVE : DIM;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(len * 0.3, 0);
    ctx.moveTo(len * 0.7, 0);
    ctx.lineTo(len, 0);
    ctx.stroke();
    drawContact(ctx, { x: len * 0.3, y: 0, len: len * 0.4, kind: c.spec.kind, closed: c.sw.closed, color: INK, live: isLive, liveColor: LIVE });
    // the relay's name over the contact, upright
    ctx.translate(len / 2, -16);
    ctx.rotate(-ang);
    ctx.fillStyle = isLive ? LIVE : INK;
    ctx.font = '600 15px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${names[c.spec.relay]}${c.spec.kind === 'NC' ? '′' : ''}`, 0, 0);
    ctx.restore();
  }
  // the points
  ctx.fillStyle = INK;
  for (const [k, p] of Object.entries(L)) {
    ctx.beginPath();
    ctx.arc(p[0], p[1], k.startsWith('+') || k === 'sum' || k === 'carry' ? 6 : 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.fillText('+', L['+s'][0] - 12, L['+s'][1]);
  ctx.fillText('+', L['+c'][0] - 12, L['+c'][1]);
  ctx.textAlign = 'left';
  const sumOn = adder.sum.value;
  const carryOn = adder.carry.value;
  ctx.fillStyle = sumOn ? LIVE : INK;
  ctx.fillText(`→ lamp S${o.column}${sumOn ? ': lit' : ''}`, L.sum[0] + 12, L.sum[1]);
  ctx.fillStyle = carryOn ? LIVE : INK;
  ctx.fillText(`→ ${o.carryTo}${carryOn ? ': carry!' : ''}`, L.carry[0] + 12, L.carry[1]);
  ctx.fillStyle = DIM;
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText(adder.half ? 'sum = A ⊕ B' : 'sum = A ⊕ B ⊕ C  (the staircase with a crossover)', 44, 160);
  ctx.fillText(adder.half ? 'carry = A·B' : 'carry = A·B + C·(A ⊕ B)', 44, 336);
  if (o.title) {
    ctx.fillStyle = INK;
    ctx.font = '600 17px system-ui, sans-serif';
    ctx.fillText(o.title, 44, 14);
  }
  ctx.restore();
}
