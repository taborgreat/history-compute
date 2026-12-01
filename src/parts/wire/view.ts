/**
 * The wire's look, and the Inside lens's current: shared by every electrical
 * part and station.
 *
 *  - WireRun: a wire drawn along a path, with the current shown as dots moving
 *    along it in the Inside lens. The dots move in proportion to the SOLVED
 *    current (a function you give it), in its direction, on simulated time (so
 *    pause and slow motion work); they fade out when the current is tiny.
 *  - bindingPost(): the brass terminal every instrument has.
 *  - buildPoleLine(): a line of telegraph poles with glass insulators and the
 *    line wire on them (the part 'wire' as a long line).
 *  - buildEarthPlate(): the plate buried in damp ground, the return path.
 *
 * Units are metres; build into your own group and add it to the stage.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { FLOW, mat } from '../materials';
import type { LineWire } from './model';

export type V3 = [number, number, number];

export interface WireRunOptions {
  /** The path, in the parent's space. */
  points: V3[];
  /** Current along the run, A (positive in the direction of the points). Read every frame. */
  current: () => number;
  /** The current at which the dots move at their standard pace, A (each circuit has its own scale). */
  iRef: number;
  /** Wire radius, m (default 1.1 mm). */
  radius?: number;
  /** Shared material name (default 'wire-insulated'), or null to draw no wire (an earth return, an internal path). */
  material?: string | null;
  /** Colour of the moving current (default FLOW.current). */
  color?: THREE.ColorRepresentation;
  /** Spacing between dots, m (default 22 mm). */
  spacing?: number;
  /** Round the corners into a smooth curve. */
  smooth?: boolean;
}

const tmpM = new THREE.Matrix4();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

/** A wire with the Inside lens's moving current. */
export class WireRun {
  readonly object = new THREE.Group();
  readonly path: THREE.Curve<THREE.Vector3>;
  readonly length: number;
  private readonly dots: THREE.InstancedMesh;
  private readonly dotMat: THREE.MeshBasicMaterial;
  private readonly n: number;
  private readonly lut: THREE.Vector3[];
  private phase = 0;
  private inside = false;

  constructor(private readonly o: WireRunOptions) {
    const pts = o.points.map((p) => new THREE.Vector3(...p));
    if (o.smooth && pts.length > 2) this.path = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.3);
    else {
      const cp = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 0; i < pts.length - 1; i++) if (pts[i].distanceTo(pts[i + 1]) > 1e-6) cp.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
      this.path = cp;
    }
    this.length = Math.max(1e-4, this.path.getLength());
    const r = o.radius ?? 0.0011;
    if (o.material !== null) {
      const segs = Math.max(4, Math.min(400, Math.round(this.length / 0.01) + pts.length * 2));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(this.path, segs, r, 6, false), mat(o.material ?? 'wire-insulated'));
      tube.castShadow = true;
      this.object.add(tube);
    }
    // a lookup table along the path, so placing dots each frame is cheap
    const N = Math.max(16, Math.min(1024, Math.round(this.length / 0.002)));
    this.lut = Array.from({ length: N + 1 }, (_, i) => this.path.getPointAt(i / N));
    const spacing = o.spacing ?? 0.022;
    this.n = Math.max(2, Math.floor(this.length / spacing));
    this.dotMat = new THREE.MeshBasicMaterial({ color: o.color ?? FLOW.current, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(Math.max(r * 1.9, 0.0018), 8, 6), this.dotMat, this.n);
    this.dots.frustumCulled = false;
    this.dots.visible = false;
    this.dots.renderOrder = 5;
    this.object.add(this.dots);
  }

  /** The current now, A. */
  get current(): number {
    return this.o.current();
  }

  setInside(on: boolean): void {
    this.inside = on;
    if (!on) this.dots.visible = false;
  }

  /** Move the dots. `dt` is animation time in seconds (sim time, capped). */
  update(dt: number): void {
    if (!this.inside) return;
    const i = this.o.current();
    const k = Math.abs(i) / this.o.iRef;
    if (k < 0.02) {
      this.dots.visible = false;
      return;
    }
    this.dots.visible = true;
    // the standard pace is 6 cm a second at the reference current; faster with more current, up to 3×
    this.phase += Math.sign(i) * 0.06 * Math.min(3, k) * dt;
    this.dotMat.opacity = Math.min(0.95, 0.35 + 0.6 * Math.min(1, k));
    const L = this.length;
    const spacing = L / this.n;
    const N = this.lut.length - 1;
    const s = 0.55 + 0.45 * Math.min(1, k);
    tmpS.set(s, s, s);
    for (let d = 0; d < this.n; d++) {
      let u = (d * spacing + this.phase) % L;
      if (u < 0) u += L;
      const f = (u / L) * N;
      const a = Math.floor(f);
      tmpP.lerpVectors(this.lut[a], this.lut[Math.min(N, a + 1)], f - a);
      tmpM.compose(tmpP, tmpQ, tmpS);
      this.dots.setMatrixAt(d, tmpM);
    }
    this.dots.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.dotMat.dispose();
  }
}

