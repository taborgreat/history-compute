/**
 * Written sheets' looks: a parchment page (a ruled leaf lying on the desk) or
 * a papyrus roll (unrolled between its two rolled ends, the text in narrow
 * columns). The letters are drawn on a canvas from the WrittenSheet, one cell
 * per letter as a trained hand keeps them, with every correction a reader
 * would see: dots under a deleted word, a scraped and rewritten letter, a
 * left-out line written in the margin, with 'hd' (hic deest, something is
 * missing here) at the gap and 'hs' (hic scribe) beside the addition.
 *
 * Inside: the slips nobody has caught yet are marked in red: a misread letter
 * underlined, a doubled word boxed, a caret where a line was skipped.
 */
import * as THREE from 'three';
import type { Stage } from '../../../bench/stage';
import type { PartView } from '../../../contracts/part';
import { mat } from '../../materials';
import '../materials';
import type { WrittenSheet } from './model';

export interface SheetViewOptions {
  name?: string;
  kind?: 'page' | 'scroll';
  /** CSS font family for the hand. */
  font?: string;
  /** Draw the letters in capitals. */
  capitals?: boolean;
  pxPerMetre?: number;
  /** Ink colour. */
  ink?: string;
  /** A heading drawn above the text (a title in red, a rubric). */
  rubric?: string;
}

export interface SheetView extends PartView {
  /** Where letter i sits (i = glyph count: where the next one goes), in the sheet's space, on its face. */
  letterSpot(i: number): THREE.Vector3;
  /** Highlight the letter a reader or copyist is at (null for none). */
  setCursor(i: number | null): void;
  redraw(): void;
}

