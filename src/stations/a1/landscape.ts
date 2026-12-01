/**
 * The country between Lille and Paris as a table-top model: rolling fields,
 * woods, a hill under every station, Lille's church of Saint-Pierre at the
 * near end and the Louvre at the far end. A scale model: the towers stand a
 * quarter of a metre apart for about 16 km; the semaphores are 1:50.
 */
import * as THREE from 'three';
import { mergeSimple as mergeGeometries } from '../../parts/semaphore/merge';
import { defineMaterial, mat } from '../../parts/materials';

defineMaterial('a1-stone', { color: 0xb9ad96, metalness: 0, roughness: 0.92 });
defineMaterial('a1-stone-dark', { color: 0x8e8574, metalness: 0, roughness: 0.95 });
defineMaterial('a1-roof-slate', { color: 0x4d5560, metalness: 0.05, roughness: 0.8 });
defineMaterial('a1-roof-tile', { color: 0x8a4a33, metalness: 0, roughness: 0.85 });
defineMaterial('a1-tree', { color: 0x2f4a2c, metalness: 0, roughness: 0.95 });
defineMaterial('a1-trunk', { color: 0x4a3828, metalness: 0, roughness: 0.95 });
defineMaterial('a1-river', { color: 0x4e6f86, metalness: 0.1, roughness: 0.25 });

/** Lille at the near right, Paris at the far left. */
const PATH = [
  new THREE.Vector3(1.38, 0, 0.52),
  new THREE.Vector3(0.95, 0, 0.42),
  new THREE.Vector3(0.45, 0, 0.18),
  new THREE.Vector3(-0.05, 0, -0.02),
  new THREE.Vector3(-0.55, 0, -0.12),
  new THREE.Vector3(-1.0, 0, -0.34),
  new THREE.Vector3(-1.38, 0, -0.55),
];

export const LAND = { x0: -1.95, x1: 1.95, z0: -1.1, z1: 1.1 };

/** Places for n towers, evenly along the line's path (metres on the bench). */
export function towerPlaces(n: number): THREE.Vector3[] {
  const curve = new THREE.CatmullRomCurve3(PATH, false, 'centripetal');
  return Array.from({ length: n }, (_, i) => curve.getPointAt(n === 1 ? 0 : i / (n - 1)));
}

/** The direction the line runs at tower i (toward Paris), flattened. */
export function lineDirection(places: THREE.Vector3[], i: number): THREE.Vector3 {
  const a = places[Math.max(0, i - 1)];
  const b = places[Math.min(places.length - 1, i + 1)];
  return b.clone().sub(a).setY(0).normalize();
}

export class Terrain {
  readonly mesh: THREE.Mesh;
  private readonly places: THREE.Vector3[];

