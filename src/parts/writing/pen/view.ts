/**
 * Pens and their ink, at real size:
 *  quill     a white flight feather about 25 cm long, trimmed, its nib cut;
 *            with an ink horn in a holder
 *  reed-pen  a reed about 20 cm long cut to a split point; with a small
 *            cylindrical ink pot
 *  brush     a rush stem about 20 cm long frayed at the end; with a scribe's
 *            palette, its two cakes of ink, black and red
 *
 * `pen.object` has its nib at the origin and rises along +y, leaning to the
 * right and away from the page as a right hand holds it (a viewer at +z sees it
 * from the front); the station places it at the letter being written. `pot` is the
 * ink container, placed separately.
 */
import * as THREE from 'three';
import type { Stage } from '../../../bench/stage';
import type { PartView } from '../../../contracts/part';
import { mat } from '../../materials';
import '../materials';
import type { Pen, PenKind } from './model';

export interface PenViewOptions {
  name?: string;
}

export interface PenView extends PartView {
  /** The ink pot, horn or palette. */
  readonly pot: THREE.Group;
  /** Where the nib dips, in the pot's space. */
  readonly dipPoint: THREE.Vector3;
}

const PART_ID: Record<PenKind, string> = { quill: 'quill', 'reed-pen': 'reed-pen', brush: 'brush' };

function buildPenBody(kind: PenKind): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, y: number, rotY = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.y = y;
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };
  if (kind === 'quill') {
    add(new THREE.CylinderGeometry(0.0028, 0.0012, 0.08, 8), mat('feather'), 0.042);
    add(new THREE.ConeGeometry(0.0012, 0.006, 6).rotateX(Math.PI), mat('ink-wet'), 0.003);
    // the vane, trimmed short near the hand
    const vane = new THREE.Shape();
    vane.moveTo(0, 0);
    vane.quadraticCurveTo(0.018, 0.05, 0.004, 0.17);
    vane.lineTo(0, 0.17);
    vane.closePath();
    const v = add(new THREE.ShapeGeometry(vane), new THREE.MeshStandardMaterial({ color: 0xf4efe3, roughness: 0.8, side: THREE.DoubleSide }), 0.075);
    v.rotation.y = 0.4;
    add(new THREE.CylinderGeometry(0.0016, 0.0024, 0.17, 6), mat('feather'), 0.16);
  } else if (kind === 'reed-pen') {
    add(new THREE.CylinderGeometry(0.0034, 0.0036, 0.19, 9), mat('reed'), 0.1);
    add(new THREE.ConeGeometry(0.0034, 0.012, 9).rotateX(Math.PI), mat('reed-cut'), 0.006);
    add(new THREE.TorusGeometry(0.0036, 0.0008, 5, 12).rotateX(Math.PI / 2), mat('reed'), 0.09);
  } else {
    add(new THREE.CylinderGeometry(0.0022, 0.0024, 0.2, 8), mat('reed'), 0.104);
    add(new THREE.ConeGeometry(0.0026, 0.008, 8).rotateX(Math.PI), mat('ink-wet'), 0.004);
  }
  return g;
}

function buildPot(kind: PenKind): { pot: THREE.Group; dip: THREE.Vector3 } {
  const pot = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    pot.add(mesh);
    return mesh;
  };
  if (kind === 'quill') {
    // an ink horn standing in a hole in the desk's edge, as in scriptorium pictures
    add(new THREE.CylinderGeometry(0.014, 0.007, 0.07, 14), mat('horn'), 0, 0.035, 0);
    add(new THREE.CircleGeometry(0.012, 14).rotateX(-Math.PI / 2), mat('ink-wet'), 0, 0.066, 0);
    return { pot, dip: new THREE.Vector3(0, 0.066, 0) };
  }
  if (kind === 'reed-pen') {
    add(new THREE.CylinderGeometry(0.02, 0.022, 0.045, 18), mat('ink-pot'), 0, 0.0225, 0);
    add(new THREE.CylinderGeometry(0.009, 0.009, 0.004, 14), mat('ink-wet'), 0, 0.045, 0);
    return { pot, dip: new THREE.Vector3(0, 0.046, 0) };
  }
  // a scribe's palette: a long wooden slab with two wells and a slot for the brushes
  add(new THREE.BoxGeometry(0.035, 0.008, 0.3), mat('palette-wood'), 0, 0.004, 0);
  add(new THREE.CylinderGeometry(0.008, 0.008, 0.002, 14), mat('ink-wet'), 0, 0.0085, -0.12);
  add(new THREE.CylinderGeometry(0.008, 0.008, 0.002, 14), mat('ochre'), 0, 0.0085, -0.096);
  add(new THREE.BoxGeometry(0.008, 0.002, 0.15), mat('clay-shadow'), 0, 0.0085, 0.04);
  return { pot, dip: new THREE.Vector3(0, 0.009, -0.12) };
}

export function buildPenView(stage: Stage, pen: Pen, o: PenViewOptions = {}): PenView {
  const g = new THREE.Group();
  g.name = o.name ?? 'pen';
  const lean = new THREE.Group();
  // held as a right hand holds it: the top toward the writer's right shoulder, away from the page
  lean.rotation.z = -0.42;
  lean.rotation.x = -0.75;
  g.add(lean);
  lean.add(buildPenBody(pen.kind));
  const { pot, dip } = buildPot(pen.kind);
  pot.name = `${o.name ?? 'pen'}-ink`;
  const id = PART_ID[pen.kind];
  stage.tagPart(g, id, () => pen.state());
  stage.tagPart(pot, id, () => pen.state());
  return {
    partId: id,
    object: g,
    pot,
    dipPoint: dip,
    update() {
      lean.position.y = 0.004 * (1 - pen.nib.at());
    },
    setInside() {},
    state: () => pen.state(),
    dispose() {},
  };
}
