/**
 * The Chappe semaphore's look, and its Inside view.
 *
 * At real size (metres, before `scale`): a mast painted sky blue (about 7 m),
 * the regulator 4.6 × 0.35 m and the two indicators 2 × 0.30 m, black and
 * louvred like shutters so the wind passes through, each indicator with a grey
 * counterweight on the far side of its pivot (French Wikipedia, Télégraphe
 * Chappe; Holzmann 1991). Inside: the cables from the manipulator up the mast
 * and along the regulator to the indicators' pulleys, and labels.
 *
 * The manipulator is built separately (buildManipulator): a lever with two
 * crank wheels, at a size you choose, that keeps the same angles as the arms.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { FLOW, defineMaterial, mat } from '../materials';
import { mergeSimple } from './merge';
import type { Semaphore } from './model';

defineMaterial('chappe-black', { color: 0x161514, metalness: 0.05, roughness: 0.75 });
defineMaterial('chappe-mast', { color: 0x86a9c9, metalness: 0, roughness: 0.7 });
defineMaterial('chappe-weight', { color: 0x7d8186, metalness: 0.4, roughness: 0.55 });

export const REGULATOR_LENGTH = 4.6;
export const REGULATOR_WIDTH = 0.35;
export const INDICATOR_LENGTH = 2.0;
export const INDICATOR_WIDTH = 0.3;
export const MAST_HEIGHT = 7;

const geoCache = new Map<string, THREE.BufferGeometry>();

/** A louvred arm along +x from its pivot: two rails, end pieces and slanted slats, as one geometry. */
function armGeometry(length: number, width: number, from: number): THREE.BufferGeometry {
  const key = `${length}:${width}:${from}`;
  let g = geoCache.get(key);
  if (g) return g;
  const parts: THREE.BufferGeometry[] = [];
  const t = 0.06; // timber
  const depth = 0.08;
  const add = (geo: THREE.BufferGeometry, x: number, y: number, rz = 0) => {
    geo.rotateZ(rz);
    geo.translate(x, y, 0);
    parts.push(geo);
  };
  const L = length;
  add(new THREE.BoxGeometry(L, t, depth), from + L / 2, width / 2 - t / 2);
  add(new THREE.BoxGeometry(L, t, depth), from + L / 2, -width / 2 + t / 2);
  add(new THREE.BoxGeometry(t, width, depth), from + t / 2, 0);
  add(new THREE.BoxGeometry(t, width, depth), from + L - t / 2, 0);
  const slats = Math.max(3, Math.round(L / 0.3));
  for (let i = 1; i < slats; i++) {
    const x = from + (i * L) / slats;
    // a slat across the arm, turned on its long axis like a shutter's louvre
    const s = new THREE.BoxGeometry(0.2, width - t, 0.02);
    s.rotateY(0.9);
    s.translate(x, 0, 0);
    parts.push(s);
  }
  g = mergeSimple(parts);
  for (const p of parts) p.dispose();
  geoCache.set(key, g);
  return g;
}

export interface SemaphoreViewOptions {
  /** Real metres to bench metres. */
  scale?: number;
  /** Mast height above the object's origin, real metres (default 7). */
  mastHeight?: number;
  name?: string;
  /** Show the cables and labels in Inside. */
  labels?: boolean;
  /** Tag the object as the 'semaphore' part for the Inside card (default true). */
  tag?: boolean;
}

export interface SemaphoreView extends PartView {
  /** The regulator's pivot, in the view's own space (for telescopes looking at it). */
  readonly pivot: THREE.Object3D;
  /** The regulator group (rotates), and the two indicator groups (children of it). */
  readonly regulator: THREE.Group;
  readonly indicatorA: THREE.Group;
  readonly indicatorB: THREE.Group;
}

