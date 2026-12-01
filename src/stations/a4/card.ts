/**
 * The code card beside your keyboard: Baudot's table in his own order (the
 * vowels first, then the consonants; read down, each chord differs from the
 * one before by a single key), with the letter, the figure, and the keys to
 * press drawn as the hands see them: V IV · I II III.
 */
import { BAUDOT, BAUDOT_ORDER } from '../../codes';
import type { CanvasSurface } from '../../bench/stage';

/** Gray code n → combination. */
export function grayCombination(n: number): number {
  return n ^ (n >> 1);
}

/** The keyboard's order of keys, left to right: V IV · I II III (unit indices). */
const KEY_ORDER = [4, 3, -1, 0, 1, 2];
const KEY_TEXT = ['V', 'IV', '', 'I', 'II', 'III'];

export function drawCodeCard(s: CanvasSurface, lit: number | null, accent: string): void {
  const c = s.ctx;
  const { width: W, height: H } = s.canvas;
  c.fillStyle = '#efe4c8';
  c.fillRect(0, 0, W, H);
  c.strokeStyle = '#6b5532';
  c.lineWidth = 3;
  c.strokeRect(4, 4, W - 8, H - 8);
  const rows = BAUDOT_ORDER.length; // 31
  const top = H * 0.075;
  const rowH = (H - top - H * 0.02) / rows;
  c.fillStyle = '#2a2116';
  c.textBaseline = 'middle';
  c.font = `bold ${Math.round(rowH * 0.95)}px Georgia, serif`;
  c.textAlign = 'center';
  c.fillText('Alphabet Baudot', W / 2, top * 0.38);
  // column heads
  const colL = W * 0.12;
  const colF = W * 0.27;
  const keyX0 = W * 0.4;
  const keyDX = (W * 0.56) / KEY_ORDER.length;
  c.font = `${Math.round(rowH * 0.62)}px Georgia, serif`;
  c.fillText('lettres', colL, top * 0.8);
  c.fillText('chiffres', colF, top * 0.8);
  KEY_TEXT.forEach((t, i) => t && c.fillText(t, keyX0 + keyDX * (i + 0.5), top * 0.8));
  for (let n = 1; n <= rows; n++) {
    const comb = grayCombination(n);
    const y = top + (n - 0.5) * rowH;
    if (lit !== null && comb === lit) {
      c.fillStyle = accent;
      c.globalAlpha = 0.45;
      c.fillRect(8, y - rowH / 2, W - 16, rowH);
      c.globalAlpha = 1;
    } else if (n % 2 === 0) {
      c.fillStyle = 'rgba(120, 90, 40, 0.08)';
      c.fillRect(8, y - rowH / 2, W - 16, rowH);
    }
    c.fillStyle = '#2a2116';
    c.font = `bold ${Math.round(rowH * 0.78)}px Georgia, serif`;
    const letter = comb === BAUDOT.ltrs ? '—' : comb === BAUDOT.figs ? '' : (BAUDOT.letters[comb] ?? '');
    const figure = comb === BAUDOT.figs ? '—' : comb === BAUDOT.ltrs ? '' : (BAUDOT.figures[comb] ?? '');
    c.fillText(letter === '*' ? '✱' : letter, colL, y);
    c.font = `${Math.round(rowH * 0.74)}px Georgia, serif`;
    c.fillText(figure === '*' ? '✱' : figure, colF, y);
    if (comb === BAUDOT.ltrs || comb === BAUDOT.figs) {
      c.font = `italic ${Math.round(rowH * 0.5)}px Georgia, serif`;
      c.fillText(comb === BAUDOT.ltrs ? 'blanc lettres' : 'blanc chiffres', (colL + colF) / 2, y);
    }
    KEY_ORDER.forEach((u, i) => {
      if (u < 0) return;
      const x = keyX0 + keyDX * (i + 0.5);
      const on = (comb >> u) & 1;
      c.beginPath();
      c.arc(x, y, rowH * 0.28, 0, Math.PI * 2);
      if (on) {
        c.fillStyle = '#2a2116';
        c.fill();
      } else {
        c.strokeStyle = 'rgba(42,33,22,0.45)';
        c.lineWidth = 2;
        c.stroke();
      }
    });
  }
  s.update();
}
