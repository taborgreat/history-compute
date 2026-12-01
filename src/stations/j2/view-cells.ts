/**
 * The cell view: inside the 1702A, drawn on a canvas (the 3D bench's Inside
 * panel and the Code lens both use it).
 *
 *  - One word's eight cells in cross-section: the n-type substrate, the p+
 *    source and drain, the oxide, and the floating gate of polysilicon sealed
 *    in it, with the trapped electrons drawn as dots (each dot stands for a
 *    great many: the bench draws a full gate as 24). Under a program pulse the
 *    cells whose data input is at −48 V take on hot electrons from the drain;
 *    under the lamp, ultraviolet comes down through the window and electrons
 *    leave the gates.
 *  - The whole array: 2048 cells as the die lays them out, 64 × 32, each
 *    shaded by the charge on its gate.
 */
import type { Eprom1702A } from './eprom';
import { CELLS, READ_THRESHOLD } from './eprom';

/** Dots drawn on a gate for its charge: a full gate is 24; a gate reading 1 has 12 or more. */
export function electronsFor(charge: number): number {
  return Math.max(0, Math.floor(charge * 24));
}

export interface CellViewState {
  chip: Eprom1702A;
  /** The word to show. */
  word: number;
  /** The lamp is on over the window. */
  uv: boolean;
  /** A program pulse is on, with this data on the inputs. */
  pulse: { data: number } | null;
  /** Wall-clock seconds, for the moving arrows. */
  t: number;
  /** Where the chip is, for the caption. */
  where: string;
}

const COL = {
  bg: '#101317',
  ink: '#e8e2d2',
  dim: '#8b8f93',
  substrate: '#2f4a6b',
  diffusion: '#c45a4a',
  oxide: 'rgba(210, 225, 235, 0.22)',
  gate: '#c9a24a',
  gateDark: '#6d5a2c',
  electron: '#6fd3ff',
  uv: '#b388ff',
  hot: '#ff8a65',
  one: '#7ee081',
};