export function buildSemaphoreView(stage: Stage, sem: Semaphore, o: SemaphoreViewOptions = {}): SemaphoreView {
  const g = new THREE.Group();
  g.name = o.name ?? 'semaphore';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const H = o.mastHeight ?? MAST_HEIGHT;

  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.28, H, 0.28), mat('chappe-mast'));
  mast.position.y = H / 2;
  mast.castShadow = true;
  body.add(mast);
  // the ladder up the mast, for greasing the pulleys
  const rungs: THREE.BufferGeometry[] = [];
  for (let y = 0.4; y < H - 0.4; y += 0.45) {
    const r = new THREE.BoxGeometry(0.34, 0.03, 0.03);
    r.translate(0, y, 0.17);
    rungs.push(r);
  }
  const ladder = new THREE.Mesh(mergeSimple(rungs), mat('wood'));
  for (const r of rungs) r.dispose();
  body.add(ladder);

  const pivot = new THREE.Object3D();
  pivot.position.set(0, H, 0.22);
  body.add(pivot);
  const regulator = new THREE.Group();
  pivot.add(regulator);
  const regMesh = new THREE.Mesh(armGeometry(REGULATOR_LENGTH, REGULATOR_WIDTH, -REGULATOR_LENGTH / 2), mat('chappe-black'));
  regMesh.castShadow = true;
  regulator.add(regMesh);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.3, 14).rotateX(Math.PI / 2), mat('iron-dark'));
  regulator.add(hub);

  const makeIndicator = (sign: 1 | -1) => {
    const end = new THREE.Group();
    end.position.set(sign * (REGULATOR_LENGTH / 2 - 0.05), 0, 0.12);
    regulator.add(end);
    const arm = new THREE.Group();
    end.add(arm);
    const blade = new THREE.Mesh(armGeometry(INDICATOR_LENGTH, INDICATOR_WIDTH, 0.12), mat('chappe-black'));
    blade.castShadow = true;
    arm.add(blade);
    // the counterweight on the far side of the pivot
    const rod = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.05, 0.05), mat('iron-dark'));
    rod.position.x = -0.38;
    const weight = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.26, 0.12), mat('chappe-weight'));
    weight.position.x = -0.72;
    arm.add(rod, weight);
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 10).rotateX(Math.PI / 2), mat('iron-dark'));
    end.add(pin);
    return { end, arm };
  };
  const A = makeIndicator(1);
  const B = makeIndicator(-1);
  A.arm.name = 'indicator-a';
  B.arm.name = 'indicator-b';

  // Inside: the cables from the room below, up the mast and out along the regulator
  const cableMat = new THREE.LineBasicMaterial({ color: FLOW.signal, transparent: true, opacity: 0.9, toneMapped: false });
  const cable = (pts: number[][], parent: THREE.Object3D) => {
    const geo = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    const l = new THREE.Line(geo, cableMat);
    l.visible = false;
    parent.add(l);
    return l;
  };
  const cables = [
    cable([
      [0.1, 0.2, 0.2],
      [0.1, H - 0.2, 0.2],
    ], body),
    cable([
      [-0.1, 0.2, 0.2],
      [-0.1, H - 0.2, 0.2],
    ], body),
    cable([
      [0, 0.05, 0.2],
      [REGULATOR_LENGTH / 2 - 0.05, 0.05, 0.2],
    ], regulator),
    cable([
      [0, -0.05, 0.2],
      [-REGULATOR_LENGTH / 2 + 0.05, -0.05, 0.2],
    ], regulator),
  ];
  const labels: ReturnType<Stage['label']>[] = [];
  if (o.labels) {
    labels.push(stage.label(regulator, 'regulator', { inside: true, offset: [0, 0.006, 0], className: 'a1-tag' }));
    labels.push(stage.label(A.arm, 'indicator', { inside: true, offset: [0.012, 0.004, 0], className: 'a1-tag' }));
  }
  if (o.tag !== false) stage.tagPart(g, 'semaphore', () => sem.state());

  const deg = Math.PI / 180;
  return {
    partId: 'semaphore',
    object: g,
    pivot,
    regulator,
    indicatorA: A.arm,
    indicatorB: B.arm,
    update() {
      const m = sem.manipulator();
      regulator.rotation.z = m.lever * deg;
      // each indicator's angle is measured from its own end's outward direction
      A.arm.rotation.z = m.crankA * deg;
      B.arm.rotation.z = (180 + m.crankB) * deg;
    },
    setInside(on) {
      for (const c of cables) c.visible = on;
    },
    state: () => sem.state(),
    dispose() {
      cableMat.dispose();
      for (const c of cables) c.geometry.dispose();
      for (const l of labels) l.dispose();
    },
  };
}

