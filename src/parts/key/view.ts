/**
 * The key's look: a brass lever on a trunnion, a hard-rubber knob at the front,
 * platinum contact points under it, a spring that lifts it and a screw that
 * limits its travel, two binding posts. The lever lies along x with the knob
 * toward −x (turn the group to face the operator). About 16 cm long.
 *
 * Inside: the current through the lever and the contact while it is closed.
 * Press it with the pointer (the station decides what pressing means, by
 * passing `onPress`).
 */
import * as THREE from 'three';
import type { Stage } from '../../bench/stage';
import type { PartView } from '../../contracts/part';
import { FLOW, mat } from '../materials';
import { block, bindingPost, pillar, WireRun } from '../wire/view';
import type { TelegraphKey } from './model';

export interface KeyViewOptions {
  name?: string;
  scale?: number;
  base?: string;
  /** Pressing with the pointer: the station decides what it does (usually model.press). */
  onPress?: (down: boolean) => void;
  /** Flow colour and reference current for the key's circuit. */
  color?: THREE.ColorRepresentation;
  iRef?: number;
  /** Current through the key's front contact, A. */
  current?: () => number;
}

export interface KeyView extends PartView {
  /** Binding post tops: a (the lever's side) and b (the contact's side). */
  readonly posts: { a: THREE.Object3D; b: THREE.Object3D };
  /** The knob (for a hand to rest on). */
  readonly knob: THREE.Object3D;
  step(dt: number): void;
}

/** Lever angle at rest (knob end up) and pressed. */
const REST = -0.045;
const PRESSED = 0;

export function buildKeyView(stage: Stage, key: TelegraphKey, o: KeyViewOptions = {}): KeyView {
  const g = new THREE.Group();
  g.name = o.name ?? 'key';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  const B = 0.012;
  body.add(block(0.165, B, 0.058, o.base ?? 'walnut'));
  const plate = block(0.13, 0.002, 0.03, 'brass-dark');
  plate.position.y = B + 0.001;
  body.add(plate);

  const pivot = new THREE.Vector3(0.028, B + 0.021, 0);
  for (const z of [-0.011, 0.011]) {
    const p = new THREE.Group();
    p.position.set(pivot.x, B, z);
    p.add(pillar(0.025, 0.0032, 'brass'));
    body.add(p);
  }
  const lever = new THREE.Group();
  lever.position.copy(pivot);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.007, 0.009), mat('brass'));
  bar.position.x = -0.03;
  const knobStem = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.012, 10), mat('brass'));
  knobStem.position.set(-0.096, 0.009, 0);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0115, 0.009, 24), mat('bakelite'));
  knob.position.set(-0.096, 0.017, 0);
  const point = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.003, 10), mat('nickel'));
  point.position.set(-0.06, -0.005, 0);
  bar.castShadow = knob.castShadow = true;
  lever.add(bar, knobStem, knob, point);
  body.add(lever);
  // the anvil (lower contact) under the lever, where the point comes down
  const anvil = new THREE.Group();
  anvil.position.set(pivot.x - 0.06, B, 0);
  anvil.add(pillar(pivot.y - B - 0.0085, 0.0042, 'brass-dark'));
  const anvilPoint = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.002, 10), mat('nickel'));
  anvilPoint.position.y = pivot.y - B - 0.0075; // its top meets the lever's point when pressed
  anvil.add(anvilPoint);
  body.add(anvil);
  // the spring that lifts it, and the screw at the back that limits the lift
  const springPost = new THREE.Group();
  springPost.position.set(pivot.x - 0.03, B, 0);
  springPost.add(pillar(0.006, 0.0025, 'steel'));
  body.add(springPost);
  const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 1, 8), mat('steel'));
  body.add(spring);
  const stop = new THREE.Group();
  stop.position.set(pivot.x + 0.04, B, 0.014);
  stop.add(pillar(0.038, 0.003));
  const stopArm = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.004, 0.016), mat('brass'));
  stopArm.position.set(0, 0.036, -0.008);
  stop.add(stopArm);
  body.add(stop);

  const post = (z: number) => {
    const p = bindingPost();
    p.position.set(0.068, B, z);
    body.add(p);
    const top = new THREE.Object3D();
    top.position.set(0.068, B + 0.016, z);
    body.add(top);
    return top;
  };
  const posts = { a: post(-0.018), b: post(0.018) };

  const run = new WireRun({
    points: [
      [0.068, B + 0.016, -0.018],
      [0.068, B + 0.004, -0.018],
      [pivot.x, B + 0.004, -0.011],
      [pivot.x, pivot.y, 0],
      [pivot.x - 0.06, pivot.y - 0.004, 0],
      [pivot.x - 0.06, B + 0.004, 0],
      [0.068, B + 0.004, 0.018],
      [0.068, B + 0.016, 0.018],
    ],
    current: o.current ?? (() => 0),
    iRef: o.iRef ?? 0.01,
    material: null,
    color: o.color ?? FLOW.current,
    spacing: 0.01,
    radius: 0.0007,
  });
  body.add(run.object);

  if (o.onPress) {
    const press = o.onPress;
    stage.interact(g, { cursor: 'pointer', onDown: () => press(true), onUp: () => press(false) });
  }
  stage.tagPart(g, 'key', () => key.state());
  const sA = new THREE.Vector3();
  const sB = new THREE.Vector3(pivot.x - 0.03, B + 0.006, 0);
  return {
    partId: 'key',
    object: g,
    posts,
    knob,
    update() {
      const a = REST + (PRESSED - REST) * key.lever.at();
      lever.rotation.z = a;
      sA.set(pivot.x - 0.03 * Math.cos(a), pivot.y - 0.03 * Math.sin(a) - 0.0035, 0);
      spring.position.copy(sA).add(sB).multiplyScalar(0.5);
      spring.scale.y = Math.max(0.001, sA.distanceTo(sB));
    },
    step: (dt) => run.update(dt),
    setInside: (on) => run.setInside(on),
    state: () => key.state(),
    dispose: () => run.dispose(),
  };
}