/** Draw the cell view into a 2D context of size w × h (CSS pixels of the canvas). */
export function drawCells(g: CanvasRenderingContext2D, w: number, h: number, s: CellViewState): void {
  const { chip } = s;
  g.save();
  g.fillStyle = COL.bg;
  g.fillRect(0, 0, w, h);
  const u = w / 100; // a hundredth of the width
  const font = (px: number, bold = false) => `${bold ? 'bold ' : ''}${Math.max(8, px)}px Helvetica, Arial, sans-serif`;

  // ---- title -------------------------------------------------------------------------------------------------
  g.fillStyle = COL.ink;
  g.font = font(2.6 * u, true);
  g.textBaseline = 'top';
  g.textAlign = 'left';
  g.fillText(`Inside the 1702A: word ${s.word.toString(16).toUpperCase().padStart(2, '0')}H, its eight cells`, 2 * u, 1.5 * u);
  g.font = font(1.9 * u);
  g.fillStyle = COL.dim;
  const word = chip.read(s.word);
  g.fillText(
    `reads ${word.toString(16).toUpperCase().padStart(2, '0')}H = ${word.toString(2).padStart(8, '0')}${word >= 0x20 && word < 0x7f ? ` '${String.fromCharCode(word)}'` : ''} · dose so far ${chip.dose().toFixed(2)} W·s/cm² · the chip is ${s.where}`,
    2 * u,
    5 * u,
  );

  // ---- eight cells ----------------------------------------------------------------------------------------------
  const top = 10 * u;
  const cellW = 11.2 * u;
  const cellH = 25 * u;
  for (let k = 0; k < 8; k++) {
    const bit = 7 - k; // the most significant on the left
    const i = s.word * 8 + bit;
    const q = chip.charge(i);
    const x0 = 2 * u + k * (cellW + 0.9 * u);
    // substrate and diffusions
    g.fillStyle = COL.substrate;
    g.fillRect(x0, top + cellH * 0.62, cellW, cellH * 0.38);
    g.fillStyle = COL.diffusion;
    g.beginPath();
    g.ellipse(x0 + cellW * 0.18, top + cellH * 0.62, cellW * 0.15, cellH * 0.09, 0, 0, Math.PI);
    g.ellipse(x0 + cellW * 0.82, top + cellH * 0.62, cellW * 0.15, cellH * 0.09, 0, 0, Math.PI);
    g.fill();
    // oxide around the gate
    g.fillStyle = COL.oxide;
    g.fillRect(x0 + cellW * 0.12, top + cellH * 0.36, cellW * 0.76, cellH * 0.26);
    // the floating gate
    const gx = x0 + cellW * 0.2;
    const gy = top + cellH * 0.43;
    const gw = cellW * 0.6;
    const gh = cellH * 0.11;
    g.fillStyle = q > READ_THRESHOLD ? COL.gate : COL.gateDark;
    g.fillRect(gx, gy, gw, gh);
    // electrons on it
    const n = electronsFor(q);
    g.fillStyle = COL.electron;
    for (let e = 0; e < n; e++) {
      const ex = gx + gw * (0.06 + 0.88 * ((e % 12) / 11));
      const ey = gy + gh * (e < 12 ? 0.3 : 0.75);
      g.beginPath();
      g.arc(ex, ey, Math.max(1.2, 0.42 * u), 0, Math.PI * 2);
      g.fill();
    }
    // UV coming down, electrons leaving
    if (s.uv) {
      g.strokeStyle = COL.uv;
      g.lineWidth = Math.max(1, 0.25 * u);
      for (let r = 0; r < 3; r++) {
        const rx = x0 + cellW * (0.25 + 0.25 * r);
        const phase = (s.t * 1.7 + r * 0.33 + k * 0.11) % 1;
        const y1 = top + cellH * (0.02 + 0.3 * phase);
        g.beginPath();
        for (let z = 0; z <= 8; z++) {
          const yy = y1 + (z / 8) * cellH * 0.1;
          const xx = rx + Math.sin(z * 1.6) * 0.5 * u;
          if (z === 0) g.moveTo(xx, yy);
          else g.lineTo(xx, yy);
        }
        g.stroke();
      }
      if (n > 0) {
        g.fillStyle = COL.electron;
        const p = (s.t * 0.9 + k * 0.17) % 1;
        g.globalAlpha = 1 - p;
        g.beginPath();
        g.arc(gx + gw * 0.5, gy - p * cellH * 0.3, Math.max(1.2, 0.42 * u), 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
      }
    }
    // a program pulse: hot electrons from the drain into the gate, where the data input is at −48 V
    if (s.pulse && (s.pulse.data >> bit) & 1) {
      g.strokeStyle = COL.hot;
      g.lineWidth = Math.max(1.5, 0.35 * u);
      const p = (s.t * 3 + k * 0.13) % 1;
      const ax = x0 + cellW * 0.8;
      const ay = top + cellH * 0.62 - p * cellH * 0.12;
      g.beginPath();
      g.moveTo(ax, top + cellH * 0.64);
      g.lineTo(ax - cellW * 0.08, ay);
      g.stroke();
      g.fillStyle = COL.hot;
      g.beginPath();
      g.arc(ax - cellW * 0.08, ay, Math.max(1.5, 0.5 * u), 0, Math.PI * 2);
      g.fill();
    }
    // labels: the bit, what it reads, the charge
    g.textAlign = 'center';
    g.fillStyle = COL.dim;
    g.font = font(1.7 * u);
    g.fillText(`bit ${bit}`, x0 + cellW / 2, top + cellH * 0.1);
    g.fillStyle = q > READ_THRESHOLD ? COL.one : COL.ink;
    g.font = font(2.6 * u, true);
    g.fillText(q > READ_THRESHOLD ? '1' : '0', x0 + cellW / 2, top + cellH + 1.2 * u);
    g.fillStyle = COL.dim;
    g.font = font(1.6 * u);
    g.fillText(`${Math.round(q * 100)} %`, x0 + cellW / 2, top + cellH + 4.6 * u);
  }
  g.textAlign = 'left';
  g.fillStyle = COL.dim;
  g.font = font(1.6 * u);
  g.fillText('source · floating gate in oxide · drain   (dots: trapped electrons; a bit reads 1 above half a full charge)', 2 * u, top + cellH + 7.5 * u);

  // ---- the array ---------------------------------------------------------------------------------------------------
  const ay0 = top + cellH + 14 * u;
  const cols = 64;
  const rows = CELLS / cols;
  const aw = w - 4 * u;
  const ah = h - ay0 - 2 * u;
  const cw = aw / cols;
  const ch = ah / rows;
  g.fillStyle = COL.ink;
  g.font = font(1.9 * u, true);
  g.fillText('The array: 2048 cells, 64 × 32 (brighter: more charge)', 2 * u, ay0 - 3.2 * u);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const q = chip.charge(i);
      const lit = Math.min(1, q);
      g.fillStyle = q > READ_THRESHOLD ? `rgba(201, 162, 74, ${0.35 + 0.65 * lit})` : `rgba(111, 211, 255, ${0.08 + 0.6 * lit})`;
      g.fillRect(2 * u + c * cw + 0.5, ay0 + r * ch + 0.5, Math.max(1, cw - 1), Math.max(1, ch - 1));
    }
  // the word shown above, outlined
  const wi = s.word * 8;
  const wr = Math.floor(wi / cols);
  const wc = wi % cols;
  g.strokeStyle = COL.ink;
  g.lineWidth = 1.5;
  g.strokeRect(2 * u + wc * cw, ay0 + wr * ch, cw * 8, ch);
  g.restore();
}
