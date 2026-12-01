/**
 * The crossbar switch's look, as Scudder and Reynolds drew it (BSTJ, 1939):
 * a welded frame; the select magnets in a column at the left end, two to each
 * of the five horizontal bars; the bars running the length of the switch, each
 * with a wire finger at every vertical; the vertical units, each with its
 * holding magnet at the bottom and its holding bar up the front; and the
 * crosspoint contacts, ten to a vertical. A bar rocks up or down as its
 * magnet pulls; a holding bar turns in as its magnet pulls, and a finger it
 * catches stays bent, its contacts closed (lit), until the magnet lets go.
 *
 * The 100-point switch is 20½ inches long (0.52 m) and 9½ inches high
 * (0.24 m) at scale 1; it stands upright facing +z.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { FLOW, defineMaterial, mat } from '../materials';
import { FieldLines } from '../relay/view';
import type { CrossbarSwitch } from './model';

defineMaterial('crossbar-frame', { color: 0x3a3d42, metalness: 0.6, roughness: 0.45 });
defineMaterial('crossbar-spring', { color: 0xc2c6cb, metalness: 0.9, roughness: 0.25 });

export interface CrossbarViewOptions {
  name?: string;
  scale?: number;
  /** A label under each vertical (the line on it), and beside each row (its junctor). */
  colLabel?: (col: number) => string;
  rowLabel?: (row: number) => string;
  /** A colour for a vertical's label tab (you, your friend). */
  colColor?: (col: number) => THREE.ColorRepresentation | null;
}

export interface CrossbarView extends PartView {
  /** World position of a vertical's wiring lug (bottom) and a row's (right end). */
  verticalLug(col: number, target?: THREE.Vector3): THREE.Vector3;
  rowLug(row: number, target?: THREE.Vector3): THREE.Vector3;
  /** World position of a crosspoint. */
  crosspoint(row: number, col: number, target?: THREE.Vector3): THREE.Vector3;
  step(dt: number): void;
}

