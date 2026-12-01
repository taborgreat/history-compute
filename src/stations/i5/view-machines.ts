/**
 * I5's other machines, low-poly: the file server (a deskside cabinet, its
 * Eagle disk drive inside: six platters and the arm, which moves to the
 * cylinder the disk is at) and the Ethernet's coax along the back of the
 * table with a tap and a drop cable for each machine. Shapes only; view.ts
 * poses them from the model. Sizes approximate (no figures were found for
 * the deskside cabinet).
 */
import * as THREE from 'three';
import { defineMaterial, glowMaterial, mat } from '../../parts/materials';

defineMaterial('i5-cabinet', { color: 0xcfc9bb, metalness: 0.05, roughness: 0.6 });
defineMaterial('i5-cabinet-dark', { color: 0x3e3c38, metalness: 0.15, roughness: 0.5 });
defineMaterial('i5-platter', { color: 0x9aa3ab, metalness: 0.85, roughness: 0.25 });
defineMaterial('i5-coax', { color: 0xd8b22a, metalness: 0.05, roughness: 0.55 });

function box(w: number, h: number, d: number, m: string): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(m));
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

export interface Server3D {
  group: THREE.Group;
  /** The disk's arm (turned to its cylinder) and its platters (spinning). */
  arm: THREE.Object3D;
  platters: THREE.Object3D;
  /** The disk's busy light. */
  lamp: THREE.MeshStandardMaterial;
}

export function buildServer(): Server3D {
  const g = new THREE.Group();
  g.name = 'fs';
  const W = 0.26;
  const H = 0.62;
  const D = 0.6;
  const body = box(W, H, D, 'i5-cabinet');
  body.position.y = H / 2;
  body.userData.casing = true;
  const front = box(W - 0.02, H * 0.42, 0.006, 'i5-cabinet-dark');
  front.position.set(0, H * 0.72, D / 2 + 0.003);
  const lampMat = glowMaterial(0xffb347, 0.1);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.004, 10, 8), lampMat);
  lamp.position.set(W / 2 - 0.03, H * 0.52, D / 2 + 0.004);
  const power = new THREE.Mesh(new THREE.SphereGeometry(0.004, 10, 8), glowMaterial(0x7ee081, 1.4));
  power.position.set(W / 2 - 0.05, H * 0.52, D / 2 + 0.004);
  g.add(body, front, lamp, power);
  // the Eagle inside: six 10½-inch platters on a spindle, and the arm
  const platters = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1335, 0.1335, 0.002, 40), mat('i5-platter'));
    p.position.y = i * 0.012;
    platters.add(p);
  }
  const mark = box(0.08, 0.003, 0.004, 'i5-cabinet-dark');
  mark.position.set(0.06, 6 * 0.012, 0);
  platters.add(mark);
  platters.position.set(0, 0.12, 0.05);
  const arm = new THREE.Group();
  const bar = box(0.16, 0.006, 0.012, 'steel');
  bar.position.set(-0.08, 0.035, 0);
  arm.add(bar);
  arm.position.set(0.09, 0.12, -0.12);
  g.add(platters, arm);
  return { group: g, arm, platters, lamp: lampMat };
}

export interface Coax3D {
  group: THREE.Group;
  setLit(spans: [number, number][]): void;
}

/** The coax along x from x0 to x1 at depth z, a tap at each x with a drop cable to a point. */
export function buildCoax(o: { x0: number; x1: number; z: number; taps: { x: number; to: THREE.Vector3 }[] }): Coax3D {
  const g = new THREE.Group();
  g.name = 'ethernet';
  const r = 0.006;
  const run = new THREE.Mesh(new THREE.CylinderGeometry(r, r, o.x1 - o.x0, 12), mat('i5-coax'));
  run.rotation.z = Math.PI / 2;
  run.position.set((o.x0 + o.x1) / 2, r, o.z);
  g.add(run);
  for (const end of [o.x0, o.x1]) {
    const term = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.6, r * 1.6, 0.02, 12), mat('brass'));
    term.rotation.z = Math.PI / 2;
    term.position.set(end, r, o.z);
    g.add(term);
  }
  for (const t of o.taps) {
    const tap = box(0.03, 0.025, 0.03, 'i5-cabinet-dark');
    tap.position.set(t.x, 0.0125, o.z);
    const from = new THREE.Vector3(t.x, 0.02, o.z);
    const curve = new THREE.CatmullRomCurve3([from, new THREE.Vector3((t.x + t.to.x) / 2, 0.03, (o.z + t.to.z) / 2), t.to.clone()]);
    const drop = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.003, 6), mat('rubber'));
    g.add(tap, drop);
  }
  const litMat = glowMaterial(0xffc861, 1.4);
  litMat.transparent = true;
  litMat.opacity = 0.85;
  const sleeves: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.35, r * 1.35, 1, 10), litMat);
    m.rotation.z = Math.PI / 2;
    m.visible = false;
    g.add(m);
    sleeves.push(m);
  }
  return {
    group: g,
    setLit(spans) {
      sleeves.forEach((m, i) => {
        const s = spans[i];
        m.visible = !!s && s[1] - s[0] > 1e-4;
        if (!s) return;
        m.scale.y = Math.max(1e-4, s[1] - s[0]);
        m.position.set((s[0] + s[1]) / 2, r, o.z);
      });
    },
  };
}
