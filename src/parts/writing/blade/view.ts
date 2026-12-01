/**
 * The flint blade's look: a knapped flake about 6 cm long, its scars catching
 * the light, a patch of chalky cortex on its back. It lies along x with its
 * working edge down (−y) and its point toward +x. The station poses it (on a
 * bone, in a hand) from the blade's `edge` motion.
 */
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import type { Stage } from '../../../bench/stage';
import type { PartView } from '../../../contracts/part';
import { mat } from '../../materials';
import '../materials';
import type { FlintBlade } from './model';

export interface BladeViewOptions {
  name?: string;
  scale?: number;
}

export interface BladeView extends PartView {
  /** The point on the working edge that does the cutting, in the blade's space. */
  readonly edgePoint: THREE.Vector3;
}

/** A deterministic leaf-shaped flake: a convex hull of points around an outline. */
function flakeGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const L = 0.06;
  const W = 0.022;
  const T = 0.0065;
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const x = (u - 0.5) * L;
    // a leaf: widest a third of the way along, pointed at +x
    const w = W * Math.sin(Math.PI * Math.pow(u, 0.8)) * (0.55 + 0.45 * Math.sin(i * 1.7) ** 2) * 0.5 + 0.0012;
    const t = T * Math.sin(Math.PI * u) * 0.5 + 0.0006;
    pts.push(new THREE.Vector3(x, -w, 0), new THREE.Vector3(x, w * (0.8 + 0.2 * Math.cos(i)), 0));
    pts.push(new THREE.Vector3(x, (w * 0.3) * Math.sin(i * 2.3), t), new THREE.Vector3(x, (w * 0.25) * Math.cos(i * 1.9), -t * 0.8));
  }
  const g = new ConvexGeometry(pts);
  g.computeVertexNormals();
  return g;
}

let sharedFlake: THREE.BufferGeometry | null = null;

export function buildBladeView(stage: Stage, blade: FlintBlade, o: BladeViewOptions = {}): BladeView {
  const g = new THREE.Group();
  g.name = o.name ?? 'blade';
  const body = new THREE.Group();
  body.scale.setScalar(o.scale ?? 1);
  g.add(body);
  sharedFlake ??= flakeGeometry();
  // geometry is shared between blades: give this one its own copy so disposing the stage doesn't break the next
  const flake = new THREE.Mesh(sharedFlake.clone(), mat('flint'));
  flake.castShadow = true;
  body.add(flake);
  const cortex = new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 6).scale(1.6, 1, 0.35), mat('flint-cortex'));
  cortex.position.set(-0.016, 0.004, 0.0022);
  body.add(cortex);
  stage.tagPart(g, 'flint-blade', () => blade.state());
  flake.geometry.computeBoundingBox();
  const lowest = flake.geometry.boundingBox?.min.y ?? -0.01;
  return {
    partId: 'flint-blade',
    object: g,
    edgePoint: new THREE.Vector3(0, lowest * 0.92 * (o.scale ?? 1), 0),
    update() {},
    setInside() {},
    state: () => blade.state(),
    dispose() {},
  };
}