  constructor(places: THREE.Vector3[], month: number) {
    this.places = places;
    const w = LAND.x1 - LAND.x0;
    const d = LAND.z1 - LAND.z0;
    const geo = new THREE.PlaneGeometry(w, d, 150, 90);
    geo.rotateX(-Math.PI / 2);
    geo.translate((LAND.x0 + LAND.x1) / 2, 0, (LAND.z0 + LAND.z1) / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const winter = month <= 2 || month >= 11;
    const palette = (winter ? [0x6d6a45, 0x7a6748, 0x5e6a3e, 0x857652, 0x66603f, 0x727a4c] : [0x6e8a45, 0x8a9a4e, 0xa59a5a, 0x5f7f3e, 0x7f8f48, 0xb3a463]).map((c) => new THREE.Color(c));
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = this.height(x, z);
      pos.setY(i, y);
      // fields: a patchwork of cells, tilted so the hedges are not all square to the table
      const u = x * 0.8 + z * 0.35;
      const v = z * 0.9 - x * 0.3;
      const cell = Math.floor(u / 0.17) * 73 + Math.floor(v / 0.13) * 151;
      c.copy(palette[Math.abs(cell) % palette.length]);
      const edge = Math.min(Math.abs(((u / 0.17) % 1) - 0.5), Math.abs(((v / 0.13) % 1) - 0.5));
      if (edge > 0.47) c.multiplyScalar(0.78); // a hedge
      c.multiplyScalar(0.92 + y * 2.2);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    this.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, metalness: 0 }));
    this.mesh.receiveShadow = true;
    this.mesh.name = 'country';
  }

  /** Ground height at (x, z), metres. */
  height(x: number, z: number): number {
    let h = 0.012 + 0.01 * Math.sin(x * 2.3 + 0.4) * Math.cos(z * 2.9 - 0.2) + 0.006 * Math.sin(x * 5.1 + z * 3.7) + 0.004 * Math.cos(x * 9.3 - z * 7.1);
    for (const p of this.places) {
      const dd = (x - p.x) ** 2 + (z - p.z) ** 2;
      h += 0.04 * Math.exp(-dd / (2 * 0.075 * 0.075));
    }
    // the edge of the board falls away a little
    const ex = Math.max(0, Math.abs(x) - 1.75) / 0.2;
    const ez = Math.max(0, Math.abs(z) - 0.92) / 0.18;
    h -= 0.03 * Math.min(1, ex * ex + ez * ez);
    return h;
  }
}

/** A seeded little random generator, so the woods are the same every time. */
function rand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Woods: instanced trees away from the towers and the towns. */
export function buildWoods(terrain: Terrain, places: THREE.Vector3[], keepClear: THREE.Vector3[]): THREE.Group {
  const g = new THREE.Group();
  g.name = 'woods';
  const r = rand(17);
  const spots: THREE.Vector3[] = [];
  for (let tries = 0; tries < 4000 && spots.length < 320; tries++) {
    // woods grow in clumps
    const cx = LAND.x0 + 0.1 + r() * (LAND.x1 - LAND.x0 - 0.2);
    const cz = LAND.z0 + 0.1 + r() * (LAND.z1 - LAND.z0 - 0.2);
    const n = 3 + Math.floor(r() * 9);
    for (let k = 0; k < n; k++) {
      const x = cx + (r() - 0.5) * 0.14;
      const z = cz + (r() - 0.5) * 0.12;
      const near = [...places, ...keepClear].some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 0.085 * 0.085);
      if (near || Math.abs(x) > 1.8 || Math.abs(z) > 0.98) continue;
      spots.push(new THREE.Vector3(x, terrain.height(x, z), z));
    }
  }
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(0.014, 0.045, 7), mat('a1-tree'), spots.length);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0025, 0.003, 0.014, 5), mat('a1-trunk'), spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  spots.forEach((p, i) => {
    const k = 0.7 + r() * 0.7;
    s.set(k, k * (0.8 + r() * 0.5), k);
    m.compose(new THREE.Vector3(p.x, p.y + 0.014 * k + 0.0225 * s.y, p.z), q, s);
    crown.setMatrixAt(i, m);
    m.compose(new THREE.Vector3(p.x, p.y + 0.007 * k, p.z), q, new THREE.Vector3(k, k, k));
    trunk.setMatrixAt(i, m);
  });
  crown.castShadow = true;
  crown.receiveShadow = true;
  g.add(crown, trunk);
  return g;
}

