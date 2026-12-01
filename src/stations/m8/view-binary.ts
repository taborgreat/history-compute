/**
 * Binary on paper: the page of Leibniz's 1703 memoir with its table of the
 * numbers 0 to 32 and his worked examples, and the working sheet where the
 * accounts are written in binary and added column by column, a dot under each
 * column that carries.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import { mat } from '../../parts/materials';
import { LEIBNIZ_EXAMPLES, numberTable } from './arith';
import type { BinaryDesk } from './binary';

export const SHEET = { w: 0.21, h: 0.297 };
export const PAGE = { w: 0.17, h: 0.23 };

export interface BinaryView {
  readonly group: THREE.Group;
  update(): void;
  dispose(): void;
}

export function buildBinaryView(stage: Stage, desk: BinaryDesk): BinaryView {
  const g = new THREE.Group();
  g.name = 'binary';

  // ---- the memoir's page, drawn once ----------------------------------------------------------
  const page = stage.surface({ width: PAGE.w, height: PAGE.h, pxPerMetre: 4000, name: 'Leibniz 1703, p. 86' });
  page.mesh.rotation.x = -Math.PI / 2;
  page.mesh.position.set(SHEET.w / 2 + PAGE.w / 2 + 0.02, 0.0012, -0.02);
  page.mesh.rotation.z = -0.06;
  g.add(page.mesh);
  drawMemoir(page.ctx, page.canvas.width, page.canvas.height);
  page.update();

  // ---- the working sheet ------------------------------------------------------------------------
  const sheet = stage.surface({ width: SHEET.w, height: SHEET.h, pxPerMetre: 3600, name: 'binary working sheet' });
  sheet.mesh.rotation.x = -Math.PI / 2;
  sheet.mesh.position.set(0, 0.0012, 0);
  g.add(sheet.mesh);
  const under = new THREE.Mesh(new THREE.BoxGeometry(SHEET.w + 0.012, 0.001, SHEET.h + 0.012), mat('walnut'));
  under.position.y = 0.0005;
  g.add(under);
  // the inkwell and pen
  const well = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.03, 16), mat('enamel-black'));
  well.position.set(-SHEET.w / 2 - 0.035, 0.015, -SHEET.h / 2 + 0.04);
  well.castShadow = true;
  const quill = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0005, 0.16, 6), mat('paper'));
  quill.position.set(-SHEET.w / 2 - 0.03, 0.06, -SHEET.h / 2 + 0.035);
  quill.rotation.z = 0.5;
  quill.rotation.x = -0.25;
  g.add(well, quill);

  let drawn = -1;
  const off = desk.changed.on(() => (drawn = -1));

  return {
    group: g,
    update() {
      if (drawn === desk.lines.length * 1000 + (desk.lines[desk.lines.length - 1]?.text.length ?? 0)) return;
      drawn = desk.lines.length * 1000 + (desk.lines[desk.lines.length - 1]?.text.length ?? 0);
      drawSheet(sheet.ctx, sheet.canvas.width, sheet.canvas.height, desk);
      sheet.update();
    },
    dispose() {
      off();
    },
  };
}

const INK = '#1f1a14';
const FAINT = '#a59a86';
const PAPER = '#f2ead6';

function drawMemoir(x: CanvasRenderingContext2D, W: number, H: number): void {
  x.fillStyle = '#efe5cc';
  x.fillRect(0, 0, W, H);
  x.fillStyle = INK;
  x.textBaseline = 'alphabetic';
  x.font = `600 ${Math.round(H * 0.022)}px Georgia, serif`;
  x.textAlign = 'center';
  x.fillText("86   MÉMOIRES DE L'ACADÉMIE ROYALE", W * 0.56, H * 0.045);
  x.font = `700 ${Math.round(H * 0.024)}px Georgia, serif`;
  x.textAlign = 'left';
  x.fillText('TABLE', W * 0.04, H * 0.045);
  x.font = `${Math.round(H * 0.016)}px Georgia, serif`;
  x.fillText('DES', W * 0.07, H * 0.065);
  x.font = `600 ${Math.round(H * 0.019)}px Georgia, serif`;
  x.fillText('NOMBRES.', W * 0.03, H * 0.088);
  // the table: binary with small zeros filling the columns, then the number
  const rows = numberTable(32);
  const top = H * 0.115;
  const lh = (H * 0.86) / rows.length;
  const cw = W * 0.033;
  const right = W * 0.04 + cw * 6;
  rows.forEach((r, i) => {
    const y = top + i * lh + lh * 0.75;
    const lead = r.bits.length - r.bits.replace(/^0+/, '').length;
    [...r.bits].forEach((b, k) => {
      const small = k < lead && !(r.n === 0 && k === r.bits.length - 1);
      x.font = `${small ? 400 : 600} ${Math.round(lh * (small ? 0.55 : 0.8))}px Georgia, serif`;
      x.fillStyle = small ? FAINT : INK;
      x.textAlign = 'center';
      x.fillText(b, W * 0.04 + cw * (k + 0.5), y);
    });
    x.fillStyle = INK;
    x.font = `${Math.round(lh * 0.8)}px Georgia, serif`;
    x.textAlign = 'left';
    x.fillText(String(r.n), right + cw * 0.9, y);
  });
  x.strokeStyle = INK;
  x.lineWidth = 2;
  for (const dx of [0.35, 0.55]) {
    x.beginPath();
    x.moveTo(right + cw * dx, top);
    x.lineTo(right + cw * dx, top + lh * rows.length);
    x.stroke();
  }
  // the examples, as printed
  const col = W * 0.42;
  let y = H * 0.14;
  const ex = (title: string, list: readonly (readonly string[])[], op: 'add' | 'sub' | 'mul' | 'div') => {
    x.font = `italic ${Math.round(H * 0.019)}px Georgia, serif`;
    x.fillStyle = INK;
    x.textAlign = 'left';
    x.fillText(title, col, y);
    y += H * 0.03;
    const lh2 = H * 0.022;
    const width = W * 0.17;
    list.slice(0, op === 'div' ? 1 : 3).forEach((e, k) => {
      const cx = col + k * width + width * 0.75;
      const toDec = (s: string) => String(parseInt(s, 2));
      x.font = `${Math.round(lh2 * 0.85)}px Georgia, serif`;
      x.textAlign = 'right';
      const lines = op === 'div' ? [`${e[0]} ÷ ${e[1]}`, `= ${e[2]}`] : [e[0], e[1], e[2]];
      const decs = op === 'div' ? [`${toDec(e[0])} ÷ ${toDec(e[1])}`, `${toDec(e[2])}`] : [toDec(e[0]), toDec(e[1]), toDec(e[2])];
      lines.forEach((l, li) => {
        const ly = y + li * lh2 + (li === 2 ? lh2 * 0.35 : 0);
        x.fillText(l, cx, ly);
        x.textAlign = 'left';
        x.fillText(decs[li], cx + W * 0.012, ly);
        x.textAlign = 'right';
      });
      if (op !== 'div') {
        x.beginPath();
        x.moveTo(cx - W * 0.09, y + lh2 * 1.35);
        x.lineTo(cx + W * 0.05, y + lh2 * 1.35);
        x.stroke();
      }
    });
    y += lh2 * 4.2;
  };
  ex("Pour l'Addition par exemple", LEIBNIZ_EXAMPLES.addition, 'add');
  ex('Pour la Soustraction', LEIBNIZ_EXAMPLES.subtraction, 'sub');
  ex('Pour la Multiplication', LEIBNIZ_EXAMPLES.multiplication, 'mul');
  ex('Pour la Division', LEIBNIZ_EXAMPLES.division, 'div');
  x.font = `italic ${Math.round(H * 0.016)}px Georgia, serif`;
  x.textAlign = 'left';
  const quote = ["Et toutes ces opérations sont si aisées,", "qu'on n'a jamais besoin de rien essayer", 'ni deviner …'];
  quote.forEach((q, i) => x.fillText(q, col, y + i * H * 0.022));
}

function drawSheet(x: CanvasRenderingContext2D, W: number, H: number, desk: BinaryDesk): void {
  x.fillStyle = PAPER;
  x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(120,100,70,0.18)';
  x.lineWidth = 1;
  const lh = H / 30;
  for (let y = lh * 2; y < H; y += lh) {
    x.beginPath();
    x.moveTo(W * 0.05, y);
    x.lineTo(W * 0.95, y);
    x.stroke();
  }
  x.fillStyle = INK;
  x.font = `italic 600 ${Math.round(lh * 0.62)}px Georgia, serif`;
  x.textAlign = 'center';
  x.fillText("The merchant's accounts, in 0 and 1", W / 2, lh * 1.2);
  // the last lines that fit
  const maxLines = 27;
  const lines = desk.lines.slice(-maxLines);
  const cw = W * 0.036;
  const right = W * 0.68; // binary numbers end here; decimals follow the bar
  lines.forEach((l, i) => {
    const y = lh * (2.7 + i);
    x.fillStyle = INK;
    switch (l.kind) {
      case 'title':
        x.font = `italic ${Math.round(lh * 0.6)}px Georgia, serif`;
        x.textAlign = 'left';
        x.fillText(l.text, W * 0.07, y);
        break;
      case 'halving':
      case 'note':
      case 'check':
        x.font = `${l.kind === 'check' ? '600 ' : ''}${Math.round(lh * (l.kind === 'check' ? 0.5 : 0.5))}px "Courier New", monospace`;
        x.fillStyle = l.kind === 'note' ? '#4a4032' : '#1a1611';
        x.textAlign = 'left';
        x.fillText(fit(x, l.text, W * 0.86), W * 0.08, y);
        break;
      case 'rule':
        x.strokeStyle = INK;
        x.lineWidth = 2;
        x.beginPath();
        x.moveTo(right - cw * 17, y - lh * 0.45);
        x.lineTo(right + cw * 0.2, y - lh * 0.45);
        x.stroke();
        break;
      default: {
        const bits = l.bits ?? l.text;
        x.font = `600 ${Math.round(lh * 0.64)}px "Courier New", monospace`;
        x.textAlign = 'center';
        [...bits].forEach((b, k) => x.fillText(b, right - cw * (bits.length - k - 0.5), y));
        if (l.dots?.length) {
          // Leibniz's dots: one under each column a carry goes into, above the rule
          x.fillStyle = '#8a2a1e';
          for (const p of l.dots) {
            x.beginPath();
            x.arc(right - cw * (p + 0.5), y - lh * 1.72, lh * 0.13, 0, Math.PI * 2);
            x.fill();
          }
          x.fillStyle = INK;
        }
        if (l.dec) {
          x.font = `${Math.round(lh * 0.56)}px Georgia, serif`;
          x.textAlign = 'left';
          x.fillText(l.dec, right + cw * 0.9, y);
          x.fillRect(right + cw * 0.45, y - lh * 0.62, 2, lh * 0.8);
        }
        if (l.writing) {
          x.fillStyle = '#8a2a1e';
          x.fillRect(right - cw * (bits.length + 0.9), y - lh * 0.1, cw * 0.5, 3);
        }
      }
    }
  });
}

function fit(x: CanvasRenderingContext2D, text: string, max: number): string {
  if (x.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 4 && x.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}
