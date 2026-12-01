/**
 * The ASCII chart as the standards printed it: 8 columns (b7 b6 b5) by 16
 * rows (b4 b3 b2 b1), each position's abbreviation or symbol, the bit
 * patterns along the top and the left. Drawn on a canvas for the bench, with
 * the character just sent lit, the one just received outlined, and the
 * layout's design shown when asked: the case bit, and the digits' low bits.
 *
 * And the bits board: the seven bits of the last character, b7 first, with
 * the parity bit, as your terminal's code bars set them.
 */
import { asciiChartRows, asciiEntry, hex, type AsciiVersion } from '../../codes';
import type { CanvasSurface } from '../../bench/stage';
import { ERROR_COLOR, RECEIVED_COLOR, SENT_COLOR } from './common';

export interface ChartGeometry {
  /** Canvas pixels of the cell grid. */
  x0: number;
  y0: number;
  cw: number;
  ch: number;
}

/** Where the grid sits on a W × H canvas. */
export function chartGeometry(W: number, H: number): ChartGeometry {
  const x0 = Math.round(W * 0.15);
  const y0 = Math.round(H * 0.2);
  return { x0, y0, cw: (W - x0 - W * 0.015) / 8, ch: (H - y0 - H * 0.02) / 16 };
}

/** The chart cell under a canvas point, or null. */
export function cellAt(W: number, H: number, px: number, py: number): { column: number; row: number } | null {
  const g = chartGeometry(W, H);
  const column = Math.floor((px - g.x0) / g.cw);
  const row = Math.floor((py - g.y0) / g.ch);
  if (column < 0 || column > 7 || row < 0 || row > 15) return null;
  return { column, row };
}

export interface ChartState {
  year: AsciiVersion;
  /** The code just sent (lit), the code just received (outlined), whether it failed its check. */
  sent: number | null;
  received: number | null;
  error: boolean;
  /** 0–1: how fresh the light is. */
  glow: number;
  /** Show the layout's design: the case bit between columns 4/6 and 5/7, and the digits' value bits. */
  design: boolean;
}