/** A station house: a stone room with a slate roof, the mast through its ridge. Returns the group and the roof top (where the mast stands). */
export function buildStationHouse(): { group: THREE.Group; walls: THREE.Mesh; roofTop: number; windowMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();
  const W = 0.052;
  const Hh = 0.05;
  const walls = new THREE.Mesh(new THREE.BoxGeometry(W, Hh, W * 0.85), mat('a1-stone'));
  walls.position.y = Hh / 2;
  walls.castShadow = true;
  walls.receiveShadow = true;
  walls.userData.casing = true;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(W * 0.78, 0.026, 4).rotateY(Math.PI / 4), mat('a1-roof-slate'));
  roof.position.y = Hh + 0.013;
  roof.scale.set(1, 1, 0.85);
  roof.castShadow = true;
  roof.userData.casing = true;
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x2b2a28, emissive: 0xffb760, emissiveIntensity: 0, roughness: 0.6 });
  const win = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.012), windowMat);
  win.position.set(0, Hh * 0.62, (W * 0.85) / 2 + 0.0005);
  const win2 = win.clone();
  win2.position.z = -win.position.z;
  win2.rotation.y = Math.PI;
  const door = new THREE.Mesh(new THREE.PlaneGeometry(0.011, 0.02), mat('walnut'));
  door.position.set(W / 2 + 0.0005, 0.01, 0);
  door.rotation.y = Math.PI / 2;
  g.add(walls, roof, win, win2, door);
  return { group: g, walls, roofTop: Hh + 0.02, windowMat };
}

/** Lille: the collegiate church of Saint-Pierre, whose tower carried the first station, and the town around it. */
export function buildLille(terrain: Terrain, at: THREE.Vector3, facing: number): { group: THREE.Group; towerTop: THREE.Vector3; casing: THREE.Object3D[]; windowMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();
  g.name = 'Lille';
  const church = new THREE.Group();
  church.position.copy(at);
  church.rotation.y = facing;
  const nave = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.055, 0.15), mat('a1-stone'));
  nave.position.set(0, 0.0275, 0.09);
  // a triangular prism, ridge up
  const naveRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.15, 3).rotateX(Math.PI / 2).rotateZ(Math.PI), mat('a1-roof-slate'));
  naveRoof.position.set(0, 0.055 + 0.013, 0.09);
  naveRoof.scale.set(1, 0.62, 1);
  const tower = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.13, 0.05), mat('a1-stone'));
  tower.position.set(0, 0.065, 0);
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.008, 0.056), mat('a1-stone-dark'));
  parapet.position.set(0, 0.134, 0);
  for (const m of [nave, tower, naveRoof, parapet]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  tower.userData.casing = true;
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x2b2a28, emissive: 0xffb760, emissiveIntensity: 0, roughness: 0.6 });
  const belfry = new THREE.Mesh(new THREE.PlaneGeometry(0.014, 0.022), windowMat);
  belfry.position.set(0, 0.105, 0.0255);
  church.add(nave, naveRoof, tower, parapet, belfry);
  g.add(church);
  // the town: rows of narrow houses with tiled roofs
  const r = rand(5);
  const houses: THREE.BufferGeometry[] = [];
  const roofs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 46; i++) {
    const ang = r() * Math.PI * 2;
    const rad = 0.08 + r() * 0.17;
    const x = at.x + Math.cos(ang) * rad * 1.2;
    const z = at.z + Math.sin(ang) * rad * 0.8 + 0.02;
    if (Math.abs(x) > 1.85 || Math.abs(z) > 1.0) continue;
    if ((x - at.x) ** 2 + (z - at.z) ** 2 < 0.07 * 0.07) continue;
    const y = terrain.height(x, z);
    const hw = 0.016 + r() * 0.012;
    const hh = 0.018 + r() * 0.016;
    const rot = r() * Math.PI;
    const hg = new THREE.BoxGeometry(hw, hh, 0.02);
    hg.rotateY(rot);
    hg.translate(x, y + hh / 2, z);
    houses.push(hg);
    const rg = new THREE.ConeGeometry(Math.max(hw, 0.02) * 0.72, 0.014, 4);
    rg.rotateY(Math.PI / 4 + rot);
    rg.translate(x, y + hh + 0.007, z);
    roofs.push(rg);
  }
  const town = new THREE.Mesh(mergeGeometries(houses), mat('a1-stone'));
  const townRoofs = new THREE.Mesh(mergeGeometries(roofs), mat('a1-roof-tile'));
  town.castShadow = townRoofs.castShadow = true;
  town.receiveShadow = true;
  for (const x of [...houses, ...roofs]) x.dispose();
  g.add(town, townRoofs);
  const top = new THREE.Vector3(0, 0.138, 0).applyEuler(church.rotation).add(at);
  return { group: g, towerTop: top, casing: [tower], windowMat };
}

