/**
 * The machines on I4's bench, low-poly. The Alto's display (portrait: 8½ × 11
 * inches of glass) and the Star's (13½ × 10½ inches) at real size, their cases
 * approximate; the printers, each built on a copier the size of a desk, as
 * quarter-size models (their labels say so); the Ethernet's coax along the
 * back of the table with a tap for each machine; a standing card for the bit
 * grid; the printed page at real size. Shapes only: view.ts draws what they
 * show from the model.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import { defineMaterial, glowMaterial, mat } from '../../parts/materials';

defineMaterial('i4-alto-case', { color: 0xd7d2c4, metalness: 0.05, roughness: 0.55 });
defineMaterial('i4-alto-dark', { color: 0x3b3a37, metalness: 0.1, roughness: 0.6 });
defineMaterial('i4-star-case', { color: 0xd9cfb8, metalness: 0.03, roughness: 0.5 });
defineMaterial('i4-copier', { color: 0xcfc8b6, metalness: 0.05, roughness: 0.55 });
defineMaterial('i4-copier-dark', { color: 0x4a4844, metalness: 0.15, roughness: 0.5 });
defineMaterial('i4-coax-1973', { color: 0x2f3b33, metalness: 0.1, roughness: 0.6 });
defineMaterial('i4-coax-1980', { color: 0xd8b22a, metalness: 0.05, roughness: 0.55 });

function box(w: number, h: number, d: number, material: string | THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof material === 'string' ? mat(material) : material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export interface Display3D {
  group: THREE.Group;
  screen: CanvasSurface;
  /** The glass's size, m. */
  glass: { w: number; h: number };
}

/** A self-lit screen whose canvas pixels stay square (one canvas pixel a dot). */
function crispScreen(stage: Stage, w: number, h: number, dotsW: number, name: string): CanvasSurface {
  const s = stage.surface({ width: w, height: h, pxPerMetre: dotsW / w, emissive: true, name, crisp: true });
  s.texture.minFilter = THREE.LinearMipmapLinearFilter;
  s.texture.generateMipmaps = true;
  return s;
}

/** The Alto's display: a portrait tube in a tall case, the glass about 8½ × 11 inches (606 × 808 dots). */
export function buildAltoDisplay(stage: Stage): Display3D {
  const g = new THREE.Group();
  g.name = 'alto-display';
  const glass = { w: 0.2159, h: 0.2794 };
  const caseW = 0.31;
  const caseH = 0.44;
  const caseD = 0.36;
  const body = box(caseW, caseH, caseD, 'i4-alto-case');
  body.position.set(0, caseH / 2 + 0.03, -caseD / 2 + 0.03);
  body.userData.casing = true;
  // a plinth it stands on
  const foot = box(caseW * 0.8, 0.03, caseD * 0.7, 'i4-alto-dark');
  foot.position.set(0, 0.015, -caseD / 2 + 0.03);
  const bezel = box(glass.w + 0.03, glass.h + 0.03, 0.01, 'i4-alto-dark');
  const cy = 0.03 + caseH * 0.55;
  bezel.position.set(0, cy, 0.036);
  const screen = crispScreen(stage, glass.w, glass.h, 606, 'alto-screen');
  screen.mesh.position.set(0, cy, 0.0415);
  // inside: the tube's neck going back
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.12, 0.26, 24), mat('crt-glass'));
  neck.rotation.x = Math.PI / 2;
  neck.position.set(0, cy, -0.13);
  g.add(body, foot, bezel, screen.mesh, neck);
  return { group: g, screen, glass };
}

/** The Star's display: landscape, the glass about 13½ × 10½ inches (1024 × 808 dots). */
export function buildStarDisplay(stage: Stage): Display3D {
  const g = new THREE.Group();
  g.name = 'star-display';
  const glass = { w: 0.3429, h: 0.2667 };
  const caseW = 0.45;
  const caseH = 0.4;
  const caseD = 0.42;
  const body = box(caseW, caseH, caseD, 'i4-star-case');
  body.position.set(0, caseH / 2 + 0.05, -caseD / 2 + 0.03);
  body.userData.casing = true;
  const foot = box(0.22, 0.05, 0.22, 'i4-star-case');
  foot.position.set(0, 0.025, -0.15);
  const bezel = box(glass.w + 0.03, glass.h + 0.03, 0.01, 'i4-alto-dark');
  const cy = 0.05 + caseH * 0.53;
  bezel.position.set(0, cy, 0.036);
  const screen = crispScreen(stage, glass.w, glass.h, 1024, 'star-screen');
  screen.mesh.position.set(0, cy, 0.0415);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.15, 0.3, 24), mat('crt-glass'));
  neck.rotation.x = Math.PI / 2;
  neck.position.set(0, cy, -0.15);
  g.add(body, foot, bezel, screen.mesh, neck);
  return { group: g, screen, glass };
}

export interface Printer3D {
  group: THREE.Group;
  /** Where its paper comes out, in the group's frame. */
  tray: THREE.Vector3;
  /** Its working light. */
  lamp: THREE.MeshStandardMaterial;
  /** Its laser's spinning mirror (Inside). */
  mirror: THREE.Object3D;
}

