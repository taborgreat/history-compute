/**
 * The Wire lens: everything on the medium, live. Draws a WireRecorder:
 * level tracks with marks under them, sequence tracks as arrows between
 * lanes, and byte logs with control characters made visible.
 * Owned by the lead.
 */
import type { Sim } from '../../core/sim';
import { formatDuration, type Time } from '../../core/time';
import { visibleByte, type WireRecorder, type WireTrack, type SequenceTrack } from '../../core/wire';
import { h, clear } from '../../ui/dom';

export interface LensHandle {
  update(): void;
  dispose(): void;
}

/** Left margin for track labels: at least 132 px, wider when labels need it (measured each draw). */
let gutter = 132;
const TRACK_H = 40;
const MARK_ROW = 15;
const LANE_H = 30;
const PALETTE = ['#ffb347', '#6fd3ff', '#7ee081', '#ff8fb1', '#c9a2ff', '#ffe066'];

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function mountWireLens(el: HTMLElement, wire: WireRecorder, sim: Sim): LensHandle {
  let span: Time = wire.span;
  let follow = true;
  let end: Time = sim.now;
  let lastVersion = -1;
  let lastNow = -1;

  const canvas = h('canvas', { class: 'wire-canvas' });
  const empty = h('div', { class: 'lens-empty' }, 'Nothing travels on a wire here yet.');
  const zoomLabel = h('span', { class: 'wire-zoom' });
  const followBtn = h('button', { class: 'btn small', title: 'Keep the newest signal in view' }, 'Live');
  const bytesBox = h('div', { class: 'wire-bytes' });
  const toolbar = h(
    'div',
    { class: 'lens-toolbar' },
    h('button', { class: 'btn small', title: 'Zoom in', onclick: () => zoom(0.5) }, '＋'),
    h('button', { class: 'btn small', title: 'Zoom out', onclick: () => zoom(2) }, '－'),
    zoomLabel,
    followBtn,
    h('span', { class: 'lens-hint' }, 'drag to scroll back · wheel to zoom'),
  );
  const box = h('div', { class: 'wire-lens' }, toolbar, h('div', { class: 'wire-canvas-wrap' }, canvas), bytesBox, empty);
  el.append(box);

  followBtn.addEventListener('click', () => {
    follow = true;
    draw(true);
  });

  const zoom = (f: number) => {
    span = Math.min(Math.max(span * f, 1), 3.6e9 * 48);
    draw(true);
  };

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom(e.deltaY > 0 ? 1.25 : 0.8);
  }, { passive: false });

  let drag: { x: number; end: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, end };
    canvas.setPointerCapture(e.pointerId);
  });
  let hits: Hit[] = [];
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) {
      // hovering an arrow shows its whole label and detail
      const r = canvas.getBoundingClientRect();
      const hit = hitAt(hits, e.clientX - r.left, e.clientY - r.top);
      const title = hit?.text ?? '';
      if (canvas.title !== title) canvas.title = title;
      return;
    }
    const w = canvas.clientWidth - gutter;
    const dt = ((e.clientX - drag.x) / Math.max(1, w)) * span;
    end = Math.min(sim.now, drag.end - dt);
    follow = end >= sim.now - span * 0.01;
    draw(true);
  });
  canvas.addEventListener('pointerup', () => (drag = null));

  const draw = (force = false) => {
    if (!force && wire.version === lastVersion && sim.now === lastNow) return;
    lastVersion = wire.version;
    lastNow = sim.now;
    if (follow) end = sim.now;
    followBtn.classList.toggle('on', follow);
    zoomLabel.textContent = `${formatDuration(span)} across`;
    empty.style.display = wire.empty ? '' : 'none';
    hits = drawCanvas(canvas, wire, end, span);
    drawBytes(bytesBox, wire);
  };

  const ro = new ResizeObserver(() => draw(true));
  ro.observe(canvas);
  draw(true);
  return {
    update: () => draw(),
    dispose() {
      ro.disconnect();
      box.remove();
    },
  };
}

