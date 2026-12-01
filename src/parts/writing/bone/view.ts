/**
 * The notched bone's look: a slender limb bone (a baboon fibula, like the
 * Lebombo bone) lying along x, knobbed at one end and broken at the other,
 * polished by handling. Notches are cut across its crest (the top, +y), each
 * a dark groove that deepens stroke by stroke; groups are spaced as the bone
 * model says.
 *
 * Inside: every fifth notch is numbered, and the notch under way glows.
 * `poseTool` holds a blade (or anything) in the notch being cut.
 */
import * as THREE from 'three';
import type { Stage } from '../../../bench/stage';
import type { PartView } from '../../../contracts/part';
import { FLOW, glowMaterial, mat } from '../../materials';
import '../materials';
import type { NotchedBone } from './model';

export interface BoneViewOptions {
  name?: string;
  /** Show the notches larger than life, for a bench seen from a distance (1 = real size). */
  notchScale?: number;
}

export interface BoneView extends PartView {
  /** Hold `tool` (a child of the bone) at notch i: edge −1..1 across the bone, lift 0 (in the notch) to 1 (raised). */
  poseTool(tool: THREE.Object3D, i: number, edge: number, lift?: number): void;
  /** The top of notch i, in the bone's space. */
  notchPoint(i: number): THREE.Vector3;
}

/** Radius of the bone at u (0 knob end .. 1 broken end). */
function radiusAt(u: number, length: number): number {
  const base = length * 0.042;
  const knob = Math.exp(-Math.pow(u / 0.1, 2)) * base * 0.75;
  const flare = Math.exp(-Math.pow((1 - u) / 0.16, 2)) * base * 0.25;
  return base * (0.86 + 0.1 * Math.sin(u * 5.1)) + knob + flare;
}

export function buildBoneView(stage: Stage, bone: NotchedBone, o: BoneViewOptions = {}): BoneView {
  const g = new THREE.Group();
  g.name = o.name ?? 'bone';
  const L = bone.length;
  const ns = o.notchScale ?? 1;

  // the shaft: a lathe around x, bent a little, with a slanting break at the far end
  const prof: THREE.Vector2[] = [];
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    prof.push(new THREE.Vector2(i === 0 || i === N ? 0.0001 : radiusAt(u, L), (u - 0.5) * L));
  }
  const geo = new THREE.LatheGeometry(prof, 14);
  geo.rotateZ(-Math.PI / 2); // lathe axis y → x
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const u = x / L + 0.5;
    // a gentle bow, and the broken end cut on a slant
    pos.setZ(i, pos.getZ(i) + Math.sin(u * Math.PI) * L * 0.025);
    if (u > 0.97) pos.setX(i, x - (pos.getY(i) / (L * 0.05)) * L * 0.012);
  }
  geo.computeVertexNormals();
  const shaft = new THREE.Mesh(geo, mat('bone-old'));
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  g.add(shaft);
  // the crest the notches are cut along
  const crest = new THREE.Mesh(new THREE.BoxGeometry(L * 0.86, L * 0.012, L * 0.022), mat('bone'));
  crest.position.set(L * 0.02, radiusAt(0.5, L) * 0.86, Math.sin(0.5 * Math.PI) * L * 0.025);
  g.add(crest);

  const x0 = -L * 0.38;
  const crestY = (x: number) => {
    const u = x / L + 0.5;
    return Math.max(radiusAt(u, L), crest.position.y + L * 0.006);
  };
  const zAt = (x: number) => Math.sin((x / L + 0.5) * Math.PI) * L * 0.025;
  const notchX = (i: number) => x0 + bone.offsetOf(i);

  const notchGeo = new THREE.BoxGeometry(1, 1, 1);
  const notchMats = { done: mat('notch'), cutting: glowMaterial(FLOW.mark, 0) };
  const meshes: THREE.Mesh[] = [];
  const labels: ReturnType<Stage['label']>[] = [];
  let inside = false;
  const W = 0.0009 * ns;
  const LEN = L * 0.05 * Math.min(ns, 1.6);
  const DEPTH = 0.0016 * ns;

  const sync = () => {
    bone.notches.forEach((n, i) => {
      let m = meshes[i];
      if (!m) {
        m = new THREE.Mesh(notchGeo, notchMats.done);
        m.name = `notch ${i + 1}`;
        meshes[i] = m;
        g.add(m);
      }
      const x = notchX(i);
      const d = Math.max(0.08, n.depth) * DEPTH;
      m.scale.set(W * (0.6 + 0.4 * n.depth), d, LEN * (0.5 + 0.5 * n.depth));
      m.position.set(x, crestY(x) - d / 2 + 0.0003, zAt(x));
      m.rotation.y = 0.12 * Math.sin(i * 1.3);
      const cutting = n.cutAt === null;
      m.material = cutting && inside ? notchMats.cutting : notchMats.done;
      if (cutting) notchMats.cutting.emissiveIntensity = 0.6 + 0.6 * n.depth;
      if (n.cutAt !== null && (i + 1) % 5 === 0 && !labels[i]) labels[i] = stage.label(m, String(i + 1), { offset: [0, 0.006, 0], inside: true, className: 'notch-label' });
    });
  };
  sync();

  stage.tagPart(g, 'notched-bone', () => bone.state());
  const tmp = new THREE.Vector3();
  return {
    partId: 'notched-bone',
    object: g,
    update: sync,
    setInside(on) {
      inside = on;
      sync();
    },
    state: () => bone.state(),
    notchPoint(i) {
      const x = notchX(i);
      return tmp.set(x, crestY(x), zAt(x)).clone();
    },
    poseTool(tool, i, edge, lift = 0) {
      const x = notchX(Math.max(0, i));
      tool.position.set(x, crestY(x) + lift * 0.03, zAt(x) + edge * LEN * 0.45);
    },
    dispose() {
      notchGeo.dispose();
      notchMats.cutting.dispose();
      for (const l of labels) l?.dispose();
    },
  };
}