/**
 * A laser printer built on a copier, as a quarter-size model: the copier's
 * long body, the laser and its spinning mirror on top (Inside), the drum, the
 * paper tray; beside it the cabinet that drives it (EARS's Alto and character
 * generator, or the Star's print server).
 */
export function buildPrinter(name: string, driver: { w: number; h: number; d: number }): Printer3D {
  const g = new THREE.Group();
  g.name = name;
  const s = 0.25;
  const L = 1.6 * s;
  const Hh = 1.05 * s;
  const D = 0.7 * s;
  const body = box(L, Hh, D, 'i4-copier');
  body.position.set(0, Hh / 2, 0);
  body.userData.casing = true;
  const top = box(L * 0.55, 0.02, D * 0.9, 'i4-copier-dark');
  top.position.set(-L * 0.1, Hh + 0.01, 0);
  const tray = box(0.07, 0.006, D * 0.8, 'i4-copier-dark');
  tray.position.set(L / 2 + 0.035, Hh * 0.55, 0);
  tray.rotation.z = -0.15;
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, D * 0.8, 24), mat('steel'));
  drum.rotation.x = Math.PI / 2;
  drum.position.set(0.02, Hh * 0.45, 0);
  // the laser's spinning polygon mirror (on top, under its cover)
  const mirror = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.01, 8), mat('nickel'));
  mirror.position.set(-L * 0.2, Hh - 0.03, 0);
  const lamp = glowMaterial(0x7ee081, 0.1);
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.005, 12, 8), lamp);
  light.position.set(L / 2 - 0.03, Hh - 0.02, D / 2 + 0.001);
  const cab = box(driver.w, driver.h, driver.d, 'i4-copier');
  cab.position.set(-L / 2 - driver.w / 2 - 0.03, driver.h / 2, 0);
  cab.userData.casing = true;
  const board = box(driver.w * 0.8, driver.h * 0.7, 0.004, 'i4-alto-dark');
  board.position.set(-L / 2 - driver.w / 2 - 0.03, driver.h / 2, 0);
  g.add(body, top, tray, drum, mirror, light, cab, board);
  return { group: g, tray: new THREE.Vector3(L / 2 + 0.07, 0, 0), lamp, mirror };
}

export interface Coax3D {
  group: THREE.Group;
  /** World x at the cable's start and end (the drawn cable is a straight run along x). */
  x0: number;
  x1: number;
  /** Lit spans showing signals on the cable. */
  setLit(spans: [number, number][]): void;
}

/** The coax along the back of the table, its taps and drop cables to the machines at the given x's. */
export function buildCoax(o: { x0: number; x1: number; z: number; taps: { x: number; to: THREE.Vector3 }[]; material: string }): Coax3D {
  const g = new THREE.Group();
  g.name = 'ether';
  const r = 0.006;
  const run = new THREE.Mesh(new THREE.CylinderGeometry(r, r, o.x1 - o.x0, 12), mat(o.material));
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
    const tap = box(0.03, 0.025, 0.03, 'i4-alto-dark');
    tap.position.set(t.x, 0.0125, o.z);
    const from = new THREE.Vector3(t.x, 0.02, o.z);
    const curve = new THREE.CatmullRomCurve3([from, new THREE.Vector3(t.x, 0.03, (o.z + t.to.z) / 2), t.to.clone()]);
    const drop = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.003, 6), mat('rubber'));
    g.add(tap, drop);
  }
  // the lit spans: a few glowing sleeves reused each frame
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
    x0: o.x0,
    x1: o.x1,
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

/** A card standing on a little easel, tilted back a little, with a canvas on its face. */
export function standingCard(stage: Stage, w: number, h: number, ppm: number, name: string, tilt = 0.12): { group: THREE.Group; surface: CanvasSurface } {
  const g = new THREE.Group();
  g.name = name;
  const surface = stage.surface({ width: w, height: h, pxPerMetre: ppm, name: `${name}-face`, emissive: true });
  surface.texture.magFilter = THREE.LinearFilter;
  const board = new THREE.Group();
  board.rotation.x = -tilt;
  const back = box(w + 0.014, h + 0.014, 0.008, 'walnut');
  back.position.set(0, h / 2 + 0.01, -0.005);
  surface.mesh.position.set(0, h / 2 + 0.01, 0.0005);
  board.add(back, surface.mesh);
  const foot = box(w * 0.6, 0.012, 0.06, 'walnut');
  foot.position.set(0, 0.006, -0.02);
  g.add(board, foot);
  return { group: g, surface };
}

/** A letter-size page lying on the table, its canvas drawn at 120 dots an inch. */
export function lyingPage(stage: Stage): { group: THREE.Group; surface: CanvasSurface } {
  const g = new THREE.Group();
  g.name = 'page';
  const surface = stage.surface({ width: 0.2159, height: 0.2794, pxPerMetre: 1020 / 0.2159, name: 'page-face' });
  surface.texture.magFilter = THREE.LinearFilter;
  surface.mesh.rotation.x = -Math.PI / 2;
  surface.mesh.position.y = 0.0015;
  g.add(surface.mesh);
  return { group: g, surface };
}
