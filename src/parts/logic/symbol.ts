/**
 * The gates as SYMBOLS: the distinctive shapes engineers draw (standardised in
 * the United States in the 1960s as MIL-STD-806B, later IEEE Std 91), on any
 * 2D canvas: a Code lens, a chalkboard, a stage.surface. No three.js, no DOM
 * beyond the canvas context you pass in.
 *
 *   const pins = drawGate(ctx, 'NAND', { x: 40, y: 20, size: 60, lit: [true, false], out: true });
 *   // pins.inputs[i], pins.output: where to draw wires to
 *
 * The shapes are later than the relay circuits they describe: Shannon (1938)
 * and Stibitz drew contacts, not gates. The symbol face is how the same rule
 * is drawn today.
 */
import type { GateKind } from './gates';

export interface GateDrawOptions {
  x: number;
  y: number;
  /** Height of the body in pixels; the width is about 1.3 times it. */
  size: number;
  /** Number of inputs drawn (default 2, or 1 for NOT and BUF). */
  inputs?: number;
  stroke?: string;
  fill?: string;
  /** Colour for a wire carrying a 1. */
  onColor?: string;
  /** Which input leads carry a 1 (drawn lit). */
  lit?: boolean[];
  /** The output carries a 1. */
  out?: boolean;
  /** Write the gate's name inside. */
  label?: boolean;
  lineWidth?: number;
}

export interface GatePins {
  inputs: { x: number; y: number }[];
  output: { x: number; y: number };
  /** The body's bounding box. */
  box: { x: number; y: number; w: number; h: number };
}

/** Draw a gate symbol with short input and output leads. */
export function drawGate(ctx: CanvasRenderingContext2D, kind: GateKind, o: GateDrawOptions): GatePins {
  const h = o.size;
  const w = h * 1.3;
  const lead = h * 0.35;
  const x0 = o.x + lead;
  const y0 = o.y;
  const yc = y0 + h / 2;
  const one = kind === 'NOT' || kind === 'BUF';
  const n = o.inputs ?? (one ? 1 : 2);
  const stroke = o.stroke ?? '#e8e2d4';
  const fill = o.fill ?? 'rgba(255,255,255,0.04)';
  const on = o.onColor ?? '#7ee081';
  const lw = o.lineWidth ?? Math.max(1.5, h / 22);
  const bubble = kind === 'NOT' || kind === 'NAND' || kind === 'NOR' || kind === 'XNOR';
  const orLike = kind === 'OR' || kind === 'NOR' || kind === 'XOR' || kind === 'XNOR';
  const xorLike = kind === 'XOR' || kind === 'XNOR';
  const br = h * 0.09;
  ctx.save();
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // the body
  ctx.beginPath();
  let tipX: number;
  if (one) {
    const tw = w * 0.78;
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + tw, yc);
    ctx.lineTo(x0, y0 + h);
    ctx.closePath();
    tipX = x0 + tw;
  } else if (orLike) {
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x0 + w * 0.55, y0, x0 + w, yc);
    ctx.quadraticCurveTo(x0 + w * 0.55, y0 + h, x0, y0 + h);
    ctx.quadraticCurveTo(x0 + w * 0.28, yc, x0, y0);
    ctx.closePath();
    tipX = x0 + w;
  } else {
    // AND, NAND: a flat back and a round front
    const r = h / 2;
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + w - r, y0);
    ctx.arc(x0 + w - r, yc, r, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(x0, y0 + h);
    ctx.closePath();
    tipX = x0 + w;
  }
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.stroke();
  if (xorLike) {
    ctx.beginPath();
    const off = h * 0.16;
    ctx.moveTo(x0 - off, y0);
    ctx.quadraticCurveTo(x0 - off + w * 0.28, yc, x0 - off, y0 + h);
    ctx.stroke();
  }
  let outX = tipX;
  if (bubble) {
    ctx.beginPath();
    ctx.arc(tipX + br, yc, br, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.stroke();
    outX = tipX + br * 2;
  }

  // leads
  const inputs: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const y = n === 1 ? yc : y0 + h * (0.22 + (0.56 * i) / (n - 1));
    // OR-like backs are curved: the lead meets the curve
    const u = (y - y0) / h;
    const backX = orLike ? x0 + w * 0.28 * 2 * u * (1 - u) - (xorLike ? h * 0.16 : 0) : x0;
    ctx.beginPath();
    ctx.strokeStyle = o.lit?.[i] ? on : stroke;
    ctx.moveTo(o.x, y);
    ctx.lineTo(backX, y);
    ctx.stroke();
    inputs.push({ x: o.x, y });
  }
  ctx.beginPath();
  ctx.strokeStyle = o.out ? on : stroke;
  ctx.moveTo(outX, yc);
  ctx.lineTo(outX + lead, yc);
  ctx.stroke();

  if (o.label) {
    ctx.fillStyle = stroke;
    ctx.font = `${Math.round(h * 0.24)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lx = one ? x0 + w * 0.3 : orLike ? x0 + w * 0.48 : x0 + w * 0.42;
    ctx.fillText(kind === 'BUF' ? '' : kind, lx, yc);
  }
  ctx.restore();
  return { inputs, output: { x: outX + lead, y: yc }, box: { x: o.x, y: y0, w: outX + lead - o.x, h } };
}

/** A relay contact as drawn on a circuit diagram: a make (front, NO) or break (back, NC) contact, open or closed. */
export function drawContact(
  ctx: CanvasRenderingContext2D,
  o: { x: number; y: number; len: number; kind: 'NO' | 'NC'; closed: boolean; color?: string; live?: boolean; liveColor?: string; label?: string },
): { a: { x: number; y: number }; b: { x: number; y: number } } {
  const c = o.live ? (o.liveColor ?? '#ffb347') : (o.color ?? '#e8e2d4');
  const a = { x: o.x, y: o.y };
  const b = { x: o.x + o.len, y: o.y };
  const p = o.len * 0.3;
  ctx.save();
  ctx.strokeStyle = c;
  ctx.fillStyle = c;
  ctx.lineWidth = Math.max(1.5, o.len / 18);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(a.x + p, a.y);
  ctx.moveTo(b.x - p, b.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  // the blade: hinged at the left contact, touching the right one when closed
  const hx = a.x + p;
  const tx = b.x - p;
  const lift = o.closed ? 0 : o.len * 0.22;
  ctx.beginPath();
  ctx.moveTo(hx, a.y);
  ctx.lineTo(tx, a.y - lift);
  ctx.stroke();
  for (const x of [hx, tx]) {
    ctx.beginPath();
    ctx.arc(x, a.y, Math.max(1.6, o.len / 22), 0, Math.PI * 2);
    ctx.fill();
  }
  if (o.kind === 'NC') {
    // the break contact's mark: a short stroke across the blade
    ctx.beginPath();
    const mx = (hx + tx) / 2;
    ctx.moveTo(mx - o.len * 0.05, a.y - lift / 2 - o.len * 0.09);
    ctx.lineTo(mx + o.len * 0.05, a.y - lift / 2 + o.len * 0.09);
    ctx.stroke();
  }
  if (o.label) {
    ctx.font = `${Math.round(o.len * 0.24)}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(o.label, (hx + tx) / 2, a.y - lift - o.len * 0.06);
  }
  ctx.restore();
  return { a, b };
}