export interface ManipulatorView {
  readonly object: THREE.Group;
  /** The lever (click it to turn the regulator) and the two crank wheels (click to turn an indicator). */
  readonly lever: THREE.Object3D;
  readonly wheelA: THREE.Object3D;
  readonly wheelB: THREE.Object3D;
  /** The crank handle the operator's hand follows, in world space. */
  readonly handle: THREE.Object3D;
  update(): void;
  dispose(): void;
}

/**
 * The manipulator: a lever on a post, turning with the regulator, and at its
 * ends two wheels turned by cranks, each turning with its indicator. `size` is
 * the lever's length in bench metres.
 */
export function buildManipulator(sem: Semaphore, size = 0.1): ManipulatorView {
  const g = new THREE.Group();
  g.name = 'manipulator';
  const L = size;
  const post = new THREE.Mesh(new THREE.BoxGeometry(L * 0.12, L * 0.9, L * 0.12), mat('walnut'));
  post.position.y = L * 0.45;
  post.castShadow = true;
  g.add(post);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(L * 0.5, L * 0.06, L * 0.3), mat('walnut'));
  foot.position.y = L * 0.03;
  g.add(foot);
  const pivot = new THREE.Group();
  pivot.position.set(0, L * 0.9, L * 0.08);
  g.add(pivot);
  const lever = new THREE.Group();
  pivot.add(lever);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(L, L * 0.07, L * 0.05), mat('iron'));
  bar.castShadow = true;
  lever.add(bar);
  const makeWheel = (sign: 1 | -1) => {
    const hub = new THREE.Group();
    hub.position.set((sign * L) / 2, 0, L * 0.05);
    lever.add(hub);
    const wheel = new THREE.Group();
    hub.add(wheel);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(L * 0.17, L * 0.17, L * 0.03, 20).rotateX(Math.PI / 2), mat('brass-dark'));
    const pointer = new THREE.Mesh(new THREE.BoxGeometry(L * 0.22, L * 0.035, L * 0.02), mat('chappe-black'));
    pointer.position.set(L * 0.11, 0, L * 0.025);
    const crankArm = new THREE.Mesh(new THREE.BoxGeometry(L * 0.03, L * 0.15, L * 0.02), mat('iron-dark'));
    crankArm.position.set(0, -L * 0.075, L * 0.04);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(L * 0.025, L * 0.025, L * 0.08, 8).rotateX(Math.PI / 2), mat('wood'));
    knob.position.set(0, -L * 0.15, L * 0.08);
    wheel.add(disc, pointer, crankArm, knob);
    const handle = new THREE.Object3D();
    handle.position.copy(knob.position);
    wheel.add(handle);
    return { wheel, handle };
  };
  const wa = makeWheel(1);
  const wb = makeWheel(-1);
  const deg = Math.PI / 180;
  return {
    object: g,
    lever,
    wheelA: wa.wheel,
    wheelB: wb.wheel,
    handle: wa.handle,
    update() {
      const m = sem.manipulator();
      lever.rotation.z = m.lever * deg;
      wa.wheel.rotation.z = m.crankA * deg;
      wb.wheel.rotation.z = (180 + m.crankB) * deg;
    },
    dispose() {},
  };
}