export function drawChart(s: CanvasSurface, st: ChartState): void {
  const c = s.ctx;
  const { width: W, height: H } = s.canvas;
  const g = chartGeometry(W, H);
  c.fillStyle = '#f1e9d2';
  c.fillRect(0, 0, W, H);
  c.strokeStyle = '#4b3c28';
  c.lineWidth = 4;
  c.strokeRect(6, 6, W - 12, H - 12);

  // title
  c.fillStyle = '#2a2016';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `bold ${Math.round(H * 0.034)}px Georgia, serif`;
  c.fillText(
    st.year === 1963 ? 'American Standard Code for Information Interchange · X3.4-1963' : 'USA Standard Code for Information Interchange · X3.4-1967',
    W / 2,
    H * 0.045,
  );

  // column headings: b7 b6 b5, then the column number
  c.font = `${Math.round(H * 0.022)}px ui-monospace, Consolas, monospace`;
  const bitRows = ['b7', 'b6', 'b5'];
  for (let r = 0; r < 3; r++) {
    const y = H * 0.103 + r * H * 0.024;
    c.fillStyle = st.design && r === 1 ? '#a33a12' : '#5a4630';
    c.textAlign = 'right';
    c.fillText(bitRows[r], g.x0 - 10, y);
    c.textAlign = 'center';
    for (let col = 0; col < 8; col++) c.fillText(String((col >> (2 - r)) & 1), g.x0 + (col + 0.5) * g.cw, y);
  }
  c.fillStyle = '#2a2016';
  c.font = `bold ${Math.round(H * 0.024)}px Georgia, serif`;
  for (let col = 0; col < 8; col++) c.fillText(String(col), g.x0 + (col + 0.5) * g.cw, g.y0 - H * 0.022);
  // row headings: b4 b3 b2 b1, then the row number
  c.font = `${Math.round(H * 0.022)}px ui-monospace, Consolas, monospace`;
  const bx = (k: number) => W * 0.018 + k * W * 0.022;
  ['b4', 'b3', 'b2', 'b1'].forEach((b, k) => {
    c.fillStyle = '#5a4630';
    c.fillText(b, bx(k) + W * 0.008, g.y0 - H * 0.022);
  });
  for (let row = 0; row < 16; row++) {
    const y = g.y0 + (row + 0.5) * g.ch;
    for (let k = 0; k < 4; k++) {
      c.fillStyle = st.design && row <= 9 ? '#a33a12' : '#5a4630';
      c.fillText(String((row >> (3 - k)) & 1), bx(k) + W * 0.008, y);
    }
    c.fillStyle = '#2a2016';
    c.font = `bold ${Math.round(H * 0.024)}px Georgia, serif`;
    c.fillText(String(row), g.x0 - W * 0.02, y);
    c.font = `${Math.round(H * 0.022)}px ui-monospace, Consolas, monospace`;
  }

  // the cells
  const rows = asciiChartRows(st.year);
  for (let row = 0; row < 16; row++) {
    for (let col = 0; col < 8; col++) {
      const e = rows[row][col];
      const x = g.x0 + col * g.cw;
      const y = g.y0 + row * g.ch;
      const control = e.kind === 'control' || e.kind === 'delete';
      c.fillStyle = e.kind === 'unassigned' ? '#d9ceb2' : control ? '#e6dcc0' : '#f7f1e1';
      c.fillRect(x, y, g.cw, g.ch);
      if (e.kind === 'unassigned') {
        // hatched: no character here (1963)
        c.save();
        c.beginPath();
        c.rect(x, y, g.cw, g.ch);
        c.clip();
        c.strokeStyle = 'rgba(90,70,48,0.18)';
        c.lineWidth = 2;
        for (let k = -g.ch; k < g.cw; k += 14) {
          c.beginPath();
          c.moveTo(x + k, y + g.ch);
          c.lineTo(x + k + g.ch, y);
          c.stroke();
        }
        c.restore();
      }
      const lit = st.sent === e.code;
      const got = st.received === e.code;
      if (lit) {
        c.globalAlpha = 0.35 + 0.65 * st.glow;
        c.fillStyle = SENT_COLOR;
        c.fillRect(x + 2, y + 2, g.cw - 4, g.ch - 4);
        c.globalAlpha = 1;
      }
      if (st.design) {
        // the case bit: a capital and its small letter are one bit (b6) apart, side by side two columns over
        if (st.year === 1967 && (col === 4 || col === 5 || col === 6 || col === 7) && st.sent !== null && ((st.sent ^ e.code) === 0x20) && /[A-Za-z]/.test(String.fromCharCode(e.code))) {
          c.strokeStyle = '#a33a12';
          c.lineWidth = 5;
          c.setLineDash([10, 6]);
          c.strokeRect(x + 4, y + 4, g.cw - 8, g.ch - 8);
          c.setLineDash([]);
        }
      }
      c.fillStyle = e.kind === 'unassigned' ? '#8a7a60' : control ? '#4a3a26' : '#1d160f';
      const label = e.kind === 'unassigned' ? (e.code === 0x7d ? '(ctrl)' : '') : e.abbr;
      const big = e.kind === 'graphic' || e.kind === 'space';
      c.font = big ? `bold ${Math.round(g.ch * 0.62)}px Georgia, serif` : `${Math.round(g.ch * (label.length > 4 ? 0.34 : 0.42))}px ui-monospace, Consolas, monospace`;
      c.textAlign = 'center';
      c.fillText(label, x + g.cw / 2, y + g.ch / 2 + 1);
      if (st.design && col === 3 && row <= 9) {
        c.fillStyle = '#a33a12';
        c.font = `${Math.round(g.ch * 0.28)}px ui-monospace, Consolas, monospace`;
        c.textAlign = 'right';
        c.fillText((row & 15).toString(2).padStart(4, '0'), x + g.cw - 6, y + g.ch * 0.78);
      }
      if (got) {
        c.strokeStyle = st.error ? ERROR_COLOR : RECEIVED_COLOR;
        c.lineWidth = 6;
        c.strokeRect(x + 3, y + 3, g.cw - 6, g.ch - 6);
      }
    }
  }
  // grid lines
  c.strokeStyle = 'rgba(75,60,40,0.55)';
  c.lineWidth = 2;
  for (let col = 0; col <= 8; col++) {
    c.beginPath();
    c.moveTo(g.x0 + col * g.cw, g.y0);
    c.lineTo(g.x0 + col * g.cw, g.y0 + 16 * g.ch);
    c.stroke();
  }
  for (let row = 0; row <= 16; row++) {
    c.beginPath();
    c.moveTo(g.x0, g.y0 + row * g.ch);
    c.lineTo(g.x0 + 8 * g.cw, g.y0 + row * g.ch);
    c.stroke();
  }
  // the control columns, bracketed
  c.fillStyle = '#5a4630';
  c.font = `italic ${Math.round(H * 0.02)}px Georgia, serif`;
  c.textAlign = 'center';
  c.fillText('controls', g.x0 + g.cw, H * 0.075);
  c.fillText('space, digits, punctuation, capitals', g.x0 + 4 * g.cw, H * 0.075);
  c.fillText(st.year === 1963 ? 'unassigned in 1963' : 'small letters', g.x0 + 7 * g.cw, H * 0.075);
  s.update();
}

