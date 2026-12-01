/**
 * N's bench: the stack today as one tall diagram standing on the table, and
 * beside it a phone showing the message. Clicking a layer (or one of its
 * Bench chips) opens that Bench, by the same address the Map and the Reading
 * use (#/bench/<id>); the shell does the rest. The phone's letters are the
 * carried fonts part's outlines filled at the phone's dots, over a glass
 * keyboard in the carried keyboard part's QWERTY rows.
 */
import * as THREE from 'three';
import type { StationView, ViewContext } from '../../contracts/station';
import { Bitmap } from '../../parts/glyphs/bitmap';
import { BENCH_SANS, glyphMatrix, outlineGlyph } from '../../parts/glyphs/outline';
import { fillPath } from '../../parts/glyphs/raster';
import { paintBitmap } from '../../parts/glyphs/view';
import { layout, letterRows } from '../../parts/keyboard';
import { defineMaterial, mat } from '../../parts/materials';
import { stationLabel } from '../catalog';
import type { NowModel } from './model';
import { drawPanel, hitPanel, PANEL_H, PANEL_W } from './panel';
import { benchHash } from './rows';
import './n.css';

defineMaterial('n-phone', { color: 0x1d1f22, metalness: 0.6, roughness: 0.3 });

export function buildNowView(ctx: ViewContext, m: NowModel): StationView {
  const { stage, hud } = ctx;
  const root = stage.root;
  const offs: (() => void)[] = [];

  // ---- the diagram, standing tall -------------------------------------------------------------------------------
  const W = 0.66;
  const H = (W * PANEL_H) / PANEL_W;
  const panel = new THREE.Group();
  panel.name = 'stack';
  const surface = stage.surface({ width: W, height: H, pxPerMetre: PANEL_W / W, name: 'stack-face', emissive: true });
  surface.texture.magFilter = THREE.LinearFilter;
  const back = new THREE.Mesh(new THREE.BoxGeometry(W + 0.02, H + 0.02, 0.012), mat('walnut'));
  back.position.set(0, H / 2 + 0.03, -0.007);
  back.castShadow = true;
  surface.mesh.position.set(0, H / 2 + 0.03, 0.0005);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(W * 0.7, 0.03, 0.16), mat('walnut'));
  foot.position.set(0, 0.015, -0.03);
  panel.add(back, surface.mesh, foot);
  panel.position.set(0.12, 0, -0.18);
  panel.rotation.x = -0.06;
  root.add(panel);
  stage.tagPart(panel, 'stack', () => ({ layers: m.layers.length, 'with a Bench': m.layers.filter((l) => l.ancestors.length).length }), {
    name: 'The stack today',
    rule: 'The same message, layer by layer, as it moves today: each layer a machine doing one step, and each one the descendant of a Bench in this history. Nothing here is simulated: click a layer to open the Bench it came from.',
  });

  let hover: { row: number; id: string | null } | null = null;
  let dirty = true;
  const draw = () => {
    drawPanel(surface.ctx, m.layers, { message: m.messageText(), bytes: m.bytes(), hover });
    surface.update();
  };
  const at = (uv: THREE.Vector2 | null) => {
    if (!uv) return null;
    const p = surface.toPixels(uv);
    return hitPanel(m.layers, p.x, p.y);
  };
  offs.push(
    stage.interact(surface.mesh, {
      cursor: 'pointer',
      card: false,
      onMove: (e) => {
        const h = at(e.uv);
        if ((h?.row ?? -1) !== (hover?.row ?? -1) || (h?.id ?? null) !== (hover?.id ?? null)) {
          hover = h;
          dirty = true;
        }
      },
      onHover: (over) => {
        if (!over && hover) {
          hover = null;
          dirty = true;
        }
      },
      onClick: (e) => {
        const h = at(e.uv);
        if (!h) return;
        if (!h.id) {
          hud.toast(`${m.layers[h.row].layer}: no Bench here. Encryption on the connection (SSL, 1994–95; TLS, 1999) came after this history.`, 4000);
          return;
        }
        // the shell's own navigation, as the Map's and the Reading's links do it
        location.hash = benchHash(h.id);
      },
    }),
  );

  // ---- the phone, with the message ---------------------------------------------------------------------------------
  const phone = new THREE.Group();
  phone.name = 'phone';
  const PW = 0.071;
  const PH = 0.147;
  const body = new THREE.Mesh(new THREE.BoxGeometry(PW, PH, 0.008), mat('n-phone'));
  body.castShadow = true;
  const dots = { w: 390, h: 800 };
  const screen = stage.surface({ width: PW - 0.006, height: PH - 0.012, pxPerMetre: dots.w / (PW - 0.006), name: 'phone-screen', emissive: true });
  screen.mesh.position.z = 0.0042;
  phone.add(body, screen.mesh);
  // leaning on a little stand
  phone.rotation.x = -0.35;
  phone.position.set(-0.36, 0.075, 0.12);
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.012, 0.06), mat('enamel-grey'));
  stand.position.set(-0.36, 0.006, 0.1);
  root.add(phone, stand);
  stage.tagPart(phone, 'glyphs', () => ({ font: 'outlines, filled at the screen’s dots', message: m.messageText() }));
  stage.label(phone, 'Today: a glass screen', { offset: [0, 0.1, 0] });

  const drawPhone = () => {
    const c = screen.ctx;
    const cw = screen.canvas.width;
    const ch = screen.canvas.height;
    c.fillStyle = '#f7f6f2';
    c.fillRect(0, 0, cw, ch);
    // a message bubble, its letters filled from outlines (the carried fonts part)
    const size = 30;
    const pic = new Bitmap(cw - 60, 420);
    let pen = 6;
    let base = size + 4;
    for (const word of m.messageText().split(/(\s+)/)) {
      let w = 0;
      for (const chr of word) w += (outlineGlyph(BENCH_SANS, chr).advance * size) / 1000;
      if (pen + w > pic.width - 6 && pen > 6 && word.trim()) {
        pen = 6;
        base += Math.round(size * 1.3);
      }
      for (const chr of word) {
        if (chr.trim()) fillPath(pic, outlineGlyph(BENCH_SANS, chr).path, { matrix: glyphMatrix(BENCH_SANS, size, pen, base) });
        pen += (outlineGlyph(BENCH_SANS, chr).advance * size) / 1000;
      }
      if (base > pic.height - 10) break;
    }
    const bubbleH = Math.min(pic.height, base + Math.round(size * 0.5));
    c.fillStyle = '#3b7bd6';
    c.beginPath();
    c.roundRect(24, 90, cw - 48, bubbleH + 20, 26);
    c.fill();
    paintBitmap(c, pic, { x: 40, y: 100, on: '#ffffff', off: null, src: { x: 0, y: 0, w: pic.width, h: bubbleH } });
    // the glass keyboard: the QWERTY rows the keyboard part keeps
    const rows = letterRows(layout('vt100'));
    const ky = ch - 300;
    c.fillStyle = '#d5d7dc';
    c.fillRect(0, ky - 20, cw, 320);
    c.font = '600 26px system-ui, sans-serif';
    c.textAlign = 'center';
    rows.forEach((r, i) => {
      const kw = (cw - 20) / 10;
      const x0 = 10 + ((10 - r.length) * kw) / 2;
      for (let k = 0; k < r.length; k++) {
        c.fillStyle = '#ffffff';
        c.beginPath();
        c.roundRect(x0 + k * kw + 3, ky + i * 72, kw - 6, 60, 8);
        c.fill();
        c.fillStyle = '#222';
        c.fillText(r[k], x0 + k * kw + kw / 2, ky + i * 72 + 40);
      }
    });
    c.textAlign = 'start';
    screen.update();
  };

  // ---- cameras and the HUD -----------------------------------------------------------------------------------------
  stage.addView('The stack', { position: [-0.02, 0.6, 1.5], target: [-0.02, 0.5, -0.16] });
  stage.addView('The top of the stack', { position: [0.12, 0.86, 0.48], target: [0.12, 0.78, -0.2] });
  stage.addView('The phone', { position: [-0.36, 0.2, 0.36], target: [-0.36, 0.08, 0.12] });
  stage.setView('The stack', false);

  const panelEl = hud.panel({ title: 'N · now: shown, not simulated', corner: 'tl' });
  const hint = document.createElement('div');
  hint.className = 'n-hint';
  hint.textContent = 'The same message, as it moves today. Nothing here runs: click any layer (or a Bench under “came from”) to open the Bench that layer came from.';
  panelEl.append(hint);
  const setHover = hud.readout(panelEl, 'Layer', '—');

  return {
    frame() {
      if (dirty) {
        dirty = false;
        draw();
        drawPhone();
        const l = hover ? m.layers[hover.row] : null;
        setHover(l ? `${l.layer} → ${hover?.id ? stationLabel(hover.id) : 'no Bench'}` : '—');
      }
    },
    dispose() {
      for (const off of offs) off();
    },
  };
}