/** A brass binding post (the terminal a wire is screwed to). Its top is at y = h. */
export function bindingPost(h = 0.016, r = 0.0042): THREE.Group {
  const g = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.75, r, h * 0.7, 12), mat('brass'));
  stem.position.y = h * 0.35;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.15, r * 1.15, h * 0.3, 14), mat('brass-dark'));
  cap.position.y = h * 0.85;
  stem.castShadow = cap.castShadow = true;
  g.add(stem, cap);
  return g;
}

/** A turned brass pillar. */
export function pillar(h: number, r = 0.004, material = 'brass'): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.15, h, 12), mat(material));
  m.position.y = h / 2;
  m.castShadow = true;
  return m;
}

/** A box resting on y = 0. */
export function block(w: number, h: number, d: number, material: string | THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof material === 'string' ? mat(material) : material);
  m.position.y = h / 2;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// --- the line on its poles ----------------------------------------------------------

export interface PoleLineOptions {
  /** The first and last pole's foot (on the table). */
  from: V3;
  to: V3;
  /** Poles to show (a scale model: a few stand for the miles). */
  poles?: number;
  /** Pole height, m. */
  height?: number;
  /** Current along the line (+ from `from` toward `to`), A. */
  current: () => number;
  iRef: number;
  /** The sign at the middle ('40 miles · No. 9 iron · 720 Ω'). */
  label?: string;
}

export interface PoleLineView extends PartView {
  readonly wire: WireRun;
  /** Where the line wire sits on the first and last insulators. */
  readonly start: THREE.Vector3;
  readonly end: THREE.Vector3;
  setLabel(text: string): void;
  /** Animation step (seconds). */
  step(dt: number): void;
}

/** A line of telegraph poles carrying the line wire, with sag between the poles. */
export function buildPoleLine(stage: Stage, line: () => LineWire | null, o: PoleLineOptions): PoleLineView {
  const g = new THREE.Group();
  g.name = 'line';
  const n = Math.max(2, o.poles ?? 6);
  const h = o.height ?? 0.26;
  const a = new THREE.Vector3(...o.from);
  const b = new THREE.Vector3(...o.to);
  const dir = b.clone().sub(a);
  const yaw = Math.atan2(dir.x, dir.z);
  const tops: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const p = a.clone().lerp(b, i / (n - 1));
    const pole = new THREE.Group();
    pole.position.copy(p);
    pole.rotation.y = yaw;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.006, h, 8), mat('pole-wood'));
    post.position.y = h / 2;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.006, 0.007), mat('pole-wood'));
    arm.position.set(0, h - 0.018, 0);
    arm.rotation.y = Math.PI / 2;
    const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0045, 0.01, 10), mat('insulator-glass'));
    ins.position.set(0, h - 0.01, 0);
    post.castShadow = arm.castShadow = true;
    pole.add(post, arm, ins);
    g.add(pole);
    tops.push(new THREE.Vector3(p.x, p.y + h - 0.005, p.z));
  }
  // the wire, sagging a little between poles
  const pts: V3[] = [];
  for (let i = 0; i < tops.length - 1; i++) {
    for (let s = 0; s < 8; s++) {
      const u = s / 8;
      const q = tops[i].clone().lerp(tops[i + 1], u);
      q.y -= 0.012 * 4 * u * (1 - u);
      pts.push([q.x, q.y, q.z]);
    }
  }
  const last = tops[tops.length - 1];
  pts.push([last.x, last.y, last.z]);
  const wire = new WireRun({ points: pts, current: o.current, iRef: o.iRef, radius: 0.0008, material: 'iron', smooth: true });
  g.add(wire.object);
  const mid = tops[Math.floor((n - 1) / 2)].clone().lerp(tops[Math.ceil((n - 1) / 2)], 0.5);
  const sign = new THREE.Object3D();
  sign.position.set(mid.x, mid.y + 0.03, mid.z);
  g.add(sign);
  const label = stage.label(sign, o.label ?? 'the line', { className: 'a2-line-label' });
  stage.tagPart(g, 'wire', () => line()?.state() ?? {});
  return {
    partId: 'wire',
    object: g,
    wire,
    start: tops[0].clone(),
    end: last.clone(),
    update() {},
    step: (dt) => wire.update(dt),
    setInside: (on) => wire.setInside(on),
    setLabel: (t) => label.set(t),
    state: () => (line()?.state() ?? {}) as Record<string, string | number | boolean>,
    dispose() {
      wire.dispose();
      label.dispose();
    },
  };
}

/** An earth plate: a copper plate in damp ground, with its wire going down to it. Top of the lead at y = 0. */
export function buildEarthPlate(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'earth';
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.003, 0.035), mat('copper'));
  plate.position.y = 0.0015;
  const mound = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.045, 0.006, 16), mat('clay-wet'));
  mound.position.y = -0.001;
  g.add(mound, plate);
  for (let i = 0; i < 3; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.03 - i * 0.008, 0.0015, 0.0025), mat('iron-dark'));
    bar.position.set(0, 0.004 + i * 0.0035, 0.024);
    g.add(bar);
  }
  return g;
}
