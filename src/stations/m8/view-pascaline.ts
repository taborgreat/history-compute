/**
 * The Pascaline on the bench, at full size (about 37 × 13.5 × 8.5 cm, eight
 * wheels). On the lid: a row of spoked input wheels with numbers round a fixed
 * rim and a stop, and behind them two rows of windows (the complements behind,
 * the sums in front) with a sliding bar over one row. Inside (the lid and case
 * turn to glass): each wheel's drum with its two bands of numbers, its carry
 * wheel of pins, and between each pair a sautoir that rises as the wheel turns
 * from 4 to 9 and falls at 9 to 0 (parts/gear).
 *
 * Click a wheel's rim at a number to dial it (the operator puts the stylus
 * there and turns to the stop).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import { defineMaterial, mat } from '../../parts/materials';
import { buildWheelsView, type WheelsView } from '../../parts/gear/view';
import type { Pascaline } from './pascaline';

defineMaterial('pascaline-brass', { color: 0xc59a46, metalness: 0.82, roughness: 0.4 });
defineMaterial('pascaline-steel', { color: 0x30302e, metalness: 0.6, roughness: 0.45 });

export const P_SIZE = { x: 0.37, y: 0.085, z: 0.135 };
const PITCH = 0.042;
const DIAL_Z = 0.03;
const DIAL_R = 0.0175;
const DRUM_Z = -0.033;
const DRUM_R = 0.012;
const DRUM_LEN = 0.03;
const ROW_C = DRUM_Z - DRUM_LEN / 4; // complement row (behind)
const ROW_S = DRUM_Z + DRUM_LEN / 4; // sums row (in front)
const AXIS_Y = 0.052;
/** Where the stop stands round each dial (radians, counter-clockwise from +x seen from above). */
const STOP = -Math.PI / 3;

export interface PascalineView {
  readonly group: THREE.Group;
  /** World position of wheel i's dial centre. */
  dialAt(i: number): THREE.Vector3;
  update(dt: number): void;
  setInside(on: boolean): void;
  dispose(): void;
}