export function buildCrossbarView(stage: Stage, xb: CrossbarSwitch, o: CrossbarViewOptions = {}): CrossbarView {
  const g = new THREE.Group();
  g.name = o.name ?? 'crossbar';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const L = 0.52;
  const H = 0.24;
  const rows = xb.rows;
  const cols = xb.cols;
  const x0 = -L / 2 + 0.09; // first vertical, after the select magnets
  const colPitch = (L - 0.12) / cols;
  const top = H - 0.028;
  const rowPitch = (H - 0.075) / rows;
  const colX = (c: number) => x0 + (c + 0.5) * colPitch;
  const rowY = (r: number) => top - (r + 0.5) * rowPitch;
  const barY = (b: number) => top - (2 * b + 1) * rowPitch;

  // the frame: top and bottom rails, end plates, a back plate
  const rail = (y: number, h: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(L, h, 0.05), mat('crossbar-frame'));
    m.position.set(0, y, -0.02);
    m.castShadow = true;
    body.add(m);
  };
  rail(H - 0.006, 0.012);
  rail(0.022, 0.044);
  for (const x of [-L / 2 + 0.004, L / 2 - 0.004]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.008, H, 0.06), mat('crossbar-frame'));
    p.position.set(x, H / 2, -0.02);
    p.castShadow = true;
    body.add(p);
  }
  const back = new THREE.Mesh(new THREE.BoxGeometry(L, H, 0.004), mat('enamel-grey'));
  back.position.set(0, H / 2, -0.045);
  body.add(back);

  // the select magnets: a column at the left end, one above and one below each bar
  const fields: FieldLines[] = [];
  const selectArms: THREE.Mesh[] = [];
  for (let r = 0; r < rows; r++) {
    const { bar, dir } = xb.barOf(r);
    const y = barY(bar) + dir * rowPitch * 0.55;
    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.03, 14), mat('copper-coil'));
    coil.rotation.z = Math.PI / 2;
    coil.position.set(-L / 2 + 0.03, y, 0.005);
    coil.castShadow = true;
    body.add(coil);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.012, 0.018), mat('iron'));
    arm.position.set(-L / 2 + 0.049, y, 0.005);
    body.add(arm);
    selectArms.push(arm);
    const f = new FieldLines(0.03, 0.0075, 'x', 1);
    f.object.position.copy(coil.position);
    body.add(f.object);
    fields.push(f);
    stage.tagPart(coil, 'crossbar', () => ({ 'select magnet': `row ${r} (${dir > 0 ? 'rocks its bar so the fingers go up' : 'rocks its bar so the fingers go down'})`, operated: xb.select[r].magnet.side === 'front', ...xb.state() }));
  }

  // the five selecting bars with their fingers
  const bars: { group: THREE.Group; fingers: THREE.Mesh[] }[] = [];
  for (let b = 0; b < xb.bars; b++) {
    const group = new THREE.Group();
    group.position.set(0, barY(b), 0.012);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, L - 0.06, 10), mat('steel'));
    rod.rotation.z = Math.PI / 2;
    rod.castShadow = true;
    group.add(rod);
    const fingers: THREE.Mesh[] = [];
    for (let c = 0; c < cols; c++) {
      const f = new THREE.Mesh(new THREE.CylinderGeometry(0.0006, 0.0006, 0.026, 5), mat('crossbar-spring'));
      f.rotation.x = Math.PI / 2;
      f.position.set(colX(c), 0, 0.013);
      group.add(f);
      fingers.push(f);
    }
    body.add(group);
    bars.push({ group, fingers });
  }
  // latched fingers: a bent finger stays at each closed crosspoint
  const latched: (THREE.Mesh | null)[][] = Array.from({ length: rows }, () => new Array(cols).fill(null));

  // the vertical units: crosspoint contacts, a holding bar, a hold magnet at the bottom
  const xpGeo = new THREE.BoxGeometry(colPitch * 0.42, rowPitch * 0.42, 0.008);
  const xpOpen = new THREE.MeshStandardMaterial({ color: 0xb9bdc2, metalness: 0.8, roughness: 0.35 });
  const xpClosed = new THREE.MeshStandardMaterial({ color: FLOW.mark, emissive: FLOW.mark, emissiveIntensity: 0.9, metalness: 0.3, roughness: 0.4 });
  const xps: THREE.Mesh[][] = Array.from({ length: rows }, () => []);
  const holdBars: THREE.Group[] = [];
  for (let c = 0; c < cols; c++) {
    const x = colX(c);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.004, top - 0.05, 0.004), mat('bakelite'));
    strip.position.set(x - colPitch * 0.3, (top + 0.05) / 2, -0.012);
    body.add(strip);
    for (let r = 0; r < rows; r++) {
      const m = new THREE.Mesh(xpGeo, xpOpen);
      m.position.set(x, rowY(r), -0.004);
      body.add(m);
      xps[r].push(m);
    }
    const hb = new THREE.Group();
    hb.position.set(x + colPitch * 0.32, 0.05, 0.022);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.004, top - 0.05, 0.004), mat('iron'));
    bar.position.y = (top - 0.05) / 2;
    bar.castShadow = true;
    hb.add(bar);
    body.add(hb);
    holdBars.push(hb);
    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.028, 14), mat('copper-coil'));
    coil.position.set(x, 0.032, 0.01);
    coil.castShadow = true;
    body.add(coil);
    const f = new FieldLines(0.028, 0.0085, 'y', 1);
    f.object.position.copy(coil.position);
    body.add(f.object);
    fields.push(f);
    stage.tagPart(coil, 'crossbar', () => ({ 'hold magnet': `vertical ${c}${o.colLabel ? ` (${o.colLabel(c)})` : ''}`, operated: xb.hold[c].magnet.side === 'front', 'holds row': xb.heldRow(c) ?? 'none', ...xb.state() }));
  }

  // labels: the lines under the verticals, the junctors at the rows' ends
  const labels: ReturnType<Stage['label']>[] = [];
  const anchor = (x: number, y: number, z: number) => {
    const a = new THREE.Object3D();
    a.position.set(x, y, z);
    body.add(a);
    return a;
  };
  if (o.colLabel)
    for (let c = 0; c < cols; c++) {
      const color = o.colColor?.(c);
      const l = stage.label(anchor(colX(c), -0.004, 0.035), o.colLabel(c), { className: 'b4-col' + (color ? ' b4-col-mark' : '') });
      if (color) l.el.style.borderColor = `#${new THREE.Color(color).getHexString()}`;
      labels.push(l);
    }
  if (o.rowLabel) for (let r = 0; r < rows; r++) labels.push(stage.label(anchor(L / 2 + 0.03, rowY(r), 0), o.rowLabel(r), { inside: true, className: 'b4-row' }));
  labels.push(stage.label(anchor(-L / 2 + 0.03, H + 0.012, 0), 'select magnets', { inside: true, className: 'b4-tag' }));
  labels.push(stage.label(anchor(0, 0.012, 0.04), 'hold magnets', { inside: true, className: 'b4-tag' }));
  labels.push(stage.label(anchor(L / 2 - 0.05, H + 0.012, 0), 'five selecting bars, ten rows', { inside: true, className: 'b4-tag' }));
  stage.tagPart(g, 'crossbar', () => xb.state());

  let inside = false;
  const bentGeo = new THREE.CylinderGeometry(0.0007, 0.0007, 0.022, 5);
  const bentMat = mat('crossbar-spring');
  return {
    partId: 'crossbar',
    object: g,
    verticalLug(c, target = new THREE.Vector3()) {
      target.set(colX(c), 0.004, 0.02);
      return body.localToWorld(target);
    },
    rowLug(r, target = new THREE.Vector3()) {
      target.set(L / 2 + 0.004, rowY(r), -0.02);
      return body.localToWorld(target);
    },
    crosspoint(r, c, target = new THREE.Vector3()) {
      target.set(colX(c), rowY(r), 0);
      return body.localToWorld(target);
    },
    update() {
      for (let b = 0; b < xb.bars; b++) bars[b].group.rotation.x = -0.32 * xb.tilt(b);
      for (let r = 0; r < rows; r++) {
        const a = xb.select[r].magnet.armature.at();
        selectArms[r].position.x = -L / 2 + 0.049 - 0.004 * a;
      }
      for (let c = 0; c < cols; c++) holdBars[c].rotation.y = -0.5 * xb.hold[c].magnet.armature.at();
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const on = xb.closed(r, c);
          xps[r][c].material = on ? xpClosed : xpOpen;
          let f = latched[r][c];
          if (on && !f) {
            f = new THREE.Mesh(bentGeo, bentMat);
            f.position.set(colX(c), rowY(r), 0.014);
            f.rotation.x = Math.PI / 2;
            f.rotation.z = 0.4;
            body.add(f);
            latched[r][c] = f;
          } else if (!on && f) {
            body.remove(f);
            latched[r][c] = null;
          }
        }
      let k = 0;
      for (let r = 0; r < rows; r++) fields[k++].set(xb.select[r].magnet.strength());
      for (let c = 0; c < cols; c++) fields[k++].set(xb.hold[c].magnet.strength());
    },
    step() {},
    setInside(on) {
      inside = on;
      for (const f of fields) f.setInside(on);
      void inside;
    },
    state: () => xb.state(),
    dispose() {
      for (const f of fields) f.dispose();
      for (const l of labels) l.dispose();
      xpOpen.dispose();
      xpClosed.dispose();
      bentGeo.dispose();
    },
  };
}
