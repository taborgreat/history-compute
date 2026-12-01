/**
 * N's tall diagram: the message's way today, one row a layer, top to bottom,
 * each row with the Benches it came from as chips. Drawing and hit-testing
 * share one layout, so a click lands on what is drawn. Canvas only.
 */
import type { Layer } from './rows';

export const PANEL_W = 1100;
export const PANEL_H = 1600;

const BG = '#f3efe4';
const INK = '#23201b';
const DIM = '#6b645a';
const RULE = '#d6cfbf';
const CHIP = '#2d4a5e';
const CHIP_HOVER = '#c2541d';
const ACCENT = '#c2541d';

export interface PanelLayout {
  top: number;
  rowH: number;
  rows: { y: number; h: number; chips: { id: string; code: string; x: number; y: number; w: number; h: number }[] }[];
}

const ROWS_TOP = 260;
const ROWS_BOTTOM = 1440;
const CHIP_X = 760;

function chipText(code: string): string {
  return code;
}

/** Where each row and each chip is on the canvas. */
export function panelLayout(layers: readonly Layer[]): PanelLayout {
  const rowH = (ROWS_BOTTOM - ROWS_TOP) / Math.max(1, layers.length);
  return {
    top: ROWS_TOP,
    rowH,
    rows: layers.map((l, i) => {
      const y = ROWS_TOP + i * rowH;
      let x = CHIP_X;
      const chips = l.ancestors.map((a) => {
        const w = 26 + chipText(a.code).length * 17;
        const c = { id: a.id, code: a.code, x, y: y + rowH / 2 - 20, w, h: 40 };
        x += w + 10;
        return c;
      });
      return { y, h: rowH, chips };
    }),
  };
}

/** What a canvas point is on: a chip's Bench, a row's (its first Bench), or nothing. */
export function hitPanel(layers: readonly Layer[], x: number, y: number): { row: number; id: string | null } | null {
  const L = panelLayout(layers);
  for (let i = 0; i < L.rows.length; i++) {
    const r = L.rows[i];
    if (y < r.y || y >= r.y + r.h) continue;
    for (const c of r.chips) if (x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) return { row: i, id: c.id };
    return { row: i, id: layers[i].ancestors[0]?.id ?? null };
  }
  return null;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width > maxW && cur) {
      lines.push(cur);
      cur = w;
    } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

export function drawPanel(ctx: CanvasRenderingContext2D, layers: readonly Layer[], o: { message: string; bytes: number[]; hover: { row: number; id: string | null } | null }): void {
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, PANEL_W, PANEL_H);
  // heading
  ctx.fillStyle = INK;
  ctx.font = '700 58px Georgia, "Times New Roman", serif';
  ctx.fillText('The same message, now', 56, 96);
  ctx.font = '26px system-ui, sans-serif';
  ctx.fillStyle = DIM;
  ctx.fillText('Nothing here is simulated. Every layer is a link to the Bench it came from:', 58, 140);
  ctx.fillText('click a layer, or one of its Benches.', 58, 174);
  // the message, and its bytes
  ctx.fillStyle = INK;
  ctx.font = 'italic 30px Georgia, serif';
  const msg = o.message.length > 60 ? o.message.slice(0, 59) + '…' : o.message;
  ctx.fillText(`“${msg}”`, 58, 222);
  ctx.font = '20px ui-monospace, Consolas, monospace';
  ctx.fillStyle = DIM;
  const hex = o.bytes.slice(0, 22).map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ') + (o.bytes.length > 22 ? ' …' : '');
  ctx.fillText(hex, 58, 248);

  const L = panelLayout(layers);
  // the message's way down the stack
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(30, L.top + 10);
  ctx.lineTo(30, ROWS_BOTTOM - 18);
  ctx.stroke();
  ctx.fillStyle = ACCENT;
  ctx.beginPath();
  ctx.moveTo(18, ROWS_BOTTOM - 22);
  ctx.lineTo(42, ROWS_BOTTOM - 22);
  ctx.lineTo(30, ROWS_BOTTOM - 4);
  ctx.closePath();
  ctx.fill();

  layers.forEach((l, i) => {
    const r = L.rows[i];
    const hovered = o.hover?.row === i;
    if (hovered) {
      ctx.fillStyle = 'rgba(194,84,29,0.10)';
      ctx.fillRect(48, r.y + 2, PANEL_W - 70, r.h - 4);
    }
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(56, r.y + r.h);
    ctx.lineTo(PANEL_W - 30, r.y + r.h);
    ctx.stroke();
    // the layer
    ctx.fillStyle = INK;
    ctx.font = '700 30px system-ui, sans-serif';
    ctx.fillText(l.layer, 62, r.y + r.h / 2 + 10);
    // what does it today
    ctx.font = '24px system-ui, sans-serif';
    ctx.fillStyle = INK;
    const lines = wrap(ctx, l.today, CHIP_X - 300 - 20);
    const y0 = r.y + r.h / 2 - ((lines.length - 1) * 28) / 2 + 8;
    lines.forEach((t, k) => ctx.fillText(t, 300, y0 + k * 28));
    // the Benches it came from
    if (!r.chips.length) {
      ctx.font = 'italic 22px system-ui, sans-serif';
      ctx.fillStyle = DIM;
      ctx.fillText('— no Bench: it came later', CHIP_X, r.y + r.h / 2 + 8);
    }
    for (const c of r.chips) {
      const on = hovered && o.hover?.id === c.id;
      ctx.fillStyle = on ? CHIP_HOVER : CHIP;
      const rad = 10;
      ctx.beginPath();
      ctx.moveTo(c.x + rad, c.y);
      ctx.arcTo(c.x + c.w, c.y, c.x + c.w, c.y + c.h, rad);
      ctx.arcTo(c.x + c.w, c.y + c.h, c.x, c.y + c.h, rad);
      ctx.arcTo(c.x, c.y + c.h, c.x, c.y, rad);
      ctx.arcTo(c.x, c.y, c.x + c.w, c.y, rad);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f6f1e6';
      ctx.font = '700 24px system-ui, sans-serif';
      ctx.fillText(chipText(c.code), c.x + 13, c.y + 28);
    }
  });

  // the one step no machine does
  ctx.fillStyle = ACCENT;
  ctx.font = '700 32px system-ui, sans-serif';
  ctx.fillText('Understanding: the person reading it.', 56, ROWS_BOTTOM + 70);
  ctx.fillStyle = INK;
  ctx.font = '25px system-ui, sans-serif';
  ctx.fillText('Every other step is done by a machine. It works because both ends share the code:', 58, ROWS_BOTTOM + 110);
  ctx.fillText('Unicode, grown from ASCII, grown from the telegraph’s codes.', 58, ROWS_BOTTOM + 142);
}