function drawCanvas(canvas: HTMLCanvasElement, wire: WireRecorder, end: Time, span: Time): Hit[] {
  const levelH = wire.tracks.reduce((s, t) => s + TRACK_H + MARK_ROW * marksLayers(t) + 8, 0);
  const seqH = wire.sequences.reduce((s, q) => s + 22 + q.def.lanes.length * LANE_H, 0);
  const cssH = Math.max(60, levelH + seqH + 24);
  const cssW = canvas.clientWidth || 600;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.style.height = cssH + 'px';
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const g = canvas.getContext('2d')!;
  // the label gutter grows to fit the longest label (at most 260 px)
  g.font = '12px system-ui, sans-serif';
  let widest = 0;
  for (const tr of wire.tracks) widest = Math.max(widest, g.measureText(tr.def.label).width);
  g.font = '11px system-ui, sans-serif';
  for (const sq of wire.sequences) for (const lane of sq.def.lanes) widest = Math.max(widest, g.measureText(lane).width + 6);
  gutter = Math.round(Math.min(260, Math.max(132, widest + 24)));
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, cssW, cssH);
  const ink = cssVar('--panel-ink', '#e8e2d6');
  const dim = cssVar('--panel-dim', '#8d877c');
  const grid = cssVar('--panel-line', '#2f2b26');
  const start = end - span;
  const w = cssW - gutter - 8;
  const x = (t: Time) => gutter + ((t - start) / span) * w;

  // time grid
  const step = niceStep(span / 8);
  g.font = '10px ui-monospace, Consolas, monospace';
  g.fillStyle = dim;
  g.strokeStyle = grid;
  g.lineWidth = 1;
  for (let t = Math.max(0, Math.ceil(start / step) * step); t <= end; t += step) {
    const xx = Math.round(x(t)) + 0.5;
    g.beginPath();
    g.moveTo(xx, 0);
    g.lineTo(xx, cssH - 14);
    g.stroke();
    g.fillText(t === 0 ? '0' : formatDuration(t), xx + 3, cssH - 3);
  }

  let y = 6;
  wire.tracks.forEach((tr, i) => {
    const color = tr.def.color ?? PALETTE[i % PALETTE.length];
    drawTrack(g, tr, x, start, end, y, color, ink, dim);
    y += TRACK_H + MARK_ROW * marksLayers(tr) + 8;
  });
  const hits: Hit[] = [];
  wire.sequences.forEach((sq) => {
    drawSequence(g, sq, x, start, end, y, ink, dim, grid, hits, cssW);
    y += 22 + sq.def.lanes.length * LANE_H;
  });
  return hits;
}

function marksLayers(t: WireTrack): number {
  let max = -1;
  for (const m of t.marks) if (m.layer > max) max = m.layer;
  return max + 1;
}