export interface BitsState {
  year: AsciiVersion;
  code: number | null;
  /** The parity bit sent with it (null before anything is sent, or with no parity). */
  parity: number | null;
  /** Is a parity bit being sent at all? */
  hasParity: boolean;
  parityName: string;
  /** The receiver's verdict on the last character: 'ok', 'error', or null. */
  check: 'ok' | 'error' | null;
  design: boolean;
}

/** The bits board: the seven code bars of the last character, b7 first, and its parity bit. */
export function drawBits(s: CanvasSurface, st: BitsState): void {
  const c = s.ctx;
  const { width: W, height: H } = s.canvas;
  c.fillStyle = '#1e1b17';
  c.fillRect(0, 0, W, H);
  c.strokeStyle = '#8a6a2c';
  c.lineWidth = 5;
  c.strokeRect(4, 4, W - 8, H - 8);
  const e = st.code !== null ? asciiEntry(st.code, st.year) : null;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.fillStyle = '#e8e2d6';
  c.font = `bold ${Math.round(H * 0.2)}px Georgia, serif`;
  const head = e ? `${e.kind === 'graphic' ? `“${e.abbr}”` : e.abbr || '(unassigned)'}  ${hex(e.code)} = ${e.code}` : 'Type a character';
  c.fillText(head, W * 0.03, H * 0.2);
  c.font = `${Math.round(H * 0.11)}px Georgia, serif`;
  c.fillStyle = '#b8ad98';
  if (e) c.fillText(e.name, W * 0.03, H * 0.38);

  // eight lamps: b7 … b1, then P
  const names = ['b7', 'b6', 'b5', 'b4', 'b3', 'b2', 'b1', 'P'];
  const lampW = W * 0.1;
  const x0 = W * 0.04;
  const gap = W * 0.012;
  names.forEach((n, i) => {
    const x = x0 + i * (lampW + gap) + (i >= 3 ? gap * 2 : 0) + (i >= 7 ? gap * 3 : 0);
    const y = H * 0.52;
    const v = st.code === null ? null : i < 7 ? (st.code >> (6 - i)) & 1 : st.parity;
    const caseBit = st.design && i === 1 && e !== null && /[A-Za-z]/.test(e.char ?? '');
    const valueBit = st.design && i >= 3 && i < 7 && e !== null && /[0-9]/.test(e.char ?? '');
    c.fillStyle = v === 1 ? (i === 7 ? '#c9a2ff' : '#ffc861') : '#3a352e';
    c.fillRect(x, y, lampW, H * 0.26);
    c.strokeStyle = caseBit || valueBit ? '#ff7043' : '#5a5246';
    c.lineWidth = caseBit || valueBit ? 7 : 3;
    c.strokeRect(x, y, lampW, H * 0.26);
    c.fillStyle = v === 1 ? '#1e1b17' : '#8d877c';
    c.textAlign = 'center';
    c.font = `bold ${Math.round(H * 0.16)}px ui-monospace, Consolas, monospace`;
    c.fillText(v === null ? '–' : String(v), x + lampW / 2, y + H * 0.13);
    c.fillStyle = '#b8ad98';
    c.font = `${Math.round(H * 0.085)}px ui-monospace, Consolas, monospace`;
    c.fillText(n, x + lampW / 2, y + H * 0.36);
  });
  // what the design says about this one
  c.textAlign = 'right';
  c.font = `${Math.round(H * 0.1)}px Georgia, serif`;
  let note = '';
  if (e && st.design) {
    if (/[A-Z]/.test(e.char ?? '')) note = st.year === 1967 ? `b6 = 0: capital · flip b6 for “${String.fromCharCode(e.code | 0x20)}”` : 'b6 = 0: capital (no small letters in 1963)';
    else if (/[a-z]/.test(e.char ?? '')) note = `b6 = 1: small letter · flip b6 for “${String.fromCharCode(e.code & ~0x20)}”`;
    else if (/[0-9]/.test(e.char ?? '')) note = `column 3: b4…b1 = ${(e.code & 15).toString(2).padStart(4, '0')} = ${e.code & 15}, the digit itself`;
    else if (e.kind === 'control') note = 'columns 0–1: a control, not a character to print';
  }
  c.fillStyle = '#ff9a6b';
  if (note) c.fillText(note, W * 0.97, H * 0.38);
  c.fillStyle = st.check === 'error' ? ERROR_COLOR : st.check === 'ok' ? '#7ee081' : '#8d877c';
  c.font = `bold ${Math.round(H * 0.1)}px Georgia, serif`;
  c.fillText(
    !st.hasParity ? 'no parity bit' : st.check === 'error' ? `${st.parityName} parity: ERROR CAUGHT` : st.check === 'ok' ? `${st.parityName} parity: checked, ok` : `${st.parityName} parity`,
    W * 0.97,
    H * 0.2,
  );
  s.update();
}
