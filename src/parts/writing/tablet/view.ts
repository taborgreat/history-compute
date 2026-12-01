/**
 * The clay tablet's look: a pillow of clay (about 5 × 7 cm for a letter) lying
 * flat, its face drawn as a canvas: the signs pressed in reading order, left
 * to right and line by line, the sign under way half-pressed. The clay darkens
 * when wet and pales as it dries; baked, it turns red-brown.
 *
 * Inside: the reading of every word floats over the tablet, as an
 * Assyriologist would transliterate it, and what it says.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Stage } from '../../../bench/stage';
import type { PartView } from '../../../contracts/part';
import { mat } from '../../materials';
import '../materials';
import type { ClayState, ClayTablet } from './model';
import { CLAY_CSS, paintClay, pressSign, signWidth } from './draw';

export interface TabletViewOptions {
  name?: string;
  /** Sign height on the face, m (Old Babylonian letters: a few millimetres). */
  signHeight?: number;
  /** Canvas resolution. */
  pxPerMetre?: number;
}

export interface TabletView extends PartView {
  /** Where the next wedge goes, on the face, in the tablet's space. */
  nextSpot(): THREE.Vector3;
  /** Redraw the face now (also done on every change). */
  redraw(): void;
}

const MAT_FOR: Record<ClayState, string> = { wet: 'clay-wet', 'leather-hard': 'clay', dry: 'clay-dry', baked: 'clay-baked' };

export function buildTabletView(stage: Stage, tablet: ClayTablet, o: TabletViewOptions = {}): TabletView {
  const g = new THREE.Group();
  g.name = o.name ?? 'tablet';
  const W = tablet.width;
  const H = tablet.height;
  const T = tablet.thickness;
  const r = Math.min(T * 0.45, 0.008);
  const body = new THREE.Mesh(new RoundedBoxGeometry(W, T, H, 4, r), mat('clay-wet'));
  body.position.y = T / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  const ppm = o.pxPerMetre ?? 9000;
  const fw = W - r * 1.2;
  const fh = H - r * 1.2;
  const face = stage.surface({ width: fw, height: fh, pxPerMetre: ppm, name: 'tablet-face' });
  face.mesh.rotation.x = -Math.PI / 2;
  face.mesh.position.y = T + 0.0002;
  g.add(face.mesh);

  const cw = face.canvas.width;
  const ch = face.canvas.height;
  const px = (o.signHeight ?? 0.0055) * ppm;
  const margin = px * 0.45;
  let spots: { x: number; y: number }[] = [];
  let lastState: ClayState | null = null;
  let lastKey = '';

  const layout = () => {
    const ctx = face.ctx;
    const out: { x: number; y: number }[] = [];
    let x = margin;
    let y = margin;
    let word = -1;
    for (const s of tablet.signs) {
      const w = signWidth(ctx, s.sign.glyph, s.value, px);
      const gap = word !== -1 && s.word !== word ? px * 0.45 : px * 0.08;
      if (x + gap + w > cw - margin && x > margin) {
        x = margin;
        y += px * 1.3;
      } else if (out.length) x += gap;
      out.push({ x, y });
      x += w;
      word = s.word;
    }
    // where the next sign would go
    out.push({ x: x + (tablet.signs.length ? px * 0.3 : 0), y });
    return out;
  };

  const redraw = () => {
    const st = tablet.state();
    const ctx = face.ctx;
    const [base, mottle] = CLAY_CSS[st];
    paintClay(ctx, cw, ch, base, mottle, 7);
    // faint ruling, as many letters had
    ctx.strokeStyle = 'rgba(60,35,20,0.18)';
    ctx.lineWidth = 1.5;
    for (let ly = margin + px * 1.18; ly < ch - margin; ly += px * 1.3) {
      ctx.beginPath();
      ctx.moveTo(margin * 0.5, ly);
      ctx.lineTo(cw - margin * 0.5, ly);
      ctx.stroke();
    }
    spots = layout();
    tablet.signs.forEach((s, i) => pressSign(ctx, s.sign.glyph, s.value, spots[i].x, spots[i].y, px, s.done / s.sign.wedges));
    face.update();
    body.material = mat(MAT_FOR[st]);
    lastState = st;
  };
  redraw();

  const off = tablet.changed.on(() => redraw());
  const label = stage.label(g, '', { offset: [0, T + 0.012, -H / 2 - 0.004], inside: true, className: 'tablet-reading' });

  stage.tagPart(g, 'clay-tablet', () => tablet.inspect());
  return {
    partId: 'clay-tablet',
    object: g,
    update() {
      if (tablet.state() !== lastState) redraw();
      const key = `${tablet.translit()}|${tablet.readBack()}`;
      if (key !== lastKey) {
        lastKey = key;
        label.set(tablet.signs.length ? `${tablet.translit()}  →  “${tablet.readBack()}”` : '');
      }
    },
    setInside() {},
    state: () => tablet.inspect(),
    redraw,
    nextSpot() {
      const s = spots[tablet.signs.length] ?? spots[spots.length - 1] ?? { x: margin, y: margin };
      const cur = tablet.signs.length && tablet.signs[tablet.signs.length - 1].done < tablet.signs[tablet.signs.length - 1].sign.wedges ? spots[tablet.signs.length - 1] : s;
      return new THREE.Vector3((cur.x + px * 0.4) / cw * fw - fw / 2, T, (cur.y + px * 0.5) / ch * fh - fh / 2);
    },
    dispose() {
      off();
      label.dispose();
    },
  };
}