function drawTrack(
  g: CanvasRenderingContext2D,
  tr: WireTrack,
  x: (t: Time) => number,
  start: Time,
  end: Time,
  y0: number,
  color: string,
  ink: string,
  dim: string,
): void {
  const d = tr.def;
  g.fillStyle = ink;
  g.font = '12px system-ui, sans-serif';
  g.fillText(d.label, 8, y0 + 16);
  g.fillStyle = dim;
  g.font = '10px system-ui, sans-serif';
  if (d.kind === 'digital') {
    if (d.high) g.fillText(d.high, 8, y0 + 29);
    if (d.low) g.fillText(d.low, 8 + (d.high ? g.measureText(d.high).width + 6 : 0), y0 + 29);
  } else if (d.unit) g.fillText(d.unit, 8, y0 + 29);

  const top = y0 + 4;
  const bot = y0 + TRACK_H - 6;
  const lo = d.kind === 'analog' ? (d.min ?? 0) : 0;
  const hi = d.kind === 'analog' ? (d.max ?? 1) : 1;
  // values outside the track's range are drawn at its edge, never outside its lane
  const yv = (v: number) => bot - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1)) * (bot - top);
  const s = tr.samples;
  if (s.length) {
    // first sample at or before start
    let i = lowerIndex(s, start);
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.beginPath();
    let v = s[i].t <= start ? s[i].v : s[i].v;
    let px = x(Math.max(start, s[i].t));
    g.moveTo(px, yv(v));
    const fill: [number, number][] = [];
    if (d.kind === 'digital' && v > 0) fill.push([px, 0]);
    for (i = i + 1; i < s.length && s[i].t <= end; i++) {
      const nx = x(s[i].t);
      if (d.kind === 'digital') {
        g.lineTo(nx, yv(v));
        g.lineTo(nx, yv(s[i].v));
        if (v > 0) fill[fill.length - 1][1] = nx;
        if (s[i].v > 0) fill.push([nx, 0]);
      } else if (d.interp === 'linear') g.lineTo(nx, yv(s[i].v));
      else {
        // step: hold the value until the next sample (a switched current is a step, not a ramp)
        g.lineTo(nx, yv(v));
        g.lineTo(nx, yv(s[i].v));
      }
      v = s[i].v;
      px = nx;
    }
    const xe = x(end);
    g.lineTo(xe, yv(v));
    if (d.kind === 'digital' && v > 0 && fill.length) fill[fill.length - 1][1] = xe;
    g.stroke();
    if (d.kind === 'digital') {
      g.globalAlpha = 0.14;
      g.fillStyle = color;
      for (const [a, b] of fill) if (b > a) g.fillRect(a, top, b - a, bot - top);
      g.globalAlpha = 1;
    }
  }
  // marks
  g.font = '11px ui-monospace, Consolas, monospace';
  g.textAlign = 'center';
  for (const m of tr.marks) {
    if (m.t1 < start || m.t0 > end) continue;
    const a = Math.max(x(m.t0), gutter);
    const b = Math.min(x(m.t1), x(end));
    const yy = y0 + TRACK_H + m.layer * MARK_ROW;
    g.strokeStyle = m.color ?? dim;
    g.globalAlpha = 0.6;
    g.beginPath();
    g.moveTo(a + 1, yy + 2);
    g.lineTo(a + 1, yy + 5);
    g.lineTo(b - 1, yy + 5);
    g.lineTo(b - 1, yy + 2);
    g.stroke();
    g.globalAlpha = 1;
    g.fillStyle = m.color ?? (m.layer === 0 ? dim : ink);
    if (b - a > 6 || m.text.length <= 1) g.fillText(m.text, (a + b) / 2, yy + 14);
  }
  g.textAlign = 'left';
}

function drawSequence(
  g: CanvasRenderingContext2D,
  sq: SequenceTrack,
  x: (t: Time) => number,
  start: Time,
  end: Time,
  y0: number,
  ink: string,
  dim: string,
  grid: string,
  hits?: Hit[],
  right = Infinity,
): void {
  g.fillStyle = ink;
  g.font = '12px system-ui, sans-serif';
  g.fillText(sq.def.label, 8, y0 + 14);
  const laneY = new Map<string, number>();
  sq.def.lanes.forEach((lane, i) => {
    const yy = y0 + 22 + i * LANE_H + LANE_H / 2;
    laneY.set(lane, yy);
    g.fillStyle = dim;
    g.font = '11px system-ui, sans-serif';
    g.fillText(lane, 14, yy + 4);
    g.strokeStyle = grid;
    g.setLineDash([3, 4]);
    g.beginPath();
    g.moveTo(gutter, yy);
    g.lineTo(x(end), yy);
    g.stroke();
    g.setLineDash([]);
  });
  g.font = '10px ui-monospace, Consolas, monospace';
  // labels go where they don't cover another (above the arrow, below it, a line further out); one that finds no
  // room is left off, and every arrow shows its whole label and detail on hover
  const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const top = y0 + 18;
  const bottom = y0 + 22 + sq.def.lanes.length * LANE_H;
  const free = (bx0: number, bx1: number, by0: number, by1: number) =>
    by0 >= top && by1 <= bottom && !placed.some((p) => bx0 < p.x1 && bx1 > p.x0 && by0 < p.y1 && by1 > p.y0);
  for (const m of sq.msgs) {
    if (m.t1 < start || m.t0 > end) continue;
    const ya = laneY.get(m.from);
    const yb = laneY.get(m.to);
    if (ya === undefined || yb === undefined) continue;
    const xa = x(m.t0);
    let xb = x(m.t1);
    let yEnd = yb;
    if (m.lost) {
      xb = (xa + xb) / 2;
      yEnd = (ya + yb) / 2;
    }
    g.strokeStyle = m.color ?? (m.lost ? '#ff5a5a' : '#6fd3ff');
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(xa, ya);
    g.lineTo(xb, yEnd);
    g.stroke();
    if (m.lost) {
      g.beginPath();
      g.moveTo(xb - 4, yEnd - 4);
      g.lineTo(xb + 4, yEnd + 4);
      g.moveTo(xb + 4, yEnd - 4);
      g.lineTo(xb - 4, yEnd + 4);
      g.stroke();
    } else {
      const ang = Math.atan2(yEnd - ya, xb - xa);
      g.beginPath();
      g.moveTo(xb, yEnd);
      g.lineTo(xb - 6 * Math.cos(ang - 0.4), yEnd - 6 * Math.sin(ang - 0.4));
      g.lineTo(xb - 6 * Math.cos(ang + 0.4), yEnd - 6 * Math.sin(ang + 0.4));
      g.closePath();
      g.fillStyle = g.strokeStyle;
      g.fill();
    }
    hits?.push({ xa, ya, xb, yb: yEnd, text: m.detail ? `${m.label}: ${m.detail}` : m.label });
    if (!m.label) continue;
    g.fillStyle = ink;
    const lw = g.measureText(m.label).width;
    // to the right of the arrow's middle, or to its left where the newest arrows meet the edge
    let lx = (xa + xb) / 2 + 3;
    if (lx + lw > right - 4) lx = Math.max(gutter + 2, (xa + xb) / 2 - 3 - lw);
    const my = (ya + yEnd) / 2;
    for (const ly of [my - 3, my + 11, my - 15, my + 23]) {
      if (!free(lx - 1, lx + lw + 1, ly - 9, ly + 2)) continue;
      g.fillText(m.label, lx, ly);
      placed.push({ x0: lx - 1, x1: lx + lw + 1, y0: ly - 9, y1: ly + 2 });
      break;
    }
  }
}

