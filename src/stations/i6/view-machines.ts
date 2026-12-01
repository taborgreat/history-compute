/**
 * The machines on I6's bench, as low-poly models at real size: a terminal of
 * the VT100's kind (about 46 cm wide), its character ROM chip, the Macintosh
 * (24.6 × 33.5 × 27.7 cm), the LaserWriter (about 47 × 41 × 29 cm), and the
 * standing cards the views draw on. Shapes only; what they show is drawn by
 * view.ts from the model.
 */
import * as THREE from 'three';
import type { CanvasSurface, Stage } from '../../bench/stage';
import { defineMaterial, glowMaterial, mat } from '../../parts/materials';
import { block } from '../../parts/wire/view';

defineMaterial('i6-terminal', { color: 0xd8d2c2, metalness: 0.05, roughness: 0.55 });
defineMaterial('i6-terminal-dark', { color: 0x3a3936, metalness: 0.1, roughness: 0.6 });
defineMaterial('i6-mac-beige', { color: 0xdcd3bd, metalness: 0.02, roughness: 0.5 });
defineMaterial('i6-printer-beige', { color: 0xd4cbb5, metalness: 0.02, roughness: 0.55 });
defineMaterial('i6-chip', { color: 0x1d1c1b, metalness: 0.15, roughness: 0.45 });
defineMaterial('i6-board', { color: 0x2f4f3a, metalness: 0.1, roughness: 0.7 });

export interface Screened {
  group: THREE.Group;
  screen: CanvasSurface;
}

/** A crisp, self-lit screen surface (nearest-dot magnification, so bits stay square). */
function screenSurface(stage: Stage, w: number, h: number, ppm: number, name: string): CanvasSurface {
  const s = stage.surface({ width: w, height: h, pxPerMetre: ppm, emissive: true, name });
  s.texture.magFilter = THREE.NearestFilter;
  s.texture.minFilter = THREE.LinearMipmapLinearFilter;
  return s;
}

/** The terminal: a cream case with a 4:3 screen (800 × 600 canvas: 240 scans of 800 dots, with the gaps between scans). */
export function buildTerminal(stage: Stage): Screened {
  const g = new THREE.Group();
  g.name = 'terminal';
  const body = block(0.46, 0.34, 0.3, 'i6-terminal');
  const back = block(0.36, 0.28, 0.2, 'i6-terminal');
  back.position.z = -0.2;
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.235, 0.012), mat('i6-terminal-dark'));
  bezel.position.set(0, 0.205, 0.151);
  const screen = screenSurface(stage, 0.24, 0.18, 3333, 'terminal-screen');
  screen.mesh.position.set(0, 0.205, 0.158);
  // the front of the case is a casing: Inside it turns see-through to show the boards
  body.userData.casing = true;
  back.userData.casing = true;
  const board = block(0.34, 0.006, 0.22, 'i6-board');
  board.position.set(0, 0.03, -0.02);
  g.add(body, back, bezel, screen.mesh, board);
  return { group: g, screen };
}

/** The ROM chip, a 24-pin package, on a scrap of circuit board. */
export function buildRomChip(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'char-rom';
  const pcb = block(0.07, 0.003, 0.05, 'i6-board');
  const chip = new THREE.Mesh(new THREE.BoxGeometry(0.031, 0.005, 0.014), mat('i6-chip'));
  chip.position.y = 0.0065;
  chip.castShadow = true;
  g.add(pcb, chip);
  for (let i = 0; i < 12; i++)
    for (const side of [-1, 1]) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.0012, 0.004, 0.003), mat('steel'));
      pin.position.set(-0.0138 + i * 0.00254, 0.004, side * 0.0085);
      g.add(pin);
    }
  const notch = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.0012, 12, 1, false, 0, Math.PI), mat('iron-dark'));
  notch.position.set(-0.0155, 0.0092, 0);
  notch.rotation.y = Math.PI / 2;
  g.add(notch);
  return g;
}