/** Paris: a wing of the Louvre with its pavilion (the telegraph stood on the Louvre from 1794), houses, and the Seine. */
export function buildParis(terrain: Terrain, at: THREE.Vector3, facing: number): { group: THREE.Group; pavilionTop: THREE.Vector3; casing: THREE.Object3D[]; windowMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();
  g.name = 'Paris';
  const louvre = new THREE.Group();
  louvre.position.copy(at);
  louvre.rotation.y = facing;
  const wing = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.045, 0.045), mat('a1-stone'));
  wing.position.set(0.12, 0.0225, 0.02);
  const wingRoof = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.014, 0.034), mat('a1-roof-slate'));
  wingRoof.position.set(0.12, 0.052, 0.02);
  const pavilion = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.06), mat('a1-stone'));
  pavilion.position.set(0, 0.035, 0);
  const dome = new THREE.Mesh(new THREE.ConeGeometry(0.046, 0.03, 4).rotateY(Math.PI / 4), mat('a1-roof-slate'));
  dome.position.set(0, 0.085, 0);
  for (const m of [wing, wingRoof, pavilion, dome]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  pavilion.userData.casing = true;
  dome.userData.casing = true;
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x2b2a28, emissive: 0xffb760, emissiveIntensity: 0, roughness: 0.6 });
  const win = new THREE.Mesh(new THREE.PlaneGeometry(0.014, 0.018), windowMat);
  win.position.set(0, 0.05, 0.0305);
  louvre.add(wing, wingRoof, pavilion, dome, win);
  g.add(louvre);
  const r = rand(11);
  const houses: THREE.BufferGeometry[] = [];
  const roofs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 60; i++) {
    const x = at.x - 0.28 + r() * 0.6;
    const z = at.z - 0.3 + r() * 0.26;
    if (Math.abs(x) > 1.85 || Math.abs(z) > 1.0) continue;
    if ((x - at.x) ** 2 + (z - at.z) ** 2 < 0.08 * 0.08) continue;
    const y = terrain.height(x, z);
    const hw = 0.018 + r() * 0.012;
    const hh = 0.02 + r() * 0.02;
    const hg = new THREE.BoxGeometry(hw, hh, 0.02);
    hg.translate(x, y + hh / 2, z);
    houses.push(hg);
    const rg = new THREE.BoxGeometry(hw * 1.05, 0.008, 0.016);
    rg.translate(x, y + hh + 0.004, z);
    roofs.push(rg);
  }
  const town = new THREE.Mesh(mergeGeometries(houses), mat('a1-stone'));
  const townRoofs = new THREE.Mesh(mergeGeometries(roofs), mat('a1-roof-slate'));
  town.castShadow = townRoofs.castShadow = true;
  for (const x of [...houses, ...roofs]) x.dispose();
  g.add(town, townRoofs);
  // the Seine, in front of the Louvre
  const pts = [-0.55, -0.3, 0, 0.3, 0.6].map((dx, i) => new THREE.Vector3(at.x + dx, 0, at.z + 0.11 + Math.sin(i * 1.3) * 0.03));
  const river = new THREE.CatmullRomCurve3(pts);
  const rg = new THREE.TubeGeometry(river, 40, 0.022, 4, false);
  rg.scale(1, 0.08, 1);
  const pos = rg.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, terrain.height(pos.getX(i), pos.getZ(i)) + 0.001);
  rg.computeVertexNormals();
  const seine = new THREE.Mesh(rg, mat('a1-river'));
  seine.receiveShadow = true;
  g.add(seine);
  const top = new THREE.Vector3(0, 0.1, 0).applyEuler(louvre.rotation).add(at);
  return { group: g, pavilionTop: top, casing: [pavilion, dome], windowMat };
}