/** An arrow as drawn, for hovering. */
interface Hit {
  xa: number;
  ya: number;
  xb: number;
  yb: number;
  text: string;
}

/** The arrow nearest the pointer (within 6 px), if any. */
function hitAt(hits: Hit[], px: number, py: number): Hit | null {
  let best: Hit | null = null;
  let bestD = 6;
  for (const hh of hits) {
    const dx = hh.xb - hh.xa;
    const dy = hh.yb - hh.ya;
    const len2 = dx * dx + dy * dy || 1;
    const u = Math.max(0, Math.min(1, ((px - hh.xa) * dx + (py - hh.ya) * dy) / len2));
    const d = Math.hypot(px - (hh.xa + u * dx), py - (hh.ya + u * dy));
    if (d < bestD) {
      bestD = d;
      best = hh;
    }
  }
  return best;
}

const bytesSeen = new WeakMap<HTMLElement, string>();

function drawBytes(box: HTMLElement, wire: WireRecorder): void {
  if (!wire.byteLogs.length) {
    box.style.display = 'none';
    return;
  }
  box.style.display = '';
  // rebuild only when a log actually changed (the canvas redraws every frame; this is DOM)
  const sig = wire.byteLogs.map((l) => `${l.events.length}:${l.events.at(-1)?.t ?? 0}`).join('|');
  if (bytesSeen.get(box) === sig) return;
  bytesSeen.set(box, sig);
  clear(box);
  for (const log of wire.byteLogs) {
    const ev = log.events.slice(-600);
    const line = h('div', { class: 'bytes-line mono' });
    for (const e of ev) {
      const s = visibleByte(e.byte);
      line.append(h('span', { class: 'byte ' + e.dir + (e.byte < 32 || e.byte === 127 ? ' ctl' : ''), title: `0x${e.byte.toString(16).padStart(2, '0')} at ${formatDuration(e.t)}` }, s));
      if (e.byte === 10) line.append(h('br'));
    }
    box.append(h('div', { class: 'bytes-log' }, h('div', { class: 'bytes-title' }, log.def.label), line));
  }
}

function lowerIndex(s: { t: number }[], t: number): number {
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function niceStep(raw: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-6))));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}
