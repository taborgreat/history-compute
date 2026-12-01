/**
 * The reed stylus's look: a length of reed about 12 cm long, with its nodes,
 * cut square at the writing end. Its writing end is at the group's origin and
 * it rises along +y, leaning back toward −x as a scribe holds it; the station
 * places the group over the spot it writes, and `update` dips it into the clay
 * as the model presses.
 */
import * as THREE from 'three';
import type { Stage } from '../../../bench/stage';
import type { PartView } from '../../../contracts/part';
import { mat } from '../../materials';
import '../materials';
import type { ReedStylus } from './model';

export interface StylusViewOptions {
  name?: string;
  length?: number;
  /** How deep a wedge goes, m. */
  depth?: number;
}

export function buildStylusView(stage: Stage, stylus: ReedStylus, o: StylusViewOptions = {}): PartView {
  const g = new THREE.Group();
  g.name = o.name ?? 'stylus';
  const L = o.length ?? 0.12;
  const lean = new THREE.Group();
  lean.rotation.z = 0.5;
  g.add(lean);
  const reed = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0042, L, 10), mat('reed'));
  reed.position.y = L / 2 + 0.002;
  reed.castShadow = true;
  lean.add(reed);
  for (const y of [0.35, 0.72]) {
    const node = new THREE.Mesh(new THREE.TorusGeometry(0.0042, 0.0009, 6, 14), mat('reed'));
    node.rotation.x = Math.PI / 2;
    node.position.y = L * y;
    lean.add(node);
  }
  // the square-cut tip
  const tip = new THREE.Mesh(new THREE.BoxGeometry(0.0062, 0.004, 0.0062), mat('reed-cut'));
  tip.position.y = 0.002;
  lean.add(tip);
  const depth = o.depth ?? 0.004;
  const lift = 0.012;
  stage.tagPart(g, 'reed-stylus', () => stylus.state());
  return {
    partId: 'reed-stylus',
    object: g,
    update() {
      const p = stylus.press.at();
      lean.position.y = lift * (1 - p) - depth * p;
    },
    setInside() {},
    state: () => stylus.state(),
    dispose() {},
  };
}