/** The Macintosh: its 512 × 342 screen drawn two canvas pixels a dot. */
export function buildMacintosh(stage: Stage): Screened {
  const g = new THREE.Group();
  g.name = 'macintosh';
  const body = block(0.246, 0.335, 0.276, 'i6-mac-beige');
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.205, 0.15, 0.008), mat('i6-terminal-dark'));
  bezel.position.set(0, 0.228, 0.139);
  const screen = screenSurface(stage, 0.181, 0.121, 5657, 'mac-screen');
  screen.mesh.position.set(0, 0.228, 0.1445);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.006, 0.004), mat('enamel-black'));
  slot.position.set(0.04, 0.085, 0.139);
  // the "chin" under the screen, a little recessed groove
  const groove = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.003, 0.002), mat('i6-terminal-dark'));
  groove.position.set(0, 0.045, 0.1385);
  body.userData.casing = true;
  const board = block(0.2, 0.004, 0.2, 'i6-board');
  board.position.set(0, 0.012, -0.02);
  g.add(body, bezel, screen.mesh, slot, groove, board);
  return { group: g, screen };
}

export interface PrinterModel3D {
  group: THREE.Group;
  /** The ready light: its material, to light while it works. */
  lamp: THREE.MeshStandardMaterial;
}

/** The LaserWriter: a beige box with the paper cassette in front and the output tray on top. */
export function buildLaserWriter(): PrinterModel3D {
  const g = new THREE.Group();
  g.name = 'laserwriter';
  const body = block(0.47, 0.29, 0.41, 'i6-printer-beige');
  const tray = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.012, 0.22), mat('i6-terminal-dark'));
  tray.position.set(0, 0.292, -0.06);
  tray.rotation.x = -0.12;
  const cassette = block(0.25, 0.04, 0.12, 'i6-printer-beige');
  cassette.position.set(0, 0.02, 0.255);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.004, 0.004), mat('enamel-black'));
  slot.position.set(0, 0.065, 0.206);
  const lamp = glowMaterial(0x7ee081, 0.1);
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.004, 12, 8), lamp);
  light.position.set(0.19, 0.25, 0.206);
  body.userData.casing = true;
  // inside: the drum and the controller board
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 24), mat('steel'));
  drum.rotation.z = Math.PI / 2;
  drum.position.set(0, 0.14, 0.04);
  const board = block(0.38, 0.005, 0.25, 'i6-board');
  board.position.set(0, 0.22, -0.05);
  g.add(body, tray, cassette, slot, light, drum, board);
  return { group: g, lamp };
}

/** A card standing on a little easel, tilted back, with a canvas on its face. */
export function standingCard(stage: Stage, w: number, h: number, ppm: number, name: string, tilt = 0.18): { group: THREE.Group; surface: CanvasSurface } {
  const g = new THREE.Group();
  g.name = name;
  const surface = stage.surface({ width: w, height: h, pxPerMetre: ppm, name: `${name}-face` });
  surface.texture.magFilter = THREE.LinearFilter;
  const board = new THREE.Group();
  board.rotation.x = -tilt;
  const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.012, h + 0.012, 0.006), mat('walnut'));
  back.position.set(0, h / 2 + 0.006, -0.004);
  back.castShadow = true;
  surface.mesh.position.set(0, h / 2 + 0.006, 0.0005);
  board.add(back, surface.mesh);
  const foot = block(w * 0.6, 0.012, 0.05, 'walnut');
  foot.position.z = -0.01;
  g.add(board, foot);
  return { group: g, surface };
}

/** A page lying on the table (letter size), its canvas drawn at 150 dots an inch. */
export function lyingPage(stage: Stage): { group: THREE.Group; surface: CanvasSurface } {
  const g = new THREE.Group();
  g.name = 'page';
  const surface = stage.surface({ width: 0.2159, height: 0.2794, pxPerMetre: 1275 / 0.2159, name: 'page-face' });
  surface.texture.magFilter = THREE.LinearFilter;
  surface.mesh.rotation.x = -Math.PI / 2;
  surface.mesh.position.y = 0.0015;
  g.add(surface.mesh);
  return { group: g, surface };
}
