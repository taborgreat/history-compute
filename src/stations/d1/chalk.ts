/**
 * The chalkboard, drawn: the expression as written, the other notation under
 * it, the truth table with a column for every part (rows filling in as the
 * clerk works them), and on the right the simplification, each step with the
 * law it used, or in Boole's notation his development over constituents.
 */
import { formatExpr } from '../../parts/logic/expr';
import { developmentText, type BoardReading } from './board';

const SLATE = '#24332c';
const CHALK = '#ece9df';
const FAINT = 'rgba(236,233,223,0.28)';
const YELLOW = '#f2d98a';
const RED = '#f08a7a';
const BLUE = '#a9d6f2';
const HAND = '"Segoe Print", "Chalkboard SE", "Bradley Hand", "Comic Sans MS", cursive';

export interface ChalkState {
  reading: BoardReading;
  rowsWorked: number;
  working: boolean;
  /** Letters for the telegram on the desk, to ring its row. */
  telegramRow: number | null;
}

export function drawChalkboard(ctx: CanvasRenderingContext2D, W: number, H: number, s: ChalkState): void {
  const r = s.reading;
  ctx.save();
  // the slate, with a little old chalk dust
  ctx.fillStyle = SLATE;
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W * 0.45, H * 0.4, H * 0.1, W * 0.5, H * 0.5, W * 0.7);
  g.addColorStop(0, 'rgba(255,255,255,0.05)');
  g.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  const u = H / 760; // layout unit

  // the expression
  ctx.fillStyle = r.error ? RED : CHALK;
  ctx.font = `${Math.round(62 * u)}px ${HAND}`;
  ctx.fillText(r.source || '…', 40 * u, 78 * u, W * 0.94);
  ctx.font = `${Math.round(24 * u)}px ${HAND}`;
  if (r.error) {
    ctx.fillStyle = RED;
    ctx.fillText(r.error.message, 40 * u, 122 * u, W * 0.9);
    ctx.restore();
    return;
  }
  ctx.fillStyle = YELLOW;
  if (r.notation === 'modern' && r.expr) ctx.fillText(`in Boole’s notation (1854):  ${formatExpr(r.expr, 'boole')}`, 40 * u, 122 * u, W * 0.92);
  else if (r.notation === 'boole') ctx.fillText(r.expr ? `today:  ${formatExpr(r.expr)}` : `Boole could not read every row: where the classes overlap, + gives 2`, 40 * u, 122 * u, W * 0.92);

  // the truth table
  const cols = r.columns;
  const n = r.results.length;
  const top = 186 * u;
  const rowH = Math.min(62 * u, (H - top - 50 * u) / (n + 1));
  // the biggest writing that fits: the table may take a little over half the board
  let fs = Math.round(Math.min(44 * u, rowH * 0.74));
  ctx.font = `${fs}px ${HAND}`;
  let widths = cols.map((c) => Math.max(44 * u, ctx.measureText(c.label).width + 30 * u));
  const room = W * 0.56;
  const natural = widths.reduce((a, b) => a + b, 0);
  if (natural > room) {
    fs = Math.max(12, Math.floor((fs * room) / natural));
    ctx.font = `${fs}px ${HAND}`;
    widths = cols.map((c) => Math.max(30 * u, ctx.measureText(c.label).width + 20 * u));
  }
  const tableW = Math.min(room, widths.reduce((a, b) => a + b, 0));
  const scale = tableW / widths.reduce((a, b) => a + b, 0);
  let x = 40 * u;
  const xs = widths.map((w) => {
    const at = x;
    x += w * scale;
    return at;
  });
  ctx.strokeStyle = FAINT;
  ctx.lineWidth = 3 * u;
  ctx.beginPath();
  ctx.moveTo(36 * u, top + rowH * 0.25);
  ctx.lineTo(40 * u + tableW, top + rowH * 0.25);
  const split = xs[r.vars.length] ?? 0;
  if (split) {
    ctx.moveTo(split - 6 * u, top - rowH * 0.7);
    ctx.lineTo(split - 6 * u, top + rowH * (n + 0.4));
  }
  ctx.stroke();
  cols.forEach((c, i) => {
    ctx.fillStyle = i < r.vars.length ? CHALK : YELLOW;
    ctx.fillText(c.label, xs[i] + 8 * u, top, widths[i] * scale - 10 * u);
  });
  for (let row = 0; row < n; row++) {
    const y = top + rowH * (row + 1.1);
    const done = row < s.rowsWorked;
    const now = s.working && row === s.rowsWorked;
    cols.forEach((c, i) => {
      const v = c.values[row];
      const odd = v !== 0 && v !== 1;
      const letter = i < r.vars.length;
      // the letters are written first; the worked columns only once the clerk has worked that row
      if (!letter && !done) return;
      ctx.fillStyle = odd ? RED : letter && !done ? FAINT : i === cols.length - 1 ? CHALK : 'rgba(236,233,223,0.82)';
      ctx.textAlign = 'center';
      ctx.fillText(String(v), xs[i] + (widths[i] * scale) / 2, y);
      ctx.textAlign = 'left';
    });
    if (now) {
      ctx.strokeStyle = YELLOW;
      ctx.lineWidth = 3 * u;
      ctx.beginPath();
      ctx.moveTo(30 * u, y + 8 * u);
      ctx.lineTo(40 * u + tableW, y + 8 * u);
      ctx.stroke();
    }
    if (s.telegramRow === row) {
      ctx.strokeStyle = BLUE;
      ctx.lineWidth = 3 * u;
      ctx.beginPath();
      ctx.ellipse(40 * u + tableW / 2, y - rowH * 0.28, tableW / 2 + 14 * u, rowH * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  if (r.uninterpretable.length && s.rowsWorked >= n) {
    ctx.fillStyle = RED;
    ctx.font = `${Math.round(22 * u)}px ${HAND}`;
    ctx.fillText(`${r.uninterpretable.length} row${r.uninterpretable.length > 1 ? 's' : ''} Boole could not interpret`, 40 * u, Math.min(H - 12 * u, top + rowH * (n + 1.1)));
  }

  // the right side: the working
  const rx = Math.max(40 * u + tableW + 50 * u, W * 0.6);
  const rw = W - rx - 30 * u;
  ctx.fillStyle = YELLOW;
  ctx.font = `${Math.round(28 * u)}px ${HAND}`;
  if (r.notation === 'boole') {
    ctx.fillText('Development (Boole 1854):', rx, top, rw);
    ctx.fillStyle = CHALK;
    ctx.font = `${Math.round(30 * u)}px ${HAND}`;
    wrap(ctx, developmentText(r) || '0', rx, top + 50 * u, rw, 42 * u, 11);
  } else if (r.steps.length) {
    ctx.fillText('Simplified, law by law:', rx, top, rw);
    const shown = r.steps.length > 6 ? [...r.steps.slice(0, 2), null, ...r.steps.slice(-3)] : r.steps;
    let y = top + 44 * u;
    for (const st of shown) {
      if (!st) {
        ctx.fillStyle = FAINT;
        ctx.fillText('…', rx, y);
        y += 36 * u;
        continue;
      }
      ctx.fillStyle = YELLOW;
      ctx.font = `${Math.round(19 * u)}px system-ui, sans-serif`;
      ctx.fillText(st.law, rx, y, rw);
      ctx.fillStyle = CHALK;
      ctx.font = `${Math.round(30 * u)}px ${HAND}`;
      ctx.fillText(`= ${formatExpr(st.expr)}`, rx, y + 34 * u, rw);
      y += 82 * u;
      if (y > H - 70 * u) break;
    }
  } else if (r.expr) {
    ctx.fillText('Already as simple as it goes:', rx, top, rw);
    ctx.fillStyle = CHALK;
    ctx.font = `${Math.round(34 * u)}px ${HAND}`;
    ctx.fillText(formatExpr(r.best ?? r.expr), rx, top + 52 * u, rw);
  }
  // what the letters mean, if they are the routing rule's
  if (r.vars.some((v) => v === 'L' || v === 'M' || v === 'C')) {
    ctx.fillStyle = BLUE;
    ctx.font = `${Math.round(22 * u)}px ${HAND}`;
    ctx.fillText('L: for Lyon   M: for Marseille   C: after closing', rx, H - 24 * u, rw);
  }
  ctx.restore();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, lh: number, maxLines: number): void {
  const parts = text.split(' + ');
  let line = '';
  let lines = 0;
  for (let i = 0; i < parts.length; i++) {
    const t = line ? `${line} + ${parts[i]}` : parts[i];
    if (ctx.measureText(t).width > w && line) {
      ctx.fillText(line + ' +', x, y);
      y += lh;
      line = parts[i];
      if (++lines >= maxLines) return;
    } else line = t;
  }
  ctx.fillText(line, x, y);
}