export function buildSheetView(stage: Stage, sheet: WrittenSheet, o: SheetViewOptions = {}): SheetView {
  const kind = o.kind ?? (sheet.material === 'papyrus' ? 'scroll' : 'page');
  const g = new THREE.Group();
  g.name = o.name ?? (kind === 'scroll' ? 'scroll' : 'page');
  const W = sheet.width;
  const H = sheet.height;
  const ppm = o.pxPerMetre ?? 3000;
  const face = stage.surface({ width: W, height: H, pxPerMetre: ppm, name: `${g.name}-face` });
  face.mesh.rotation.x = -Math.PI / 2;
  face.mesh.position.y = 0.0012;
  g.add(face.mesh);
  // the leaf's edge, or the roll's ends
  if (kind === 'page') {
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(W + 0.004, 0.001, H + 0.004), mat('vellum-edge'));
    leaf.position.y = 0.0005;
    leaf.receiveShadow = true;
    g.add(leaf);
  } else {
    for (const sx of [-1, 1]) {
      const r = sx < 0 ? 0.016 : 0.011;
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(r, r, H + 0.01, 20).rotateX(Math.PI / 2), mat('papyrus'));
      roll.position.set(sx * (W / 2 + r * 0.8), r, 0);
      roll.castShadow = true;
      g.add(roll);
    }
  }

  const cw = face.canvas.width;
  const chh = face.canvas.height;
  const ctx = face.ctx;
  const isScroll = kind === 'scroll';
  const columns = isScroll ? Math.max(1, sheet.columns) : 1;
  const top = chh * (o.rubric ? 0.13 : 0.08);
  const bottom = chh * 0.06;
  const lineH = (chh - top - bottom) / sheet.lines;
  const family = o.font ?? (o.capitals ? '"Times New Roman", Times, serif' : 'Georgia, "Times New Roman", serif');
  // the hand's size comes from the ruling; a line of `cols` letters at that size sets the column's width
  const fontPx = lineH * (o.capitals ? 0.62 : 0.7);
  ctx.font = `${Math.round(fontPx)}px ${family}`;
  const sample = o.capitals ? 'ABCDEFGHIKLMNOPQRSTVXYZ' : 'abcdefghiklmnopqrstuxyz etiam';
  const avgW = ctx.measureText(sample).width / sample.length;
  const tracking = avgW * (o.capitals ? 0.08 : 0.02);
  const colGap = cw * 0.045;
  const colW = Math.min((cw * 0.9 - colGap * (columns - 1)) / columns, sheet.cols * (avgW + tracking));
  const marginX = (cw - colW * columns - colGap * (columns - 1)) / 2;
  const cell = colW / sheet.cols;
  const ink = o.ink ?? '#231a12';
  let cursor: number | null = null;
  let inside = false;
  let dirty = true;
  /** Lines laid out per page (or per stretch of columns on the roll); the current page is the last. */
  let spots: { x: number; y: number }[] = [];

  const ground = () => {
    if (sheet.material === 'papyrus') {
      ctx.fillStyle = '#d9c28a';
      ctx.fillRect(0, 0, cw, chh);
      // the fibres: horizontal on the side written first
      ctx.globalAlpha = 0.16;
      for (let y = 0; y < chh; y += 3) {
        ctx.fillStyle = y % 9 === 0 ? '#8a6e3c' : '#f2e2b0';
        ctx.fillRect(0, y, cw, 1);
      }
      ctx.globalAlpha = 0.08;
      ctx.fillStyle = '#6d5530';
      for (let k = 1; k < 4; k++) ctx.fillRect((cw * k) / 4, 0, 3, chh); // sheet joins (kolleseis)
      ctx.globalAlpha = 1;
    } else {
      const grd = ctx.createRadialGradient(cw / 2, chh / 2, Math.min(cw, chh) * 0.2, cw / 2, chh / 2, Math.max(cw, chh) * 0.75);
      grd.addColorStop(0, '#efe0bd');
      grd.addColorStop(1, '#d9c294');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, cw, chh);
      // dry-point ruling and the prickings down the edge
      ctx.strokeStyle = 'rgba(120,96,60,0.22)';
      ctx.lineWidth = 1;
      for (let i = 0; i <= sheet.lines; i++) {
        const y = top + lineH * (i + 0.78);
        ctx.beginPath();
        ctx.moveTo(marginX * 0.7, y);
        ctx.lineTo(cw - marginX * 0.7, y);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(marginX - 4, top * 0.7);
      ctx.lineTo(marginX - 4, chh - bottom * 0.5);
      ctx.moveTo(cw - marginX + 4, top * 0.7);
      ctx.lineTo(cw - marginX + 4, chh - bottom * 0.5);
      ctx.stroke();
    }
    if (o.rubric) {
      ctx.fillStyle = '#9b2d1f';
      ctx.font = `${Math.round(fontPx * 1.05)}px ${family}`;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(o.rubric, marginX, top - lineH * 0.55);
    }
  };

  const redraw = () => {
    dirty = false;
    ground();
    const lines = sheet.layout();
    const perPage = sheet.lines * columns;
    const pageStart = Math.max(0, Math.floor(Math.max(0, lines.length - 1) / perPage) * perPage);
    spots = [];
    ctx.font = `${Math.round(fontPx)}px ${family}`;
    /** Where letter `col` of line `lineNo` starts: the line's letters at their own widths, as a hand spaces them. */
    let advLine = -1;
    let adv: number[] = [];
    const at = (lineNo: number, col: number) => {
      const rel = lineNo - pageStart;
      const c = Math.floor(rel / sheet.lines);
      const l = rel % sheet.lines;
      if (advLine !== lineNo) {
        advLine = lineNo;
        adv = [0];
        const chars = lines[lineNo]?.chars ?? [];
        for (const ch of chars) adv.push(adv[adv.length - 1] + ctx.measureText(o.capitals ? ch.ch.toUpperCase() : ch.ch).width + tracking);
      }
      const x = col < adv.length ? adv[col] : adv[adv.length - 1] + (col - adv.length + 1) * cell;
      return { x: marginX + c * (colW + colGap) + x, y: top + l * lineH + lineH * 0.72 };
    };
    // the letters
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const glyphs = sheet.glyphs;
    let lastSpot = at(pageStart, 0);
    lines.forEach((line, ln) => {
      line.chars.forEach((c, col) => {
        const p = at(ln, col);
        spots[c.glyph] = p;
        const w = Math.max(2, at(ln, col + 1).x - p.x);
        lastSpot = { x: p.x + w, y: p.y };
        if (ln < pageStart) return;
        const gl = glyphs[c.glyph];
        if (gl.rewritten) {
          // the scraped patch, paler and rough
          ctx.fillStyle = 'rgba(255,248,226,0.7)';
          ctx.fillRect(p.x - 1, p.y - fontPx * 0.8, w + 2, fontPx);
        }
        ctx.fillStyle = ink;
        ctx.fillText(o.capitals ? c.ch.toUpperCase() : c.ch, p.x, p.y);
        if (gl.erased) {
          // expunction: dots under the letters
          ctx.fillStyle = '#7a2418';
          ctx.beginPath();
          ctx.arc(p.x + w / 2, p.y + lineH * 0.16, Math.max(1.2, fontPx * 0.06), 0, Math.PI * 2);
          ctx.fill();
        }
        if (inside && !gl.erased && gl.slip === 'misread' && !gl.rewritten) {
          ctx.fillStyle = 'rgba(255,90,90,0.9)';
          ctx.fillRect(p.x, p.y + 3, w, 3);
        }
        if (inside && gl.slip === 'doubled' && !gl.erased) {
          ctx.strokeStyle = 'rgba(255,90,90,0.9)';
          ctx.lineWidth = 2;
          ctx.strokeRect(p.x, p.y - fontPx * 0.85, w, fontPx * 1.05);
        }
      });
    });
    spots[glyphs.length] = lastSpot;
    // omissions: a sign at the gap; the left-out text in the margin once supplied
    for (const om of sheet.omissions) {
      const p = spots[om.at] ?? lastSpot;
      if (om.supplied) {
        ctx.fillStyle = '#7a2418';
        ctx.font = `${Math.round(fontPx * 0.8)}px ${family}`;
        ctx.textAlign = 'left';
        ctx.fillText('hd', p.x - cell * 0.4, p.y - fontPx * 0.75); // hic deest: something is missing here
        ctx.font = `${Math.round(fontPx * 0.62)}px ${family}`;
        const mx = isScroll ? p.x : cw - marginX * 0.95;
        const text = (o.capitals ? om.text.toUpperCase() : om.text).trim();
        const maxW = isScroll ? colW : marginX * 0.9;
        let line = '';
        let y = p.y;
        ctx.fillText('hs', mx, y); // hic scribe: write it here
        for (const word of text.split(/(\s+)/)) {
          const t = line + word;
          if (ctx.measureText(t).width > maxW - fontPx && line) {
            ctx.fillText(line, mx + fontPx * 0.6, y);
            line = word.trimStart();
            y += fontPx * 0.7;
          } else line = t;
        }
        ctx.fillText(line, mx + fontPx * 0.6, y);
        ctx.font = `${Math.round(fontPx)}px ${family}`;
        ctx.textAlign = 'center';
      } else if (inside) {
        ctx.strokeStyle = 'rgba(255,90,90,0.95)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(p.x - cell * 0.4, p.y + 6);
        ctx.lineTo(p.x, p.y - fontPx * 0.4);
        ctx.lineTo(p.x + cell * 0.4, p.y + 6);
        ctx.stroke();
      }
    }
    if (cursor !== null && spots[cursor]) {
      const p = spots[cursor];
      ctx.fillStyle = 'rgba(111,211,255,0.28)';
      ctx.fillRect(p.x - 2, p.y - fontPx * 0.9, cell * 3, fontPx * 1.15);
    }
    face.update();
  };
  redraw();
  const off = sheet.changed.on(() => (dirty = true));

  stage.tagPart(g, kind === 'scroll' ? 'papyrus-scroll' : 'parchment-page', () => {
    const s = sheet.slips();
    return {
      material: sheet.material,
      letters: sheet.written,
      layout: `${sheet.lines} lines of about ${sheet.cols} letters${columns > 1 ? `, ${columns} columns` : ''}`,
      slips: s.made ? `${s.made} made, ${s.open} not yet corrected` : 'none',
    };
  });
  const toLocal = (p: { x: number; y: number }) => new THREE.Vector3((p.x / cw) * W - W / 2, 0.0015, (p.y / chh) * H - H / 2);
  return {
    partId: kind === 'scroll' ? 'papyrus-scroll' : 'parchment-page',
    object: g,
    update() {
      if (dirty) redraw();
    },
    setInside(on) {
      if (on === inside) return;
      inside = on;
      dirty = true;
    },
    letterSpot(i) {
      const p = spots[i] ?? spots[spots.length - 1] ?? { x: marginX, y: top + lineH * 0.72 };
      return toLocal({ x: p.x + cell / 2, y: p.y });
    },
    setCursor(i) {
      if (i === cursor) return;
      cursor = i;
      dirty = true;
    },
    redraw,
    dispose() {
      off();
    },
  };
}
