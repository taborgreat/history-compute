/**
 * v1 on the bench: an open book of seven-figure logarithms (Briggs's kind),
 * its pages drawn from the table itself, the entry under the computer's
 * finger marked; the worksheet filling in step by step; and, closed beside
 * them, Napier's Descriptio of 1614.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import { mat } from '../../parts/materials';
import type { LogTable } from './logtable';
import { fmt, TABLE_STEPS, type TablesComputer } from './tables';

export const PAGE = { w: 0.155, h: 0.225 };

export interface TablesView {
  readonly group: THREE.Group;
  update(): void;
  setInside(on: boolean): void;
  dispose(): void;
}

export function buildBook(stage: Stage, table: LogTable): { group: THREE.Group; left: CanvasSurface; right: CanvasSurface; show(page: number, mark: Mark | null): void } {
  const g = new THREE.Group();
  g.name = 'log-table';
  const board = new THREE.Mesh(new THREE.BoxGeometry(PAGE.w * 2 + 0.02, 0.012, PAGE.h + 0.012), mat('mahogany'));
  board.position.y = 0.006;
  board.castShadow = board.receiveShadow = true;
  g.add(board);
  const block = new THREE.Mesh(new THREE.BoxGeometry(PAGE.w * 2 + 0.004, 0.014, PAGE.h), mat('paper'));
  block.position.y = 0.019;
  g.add(block);
  const mk = (side: -1 | 1) => {
    const s = stage.surface({ width: PAGE.w, height: PAGE.h, pxPerMetre: 5200, name: side < 0 ? 'left page' : 'right page' });
    s.mesh.rotation.x = -Math.PI / 2;
    s.mesh.rotation.y = side * -0.06;
    s.mesh.position.set((side * PAGE.w) / 2 + side * 0.002, 0.0275, 0);
    g.add(s.mesh);
    return s;
  };
  const left = mk(-1);
  const right = mk(1);
  let shown = '';
  return {
    group: g,
    left,
    right,
    show(page, mark) {
      const sig = `${page}:${mark ? `${mark.row}/${mark.col}/${mark.both}` : ''}`;
      if (sig === shown) return;
      shown = sig;
      const lp = Math.max(1, page % 2 === 0 ? page : page - 1);
      const rp = lp + 1;
      drawPage(left, table, lp, mark && mark.page === lp ? mark : null);
      drawPage(right, table, rp, mark && mark.page === rp ? mark : null);
    },
  };
}

export interface Mark {
  page: number;
  row: number;
  col: number;
  both: boolean;
}

function drawPage(s: CanvasSurface, t: LogTable, page: number, mark: Mark | null): void {
  const { ctx: x, canvas } = s;
  const W = canvas.width;
  const H = canvas.height;
  x.fillStyle = '#f1e8d1';
  x.fillRect(0, 0, W, H);
  const rows = t.pageRows(page);
  if (!rows.length) {
    s.update();
    return;
  }
  const top = H * 0.085;
  const lh = (H * 0.88) / (rows.length + 1.5);
  const labelW = W * 0.13;
  const leadW = W * 0.07;
  const colW = (W * 0.9 - labelW - leadW - W * 0.06) / 10;
  const x0 = W * 0.04;
  const f = t.figures;
  const lead = f - 4; // figures printed once a line
  x.fillStyle = '#2a2218';
  x.font = `600 ${Math.round(H * 0.02)}px Georgia, serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(`LOGARITHMS OF NUMBERS · ${rows[0].row}0 – ${rows[rows.length - 1].row}9`, W / 2, H * 0.03);
  x.font = `${Math.round(H * 0.016)}px Georgia, serif`;
  x.fillText(String(page), page % 2 ? W * 0.94 : W * 0.06, H * 0.03);
  // headings
  const hy = top;
  x.font = `600 ${Math.round(lh * 0.62)}px Georgia, serif`;
  x.fillText('N', x0 + labelW / 2, hy);
  for (let c = 0; c < 10; c++) x.fillText(String(c), x0 + labelW + leadW + colW * (c + 0.5), hy);
  x.fillText('D', x0 + labelW + leadW + colW * 10 + W * 0.03, hy);
  x.strokeStyle = '#2a2218';
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(x0, hy + lh * 0.55);
  x.lineTo(W - x0, hy + lh * 0.55);
  x.stroke();
  const markRect = (cx: number, cy: number, w: number, color: string) => {
    x.fillStyle = color;
    x.fillRect(cx - w / 2, cy - lh * 0.5, w, lh);
  };
  rows.forEach((r, i) => {
    const y = top + lh * (i + 1.2);
    if (i % 5 === 0 && i) {
      x.strokeStyle = 'rgba(42,34,24,0.35)';
      x.lineWidth = 1;
      x.beginPath();
      x.moveTo(x0, y - lh * 0.55);
      x.lineTo(W - x0, y - lh * 0.55);
      x.stroke();
    }
    const e0 = r.entries[0];
    const leadText = String(e0).padStart(f, '0').slice(0, lead);
    const isMarkRow = mark && mark.row === r.row;
    if (isMarkRow) {
      markRect(x0 + labelW / 2, y, labelW, 'rgba(240,200,106,0.35)');
      markRect(x0 + labelW + leadW + colW * (mark.col + 0.5), y, colW, 'rgba(240,190,60,0.75)');
      if (mark.both && mark.col < 9) markRect(x0 + labelW + leadW + colW * (mark.col + 1.5), y, colW, 'rgba(240,200,106,0.4)');
    }
    if (mark && mark.both && mark.col === 9 && mark.row + 1 === r.row) markRect(x0 + labelW + leadW + colW * 0.5, y, colW, 'rgba(240,200,106,0.4)');
    x.fillStyle = '#1e1912';
    x.font = `600 ${Math.round(lh * 0.6)}px Georgia, serif`;
    x.textAlign = 'center';
    x.fillText(String(r.row), x0 + labelW / 2, y);
    x.font = `${Math.round(lh * 0.6)}px Georgia, serif`;
    x.fillText(leadText, x0 + labelW + leadW / 2, y);
    r.entries.forEach((e, c) => {
      const full = String(e).padStart(f, '0');
      const changed = full.slice(0, lead) !== leadText;
      x.fillText((changed ? '*' : '') + full.slice(lead), x0 + labelW + leadW + colW * (c + 0.5), y);
    });
    const D = Math.round((t.entry(r.row * 10 + 10) - e0) / 10);
    x.fillStyle = '#5a4a32';
    x.fillText(String(D), x0 + labelW + leadW + colW * 10 + W * 0.03, y);
  });
  s.update();
}

/** The book, the worksheet, Napier's book. */
export function buildTablesView(stage: Stage, c: TablesComputer, at: { book: [number, number, number]; sheet: [number, number, number]; napier: [number, number, number] }): TablesView {
  const g = new THREE.Group();
  g.name = 'tables';
  const book = buildBook(stage, c.table);
  book.group.position.set(...at.book);
  g.add(book.group);

  // the worksheet
  const sheet = stage.surface({ width: 0.16, height: 0.22, pxPerMetre: 4200, name: 'worksheet' });
  sheet.mesh.rotation.x = -Math.PI / 2;
  sheet.mesh.rotation.z = -0.05;
  sheet.mesh.position.set(at.sheet[0], 0.0012, at.sheet[2]);
  g.add(sheet.mesh);

  // Napier's book, closed
  const napier = new THREE.Group();
  napier.name = 'napier-1614';
  const cover = stage.surface({ width: 0.13, height: 0.19, pxPerMetre: 2400, name: 'Napier 1614' });
  cover.mesh.rotation.x = -Math.PI / 2;
  cover.mesh.position.y = 0.0322;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.032, 0.192), mat('walnut'));
  body.position.y = 0.016;
  body.castShadow = true;
  napier.add(body, cover.mesh);
  napier.position.set(...at.napier);
  napier.rotation.y = 0.25;
  g.add(napier);
  {
    const { ctx: x, canvas } = cover;
    const W = canvas.width;
    const H = canvas.height;
    x.fillStyle = '#4a2f1c';
    x.fillRect(0, 0, W, H);
    x.strokeStyle = '#c9a050';
    x.lineWidth = 4;
    x.strokeRect(10, 10, W - 20, H - 20);
    x.fillStyle = '#e0c27a';
    x.textAlign = 'center';
    x.font = `600 ${Math.round(H * 0.05)}px Georgia, serif`;
    ['MIRIFICI', 'LOGARITHMORUM', 'CANONIS', 'DESCRIPTIO'].forEach((l, i) => x.fillText(l, W / 2, H * (0.25 + i * 0.08)));
    x.font = `italic ${Math.round(H * 0.045)}px Georgia, serif`;
    x.fillText('Ioanne Nepero', W / 2, H * 0.62);
    x.fillText('Edinburgi, 1614', W / 2, H * 0.72);
    cover.update();
  }
  const napierLabel = stage.label(napier, "Napier's Descriptio, 1614: logarithms of sines", { offset: [0, 0.06, 0], className: 'm7-tag' });

  // Inside: logarithms as lengths. log a and log b laid end to end reach log ab: the table turns multiplying into adding.
  const line = stage.surface({ width: 0.62, height: 0.07, pxPerMetre: 2600, name: 'logarithms as lengths' });
  line.mesh.rotation.x = -Math.PI / 2;
  line.mesh.position.set(at.book[0] + 0.12, 0.002, at.book[2] + 0.19);
  line.mesh.visible = false;
  g.add(line.mesh);
  let lineSig = '';
  const drawLine = () => {
    const j = c.job;
    const sig = j ? `${j.a}:${j.b}:${j.done}` : 'none';
    if (sig === lineSig) return;
    lineSig = sig;
    const { ctx: x, canvas } = line;
    const W = canvas.width;
    const H = canvas.height;
    x.fillStyle = 'rgba(16,14,12,0.82)';
    x.fillRect(0, 0, W, H);
    const max = 8;
    const px = (v: number) => W * 0.04 + (v / max) * W * 0.92;
    x.strokeStyle = '#d8ccb0';
    x.fillStyle = '#d8ccb0';
    x.lineWidth = 2;
    x.font = `${Math.round(H * 0.16)}px Georgia, serif`;
    x.textAlign = 'center';
    x.beginPath();
    x.moveTo(px(0), H * 0.72);
    x.lineTo(px(max), H * 0.72);
    x.stroke();
    for (let k = 0; k <= max; k++) {
      x.fillRect(px(k) - 1, H * 0.66, 2, H * 0.12);
      x.fillText(`10${k === 0 ? '⁰' : k === 1 ? '¹' : k === 2 ? '²' : k === 3 ? '³' : k === 4 ? '⁴' : k === 5 ? '⁵' : k === 6 ? '⁶' : k === 7 ? '⁷' : '⁸'}`, px(k), H * 0.94);
    }
    if (j) {
      const la = Math.log10(j.a);
      const lb = Math.log10(j.b);
      const bar = (from: number, to: number, y: number, color: string, text: string) => {
        x.fillStyle = color;
        x.fillRect(px(from), y, px(to) - px(from), H * 0.14);
        x.fillStyle = '#f4ecd8';
        x.textAlign = 'left';
        x.font = `600 ${Math.round(H * 0.15)}px Georgia, serif`;
        x.fillText(text, px(from) + 6, y - H * 0.04);
      };
      bar(0, la, H * 0.3, '#6fd3ff', `log a = ${la.toFixed(4)}`);
      bar(la, la + lb, H * 0.3, '#7ee081', `+ log b = ${lb.toFixed(4)}`);
      x.strokeStyle = '#ffd36a';
      x.lineWidth = 3;
      x.beginPath();
      x.moveTo(px(la + lb), H * 0.18);
      x.lineTo(px(la + lb), H * 0.72);
      x.stroke();
      x.fillStyle = '#ffd36a';
      x.textAlign = 'right';
      x.fillText(`= log ab: ab = ${fmt(j.a * j.b)}`, px(la + lb) - 6, H * 0.16);
    }
    line.update();
  };
  let insideOn = false;

  let drawn = '';
  const drawSheet = () => {
    const j = c.job;
    const sig = j ? `${j.a}:${j.b}:${j.done}:${c.current?.step ?? ''}` : 'none';
    if (sig === drawn) return;
    drawn = sig;
    const { ctx: x, canvas } = sheet;
    const W = canvas.width;
    const H = canvas.height;
    x.fillStyle = '#f3ecd9';
    x.fillRect(0, 0, W, H);
    x.fillStyle = '#2b2620';
    const lh = H / 17;
    let y = lh * 1.1;
    const line = (text: string, opts: { bold?: boolean; small?: boolean; color?: string; indent?: number } = {}) => {
      x.fillStyle = opts.color ?? '#2b2620';
      x.font = `${opts.bold ? '600 ' : ''}${Math.round(lh * (opts.small ? 0.48 : 0.6))}px Georgia, serif`;
      x.textAlign = 'left';
      x.fillText(text, W * (0.06 + (opts.indent ?? 0)), y);
      y += lh * (opts.small ? 0.8 : 1);
    };
    if (!j) {
      line('(no question yet)', { color: '#8a7a5a' });
      sheet.update();
      return;
    }
    const t = c.table;
    const pad = (n: number) => String(n).padStart(t.figures, '0');
    line(`${fmt(j.a)} × ${fmt(j.b)}`, { bold: true });
    const steps = TABLE_STEPS.map((s) => s.id);
    const done = (id: string) => steps.indexOf(id as never) < j.done;
    if (done('find-a')) line(`log a: page ${j.la.place.page}, ${j.la.place.row} col ${j.la.place.col}: ${pad(j.la.entry)}`, { small: true });
    if (done('interp-a')) line(`D ${j.la.D} × .${j.la.restDigits} = ${j.la.pp}    log a = ${j.la.text}`, { indent: 0.02 });
    if (done('find-b')) line(`log b: page ${j.lb.place.page}, ${j.lb.place.row} col ${j.lb.place.col}: ${pad(j.lb.entry)}`, { small: true });
    if (done('interp-b')) line(`D ${j.lb.D} × .${j.lb.restDigits} = ${j.lb.pp}    log b = ${j.lb.text}`, { indent: 0.02 });
    if (done('add')) {
      x.strokeStyle = '#2b2620';
      x.beginPath();
      x.moveTo(W * 0.45, y - lh * 0.75);
      x.lineTo(W * 0.92, y - lh * 0.75);
      x.stroke();
      line(`sum = ${t.logText(j.sum)}`, { bold: true, indent: 0.32 });
    }
    if (done('find-anti')) line(`${pad(j.anti.mantissa)}: page ${j.anti.place.page}, ${j.anti.place.row} col ${j.anti.place.col} → ${j.anti.N}`, { small: true });
    if (done('interp-anti')) line(`(${pad(j.anti.mantissa)} − ${pad(j.anti.entry)}) ÷ ${j.anti.D} = .${String(j.anti.extra).padStart(2, '0')}  → ${j.anti.digits}`, { small: true });
    if (done('point')) {
      y += lh * 0.3;
      line(`product = ${fmt(j.anti.value)}`, { bold: true, color: '#7a1e12' });
    }
    if (c.current) line(`… ${c.current && TABLE_STEPS.find((s) => s.id === c.current!.step)?.label}`, { small: true, color: '#8a7a5a' });
    sheet.update();
  };

  return {
    group: g,
    update() {
      const o = c.open;
      book.show(o ? o.page : 75, o ? { page: o.page, row: o.row, col: o.col, both: o.both } : null);
      drawSheet();
      if (insideOn) drawLine();
    },
    setInside(on) {
      insideOn = on;
      line.mesh.visible = on;
      if (on) drawLine();
    },
    dispose() {
      napierLabel.dispose();
    },
  };
}
