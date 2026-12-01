/**
 * Clay tokens' look, at real size (one to two centimetres): the sheep disk
 * with its incised cross, the grain cone, the oil ovoid with its groove, the
 * labour tetrahedron. Also the mark each leaves when pressed into wet clay,
 * for the envelope's outside.
 */
import * as THREE from 'three';
import type { Stage } from '../../../bench/stage';
import { mat } from '../../materials';
import '../materials';
import { TOKEN_TYPES, type TokenKind } from './model';

/** One token, resting on y = 0. */
export function buildToken(kind: TokenKind, material = 'clay-dry'): THREE.Group {
  const g = new THREE.Group();
  g.name = `token:${kind}`;
  const m = mat(material);
  const groove = mat('clay-shadow');
  const add = (geo: THREE.BufferGeometry, mm: THREE.Material, y: number) => {
    const mesh = new THREE.Mesh(geo, mm);
    mesh.position.y = y;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  switch (TOKEN_TYPES[kind].shape) {
    case 'disk-cross': {
      add(new THREE.CylinderGeometry(0.0085, 0.009, 0.004, 20), m, 0.002);
      add(new THREE.BoxGeometry(0.013, 0.0006, 0.0011), groove, 0.0041);
      add(new THREE.BoxGeometry(0.0011, 0.0006, 0.013), groove, 0.0041);
      break;
    }
    case 'cone':
      add(new THREE.ConeGeometry(0.0055, 0.012, 16), m, 0.006);
      break;
    case 'ovoid': {
      add(new THREE.SphereGeometry(0.006, 16, 10).scale(1, 1.4, 1), m, 0.0084);
      const t = add(new THREE.TorusGeometry(0.0058, 0.0007, 6, 20), groove, 0.0084);
      t.rotation.x = Math.PI / 2;
      break;
    }
    case 'tetrahedron':
      add(new THREE.TetrahedronGeometry(0.0075).rotateX(-0.62).rotateZ(0.79), m, 0.0042);
      break;
  }
  return g;
}

/** The mark a token leaves pressed into clay: a shallow hollow of its outline, facing +y. */
export function buildImpression(kind: TokenKind): THREE.Group {
  const g = new THREE.Group();
  g.name = `impression:${kind}`;
  const dark = mat('clay-shadow');
  const add = (geo: THREE.BufferGeometry, mm: THREE.Material) => {
    const mesh = new THREE.Mesh(geo, mm);
    g.add(mesh);
    return mesh;
  };
  switch (TOKEN_TYPES[kind].shape) {
    case 'disk-cross': {
      add(new THREE.CircleGeometry(0.0085, 20).rotateX(-Math.PI / 2), dark);
      // the cross stands up as a ridge in the hollow
      const ridge = mat('clay-wet');
      const a = add(new THREE.BoxGeometry(0.012, 0.0005, 0.001), ridge);
      a.position.y = 0.0003;
      const b = add(new THREE.BoxGeometry(0.001, 0.0005, 0.012), ridge);
      b.position.y = 0.0003;
      break;
    }
    case 'cone':
      // pressed on its side: a long triangle; point-first: a round hole. Sideways, as on the envelopes.
      add(new THREE.ShapeGeometry(triangle(0.012, 0.011)).rotateX(-Math.PI / 2), dark);
      break;
    case 'ovoid':
      add(new THREE.CircleGeometry(0.006, 18).scale(1.4, 1, 1).rotateX(-Math.PI / 2), dark);
      break;
    case 'tetrahedron':
      add(new THREE.ShapeGeometry(triangle(0.011, 0.01)).rotateX(-Math.PI / 2), dark);
      break;
  }
  return g;
}

function triangle(len: number, w: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-len / 2, 0);
  s.lineTo(len / 2, w / 2);
  s.lineTo(len / 2, -w / 2);
  s.closePath();
  return s;
}

/** A shallow tray of tokens, sorted by kind, that a station can pick from. Tag it so Inside explains tokens. */
export function tagTokens(stage: Stage, obj: THREE.Object3D, state?: () => Record<string, unknown>): void {
  stage.tagPart(obj, 'clay-token', state);
}
