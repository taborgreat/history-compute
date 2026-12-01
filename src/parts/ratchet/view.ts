/**
 * The ratchet's look and its Inside view: a saw-toothed wheel on its shaft, a
 * driving pawl on a lever (it pushes one tooth on each stroke and rides back
 * over the next), and a check pawl on a spring that stops the wheel turning
 * back. Inside: the tooth count beside the wheel, and the pawl drawn red when
 * it misses.
 *
 * The wheel turns about its local z axis; build it into a group and turn the
 * group to suit (a type-wheel shaft, a selector's shaft). Sizes in metres.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { FLOW, mat } from '../materials';
import type { Ratchet } from './model';

export interface RatchetViewOptions {
  /** Radius to the tooth tips, m. */
  radius?: number;
  /** Thickness of the wheel, m. */
  thickness?: number;
  material?: string;
  /** How far the driving lever has travelled (0 at the back stop, 1 at the front), read every frame. */
  lever?: () => number;
  /** Which way the wheel turns as it is driven: 1 anticlockwise (seen from +z), −1 clockwise. */
  direction?: 1 | -1;
  name?: string;
  /** Show the tooth count beside the wheel in Inside. */
  labels?: boolean;
}

export interface RatchetView extends PartView {
  /** The wheel (turns), for things fixed to the same shaft. */
  readonly wheel: THREE.Group;
}

const shapes = new Map<string, THREE.BufferGeometry>();

function wheelGeometry(teeth: number, R: number, t: number): THREE.BufferGeometry {
  const key = `${teeth}:${R}:${t}`;
  let g = shapes.get(key);
  if (g) return g;
  const r = R * (1 - Math.min(0.22, 2.4 / teeth));
  const s = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2;
    const a1 = ((i + 1) / teeth) * Math.PI * 2;
    // a saw tooth: up the long slope to the tip, then straight down the steep face
    if (i === 0) s.moveTo(Math.cos(a0) * r, Math.sin(a0) * r);
    s.lineTo(Math.cos(a1 - 0.0001) * R, Math.sin(a1 - 0.0001) * R);
    s.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, R * 0.18, 0, Math.PI * 2, true);
  s.holes.push(hole);
  g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, -t / 2);
  shapes.set(key, g);
  return g;
}

export function buildRatchetView(stage: Stage, ratchet: Ratchet, o: RatchetViewOptions = {}): RatchetView {
  const R = o.radius ?? 0.012;
  const T = o.thickness ?? 0.003;
  const dir = o.direction ?? 1;
  const n = ratchet.teeth;
  const g = new THREE.Group();
  g.name = o.name ?? 'ratchet';
  const wheel = new THREE.Group();
  g.add(wheel);
  const disc = new THREE.Mesh(wheelGeometry(n, R, T), mat(o.material ?? 'brass'));
  disc.castShadow = true;
  if (dir === -1) disc.scale.x = -1;
  wheel.add(disc);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.26, R * 0.26, T * 1.6, 14).rotateX(Math.PI / 2), mat('steel'));
  wheel.add(hub);

  // the driving pawl, its tip on the teeth at the top of the wheel, on a lever pivoted beside the wheel
  const pawlPivot = new THREE.Group();
  pawlPivot.position.set(-dir * R * 1.6, R * 1.05, T * 0.9);
  g.add(pawlPivot);
  const pawlMat = new THREE.MeshStandardMaterial({ color: 0xa9adb3, metalness: 0.85, roughness: 0.3 });
  const pawl = new THREE.Mesh(new THREE.BoxGeometry(R * 1.6, R * 0.16, T * 0.8), pawlMat);
  pawl.position.x = dir * R * 0.8;
  pawlPivot.add(pawl);
  // the check pawl, resting on the teeth at the side
  const checkPivot = new THREE.Group();
  checkPivot.position.set(dir * R * 1.35, -R * 0.55, T * 0.9);
  g.add(checkPivot);
  const check = new THREE.Mesh(new THREE.BoxGeometry(R * 0.9, R * 0.14, T * 0.8), mat('steel'));
  check.position.x = -dir * R * 0.45;
  check.rotation.z = dir * 0.45;
  checkPivot.add(check);
  const spring = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.05, R * 0.05, R * 0.6, 6), mat('steel'));
  spring.position.set(dir * R * 0.2, R * 0.3, 0);
  checkPivot.add(spring);

  const labels: ReturnType<Stage['label']>[] = [];
  const countAnchor = new THREE.Object3D();
  countAnchor.position.set(0, -R * 1.5, 0);
  g.add(countAnchor);
  const count = o.labels ? stage.label(countAnchor, '', { inside: true, className: 'ratchet-count' }) : null;
  if (count) labels.push(count);
  stage.tagPart(g, 'ratchet', () => ratchet.state());

  let flash = 0;
  let lastMisses = ratchet.misses;
  const toothAngle = (Math.PI * 2) / n;
  return {
    partId: 'ratchet',
    object: g,
    wheel,
    update() {
      const a = ratchet.wheel.at();
      wheel.rotation.z = dir * a * toothAngle;
      const lv = o.lever ? Math.max(0, Math.min(1, o.lever())) : 0;
      // the pawl swings through one tooth's worth as the lever goes forward
      pawlPivot.rotation.z = dir * (-0.25 + lv * 0.5);
      // the check pawl lifts a little as each tooth passes under it
      const frac = a - Math.floor(a);
      checkPivot.rotation.z = dir * 0.12 * Math.sin(frac * Math.PI);
      if (ratchet.misses !== lastMisses) {
        lastMisses = ratchet.misses;
        flash = 1;
      }
      flash = Math.max(0, flash - 0.02);
      pawlMat.emissive.setHex(FLOW.error);
      pawlMat.emissiveIntensity = flash * 1.5;
      if (count) count.set(`tooth ${ratchet.tooth} of ${n} · ${ratchet.strokes} strokes`);
    },
    setInside() {},
    state: () => ratchet.state(),
    dispose() {
      pawlMat.dispose();
      for (const l of labels) l.dispose();
    },
  };
}
