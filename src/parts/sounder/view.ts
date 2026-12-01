/**
 * The sounder's look: two upright coils on an iron yoke under a heavy brass
 * lever with an iron armature bar across it. The lever's front end strikes a
 * lower stop (the click) when pulled down, and an upper stop (the clack) when
 * the spring at the back lifts it. Inside: the field, and the current through
 * the coils. About 13 cm long at scale 1.
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { FLOW, mat } from '../materials';
import { FieldLines } from '../relay/view';
import { block, bindingPost, pillar, WireRun, type V3 } from '../wire/view';
import type { Sounder } from './model';

export interface SounderViewOptions {
  name?: string;
  scale?: number;
  base?: string;
  /** Flow colour and reference current for the coil's circuit. */
  color?: THREE.ColorRepresentation;
  iRef?: number;
}

export interface SounderView extends PartView {
  /** The two binding posts' tops, in the sounder's space. */
  readonly posts: { a: THREE.Object3D; b: THREE.Object3D };
  step(dt: number): void;
}

/** Lever angle at the upper stop and pulled down to the lower stop. */
const UP = 0;
const DOWN = 0.055;

export function buildSounderView(stage: Stage, sounder: Sounder, o: SounderViewOptions = {}): SounderView {
  const g = new THREE.Group();
  g.name = o.name ?? 'sounder';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const B = 0.014;
  body.add(block(0.13, B, 0.08, o.base ?? 'mahogany'));
  const yoke = block(0.036, 0.004, 0.05, 'iron');
  yoke.position.set(-0.012, B + 0.002, 0);
  body.add(yoke);
  const coilTop = B + 0.038;
  for (const z of [-0.0125, 0.0125]) {
    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.03, 20), mat('copper-coil'));
    coil.position.set(-0.012, B + 0.004 + 0.016, z);
    coil.castShadow = true;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 0.003, 20), mat('bakelite'));
    cap.position.set(-0.012, coilTop - 0.0035, z);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.004, 14), mat('iron'));
    core.position.set(-0.012, coilTop - 0.001, z);
    body.add(coil, cap, core);
  }

  // the lever on its trunnion at the back
  const pivot = new THREE.Vector3(0.045, coilTop + 0.009, 0);
  for (const z of [-0.012, 0.012]) {
    const p = new THREE.Group();
    p.position.set(pivot.x, B, z);
    p.add(pillar(pivot.y - B + 0.004, 0.0035, 'brass-dark'));
    body.add(p);
  }
  const lever = new THREE.Group();
  lever.position.copy(pivot);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.006, 0.008), mat('brass'));
  bar.position.x = -0.045;
  const armature = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.006, 0.042), mat('iron'));
  armature.position.set(-0.057, -0.0015, 0); // 3.5 mm above the cores at rest, under half a millimetre pulled
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.005, 0.008), mat('brass'));
  tail.position.set(0.012, 0, 0);
  bar.castShadow = armature.castShadow = true;
  lever.add(bar, armature, tail);
  body.add(lever);
  // the lower stop (click) and the upper stop (clack), at the lever's front end
  const stopX = pivot.x - 0.095;
  const low = new THREE.Group();
  low.position.set(stopX, B, 0);
  low.add(pillar(pivot.y - B - 0.003 - 0.095 * Math.sin(DOWN), 0.004, 'brass-dark'));
  body.add(low);
  const hi = new THREE.Group();
  hi.position.set(stopX, B, -0.026);
  hi.add(pillar(pivot.y - B + 0.012, 0.0035));
  const hiArm = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.004, 0.028), mat('brass'));
  hiArm.position.set(0, pivot.y - B + 0.01, 0.013);
  const hiScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 0.006, 8), mat('steel'));
  hiScrew.position.set(0, pivot.y - B + 0.006, 0.026);
  hi.add(hiArm, hiScrew);
  body.add(hi);
  // the spring under the tail lifts the front
  const springPost = new THREE.Group();
  springPost.position.set(pivot.x + 0.014, B, 0);
  springPost.add(pillar(0.012, 0.0028, 'steel'));
  body.add(springPost);
  const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 1, 6), mat('steel'));
  body.add(spring);

  const post = (z: number) => {
    const p = bindingPost();
    p.position.set(-0.052, B, z);
    body.add(p);
    const top = new THREE.Object3D();
    top.position.set(-0.052, B + 0.016, z);
    body.add(top);
    return top;
  };
  const posts = { a: post(-0.03), b: post(0.03) };

  const field = new FieldLines(0.032, 0.0105, 'y', 2);
  field.object.position.set(-0.012, B + 0.02, 0);
  body.add(field.object);
  const coilPath: V3[] = [
    [-0.052, B + 0.016, -0.03],
    [-0.052, B + 0.003, -0.03],
    [-0.012, B + 0.003, -0.0125],
    [-0.012, coilTop, -0.0125],
    [-0.012, coilTop, 0.0125],
    [-0.012, B + 0.003, 0.0125],
    [-0.052, B + 0.003, 0.03],
    [-0.052, B + 0.016, 0.03],
  ];
  const run = new WireRun({ points: coilPath, current: () => sounder.coil.current, iRef: o.iRef ?? 0.3, material: null, color: o.color ?? FLOW.current, spacing: 0.01, radius: 0.0007 });
  body.add(run.object);

  stage.tagPart(g, 'sounder', () => sounder.state());
  const springA = new THREE.Vector3();
  const springB = new THREE.Vector3(pivot.x + 0.014, B + 0.012, 0);
  return {
    partId: 'sounder',
    object: g,
    posts,
    update() {
      const a = UP + (DOWN - UP) * sounder.magnet.armature.at();
      lever.rotation.z = a;
      springA.set(pivot.x + 0.014 * Math.cos(a), pivot.y + 0.014 * Math.sin(a) - 0.003, 0);
      spring.position.copy(springA).add(springB).multiplyScalar(0.5);
      spring.scale.y = Math.max(0.001, springA.distanceTo(springB));
      field.set(sounder.magnet.strength());
    },
    step: (dt) => run.update(dt),
    setInside(on) {
      field.setInside(on);
      run.setInside(on);
    },
    state: () => sounder.state(),
    dispose() {
      field.dispose();
      run.dispose();
    },
  };
}