export function buildPascalineView(stage: Stage, p: Pascaline, o: { live: boolean; onDial?: (wheel: number, digit: number) => void }): PascalineView {
  const g = new THREE.Group();
  g.name = 'pascaline';
  const { x: LX, y: HY, z: DZ } = P_SIZE;
  const n = p.wheels.count;
  const xOf = (i: number) => ((n - 1) / 2 - i) * PITCH;
  const disposers: (() => void)[] = [];

  // ---- the case ---------------------------------------------------------------------------
  const box = (w: number, h: number, d: number, m: string, x: number, y: number, z: number, casing = true) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(m));
    b.position.set(x, y, z);
    b.castShadow = true;
    b.receiveShadow = true;
    b.userData.casing = casing;
    g.add(b);
    return b;
  };
  box(LX + 0.006, 0.006, DZ + 0.006, 'pascaline-brass', 0, 0.003, 0, false); // the base plate
  box(LX, HY - 0.01, 0.003, 'pascaline-brass', 0, HY / 2, DZ / 2 - 0.0015); // front
  box(LX, HY - 0.01, 0.003, 'pascaline-brass', 0, HY / 2, -DZ / 2 + 0.0015); // back
  box(0.003, HY - 0.01, DZ, 'pascaline-brass', LX / 2 - 0.0015, HY / 2, 0); // ends
  box(0.003, HY - 0.01, DZ, 'pascaline-brass', -LX / 2 + 0.0015, HY / 2, 0);
  const lid = box(LX, 0.004, DZ, 'pascaline-brass', 0, HY - 0.002, 0);
  lid.name = 'lid';

  // ---- the windows: one canvas over the window strip, the digits rolling as the drums turn -------
  const winW = LX - 0.01;
  const winD = 0.036;
  const win = stage.surface({ width: winW, height: winD, pxPerMetre: 5000, name: 'pascaline windows' });
  win.mesh.rotation.x = -Math.PI / 2;
  win.mesh.position.set(0, HY + 0.0003, DRUM_Z);
  win.mesh.userData.casing = true;
  g.add(win.mesh);
  let lastDraw = '';
  const drawWindows = () => {
    const sig = p.wheels.wheels.map((w) => w.pos.at().toFixed(3)).join(',') + p.layout;
    if (sig === lastDraw) return;
    lastDraw = sig;
    const { ctx, canvas } = win;
    const W = canvas.width;
    const H = canvas.height;
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#b98d3c');
    grad.addColorStop(1, '#a37a2f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    const px = (x: number) => ((x + winW / 2) / winW) * W;
    const pz = (z: number) => ((z - (DRUM_Z - winD / 2)) / winD) * H;
    const ww = 0.024 / winW * W;
    const wh = 0.0115 / winD * H;
    p.wheels.wheels.forEach((w, i) => {
      const cx = px(xOf(i));
      const pos = w.pos.at();
      const frac = ((pos % w.radix) + w.radix) % w.radix;
      for (const [row, comp] of [
        [ROW_C, true],
        [ROW_S, false],
      ] as [number, boolean][]) {
        const cy = pz(row);
        ctx.fillStyle = '#3a2b14';
        ctx.fillRect(cx - ww / 2 - 4, cy - wh / 2 - 4, ww + 8, wh + 8);
        ctx.save();
        ctx.beginPath();
        ctx.rect(cx - ww / 2, cy - wh / 2, ww, wh);
        ctx.clip();
        ctx.fillStyle = '#efe6cf';
        ctx.fillRect(cx - ww / 2, cy - wh / 2, ww, wh);
        // the drum turns about the front-to-back axis: the number slides out to the left and the next comes in from the right
        const d0 = Math.floor(frac);
        const u = frac - d0;
        for (const [d, dx] of [
          [d0, -u],
          [(d0 + 1) % w.radix, 1 - u],
        ] as [number, number][]) {
          const shown = comp ? w.radix - 1 - d : d;
          ctx.fillStyle = comp ? '#8a2a1e' : '#1d1a16';
          ctx.font = `600 ${Math.round(wh * (shown > 9 ? 0.62 : 0.84))}px Georgia, serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(shown), cx + dx * ww * 1.1, cy + wh * 0.04);
        }
        ctx.restore();
      }
    });
    win.update();
  };

  // ---- the bar over one row of windows -----------------------------------------------------------
  const bar = box(LX - 0.012, 0.0022, 0.0155, 'pascaline-brass', 0, HY + 0.0016, ROW_C);
  bar.name = 'bar';
  bar.userData.casing = false;
  if (o.live) stage.interact(bar, { cursor: 'ns-resize', onClick: () => p.setBar(p.bar === 'sums' ? 'complements' : 'sums') });

  // ---- the dials -----------------------------------------------------------------------------
  const dials: THREE.Group[] = [];
  const rims: THREE.Mesh[] = [];
  const rimTex = new Map<number, THREE.CanvasTexture>();
  const rimTexture = (radix: number) => {
    let t = rimTex.get(radix);
    if (t) return t;
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d')!;
    x.fillStyle = '#c9a050';
    x.beginPath();
    x.arc(128, 128, 128, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = '#2a1d0c';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    for (let d = 0; d < radix; d++) {
      const a = STOP + (d * Math.PI * 2) / radix;
      x.font = `700 ${radix > 12 ? 22 : 30}px Georgia, serif`;
      x.fillText(String(d), 128 + Math.cos(a) * 112, 128 - Math.sin(a) * 112);
    }
    // the two marked spokes for setting a wheel to its top digit
    const a9 = STOP + ((radix - 1) * Math.PI * 2) / radix;
    x.fillStyle = '#8a2a1e';
    x.beginPath();
    x.arc(128 + Math.cos(a9) * 94, 128 - Math.sin(a9) * 94, 6, 0, Math.PI * 2);
    x.fill();
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    rimTex.set(radix, t);
    return t;
  };
  const spokeGeo = new THREE.BoxGeometry(DIAL_R * 0.78, 0.0018, 0.0014);
  for (let i = 0; i < n; i++) {
    const w = p.wheels.wheels[i];
    const cx = xOf(i);
    const rim = new THREE.Mesh(new THREE.CircleGeometry(DIAL_R + 0.0032, 48), new THREE.MeshStandardMaterial({ map: rimTexture(w.radix), metalness: 0.6, roughness: 0.45 }));
    rim.rotation.x = -Math.PI / 2;
    rim.position.set(cx, HY + 0.0004, DIAL_Z);
    g.add(rim);
    rims.push(rim);
    // the spoked wheel turns with the drum
    const dial = new THREE.Group();
    dial.position.set(cx, HY + 0.0016, DIAL_Z);
    for (let k = 0; k < w.radix; k++) {
      const s = new THREE.Mesh(spokeGeo, mat('pascaline-steel'));
      const a = ((k + 0.5) * Math.PI * 2) / w.radix;
      s.position.set(Math.cos(a) * DIAL_R * 0.5, 0, -Math.sin(a) * DIAL_R * 0.5);
      s.rotation.y = a;
      s.castShadow = true;
      dial.add(s);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.004, 16), mat('pascaline-brass'));
    dial.add(hub);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(DIAL_R * 0.92, 0.0009, 6, 40), mat('pascaline-steel'));
    ring.rotation.x = Math.PI / 2;
    dial.add(ring);
    g.add(dial);
    dials.push(dial);
    // the stop
    const stop = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.006, 0.0022), mat('pascaline-steel'));
    stop.position.set(cx + Math.cos(STOP) * (DIAL_R + 0.0005), HY + 0.003, DIAL_Z - Math.sin(STOP) * (DIAL_R + 0.0005));
    g.add(stop);
    // inside: the dial's axle and the shaft back to its drum
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, HY - AXIS_Y, 8), mat('gear-steel'));
    axle.position.set(cx, (HY + AXIS_Y) / 2, DIAL_Z);
    g.add(axle);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, DIAL_Z - DRUM_Z, 8).rotateX(Math.PI / 2), mat('gear-steel'));
    shaft.position.set(cx, AXIS_Y, (DIAL_Z + DRUM_Z) / 2);
    g.add(shaft);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.002, 14), mat('gear-brass'));
    crown.position.set(cx, AXIS_Y + 0.004, DIAL_Z);
    g.add(crown);

    if (o.live && o.onDial) {
      const onDial = o.onDial;
      const click = (e: { point: THREE.Vector3 }) => {
        const local = g.worldToLocal(e.point.clone());
        const a = Math.atan2(-(local.z - DIAL_Z), local.x - cx);
        const step = (Math.PI * 2) / w.radix;
        const d = (((Math.round((a - STOP) / step) % w.radix) + w.radix) % w.radix);
        if (d > 0) onDial(i, d);
      };
      stage.interact(rim, { cursor: 'crosshair', onClick: click });
      stage.interact(dial, { cursor: 'crosshair', onClick: click });
    }
  }

  // ---- the stylus ---------------------------------------------------------------------------
  const stylus = new THREE.Group();
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0011, 0.0006, 0.075, 8), mat('iron-dark'));
  rod.position.set(0, 0.0375, 0);
  rod.castShadow = true;
  const tipArm = new THREE.Group();
  tipArm.add(rod);
  tipArm.position.set(DIAL_R * 0.62, 0, 0);
  tipArm.rotation.z = -0.35;
  stylus.add(tipArm);
  stylus.visible = false;
  g.add(stylus);

  // ---- inside: the wheels and the sautoirs ---------------------------------------------------------
  let wheels: WheelsView = buildWheelsView(stage, p.wheels, { name: 'pascaline-wheels', pitch: PITCH, radius: DRUM_R, length: DRUM_LEN, complement: true, title: 'the drums' });
  wheels.object.position.set(0, AXIS_Y, DRUM_Z);
  g.add(wheels.object);

  const rebuildWheels = () => {
    g.remove(wheels.object);
    wheels.dispose();
    wheels = buildWheelsView(stage, p.wheels, { name: 'pascaline-wheels', pitch: PITCH, radius: DRUM_R, length: DRUM_LEN, complement: true, title: 'the drums' });
    wheels.object.position.set(0, AXIS_Y, DRUM_Z);
    wheels.setInside(inside);
    g.add(wheels.object);
    lastDraw = '';
  };
  disposers.push(p.rebuilt.on(rebuildWheels));

  const labels: ReturnType<Stage['label']>[] = [];
  const tag = (text: string, at: [number, number, number], insideOnly = true) => {
    const a = new THREE.Object3D();
    a.position.set(...at);
    g.add(a);
    labels.push(stage.label(a, text, { inside: insideOnly, offset: [0, 0, 0], className: 'm8-tag' }));
  };
  tag('windows: complements behind, sums in front', [-LX / 2 + 0.02, HY + 0.012, DRUM_Z - 0.03]);
  stage.tagPart(g, 'gear', () => ({ ...p.state() }));
  let inside = false;

  return {
    group: g,
    dialAt(i) {
      return g.localToWorld(new THREE.Vector3(xOf(i), HY, DIAL_Z));
    },
    update(dt) {
      const now = p.sim.now;
      p.wheels.wheels.forEach((w, i) => {
        if (dials[i]) dials[i].rotation.y = (-w.pos.at(now) * Math.PI * 2) / w.radix;
      });
      drawWindows();
      const target = p.bar === 'sums' ? ROW_C : ROW_S;
      bar.position.z += (target - bar.position.z) * Math.min(1, dt * 8);
      // the stylus: in, turning with the wheel to the stop, out
      const s = p.stylus;
      if (s && now < s.liftEnd + 1) {
        const w = p.wheels.wheels[s.wheel];
        const step = (Math.PI * 2) / w.radix;
        let a = STOP + s.steps * step;
        let lift = 0;
        if (now < s.turnAt) lift = 1 - (now - s.placeAt) / Math.max(1, s.turnAt - s.placeAt);
        else if (now <= s.turnEnd) a = STOP + (s.steps - Math.min(s.steps, w.pos.at(now) - s.fromPos)) * step;
        else {
          a = STOP;
          lift = (now - s.turnEnd) / Math.max(1, s.liftEnd - s.turnEnd);
        }
        stylus.visible = true;
        stylus.position.set(xOf(s.wheel), HY + 0.002 + Math.max(0, Math.min(1, lift)) * 0.03, DIAL_Z);
        stylus.rotation.y = a;
      } else stylus.visible = false;
      wheels.update();
      wheels.step(dt);
    },
    setInside(on) {
      inside = on;
      wheels.setInside(on);
    },
    dispose() {
      for (const d of disposers) d();
      wheels.dispose();
      for (const l of labels) l.dispose();
      for (const t of rimTex.values()) t.dispose();
    },
  };
}
