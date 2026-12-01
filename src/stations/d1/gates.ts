/**
 * Inside the expression: its parts drawn as a tree of gates (the logic part's
 * symbol face), letters on the left, the answer on the right, every wire lit
 * that carries a 1 for the telegram on the desk. The same tree the clerk works
 * column by column, and the circuit Shannon would build from it (D2).
 */
import { evaluate, type Env, type Expr } from '../../parts/logic/expr';
import type { GateKind } from '../../parts/logic/gates';
import { drawGate } from '../../parts/logic/symbol';

const INK = '#ece9df';
const DIM = 'rgba(236,233,223,0.55)';
const ON = '#7ee081';

interface Placed {
  e: Expr;
  depth: number;
  y: number;
  kids: Placed[];
}

function place(e: Expr, depth: number, next: { y: number }): Placed {
  if (e.k === 'var' || e.k === 'const') return { e, depth, y: next.y++, kids: [] };
  const kids = e.k === 'not' ? [place(e.a, depth + 1, next)] : e.xs.map((x) => place(x, depth + 1, next));
  return { e, depth, y: kids.reduce((s, k) => s + k.y, 0) / kids.length, kids };
}

function maxDepth(p: Placed): number {
  return p.kids.length ? Math.max(...p.kids.map(maxDepth)) : p.depth;
}

const KIND: Record<string, GateKind> = { and: 'AND', or: 'OR', xor: 'XOR', not: 'NOT' };

export function drawGateTree(ctx: CanvasRenderingContext2D, W: number, H: number, e: Expr | null, env: Env, title: string): void {
  ctx.save();
  ctx.fillStyle = '#1b2420';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = INK;
  ctx.font = `600 ${Math.round(H * 0.055)}px system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  ctx.fillText(title, W * 0.04, H * 0.04);
  if (!e) {
    ctx.fillStyle = DIM;
    ctx.font = `${Math.round(H * 0.045)}px system-ui, sans-serif`;
    ctx.fillText('Nothing to draw: the board has no expression every row of which is 0 or 1.', W * 0.04, H * 0.16, W * 0.92);
    ctx.restore();
    return;
  }
  const counter = { y: 0 };
  const root = place(e, 0, counter);
  const leaves = Math.max(1, counter.y);
  const depth = maxDepth(root);
  const top = H * 0.16;
  const rowH = (H * 0.8) / leaves;
  // letters in a column on the left; each gate in the column for its depth, the deepest leftmost
  const labelRight = W * 0.16;
  const left = labelRight + W * 0.03;
  const cols = Math.max(1, depth);
  const colW = (W * 0.93 - left) / cols;
  const size = Math.min(rowH * 0.6, colW / 2.4, H * 0.16);
  const gateX = (d: number) => left + (cols - 1 - d) * colW + (colW - size * 2.2) / 2;
  const yOf = (y: number) => top + rowH * (y + 0.5);
  /** Draw a node; return its output pin and its value. */
  const draw = (p: Placed): { x: number; y: number; v: boolean } => {
    const v = evaluate(p.e, env);
    if (p.e.k === 'var' || p.e.k === 'const') {
      const x = labelRight;
      const y = yOf(p.y);
      const label = p.e.k === 'var' ? `${p.e.name} = ${v ? 1 : 0}` : p.e.v ? '1' : '0';
      ctx.font = `600 ${Math.round(size * 0.42)}px ui-monospace, monospace`;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = v ? ON : INK;
      ctx.textAlign = 'right';
      ctx.fillText(label, x, y);
      ctx.textAlign = 'left';
      return { x: x + size * 0.12, y, v };
    }
    const kids = p.kids.map(draw);
    const kind = KIND[p.e.k];
    const pins = drawGate(ctx, kind, { x: gateX(p.depth), y: yOf(p.y) - size / 2, size, inputs: kids.length, lit: kids.map((k) => k.v), out: v, stroke: INK, onColor: ON, label: true });
    // wires from each part's output into this gate's inputs
    kids.forEach((k, i) => {
      const to = pins.inputs[i];
      const midX = (k.x + to.x) / 2;
      ctx.strokeStyle = k.v ? ON : DIM;
      ctx.lineWidth = Math.max(1.5, size / 22);
      ctx.beginPath();
      ctx.moveTo(k.x, k.y);
      ctx.lineTo(midX, k.y);
      ctx.lineTo(midX, to.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    });
    return { x: pins.output.x, y: pins.output.y, v };
  };
  const out = draw(root);
  ctx.fillStyle = out.v ? ON : INK;
  ctx.font = `700 ${Math.round(size * 0.5)}px ui-monospace, monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(out.v ? '1' : '0', out.x + size * 0.12, out.y);
  ctx.restore();
}
